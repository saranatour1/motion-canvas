import {
  applyOperations,
  diffItems,
} from '@motion-canvas/editor-react/operations';
import { ConvexError, type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import {
  type MutationCtx,
  type QueryCtx,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import { requireProject as projectAccess } from '../lib/access';
import { agentFor, namesFor } from './sessions';
import {
  EDITOR,
  type Via,
  changesSince,
  deleteChange,
  detailedSince,
  diffOf,
  itemsAt,
  snapshotAt,
  touched,
  vVia,
  withDetails,
} from '../lib/changes';
import { MAX_KEPT_CHANGES } from '../lib/limits';
import { takeSnapshot } from '../lib/snapshots';
import {
  applyToProject,
  deleteProject,
  documentOf,
  findProject,
  insertProject,
} from '../lib/projects';

// A project's history for agents: the change feed, checkpoints to go back
// to, and drafts, which are copies an agent works on and then merges back or
// discards. All of it reads the `changes` rows that every edit writes.

type Item = { id: string };

async function requireProject(
  ctx: QueryCtx,
  owner: Id<'users'>,
  name: string,
): Promise<Doc<'projects'>> {
  const project = await findProject(ctx, owner, name);
  if (!project) throw new ConvexError(`There is no project named ${name}.`);
  return project;
}

/** What changed in a project after a revision, oldest first. */
export const changesForUser = internalQuery({
  args: {
    userId: v.id('users'),
    project: v.string(),
    since: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, { userId, project: name, since, limit }) => {
    const project = await requireProject(ctx, userId, name);
    const rows = await changesSince(ctx, project._id, since ?? 0).take(
      Math.min(Math.max(1, limit ?? 100), MAX_KEPT_CHANGES),
    );
    const oldest = await ctx.db
      .query('changes')
      .withIndex('by_project_rev', q => q.eq('project', project._id))
      .first();
    return {
      rev: project.rev ?? 0,
      // Changes before this one are forgotten.
      ...(oldest ? { oldest: oldest.rev } : {}),
      changes: rows.map(row => ({
        rev: row.rev,
        by: row.by,
        ...(row.via ? { via: row.via } : {}),
        at: row._creationTime,
        ...(row.checkpoint === undefined
          ? { items: [...new Set(touched(row))] }
          : { checkpoint: row.checkpoint }),
      })),
    };
  },
});

/** Marks a project's revision now with a name, to go back to later. */
export const checkpointForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    name: v.string(),
    by: v.optional(v.string()),
  },
  handler: async (ctx, { userId, project: projectName, name, by }) => {
    const project = await requireProject(ctx, userId, projectName);
    const old = await ctx.db
      .query('changes')
      .withIndex('by_project_checkpoint', q =>
        q.eq('project', project._id).eq('checkpoint', name),
      )
      .collect();
    for (const row of old) await deleteChange(ctx, row);
    const rev = project.rev ?? 0;
    const { items } = await documentOf(ctx, project);
    await ctx.db.insert('changes', {
      project: project._id,
      rev,
      by: by ?? 'agent',
      checkpoint: name,
    });
    const current = await requireProject(ctx, userId, projectName);
    await takeSnapshot(ctx, current, rev, items);
    return { rev };
  },
});

async function requireKept(
  ctx: QueryCtx,
  project: Doc<'projects'>,
  target: number,
) {
  const oldest = await ctx.db
    .query('changes')
    .withIndex('by_project_rev', q => q.eq('project', project._id))
    .first();
  if (target < (project.rev ?? 0) && (!oldest || oldest.rev > target + 1)) {
    throw new ConvexError(
      `Revision ${target} is older than the history kept, so the project can't go back to it.`,
    );
  }
}

/**
 * Undoes only the changes `only` made after a revision, as a new change.
 * Items someone else also changed since stay as they are, listed as `kept`.
 */
async function undoOnly(
  ctx: MutationCtx,
  userId: Id<'users'>,
  project: Doc<'projects'>,
  target: number,
  only: string,
  by: string,
  via?: Via,
) {
  const items = (await documentOf(ctx, project)).items as Item[];
  await requireKept(ctx, project, target);
  const since = await detailedSince(ctx, project._id, target);
  const at = itemsAt(items, since);
  if (typeof at === 'string') throw new ConvexError(at);
  const edits = since
    .filter(change => change.checkpoint === undefined)
    .sort((a, b) => a.rev - b.rev);
  const theirs = new Set(
    edits.filter(change => change.by !== only).flatMap(touched),
  );
  const mine = [
    ...new Set(edits.filter(change => change.by === only).flatMap(touched)),
  ];
  const undone = mine.filter(id => !theirs.has(id));
  const kept = mine.filter(id => theirs.has(id));
  const was = new Map(at.map((item, index) => [item.id, { item, index }]));
  const next = applyOperations(
    items,
    undone.map(id => {
      const before = was.get(id);
      return before
        ? { op: 'put' as const, item: before.item, index: before.index }
        : { op: 'remove' as const, id };
    }),
  );
  const operations = diffItems(items, next);
  const { rev } =
    operations.length > 0
      ? await applyToProject(ctx, userId, project.name, operations, by, via)
      : { rev: project.rev ?? 0 };
  return { rev, undone, kept };
}

/**
 * Takes a project back to how it was right after a revision, as a new
 * change, and returns the revision after it.
 */
async function restoreTo(
  ctx: MutationCtx,
  userId: Id<'users'>,
  project: Doc<'projects'>,
  target: number,
  by: string,
  via?: Via,
) {
  const items = (await documentOf(ctx, project)).items as Item[];
  await requireKept(ctx, project, target);
  const before =
    (await snapshotAt(ctx, project, target)) ??
    itemsAt(items, await detailedSince(ctx, project._id, target));
  if (typeof before === 'string') throw new ConvexError(before);
  const operations = diffItems(items, before);
  if (operations.length === 0) return { rev: project.rev ?? 0 };
  return applyToProject(ctx, userId, project.name, operations, by, via);
}

/** Takes a project back to a checkpoint or a revision, as a new change. */
export const restoreForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    checkpoint: v.optional(v.string()),
    rev: v.optional(v.number()),
    only: v.optional(v.string()),
    by: v.optional(v.string()),
    via: v.optional(vVia),
  },
  handler: async (
    ctx,
    { userId, project: name, checkpoint, rev, only, by, via },
  ) => {
    const project = await requireProject(ctx, userId, name);
    let target = rev;
    if (checkpoint !== undefined) {
      const marker = await ctx.db
        .query('changes')
        .withIndex('by_project_checkpoint', q =>
          q.eq('project', project._id).eq('checkpoint', checkpoint),
        )
        .first();
      if (!marker) {
        throw new ConvexError(`There is no checkpoint named ${checkpoint}.`);
      }
      target = marker.rev;
    }
    if (target === undefined) {
      throw new ConvexError('Give a checkpoint or a revision to go back to.');
    }
    return only === undefined
      ? restoreTo(ctx, userId, project, target, by ?? 'agent', via)
      : undoOnly(ctx, userId, project, target, only, by ?? 'agent', via);
  },
});

/** The name of a project's draft. */
const draftName = (project: string, draft: string) => `${project}~${draft}`;

/** Copies a project into a draft, which tools edit by its name. */
export const draftForUser = internalMutation({
  args: { userId: v.id('users'), project: v.string(), draft: v.string() },
  handler: async (ctx, { userId, project: name, draft }) => {
    const project = await requireProject(ctx, userId, name);
    if (project.draftOf) throw new ConvexError(`${name} is already a draft.`);
    const copy = draftName(name, draft);
    if (await findProject(ctx, userId, copy)) {
      throw new ConvexError(`There is already a draft named ${draft}.`);
    }
    await insertProject(
      ctx,
      {
        owner: userId,
        name: copy,
        rev: 0,
        updatedAt: Date.now(),
        draftOf: project._id,
        baseRev: project.rev ?? 0,
      },
      await documentOf(ctx, project),
    );
    return { project: copy };
  },
});

async function requireDraft(ctx: QueryCtx, owner: Id<'users'>, name: string) {
  const draft = await requireProject(ctx, owner, name);
  const base = draft.draftOf && (await ctx.db.get('projects', draft.draftOf));
  if (!base) throw new ConvexError(`${name} isn't a draft of a project.`);
  return { draft, base };
}

async function drop(ctx: MutationCtx, draft: Doc<'projects'>) {
  const rows = await changesSince(ctx, draft._id, -1).collect();
  for (const row of rows) await deleteChange(ctx, row);
  await deleteProject(ctx, draft);
}

/**
 * Applies a draft's changes to its project, as one change, and deletes the
 * draft. An item changed in both keeps the draft's version; those are listed
 * as conflicts.
 */
export async function mergeDraft(
  ctx: MutationCtx,
  userId: Id<'users'>,
  name: string,
  by?: string,
  via?: Infer<typeof vVia>,
) {
  const { draft, base } = await requireDraft(ctx, userId, name);
  const edits = (await changesSince(ctx, draft._id, 0).collect()).filter(
    change => change.checkpoint === undefined,
  );
  const items = (await documentOf(ctx, base)).items as Item[];
  const drafted = (await documentOf(ctx, draft)).items as Item[];
  const ids = new Set(edits.flatMap(touched));
  const kept = new Set(drafted.map(item => item.id));
  const merged = applyOperations(items, [
    ...[...ids]
      .filter(id => !kept.has(id))
      .map(id => ({ op: 'remove' as const, id })),
    ...drafted.flatMap((item, index) =>
      ids.has(item.id) ? [{ op: 'put' as const, item, index }] : [],
    ),
  ]);
  const theirs = new Set(
    (await changesSince(ctx, base._id, draft.baseRev ?? 0).collect()).flatMap(
      touched,
    ),
  );
  const conflicts = [...ids].filter(id => theirs.has(id));
  const { rev } = await applyToProject(
    ctx,
    userId,
    base.name,
    diffItems(items, merged),
    by ?? `draft ${name}`,
    via,
  );
  await drop(ctx, draft);
  return { project: base.name, rev, conflicts };
}

export const mergeDraftForUser = internalMutation({
  args: {
    userId: v.id('users'),
    draft: v.string(),
    by: v.optional(v.string()),
    via: v.optional(vVia),
  },
  handler: (ctx, { userId, draft, by, via }) =>
    mergeDraft(ctx, userId, draft, by, via),
});

/** Deletes a draft without changing its project. */
export const discardDraftForUser = internalMutation({
  args: { userId: v.id('users'), draft: v.string() },
  handler: async (ctx, { userId, draft: name }) => {
    const { draft } = await requireDraft(ctx, userId, name);
    await drop(ctx, draft);
    return null;
  },
});

/**
 * A project's activity log for the editor, newest first: who made each
 * change, through which AI app and tool, when, and the items it touched.
 */
const activity = query({
  args: { project: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, { project: ref, limit }) => {
    const access = await projectAccess(ctx, ref, 'view');
    const project = await findProject(ctx, access.owner, access.name);
    if (!project) return [];
    const rows = await ctx.db
      .query('changes')
      .withIndex('by_project_rev', q => q.eq('project', project._id))
      .order('desc')
      .take(Math.min(Math.max(1, limit ?? 100), MAX_KEPT_CHANGES));
    const nameFor = namesFor(ctx, access.person);
    return Promise.all(
      rows.map(async row => {
        const person = await nameFor(row.person ?? project.owner);
        return {
          rev: row.rev,
          by:
            row.by === EDITOR && person !== null
              ? person
              : agentFor(row.by, person),
          ...(person === null ? {} : { person }),
          ...(row.via ? { via: { app: row.via.app, tool: row.via.tool } } : {}),
          at: row._creationTime,
          ...(row.checkpoint === undefined
            ? { items: [...new Set(touched(row))] }
            : { checkpoint: row.checkpoint }),
        };
      }),
    );
  },
});

/** What one change did to each item, or `null` when it isn't kept. */
async function diffAt(ctx: QueryCtx, project: Doc<'projects'>, rev: number) {
  const rows = await ctx.db
    .query('changes')
    .withIndex('by_project_rev', q =>
      q.eq('project', project._id).eq('rev', rev),
    )
    .collect();
  const found = rows.find(row => row.checkpoint === undefined);
  if (!found) return null;
  const row = await withDetails(ctx, found);
  return { rev, kept: row.operations !== undefined, items: diffOf(row) };
}

/** What a revision changed, for agents. */
export const diffForUser = internalQuery({
  args: { userId: v.id('users'), project: v.string(), rev: v.number() },
  handler: async (ctx, { userId, project: name, rev }) => {
    const project = await requireProject(ctx, userId, name);
    const diff = await diffAt(ctx, project, rev);
    if (!diff) {
      throw new ConvexError(
        `There is no change ${rev} in the history kept for ${name}.`,
      );
    }
    return diff;
  },
});

/** What a revision changed, for the activity log. */
const diff = query({
  args: { project: v.string(), rev: v.number() },
  handler: async (ctx, { project: ref, rev }) => {
    const { owner, name } = await projectAccess(ctx, ref, 'view');
    const project = await findProject(ctx, owner, name);
    return project ? diffAt(ctx, project, rev) : null;
  },
});

/** Takes the project back to right after a revision, from the editor. */
const restore = mutation({
  args: { project: v.string(), rev: v.number() },
  handler: async (ctx, { project: ref, rev }) => {
    const { owner, name } = await projectAccess(ctx, ref, 'edit');
    const project = await requireProject(ctx, owner, name);
    return restoreTo(ctx, owner, project, rev, EDITOR);
  },
});

export const historyApi = { activity, diff, restore };
