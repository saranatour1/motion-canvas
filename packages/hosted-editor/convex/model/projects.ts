import { ConvexError, v } from 'convex/values';
import { paginationOptsValidator } from 'convex/server';
import type { Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from '../_generated/server';
import { requireProject, requireUser } from '../lib/access';
import { renameProject } from './board';
import {
  DELETED_RETENTION,
  DELETED_SWEEP_SIZE,
  PROJECT_LIST_LIMIT,
  PURGE_BATCH,
  SNAPSHOT_DROP_BATCH,
  SNAPSHOT_EVERY,
  SYNC_READ_BUDGET,
} from '../lib/limits';
import {
  EDITOR,
  changesSince,
  deleteChange,
  withDetails,
} from '../lib/changes';
import {
  applyToProject,
  createProject,
  findProject,
  loadProject,
  newProjectName,
  purgeProject,
  setProjectSize,
  vItemOperation,
} from '../lib/projects';

// Each function is written once for a given user (`lib/projects.ts`), then
// wrapped twice: for the editor, as the signed-in person, and for agents,
// which come with a verified user id instead of a session.

const vProjectArgs = { name: v.string() };
const vApplyArgs = { name: v.string(), operations: v.array(vItemOperation) };

/** The signed-in person's project and its revision, or `null`. */
const load = query({
  args: vProjectArgs,
  handler: async (ctx, { name: ref }) => {
    const { owner, name } = await requireProject(ctx, ref, 'view');
    return loadProject(ctx, owner, name);
  },
});

/**
 * Applies item operations to the signed-in person's project, making it when
 * it doesn't exist yet, and returns the new revision.
 */
const apply = mutation({
  args: vApplyArgs,
  handler: async (ctx, { name: ref, operations }) => {
    const { owner, name, person } = await requireProject(ctx, ref, 'edit');
    return applyToProject(
      ctx,
      owner,
      name,
      operations,
      EDITOR,
      undefined,
      person,
    );
  },
});

/**
 * A page of the signed-in person's projects for the editor's project menu
 * and projects page: the open ones newest change first, or with `deleted`
 * the ones in Recently deleted, newest deletion first. Drafts and clips are
 * left out.
 */
const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    deleted: v.optional(v.boolean()),
  },
  handler: async (ctx, { paginationOpts, deleted }) => {
    const owner = await requireUser(ctx);
    const result = await ctx.db
      .query('projects')
      .withIndex('by_owner_listed', q =>
        deleted
          ? q.eq('owner', owner).gt('deletedAt', 0)
          : q
              .eq('owner', owner)
              .eq('deletedAt', undefined)
              .eq('clipOf', undefined)
              .eq('draftOf', undefined),
      )
      .order('desc')
      .paginate(paginationOpts);
    return {
      ...result,
      page: result.page.map(({ name, updatedAt, deletedAt, poster, size }) => ({
        name,
        updatedAt,
        ...(deletedAt === undefined ? {} : { deletedAt }),
        ...(poster ? { poster } : {}),
        ...(size ? { size } : {}),
      })),
    };
  },
});

/** One of the signed-in person's own projects, not a draft or a clip. */
async function requireOwnProject(
  ctx: QueryCtx,
  owner: Id<'users'>,
  name: string,
) {
  const project = await findProject(ctx, owner, name);
  if (!project || project.draftOf || project.clipOf) {
    throw new ConvexError(`There is no project named ${name}.`);
  }
  return project;
}

/** Renames a project, and moves its agents' jobs and issues to the new name. */
const rename = mutation({
  args: { name: v.string(), to: v.string() },
  handler: async (ctx, { name, to }) => {
    const owner = await requireUser(ctx);
    const project = await requireOwnProject(ctx, owner, name);
    const next = await newProjectName(ctx, owner, to);
    await ctx.db.patch('projects', project._id, { name: next });
    const jobs = await ctx.db
      .query('jobs')
      .withIndex('by_owner_project_kind', q =>
        q.eq('owner', owner).eq('project', name),
      )
      .collect();
    for (const job of jobs) {
      await ctx.db.patch('jobs', job._id, { project: next });
    }
    await renameProject(ctx, owner, name, next);
    return next;
  },
});

/** Copies a project under a free name, such as "Promo copy 2". */
const duplicate = mutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    const owner = await requireUser(ctx);
    await requireOwnProject(ctx, owner, name);
    for (let n = 1; ; n++) {
      const copy = n === 1 ? `${name} copy` : `${name} copy ${n}`;
      if (!(await findProject(ctx, owner, copy))) {
        return createProject(ctx, owner, copy, name);
      }
    }
  },
});

/** Moves a project to Recently deleted, or back out of it. */
const setDeleted = mutation({
  args: { name: v.string(), deleted: v.boolean() },
  handler: async (ctx, { name, deleted }) => {
    const owner = await requireUser(ctx);
    const project = await requireOwnProject(ctx, owner, name);
    await ctx.db.patch('projects', project._id, {
      deletedAt: deleted ? Date.now() : undefined,
    });
    return null;
  },
});

/** Deletes projects in Recently deleted for good. */
const purge = mutation({
  args: { names: v.array(v.string()) },
  handler: async (ctx, { names }) => {
    const owner = await requireUser(ctx);
    for (const name of names) {
      const project = await requireOwnProject(ctx, owner, name);
      if (project.deletedAt === undefined) {
        throw new ConvexError(`${name} isn't in Recently deleted.`);
      }
      await purgeProject(ctx, project);
    }
    return null;
  },
});

/** Deletes for good the projects that were in Recently deleted for 30 days. */
export const sweepDeleted = internalMutation({
  args: {},
  handler: async ctx => {
    const projects = await ctx.db
      .query('projects')
      .withIndex('by_deleted', q =>
        q.gt('deletedAt', 0).lt('deletedAt', Date.now() - DELETED_RETENTION),
      )
      .take(DELETED_SWEEP_SIZE);
    for (const project of projects) await purgeProject(ctx, project);
    if (projects.length === DELETED_SWEEP_SIZE) {
      await ctx.scheduler.runAfter(0, internal.model.projects.sweepDeleted, {});
    }
  },
});

const JOB_KINDS = ['transcribe', 'batch'] as const;

export const purgeHistory = internalMutation({
  args: {
    project: v.id('projects'),
    owner: v.optional(v.id('users')),
    name: v.optional(v.string()),
    before: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const { project, owner, name, before } = args;
    const rows = await changesSince(ctx, project, -1).take(PURGE_BATCH);
    for (const row of rows) await deleteChange(ctx, row);
    const clips = await ctx.db
      .query('projects')
      .withIndex('by_clip_of', q => q.eq('clipOf', project))
      .take(PURGE_BATCH);
    for (const clip of clips) await purgeProject(ctx, clip);
    let more = rows.length === PURGE_BATCH || clips.length === PURGE_BATCH;
    if (owner !== undefined && name !== undefined && before !== undefined) {
      for (const kind of JOB_KINDS) {
        const jobs = await ctx.db
          .query('jobs')
          .withIndex('by_owner_project_kind', q =>
            q
              .eq('owner', owner)
              .eq('project', name)
              .eq('kind', kind)
              .lt('_creationTime', before + 1),
          )
          .take(PURGE_BATCH);
        for (const job of jobs) await ctx.db.delete('jobs', job._id);
        more ||= jobs.length === PURGE_BATCH;
      }
      const shards = await ctx.db
        .query('shards')
        .withIndex('by_owner_project_group', q =>
          q.eq('owner', owner).eq('project', name),
        )
        .take(PURGE_BATCH);
      for (const shard of shards) {
        if (shard._creationTime < before + 1) {
          await ctx.db.delete('shards', shard._id);
        }
      }
    }
    if (more) {
      await ctx.scheduler.runAfter(
        0,
        internal.model.projects.purgeHistory,
        args,
      );
    }
    return null;
  },
});

/** Starts an empty project for the signed-in person, and returns its name. */
const create = mutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) =>
    createProject(ctx, await requireUser(ctx), name),
});

const vSizeArgs = { name: v.string(), width: v.number(), height: v.number() };

/** Saves the video's size with the signed-in person's project. */
const setSize = mutation({
  args: vSizeArgs,
  handler: async (ctx, { name: ref, width, height }) => {
    const { owner, name } = await requireProject(ctx, ref, 'edit');
    return setProjectSize(ctx, owner, name, { width, height });
  },
});

const head = query({
  args: vProjectArgs,
  handler: async (ctx, { name: ref }) => {
    const { owner, name } = await requireProject(ctx, ref, 'view');
    const project = await findProject(ctx, owner, name);
    if (!project) return null;
    return {
      rev: project.rev ?? 0,
      ...(project.size ? { size: project.size } : {}),
    };
  },
});

/**
 * The changes to the signed-in person's project after a revision, oldest
 * first, so an open editor can catch up without loading it again. `reload`
 * when they are too many, or some aren't kept.
 */
const since = query({
  args: { ...vProjectArgs, rev: v.number() },
  handler: async (ctx, { name: ref, rev }) => {
    const { owner, name } = await requireProject(ctx, ref, 'view');
    const project = await findProject(ctx, owner, name);
    if (!project) return null;
    const head = {
      rev: project.rev ?? 0,
      ...(project.size ? { size: project.size } : {}),
    };
    const reload = { ...head, reload: true as const };
    if (head.rev - rev > SNAPSHOT_EVERY) return reload;
    const changes: { rev: number; operations: unknown[] }[] = [];
    for await (const row of changesSince(ctx, project._id, rev)) {
      if (row.checkpoint !== undefined) continue;
      const { operations } = await withDetails(ctx, row);
      if (!operations) return reload;
      changes.push({ rev: row.rev, operations });
      const { bytesRead } = await ctx.meta.getTransactionMetrics();
      if (bytesRead.used > SYNC_READ_BUDGET) return reload;
    }
    if (changes.length !== head.rev - rev) return reload;
    return { ...head, changes };
  },
});

export const projectsApi = {
  load,
  head,
  since,
  apply,
  list,
  create,
  setSize,
  rename,
  duplicate,
  setDeleted,
  purge,
};

/** `setSize` for a user that an agent acts for. */
export const setSizeForUser = internalMutation({
  args: { userId: v.id('users'), ...vSizeArgs },
  handler: (ctx, { userId, name, width, height }) =>
    setProjectSize(ctx, userId, name, { width, height }),
});

/** `create` for a user that an agent acts for, optionally copying a project. */
export const createForUser = internalMutation({
  args: {
    userId: v.id('users'),
    name: v.string(),
    from: v.optional(v.string()),
    size: v.optional(v.object({ width: v.number(), height: v.number() })),
  },
  handler: async (ctx, { userId, name, from, size }) => {
    const project = await createProject(ctx, userId, name, from);
    if (size) await setProjectSize(ctx, userId, project, size);
    return project;
  },
});

/** `load` for a user that an agent acts for. */
export const loadForUser = internalQuery({
  args: { userId: v.id('users'), ...vProjectArgs },
  handler: (ctx, { userId, name }) => loadProject(ctx, userId, name),
});

/** The names of a user's projects, newest change first, for agents. */
export const listForUser = internalQuery({
  args: { userId: v.id('users') },
  handler: async (ctx, { userId }) => {
    const projects = await ctx.db
      .query('projects')
      .withIndex('by_owner_listed', q =>
        q
          .eq('owner', userId)
          .eq('deletedAt', undefined)
          .eq('clipOf', undefined)
          .eq('draftOf', undefined),
      )
      .order('desc')
      .take(PROJECT_LIST_LIMIT);
    return projects.map(({ name, updatedAt }) => ({ name, updatedAt }));
  },
});

export const dropSnapshot = internalMutation({
  args: { project: v.id('projects'), rev: v.number() },
  returns: v.null(),
  handler: async (ctx, { project, rev }): Promise<null> => {
    const rows = await ctx.db
      .query('snapshots')
      .withIndex('by_project_rev_part', q =>
        q.eq('project', project).eq('rev', rev),
      )
      .take(SNAPSHOT_DROP_BATCH);
    for (const row of rows) await ctx.db.delete('snapshots', row._id);
    if (rows.length === SNAPSHOT_DROP_BATCH) {
      await ctx.scheduler.runAfter(0, internal.model.projects.dropSnapshot, {
        project,
        rev,
      });
    }
    return null;
  },
});
