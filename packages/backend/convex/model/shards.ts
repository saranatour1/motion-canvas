import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import {
  type QueryCtx,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import { requireProject, requireUser } from '../lib/access';
import { MAX_SHARDS, SHARD_CLAIM_TIMEOUT } from '../lib/limits';
import { findProject, revOf } from '../lib/projects';

const vShardInput = v.object({
  name: v.string(),
  task: v.string(),
  scene: v.optional(v.string()),
  items: v.optional(v.array(v.string())),
  from: v.optional(v.number()),
  to: v.optional(v.number()),
});

export const vShard = v.object({
  id: v.id('shards'),
  group: v.string(),
  name: v.string(),
  task: v.string(),
  status: v.union(
    v.literal('open'),
    v.literal('claimed'),
    v.literal('done'),
    v.literal('failed'),
  ),
  scene: v.optional(v.string()),
  items: v.optional(v.array(v.string())),
  from: v.optional(v.number()),
  to: v.optional(v.number()),
  claimedBy: v.optional(v.string()),
  claimedAt: v.optional(v.number()),
  result: v.optional(v.string()),
  rev: v.optional(v.number()),
  ask: v.optional(v.boolean()),
});

const view = ({
  _id,
  _creationTime,
  owner: _owner,
  project: _project,
  updatedAt: _updatedAt,
  error: _error,
  status,
  ...shard
}: Doc<'shards'>) => ({
  id: _id,
  ...shard,
  status:
    status === 'running'
      ? shard.claimedBy === undefined
        ? ('open' as const)
        : ('claimed' as const)
      : status,
});

const isOpen = (shard: Doc<'shards'>, now: number) =>
  shard.status === 'running' &&
  (shard.claimedBy === undefined ||
    (shard.claimedAt ?? 0) < now - SHARD_CLAIM_TIMEOUT);

function shardsOf(
  ctx: QueryCtx,
  owner: Id<'users'>,
  project: string,
  group?: string,
) {
  return ctx.db
    .query('shards')
    .withIndex('by_owner_project_group', q =>
      group === undefined
        ? q.eq('owner', owner).eq('project', project)
        : q.eq('owner', owner).eq('project', project).eq('group', group),
    );
}

async function viewsOf(
  ctx: QueryCtx,
  owner: Id<'users'>,
  project: string,
  group?: string,
) {
  const views = [];
  for await (const shard of shardsOf(ctx, owner, project, group)) {
    views.push(view(shard));
  }
  return views;
}

export const createForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    group: v.string(),
    shards: v.array(vShardInput),
  },
  handler: async (ctx, { userId, project, group, shards }) => {
    if (shards.length === 0) throw new ConvexError('Give at least one shard.');
    if (shards.length > MAX_SHARDS) {
      throw new ConvexError(`A group takes at most ${MAX_SHARDS} shards.`);
    }
    const taken = new Set<string>();
    for await (const shard of shardsOf(ctx, userId, project, group)) {
      taken.add(shard.name);
    }
    const created = [];
    for (const shard of shards) {
      if (taken.has(shard.name)) {
        throw new ConvexError(
          `Group ${group} already has a shard named ${shard.name}.`,
        );
      }
      taken.add(shard.name);
      const id = await ctx.db.insert('shards', {
        owner: userId,
        project,
        group,
        ...shard,
        status: 'running',
        updatedAt: Date.now(),
      });
      created.push({ id, name: shard.name });
    }
    return created;
  },
});

export const claimForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    group: v.string(),
    agent: v.string(),
  },
  handler: async (ctx, { userId, project, group, agent }) => {
    const now = Date.now();
    let next: Doc<'shards'> | undefined;
    for await (const shard of shardsOf(ctx, userId, project, group)) {
      if (shard.status !== 'running') continue;
      if (shard.claimedBy === agent) return view(shard);
      next ??= isOpen(shard, now) ? shard : undefined;
    }
    if (!next) return null;
    const claim = { claimedBy: agent, claimedAt: now, updatedAt: now };
    await ctx.db.patch('shards', next._id, claim);
    return view({ ...next, ...claim });
  },
});

export const finishForUser = internalMutation({
  args: {
    userId: v.id('users'),
    id: v.id('shards'),
    result: v.string(),
    failed: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, id, result, failed }) => {
    const shard = await ctx.db.get('shards', id);
    if (!shard || shard.owner !== userId) {
      throw new ConvexError(`There is no shard with the id ${id}.`);
    }
    if (shard.status !== 'running') {
      throw new ConvexError(`Shard ${shard.name} is already finished.`);
    }
    const project = await findProject(ctx, userId, shard.project);
    await ctx.db.patch('shards', id, {
      status: failed ? 'failed' : 'done',
      result,
      rev: project ? await revOf(ctx, project) : 0,
      updatedAt: Date.now(),
    });
    return shard.project;
  },
});

export const listForUser = internalQuery({
  args: {
    userId: v.id('users'),
    project: v.string(),
    group: v.optional(v.string()),
  },
  handler: async (ctx, { userId, project, group }) =>
    viewsOf(ctx, userId, project, group),
});

const forProject = query({
  args: { project: v.string() },
  returns: v.array(vShard),
  handler: async (ctx, { project: ref }) => {
    const { owner, name } = await requireProject(ctx, ref, 'view');
    return viewsOf(ctx, owner, name);
  },
});

const retry = mutation({
  args: { id: v.id('shards') },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const owner = await requireUser(ctx);
    const shard = await ctx.db.get('shards', id);
    if (!shard || shard.owner !== owner) {
      throw new ConvexError('This checkpoint is gone.');
    }
    if (shard.status !== 'failed') {
      throw new ConvexError(`${shard.name} didn't fail.`);
    }
    await ctx.db.patch('shards', id, {
      status: 'running',
      claimedBy: undefined,
      claimedAt: undefined,
      result: undefined,
      rev: undefined,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const shardsApi = { forProject, retry };
