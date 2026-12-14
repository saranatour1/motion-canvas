import type { EditorItem } from './types';

/**
 * Finds an item by its id or by its name, the label a person gives it in the
 * editor, so an agent can be told "make the Logo bounce". An id wins over a
 * name. Names match exactly first, then ignoring case and outer spaces.
 * Throws when nothing matches, or when several items share the name.
 */
export function findItem(items: readonly EditorItem[], ref: string): number {
  const byId = items.findIndex(item => item.id === ref);
  if (byId !== -1) return byId;
  const matching = (same: (name: string) => boolean) =>
    items.flatMap((item, index) => (same(item.name) ? [index] : []));
  let found = matching(name => name === ref);
  if (found.length === 0) {
    const wanted = ref.trim().toLowerCase();
    found = matching(name => name.trim().toLowerCase() === wanted);
  }
  if (found.length === 1) return found[0];
  if (found.length === 0) {
    throw new Error(`There is no item with the id or name "${ref}".`);
  }
  const list = found
    .map(index => `${items[index].id} (scene ${items[index].scene})`)
    .join(', ');
  throw new Error(
    `${found.length} items are named "${ref}": ${list}. Pass one of their ids, or rename them so each name is used once.`,
  );
}
