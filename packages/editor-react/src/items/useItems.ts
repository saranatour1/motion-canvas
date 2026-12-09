import {useCallback, useMemo} from 'react';
import {usePersistentState} from '../hooks/usePersistentState';
import type {EditorItem, ItemType, ItemValues} from './types';

function parseItems(stored: unknown): EditorItem[] | null {
  if (!Array.isArray(stored)) return null;
  return stored.filter(
    (item): item is EditorItem =>
      !!item &&
      typeof item.id === 'string' &&
      typeof item.type === 'string' &&
      typeof item.scene === 'string' &&
      typeof item.values === 'object',
  );
}

function newId() {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * The items added to a project's scenes, saved in the browser per project.
 */
export function useItems(projectName: string) {
  const [items, setItems] = usePersistentState<EditorItem[]>(
    `motion-canvas-editor:items:${projectName}`,
    [],
    parseItems,
  );

  const add = useCallback(
    (type: ItemType, scene: string, layer: EditorItem['layer']) => {
      const item: EditorItem = {
        id: newId(),
        type: type.type,
        name: '',
        scene,
        hidden: false,
        layer,
        values: {...type.defaults},
      };
      setItems(previous => {
        const count = previous.filter(other => other.type === type.type).length;
        item.name = `${type.label} ${count + 1}`;
        return [...previous, item];
      });
      return item.id;
    },
    [setItems],
  );

  const update = useCallback(
    (id: string, change: Partial<Omit<EditorItem, 'id' | 'values'>>) => {
      setItems(previous =>
        previous.map(item => (item.id === id ? {...item, ...change} : item)),
      );
    },
    [setItems],
  );

  const setValues = useCallback(
    (id: string, values: ItemValues) => {
      setItems(previous =>
        previous.map(item =>
          item.id === id
            ? {...item, values: {...item.values, ...values}}
            : item,
        ),
      );
    },
    [setItems],
  );

  const remove = useCallback(
    (id: string) => {
      setItems(previous => previous.filter(item => item.id !== id));
    },
    [setItems],
  );

  const duplicate = useCallback(
    (id: string) => {
      const copyId = newId();
      setItems(previous => {
        const index = previous.findIndex(item => item.id === id);
        if (index < 0) return previous;
        const original = previous[index];
        const copy: EditorItem = {
          ...original,
          id: copyId,
          name: `${original.name} copy`,
          values: {
            ...original.values,
            x: Number(original.values.x ?? 0) + 40,
            y: Number(original.values.y ?? 0) + 40,
          },
        };
        return [
          ...previous.slice(0, index + 1),
          copy,
          ...previous.slice(index + 1),
        ];
      });
      return copyId;
    },
    [setItems],
  );

  /** Moves an item one step up (towards the front) or down its scene's list. */
  const move = useCallback(
    (id: string, direction: 1 | -1) => {
      setItems(previous => {
        const index = previous.findIndex(item => item.id === id);
        if (index < 0) return previous;
        const scene = previous[index].scene;
        let target = index + direction;
        while (
          target >= 0 &&
          target < previous.length &&
          previous[target].scene !== scene
        ) {
          target += direction;
        }
        if (target < 0 || target >= previous.length) return previous;
        const next = [...previous];
        [next[index], next[target]] = [next[target], next[index]];
        return next;
      });
    },
    [setItems],
  );

  return useMemo(
    () => ({items, add, update, setValues, remove, duplicate, move}),
    [items, add, update, setValues, remove, duplicate, move],
  );
}

export type ItemsStore = ReturnType<typeof useItems>;
