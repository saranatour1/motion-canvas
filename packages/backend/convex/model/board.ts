import { ConvexError, v } from 'convex/values';
import { components } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import {
  type MutationCtx,
  type QueryCtx,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import {
  type Change,
  type Member,
  type NewIssue,
  eventFields,
  issueFields,
  vChange,
  vMember,
  vNewIssue,
} from '../components/board/validators';
import { isShared, requireUser, accessTo } from '../lib/access';
import { mergeDraft } from './history';
import { nameOf } from './sessions';

const MAX_TEAM_PROJECTS = 100;
const MAX_TEAM_MEMBERS = 50;
const ANY_AGENT: Member = { kind: 'agent', name: 'Any agent' };

interface Scope {
  board: Id<'users'>;
  person: Id<'users'>;
  project?: string;
}

async function scopeFor(
  ctx: QueryCtx,
  person: Id<'users'>,
  ref: string | undefined,
  need: 'view' | 'edit',
): Promise<Scope> {
  if (ref === undefined || !isShared(ref)) return { board: person, person };
  const access = await accessTo(ctx, person, ref, need);
  return { board: access.owner, person, project: access.name };
}

const personOf = async (ctx: QueryCtx, id: Id<'users'>): Promise<Member> => ({
  kind: 'person',
  id,
  name: await nameOf(ctx, id),
});

const ownDraft = (draft: string) =>
  isShared(draft) ? draft.slice(draft.indexOf('/') + 1) : draft;

async function create(
  ctx: MutationCtx,
  scope: Scope,
  by: Member,
  issues: NewIssue[],
) {
  return ctx.runMutation(components.board.issues.create, {
    board: scope.board,
    by,
    issues: issues.map(issue => ({
      ...issue,
      ...(issue.draft ? { draft: ownDraft(issue.draft) } : {}),
      ...(scope.project === undefined ? {} : { project: scope.project }),
    })),
  });
}

async function update(
  ctx: MutationCtx,
  scope: Scope,
  by: Member,
  changes: Change[],
) {
  const ready: Change[] = [];
  for (const change of changes) {
    const next = change.draft
      ? { ...change, draft: ownDraft(change.draft) }
      : change;
    if (next.review !== 'approved') {
      ready.push(next);
      continue;
    }
    const { issue } = await ctx.runQuery(components.board.issues.get, {
      board: scope.board,
      id: next.id,
      project: scope.project,
    });
    if (!issue.draft) {
      ready.push(next);
      continue;
    }
    const merged = await mergeDraft(ctx, scope.board, issue.draft, by.name);
    ready.push({
      ...next,
      draft: null,
      note: [
        next.note,
        `Merged its draft into ${merged.project}${merged.conflicts.length ? `, keeping the draft's version of ${merged.conflicts.length} item${merged.conflicts.length === 1 ? '' : 's'} also changed there` : ''}.`,
      ]
        .filter(Boolean)
        .join(' '),
    });
  }
  return ctx.runMutation(components.board.issues.update, {
    board: scope.board,
    by,
    project: scope.project,
    changes: ready,
  });
}

const vIssue = v.object({
  _id: v.string(),
  _creationTime: v.number(),
  ...issueFields,
});

const vEvent = v.object({
  _id: v.string(),
  _creationTime: v.number(),
  ...eventFields,
});

const list = query({
  args: { project: v.optional(v.string()) },
  returns: v.array(vIssue),
  handler: async (ctx, { project }) => {
    const scope = await scopeFor(ctx, await requireUser(ctx), project, 'view');
    return ctx.runQuery(components.board.issues.list, {
      board: scope.board,
      project: scope.project,
    });
  },
});

const issue = query({
  args: { id: v.string(), project: v.optional(v.string()) },
  returns: v.object({
    issue: vIssue,
    children: v.array(vIssue),
    events: v.array(vEvent),
  }),
  handler: async (ctx, { id, project }) => {
    const scope = await scopeFor(ctx, await requireUser(ctx), project, 'view');
    return ctx.runQuery(components.board.issues.get, {
      board: scope.board,
      id,
      project: scope.project,
    });
  },
});

const team = query({
  args: { project: v.optional(v.string()) },
  returns: v.array(vMember),
  handler: async (ctx, { project }) => {
    const me = await requireUser(ctx);
    const scope = await scopeFor(ctx, me, project, 'view');
    const projects = await ctx.db
      .query('projects')
      .withIndex('by_owner_name', q => q.eq('owner', scope.board))
      .take(MAX_TEAM_PROJECTS);
    const shared = projects.filter(
      p =>
        p.session !== undefined &&
        (scope.project === undefined || p.name === scope.project),
    );
    const people = new Set<Id<'users'>>([me, scope.board]);
    for (const p of shared) {
      const members = await ctx.db
        .query('members')
        .withIndex('by_project_user', q => q.eq('project', p._id))
        .take(MAX_TEAM_MEMBERS);
      for (const member of members) people.add(member.user);
    }
    const grants = await ctx.runQuery(components.mcp.grants.list, {
      userId: me,
    });
    return [
      ...(await Promise.all([...people].map(id => personOf(ctx, id)))),
      ANY_AGENT,
      ...grants.map((grant): Member => ({
        kind: 'agent',
        id: grant._id,
        name: grant.name,
      })),
    ];
  },
});

const add = mutation({
  args: { project: v.optional(v.string()), issues: v.array(vNewIssue) },
  returns: v.array(v.object({ id: v.string(), number: v.number() })),
  handler: async (ctx, { project, issues }) => {
    const scope = await scopeFor(ctx, await requireUser(ctx), project, 'edit');
    return create(ctx, scope, await personOf(ctx, scope.person), issues);
  },
});

const change = mutation({
  args: { project: v.optional(v.string()), changes: v.array(vChange) },
  returns: v.null(),
  handler: async (ctx, { project, changes }) => {
    const scope = await scopeFor(ctx, await requireUser(ctx), project, 'edit');
    await update(ctx, scope, await personOf(ctx, scope.person), changes);
    return null;
  },
});

const remove = mutation({
  args: { project: v.optional(v.string()), ids: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { project, ids }) => {
    const scope = await scopeFor(ctx, await requireUser(ctx), project, 'edit');
    return ctx.runMutation(components.board.issues.remove, {
      board: scope.board,
      project: scope.project,
      ids,
    });
  },
});

export const boardApi = { list, issue, team, add, change, remove };

const vAgentArgs = {
  userId: v.id('users'),
  person: v.id('users'),
  agent: vMember,
  project: v.optional(v.string()),
};

const agentScope = (
  userId: Id<'users'>,
  person: Id<'users'>,
  project?: string,
): Scope =>
  userId === person
    ? { board: userId, person }
    : { board: userId, person, project };

export const listForUser = internalQuery({
  args: { userId: v.id('users'), project: v.optional(v.string()) },
  handler: (ctx, { userId, project }) =>
    ctx.runQuery(components.board.issues.list, { board: userId, project }),
});

export const issueForUser = internalQuery({
  args: {
    userId: v.id('users'),
    id: v.string(),
    project: v.optional(v.string()),
  },
  handler: (ctx, { userId, id, project }) =>
    ctx.runQuery(components.board.issues.get, { board: userId, id, project }),
});

export const saveForUser = internalMutation({
  args: {
    ...vAgentArgs,
    issues: v.array(
      v.object({
        ...vNewIssue.fields,
        ...vChange.fields,
        id: v.optional(v.string()),
        title: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { userId, person, agent, project, issues }) => {
    const scope = agentScope(userId, person, project);
    const fresh: NewIssue[] = [];
    const changes: Change[] = [];
    for (const { id, ...fields } of issues) {
      if (id !== undefined) {
        changes.push({ id, ...fields } as Change);
        continue;
      }
      if (!fields.title) {
        throw new ConvexError(
          'A new issue needs a title; to change one, give its id.',
        );
      }
      fresh.push({
        ...(fields as NewIssue),
        project: fields.project ?? project,
        ...(fields.assignee === undefined
          ? {}
          : { assignee: fields.assignee ?? undefined }),
      });
    }
    const made = fresh.length ? await create(ctx, scope, agent, fresh) : [];
    const updated = changes.length
      ? await update(ctx, scope, agent, changes)
      : [];
    return {
      created: made,
      updated: updated.map(issue => ({
        id: issue._id,
        number: issue.number,
        status: issue.status,
        ...(issue.review ? { review: issue.review } : {}),
      })),
    };
  },
});

export const asksForUser = internalQuery({
  args: {
    userId: v.id('users'),
    agent: v.string(),
    project: v.optional(v.string()),
  },
  handler: async (ctx, { userId, agent, project }) =>
    (
      await ctx.runQuery(components.board.issues.forAgent, {
        board: userId,
        agent,
        project,
      })
    ).map(issue => ({
      id: issue._id,
      number: issue.number,
      task: issue.notes ? `${issue.title}\n\n${issue.notes}` : issue.title,
      ...(issue.review === 'changes' ? { changesAsked: true } : {}),
    })),
});

export const renameProject = (
  ctx: MutationCtx,
  board: Id<'users'>,
  from: string,
  to: string,
) =>
  ctx.runMutation(components.board.issues.renameProject, { board, from, to });
