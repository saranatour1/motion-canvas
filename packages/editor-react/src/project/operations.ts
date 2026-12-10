// Changes to a project's items as data, so they can be sent, stored, undone
// and applied anywhere: in the browser, in a database function, or for an
// agent. Nothing here touches the DOM or React, and nothing here knows an
// item's fields beyond its `id`.

/** An item as the operations see it: anything with an `id`. */
export interface IdentifiedItem {
  id: string;
}

/**
 * One change to a list of items.
 *
 * - `put` places the item at `index`, replacing any item with the same `id`.
 *   It adds, changes and moves items.
 * - `remove` takes the item with `id` out. Nothing happens when it is gone.
 *
 * Both can be applied twice, or after other changes, and still make sense,
 * which is what lets edits from several places be merged.
 */
export type ItemOperation<T extends IdentifiedItem = IdentifiedItem> =
  | {op: 'put'; item: T; index: number}
  | {op: 'remove'; id: string};

/** Applies operations in order, without changing `items`. */
export function applyOperations<T extends IdentifiedItem>(
  items: readonly T[],
  operations: readonly ItemOperation<T>[],
): T[] {
  const result = [...items];
  for (const operation of operations) {
    const at = result.findIndex(item =>
      operation.op === 'put'
        ? item.id === operation.item.id
        : item.id === operation.id,
    );
    if (at !== -1) result.splice(at, 1);
    if (operation.op === 'put') {
      const index = Math.max(0, Math.min(operation.index, result.length));
      result.splice(index, 0, operation.item);
    }
  }
  return result;
}

function same(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The operations that turn `from` into `to`. Unchanged items, by reference
 * or by value, make none.
 */
export function diffItems<T extends IdentifiedItem>(
  from: readonly T[],
  to: readonly T[],
): ItemOperation<T>[] {
  const operations: ItemOperation<T>[] = [];
  const kept = new Set(to.map(item => item.id));
  const current = from.filter(item => {
    if (kept.has(item.id)) return true;
    operations.push({op: 'remove', id: item.id});
    return false;
  });
  to.forEach((item, index) => {
    if (current[index]?.id === item.id && same(current[index], item)) return;
    const operation: ItemOperation<T> = {op: 'put', item, index};
    operations.push(operation);
    current.splice(0, current.length, ...applyOperations(current, [operation]));
  });
  return operations;
}
