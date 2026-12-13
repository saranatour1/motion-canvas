import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {createItemsSource} from '../project/itemsSource';
import {
  type AnchoredOperation,
  anchorOperations,
  applyAnchored,
  diffItems,
} from '../project/operations';
import type {ProjectStore} from '../project/store';
import {addItem, removeItem} from '../actions/builtin';
import type {ActionContext, EditorAction} from '../actions/types';
import {splitClip, unusedName, withSpeedFitted} from './clips';
import {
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

/** How many changes undo can step back through. */
const HISTORY_LIMIT = 100;

/**
 * Changes of the same kind that follow each other within this many
 * milliseconds are undone together, so a drag or typing a number is one step.
 */
const MERGE_WINDOW = 1000;

type Operations = AnchoredOperation<EditorItem>[];

/**
 * One undo step, as the operations that take it back and make it again.
 * Operations name items by id, so a step still applies after changes made
 * elsewhere, such as by an agent, to other items.
 */
interface Step {
  undo: Operations;
  redo: Operations;
}

interface History {
  past: Step[];
  future: Step[];
  lastKind: string | null;
  lastAt: number;
}

const emptyHistory = (): History => ({
  past: [],
  future: [],
  lastKind: null,
  lastAt: 0,
});

function copyOf(original: EditorItem): EditorItem {
  const shifted = withOffset(original, 40, 40);
  return {
    ...shifted,
    id: newId(),
    name: original.name.endsWith(' copy')
      ? original.name
      : `${original.name} copy`,
    keyframes: shifted.keyframes?.map(keyframe => ({...keyframe, id: newId()})),
  };
}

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

export type {SyncStatus} from '../project/itemsSource';

export function useItems(projectName: string, store?: ProjectStore) {
  const source = useMemo(
    () => createItemsSource(projectName, store),
    [projectName, store],
  );
  useEffect(() => () => source.dispose(), [source]);
  const items = useSyncExternalStore(source.subscribe, source.items);
  const sync = useSyncExternalStore(source.subscribe, source.status);

  const history = useRef<History>(emptyHistory());
  const [steps, setSteps] = useState({undo: 0, redo: 0});
  const countSteps = useCallback(() => {
    const {past, future} = history.current;
    setSteps({undo: past.length, redo: future.length});
  }, []);

  useEffect(() => {
    history.current = emptyHistory();
    countSteps();
  }, [source, countSteps]);

  const show = useCallback(
    (next: EditorItem[]) => {
      source.write(next);
      countSteps();
    },
    [source, countSteps],
  );

  const showChanged = useCallback(
    (operations: Operations) => {
      const previous = source.items();
      const next = applyAnchored(previous, operations);
      show(next);
      return next.filter(item => !previous.includes(item)).map(item => item.id);
    },
    [source, show],
  );

  /**
   * Makes a change that undo can take back.
   *
   * @param kind - Changes of the same kind made in quick succession are undone
   *               together. Leave it out to always make a step of its own.
   */
  const commit = useCallback(
    (apply: (previous: EditorItem[]) => EditorItem[], kind?: string) => {
      const previous = source.items();
      const next = apply(previous);
      if (next === previous) return;
      const changes = diffItems(previous, next);
      if (changes.length === 0) return;
      const redo = anchorOperations(previous, changes);
      const undo = anchorOperations(next, diffItems(next, previous));

      const record = history.current;
      const now = Date.now();
      const last = record.past.at(-1);
      const merges =
        last !== undefined &&
        kind !== undefined &&
        kind === record.lastKind &&
        now - record.lastAt < MERGE_WINDOW;
      if (merges) {
        last.redo = [...last.redo, ...redo];
        last.undo = [...undo, ...last.undo];
      } else {
        record.past.push({undo, redo});
        if (record.past.length > HISTORY_LIMIT) record.past.shift();
      }
      record.future = [];
      record.lastKind = kind ?? null;
      record.lastAt = now;
      show(next);
    },
    [source, show],
  );

  /** Takes back the last change. */
  const undo = useCallback(() => {
    const record = history.current;
    const step = record.past.pop();
    if (!step) return [];
    record.future.push(step);
    record.lastKind = null;
    return showChanged(step.undo);
  }, [showChanged]);

  /** Makes the last change that was undone again. */
  const redo = useCallback(() => {
    const record = history.current;
    const step = record.future.pop();
    if (!step) return [];
    record.past.push(step);
    record.lastKind = null;
    return showChanged(step.redo);
  }, [showChanged]);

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
      const id = newId();
      commit(previous =>
        addItem.apply(
          previous,
          {
            type: type.type,
            scene,
            layer,
            id,
            values: {...type.defaults, ...values},
          },
          {newId, label: () => type.label, fps: 60},
        ),
      );
      return id;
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
        item => withSpeedFitted(item, withValuesAt(item, values, frame, newId)),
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
        const [first, rest] = parts;
        copyId = rest.id;
        return [
          ...previous.slice(0, index),
          first,
          // Its own name, so it can be told apart in the layers and by agents.
          {...rest, name: unusedName(previous, rest.name)},
          ...previous.slice(index + 1),
        ];
      });
      return copyId;
    },
    [commit],
  );

  const remove = useCallback(
    (id: string) => {
      commit(previous =>
        previous.some(item => item.id === id)
          ? removeItem.apply(previous, {id}, {newId, fps: 60})
          : previous,
      );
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

  const duplicateMany = useCallback(
    (ids: string[]) => {
      const copies: string[] = [];
      commit(previous =>
        previous.flatMap(item => {
          if (!ids.includes(item.id)) return [item];
          const copy = copyOf(item);
          copies.push(copy.id);
          return [item, copy];
        }),
      );
      return copies;
    },
    [commit],
  );

  const duplicate = useCallback(
    (id: string) => duplicateMany([id])[0] ?? null,
    [duplicateMany],
  );

  const paste = useCallback(
    (pasted: EditorItem[], scene: string) => {
      const copies = pasted.map(item => copyOf({...item, scene}));
      if (copies.length > 0) commit(previous => [...previous, ...copies]);
      return copies.map(copy => copy.id);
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

  /** Runs an action on the items, as one undo step. */
  const run = useCallback(
    <Args extends Record<string, unknown>>(
      action: EditorAction,
      args: Args,
      context: Omit<ActionContext, 'newId'>,
    ) => commit(previous => action.apply(previous, args, {newId, ...context})),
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
      duplicateMany,
      paste,
      move,
      undo,
      redo,
      run,
      canUndo: steps.undo > 0,
      canRedo: steps.redo > 0,
      sync,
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
      duplicateMany,
      paste,
      move,
      undo,
      redo,
      run,
      steps,
      sync,
    ],
  );
}

export type ItemsStore = ReturnType<typeof useItems>;
