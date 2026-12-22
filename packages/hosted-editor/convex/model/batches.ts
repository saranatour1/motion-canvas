import { defineBatchWorkerValidators, ping } from '@convex-dev/batch-worker';
import { ConvexError, v } from 'convex/values';
import { components, internal } from '../_generated/api';
import { internalMutation, internalQuery } from '../_generated/server';
import { planActions, runActions, staleMessage, stepsOf } from '../lib/actions';
import { vVia } from '../lib/changes';
import { documentOf, findProject } from '../lib/projects';
import { MAX_BATCH_ACTIONS } from '../lib/limits';
import { logFailure } from '../lib/log';
import { keepClaimed, openShard } from '../lib/shards';

// Batches of edits from agents. Each batch is a `jobs` row that waits in
// commit order; the batch worker applies them one after another, each as one
// change to its project, so many agents can edit at once without their
// writes conflicting. A batch applies whole or not at all.

/** How many batches the worker applies in one go. */
const BATCH_SIZE = 10;

const WORKER = 'edits';

/** Queues a batch of actions for a user's project, and returns its job. */
export const enqueueForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    actions: v.array(v.object({ name: v.string(), args: v.any() })),
    by: v.optional(v.string()),
    shard: v.optional(v.id('jobs')),
    expectedRev: v.optional(v.number()),
    via: v.optional(vVia),
  },
  handler: async (
    ctx,
    { userId, project, actions, by, shard, expectedRev, via },
  ) => {
    const scope = shard && (await openShard(ctx, userId, project, shard));
    if (expectedRev !== undefined) {
      // Refuses now when the project has already moved on, rather than
      // when the batch runs.
      const rev = (await findProject(ctx, userId, project))?.rev ?? 0;
      if (rev !== expectedRev) {
        throw new ConvexError(staleMessage(expectedRev, rev));
      }
    }
    if (actions.length === 0) throw new ConvexError('The batch is empty.');
    if (actions.length > MAX_BATCH_ACTIONS) {
      throw new ConvexError(
        `A batch takes at most ${MAX_BATCH_ACTIONS} actions. Split it.`,
      );
    }
    // Refuses unknown names now, rather than when the batch runs.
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
    const waiting = (
      await ctx.db
        .query('jobs')
        .withIndex('by_owner_kind_status', q =>
          q.eq('owner', userId).eq('kind', 'batch').eq('status', 'running'),
        )
        .collect()
    ).some(job => job.project === project);
    if (!waiting) {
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

/** The next batches waiting, oldest first. */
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
      return { kind: 'idle' as const };
    }
    return {
      kind: 'work' as const,
      batch: { jobs: waiting.map(row => row._id) },
      cursor: last,
    };
  },
});

/** Applies batches, each as one change, and records how each went. */
export const apply = internalMutation({
  args: vMutationArgs,
  handler: async (ctx, { jobs }) => {
    for (const id of jobs) {
      const job = await ctx.db.get('jobs', id);
      if (!job || job.status !== 'running' || !job.actions) continue;
      try {
        const scope = job.inShard
          ? await openShard(ctx, job.owner, job.project, job.inShard)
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

/** How a user's batch went. */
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

/**
 * What a batch would change in a user's project, without changing it: the
 * project's revision, the items as they would be after it and the ids it
 * would remove. Throws as the batch would.
 */
export const previewForUser = internalQuery({
  args: {
    userId: v.id('users'),
    project: v.string(),
    actions: v.array(v.object({ name: v.string(), args: v.any() })),
    shard: v.optional(v.id('jobs')),
  },
  handler: async (ctx, { userId, project, actions, shard }) => {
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
    return { rev: stored?.rev ?? 0, changed, removed };
  },
});
