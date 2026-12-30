import {
  WorkflowManager,
  vResultValidator,
  vWorkflowId,
  type WorkflowId,
} from '@convex-dev/workflow';
import { ConvexError, v } from 'convex/values';
import { components, internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
  mutation,
  query,
} from '../_generated/server';
import { requireUser } from '../lib/access';
import { MAX_UPLOAD_SIZE, UPLOAD_EXPIRY, formatBytes } from '../lib/limits';
import { logFailure } from '../lib/log';
import { mediaPath, r2 } from '../lib/media';
import {
  allowedType,
  changeUsedSpace,
  deleteFile,
  findUpload,
  keyOf,
  reserveFile,
} from './media';

export const workflow = new WorkflowManager(components.workflow, {
  workpoolOptions: {
    defaultRetryBehavior: { maxAttempts: 5, initialBackoffMs: 1000, base: 2 },
    retryActionsByDefault: true,
  },
});

const EVENT = 'uploaded';

export const reserve = internalMutation({
  args: {
    owner: v.id('users'),
    hash: v.string(),
    type: v.string(),
    size: v.number(),
    name: v.optional(v.string()),
  },
  handler: async (ctx, { owner, ...file }) => {
    const reserved = await reserveFile(ctx, owner, file);
    const record = await ctx.db.get('media', reserved.id);
    if (!record) throw new ConvexError("The upload couldn't be recorded.");
    if (record.upload?.state === 'failed') {
      await ctx.db.patch('media', record._id, {
        size: file.size,
        type: file.type,
      });
    }
    return {
      ...reserved,
      type: file.type,
      upload: record.upload ?? null,
    };
  },
});

export const start = internalMutation({
  args: { id: v.id('media'), uploadId: v.string() },
  handler: async (ctx, { id, uploadId }): Promise<string> => {
    const record = await ctx.db.get('media', id);
    if (!record || record.confirmedAt !== undefined) {
      throw new ConvexError('That upload is no longer there.');
    }
    const current = record.upload;
    if (current && current.state !== 'failed' && current.id !== uploadId) {
      if (current.state === 'finishing') return current.id;
      await workflow.cancel(ctx, current.workflowId as WorkflowId);
    }
    if (current?.state === 'failed') {
      await changeUsedSpace(ctx, record.owner, record.size);
    }
    const workflowId = await workflow.start(
      ctx,
      internal.model.uploads.finishUpload,
      { id, uploadId },
      { onComplete: internal.model.uploads.ended, context: { id, uploadId } },
    );
    await ctx.db.patch('media', id, {
      upload: { id: uploadId, workflowId, state: 'uploading' },
    });
    await ctx.scheduler.runAfter(UPLOAD_EXPIRY, internal.model.uploads.expire, {
      id,
      uploadId,
    });
    return uploadId;
  },
});

export const uploading = internalQuery({
  args: { owner: v.id('users'), hash: v.string() },
  handler: async (ctx, { owner, hash }) => {
    const record = await findUpload(ctx, owner, hash);
    if (!record?.upload || record.upload.state !== 'uploading') return null;
    return { key: keyOf(record), uploadId: record.upload.id };
  },
});

async function finishFor(ctx: MutationCtx, owner: Id<'users'>, hash: string) {
  const record = await findUpload(ctx, owner, hash);
  if (!record?.upload) throw new ConvexError('Start the upload first.');
  if (record.upload.state !== 'uploading') return;
  await ctx.db.patch('media', record._id, {
    upload: { ...record.upload, state: 'finishing' },
  });
  await workflow.sendEvent(ctx, {
    workflowId: record.upload.workflowId as WorkflowId,
    name: EVENT,
  });
}

const finish = mutation({
  args: { hash: v.string() },
  returns: v.null(),
  handler: async (ctx, { hash }) =>
    finishFor(ctx, await requireUser(ctx), hash),
});

export const finishForUser = internalMutation({
  args: { owner: v.id('users'), hash: v.string() },
  handler: (ctx, { owner, hash }) => finishFor(ctx, owner, hash),
});

async function stateOf(ctx: QueryCtx, owner: Id<'users'>, hash: string) {
  const record = await findUpload(ctx, owner, hash);
  if (!record) return null;
  if (record.confirmedAt !== undefined) {
    return { state: 'stored' as const, src: mediaPath(keyOf(record)) };
  }
  if (!record.upload) return null;
  return {
    state: record.upload.state,
    error: record.upload.error ?? null,
  };
}

const state = query({
  args: { hash: v.string() },
  returns: v.union(
    v.object({ state: v.literal('stored'), src: v.string() }),
    v.object({
      state: v.union(
        v.literal('uploading'),
        v.literal('finishing'),
        v.literal('failed'),
      ),
      error: v.union(v.string(), v.null()),
    }),
    v.null(),
  ),
  handler: async (ctx, { hash }) => stateOf(ctx, await requireUser(ctx), hash),
});

export const stateForUser = internalQuery({
  args: { owner: v.id('users'), hash: v.string() },
  handler: (ctx, { owner, hash }) => stateOf(ctx, owner, hash),
});

export const finishUpload = workflow.define({
  args: { id: v.id('media'), uploadId: v.string() },
  handler: async (step, args): Promise<void> => {
    try {
      await step.awaitEvent({ name: EVENT });
    } catch {
      await step.runAction(internal.model.uploadParts.abort, args);
      await step.runMutation(internal.model.uploads.fail, {
        ...args,
        error: "The upload wasn't finished in time. Upload the file again.",
      });
      return;
    }
    let refused: string | null;
    try {
      await step.runAction(internal.model.uploadParts.complete, args);
      refused = await step.runAction(internal.model.uploads.check, args);
    } catch {
      await step.runAction(internal.model.uploadParts.abort, args);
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

async function releaseSpace(ctx: MutationCtx, record: Doc<'media'>) {
  if (record.upload?.state !== 'failed') {
    await changeUsedSpace(ctx, record.owner, -record.size);
  }
}

async function current(
  ctx: { db: { get(id: Id<'media'>): Promise<Doc<'media'> | null> } },
  id: Id<'media'>,
  uploadId: string,
) {
  const record = await ctx.db.get(id);
  return record?.upload?.id === uploadId ? record : null;
}

export const target = internalQuery({
  args: { id: v.id('media'), uploadId: v.string() },
  handler: async (ctx, { id, uploadId }) => {
    const record = await current(ctx, id, uploadId);
    return record
      ? { key: keyOf(record), size: record.size, type: record.type }
      : null;
  },
});

export const check = internalAction({
  args: { id: v.id('media'), uploadId: v.string() },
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

export const stored = internalMutation({
  args: { id: v.id('media'), uploadId: v.string() },
  handler: async (ctx, { id, uploadId }) => {
    if (!(await current(ctx, id, uploadId))) return;
    await ctx.db.patch('media', id, {
      confirmedAt: Date.now(),
      upload: undefined,
    });
  },
});

export const fail = internalMutation({
  args: { id: v.id('media'), uploadId: v.string(), error: v.string() },
  handler: async (ctx, { id, uploadId, error }) => {
    const record = await current(ctx, id, uploadId);
    if (!record?.upload || record.confirmedAt !== undefined) return;
    logFailure('upload.failed', { media: id, uploadId, reason: error });
    await releaseSpace(ctx, record);
    await ctx.db.patch('media', id, {
      upload: { ...record.upload, state: 'failed', error },
    });
    await ctx.scheduler.runAfter(UPLOAD_EXPIRY, internal.model.uploads.expire, {
      id,
      uploadId,
    });
  },
});

export const expire = internalMutation({
  args: { id: v.id('media'), uploadId: v.string() },
  handler: async (ctx, { id, uploadId }) => {
    const record = await current(ctx, id, uploadId);
    if (!record?.upload || record.confirmedAt !== undefined) return;
    if (record.upload.state === 'failed') {
      await deleteFile(ctx, record);
    } else if (record.upload.state === 'uploading') {
      await workflow.sendEvent(ctx, {
        workflowId: record.upload.workflowId as WorkflowId,
        name: EVENT,
        error: 'expired',
      });
    }
  },
});

export const ended = internalMutation({
  args: {
    workflowId: vWorkflowId,
    result: vResultValidator,
    context: v.object({ id: v.id('media'), uploadId: v.string() }),
  },
  handler: async (ctx, { workflowId, result, context: { id, uploadId } }) => {
    if (result.kind === 'failed') {
      const record = await current(ctx, id, uploadId);
      if (record?.upload && record.confirmedAt === undefined) {
        await releaseSpace(ctx, record);
        await ctx.db.patch('media', id, {
          upload: {
            ...record.upload,
            state: 'failed',
            error: "The upload couldn't be finished. Upload the file again.",
          },
        });
        await ctx.scheduler.runAfter(
          UPLOAD_EXPIRY,
          internal.model.uploads.expire,
          { id, uploadId },
        );
      }
    }
    await workflow.cleanup(ctx, workflowId);
  },
});

export const uploadsApi = { finish, state };
