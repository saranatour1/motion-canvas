import type { EditorItem } from './types';

const cache = new WeakMap<readonly EditorItem[], Map<string, string>>();
const shared = new WeakMap<readonly EditorItem[], Map<string, string>>();

export function takes(items: readonly EditorItem[]): Map<string, string> {
  const known = cache.get(items);
  if (known) return known;
  const firsts = new Map<string, string>();
  const runs = new Map<string, { first: string; end: number }[]>();
  const sorted = items
    .filter(item => typeof item.values.src === 'string' && item.values.src)
    .sort((a, b) => (a.clip?.start ?? 0) - (b.clip?.start ?? 0));
  for (const item of sorted) {
    const file = `${item.scene}\n${item.type}\n${item.values.src}`;
    const list = runs.get(file) ?? [];
    const start = item.clip?.start ?? 0;
    const end = item.clip?.end ?? Infinity;
    const run = list.find(other => other.end <= start);
    if (run) run.end = end;
    else list.push({ first: item.id, end });
    runs.set(file, list);
    firsts.set(item.id, run?.first ?? item.id);
  }
  cache.set(items, firsts);
  return firsts;
}

export function takeItems(
  items: readonly EditorItem[],
  id: string,
): EditorItem[] {
  const all = takes(items);
  const first = all.get(id);
  return items
    .filter(item => first !== undefined && all.get(item.id) === first)
    .sort((a, b) => (a.clip?.start ?? 0) - (b.clip?.start ?? 0));
}

export function mediaOwners(items: readonly EditorItem[]): Map<string, string> {
  const known = shared.get(items);
  if (known) return known;
  const firsts = takes(items);
  const owners = new Map<string, string>();
  const playing = new Map<string, string>();
  for (const item of items) {
    const first = firsts.get(item.id);
    if (first === undefined) continue;
    const same = [
      item.scene,
      item.type,
      item.values.src,
      item.clip?.start,
      item.clip?.end,
      item.values.start ?? 0,
      item.values.speed ?? 1,
    ].join('\n');
    const owner = playing.get(same) ?? first;
    playing.set(same, owner);
    owners.set(item.id, owner);
  }
  shared.set(items, owners);
  return owners;
}
