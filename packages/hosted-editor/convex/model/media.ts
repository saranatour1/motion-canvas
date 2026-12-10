import {ConvexError, v} from 'convex/values';
import {mutation} from '../_generated/server';
import {requireUser} from '../lib/access';
import {MAX_UPLOAD_SIZE, MAX_UPLOADED_BYTES, UPLOAD_TYPES} from '../lib/limits';

// The Worker stores files in R2. Before it does, it reserves the upload here
// as the person uploading, which checks they are signed in and within their
// limits. After it has checked the file's hash, it confirms the upload, or
// releases it when the file was refused.

/** Records an upload about to happen, and refuses one that isn't allowed. */
const reserve = mutation({
  args: {hash: v.string(), type: v.string(), size: v.number()},
  handler: async (ctx, {hash, type, size}) => {
    const owner = await requireUser(ctx);
    if (!/^[0-9a-f]{64}$/.test(hash)) {
      throw new ConvexError('The name must be the SHA-256 hash of the file.');
    }
    if (!UPLOAD_TYPES.some(prefix => type.startsWith(prefix))) {
      throw new ConvexError(
        'Only images, videos, audio and fonts can be uploaded.',
      );
    }
    if (!Number.isInteger(size) || size <= 0 || size > MAX_UPLOAD_SIZE) {
      throw new ConvexError('Files can be at most 100 MB.');
    }
    const existing = await ctx.db
      .query('media')
      .withIndex('by_owner_hash', q => q.eq('owner', owner).eq('hash', hash))
      .unique();
    if (existing) return;

    let used = 0;
    for await (const file of ctx.db
      .query('media')
      .withIndex('by_owner', q => q.eq('owner', owner))) {
      used += file.size;
    }
    if (used + size > MAX_UPLOADED_BYTES) {
      throw new ConvexError('You have used all your upload space.');
    }
    await ctx.db.insert('media', {owner, hash, type, size});
  },
});

/** Marks a reserved upload as stored. */
const confirm = mutation({
  args: {hash: v.string()},
  handler: async (ctx, {hash}) => {
    const owner = await requireUser(ctx);
    const file = await ctx.db
      .query('media')
      .withIndex('by_owner_hash', q => q.eq('owner', owner).eq('hash', hash))
      .unique();
    if (file && file.confirmedAt === undefined) {
      await ctx.db.patch(file._id, {confirmedAt: Date.now()});
    }
  },
});

/** Drops a reserved upload that wasn't stored. */
const release = mutation({
  args: {hash: v.string()},
  handler: async (ctx, {hash}) => {
    const owner = await requireUser(ctx);
    const file = await ctx.db
      .query('media')
      .withIndex('by_owner_hash', q => q.eq('owner', owner).eq('hash', hash))
      .unique();
    if (file && file.confirmedAt === undefined) await ctx.db.delete(file._id);
  },
});

export const mediaApi = {reserve, confirm, release};
