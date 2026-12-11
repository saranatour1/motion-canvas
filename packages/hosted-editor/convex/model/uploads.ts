import {getAuthUserId} from '@convex-dev/auth/server';
import {
  WorkflowManager,
  vResultValidator,
  vWorkflowId,
  type WorkflowId,
} from '@convex-dev/workflow';
import {ConvexError, v} from 'convex/values';
import {components, internal} from '../_generated/api';
import type {Doc, Id} from '../_generated/dataModel';
import {
  type ActionCtx,
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import {requireUser} from '../lib/access';
import {MAX_UPLOAD_SIZE, UPLOAD_EXPIRY, formatBytes} from '../lib/limits';
import {mediaPath, r2} from '../lib/media';
import {
  PART_SIZE,
  abortMultipart,
  completeMultipart,
  createMultipart,
  listParts,
  partUrls,
} from '../lib/multipart';
import {allowedType, findUpload, keyOf, reserveFile} from './media';

// Large files, uploaded in parts straight from the browser to R2. The bytes
// never pass through Convex. For each file:
//
// 1. `begin` reserves it (the same checks as any upload), starts a multipart
//    upload in R2 and a workflow that waits for the parts. Started again for
//    the same file, it lists the parts R2 has, so the browser sends only the
//    rest: an upload that stopped, even in another tab, picks up from there.
// 2. The browser asks `parts` for signed links and puts each part to R2.
// 3. `finish` tells the workflow the parts are in. The workflow puts them
//    together, checks the stored file's size and type, and marks it stored,
//    each step retried on its own. `state` is what the editor watches.
//
// An upload not finished within `UPLOAD_EXPIRY` is dropped with its parts.

export const workflow = new WorkflowManager(components.workflow, {
  workpoolOptions: {
    defaultRetryBehavior: {maxAttempts: 5, initialBackoffMs: 1000, base: 2},
    retryActionsByDefault: true,
  },
});

/** The most part links one call to `parts` gives. */
const MAX_LINKS = 50;

const EVENT = 'uploaded';

async function signedIn(ctx: ActionCtx) {
  // Convex Auth checks the session with `runQuery`, which actions have.
  const owner = await getAuthUserId(
    ctx as unknown as Parameters<typeof getAuthUserId>[0],
  );
  if (owner === null) throw new ConvexError('Sign in first.');
  return owner;
}

/** What `begin` tells the browser. */
type Begun =
  | {src: string; stored: true}
  | {
      src: string;
      stored: false;
      finishing: boolean;
      partSize: number;
      /** The parts R2 already has, which needn't be sent again. */
      uploaded: number[];
    };

/**
 * Starts uploading a large file in parts, or picks up an upload of the same
 * file that stopped. `hash` is the file's hash as `partHash` in the editor
 * works it out.
 */
const begin = action({
  args: {
    hash: v.string(),
    type: v.string(),
    size: v.number(),
    name: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Begun> => {
    const owner = await signedIn(ctx);
    const reserved = await ctx.runMutation(internal.model.uploads.reserve, {
      owner,
      ...args,
    });
    const src = mediaPath(reserved.key);
    if (reserved.stored) return {src, stored: true};
    const started = {src, stored: false as const, partSize: PART_SIZE};
    const current = reserved.upload;
    if (current?.state === 'finishing') {
      return {...started, finishing: true, uploaded: []};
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
    return {...started, finishing: false, uploaded: []};
  },
});

/** How big a part of a file of this size is. */
function expectedSize(size: number, part: number) {
  return Math.min(PART_SIZE, size - (part - 1) * PART_SIZE);
}

/** Reserves a large file, as `reserveFile` does any upload. */
export const reserve = internalMutation({
  args: {
    owner: v.id('users'),
    hash: v.string(),
    type: v.string(),
    size: v.number(),
    name: v.optional(v.string()),
  },
  handler: async (ctx, {owner, ...file}) => {
    const reserved = await reserveFile(ctx, owner, file);
    const record = await ctx.db.get(reserved.id);
    if (!record) throw new ConvexError("The upload couldn't be recorded.");
    if (record.upload?.state === 'failed') {
      // Tried again: the size and type are this time's.
      await ctx.db.patch(record._id, {size: file.size, type: file.type});
    }
    return {
      ...reserved,
      type: file.type,
      upload: record.upload ?? null,
    };
  },
});

/**
 * Keeps a multipart upload R2 started for a file, and starts the workflow that
 * finishes it. Returns the upload kept, which is another one when another tab
 * started the same file first.
 */
export const start = internalMutation({
  args: {id: v.id('media'), uploadId: v.string()},
  handler: async (ctx, {id, uploadId}): Promise<string> => {
    const record = await ctx.db.get(id);
    if (!record || record.confirmedAt !== undefined) {
      throw new ConvexError('That upload is no longer there.');
    }
    const current = record.upload;
    if (current && current.state !== 'failed' && current.id !== uploadId) {
      // Kept only when R2 still knows it; `begin` found it didn't otherwise.
      if (current.state === 'finishing') return current.id;
      await workflow.cancel(ctx, current.workflowId as WorkflowId);
    }
    const workflowId = await workflow.start(
      ctx,
      internal.model.uploads.finishUpload,
      {id, uploadId},
      {onComplete: internal.model.uploads.ended, context: {id, uploadId}},
    );
    await ctx.db.patch(id, {
      upload: {id: uploadId, workflowId, state: 'uploading'},
    });
    await ctx.scheduler.runAfter(UPLOAD_EXPIRY, internal.model.uploads.expire, {
      id,
      uploadId,
    });
    return uploadId;
  },
});

/** The signed-in person's large upload of a file, while it is uploading. */
export const uploading = internalQuery({
  args: {owner: v.id('users'), hash: v.string()},
  handler: async (ctx, {owner, hash}) => {
    const record = await findUpload(ctx, owner, hash);
    if (!record?.upload || record.upload.state !== 'uploading') return null;
    return {key: keyOf(record), uploadId: record.upload.id};
  },
});

/** Signed links to put parts of a large file to, numbered from 1. */
const parts = action({
  args: {hash: v.string(), parts: v.array(v.number())},
  handler: async (
    ctx,
    {hash, parts: wanted},
  ): Promise<{part: number; url: string}[]> => {
    const owner = await signedIn(ctx);
    if (wanted.length > MAX_LINKS) {
      throw new ConvexError(`Ask for at most ${MAX_LINKS} parts at once.`);
    }
    const last = Math.ceil(MAX_UPLOAD_SIZE / PART_SIZE);
    if (
      wanted.some(part => !Number.isInteger(part) || part < 1 || part > last)
    ) {
      throw new ConvexError('Parts are numbered from 1.');
    }
    const upload: {key: string; uploadId: string} | null = await ctx.runQuery(
      internal.model.uploads.uploading,
      {
        owner,
        hash,
      },
    );
    if (!upload) throw new ConvexError('Start the upload first.');
    return partUrls(upload.key, upload.uploadId, wanted);
  },
});

/** Tells the workflow that every part of a large file is in R2. */
const finish = mutation({
  args: {hash: v.string()},
  handler: async (ctx, {hash}) => {
    const owner = await requireUser(ctx);
    const record = await findUpload(ctx, owner, hash);
    if (!record?.upload) throw new ConvexError('Start the upload first.');
    if (record.upload.state !== 'uploading') return;
    await ctx.db.patch(record._id, {
      upload: {...record.upload, state: 'finishing'},
    });
    await workflow.sendEvent(ctx, {
      workflowId: record.upload.workflowId as WorkflowId,
      name: EVENT,
    });
  },
});

/**
 * Where the signed-in person's upload of a file is, for the editor to watch
 * while the workflow finishes it, or `null` when there is no such upload.
 */
const state = query({
  args: {hash: v.string()},
  handler: async (ctx, {hash}) => {
    const owner = await requireUser(ctx);
    const record = await findUpload(ctx, owner, hash);
    if (!record) return null;
    if (record.confirmedAt !== undefined) {
      return {state: 'stored' as const, src: mediaPath(keyOf(record))};
    }
    if (!record.upload) return null;
    return {
      state: record.upload.state,
      error: record.upload.error ?? null,
    };
  },
});

/**
 * Finishes a large upload once the browser has sent its parts: puts them
 * together, checks the file, and marks it stored. Each step is retried on its
 * own; an upload that can't be finished is dropped with its parts.
 */
export const finishUpload = workflow.define({
  args: {id: v.id('media'), uploadId: v.string()},
  handler: async (step, args): Promise<void> => {
    try {
      await step.awaitEvent({name: EVENT});
    } catch {
      // Sent by `expire`: the browser never finished.
      await step.runAction(internal.model.uploads.abort, args);
      await step.runMutation(internal.model.uploads.fail, {
        ...args,
        error: "The upload wasn't finished in time. Upload the file again.",
      });
      return;
    }
    let refused: string | null;
    try {
      await step.runAction(internal.model.uploads.complete, args);
      refused = await step.runAction(internal.model.uploads.check, args);
    } catch {
      await step.runAction(internal.model.uploads.abort, args);
      await step.runMutation(internal.model.uploads.fail, {
        ...args,
        error: "The file couldn't be put together. Upload it again.",
      });
      return;
    }
    if (refused) {
      await step.runMutation(internal.model.uploads.fail, {
        ...args,
        error: refused,
      });
      return;
    }
    await step.runMutation(internal.model.uploads.stored, args);
  },
});

/** A record and its upload, when the upload is still the one given. */
async function current(
  ctx: {db: {get(id: Id<'media'>): Promise<Doc<'media'> | null>}},
  id: Id<'media'>,
  uploadId: string,
) {
  const record = await ctx.db.get(id);
  return record?.upload?.id === uploadId ? record : null;
}

/** Where a workflow's upload is stored, while it is still that record's. */
export const target = internalQuery({
  args: {id: v.id('media'), uploadId: v.string()},
  handler: async (ctx, {id, uploadId}) => {
    const record = await current(ctx, id, uploadId);
    return record
      ? {key: keyOf(record), size: record.size, type: record.type}
      : null;
  },
});

/** Puts the parts together into the file. */
export const complete = internalAction({
  args: {id: v.id('media'), uploadId: v.string()},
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

/**
 * Checks the stored file's size and type against what was reserved, and
 * deletes it when they don't match. Returns why it was refused, or `null`.
 */
export const check = internalAction({
  args: {id: v.id('media'), uploadId: v.string()},
  handler: async (ctx, args): Promise<string | null> => {
    const file = await ctx.runQuery(internal.model.uploads.target, args);
    if (!file) return null;
    await r2.syncMetadata(ctx, file.key);
    const metadata = await r2.getMetadata(ctx, file.key);
    if (!metadata) throw new Error('The file is not in R2 yet.');
    if (
      metadata.size === undefined ||
      metadata.size !== file.size ||
      metadata.size > MAX_UPLOAD_SIZE ||
      !allowedType(metadata.contentType ?? '')
    ) {
      await r2.deleteObject(ctx, file.key);
      return `The file was refused: files can be at most ${formatBytes(MAX_UPLOAD_SIZE)} and must be images, videos, audio or fonts.`;
    }
    return null;
  },
});

/** Drops the parts of an upload. */
export const abort = internalAction({
  args: {id: v.id('media'), uploadId: v.string()},
  handler: async (ctx, args) => {
    const file = await ctx.runQuery(internal.model.uploads.target, args);
    if (file) await abortMultipart(file.key, args.uploadId);
  },
});

/** Marks a large upload stored. */
export const stored = internalMutation({
  args: {id: v.id('media'), uploadId: v.string()},
  handler: async (ctx, {id, uploadId}) => {
    if (!(await current(ctx, id, uploadId))) return;
    await ctx.db.patch(id, {confirmedAt: Date.now(), upload: undefined});
  },
});

/** Marks a large upload failed, with why, for the editor to say. It is
 * dropped after `UPLOAD_EXPIRY` unless the file is uploaded again. */
export const fail = internalMutation({
  args: {id: v.id('media'), uploadId: v.string(), error: v.string()},
  handler: async (ctx, {id, uploadId, error}) => {
    const record = await current(ctx, id, uploadId);
    if (!record?.upload || record.confirmedAt !== undefined) return;
    await ctx.db.patch(id, {
      upload: {...record.upload, state: 'failed', error},
    });
    await ctx.scheduler.runAfter(UPLOAD_EXPIRY, internal.model.uploads.expire, {
      id,
      uploadId,
    });
  },
});

/**
 * Ends an upload the browser never finished, and drops a failed one nobody
 * tried again.
 */
export const expire = internalMutation({
  args: {id: v.id('media'), uploadId: v.string()},
  handler: async (ctx, {id, uploadId}) => {
    const record = await current(ctx, id, uploadId);
    if (!record?.upload || record.confirmedAt !== undefined) return;
    if (record.upload.state === 'failed') {
      await ctx.db.delete(id);
    } else if (record.upload.state === 'uploading') {
      await workflow.sendEvent(ctx, {
        workflowId: record.upload.workflowId as WorkflowId,
        name: EVENT,
        error: 'expired',
      });
    }
  },
});

/**
 * Runs when a workflow ends. One that failed outside its own handling marks
 * the upload failed. Its steps are then cleaned up.
 */
export const ended = internalMutation({
  args: {
    workflowId: vWorkflowId,
    result: vResultValidator,
    context: v.object({id: v.id('media'), uploadId: v.string()}),
  },
  handler: async (ctx, {workflowId, result, context: {id, uploadId}}) => {
    if (result.kind === 'failed') {
      const record = await current(ctx, id, uploadId);
      if (record?.upload && record.confirmedAt === undefined) {
        await ctx.db.patch(id, {
          upload: {
            ...record.upload,
            state: 'failed',
            error: "The upload couldn't be finished. Upload the file again.",
          },
        });
        await ctx.scheduler.runAfter(
          UPLOAD_EXPIRY,
          internal.model.uploads.expire,
          {id, uploadId},
        );
      }
    }
    await workflow.cleanup(ctx, workflowId);
  },
});

export const uploadsApi = {begin, parts, finish, state};
