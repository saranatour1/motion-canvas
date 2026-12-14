import type { FunctionReference } from 'convex/server';
import type { Doc, TableNames } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import { MOVE_BATCH } from './limits';

export async function movePage<T extends TableNames>(
  ctx: MutationCtx,
  table: T,
  cursor: string | null,
  move: (ctx: MutationCtx, doc: Doc<T>) => Promise<unknown>,
  next: FunctionReference<'mutation', 'internal', { cursor: string | null }>,
) {
  const page = await ctx.db
    .query(table)
    .paginate({ cursor, numItems: MOVE_BATCH });
  for (const doc of page.page) await move(ctx, doc);
  if (!page.isDone) {
    await ctx.scheduler.runAfter(0, next, { cursor: page.continueCursor });
  }
}
