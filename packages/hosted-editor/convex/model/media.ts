import {getAuthUserId} from '@convex-dev/auth/server';
import {ConvexError, v} from 'convex/values';
import {internal} from '../_generated/api';
import type {Doc, Id} from '../_generated/dataModel';
import {
  type QueryCtx,
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import {requireUser} from '../lib/access';
import {
  MAX_SOUND_POINTS,
  MAX_UPLOAD_SIZE,
  MAX_UPLOADED_BYTES,
  UPLOAD_TYPES,
} from '../lib/limits';
import {LINK_LIFETIME, isHash, mediaKey, mediaPath, r2} from '../lib/media';
import {vSound} from '../lib/sound';

/** Names longer than this are cut, so a record stays small. */
const MAX_NAME_LENGTH = 200;

// The browser uploads files straight to R2. It reserves each upload here
// first, which checks the person's limits and gives it a signed upload link,
// then confirms it, which checks the stored file's size and type.

const allowedType = (type: string) =>
  UPLOAD_TYPES.some(prefix => type.startsWith(prefix));

/** Where a record's file is stored. */
const keyOf = (file: Doc<'media'>) => file.key ?? file.hash;

function findUpload(ctx: QueryCtx, owner: Id<'users'>, hash: string) {
  return ctx.db
    .query('media')
    .withIndex('by_owner_hash', q => q.eq('owner', owner).eq('hash', hash))
    .unique();
}

/**
 * Records an upload about to happen and returns a link to put the file to,
 * or no link when the person has already stored the same file.
 */
const reserve = mutation({
  args: {
    hash: v.string(),
    type: v.string(),
    size: v.number(),
    name: v.optional(v.string()),
  },
  handler: async (ctx, {hash, type, size, name}) => {
    const owner = await requireUser(ctx);
    if (!isHash(hash)) {
      throw new ConvexError('The name must be the SHA-256 hash of the file.');
    }
    if (!allowedType(type)) {
      throw new ConvexError(
        'Only images, videos, audio and fonts can be uploaded.',
      );
    }
    if (!Number.isInteger(size) || size <= 0 || size > MAX_UPLOAD_SIZE) {
      throw new ConvexError('Files can be at most 100 MB.');
    }
    const existing = await findUpload(ctx, owner, hash);
    if (existing?.confirmedAt !== undefined) {
      return {src: mediaPath(keyOf(existing)), uploadUrl: null};
    }
    if (!existing) {
      let used = 0;
      for await (const file of ctx.db
        .query('media')
        .withIndex('by_owner', q => q.eq('owner', owner))) {
        used += file.size;
      }
      if (used + size > MAX_UPLOADED_BYTES) {
        throw new ConvexError('You have used all your upload space.');
      }
      await ctx.db.insert('media', {
        owner,
        hash,
        key: mediaKey(owner, hash),
        type,
        size,
        name: name?.trim().slice(0, MAX_NAME_LENGTH) || undefined,
      });
    }
    const key = existing ? keyOf(existing) : mediaKey(owner, hash);
    const {url} = await r2.generateUploadUrl(key);
    return {src: mediaPath(key), uploadUrl: url};
  },
});

/** A person's upload, for `confirm`. */
export const upload = internalQuery({
  args: {owner: v.id('users'), hash: v.string()},
  handler: (ctx, {owner, hash}) => findUpload(ctx, owner, hash),
});

/** Marks an upload stored, with the size and type R2 reports. */
export const stored = internalMutation({
  args: {id: v.id('media'), size: v.number(), type: v.string()},
  handler: async (ctx, {id, size, type}) => {
    await ctx.db.patch(id, {size, type, confirmedAt: Date.now()});
  },
});

/** Drops an upload that wasn't stored, or was refused. */
export const drop = internalMutation({
  args: {id: v.id('media')},
  handler: async (ctx, {id}) => {
    const file = await ctx.db.get(id);
    if (file && file.confirmedAt === undefined) await ctx.db.delete(id);
  },
});

/**
 * Checks an upload once its file is in R2, and returns its path. A file over
 * the size limit, or of another type than reserved, is deleted.
 */
const confirm = action({
  args: {hash: v.string()},
  handler: async (ctx, {hash}): Promise<string> => {
    // Convex Auth checks the session with `runQuery`, which actions have.
    const owner = await getAuthUserId(
      ctx as unknown as Parameters<typeof getAuthUserId>[0],
    );
    if (owner === null) throw new ConvexError('Sign in first.');
    const file = await ctx.runQuery(internal.model.media.upload, {owner, hash});
    if (!file) throw new ConvexError('Reserve the upload first.');
    const key = keyOf(file);
    if (file.confirmedAt !== undefined) return mediaPath(key);
    await r2.syncMetadata(ctx, key);
    const metadata = await r2.getMetadata(ctx, key);
    const size = metadata?.size ?? 0;
    const type = metadata?.contentType ?? '';
    if (
      !metadata ||
      size <= 0 ||
      size > MAX_UPLOAD_SIZE ||
      !allowedType(type)
    ) {
      if (metadata) await r2.deleteObject(ctx, key);
      await ctx.runMutation(internal.model.media.drop, {id: file._id});
      throw new ConvexError(
        metadata
          ? 'The file was refused: files can be at most 100 MB and must be images, videos, audio or fonts.'
          : "The file didn't reach storage. Try again.",
      );
    }
    await ctx.runMutation(internal.model.media.stored, {
      id: file._id,
      size,
      type,
    });
    return mediaPath(key);
  },
});

/** Drops a reserved upload whose file couldn't be put. */
const release = mutation({
  args: {hash: v.string()},
  handler: async (ctx, {hash}) => {
    const owner = await requireUser(ctx);
    const file = await findUpload(ctx, owner, hash);
    if (file && file.confirmedAt === undefined) await ctx.db.delete(file._id);
  },
});

/** The most files the media library lists. */
const LIST_LIMIT = 200;

/**
 * The signed-in person's stored files, newest first, for the media library.
 * Uploads that haven't been stored yet are left out.
 */
const list = query({
  args: {},
  handler: async ctx => {
    const owner = await requireUser(ctx);
    const files = await ctx.db
      .query('media')
      .withIndex('by_owner', q => q.eq('owner', owner))
      .order('desc')
      .take(LIST_LIMIT * 2);
    return files
      .filter(file => file.confirmedAt !== undefined)
      .slice(0, LIST_LIMIT)
      .map(file => ({
        hash: file.hash,
        src: mediaPath(keyOf(file)),
        name: file.name ?? null,
        type: file.type,
        size: file.size,
        uploadedAt: file.confirmedAt ?? file._creationTime,
        listened: file.sound !== undefined,
      }));
  },
});

/** Whether a user has stored the file at a key, for jobs that read it. */
export const ownsKey = internalQuery({
  args: {owner: v.id('users'), key: v.string()},
  handler: async (ctx, {owner, key}) => {
    const hash = key.slice(-64);
    const file = await findUpload(ctx, owner, hash);
    return file?.confirmedAt !== undefined && keyOf(file) === key;
  },
});

/**
 * A signed link to one of the signed-in person's files, for the editor to
 * read it with CORS. The `/api/media/` link redirects through other origins,
 * which drops the page's origin, so R2 refuses a script reading it.
 */
const link = action({
  args: {hash: v.string()},
  handler: async (ctx, {hash}): Promise<string> => {
    const owner = await getAuthUserId(
      ctx as unknown as Parameters<typeof getAuthUserId>[0],
    );
    if (owner === null) throw new ConvexError('Sign in first.');
    const file = await ctx.runQuery(internal.model.media.upload, {owner, hash});
    if (!file || file.confirmedAt === undefined) {
      throw new ConvexError("That file isn't one of your uploads.");
    }
    return r2.getUrl(keyOf(file), {expiresIn: LINK_LIFETIME});
  },
});

/**
 * Keeps what the editor heard in one of the signed-in person's video or
 * audio files, for agents to time animations to.
 */
const listen = mutation({
  args: {hash: v.string(), sound: vSound},
  handler: async (ctx, {hash, sound}) => {
    const owner = await requireUser(ctx);
    const file = await findUpload(ctx, owner, hash);
    if (!file || file.confirmedAt === undefined) {
      throw new ConvexError("That file isn't one of your uploads.");
    }
    if (!/^(audio|video)\//.test(file.type)) {
      throw new ConvexError('Only video and audio files have sound.');
    }
    const points = Math.max(
      sound.beats.length,
      sound.onsets.length,
      sound.levels.length,
    );
    if (points > MAX_SOUND_POINTS) {
      throw new ConvexError('The sound analysis is too long to keep.');
    }
    await ctx.db.patch(file._id, {sound});
  },
});

/** What the editor heard in a user's file at a key, or `null`. */
export const soundForUser = internalQuery({
  args: {userId: v.id('users'), key: v.string()},
  handler: async (ctx, {userId, key}) => {
    const file = await findUpload(ctx, userId, key.slice(-64));
    if (!file || file.confirmedAt === undefined || keyOf(file) !== key) {
      return null;
    }
    return {sound: file.sound ?? null};
  },
});

export const mediaApi = {reserve, confirm, release, list, link, listen};
