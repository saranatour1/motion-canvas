import {useCallback, useMemo} from 'react';
import {usePersistentState} from '../hooks/usePersistentState';
import {
  parseKeyframes,
  withKeyToggled,
  withKeyframe,
  withKeyframeEasing,
  withKeyframeMoved,
  withKeyframeRemoved,
  withOffset,
  withValuesAt,
  withoutMotion,
} from './keyframes';
import type {
  EasingName,
  EditorItem,
  ItemType,
  ItemValue,
  ItemValues,
} from './types';

function parseItems(stored: unknown): EditorItem[] | null {
  if (!Array.isArray(stored)) return null;
  return stored
    .filter(
      (item): item is EditorItem =>
        !!item &&
        typeof item.id === 'string' &&
        typeof item.type === 'string' &&
        typeof item.scene === 'string' &&
        typeof item.values === 'object',
    )
    .map(item => ({...item, keyframes: parseKeyframes(item.keyframes)}));
}

function newId() {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * The items added to a project's scenes, with their keyframes, saved in the
 * browser per project.
 *
 * @remarks
 * Frames passed here count from the first frame of the item's scene.
 */
export function useItems(projectName: string) {
  const [items, setItems] = usePersistentState<EditorItem[]>(
    `motion-canvas-editor:items:${projectName}`,
    [],
    parseItems,
  );

  /** Applies a change to one item. */
  const change = useCallback(
    (id: string, apply: (item: EditorItem) => EditorItem) => {
      setItems(previous =>
        previous.map(item => (item.id === id ? apply(item) : item)),
      );
    },
    [setItems],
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
    (
      id: string,
      values: Partial<Omit<EditorItem, 'id' | 'values' | 'keyframes'>>,
    ) => change(id, item => ({...item, ...values})),
    [change],
  );

  /**
   * Changes values at a frame: a field that moves is keyed there, and any
   * other field changes for the whole scene.
   */
  const setValues = useCallback(
    (id: string, values: ItemValues, frame: number) =>
      change(id, item => withValuesAt(item, values, frame, newId)),
    [change],
  );

  /** Starts or stops keying one field at a frame. */
  const toggleKey = useCallback(
    (id: string, key: string, frame: number, value: ItemValue) =>
      change(id, item => withKeyToggled(item, key, frame, value, newId)),
    [change],
  );

  /** Keys values at a frame. */
  const addKeyframe = useCallback(
    (id: string, values: ItemValues, frame: number) =>
      change(id, item => withKeyframe(item, values, frame, newId)),
    [change],
  );

  const moveKeyframe = useCallback(
    (id: string, keyframeId: string, frame: number) =>
      change(id, item => withKeyframeMoved(item, keyframeId, frame)),
    [change],
  );

  const removeKeyframe = useCallback(
    (id: string, keyframeId: string) =>
      change(id, item => withKeyframeRemoved(item, keyframeId)),
    [change],
  );

  const setEasing = useCallback(
    (id: string, keyframeId: string, easing: EasingName) =>
      change(id, item => withKeyframeEasing(item, keyframeId, easing)),
    [change],
  );

  /** Removes every keyframe, keeping the values the item has at a frame. */
  const clearMotion = useCallback(
    (id: string, type: ItemType, frame: number) =>
      change(id, item => withoutMotion(item, type, frame)),
    [change],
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
        const shifted = withOffset(original, 40, 40);
        const copy: EditorItem = {
          ...shifted,
          id: copyId,
          name: `${original.name} copy`,
          keyframes: shifted.keyframes?.map(keyframe => ({
            ...keyframe,
            id: newId(),
          })),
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
    () => ({
      items,
      add,
      update,
      setValues,
      toggleKey,
      addKeyframe,
      moveKeyframe,
      removeKeyframe,
      setEasing,
      clearMotion,
      remove,
      duplicate,
      move,
    }),
    [
      items,
      add,
      update,
      setValues,
      toggleKey,
      addKeyframe,
      moveKeyframe,
      removeKeyframe,
      setEasing,
      clearMotion,
      remove,
      duplicate,
      move,
    ],
  );
}

export type ItemsStore = ReturnType<typeof useItems>;
