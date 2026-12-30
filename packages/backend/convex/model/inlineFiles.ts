import { v } from 'convex/values';
import { internal } from '../_generated/api';
import type { Doc } from '../_generated/dataModel';
import {
  internalAction,
  internalMutation,
  internalQuery,
} from '../_generated/server';
import { logFailure } from '../lib/log';
import { applyToProject, documentOf } from '../lib/projects';
import { importFile } from './media';

type Values = Record<string, unknown>;
type Item = { id: string; values?: Values };

const CLEANUP = 'cleanup';

export const inlineValues = (item: Item) =>
  Object.entries(item.values ?? {}).filter(
    (entry): entry is [string, string] =>
      typeof entry[1] === 'string' && entry[1].startsWith('data:'),
  );

export const rowFor = internalQuery({
  args: { row: v.id('items') },
  handler: async (ctx, { row: id }) => {
    const row = await ctx.db.get('items', id);
    const project = row && (await ctx.db.get('projects', row.project));
    if (!row || !project) return null;
    return {
      owner: project.owner,
      project: project._id,
      key: row.key,
      inline: inlineValues(row.item as Item),
    };
  },
});

export const replace = internalMutation({
  args: { project: v.id('projects'), key: v.string(), values: v.any() },
  handler: async (ctx, { project: id, key, values }) => {
    const project: Doc<'projects'> | null = await ctx.db.get('projects', id);
    if (!project) return;
    const items = (await documentOf(ctx, project)).items as Item[];
    const index = items.findIndex(item => item.id === key);
    if (index === -1) return;
    const item = items[index];
    await applyToProject(
      ctx,
      project.owner,
      project.name,
      [
        {
          op: 'put',
          item: { ...item, values: { ...item.values, ...values } },
          index,
        },
      ],
      CLEANUP,
    );
  },
});

export const convert = internalAction({
  args: { row: v.id('items') },
  handler: async (ctx, { row }) => {
    const found = await ctx.runQuery(internal.model.inlineFiles.rowFor, {
      row,
    });
    if (!found || found.inline.length === 0) return;
    const values: Values = {};
    for (const [key, data] of found.inline) {
      try {
        values[key] = (
          await importFile(ctx, { userId: found.owner, data })
        ).src;
      } catch (error) {
        logFailure('item.inline_file', { row, key }, error);
      }
    }
    if (Object.keys(values).length === 0) return;
    await ctx.runMutation(internal.model.inlineFiles.replace, {
      project: found.project,
      key: found.key,
      values,
    });
  },
});
