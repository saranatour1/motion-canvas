import {
  type ItemOperation,
  applyOperations,
} from '@motion-canvas/editor-react/operations';
import { ConvexError, type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import {
  HISTORY_READ_BUDGET,
  MAX_CHANGE_LENGTH,
  MAX_KEPT_CHANGES,
} from './limits';
import type { vItemOperation } from './projects';
import { isCheckpoint, readSnapshot, releaseSnapshot } from './snapshots';

// Each project's recent history, in `changes`: a row per revision with the
// operations it applied and the items they replaced. Agents read it as a
// change feed, and a project goes back to a checkpoint by undoing the rows
// after it, newest first.

type Operation = Infer<typeof vItemOperation>;
type Item = { id: string };
export const vBefore = v.array(
  v.object({ id: v.string(), index: v.number(), item: v.optional(v.any()) }),
);
type Before = Infer<typeof vBefore>;

/**
 * Which AI app made a change, and with which of its tools: the name the
 * connection has (what the app calls itself when it connects, or the API
 * key's name) and the MCP tool or action, for the activity log.
 */
export const vVia = v.object({ app: v.string(), tool: v.string() });
export type Via = Infer<typeof vVia>;

/** Who changed a project from the editor. */
export const EDITOR = 'editor';

/** The items the operations replace, where they were, before they apply. */
function replaced(items: readonly Item[], operations: Operation[]): Before {
  const before: Before = [];
  const seen = new Set<string>();
  let current = items;
  for (const operation of operations) {
    const id = operation.op === 'put' ? operation.item.id : operation.id;
    if (!seen.has(id)) {
      seen.add(id);
      const index = current.findIndex(item => item.id === id);
      before.push(
        index === -1
          ? { id, index: current.length }
          : { id, index, item: current[index] },
      );
    }
    current = applyOperations(current, [operation as ItemOperation<Item>]);
  }
  return before;
}

/** Writes down a change, and forgets the oldest ones past the limit. */
export async function recordChange(
  ctx: MutationCtx,
  change: {
    project: Id<'projects'>;
    rev: number;
    by: string;
    via?: Via;
    items: readonly Item[];
    operations: Operation[];
  },
) {
  const before = replaced(change.items, change.operations);
  const fits =
    JSON.stringify(change.operations).length + JSON.stringify(before).length <
    MAX_CHANGE_LENGTH;
  const detailsId = fits
    ? await ctx.db.insert('changeDetails', {
        operations: change.operations,
        before,
      })
    : undefined;
  await ctx.db.insert('changes', {
    project: change.project,
    rev: change.rev,
    by: change.by,
    ...(change.via ? { via: change.via } : {}),
    items: idsOf(change.operations),
    ...(detailsId ? { detailsId } : {}),
    at: Date.now(),
  });
  const old = await ctx.db
    .query('changes')
    .withIndex('by_project_rev', q =>
      q.eq('project', change.project).lt('rev', change.rev - MAX_KEPT_CHANGES),
    )
    .take(8);
  for (const row of old) await deleteChange(ctx, row);
  return detailsId !== undefined;
}

export async function deleteChange(ctx: MutationCtx, change: Doc<'changes'>) {
  if (change.detailsId) await ctx.db.delete('changeDetails', change.detailsId);
  await ctx.db.delete('changes', change._id);
  if (change.checkpoint !== undefined) {
    await releaseSnapshot(ctx, change.project, change.rev);
  }
}

export async function withDetails(
  ctx: QueryCtx,
  change: Doc<'changes'>,
): Promise<Doc<'changes'>> {
  const details = change.detailsId
    ? await ctx.db.get('changeDetails', change.detailsId)
    : null;
  return details
    ? { ...change, operations: details.operations, before: details.before }
    : change;
}

export async function moveChange(ctx: MutationCtx, change: Doc<'changes'>) {
  if (change.operations === undefined && change.before === undefined) return;
  const detailsId =
    change.operations && change.before
      ? await ctx.db.insert('changeDetails', {
          operations: change.operations,
          before: change.before,
        })
      : undefined;
  await ctx.db.patch('changes', change._id, {
    items: touched(change),
    detailsId,
    operations: undefined,
    before: undefined,
  });
}

/** A project's changes after a revision, oldest first. */
export function changesSince(
  ctx: QueryCtx,
  project: Id<'projects'>,
  rev: number,
) {
  return ctx.db
    .query('changes')
    .withIndex('by_project_rev', q => q.eq('project', project).gt('rev', rev));
}

export async function detailedSince(
  ctx: QueryCtx,
  project: Id<'projects'>,
  rev: number,
) {
  const rows: Doc<'changes'>[] = [];
  for await (const row of changesSince(ctx, project, rev).order('desc')) {
    rows.push(await withDetails(ctx, row));
    const { bytesRead } = await ctx.meta.getTransactionMetrics();
    if (bytesRead.used > HISTORY_READ_BUDGET) {
      throw new ConvexError(
        `The changes since revision ${rev} are too large to go back over at once. Go back to a later revision or a checkpoint first.`,
      );
    }
  }
  return rows;
}

/** The items a checkpoint at a revision kept, when one did. */
export async function snapshotAt(
  ctx: QueryCtx,
  project: Doc<'projects'>,
  rev: number,
) {
  if (
    rev === project.snapshotRev ||
    (await isCheckpoint(ctx, project._id, rev))
  ) {
    const snapshot = await readSnapshot(ctx, project._id, rev);
    if (snapshot) return snapshot.items;
  }
  const rows = await ctx.db
    .query('changes')
    .withIndex('by_project_rev', q =>
      q.eq('project', project._id).eq('rev', rev),
    )
    .take(MAX_KEPT_CHANGES);
  for (const row of rows) {
    if (row.checkpoint === undefined || !row.detailsId) continue;
    const details = await ctx.db.get('changeDetails', row.detailsId);
    if (details?.document) return details.document.items as Item[];
  }
  return null;
}

/**
 * The items as they were at a revision, from the items now and the changes
 * since, or an error message when some change can't be undone.
 */
export function itemsAt(
  items: readonly Item[],
  since: Doc<'changes'>[],
): Item[] | string {
  let current = [...items];
  for (const change of [...since].sort((a, b) => b.rev - a.rev)) {
    if (change.checkpoint !== undefined) continue;
    if (!change.operations || !change.before) {
      return `Change ${change.rev} was too large to keep, so the project can't go back past it.`;
    }
    for (const { id, index, item } of [...change.before].reverse()) {
      current = applyOperations(current, [
        item === undefined
          ? { op: 'remove', id }
          : { op: 'put', item: item as Item, index },
      ]);
    }
  }
  return current;
}

/** The ids of the items a change touched. */
export function touched(change: Doc<'changes'>): string[] {
  return change.items ?? idsOf(change.operations ?? []);
}

function idsOf(operations: Operation[]) {
  return [
    ...new Set(
      operations.map(operation =>
        operation.op === 'put' ? operation.item.id : operation.id,
      ),
    ),
  ];
}

/** What a change did to one item, for a diff. */
export const vItemDiff = v.object({
  id: v.string(),
  /** The item's name after the change, or before it when it was removed. */
  name: v.string(),
  change: v.union(
    v.literal('added'),
    v.literal('removed'),
    v.literal('changed'),
  ),
  /** The fields that changed, such as `clip` or `values.text`. */
  fields: v.array(v.string()),
});
export type ItemDiff = Infer<typeof vItemDiff>;

type Fields = Record<string, unknown>;

/** The top-level fields, and each of `values`, that differ. */
function changedFields(before: Fields, after: Fields): string[] {
  const fields: string[] = [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    if (key === 'id') continue;
    if (key === 'values') {
      const a = (before.values ?? {}) as Fields;
      const b = (after.values ?? {}) as Fields;
      for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (JSON.stringify(a[name]) !== JSON.stringify(b[name])) {
          fields.push(`values.${name}`);
        }
      }
    } else if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      fields.push(key);
    }
  }
  return fields;
}

/**
 * What a change did to each item it touched: added, removed, or which fields
 * changed. Empty for a checkpoint, or a change too large to keep.
 */
export function diffOf(change: Doc<'changes'>): ItemDiff[] {
  const after = new Map<string, Fields | undefined>();
  const moved = new Map<string, number>();
  for (const operation of change.operations ?? []) {
    if (operation.op === 'put') {
      after.set(operation.item.id, operation.item as Fields);
      moved.set(operation.item.id, operation.index);
    } else {
      after.set(operation.id, undefined);
    }
  }
  const diffs: ItemDiff[] = [];
  for (const { id, index, item } of change.before ?? []) {
    const old = item as Fields | undefined;
    const now = after.get(id);
    const name = String((now ?? old)?.name ?? id);
    if (old === undefined && now === undefined) continue;
    if (old === undefined) {
      diffs.push({ id, name, change: 'added', fields: [] });
    } else if (now === undefined) {
      diffs.push({ id, name, change: 'removed', fields: [] });
    } else {
      const fields = changedFields(old, now);
      // Only moved up or down the layers.
      if (fields.length === 0 && moved.get(id) !== index) fields.push('order');
      if (fields.length > 0) {
        diffs.push({ id, name, change: 'changed', fields });
      }
    }
  }
  return diffs;
}
