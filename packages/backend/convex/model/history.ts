import {
  applyOperations,
  diffItems,
} from '@motion-canvas/editor-react/operations';
import { ConvexError, type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import {
  type MutationCtx,
  type QueryCtx,
  action,
  internalMutation,
  internalQuery,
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
  touched,
  vItemDiff,
  vVia,
  withDetails,
} from '../lib/changes';
import { MAX_KEPT_CHANGES } from '../lib/limits';
import { legacyItemsAt } from '../lib/snapshots';
import {
  applyToProject,
  deleteProject,
  documentOf,
  findProject,
  insertProject,
  revOf,
} from '../lib/projects';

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
      rev: await revOf(ctx, project),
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
    const rev = await revOf(ctx, project);
    const change = await ctx.db.insert('changes', {
      project: project._id,
      rev,
      by: by ?? 'agent',
      checkpoint: name,
    });
    await ctx.scheduler.runAfter(0, internal.model.checkpoints.save, {
      change,
    });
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
  if (
    target < (await revOf(ctx, project)) &&
    (!oldest || oldest.rev > target + 1)
  ) {
    throw new ConvexError(
      `Revision ${target} is older than the history kept, so the project can't go back to it.`,
    );
  }
}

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
      : { rev: await revOf(ctx, project) };
  return { rev, undone, kept };
}

async function keptItemsAt(
  ctx: QueryCtx,
  project: Doc<'projects'>,
  items: Item[],
  target: number,
) {
  await requireKept(ctx, project, target);
  return itemsAt(items, await detailedSince(ctx, project._id, target));
}

async function legacyCheckpointAt(
  ctx: QueryCtx,
  project: Doc<'projects'>,
  target: number,
) {
  const rows = await ctx.db
    .query('changes')
    .withIndex('by_project_rev', q =>
      q.eq('project', project._id).eq('rev', target),
    )
    .take(MAX_KEPT_CHANGES);
  const marker = rows.find(row => row.checkpoint !== undefined);
  return marker ? legacyItemsAt(ctx, marker) : null;
}

async function restoreTo(
  ctx: MutationCtx,
  userId: Id<'users'>,
  project: Doc<'projects'>,
  target: number,
  by: string,
  via?: Via,
  saved?: Item[],
) {
  const items = (await documentOf(ctx, project)).items as Item[];
  const before =
    saved ??
    (await legacyCheckpointAt(ctx, project, target)) ??
    (await keptItemsAt(ctx, project, items, target));
  if (typeof before === 'string') throw new ConvexError(before);
  const operations = diffItems(items, before);
  if (operations.length === 0) return { rev: await revOf(ctx, project) };
  return applyToProject(ctx, userId, project.name, operations, by, via);
}

export const restoreForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    checkpoint: v.optional(v.string()),
    rev: v.optional(v.number()),
    only: v.optional(v.string()),
    by: v.optional(v.string()),
    via: v.optional(vVia),
    saved: v.optional(v.array(v.any())),
  },
  handler: async (
    ctx,
    { userId, project: name, checkpoint, rev, only, by, via, saved },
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
      ? restoreTo(ctx, userId, project, target, by ?? 'agent', via, saved)
      : undoOnly(ctx, userId, project, target, only, by ?? 'agent', via);
  },
});

const draftName = (project: string, draft: string) => `${project}~${draft}`;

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
        baseRev: await revOf(ctx, project),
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

export const discardDraftForUser = internalMutation({
  args: { userId: v.id('users'), draft: v.string() },
  handler: async (ctx, { userId, draft: name }) => {
    const { draft } = await requireDraft(ctx, userId, name);
    await drop(ctx, draft);
    return null;
  },
});

const vActivityBase = {
  rev: v.number(),
  by: v.string(),
  person: v.optional(v.string()),
  via: v.optional(v.object({ app: v.string(), tool: v.string() })),
  at: v.number(),
};

const activity = query({
  args: { project: v.string(), limit: v.optional(v.number()) },
  returns: v.array(
    v.union(
      v.object({ ...vActivityBase, items: v.array(v.string()) }),
      v.object({ ...vActivityBase, checkpoint: v.string() }),
    ),
  ),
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

const diff = query({
  args: { project: v.string(), rev: v.number() },
  returns: v.union(
    v.object({ rev: v.number(), kept: v.boolean(), items: v.array(vItemDiff) }),
    v.null(),
  ),
  handler: async (ctx, { project: ref, rev }) => {
    const { owner, name } = await projectAccess(ctx, ref, 'view');
    const project = await findProject(ctx, owner, name);
    return project ? diffAt(ctx, project, rev) : null;
  },
});

export const restoreAt = internalMutation({
  args: {
    project: v.string(),
    rev: v.number(),
    saved: v.optional(v.array(v.any())),
  },
  handler: async (ctx, { project: ref, rev, saved }) => {
    const { owner, name } = await projectAccess(ctx, ref, 'edit');
    const project = await requireProject(ctx, owner, name);
    return restoreTo(ctx, owner, project, rev, EDITOR, undefined, saved);
  },
});

export const fileAt = internalQuery({
  args: { project: v.string(), rev: v.number() },
  handler: async (ctx, { project: ref, rev }) => {
    const { owner, name } = await projectAccess(ctx, ref, 'edit');
    const project = await findProject(ctx, owner, name);
    if (!project) return null;
    const rows = await ctx.db
      .query('changes')
      .withIndex('by_project_rev', q =>
        q.eq('project', project._id).eq('rev', rev),
      )
      .take(MAX_KEPT_CHANGES);
    return rows.find(row => row.file)?.file ?? null;
  },
});

const restore = action({
  args: { project: v.string(), rev: v.number() },
  returns: v.object({ rev: v.number() }),
  handler: async (ctx, args): Promise<{ rev: number }> => {
    const file = await ctx.runQuery(internal.model.history.fileAt, args);
    const blob = file && (await ctx.storage.get(file));
    return ctx.runMutation(internal.model.history.restoreAt, {
      ...args,
      ...(blob ? { saved: JSON.parse(await blob.text()) } : {}),
    });
  },
});

export const historyApi = { activity, diff, restore };
