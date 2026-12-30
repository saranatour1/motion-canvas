import type { Doc, Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { MAX_PROJECT_ITEMS } from './limits';

type Item = { id: string };

const MIN_GAP = 1e-9;

export function itemRows(ctx: QueryCtx, project: Id<'projects'>) {
  return ctx.db
    .query('items')
    .withIndex('by_project_order', q => q.eq('project', project))
    .take(MAX_PROJECT_ITEMS);
}

function increasing(orders: (number | undefined)[]) {
  const tails: number[] = [];
  const previous = new Array<number>(orders.length).fill(-1);
  orders.forEach((order, index) => {
    if (order === undefined) return;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (orders[tails[middle]]! < order) low = middle + 1;
      else high = middle;
    }
    previous[index] = low > 0 ? tails[low - 1] : -1;
    tails[low] = index;
  });
  const kept = new Set<number>();
  for (let index = tails.at(-1) ?? -1; index !== -1; index = previous[index]) {
    kept.add(index);
  }
  return kept;
}

export function ordersFor(old: (number | undefined)[]) {
  const kept = increasing(old);
  const orders = old.map((order, index) => (kept.has(index) ? order! : NaN));
  for (let start = 0; start < orders.length;) {
    if (!Number.isNaN(orders[start])) {
      start++;
      continue;
    }
    let end = start;
    while (end < orders.length && Number.isNaN(orders[end])) end++;
    const count = end - start;
    const after = end < orders.length ? orders[end] : undefined;
    const low =
      start > 0 ? orders[start - 1] : (after ?? count + 1) - count - 1;
    const high = after ?? low + count + 1;
    for (let step = 1; step <= count; step++) {
      orders[start + step - 1] = low + ((high - low) * step) / (count + 1);
    }
    start = end;
  }
  const crowded = orders.some(
    (order, index) => index > 0 && order - orders[index - 1] < MIN_GAP,
  );
  return crowded ? orders.map((_, index) => index) : orders;
}

export async function writeItems(
  ctx: MutationCtx,
  project: Id<'projects'>,
  rows: Doc<'items'>[],
  next: readonly unknown[],
  changed?: ReadonlySet<string>,
) {
  const items = next as Item[];
  const byKey = new Map(rows.map(row => [row.key, row]));
  const keys = new Set(items.map(item => item.id));
  for (const row of rows) {
    if (!keys.has(row.key)) await ctx.db.delete('items', row._id);
  }
  const orders = ordersFor(items.map(item => byKey.get(item.id)?.order));
  for (const [index, item] of items.entries()) {
    const row = byKey.get(item.id);
    const order = orders[index];
    if (!row) {
      await ctx.db.insert('items', { project, key: item.id, order, item });
    } else if (changed === undefined || changed.has(item.id)) {
      await ctx.db.patch('items', row._id, { order, item });
    } else if (row.order !== order) {
      await ctx.db.patch('items', row._id, { order });
    }
  }
}

export function dropItems(ctx: MutationCtx, project: Id<'projects'>) {
  return ctx.scheduler.runAfter(0, internal.model.projects.dropItems, {
    project,
  });
}
