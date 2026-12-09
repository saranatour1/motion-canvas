import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {usePersistentState} from '../hooks/usePersistentState';
import {splitClip} from './clips';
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

function parseClip(stored: unknown): EditorItem['clip'] {
  const clip = stored as {start?: unknown; end?: unknown} | null;
  if (
    !clip ||
    typeof clip.start !== 'number' ||
    typeof clip.end !== 'number' ||
    !(clip.end > clip.start)
  ) {
    return undefined;
  }
  return {start: clip.start, end: clip.end};
}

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
    .map(item => ({
      ...item,
      keyframes: parseKeyframes(item.keyframes),
      clip: parseClip(item.clip),
    }));
}

/** How many changes undo can step back through. */
const HISTORY_LIMIT = 100;

/**
 * Changes of the same kind that follow each other within this many
 * milliseconds are undone together, so a drag or typing a number is one step.
 */
const MERGE_WINDOW = 1000;

interface History {
  past: EditorItem[][];
  future: EditorItem[][];
  lastKind: string | null;
  lastAt: number;
}

const emptyHistory = (): History => ({
  past: [],
  future: [],
  lastKind: null,
  lastAt: 0,
});

function newId() {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Typing a name or code makes one undo step, not one per letter. */
function typingKind(id: string, values: object): string | undefined {
  const keys = Object.keys(values).join();
  return keys === 'name' || keys === 'code' ? `${keys}:${id}` : undefined;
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

  // The items as of the last change, read by changes made before the next
  // render.
  const latest = useRef(items);
  useEffect(() => {
    latest.current = items;
  }, [items]);

  const history = useRef<History>(emptyHistory());
  const [steps, setSteps] = useState({undo: 0, redo: 0});
  const countSteps = useCallback(() => {
    const {past, future} = history.current;
    setSteps({undo: past.length, redo: future.length});
  }, []);

  // Each project has its own history.
  useEffect(() => {
    history.current = emptyHistory();
    countSteps();
  }, [projectName, countSteps]);

  /**
   * Makes a change that undo can take back.
   *
   * @param kind - Changes of the same kind made in quick succession are undone
   *               together. Leave it out to always make a step of its own.
   */
  const commit = useCallback(
    (apply: (previous: EditorItem[]) => EditorItem[], kind?: string) => {
      const previous = latest.current;
      const next = apply(previous);
      if (next === previous) return;

      const record = history.current;
      const now = Date.now();
      const merges =
        kind !== undefined &&
        kind === record.lastKind &&
        now - record.lastAt < MERGE_WINDOW;
      if (!merges) {
        record.past.push(previous);
        if (record.past.length > HISTORY_LIMIT) record.past.shift();
      }
      record.future = [];
      record.lastKind = kind ?? null;
      record.lastAt = now;

      latest.current = next;
      setItems(next);
      countSteps();
    },
    [setItems, countSteps],
  );

  /** Takes back the last change. */
  const undo = useCallback(() => {
    const record = history.current;
    const previous = record.past.pop();
    if (!previous) return;
    record.future.push(latest.current);
    record.lastKind = null;
    latest.current = previous;
    setItems(previous);
    countSteps();
  }, [setItems, countSteps]);

  /** Makes the last change that was undone again. */
  const redo = useCallback(() => {
    const record = history.current;
    const next = record.future.pop();
    if (!next) return;
    record.past.push(latest.current);
    record.lastKind = null;
    latest.current = next;
    setItems(next);
    countSteps();
  }, [setItems, countSteps]);

  /** Applies a change to one item. */
  const change = useCallback(
    (id: string, apply: (item: EditorItem) => EditorItem, kind?: string) => {
      commit(previous => {
        if (!previous.some(item => item.id === id)) return previous;
        return previous.map(item => (item.id === id ? apply(item) : item));
      }, kind);
    },
    [commit],
  );

  const add = useCallback(
    (
      type: ItemType,
      scene: string,
      layer: EditorItem['layer'],
      values?: ItemValues,
    ) => {
      const item: EditorItem = {
        id: newId(),
        type: type.type,
        name: '',
        scene,
        hidden: false,
        layer,
        values: {...type.defaults, ...values},
      };
      commit(previous => {
        const count = previous.filter(other => other.type === type.type).length;
        return [...previous, {...item, name: `${type.label} ${count + 1}`}];
      });
      return item.id;
    },
    [commit],
  );

  const update = useCallback(
    (
      id: string,
      values: Partial<Omit<EditorItem, 'id' | 'values' | 'keyframes'>>,
    ) =>
      change(
        id,
        item => ({...item, ...values}),
        // Typing a name or code is one step; a toggle is a step of its own.
        typingKind(id, values),
      ),
    [change],
  );

  /**
   * Changes values at a frame: a field that moves is keyed there, and any
   * other field changes for the whole scene.
   */
  const setValues = useCallback(
    (id: string, values: ItemValues, frame: number) =>
      change(
        id,
        item => withValuesAt(item, values, frame, newId),
        `values:${id}:${frame}:${Object.keys(values).sort().join()}`,
      ),
    [change],
  );

  /**
   * Changes values of several items at a frame as one step, such as when a
   * group of items is dragged together.
   */
  const setMany = useCallback(
    (changes: {id: string; values: ItemValues}[], frame: number) => {
      if (changes.length === 0) return;
      const byId = new Map(changes.map(entry => [entry.id, entry.values]));
      const kind = `many:${frame}:${changes
        .map(entry => `${entry.id}=${Object.keys(entry.values).sort().join()}`)
        .sort()
        .join(';')}`;
      commit(previous => {
        if (!previous.some(item => byId.has(item.id))) return previous;
        return previous.map(item => {
          const values = byId.get(item.id);
          return values ? withValuesAt(item, values, frame, newId) : item;
        });
      }, kind);
    },
    [commit],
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

  /**
   * Replaces an item with a changed copy. Changes of the same kind made in
   * quick succession, such as while dragging, are undone together.
   */
  const edit = useCallback(
    (id: string, apply: (item: EditorItem) => EditorItem, kind?: string) =>
      change(id, apply, kind),
    [change],
  );

  /**
   * Splits an item's clip at a frame, putting the part after it in a copy
   * just above the item. Returns the copy's id, or `null` when the frame
   * isn't inside the clip.
   */
  const split = useCallback(
    (
      id: string,
      type: ItemType | undefined,
      frame: number,
      sceneLength: number,
      framesToSeconds: (frames: number) => number,
    ) => {
      let copyId = null as string | null;
      commit(previous => {
        const index = previous.findIndex(item => item.id === id);
        if (index < 0) return previous;
        const parts = splitClip(
          previous[index],
          type,
          frame,
          sceneLength,
          framesToSeconds,
          newId,
        );
        if (!parts) return previous;
        copyId = parts[1].id;
        return [
          ...previous.slice(0, index),
          ...parts,
          ...previous.slice(index + 1),
        ];
      });
      return copyId;
    },
    [commit],
  );

  const remove = useCallback(
    (id: string) => {
      commit(previous => {
        const next = previous.filter(item => item.id !== id);
        return next.length === previous.length ? previous : next;
      });
    },
    [commit],
  );

  /** Removes several items as one step. */
  const removeMany = useCallback(
    (ids: string[]) => {
      const gone = new Set(ids);
      commit(previous => {
        const next = previous.filter(item => !gone.has(item.id));
        return next.length === previous.length ? previous : next;
      });
    },
    [commit],
  );

  const duplicate = useCallback(
    (id: string) => {
      const copyId = newId();
      commit(previous => {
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
    [commit],
  );

  /** Moves an item one step up (towards the front) or down its scene's list. */
  const move = useCallback(
    (id: string, direction: 1 | -1) => {
      commit(previous => {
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
    [commit],
  );

  return useMemo(
    () => ({
      items,
      add,
      update,
      setValues,
      setMany,
      toggleKey,
      addKeyframe,
      moveKeyframe,
      removeKeyframe,
      setEasing,
      clearMotion,
      edit,
      split,
      remove,
      removeMany,
      duplicate,
      move,
      undo,
      redo,
      canUndo: steps.undo > 0,
      canRedo: steps.redo > 0,
    }),
    [
      items,
      add,
      update,
      setValues,
      setMany,
      toggleKey,
      addKeyframe,
      moveKeyframe,
      removeKeyframe,
      setEasing,
      clearMotion,
      edit,
      split,
      remove,
      removeMany,
      duplicate,
      move,
      undo,
      redo,
      steps,
    ],
  );
}

export type ItemsStore = ReturnType<typeof useItems>;
