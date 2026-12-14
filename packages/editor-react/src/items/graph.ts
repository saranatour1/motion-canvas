import { connectorPath, containsPoint, isAttached } from './connector';
import type { EditorItem, ItemContext, ItemType, ItemValues } from './types';

/** An item of a scene with its type and its values at the current frame. */
export interface SceneEntry {
  item: EditorItem;
  type: ItemType;
  values: ItemValues;
}

export interface Point {
  x: number;
  y: number;
}

/** Whether items of a type join others, as a connector does. */
export function joinsItems(type: ItemType) {
  return type.fields.some(field => field.type === 'item');
}

/** The shown items of a scene, in drawing order, with their current values. */
export function sceneEntries(
  items: EditorItem[],
  types: ItemType[],
  scene: string | undefined,
  valuesOf: (item: EditorItem) => ItemValues,
): SceneEntry[] {
  const entries: SceneEntry[] = [];
  for (const item of items) {
    if (item.scene !== scene || item.hidden) continue;
    const type = types.find(other => other.type === item.type);
    if (type) entries.push({ item, type, values: valuesOf(item) });
  }
  return entries;
}

/** Lets a connector look up the items it is attached to. */
export function entriesContext(entries: SceneEntry[]): ItemContext {
  return {
    item: id => {
      const entry = entries.find(other => other.item.id === id);
      return entry ? { values: entry.values, type: entry.type } : null;
    },
  };
}

/** The two keys of a connector's end: the item it's on, and its free point. */
export const endKeys = {
  start: { item: 'from', x: 'startX', y: 'startY' },
  end: { item: 'to', x: 'endX', y: 'endY' },
} as const;

export type EndName = keyof typeof endKeys;

/** Where the two ends of a connector are drawn, in scene coordinates. */
export function connectorEnds(entry: SceneEntry, context: ItemContext) {
  const path = connectorPath(entry.values, context);
  const first = path.points[0];
  const last = path.points.at(-1);
  const endOf = (name: EndName, point: [number, number] | undefined) => {
    const keys = endKeys[name];
    const other = isAttached(entry.values[keys.item], context)
      ? context.item(String(entry.values[keys.item]))
      : null;
    if (path.visible && point) return { x: point[0], y: point[1] };
    if (other) {
      return { x: Number(other.values.x ?? 0), y: Number(other.values.y ?? 0) };
    }
    return {
      x: Number(entry.values[keys.x] ?? 0),
      y: Number(entry.values[keys.y] ?? 0),
    };
  };
  return { start: endOf('start', first), end: endOf('end', last) };
}

/**
 * The topmost item, other than a connector, whose bounds hold a point in
 * scene coordinates.
 */
export function itemUnder(
  entries: SceneEntry[],
  point: Point,
  skip?: (entry: SceneEntry) => boolean,
): SceneEntry | null {
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index];
    if (joinsItems(entry.type) || skip?.(entry)) continue;
    if (containsPoint(entry.type, entry.values, point.x, point.y)) return entry;
  }
  return null;
}

/**
 * The changes that move a group of items by an offset. Items move by their
 * position, and connectors by the ends that aren't attached to an item, since
 * attached ends follow their items.
 */
export function moveGroup(
  entries: SceneEntry[],
  ids: Iterable<string>,
  dx: number,
  dy: number,
  context: ItemContext,
): { id: string; values: ItemValues }[] {
  const changes: { id: string; values: ItemValues }[] = [];
  const wanted = new Set(ids);
  for (const entry of entries) {
    if (!wanted.has(entry.item.id)) continue;
    const { values } = entry;
    if (joinsItems(entry.type)) {
      const moved: ItemValues = {};
      for (const name of ['start', 'end'] as const) {
        const keys = endKeys[name];
        if (isAttached(values[keys.item], context)) continue;
        moved[keys.x] = Number(values[keys.x] ?? 0) + dx;
        moved[keys.y] = Number(values[keys.y] ?? 0) + dy;
      }
      if (Object.keys(moved).length > 0) {
        changes.push({ id: entry.item.id, values: moved });
      }
    } else if (values.x !== undefined && values.y !== undefined) {
      changes.push({
        id: entry.item.id,
        values: { x: Number(values.x) + dx, y: Number(values.y) + dy },
      });
    }
  }
  return changes;
}
