import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { internal } from '../_generated/api';
import { JOB_RETENTION, JOB_SWEEP_SIZE } from '../lib/limits';
import { STALE_JOB_ERROR } from '../model/jobs';
import { setup, type Test } from './test.setup';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const day = 24 * 60 * 60 * 1000;

async function addJobs(
  t: Test,
  count: number,
  status: 'running' | 'done' | 'failed',
  age: number,
) {
  const owner = await t.run(ctx => ctx.db.insert('users', { name: 'sam' }));
  await t.run(async ctx => {
    for (let i = 0; i < count; i++) {
      await ctx.db.insert('jobs', {
        owner,
        project: 'demo',
        kind: 'batch',
        status,
        updatedAt: Date.now() - age,
      });
    }
  });
}

const statuses = (t: Test) =>
  t.run(async ctx =>
    (await ctx.db.query('jobs').collect()).map(job => job.status).sort(),
  );

test('deletes finished jobs older than the retention, keeps the rest', async () => {
  const t = setup();
  await addJobs(t, 1, 'done', JOB_RETENTION + day);
  await addJobs(t, 1, 'failed', JOB_RETENTION + day);
  await addJobs(t, 1, 'done', day);
  await addJobs(t, 1, 'failed', day);
  await addJobs(t, 1, 'running', day);
  await t.mutation(internal.model.jobs.sweep, {});
  expect(await statuses(t)).toEqual(['done', 'failed', 'running']);
});

test('stops jobs left running for a week, then deletes them a week later', async () => {
  const t = setup();
  await addJobs(t, 1, 'running', JOB_RETENTION + day);
  await t.mutation(internal.model.jobs.sweep, {});
  const [job] = await t.run(ctx => ctx.db.query('jobs').collect());
  expect(job).toMatchObject({ status: 'failed', error: STALE_JOB_ERROR });
  vi.advanceTimersByTime(JOB_RETENTION + day);
  await t.mutation(internal.model.jobs.sweep, {});
  expect(await statuses(t)).toEqual([]);
});

test('keeps sweeping until every old job is gone', async () => {
  const t = setup();
  await addJobs(t, JOB_SWEEP_SIZE + 3, 'done', JOB_RETENTION + day);
  await t.mutation(internal.model.jobs.sweep, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await statuses(t)).toEqual([]);
});
