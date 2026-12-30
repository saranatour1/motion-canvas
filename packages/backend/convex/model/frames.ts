import { ConvexError, v } from 'convex/values';
import { internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from '../_generated/server';
import { requireUser } from '../lib/access';
import { logFailure } from '../lib/log';
import {
  FRAME_REQUEST_AGE,
  MAX_FRAME_IMAGE_SIZE,
  MAX_FRAME_WIDTH,
} from '../lib/limits';

const FRAME_TYPES = new Set(['image/jpeg', 'image/png']);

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
    const id = await ctx.db.insert('frames', {
      owner: userId,
      project,
      ...(scene === undefined ? {} : { scene }),
      ...(item === undefined ? {} : { item }),
      frame: Math.round(frame),
      width: Math.round(Math.min(Math.max(width, 64), MAX_FRAME_WIDTH)),
      status: 'running',
    });
    await ctx.scheduler.runAfter(
      FRAME_REQUEST_AGE,
      internal.model.frames.closeForUser,
      { userId, id, error: 'No editor answered in time.' },
    );
    return id;
  },
});

export const resultForUser = internalQuery({
  args: { userId: v.id('users'), id: v.id('frames') },
  handler: async (ctx, { userId, id }) => {
    const row = await ctx.db.get('frames', id);
    if (!row || row.owner !== userId) return null;
    const { status, image, note, error } = row;
    const file = image && (await ctx.db.system.get('_storage', image));
    return { status, image, type: file?.contentType, note, error };
  },
});

async function dropImage(ctx: MutationCtx, image?: Id<'_storage'>) {
  if (image && (await ctx.db.system.get('_storage', image))) {
    await ctx.storage.delete(image);
  }
}

export const closeForUser = internalMutation({
  args: {
    userId: v.id('users'),
    id: v.id('frames'),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { userId, id, error }) => {
    const row = await ctx.db.get('frames', id);
    if (!row || row.owner !== userId) return;
    if (row.status === 'running' && error !== undefined) {
      await ctx.db.patch('frames', id, { status: 'failed', error });
      return;
    }
    await dropImage(ctx, row.image);
    await ctx.db.delete('frames', id);
  },
});

const pending = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.id('frames'),
      project: v.string(),
      scene: v.optional(v.string()),
      item: v.optional(v.string()),
      frame: v.number(),
      width: v.number(),
    }),
  ),
  handler: async ctx => {
    const owner = await requireUser(ctx);
    const rows = await ctx.db
      .query('frames')
      .withIndex('by_owner_status', q =>
        q.eq('owner', owner).eq('status', 'running'),
      )
      .take(20);
    return rows.map(({ _id, project, scene, item, frame, width }) => ({
      id: _id,
      project,
      ...(scene === undefined ? {} : { scene }),
      ...(item === undefined ? {} : { item }),
      frame,
      width,
    }));
  },
});

const uploadUrl = mutation({
  args: {},
  returns: v.string(),
  handler: async ctx => {
    await requireUser(ctx);
    return ctx.storage.generateUploadUrl();
  },
});

const finish = mutation({
  args: {
    id: v.id('frames'),
    image: v.optional(v.id('_storage')),
    note: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { id, image, note, error }) => {
    const owner = await requireUser(ctx);
    const row = await ctx.db.get('frames', id);
    if (!row || row.owner !== owner || row.status !== 'running') {
      await dropImage(ctx, image);
      return;
    }
    if (image !== undefined) {
      const file = await ctx.db.system.get('_storage', image);
      if (
        !file ||
        !FRAME_TYPES.has(file.contentType ?? '') ||
        file.size > MAX_FRAME_IMAGE_SIZE
      ) {
        await dropImage(ctx, image);
        throw new ConvexError('The frame must be a JPEG or PNG.');
      }
      await ctx.db.patch('frames', id, {
        status: 'done',
        image,
        ...(note === undefined ? {} : { note: note.slice(0, 1000) }),
      });
      return;
    }
    logFailure('frame.failed', {
      frame: id,
      project: row.project,
      reason: error,
    });
    await ctx.db.patch('frames', id, {
      status: 'failed',
      error: error?.slice(0, 500) ?? 'The editor couldn’t draw the frame.',
    });
  },
});

export const framesApi = { pending, uploadUrl, finish };
