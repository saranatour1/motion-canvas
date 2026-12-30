import { defineBatchWorkerValidators, ping } from '@convex-dev/batch-worker';
import { ConvexError, v } from 'convex/values';
import { components, internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import {
  type QueryCtx,
  internalMutation,
  internalQuery,
} from '../_generated/server';
import { checkFresh, planActions, runActions, stepsOf } from '../lib/actions';
import { vVia } from '../lib/changes';
import { documentOf, findProject, revOf } from '../lib/projects';
import { MAX_BATCH_ACTIONS } from '../lib/limits';
import { logFailure } from '../lib/log';
import { keepClaimed, openShard } from '../lib/shards';

const BATCH_SIZE = 10;

async function batchRunning(
  ctx: QueryCtx,
  owner: Id<'users'>,
  project: string,
) {
  const running = ctx.db
    .query('jobs')
    .withIndex('by_owner_kind_status', q =>
      q.eq('owner', owner).eq('kind', 'batch').eq('status', 'running'),
    );
  for await (const job of running) if (job.project === project) return true;
  return false;
}

const WORKER = 'edits';

export const enqueueForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    actions: v.array(v.object({ name: v.string(), args: v.any() })),
    by: v.optional(v.string()),
    shard: v.optional(v.id('shards')),
    expectedRev: v.optional(v.number()),
    via: v.optional(vVia),
  },
  handler: async (
    ctx,
    { userId, project, actions, by, shard, expectedRev, via },
  ) => {
    const scope = shard && (await openShard(ctx, userId, project, shard));
    if (actions.length === 0) throw new ConvexError('The batch is empty.');
    if (actions.length > MAX_BATCH_ACTIONS) {
      throw new ConvexError(
        `A batch takes at most ${MAX_BATCH_ACTIONS} actions. Split it.`,
      );
    }
    const steps = stepsOf(actions);
    if (shard) await keepClaimed(ctx, shard);
    const author =
      by ??
      (scope && scope.claimedBy !== undefined ? scope.claimedBy : undefined);
    const row = {
      owner: userId,
      project,
      kind: 'batch' as const,
      actions,
      ...(author === undefined ? {} : { by: author }),
      ...(shard === undefined ? {} : { inShard: shard }),
      ...(via === undefined ? {} : { via }),
      updatedAt: Date.now(),
    };
    if (!(await batchRunning(ctx, userId, project))) {
      const { rev } = await runActions(
        ctx,
        userId,
        project,
        steps,
        author,
        scope || undefined,
        expectedRev,
        via,
      );
      const job = await ctx.db.insert('jobs', { ...row, status: 'done', rev });
      return { job, rev };
    }
    const job = await ctx.db.insert('jobs', {
      ...row,
      status: 'running',
      ...(expectedRev === undefined ? {} : { expectedRev }),
      queuedAt: ctx.db.vars.commitTs,
    });
    await ping(ctx, components.batchWorker, {
      name: WORKER,
      workQuery: internal.model.batches.next,
      workerMutation: internal.model.batches.apply,
    });
    return { job };
  },
});

const { vQueryArgs, vQueryReturns, vMutationArgs } =
  defineBatchWorkerValidators({
    batch: { jobs: v.array(v.id('jobs')) },
  });

export const next = internalQuery({
  args: vQueryArgs,
  returns: vQueryReturns,
  handler: async (ctx, { cursor }) => {
    const rows = await ctx.db
      .query('jobs')
      .withIndex('by_queue', q => q.gte('queuedAt', cursor ?? 0n))
      .take(BATCH_SIZE);
    const waiting = rows.filter(row => row.status === 'running');
    const last = rows.at(-1)?.queuedAt;
    if (waiting.length === 0 || last === undefined) {
      return { kind: 'idle' as const, cooldownMs: 0 };
    }
    return {
      kind: 'work' as const,
      batch: { jobs: waiting.map(row => row._id) },
      cursor: last,
    };
  },
});

export const apply = internalMutation({
  args: vMutationArgs,
  handler: async (ctx, { jobs }) => {
    for (const id of jobs) {
      const job = await ctx.db.get('jobs', id);
      if (!job || job.status !== 'running' || !job.actions) continue;
      try {
        const shard = job.inShard && ctx.db.normalizeId('shards', job.inShard);
        if (job.inShard && !shard) throw new ConvexError('The shard is gone.');
        const scope = shard
          ? await openShard(ctx, job.owner, job.project, shard)
          : undefined;
        const { rev } = await runActions(
          ctx,
          job.owner,
          job.project,
          stepsOf(job.actions),
          job.by,
          scope,
          job.expectedRev,
          job.via,
        );
        await ctx.db.patch('jobs', id, {
          status: 'done',
          rev,
          updatedAt: Date.now(),
        });
      } catch (error) {
        logFailure('batch.failed', { job: id, project: job.project }, error);
        await ctx.db.patch('jobs', id, {
          status: 'failed',
          error:
            error instanceof ConvexError ? String(error.data) : String(error),
          updatedAt: Date.now(),
        });
      }
    }
  },
});

export const batchForUser = internalQuery({
  args: { userId: v.id('users'), id: v.id('jobs') },
  handler: async (ctx, { userId, id }) => {
    const job = await ctx.db.get('jobs', id);
    if (!job || job.owner !== userId || job.kind !== 'batch') return null;
    return {
      status: job.status,
      ...(job.rev === undefined ? {} : { rev: job.rev }),
      ...(job.error === undefined ? {} : { error: job.error }),
    };
  },
});

export const previewForUser = internalQuery({
  args: {
    userId: v.id('users'),
    project: v.string(),
    actions: v.array(v.object({ name: v.string(), args: v.any() })),
    shard: v.optional(v.id('shards')),
    expectedRev: v.optional(v.number()),
  },
  handler: async (ctx, { userId, project, actions, shard, expectedRev }) => {
    const scope = shard && (await openShard(ctx, userId, project, shard));
    if (actions.length === 0) throw new ConvexError('The batch is empty.');
    if (actions.length > MAX_BATCH_ACTIONS) {
      throw new ConvexError(
        `A batch takes at most ${MAX_BATCH_ACTIONS} actions. Split it.`,
      );
    }
    const stored = await findProject(ctx, userId, project);
    const { changed, removed } = planActions(
      (await documentOf(ctx, stored)).items,
      stepsOf(actions),
      scope || undefined,
    );
    if (expectedRev !== undefined) {
      await checkFresh(ctx, stored, expectedRev, changed, removed);
    }
    return { rev: stored ? await revOf(ctx, stored) : 0, changed, removed };
  },
});
