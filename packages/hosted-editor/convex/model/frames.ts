import { ConvexError, v } from 'convex/values';
import { internal } from '../_generated/api';
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import { requireUser } from '../lib/access';
import { logFailure } from '../lib/log';
import {
  FRAME_REQUEST_AGE,
  MAX_FRAME_IMAGE_LENGTH,
  MAX_FRAME_WIDTH,
} from '../lib/limits';

// Frames agents ask to see. The backend can't draw a frame: the scenes and
// items are drawn by the editor, in a browser. So a request is a `frame` job
// that any editor the person has open picks up, draws with the stored items
// of the project it names, and answers with the picture. The agent's tool
// waits for it, reads it, and the picture is dropped from the job.

/** Asks the person's open editors for a frame, and returns the job. */
export const requestForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    scene: v.optional(v.string()),
    frame: v.number(),
    width: v.number(),
    item: v.optional(v.string()),
  },
  handler: async (ctx, { userId, project, scene, frame, width, item }) => {
    if (!Number.isFinite(frame) || frame < 0) {
      throw new ConvexError('`frame` is a frame of the scene, from 0.');
    }
    const id = await ctx.db.insert('jobs', {
      owner: userId,
      project,
      kind: 'frame',
      status: 'running',
      still: {
        ...(scene === undefined ? {} : { scene }),
        ...(item === undefined ? {} : { item }),
        frame: Math.round(frame),
        width: Math.round(Math.min(Math.max(width, 64), MAX_FRAME_WIDTH)),
      },
      updatedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(
      FRAME_REQUEST_AGE,
      internal.model.frames.closeForUser,
      { userId, id, error: 'No editor answered in time.' },
    );
    return id;
  },
});

/** How a frame request went, with the picture once an editor drew it. */
export const resultForUser = internalQuery({
  args: { userId: v.id('users'), id: v.id('jobs') },
  handler: async (ctx, { userId, id }) => {
    const job = await ctx.db.get('jobs', id);
    if (!job || job.owner !== userId || job.kind !== 'frame') return null;
    return {
      status: job.status,
      ...(job.still?.image === undefined ? {} : { image: job.still.image }),
      ...(job.still?.note === undefined ? {} : { note: job.still.note }),
      ...(job.error === undefined ? {} : { error: job.error }),
    };
  },
});

/**
 * Ends a frame request once the agent has its answer: drops the picture, or
 * fails the request when no editor answered in time.
 */
export const closeForUser = internalMutation({
  args: {
    userId: v.id('users'),
    id: v.id('jobs'),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { userId, id, error }) => {
    const job = await ctx.db.get('jobs', id);
    if (!job || job.owner !== userId || job.kind !== 'frame' || !job.still) {
      return;
    }
    const { image: _image, note: _note, ...still } = job.still;
    await ctx.db.patch('jobs', id, {
      still,
      ...(job.status === 'running' && error !== undefined
        ? { status: 'failed' as const, error }
        : {}),
      updatedAt: Date.now(),
    });
  },
});

/** The frames waiting for an editor to draw them, newest last. */
const pending = query({
  args: {},
  handler: async ctx => {
    const owner = await requireUser(ctx);
    const jobs = await ctx.db
      .query('jobs')
      .withIndex('by_owner_kind_status', q =>
        q.eq('owner', owner).eq('kind', 'frame').eq('status', 'running'),
      )
      .take(20);
    return jobs
      .filter(job => job.still)
      .map(job => ({
        id: job._id,
        project: job.project,
        ...(job.still!.scene === undefined ? {} : { scene: job.still!.scene }),
        ...(job.still!.item === undefined ? {} : { item: job.still!.item }),
        frame: job.still!.frame,
        width: job.still!.width,
      }));
  },
});

/**
 * An editor's answer to a frame request: the picture as a data URL, or why
 * it couldn't draw it. The first answer wins.
 */
const finish = mutation({
  args: {
    id: v.id('jobs'),
    image: v.optional(v.string()),
    note: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { id, image, note, error }) => {
    const owner = await requireUser(ctx);
    const job = await ctx.db.get('jobs', id);
    if (
      !job ||
      job.owner !== owner ||
      job.kind !== 'frame' ||
      job.status !== 'running' ||
      !job.still
    ) {
      return;
    }
    if (image !== undefined) {
      if (
        !/^data:image\/(jpeg|png);base64,/.test(image) ||
        image.length > MAX_FRAME_IMAGE_LENGTH
      ) {
        throw new ConvexError('The frame must be a JPEG or PNG data URL.');
      }
      await ctx.db.patch('jobs', id, {
        status: 'done',
        still: {
          ...job.still,
          image,
          ...(note === undefined ? {} : { note: note.slice(0, 1000) }),
        },
        updatedAt: Date.now(),
      });
      return;
    }
    logFailure('frame.failed', {
      job: id,
      project: job.project,
      reason: error,
    });
    await ctx.db.patch('jobs', id, {
      status: 'failed',
      error: error?.slice(0, 500) ?? 'The editor couldn’t draw the frame.',
      updatedAt: Date.now(),
    });
  },
});

export const framesApi = { pending, finish };
