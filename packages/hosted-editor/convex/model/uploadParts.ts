'use node';

import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, v } from 'convex/values';
import { internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import { type ActionCtx, action, internalAction } from '../_generated/server';
import { MAX_PART_LINKS, MAX_UPLOAD_SIZE } from '../lib/limits';
import { mediaPath } from '../lib/media';
import {
  PART_SIZE,
  abortMultipart,
  completeMultipart,
  createMultipart,
  listParts,
  partUrls,
} from '../lib/multipart';

// The steps of a large upload that talk to R2's S3 API (`lib/multipart.ts`),
// for `model/uploads.ts`. They run in Node: the S3 SDK reads R2's XML answers
// with `DOMParser` in Convex's own runtime, which has none.

async function signedIn(ctx: ActionCtx) {
  // Convex Auth checks the session with `runQuery`, which actions have.
  const owner = await getAuthUserId(
    ctx as unknown as Parameters<typeof getAuthUserId>[0],
  );
  if (owner === null) throw new ConvexError('Sign in first.');
  return owner;
}

/** What `begin` tells the browser. */
export type Begun =
  | { src: string; stored: true }
  | {
      src: string;
      stored: false;
      finishing: boolean;
      partSize: number;
      /** The parts R2 already has, which needn't be sent again. */
      uploaded: number[];
    };

const vFile = {
  hash: v.string(),
  type: v.string(),
  size: v.number(),
  name: v.optional(v.string()),
};

/**
 * Starts uploading a large file in parts, or picks up an upload of the same
 * file that stopped. `hash` is the file's hash as `partHash` in the editor
 * works it out.
 */
const begin = action({
  args: vFile,
  handler: async (ctx, args): Promise<Begun> =>
    beginFor(ctx, await signedIn(ctx), args),
});

/** Starts or picks up a large upload for an agent, as `begin` does. */
export const beginForUser = internalAction({
  args: { owner: v.id('users'), ...vFile },
  handler: (ctx, { owner, ...args }): Promise<Begun> =>
    beginFor(ctx, owner, args),
});

async function beginFor(
  ctx: ActionCtx,
  owner: Id<'users'>,
  args: { hash: string; type: string; size: number; name?: string },
): Promise<Begun> {
  const reserved = await ctx.runMutation(internal.model.uploads.reserve, {
    owner,
    ...args,
  });
  const src = mediaPath(reserved.key);
  if (reserved.stored) return { src, stored: true };
  const started = { src, stored: false as const, partSize: PART_SIZE };
  const current = reserved.upload;
  if (current?.state === 'finishing') {
    return { ...started, finishing: true, uploaded: [] };
  }
  if (current?.state === 'uploading') {
    const parts = await listParts(reserved.key, current.id);
    if (parts) {
      return {
        ...started,
        finishing: false,
        uploaded: parts.flatMap(part =>
          part.PartNumber &&
          part.Size === expectedSize(args.size, part.PartNumber)
            ? [part.PartNumber]
            : [],
        ),
      };
    }
    // R2 no longer knows it, so it starts over.
  }
  const uploadId = await createMultipart(reserved.key, reserved.type);
  const kept = await ctx.runMutation(internal.model.uploads.start, {
    id: reserved.id,
    uploadId,
  });
  if (kept !== uploadId) {
    // Another tab started the same file first: that upload is used.
    await abortMultipart(reserved.key, uploadId);
    const parts = (await listParts(reserved.key, kept)) ?? [];
    return {
      ...started,
      finishing: false,
      uploaded: parts.flatMap(part =>
        part.PartNumber ? [part.PartNumber] : [],
      ),
    };
  }
  return { ...started, finishing: false, uploaded: [] };
}

/** How big a part of a file of this size is. */
function expectedSize(size: number, part: number) {
  return Math.min(PART_SIZE, size - (part - 1) * PART_SIZE);
}

type Link = { part: number; url: string };

/** Signed links to put parts of a large file to, numbered from 1. */
const parts = action({
  args: { hash: v.string(), parts: v.array(v.number()) },
  handler: async (ctx, { hash, parts: wanted }): Promise<Link[]> =>
    linksFor(ctx, await signedIn(ctx), hash, wanted),
});

/** Signed links to put parts of an agent's large upload to. */
export const partsForUser = internalAction({
  args: { owner: v.id('users'), hash: v.string(), parts: v.array(v.number()) },
  handler: (ctx, { owner, hash, parts: wanted }): Promise<Link[]> =>
    linksFor(ctx, owner, hash, wanted),
});

async function linksFor(
  ctx: ActionCtx,
  owner: Id<'users'>,
  hash: string,
  wanted: number[],
): Promise<Link[]> {
  if (wanted.length > MAX_PART_LINKS) {
    throw new ConvexError(`Ask for at most ${MAX_PART_LINKS} parts at once.`);
  }
  const last = Math.ceil(MAX_UPLOAD_SIZE / PART_SIZE);
  if (wanted.some(part => !Number.isInteger(part) || part < 1 || part > last)) {
    throw new ConvexError('Parts are numbered from 1.');
  }
  const upload: { key: string; uploadId: string } | null = await ctx.runQuery(
    internal.model.uploads.uploading,
    {
      owner,
      hash,
    },
  );
  if (!upload) throw new ConvexError('Start the upload first.');
  return partUrls(upload.key, upload.uploadId, wanted);
}

/** Puts the parts together into the file. */
export const complete = internalAction({
  args: { id: v.id('media'), uploadId: v.string() },
  handler: async (ctx, args) => {
    const file = await ctx.runQuery(internal.model.uploads.target, args);
    if (!file) return;
    await completeMultipart(
      file.key,
      args.uploadId,
      Math.ceil(file.size / PART_SIZE),
    );
  },
});

/** Drops the parts of an upload. */
export const abort = internalAction({
  args: { id: v.id('media'), uploadId: v.string() },
  handler: async (ctx, args) => {
    const file = await ctx.runQuery(internal.model.uploads.target, args);
    if (file) await abortMultipart(file.key, args.uploadId);
  },
});

export const uploadPartsApi = { begin, parts };
