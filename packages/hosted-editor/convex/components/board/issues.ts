import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import {
  type MutationCtx,
  type QueryCtx,
  mutation,
  query,
} from './_generated/server';
import {
  type Change,
  type Member,
  type Review,
  eventFields,
  issueFields,
  vChange,
  vMember,
  vNewIssue,
} from './validators';

export const MAX_ISSUES = 500;
export const MAX_EVENTS = 200;
const MAX_BATCH = 100;
const MAX_DEPTH = 20;
const AGENT_QUEUE = 20;
const MAX_TITLE = 200;
const MAX_NOTES = 4000;

function checkText(title?: string, notes?: string | null) {
  if (title !== undefined && title.length > MAX_TITLE) {
    throw new ConvexError(`A title takes at most ${MAX_TITLE} characters.`);
  }
  if (notes && notes.length > MAX_NOTES) {
    throw new ConvexError(`Notes take at most ${MAX_NOTES} characters.`);
  }
}

const vIssue = v.object({
  _id: v.id('issues'),
  _creationTime: v.number(),
  ...issueFields,
});
const vEvent = v.object({
  _id: v.id('events'),
  _creationTime: v.number(),
  ...eventFields,
});

async function issueOf(
  ctx: QueryCtx,
  board: string,
  ref: string,
  project?: string,
) {
  const id = ctx.db.normalizeId('issues', ref);
  const issue = id && (await ctx.db.get('issues', id));
  if (!issue || issue.board !== board) {
    throw new ConvexError(`There is no issue with the id ${ref}.`);
  }
  if (project !== undefined && issue.project !== project) {
    throw new ConvexError(`Issue #${issue.number} isn't on ${project}.`);
  }
  return issue;
}

async function checkParent(
  ctx: QueryCtx,
  board: string,
  parent: string,
  child?: Id<'issues'>,
) {
  let next: Doc<'issues'> | null = await issueOf(ctx, board, parent);
  for (let depth = 0; next; depth++) {
    if (next._id === child || depth > MAX_DEPTH) {
      throw new ConvexError("An issue can't sit under itself.");
    }
    next = next.parent
      ? await ctx.db.get('issues', next.parent as Id<'issues'>)
      : null;
  }
  return (await issueOf(ctx, board, parent))._id;
}

const checkBatch = (count: number) => {
  if (count === 0) throw new ConvexError('Send at least one issue.');
  if (count > MAX_BATCH) {
    throw new ConvexError(`Send at most ${MAX_BATCH} issues at once.`);
  }
};

const nameOf = (member?: Member) => member?.name;

async function log(
  ctx: MutationCtx,
  issue: Doc<'issues'>,
  by: Member,
  kind: Doc<'events'>['kind'],
  change: { from?: string; to?: string; note?: string } = {},
) {
  await ctx.db.insert('events', {
    board: issue.board,
    issue: issue._id,
    by,
    at: Date.now(),
    kind,
    ...change,
  });
}

export const list = query({
  args: { board: v.string(), project: v.optional(v.string()) },
  returns: v.array(vIssue),
  handler: async (ctx, { board, project }) =>
    project === undefined
      ? await ctx.db
          .query('issues')
          .withIndex('by_board_number', q => q.eq('board', board))
          .order('desc')
          .take(MAX_ISSUES)
      : await ctx.db
          .query('issues')
          .withIndex('by_board_project', q =>
            q.eq('board', board).eq('project', project),
          )
          .order('desc')
          .take(MAX_ISSUES),
});

export const get = query({
  args: { board: v.string(), id: v.string(), project: v.optional(v.string()) },
  returns: v.object({
    issue: vIssue,
    children: v.array(vIssue),
    events: v.array(vEvent),
  }),
  handler: async (ctx, { board, id, project }) => {
    const issue = await issueOf(ctx, board, id, project);
    const children = await ctx.db
      .query('issues')
      .withIndex('by_parent', q => q.eq('parent', issue._id))
      .take(MAX_ISSUES);
    const events = await ctx.db
      .query('events')
      .withIndex('by_issue', q => q.eq('issue', issue._id))
      .order('desc')
      .take(MAX_EVENTS);
    return { issue, children, events };
  },
});

export const create = mutation({
  args: {
    board: v.string(),
    by: vMember,
    issues: v.array(vNewIssue),
  },
  returns: v.array(v.object({ id: v.id('issues'), number: v.number() })),
  handler: async (ctx, { board, by, issues }) => {
    checkBatch(issues.length);
    const last = await ctx.db
      .query('issues')
      .withIndex('by_board_number', q => q.eq('board', board))
      .order('desc')
      .first();
    let number = last?.number ?? 0;
    const made = [];
    for (const { parent, ...fields } of issues) {
      checkText(fields.title, fields.notes);
      const title = fields.title.trim();
      if (!title) throw new ConvexError('Give every issue a title.');
      number += 1;
      const id = await ctx.db.insert('issues', {
        ...fields,
        title,
        status: fields.status ?? 'todo',
        ...(fields.review === 'needed' ? { rounds: 1 } : {}),
        ...(parent ? { parent: await checkParent(ctx, board, parent) } : {}),
        board,
        number,
        by,
        updatedAt: Date.now(),
      });
      await log(ctx, (await ctx.db.get('issues', id))!, by, 'created');
      made.push({ id, number });
    }
    return made;
  },
});

const isOpenReview = (review?: Review) =>
  review === 'needed' || review === 'reviewing';

function reviewPatch(issue: Doc<'issues'>, review: Review | null, by: Member) {
  if (review === null) return { review: undefined, reviewer: undefined };
  if (review === 'needed') {
    return {
      review,
      reviewer: undefined,
      rounds: isOpenReview(issue.review)
        ? (issue.rounds ?? 1)
        : (issue.rounds ?? 0) + 1,
    };
  }
  if (review === 'reviewing') return { review, reviewer: by };
  if (review === 'changes') {
    return {
      review,
      reviewer: by,
      ...(issue.status === 'cancelled' ? {} : { status: 'todo' as const }),
    };
  }
  return { review, reviewer: by, status: 'done' as const };
}

async function applyChange(
  ctx: MutationCtx,
  board: string,
  by: Member,
  change: Change,
  project?: string,
) {
  checkText(change.title, change.notes);
  checkText(undefined, change.result);
  checkText(undefined, change.note);
  const issue = await issueOf(ctx, board, change.id, project);
  const patch: Partial<Doc<'issues'>> = {};
  const entries: {
    kind: Doc<'events'>['kind'];
    from?: string;
    to?: string;
    note?: string;
  }[] = [];
  const text = (value: string | null | undefined) =>
    value === null || value === undefined ? undefined : value;

  if (change.title !== undefined) {
    const title = change.title.trim();
    if (!title) throw new ConvexError('Give the issue a title.');
    if (title !== issue.title) {
      patch.title = title;
      entries.push({ kind: 'title', from: issue.title, to: title });
    }
  }
  if (change.notes !== undefined && text(change.notes) !== issue.notes) {
    patch.notes = text(change.notes);
    entries.push({ kind: 'notes' });
  }
  if (change.project !== undefined && text(change.project) !== issue.project) {
    if (project !== undefined) {
      throw new ConvexError("Issues can't be moved off a shared video.");
    }
    patch.project = text(change.project);
    entries.push({ kind: 'project', from: issue.project, to: patch.project });
  }
  if (change.draft !== undefined && text(change.draft) !== issue.draft) {
    patch.draft = text(change.draft);
    entries.push({ kind: 'draft', from: issue.draft, to: patch.draft });
  }
  if (change.parent !== undefined && text(change.parent) !== issue.parent) {
    patch.parent = change.parent
      ? await checkParent(ctx, board, change.parent, issue._id)
      : undefined;
    entries.push({ kind: 'parent' });
  }
  if (
    change.assignee !== undefined &&
    JSON.stringify(change.assignee ?? undefined) !==
      JSON.stringify(issue.assignee)
  ) {
    patch.assignee = change.assignee ?? undefined;
    entries.push({
      kind: 'assignee',
      from: nameOf(issue.assignee),
      to: nameOf(patch.assignee),
    });
  }
  if (change.result !== undefined && change.result !== issue.result) {
    patch.result = change.result;
    entries.push({ kind: 'result', note: change.result });
  }
  if (change.status !== undefined) patch.status = change.status;
  if (change.review !== undefined && change.review !== (issue.review ?? null)) {
    Object.assign(patch, reviewPatch(issue, change.review, by));
    entries.push({
      kind: 'review',
      from: issue.review,
      to: change.review ?? undefined,
      ...(change.review === 'needed' && (patch.rounds ?? 1) > 1
        ? { note: `Round ${patch.rounds}` }
        : {}),
    });
  }
  if (patch.status !== undefined && patch.status !== issue.status) {
    entries.push({ kind: 'status', from: issue.status, to: patch.status });
  } else {
    delete patch.status;
  }
  if (change.note?.trim()) {
    entries.push({ kind: 'comment', note: change.note.trim() });
  }
  if (entries.length === 0) return issue;
  await ctx.db.patch('issues', issue._id, { ...patch, updatedAt: Date.now() });
  for (const { kind, ...rest } of entries) {
    await log(ctx, issue, by, kind, rest);
  }
  return (await ctx.db.get('issues', issue._id))!;
}

export const update = mutation({
  args: {
    board: v.string(),
    by: vMember,
    project: v.optional(v.string()),
    changes: v.array(vChange),
  },
  returns: v.array(vIssue),
  handler: async (ctx, { board, by, project, changes }) => {
    checkBatch(changes.length);
    const updated = [];
    for (const change of changes) {
      updated.push(await applyChange(ctx, board, by, change, project));
    }
    return updated;
  },
});

async function removeTree(ctx: MutationCtx, issue: Doc<'issues'>) {
  const children = await ctx.db
    .query('issues')
    .withIndex('by_parent', q => q.eq('parent', issue._id))
    .take(MAX_ISSUES);
  for (const child of children) await removeTree(ctx, child);
  const events = await ctx.db
    .query('events')
    .withIndex('by_issue', q => q.eq('issue', issue._id))
    .take(MAX_EVENTS * 5);
  for (const event of events) await ctx.db.delete('events', event._id);
  await ctx.db.delete('issues', issue._id);
}

export const remove = mutation({
  args: {
    board: v.string(),
    ids: v.array(v.string()),
    project: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { board, ids, project }) => {
    checkBatch(ids.length);
    for (const ref of ids) {
      const id = ctx.db.normalizeId('issues', ref);
      const issue = id && (await ctx.db.get('issues', id));
      if (!issue) continue;
      await issueOf(ctx, board, ref, project);
      await removeTree(ctx, issue);
    }
    return null;
  },
});

export const forAgent = query({
  args: {
    board: v.string(),
    agent: v.string(),
    project: v.optional(v.string()),
  },
  returns: v.array(vIssue),
  handler: async (ctx, { board, agent, project }) => {
    const waiting = (id: string | undefined) =>
      ctx.db
        .query('issues')
        .withIndex('by_board_assignee', q =>
          q
            .eq('board', board)
            .eq('status', 'todo')
            .eq('assignee.kind', 'agent')
            .eq('assignee.id', id),
        )
        .take(AGENT_QUEUE);
    const mine = await waiting(agent);
    const anyone = await waiting(undefined);
    return [...mine, ...anyone]
      .filter(issue =>
        project === undefined
          ? true
          : issue.project === project ||
            (issue.project === undefined && issue.assignee?.id === agent),
      )
      .sort((a, b) => a.number - b.number);
  },
});

export const renameProject = mutation({
  args: { board: v.string(), from: v.string(), to: v.string() },
  returns: v.null(),
  handler: async (ctx, { board, from, to }) => {
    const issues = await ctx.db
      .query('issues')
      .withIndex('by_board_project', q =>
        q.eq('board', board).eq('project', from),
      )
      .take(MAX_ISSUES);
    for (const issue of issues) {
      await ctx.db.patch('issues', issue._id, { project: to });
    }
    return null;
  },
});
