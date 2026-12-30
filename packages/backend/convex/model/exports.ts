import { ConvexError, v } from 'convex/values';
import { vClipSize } from '../lib/clips';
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

const vClaim = { id: v.id('exports'), token: v.string(), claim: v.number() };

async function dropBrowser(ctx: MutationCtx, job: Doc<'exports'>) {
  if (job.session !== undefined) {
    await ctx.scheduler.runAfter(0, internal.model.exports.closeSession, {
      session: job.session,
    });
  }
  return { session: undefined };
}

const runningOf = (ctx: QueryCtx, owner: Id<'users'>) =>
  ctx.db
    .query('exports')
    .withIndex('by_owner_status', q =>
      q.eq('owner', owner).eq('status', 'running'),
    )
    .take(MAX_RUNNING_JOBS);

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function exportFor(
  ctx: QueryCtx,
  id: Id<'exports'>,
  token: string,
  claim?: number,
) {
  const job = await ctx.db.get('exports', id);
  if (job?.token !== token) {
    throw new ConvexError('This export link isn’t valid.');
  }
  if (job.status !== 'running') {
    throw new ConvexError('This export has already ended.');
  }
  if (claim !== undefined && job.claimedAt !== claim) {
    throw new ConvexError('Another renderer took this export over.');
  }
  return job;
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
    const running = await runningOf(ctx, userId);
    if (running.length >= MAX_RUNNING_JOBS) {
      throw new ConvexError(
        `${MAX_RUNNING_JOBS} exports are already running. Wait for one to finish.`,
      );
    }
    const id = await ctx.db.insert('exports', {
      owner: userId,
      project,
      status: 'running',
      token: newToken(),
      scale: scale ?? 1,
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
  args: { id: v.id('exports') },
  handler: async (ctx, { id }) => {
    const job = await ctx.db.get('exports', id);
    if (job?.status !== 'running') return;
    const now = Date.now();
    if (now - job._creationTime > EXPORT_AGE) {
      await ctx.db.patch('exports', id, {
        ...(await dropBrowser(ctx, job)),
        status: 'failed',
        error:
          job.claimedAt === undefined
            ? 'No editor was open to render it. Ask the person to open the editor, then export again.'
            : 'The render stopped before it finished. Export again.',
        updatedAt: now,
      });
      return;
    }
    if (job.claimedAt !== undefined && now - job.updatedAt > EXPORT_LEASE) {
      await ctx.db.patch('exports', id, {
        claimedAt: undefined,
        progress: undefined,
        updatedAt: now,
      });
      if (browserRunReady()) {
        await ctx.scheduler.runAfter(0, internal.model.exports.launch, { id });
      }
    } else if (job.session !== undefined) {
      await ctx.scheduler.runAfter(0, internal.model.exports.touchSession, {
        session: job.session,
      });
    }
    await ctx.scheduler.runAfter(EXPORT_LEASE, internal.model.exports.watch, {
      id,
    });
  },
});
const pending = query({
  args: {},
  returns: v.array(v.object({ id: v.id('exports'), token: v.string() })),
  handler: async ctx => {
    const jobs = await runningOf(ctx, await requireUser(ctx));
    return jobs.flatMap(job =>
      job.claimedAt === undefined ? [{ id: job._id, token: job.token }] : [],
    );
  },
});
const claim = mutation({
  args: {
    id: v.id('exports'),
    token: v.string(),
    session: v.optional(v.string()),
  },
  returns: v.union(
    v.object({
      claim: v.number(),
      project: v.string(),
      items: v.array(v.any()),
      scale: v.number(),
      size: v.optional(vClipSize),
    }),
    v.null(),
  ),
  handler: async (ctx, { id, token, session }) => {
    const job = await exportFor(ctx, id, token);
    if (job.claimedAt !== undefined) return null;
    const stored = await loadProject(ctx, job.owner, job.project);
    if (!stored) {
      await ctx.db.patch('exports', id, {
        status: 'failed',
        error: `There is no project named ${job.project} any more.`,
        updatedAt: Date.now(),
      });
      return null;
    }
    const now = Date.now();
    await ctx.db.patch('exports', id, {
      ...(session === job.session ? {} : await dropBrowser(ctx, job)),
      claimedAt: now,
      progress: 0,
      updatedAt: now,
    });
    return {
      claim: now,
      project: job.project,
      items: stored.document.items,
      scale: job.scale,
      ...(stored.size ? { size: stored.size } : {}),
    };
  },
});
const progress = mutation({
  args: { ...vClaim, done: v.number() },
  returns: v.null(),
  handler: async (ctx, { id, token, claim, done }) => {
    await exportFor(ctx, id, token, claim);
    await ctx.db.patch('exports', id, {
      progress: Math.min(Math.max(done, 0), 1),
      updatedAt: Date.now(),
    });
  },
});
const reserve = mutation({
  args: { ...vClaim, hash: v.string(), size: v.number() },
  returns: v.object({ uploadUrl: v.union(v.string(), v.null()) }),
  handler: async (ctx, { id, token, claim, hash, size }) => {
    const job = await exportFor(ctx, id, token, claim);
    const { key, stored } = await reserveFile(ctx, job.owner, {
      hash,
      type: EXPORT_TYPE,
      size,
      name: `${job.project}.mp4`,
    });
    await ctx.db.patch('exports', id, { hash, updatedAt: Date.now() });
    return {
      uploadUrl: stored ? null : await uploadUrl(key, size, EXPORT_TYPE),
    };
  },
});
export const upload = internalQuery({
  args: vClaim,
  handler: async (ctx, { id, token, claim }) => {
    const job = await exportFor(ctx, id, token, claim);
    const { hash } = job;
    if (hash === undefined) return null;
    return ctx.db
      .query('media')
      .withIndex('by_owner_hash', q =>
        q.eq('owner', job.owner).eq('hash', hash),
      )
      .unique();
  },
});

export const end = internalMutation({
  args: {
    id: v.id('exports'),
    src: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { id, src, error }) => {
    const job = await ctx.db.get('exports', id);
    if (job?.status !== 'running') return;
    if (src === undefined) {
      logFailure('export.failed', {
        export: id,
        project: job.project,
        reason: error,
      });
    }
    await ctx.db.patch('exports', id, {
      ...(await dropBrowser(ctx, job)),
      ...(src === undefined
        ? {
            status: 'failed' as const,
            error: error?.slice(0, 500) || 'The video couldn’t be rendered.',
          }
        : { status: 'done' as const, progress: 1, src }),
      updatedAt: Date.now(),
    });
  },
});
const finish = action({
  args: { ...vClaim, error: v.optional(v.string()) },
  returns: v.null(),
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
  args: { id: v.id('exports') },
  handler: async (ctx, { id }) => {
    const job = await ctx.db.get('exports', id);
    return job?.status === 'running' && job.claimedAt === undefined
      ? { token: job.token, session: job.session }
      : null;
  },
});

export const attach = internalMutation({
  args: {
    id: v.id('exports'),
    session: v.string(),
    was: v.optional(v.string()),
  },
  handler: async (ctx, { id, session, was }) => {
    const job = await ctx.db.get('exports', id);
    if (
      job?.status !== 'running' ||
      job.claimedAt !== undefined ||
      job.session !== was
    ) {
      return false;
    }
    await ctx.db.patch('exports', id, { session });
    return true;
  },
});

export const launch = internalAction({
  args: { id: v.id('exports') },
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
      logFailure('export.launch', { export: id }, error);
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
