import { ConvexError } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';

export type Shard = Doc<'shards'>;

type Item = { id: string; scene?: unknown };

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

export async function openShard(
  ctx: QueryCtx,
  owner: Id<'users'>,
  project: string,
  id: Id<'shards'>,
) {
  const shard = await ctx.db.get('shards', id);
  if (!shard || shard.owner !== owner) {
    throw new ConvexError(`There is no shard with the id ${id}.`);
  }
  if (shard.project !== project) {
    throw new ConvexError(
      `Shard ${shard.name} is for the project ${shard.project}.`,
    );
  }
  if (shard.status !== 'running') {
    throw new ConvexError(`Shard ${shard.name} is already finished.`);
  }
  return shard;
}

export async function keepClaimed(ctx: MutationCtx, id: Id<'shards'>) {
  const shard = await ctx.db.get('shards', id);
  if (shard?.claimedBy === undefined) return;
  await ctx.db.patch('shards', id, { claimedAt: Date.now() });
}
