import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, type Infer, v } from 'convex/values';
import { internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import {
  type ActionCtx,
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
import {
  MAX_SOUND_BYTES,
  MAX_UPLOAD_SIZE,
  MAX_UPLOADED_BYTES,
  PURGE_BATCH,
  RESERVATION_EXPIRY,
  UPLOAD_TYPES,
  formatBytes,
} from '../lib/limits';
import { decodeData, download, hashBytes } from '../lib/importMedia';
import {
  LINK_LIFETIME,
  isHash,
  mediaKey,
  mediaPath,
  r2,
  uploadUrl,
} from '../lib/media';
import { logFailure } from '../lib/log';
import {
  type PackedSound,
  isPacked,
  packSound,
  packedSize,
  vPackedSound,
  vSound,
} from '../lib/sound';

/** Names longer than this are cut, so a record stays small. */
const MAX_NAME_LENGTH = 200;

// The browser uploads files straight to R2. It reserves each upload here
// first, which checks the person's limits and gives it a signed upload link,
// then confirms it, which checks the stored file's size and type.

export const allowedType = (type: string) =>
  UPLOAD_TYPES.some(prefix => type.startsWith(prefix));

/** Where a record's file is stored. */
export const keyOf = (file: Doc<'media'>) => file.key ?? file.hash;

export function findUpload(ctx: QueryCtx, owner: Id<'users'>, hash: string) {
  return ctx.db
    .query('media')
    .withIndex('by_owner_hash', q => q.eq('owner', owner).eq('hash', hash))
    .unique();
}

export async function soundOf(ctx: QueryCtx, file: Doc<'media'>) {
  const row = file.soundId ? await ctx.db.get('sounds', file.soundId) : null;
  return row?.packed ?? null;
}

const holdsSpace = (file: Doc<'media'>) => file.upload?.state !== 'failed';

async function usedSpace(ctx: MutationCtx, owner: Id<'users'>) {
  const user = await ctx.db.get('users', owner);
  if (user?.uploadedBytes !== undefined) return user.uploadedBytes;
  let used = 0;
  for await (const file of ctx.db
    .query('media')
    .withIndex('by_owner_hash', q => q.eq('owner', owner))) {
    if (holdsSpace(file)) used += file.size;
  }
  return used;
}

export async function changeUsedSpace(
  ctx: MutationCtx,
  owner: Id<'users'>,
  change: number,
) {
  const used = await usedSpace(ctx, owner);
  await ctx.db.patch('users', owner, {
    uploadedBytes: Math.max(0, used + change),
  });
}

export async function deleteFile(ctx: MutationCtx, file: Doc<'media'>) {
  if (holdsSpace(file)) await changeUsedSpace(ctx, file.owner, -file.size);
  if (file.transcriptId) await ctx.db.delete('transcripts', file.transcriptId);
  if (file.soundId) await ctx.db.delete('sounds', file.soundId);
  await ctx.db.delete('media', file._id);
}

async function expireReservation(ctx: MutationCtx, file: Doc<'media'>) {
  if (file.confirmedAt !== undefined || file.upload) return;
  await r2.deleteObject(ctx, keyOf(file));
  await deleteFile(ctx, file);
}

async function saveSound(
  ctx: MutationCtx,
  file: Doc<'media'>,
  packed: PackedSound,
) {
  if (file.soundId) {
    await ctx.db.replace('sounds', file.soundId, { packed });
    return;
  }
  const soundId = await ctx.db.insert('sounds', { packed });
  await ctx.db.patch('media', file._id, { soundId });
}

/**
 * Records a file about to be stored for a person, after checking it and their
 * space, and returns where it goes. `stored` is set when the same file is
 * already stored, so it needn't be sent again.
 */
export async function reserveFile(
  ctx: MutationCtx,
  owner: Id<'users'>,
  {
    hash,
    type,
    size,
    name,
  }: { hash: string; type: string; size: number; name?: string },
): Promise<{ key: string; stored: boolean; id: Id<'media'> }> {
  if (!isHash(hash)) {
    throw new ConvexError('The name must be the SHA-256 hash of the file.');
  }
  if (!allowedType(type)) {
    throw new ConvexError(
      'Only images, videos, audio and fonts can be uploaded.',
    );
  }
  if (!Number.isInteger(size) || size <= 0 || size > MAX_UPLOAD_SIZE) {
    throw new ConvexError(
      `Files can be at most ${formatBytes(MAX_UPLOAD_SIZE)}.`,
    );
  }
  const existing = await findUpload(ctx, owner, hash);
  if (existing?.confirmedAt !== undefined) {
    return { key: keyOf(existing), stored: true, id: existing._id };
  }
  // A failed upload in parts holds no space, so trying it again is checked.
  if (!existing || existing.upload?.state === 'failed') {
    if ((await usedSpace(ctx, owner)) + size > MAX_UPLOADED_BYTES) {
      throw new ConvexError('You have used all your upload space.');
    }
  }
  let id = existing?._id;
  if (!id) {
    await changeUsedSpace(ctx, owner, size);
    id = await ctx.db.insert('media', {
      owner,
      hash,
      key: mediaKey(owner, hash),
      type,
      size,
      name: name?.trim().slice(0, MAX_NAME_LENGTH) || undefined,
    });
    await ctx.scheduler.runAfter(
      RESERVATION_EXPIRY,
      internal.model.media.expire,
      { id },
    );
  }
  return {
    key: existing ? keyOf(existing) : mediaKey(owner, hash),
    stored: false,
    id,
  };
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
  handler: async (ctx, args) => {
    const owner = await requireUser(ctx);
    const { key, stored } = await reserveFile(ctx, owner, args);
    if (stored) return { src: mediaPath(key), uploadUrl: null };
    return {
      src: mediaPath(key),
      uploadUrl: await uploadUrl(key, args.size, args.type),
    };
  },
});

/** Records a file an agent is about to store for a user, for `importForUser`. */
export const reserveForUser = internalMutation({
  args: {
    owner: v.id('users'),
    hash: v.string(),
    type: v.string(),
    size: v.number(),
    name: v.optional(v.string()),
  },
  handler: (ctx, { owner, ...file }) => reserveFile(ctx, owner, file),
});

/** A person's upload, for `confirm`. */
export const upload = internalQuery({
  args: { owner: v.id('users'), hash: v.string() },
  handler: (ctx, { owner, hash }) => findUpload(ctx, owner, hash),
});

/** Marks an upload stored, with the size and type R2 reports. */
export const stored = internalMutation({
  args: { id: v.id('media'), size: v.number(), type: v.string() },
  handler: async (ctx, { id, size, type }) => {
    const file = await ctx.db.get('media', id);
    if (!file) return;
    if (holdsSpace(file)) {
      await changeUsedSpace(ctx, file.owner, size - file.size);
    }
    await ctx.db.patch('media', id, { size, type, confirmedAt: Date.now() });
  },
});

/** Drops an upload that wasn't stored, or was refused. */
export const drop = internalMutation({
  args: { id: v.id('media') },
  handler: async (ctx, { id }) => {
    const file = await ctx.db.get('media', id);
    if (file && file.confirmedAt === undefined) await deleteFile(ctx, file);
  },
});

export const expire = internalMutation({
  args: { id: v.id('media') },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const file = await ctx.db.get('media', id);
    if (file) await expireReservation(ctx, file);
    return null;
  },
});

export const expireReservations = internalMutation({
  args: { cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query('media')
      .paginate({ cursor, numItems: PURGE_BATCH });
    for (const file of page.page) {
      if (file._creationTime < Date.now() - RESERVATION_EXPIRY) {
        await expireReservation(ctx, file);
      }
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.model.media.expireReservations, {
        cursor: page.continueCursor,
      });
    }
  },
});

/**
 * Checks an upload once its file is in R2, and returns its path. A file over
 * the size limit, or of another type than reserved, is deleted.
 */
export async function confirmFile(
  ctx: ActionCtx,
  file: Doc<'media'>,
): Promise<string> {
  const key = keyOf(file);
  if (file.confirmedAt !== undefined) return mediaPath(key);
  await r2.syncMetadata(ctx, key);
  const metadata = await r2.getMetadata(ctx, key);
  const size = metadata?.size ?? 0;
  const type = metadata?.contentType ?? '';
  const refused = !metadata
    ? "The file didn't reach storage. Try again."
    : size <= 0 || size > MAX_UPLOAD_SIZE || !allowedType(type)
      ? `The file was refused: files can be at most ${formatBytes(MAX_UPLOAD_SIZE)} and must be images, videos, audio or fonts.`
      : size !== file.size
        ? "The file was refused: it isn't the size it was reserved at. Upload it again."
        : null;
  if (refused) {
    if (metadata) await r2.deleteObject(ctx, key);
    await ctx.runMutation(internal.model.media.drop, { id: file._id });
    throw new ConvexError(refused);
  }
  await ctx.runMutation(internal.model.media.stored, {
    id: file._id,
    size,
    type,
  });
  return mediaPath(key);
}

const confirm = action({
  args: { hash: v.string() },
  handler: async (ctx, { hash }): Promise<string> => {
    // Convex Auth checks the session with `runQuery`, which actions have.
    const owner = await getAuthUserId(
      ctx as unknown as Parameters<typeof getAuthUserId>[0],
    );
    if (owner === null) throw new ConvexError('Sign in first.');
    const file = await ctx.runQuery(internal.model.media.upload, {
      owner,
      hash,
    });
    if (!file) throw new ConvexError('Reserve the upload first.');
    return confirmFile(ctx, file);
  },
});

/** A file an agent added to a user's media, as `importForUser` returns it. */
export const vImported = v.object({
  src: v.string(),
  type: v.string(),
  size: v.number(),
  name: v.union(v.string(), v.null()),
});

/**
 * Adds a file to a user's media for an agent, from a web link or from base64
 * data, and returns its path for an item's `src`. The same checks apply as
 * to the person's own uploads.
 */
export async function importFile(
  ctx: Pick<ActionCtx, 'runQuery' | 'runMutation' | 'runAction'>,
  {
    userId,
    url,
    data,
    type,
    name: given,
  }: {
    userId: Id<'users'>;
    url?: string;
    data?: string;
    type?: string;
    name?: string;
  },
): Promise<Infer<typeof vImported>> {
  if ((url === undefined) === (data === undefined)) {
    throw new ConvexError('Give either `url` or `data`.');
  }
  const file =
    url !== undefined ? await download(url, type) : decodeData(data!, type);
  if (!allowedType(file.type)) {
    throw new ConvexError(
      `That is ${file.type || 'a file of unknown type'}, but only images, videos, audio and fonts can be added. Use a link straight to the file, not to a page showing it.`,
    );
  }
  if (file.bytes.byteLength === 0) {
    throw new ConvexError('The file is empty.');
  }
  const name = given?.trim() || file.name || undefined;
  const hash = await hashBytes(file.bytes);
  const reserved: { key: string; stored: boolean } = await ctx.runMutation(
    internal.model.media.reserveForUser,
    {
      owner: userId,
      hash,
      type: file.type,
      size: file.bytes.byteLength,
      name,
    },
  );
  const result = {
    src: mediaPath(reserved.key),
    type: file.type,
    size: file.bytes.byteLength,
    name: name?.slice(0, MAX_NAME_LENGTH) ?? null,
  };
  if (reserved.stored) return result;
  const record = await ctx.runQuery(internal.model.media.upload, {
    owner: userId,
    hash,
  });
  if (!record) throw new ConvexError("The file couldn't be recorded.");
  try {
    // A file whose earlier store didn't finish may already be there.
    if (!(await r2.getMetadata(ctx, reserved.key))) {
      await r2.store(ctx, file.bytes, { key: reserved.key, type: file.type });
    }
  } catch (error) {
    logFailure('media.store', { media: record._id, type: file.type }, error);
    await ctx.runMutation(internal.model.media.drop, { id: record._id });
    throw new ConvexError("The file couldn't be stored. Try again.");
  }
  await ctx.runMutation(internal.model.media.stored, {
    id: record._id,
    size: file.bytes.byteLength,
    type: file.type,
  });
  return result;
}

export const importForUser = internalAction({
  args: {
    userId: v.id('users'),
    url: v.optional(v.string()),
    data: v.optional(v.string()),
    type: v.optional(v.string()),
    name: v.optional(v.string()),
  },
  returns: vImported,
  handler: importFile,
});

/** Drops a reserved upload whose file couldn't be put. */
const release = mutation({
  args: { hash: v.string() },
  handler: async (ctx, { hash }) => {
    const owner = await requireUser(ctx);
    const file = await findUpload(ctx, owner, hash);
    // Uploads in parts are dropped by their workflow, which also drops the parts.
    if (file && file.confirmedAt === undefined && !file.upload) {
      await deleteFile(ctx, file);
    }
  },
});

/**
 * Deletes one of the signed-in person's stored files for good, from R2 too.
 * Files stored under the hash alone, from before keys named their owner, may
 * be another person's as well, so their bytes stay in R2.
 */
const remove = mutation({
  args: { hash: v.string() },
  returns: v.null(),
  handler: async (ctx, { hash }) => {
    const owner = await requireUser(ctx);
    const file = await findUpload(ctx, owner, hash);
    if (!file || file.confirmedAt === undefined) {
      throw new ConvexError("That file isn't one of your uploads.");
    }
    if (file.key) await r2.deleteObject(ctx, file.key);
    await deleteFile(ctx, file);
    return null;
  },
});

/** The most files the media library lists. */
const LIST_LIMIT = 200;

/**
 * A person's stored files, newest first, those whose type starts with `kind`
 * when given. Uploads that haven't been stored yet are left out.
 */
async function listFiles(ctx: QueryCtx, owner: Id<'users'>, kind = '') {
  const files = [];
  for await (const file of ctx.db
    .query('media')
    .withIndex('by_owner_confirmed', q =>
      q.eq('owner', owner).gt('confirmedAt', 0),
    )
    .order('desc')) {
    if (!file.type.startsWith(kind)) continue;
    files.push({
      hash: file.hash,
      src: mediaPath(keyOf(file)),
      name: file.name ?? null,
      type: file.type,
      size: file.size,
      uploadedAt: file.confirmedAt ?? file._creationTime,
      listened: file.soundId !== undefined,
      transcribed: file.transcriptId !== undefined,
    });
    if (files.length === LIST_LIMIT) break;
  }
  return files;
}

/** The signed-in person's stored files, for the media library. */
const list = query({
  args: {},
  handler: async ctx => listFiles(ctx, await requireUser(ctx)),
});

/** A user's stored files, for an agent. */
export const listForUser = internalQuery({
  args: { userId: v.id('users'), kind: v.optional(v.string()) },
  handler: (ctx, { userId, kind }) => listFiles(ctx, userId, kind),
});

/** Whether a user has stored the file at a key, for jobs that read it. */
export async function ownsKey(ctx: QueryCtx, owner: Id<'users'>, key: string) {
  const file = await findUpload(ctx, owner, key.slice(-64));
  return file?.confirmedAt !== undefined && keyOf(file) === key;
}

/**
 * A signed link to one of the signed-in person's files, for the editor to
 * read it with CORS. The `/api/media/` link redirects through other origins,
 * which drops the page's origin, so R2 refuses a script reading it.
 */
const link = action({
  args: { hash: v.string() },
  handler: async (ctx, { hash }): Promise<string> => {
    const owner = await getAuthUserId(
      ctx as unknown as Parameters<typeof getAuthUserId>[0],
    );
    if (owner === null) throw new ConvexError('Sign in first.');
    const file = await ctx.runQuery(internal.model.media.upload, {
      owner,
      hash,
    });
    if (!file || file.confirmedAt === undefined) {
      throw new ConvexError("That file isn't one of your uploads.");
    }
    return r2.getUrl(keyOf(file), { expiresIn: LINK_LIFETIME });
  },
});

/**
 * Keeps what the editor heard in one of the signed-in person's video or
 * audio files, for agents to time animations to.
 */
const listen = mutation({
  args: { hash: v.string(), sound: v.union(vPackedSound, vSound) },
  handler: async (ctx, { hash, sound }) => {
    const owner = await requireUser(ctx);
    const file = await findUpload(ctx, owner, hash);
    if (!file || file.confirmedAt === undefined) {
      throw new ConvexError("That file isn't one of your uploads.");
    }
    if (!/^(audio|video)\//.test(file.type)) {
      throw new ConvexError('Only video and audio files have sound.');
    }
    const packed = isPacked(sound) ? sound : packSound(sound);
    if (packedSize(packed) > MAX_SOUND_BYTES) {
      throw new ConvexError('The sound analysis is too long to keep.');
    }
    await saveSound(ctx, file, packed);
  },
});

/** What the editor heard in a user's file at a key, or `null`. */
export const soundForUser = internalQuery({
  args: { userId: v.id('users'), key: v.string() },
  handler: async (ctx, { userId, key }) => {
    const file = await findUpload(ctx, userId, key.slice(-64));
    if (!file || file.confirmedAt === undefined || keyOf(file) !== key) {
      return null;
    }
    return { sound: await soundOf(ctx, file) };
  },
});

export const mediaApi = {
  reserve,
  confirm,
  release,
  remove,
  list,
  link,
  listen,
};
