import { findItem } from './find';
import type { EditorItem } from './types';

/** Where arranging moves items: one step or all the way, up or down. */
export type ArrangeTo = 'front' | 'forward' | 'backward' | 'back';

export const arrangeTargets = [
  'front',
  'forward',
  'backward',
  'back',
] as const satisfies readonly ArrangeTo[];

/**
 * The ids with the other items of their groups put before them, so the last
 * id stays the main one.
 */
export function withGroupMates(
  items: readonly EditorItem[],
  ids: readonly string[],
): string[] {
  const groups = new Set(
    items.flatMap(item =>
      item.group && ids.includes(item.id) ? [item.group] : [],
    ),
  );
  if (groups.size === 0) return [...ids];
  const mates = items
    .filter(item => groups.has(item.group!) && !ids.includes(item.id))
    .map(item => item.id);
  return [...mates, ...ids];
}

/** The selection after shift-clicking an item: its group joins or leaves. */
export function toggledSelection(
  items: readonly EditorItem[],
  selectedIds: readonly string[],
  id: string,
): string[] {
  if (!selectedIds.includes(id)) return [...selectedIds, id];
  const leaving = withGroupMates(items, [id]);
  return selectedIds.filter(other => !leaving.includes(other));
}

/**
 * The ids of the items named, by id, name or group name, with the rest of
 * their groups.
 */
export function resolveItems(
  items: readonly EditorItem[],
  refs: readonly string[],
): string[] {
  const ids = refs.flatMap(ref => {
    const members = items.filter(item => item.group === ref);
    return members.length > 0
      ? members.map(item => item.id)
      : [items[findItem(items, ref)].id];
  });
  return withGroupMates(items, [...new Set(ids)]);
}

/** A group name no item uses yet, such as Group 2. */
export function unusedGroupName(items: readonly EditorItem[]) {
  const taken = new Set(items.map(item => item.group));
  let count = 1;
  while (taken.has(`Group ${count}`)) count++;
  return `Group ${count}`;
}

/**
 * The items with some of them in one group, moved together to the place of
 * the frontmost one.
 */
export function withGroup(
  items: readonly EditorItem[],
  ids: readonly string[],
  name: string,
): EditorItem[] {
  const members = new Set(ids);
  const picked = items.filter(item => members.has(item.id));
  if (new Set(picked.map(item => item.scene)).size > 1) {
    throw new Error('Only items of the same scene can be grouped.');
  }
  const top = Math.max(
    ...items.flatMap((item, index) => (members.has(item.id) ? [index] : [])),
  );
  return items.flatMap((item, index) => {
    if (index === top) {
      return picked.map(member => ({ ...member, group: name }));
    }
    return members.has(item.id) ? [] : [item];
  });
}

/** The items with some of them out of their groups. */
export function withoutGroup(
  items: readonly EditorItem[],
  ids: readonly string[],
): EditorItem[] {
  return items.map(item => {
    if (!item.group || !ids.includes(item.id)) return item;
    const { group: _, ...rest } = item;
    return rest;
  });
}

/** Copies put in new groups of their own, apart from their originals'. */
export function inNewGroups(
  items: readonly EditorItem[],
  copies: readonly EditorItem[],
): EditorItem[] {
  const names = new Map<string, string>();
  const known = [...items];
  return copies.map(copy => {
    if (!copy.group) return copy;
    let name = names.get(copy.group);
    if (!name) {
      name = unusedGroupName(known);
      names.set(copy.group, name);
      known.push({ ...copy, group: name });
    }
    return { ...copy, group: name };
  });
}

/**
 * The items with some moved up or down their scene's stack, each group
 * moving as one. `stacked` tells which items take part, leaving out ones
 * that aren't drawn, such as comments.
 */
export function arranged(
  items: readonly EditorItem[],
  ids: readonly string[],
  to: ArrangeTo,
  stacked: (item: EditorItem) => boolean = () => true,
): EditorItem[] {
  const moving = new Set(withGroupMates(items, ids));
  const next = [...items];
  const scenes = new Set(
    items.filter(item => moving.has(item.id)).map(item => item.scene),
  );
  for (const scene of scenes) {
    const slots = items.flatMap((item, index) =>
      item.scene === scene && stacked(item) ? [index] : [],
    );
    const units: EditorItem[][] = [];
    for (const slot of slots) {
      const item = items[slot];
      const last = units.at(-1);
      if (item.group && last?.[0].group === item.group) last.push(item);
      else units.push([item]);
    }
    const moves = (unit: EditorItem[]) =>
      unit.some(item => moving.has(item.id));
    reordered(units, moves, to)
      .flat()
      .forEach((item, at) => {
        next[slots[at]] = item;
      });
  }
  return next;
}

function reordered<T>(units: T[], moves: (unit: T) => boolean, to: ArrangeTo) {
  if (to === 'front' || to === 'back') {
    const still = units.filter(unit => !moves(unit));
    const moved = units.filter(moves);
    return to === 'front' ? [...still, ...moved] : [...moved, ...still];
  }
  const order = [...units];
  const up = to === 'forward';
  const indexes = order.map((_, index) => index);
  for (const index of up ? indexes.reverse() : indexes) {
    const other = index + (up ? 1 : -1);
    if (other < 0 || other >= order.length) continue;
    if (moves(order[index]) && !moves(order[other])) {
      [order[index], order[other]] = [order[other], order[index]];
    }
  }
  return order;
}
