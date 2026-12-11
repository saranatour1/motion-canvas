import {
  type ItemOperation,
  applyOperations,
} from '@motion-canvas/editor-react/operations';
import {type Infer, v} from 'convex/values';
import type {Doc, Id} from '../_generated/dataModel';
import type {MutationCtx, QueryCtx} from '../_generated/server';
import {MAX_CHANGE_LENGTH, MAX_KEPT_CHANGES} from './limits';
import type {vItemOperation} from './projects';

// Each project's recent history, in `changes`: a row per revision with the
// operations it applied and the items they replaced. Agents read it as a
// change feed, and a project goes back to a checkpoint by undoing the rows
// after it, newest first.

type Operation = Infer<typeof vItemOperation>;
type Item = {id: string};
type Before = NonNullable<Doc<'changes'>['before']>;

/**
 * Which AI app made a change, and with which of its tools: the name the
 * connection has (what the app calls itself when it connects, or the API
 * key's name) and the MCP tool or action, for the activity log.
 */
export const vVia = v.object({app: v.string(), tool: v.string()});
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
          ? {id, index: current.length}
          : {id, index, item: current[index]},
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
  await ctx.db.insert('changes', {
    project: change.project,
    rev: change.rev,
    by: change.by,
    ...(change.via ? {via: change.via} : {}),
    ...(fits ? {operations: change.operations, before} : {}),
    at: Date.now(),
  });
  const old = await ctx.db
    .query('changes')
    .withIndex('by_project_rev', q =>
      q.eq('project', change.project).lt('rev', change.rev - MAX_KEPT_CHANGES),
    )
    .take(8);
  for (const row of old) await ctx.db.delete(row._id);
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
    for (const {id, index, item} of [...change.before].reverse()) {
      current = applyOperations(current, [
        item === undefined
          ? {op: 'remove', id}
          : {op: 'put', item: item as Item, index},
      ]);
    }
  }
  return current;
}

/** The ids of the items a change touched. */
export function touched(change: Doc<'changes'>): string[] {
  return (change.operations ?? []).map((operation: Operation) =>
    operation.op === 'put' ? operation.item.id : operation.id,
  );
}
