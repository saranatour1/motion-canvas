import { internal } from '../_generated/api';
import { internalMutation } from '../_generated/server';
import { JOB_RETENTION, JOB_SWEEP_SIZE } from '../lib/limits';

export const sweep = internalMutation({
  args: {},
  handler: async ctx => {
    const before = Date.now() - JOB_RETENTION;
    let full = false;
    for (const status of ['done', 'failed'] as const) {
      const jobs = await ctx.db
        .query('jobs')
        .withIndex('by_status_updated', q =>
          q.eq('status', status).lt('updatedAt', before),
        )
        .take(JOB_SWEEP_SIZE);
      await Promise.all(jobs.map(job => ctx.db.delete('jobs', job._id)));
      full ||= jobs.length === JOB_SWEEP_SIZE;
    }
    if (full) await ctx.scheduler.runAfter(0, internal.model.jobs.sweep, {});
  },
});
