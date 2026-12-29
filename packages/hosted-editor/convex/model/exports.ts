import { ConvexError, v } from 'convex/values';
import { internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import {
  type MutationCtx,
  type QueryCtx,
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import { requireUser } from '../lib/access';
import { appOrigins } from '../lib/appUrl';
import {
  browserRunReady,
  closeBrowser,
  openBrowser,
  openPage,
  touchBrowser,
} from '../lib/browserRun';
import {
  EXPORT_AGE,
  EXPORT_HANDOFF,
  EXPORT_LEASE,
  MAX_RUNNING_JOBS,
} from '../lib/limits';
import { logFailure } from '../lib/log';
import { uploadUrl } from '../lib/media';
import { findProject, loadProject } from '../lib/projects';
import { confirmFile, reserveFile } from './media';

export const EXPORT_TYPE = 'video/mp4';
export const vExportScale = v.union(v.literal(1), v.literal(0.5));

const vClaim = { id: v.id('jobs'), token: v.string(), claim: v.number() };

type ExportJob = Doc<'jobs'> & { render: NonNullable<Doc<'jobs'>['render']> };

async function withoutBrowser(ctx: MutationCtx, job: ExportJob) {
  const { session, ...render } = job.render;
  if (session !== undefined) {
    await ctx.scheduler.runAfter(0, internal.model.exports.closeSession, {
      session,
    });
  }
  return render;
}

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
    if (browserRunReady()) {
      await ctx.scheduler.runAfter(
        EXPORT_HANDOFF,
        internal.model.exports.launch,
        { id },
      );
    }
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
        render: await withoutBrowser(ctx, job as ExportJob),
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
      if (browserRunReady()) {
        await ctx.scheduler.runAfter(0, internal.model.exports.launch, { id });
      }
    } else if (job.render.session !== undefined) {
      await ctx.scheduler.runAfter(0, internal.model.exports.touchSession, {
        session: job.render.session,
      });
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
  args: {
    id: v.id('jobs'),
    token: v.string(),
    session: v.optional(v.string()),
  },
  handler: async (ctx, { id, token, session }) => {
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
    const render =
      session === job.render.session
        ? job.render
        : await withoutBrowser(ctx, job);
    await ctx.db.patch('jobs', id, {
      render: { ...render, claimedAt: now, progress: 0 },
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
    const render = await withoutBrowser(ctx, job as ExportJob);
    await ctx.db.patch('jobs', id, {
      ...(src === undefined
        ? {
            status: 'failed' as const,
            render,
            error: error?.slice(0, 500) || 'The video couldn’t be rendered.',
          }
        : {
            status: 'done' as const,
            render: { ...render, progress: 1, src },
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

export const toLaunch = internalQuery({
  args: { id: v.id('jobs') },
  handler: async (ctx, { id }) => {
    const job = await ctx.db.get('jobs', id);
    return job?.kind === 'export' &&
      job.status === 'running' &&
      job.render &&
      job.render.claimedAt === undefined
      ? { token: job.render.token, session: job.render.session }
      : null;
  },
});

export const attach = internalMutation({
  args: { id: v.id('jobs'), session: v.string(), was: v.optional(v.string()) },
  handler: async (ctx, { id, session, was }) => {
    const job = await ctx.db.get('jobs', id);
    if (
      job?.kind !== 'export' ||
      job.status !== 'running' ||
      !job.render ||
      job.render.claimedAt !== undefined ||
      job.render.session !== was
    ) {
      return false;
    }
    await ctx.db.patch('jobs', id, { render: { ...job.render, session } });
    return true;
  },
});

export const launch = internalAction({
  args: { id: v.id('jobs') },
  handler: async (ctx, { id }) => {
    const job = await ctx.runQuery(internal.model.exports.toLaunch, { id });
    if (!job) return;
    if (job.session !== undefined) {
      await closeBrowser(job.session).catch(() => {});
    }
    try {
      const session = await openBrowser();
      const attached = await ctx.runMutation(internal.model.exports.attach, {
        id,
        session,
        ...(job.session === undefined ? {} : { was: job.session }),
      });
      if (!attached) {
        await closeBrowser(session);
        return;
      }
      const page = new URL('/render', appOrigins()[0]);
      page.searchParams.set('job', id);
      page.searchParams.set('token', job.token);
      page.searchParams.set('session', session);
      await openPage(session, page.href);
    } catch (error) {
      logFailure('export.launch', { job: id }, error);
    }
  },
});

export const touchSession = internalAction({
  args: { session: v.string() },
  handler: async (_, { session }) => {
    await touchBrowser(session).catch(() => {});
  },
});

export const closeSession = internalAction({
  args: { session: v.string() },
  handler: async (_, { session }) => {
    await closeBrowser(session).catch(error =>
      logFailure('export.close', { session }, error),
    );
  },
});

export const exportsApi = { pending, claim, progress, reserve, finish };
