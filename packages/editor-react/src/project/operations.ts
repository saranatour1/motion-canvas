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
  | { op: 'put'; item: T; index: number }
  | { op: 'remove'; id: string };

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
    operations.push({ op: 'remove', id: item.id });
    return false;
  });
  to.forEach((item, index) => {
    if (current[index]?.id === item.id && same(current[index], item)) return;
    const operation: ItemOperation<T> = { op: 'put', item, index };
    operations.push(operation);
    current.splice(0, current.length, ...applyOperations(current, [operation]));
  });
  return operations;
}

export type AnchoredOperation<T extends IdentifiedItem = IdentifiedItem> =
  | ItemOperation<T>
  | {
      op: 'put';
      item: T;
      index: number;
      place: { after: string | null; before: string | null };
    };

function neighbours(items: readonly IdentifiedItem[], id: string) {
  const at = items.findIndex(item => item.id === id);
  return at === -1
    ? null
    : { after: items[at - 1]?.id ?? null, before: items[at + 1]?.id ?? null };
}

export function anchorOperations<T extends IdentifiedItem>(
  items: readonly T[],
  operations: readonly ItemOperation<T>[],
): AnchoredOperation<T>[] {
  let current = [...items];
  return operations.map(operation => {
    const was =
      operation.op === 'put' ? neighbours(current, operation.item.id) : null;
    current = applyOperations(current, [operation]);
    if (operation.op === 'remove') return operation;
    const place = neighbours(current, operation.item.id)!;
    return was?.after === place.after && was.before === place.before
      ? operation
      : { ...operation, place };
  });
}

function indexFor<T extends IdentifiedItem>(
  items: readonly T[],
  operation: Extract<AnchoredOperation<T>, { op: 'put' }>,
) {
  if (!('place' in operation)) {
    const at = items.findIndex(item => item.id === operation.item.id);
    return at === -1 ? operation.index : at;
  }
  const rest = items.filter(item => item.id !== operation.item.id);
  const find = (id: string | null) =>
    id === null ? -1 : rest.findIndex(item => item.id === id);
  const { after, before } = operation.place;
  const afterAt = find(after);
  if (afterAt !== -1) return afterAt + 1;
  const beforeAt = find(before);
  if (beforeAt !== -1) return beforeAt;
  return after === null ? 0 : operation.index;
}

export function applyAnchored<T extends IdentifiedItem>(
  items: readonly T[],
  operations: readonly AnchoredOperation<T>[],
): T[] {
  return operations.reduce<T[]>(
    (current, operation) =>
      applyOperations(current, [
        operation.op === 'remove'
          ? operation
          : {
              op: 'put',
              item: operation.item,
              index: indexFor(current, operation),
            },
      ]),
    [...items],
  );
}
