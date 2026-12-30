import { internal } from '../_generated/api';
import { type MutationCtx, internalMutation } from '../_generated/server';
import { JOB_RETENTION, JOB_SWEEP_SIZE } from '../lib/limits';

export const STALE_JOB_ERROR =
  'Nobody finished it for a week, so it was stopped.';

const TABLES = ['jobs', 'shards', 'exports'] as const;

async function sweepTable(
  ctx: MutationCtx,
  table: (typeof TABLES)[number],
  now: number,
) {
  const before = now - JOB_RETENTION;
  let full = false;
  for (const status of ['done', 'failed'] as const) {
    const rows = await ctx.db
      .query(table)
      .withIndex('by_status_updated', q =>
        q.eq('status', status).lt('updatedAt', before),
      )
      .take(JOB_SWEEP_SIZE);
    await Promise.all(rows.map(row => ctx.db.delete(table, row._id)));
    full ||= rows.length === JOB_SWEEP_SIZE;
  }
  const stale = await ctx.db
    .query(table)
    .withIndex('by_status_updated', q =>
      q.eq('status', 'running').lt('updatedAt', before),
    )
    .take(JOB_SWEEP_SIZE);
  await Promise.all(
    stale.map(row =>
      ctx.db.patch(table, row._id, {
        status: 'failed',
        error: STALE_JOB_ERROR,
        updatedAt: now,
      }),
    ),
  );
  return full || stale.length === JOB_SWEEP_SIZE;
}

export const sweep = internalMutation({
  args: {},
  handler: async ctx => {
    const now = Date.now();
    let full = false;
    for (const table of TABLES) full ||= await sweepTable(ctx, table, now);
    if (full) await ctx.scheduler.runAfter(0, internal.model.jobs.sweep, {});
  },
});
