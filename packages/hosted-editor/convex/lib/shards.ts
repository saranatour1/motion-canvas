import { ConvexError } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';

// What a shard lets an agent change. A coordinating agent splits a job into
// shards by scene or by items; an agent that claims one may only change
// items in its scene, and only its items when it lists some. Items it adds
// itself are its own. `from` and `to` are guidance for the agent: seconds of
// the scene its work is about.

export type Shard = NonNullable<Doc<'jobs'>['shard']>;

export const ASKS = 'Asks from the editor';

type Item = { id: string; scene?: unknown };

/**
 * Why changing `before` into `after` goes outside the shard, or `null` when
 * it stays inside.
 */
export function outsideShard(
  shard: Shard,
  before: readonly Item[],
  after: readonly Item[],
): string | null {
  const ids = new Set([...before, ...after].map(item => item.id));
  for (const id of ids) {
    const was = before.find(item => item.id === id);
    const is = after.find(item => item.id === id);
    if (was === is || JSON.stringify(was) === JSON.stringify(is)) continue;
    for (const item of [was, is]) {
      if (item && shard.scene !== undefined && item.scene !== shard.scene) {
        return `Item ${id} isn't in scene ${shard.scene}, so shard ${shard.name} can't change it.`;
      }
    }
    if (was && shard.items && !shard.items.includes(id)) {
      return `Item ${id} isn't one of shard ${shard.name}'s items, so it can't change it.`;
    }
  }
  return null;
}

/** A user's shard that is still being worked on, or an error. */
export async function openShard(
  ctx: QueryCtx,
  owner: Id<'users'>,
  project: string,
  id: Id<'jobs'>,
) {
  const job = await ctx.db.get('jobs', id);
  if (!job || job.owner !== owner || !job.shard) {
    throw new ConvexError(`There is no shard with the id ${id}.`);
  }
  if (job.project !== project) {
    throw new ConvexError(
      `Shard ${job.shard.name} is for the project ${job.project}.`,
    );
  }
  if (job.status !== 'running') {
    throw new ConvexError(`Shard ${job.shard.name} is already finished.`);
  }
  return job.shard;
}

export async function keepClaimed(ctx: MutationCtx, id: Id<'jobs'>) {
  const job = await ctx.db.get('jobs', id);
  if (job?.shard?.claimedBy === undefined) return;
  await ctx.db.patch('jobs', id, {
    shard: { ...job.shard, claimedAt: Date.now() },
  });
}
