import type {EditorItem} from './types';

const cache = new WeakMap<readonly EditorItem[], Map<string, string>>();

export function takes(items: readonly EditorItem[]): Map<string, string> {
  const known = cache.get(items);
  if (known) return known;
  const firsts = new Map<string, string>();
  const runs = new Map<string, {first: string; end: number}[]>();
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
    else list.push({first: item.id, end});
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
