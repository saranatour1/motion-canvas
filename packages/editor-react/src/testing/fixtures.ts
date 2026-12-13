import type { EditorItem } from '../items/types';
import { type ItemOperation, applyOperations } from '../project/operations';
import type { ProjectStore, StoredProject } from '../project/store';

export function item(
  id: string,
  values: EditorItem['values'] = {},
): EditorItem {
  return {
    id,
    type: 'rect',
    name: id,
    scene: 'main',
    hidden: false,
    layer: 'front',
    values,
  };
}

export const ids = (items: readonly { id: string }[]) => items.map(i => i.id);

export function memoryStore(initial: EditorItem[] | null = []) {
  let saved: StoredProject | null = initial && {
    document: { schemaVersion: 1, items: initial },
    rev: 0,
  };
  const watchers = new Set<(project: StoredProject | null) => void>();
  const applied: ItemOperation<EditorItem>[][] = [];
  const control = {
    failApply: false,
    loading: null as Promise<void> | null,
  };
  const items = () =>
    (saved?.document as { items: EditorItem[] } | undefined)?.items ?? [];
  const publish = (next: EditorItem[]) => {
    saved = {
      document: { schemaVersion: 1, items: next },
      rev: (saved?.rev ?? -1) + 1,
    };
    watchers.forEach(watcher => watcher(saved));
    return saved;
  };
  const store: ProjectStore = {
    async load() {
      await control.loading;
      return saved && structuredClone(saved);
    },
    async apply(_project, operations) {
      if (control.failApply) throw new Error('offline');
      applied.push(structuredClone(operations));
      return { rev: publish(applyOperations(items(), operations)).rev };
    },
    watch(_project, onChange) {
      watchers.add(onChange);
      return () => watchers.delete(onChange);
    },
  };
  return {
    store,
    applied,
    control,
    items,
    publish,
    send: (project: StoredProject | null) =>
      watchers.forEach(watcher => watcher(project)),
    watching: () => watchers.size,
  };
}
