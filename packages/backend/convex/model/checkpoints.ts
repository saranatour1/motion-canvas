import { v } from 'convex/values';
import { internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import {
  type QueryCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from '../_generated/server';
import { detailedSince, itemsAt } from '../lib/changes';
import { documentOf, revOf } from '../lib/projects';
import { dropSnapshot, legacyItemsAt } from '../lib/snapshots';

type Item = { id: string };

async function itemsAtChange(ctx: QueryCtx, id: Id<'changes'>) {
  const change = await ctx.db.get('changes', id);
  const project = change && (await ctx.db.get('projects', change.project));
  if (!change || !project) return null;
  const legacy = await legacyItemsAt(ctx, change);
  if (legacy) return legacy;
  const items = (await documentOf(ctx, project)).items as Item[];
  if (change.rev === (await revOf(ctx, project))) return items;
  const at = itemsAt(items, await detailedSince(ctx, project._id, change.rev));
  return typeof at === 'string' ? null : at;
}

export const itemsFor = internalQuery({
  args: { change: v.id('changes') },
  handler: (ctx, { change }) => itemsAtChange(ctx, change),
});

export const attach = internalMutation({
  args: { change: v.id('changes'), file: v.id('_storage') },
  handler: async (ctx, { change: id, file }) => {
    const change = await ctx.db.get('changes', id);
    if (!change) {
      await ctx.storage.delete(file);
      return;
    }
    if (change.file) await ctx.storage.delete(change.file);
    await ctx.db.patch('changes', id, { file });
    const details = change.detailsId
      ? await ctx.db.get('changeDetails', change.detailsId)
      : null;
    if (details?.document) {
      await ctx.db.patch('changeDetails', details._id, { document: undefined });
    }
    const project = await ctx.db.get('projects', change.project);
    if (project?.snapshotRev !== change.rev) {
      await dropSnapshot(ctx, change.project, change.rev);
    }
  },
});

export const save = internalAction({
  args: { change: v.id('changes') },
  handler: async (ctx, { change }) => {
    const items = await ctx.runQuery(internal.model.checkpoints.itemsFor, {
      change,
    });
    if (!items) return;
    const file = await ctx.storage.store(
      new Blob([JSON.stringify(items)], { type: 'application/json' }),
    );
    await ctx.runMutation(internal.model.checkpoints.attach, { change, file });
  },
});

export const fileFor = internalQuery({
  args: { userId: v.id('users'), project: v.string(), checkpoint: v.string() },
  handler: async (ctx, { userId, project: name, checkpoint }) => {
    const project = await ctx.db
      .query('projects')
      .withIndex('by_owner_name', q => q.eq('owner', userId).eq('name', name))
      .unique();
    if (!project) return null;
    const marker = await ctx.db
      .query('changes')
      .withIndex('by_project_checkpoint', q =>
        q.eq('project', project._id).eq('checkpoint', checkpoint),
      )
      .first();
    return marker?.file ?? null;
  },
});
