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
import { MAX_ASK_LENGTH, MAX_SHARDS, SHARD_CLAIM_TIMEOUT } from '../lib/limits';
import { findProject } from '../lib/projects';
import { ASKS } from '../lib/shards';

// Splitting a job among agents. A coordinating agent cuts the work into
// shards (by scene, items or time) in a named group; each worker agent claims
// the next open shard, edits only what it covers, and finishes it with a
// report the coordinator reads back. Shards are `jobs` rows.

const vShardInput = v.object({
  name: v.string(),
  task: v.string(),
  scene: v.optional(v.string()),
  items: v.optional(v.array(v.string())),
  from: v.optional(v.number()),
  to: v.optional(v.number()),
});

const view = (job: Doc<'jobs'>) => {
  const { group, ...shard } = job.shard!;
  return {
    id: job._id,
    group,
    ...(group === ASKS ? { ask: true } : {}),
    status:
      job.status === 'running'
        ? shard.claimedBy === undefined
          ? ('open' as const)
          : ('claimed' as const)
        : job.status,
    ...shard,
    ...(job.rev === undefined ? {} : { rev: job.rev }),
  };
};

const isOpen = (job: Doc<'jobs'>, now: number) =>
  job.status === 'running' &&
  (job.shard!.claimedBy === undefined ||
    (job.shard!.claimedAt ?? 0) < now - SHARD_CLAIM_TIMEOUT);

async function shardsOf(
  ctx: QueryCtx,
  owner: Id<'users'>,
  project: string,
  group?: string,
) {
  const shards = await ctx.db
    .query('jobs')
    .withIndex('by_owner_project_kind', q =>
      q.eq('owner', owner).eq('project', project).eq('kind', 'shard'),
    )
    .collect();
  return group === undefined
    ? shards
    : shards.filter(shard => shard.shard?.group === group);
}

/** Splits work on a project into shards for other agents to claim. */
export const createForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    group: v.string(),
    shards: v.array(vShardInput),
  },
  handler: async (ctx, { userId, project, group, shards }) => {
    if (group === ASKS) {
      throw new ConvexError(
        `The group ${ASKS} holds the person's asks. Name yours another way.`,
      );
    }
    if (shards.length === 0) throw new ConvexError('Give at least one shard.');
    if (shards.length > MAX_SHARDS) {
      throw new ConvexError(`A group takes at most ${MAX_SHARDS} shards.`);
    }
    const taken = new Set(
      (await shardsOf(ctx, userId, project, group)).map(job => job.shard!.name),
    );
    const created = [];
    for (const shard of shards) {
      if (taken.has(shard.name)) {
        throw new ConvexError(
          `Group ${group} already has a shard named ${shard.name}.`,
        );
      }
      taken.add(shard.name);
      const id = await ctx.db.insert('jobs', {
        owner: userId,
        project,
        kind: 'shard',
        status: 'running',
        shard: { group, ...shard },
        updatedAt: Date.now(),
      });
      created.push({ id, name: shard.name });
    }
    return created;
  },
});

/**
 * Gives an agent the next open shard of a group, oldest first, or the one it
 * already holds. A shard held longer than the claim timeout without being
 * finished is open again. `null` when none is left.
 */
export const claimForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    group: v.string(),
    agent: v.string(),
  },
  handler: async (ctx, { userId, project, group, agent }) => {
    const running = (await shardsOf(ctx, userId, project, group)).filter(
      job => job.status === 'running',
    );
    const held = running.find(job => job.shard!.claimedBy === agent);
    if (held) return view(held);
    const now = Date.now();
    const next = running.find(job => isOpen(job, now));
    if (!next) return null;
    const shard = { ...next.shard!, claimedBy: agent, claimedAt: now };
    await ctx.db.patch('jobs', next._id, { shard, updatedAt: now });
    return view({ ...next, shard });
  },
});

/** Finishes a shard with a report for the coordinator. */
export const finishForUser = internalMutation({
  args: {
    userId: v.id('users'),
    id: v.id('jobs'),
    result: v.string(),
    failed: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, id, result, failed }) => {
    const job = await ctx.db.get('jobs', id);
    if (!job || job.owner !== userId || !job.shard) {
      throw new ConvexError(`There is no shard with the id ${id}.`);
    }
    if (job.status !== 'running') {
      throw new ConvexError(`Shard ${job.shard.name} is already finished.`);
    }
    const project = await findProject(ctx, userId, job.project);
    await ctx.db.patch('jobs', id, {
      status: failed ? 'failed' : 'done',
      shard: { ...job.shard, result },
      rev: project?.rev ?? 0,
      updatedAt: Date.now(),
    });
    return await asksOf(ctx, userId, job.project);
  },
});

async function asksOf(ctx: QueryCtx, owner: Id<'users'>, project: string) {
  return (await shardsOf(ctx, owner, project, ASKS))
    .filter(
      job => job.status === 'running' && job.shard!.claimedBy === undefined,
    )
    .map(job => ({ id: job._id, task: job.shard!.task }));
}

export const asksForUser = internalQuery({
  args: { userId: v.id('users'), project: v.string() },
  handler: (ctx, { userId, project }) => asksOf(ctx, userId, project),
});

/** A project's shards, in the order they were made, with their reports. */
export const listForUser = internalQuery({
  args: {
    userId: v.id('users'),
    project: v.string(),
    group: v.optional(v.string()),
  },
  handler: async (ctx, { userId, project, group }) =>
    (await shardsOf(ctx, userId, project, group)).map(view),
});

/** A project's shards, as the editor shows them, oldest first. */
const forProject = query({
  args: { project: v.string() },
  handler: async (ctx, { project: ref }) => {
    const { owner, name } = await requireProject(ctx, ref, 'view');
    return (await shardsOf(ctx, owner, name)).map(view);
  },
});

const nameOf = (task: string) => {
  const words = task.split(/\s+/).slice(0, 8).join(' ');
  return words.length < task.length ? `${words}…` : words;
};

const ask = mutation({
  args: { project: v.string(), task: v.string() },
  handler: async (ctx, { project: ref, task }) => {
    const { owner, name: project } = await requireProject(ctx, ref, 'edit');
    const text = task.trim();
    if (!text) throw new ConvexError('Write what you want the agents to do.');
    if (text.length > MAX_ASK_LENGTH) {
      throw new ConvexError(
        `An ask takes at most ${MAX_ASK_LENGTH} characters.`,
      );
    }
    return await ctx.db.insert('jobs', {
      owner,
      project,
      kind: 'shard',
      status: 'running',
      shard: { group: ASKS, name: nameOf(text), task: text },
      updatedAt: Date.now(),
    });
  },
});

const cancel = mutation({
  args: { id: v.id('jobs') },
  handler: async (ctx, { id }) => {
    const owner = await requireUser(ctx);
    const job = await ctx.db.get('jobs', id);
    if (!job || job.owner !== owner || job.shard?.group !== ASKS) {
      throw new ConvexError('This ask is gone.');
    }
    if (!isOpen(job, Date.now())) {
      throw new ConvexError('An agent already took this ask.');
    }
    await ctx.db.delete('jobs', id);
    return null;
  },
});

/** Opens a failed shard again, for the next agent to claim. */
const retry = mutation({
  args: { id: v.id('jobs') },
  handler: async (ctx, { id }) => {
    const owner = await requireUser(ctx);
    const job = await ctx.db.get('jobs', id);
    if (!job || job.owner !== owner || !job.shard) {
      throw new ConvexError('This checkpoint is gone.');
    }
    if (job.status !== 'failed') {
      throw new ConvexError(`${job.shard.name} didn't fail.`);
    }
    const {
      claimedBy: _by,
      claimedAt: _at,
      result: _result,
      ...shard
    } = job.shard;
    await ctx.db.patch('jobs', id, {
      status: 'running',
      shard,
      rev: undefined,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const shardsApi = { forProject, retry, ask, cancel };
