import { ConvexError, v } from 'convex/values';
import { internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import {
  type QueryCtx,
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import { requireUser } from '../lib/access';
import { EXPORT_AGE, EXPORT_LEASE, MAX_RUNNING_JOBS } from '../lib/limits';
import { logFailure } from '../lib/log';
import { uploadUrl } from '../lib/media';
import { findProject, loadProject } from '../lib/projects';
import { confirmFile, reserveFile } from './media';

export const EXPORT_TYPE = 'video/mp4';
export const vExportScale = v.union(v.literal(1), v.literal(0.5));

const vClaim = { id: v.id('jobs'), token: v.string(), claim: v.number() };

type ExportJob = Doc<'jobs'> & { render: NonNullable<Doc<'jobs'>['render']> };

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function exportFor(
  ctx: QueryCtx,
  id: Id<'jobs'>,
  token: string,
  claim?: number,
): Promise<ExportJob> {
  const job = await ctx.db.get('jobs', id);
  if (job?.kind !== 'export' || job.render?.token !== token) {
    throw new ConvexError('This export link isn’t valid.');
  }
  if (job.status !== 'running') {
    throw new ConvexError('This export has already ended.');
  }
  if (claim !== undefined && job.render.claimedAt !== claim) {
    throw new ConvexError('Another renderer took this export over.');
  }
  return job as ExportJob;
}

export const requestForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    scale: v.optional(vExportScale),
  },
  handler: async (ctx, { userId, project, scale }) => {
    if (!(await findProject(ctx, userId, project))) {
      throw new ConvexError(`There is no project named ${project}.`);
    }
    const running = await ctx.db
      .query('jobs')
      .withIndex('by_owner_kind_status', q =>
        q.eq('owner', userId).eq('kind', 'export').eq('status', 'running'),
      )
      .take(MAX_RUNNING_JOBS);
    if (running.length >= MAX_RUNNING_JOBS) {
      throw new ConvexError(
        `${MAX_RUNNING_JOBS} exports are already running. Wait for one to finish.`,
      );
    }
    const id = await ctx.db.insert('jobs', {
      owner: userId,
      project,
      kind: 'export',
      status: 'running',
      render: { token: newToken(), scale: scale ?? 1 },
      updatedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(EXPORT_LEASE, internal.model.exports.watch, {
      id,
    });
    return id;
  },
});
export const watch = internalMutation({
  args: { id: v.id('jobs') },
  handler: async (ctx, { id }) => {
    const job = await ctx.db.get('jobs', id);
    if (job?.kind !== 'export' || job.status !== 'running' || !job.render) {
      return;
    }
    const now = Date.now();
    if (now - job._creationTime > EXPORT_AGE) {
      await ctx.db.patch('jobs', id, {
        status: 'failed',
        error:
          job.render.claimedAt === undefined
            ? 'No editor was open to render it. Ask the person to open the editor, then export again.'
            : 'The render stopped before it finished. Export again.',
        updatedAt: now,
      });
      return;
    }
    if (
      job.render.claimedAt !== undefined &&
      now - job.updatedAt > EXPORT_LEASE
    ) {
      const {
        claimedAt: _claimedAt,
        progress: _progress,
        ...render
      } = job.render;
      await ctx.db.patch('jobs', id, { render, updatedAt: now });
    }
    await ctx.scheduler.runAfter(EXPORT_LEASE, internal.model.exports.watch, {
      id,
    });
  },
});
const pending = query({
  args: {},
  handler: async ctx => {
    const owner = await requireUser(ctx);
    const jobs = await ctx.db
      .query('jobs')
      .withIndex('by_owner_kind_status', q =>
        q.eq('owner', owner).eq('kind', 'export').eq('status', 'running'),
      )
      .take(MAX_RUNNING_JOBS);
    return jobs.flatMap(job =>
      job.render && job.render.claimedAt === undefined
        ? [{ id: job._id, token: job.render.token }]
        : [],
    );
  },
});
const claim = mutation({
  args: { id: v.id('jobs'), token: v.string() },
  handler: async (ctx, { id, token }) => {
    const job = await exportFor(ctx, id, token);
    if (job.render.claimedAt !== undefined) return null;
    const stored = await loadProject(ctx, job.owner, job.project);
    if (!stored) {
      await ctx.db.patch('jobs', id, {
        status: 'failed',
        error: `There is no project named ${job.project} any more.`,
        updatedAt: Date.now(),
      });
      return null;
    }
    const now = Date.now();
    await ctx.db.patch('jobs', id, {
      render: { ...job.render, claimedAt: now, progress: 0 },
      updatedAt: now,
    });
    return {
      claim: now,
      project: job.project,
      items: stored.document.items,
      scale: job.render.scale,
      ...(stored.size ? { size: stored.size } : {}),
    };
  },
});
const progress = mutation({
  args: { ...vClaim, done: v.number() },
  handler: async (ctx, { id, token, claim, done }) => {
    const job = await exportFor(ctx, id, token, claim);
    await ctx.db.patch('jobs', id, {
      render: { ...job.render, progress: Math.min(Math.max(done, 0), 1) },
      updatedAt: Date.now(),
    });
  },
});
const reserve = mutation({
  args: { ...vClaim, hash: v.string(), size: v.number() },
  handler: async (ctx, { id, token, claim, hash, size }) => {
    const job = await exportFor(ctx, id, token, claim);
    const { key, stored } = await reserveFile(ctx, job.owner, {
      hash,
      type: EXPORT_TYPE,
      size,
      name: `${job.project}.mp4`,
    });
    await ctx.db.patch('jobs', id, {
      render: { ...job.render, hash },
      updatedAt: Date.now(),
    });
    return {
      uploadUrl: stored ? null : await uploadUrl(key, size, EXPORT_TYPE),
    };
  },
});
export const upload = internalQuery({
  args: vClaim,
  handler: async (ctx, { id, token, claim }) => {
    const job = await exportFor(ctx, id, token, claim);
    if (job.render.hash === undefined) return null;
    return ctx.db
      .query('media')
      .withIndex('by_owner_hash', q =>
        q.eq('owner', job.owner).eq('hash', job.render.hash!),
      )
      .unique();
  },
});

export const end = internalMutation({
  args: {
    id: v.id('jobs'),
    src: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { id, src, error }) => {
    const job = await ctx.db.get('jobs', id);
    if (job?.kind !== 'export' || job.status !== 'running' || !job.render) {
      return;
    }
    if (src === undefined) {
      logFailure('export.failed', {
        job: id,
        project: job.project,
        reason: error,
      });
    }
    await ctx.db.patch('jobs', id, {
      ...(src === undefined
        ? {
            status: 'failed' as const,
            error: error?.slice(0, 500) || 'The video couldn’t be rendered.',
          }
        : {
            status: 'done' as const,
            render: { ...job.render, progress: 1, src },
          }),
      updatedAt: Date.now(),
    });
  },
});
const finish = action({
  args: { ...vClaim, error: v.optional(v.string()) },
  handler: async (ctx, { id, token, claim, error }) => {
    const file = await ctx.runQuery(internal.model.exports.upload, {
      id,
      token,
      claim,
    });
    if (error !== undefined) {
      await ctx.runMutation(internal.model.exports.end, { id, error });
      return;
    }
    if (!file) throw new ConvexError('Reserve the file first.');
    try {
      const src = await confirmFile(ctx, file);
      await ctx.runMutation(internal.model.exports.end, { id, src });
    } catch (failure) {
      await ctx.runMutation(internal.model.exports.end, {
        id,
        error:
          failure instanceof ConvexError ? String(failure.data) : undefined,
      });
      throw failure;
    }
  },
});

export const exportsApi = { pending, claim, progress, reserve, finish };
