import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { createItemsSource } from '../project/itemsSource';
import {
  type AnchoredOperation,
  anchorOperations,
  applyAnchored,
  diffItems,
} from '../project/operations';
import type { ProjectStore } from '../project/store';
import { addItem, removeItem } from '../actions/builtin';
import type { ActionContext, EditorAction } from '../actions/types';
import { splitClip, unusedName, withSpeedFitted } from './clips';
import { inNewGroups, withGroup } from './groups';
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

const histories = new WeakMap<object, History>();

function historyOf(source: object): History {
  let history = histories.get(source);
  if (!history) {
    history = emptyHistory();
    histories.set(source, history);
  }
  return history;
}

function copyOf(original: EditorItem): EditorItem {
  const shifted = withOffset(original, 40, 40);
  return {
    ...shifted,
    id: newId(),
    name: original.name.endsWith(' copy')
      ? original.name
      : `${original.name} copy`,
    keyframes: shifted.keyframes?.map(keyframe => ({
      ...keyframe,
      id: newId(),
    })),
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

export type { SyncStatus } from '../project/itemsSource';

export function useItems(
  projectName: string,
  store?: ProjectStore,
  readOnly = false,
) {
  const source = useMemo(
    () => createItemsSource(projectName, store),
    [projectName, store],
  );
  useEffect(() => () => source.dispose(), [source]);
  const items = useSyncExternalStore(source.subscribe, source.items);
  const sync = useSyncExternalStore(source.subscribe, source.status);

  const [counted, setCounted] = useState({ source, undo: 0, redo: 0 });
  const current = counted.source === source;
  const canUndo = current && counted.undo > 0;
  const canRedo = current && counted.redo > 0;
  const countSteps = useCallback(() => {
    const { past, future } = historyOf(source);
    setCounted({ source, undo: past.length, redo: future.length });
  }, [source]);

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
      if (readOnly) return previous;
      const next = apply(previous);
      if (next === previous) return previous;
      const changes = diffItems(previous, next);
      if (changes.length === 0) return previous;
      const redo = anchorOperations(previous, changes);
      const undo = anchorOperations(next, diffItems(next, previous));

      const record = historyOf(source);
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
        record.past.push({ undo, redo });
        if (record.past.length > HISTORY_LIMIT) record.past.shift();
      }
      record.future = [];
      record.lastKind = kind ?? null;
      record.lastAt = now;
      show(next);
      return next;
    },
    [source, show, readOnly],
  );

  /** Takes back the last change. */
  const undo = useCallback(() => {
    const record = historyOf(source);
    const step = record.past.pop();
    if (!step) return [];
    record.future.push(step);
    record.lastKind = null;
    return showChanged(step.undo);
  }, [source, showChanged]);

  /** Makes the last change that was undone again. */
  const redo = useCallback(() => {
    const record = historyOf(source);
    const step = record.future.pop();
    if (!step) return [];
    record.past.push(step);
    record.lastKind = null;
    return showChanged(step.redo);
  }, [source, showChanged]);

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
            values: { ...type.defaults, ...values },
          },
          { newId, label: () => type.label, fps: 60 },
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
        item => ({ ...item, ...values }),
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
    (changes: { id: string; values: ItemValues }[], frame: number) => {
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
          { ...rest, name: unusedName(previous, rest.name) },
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
          ? removeItem.apply(previous, { id }, { newId, fps: 60 })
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
      commit(previous => {
        const copied = inNewGroups(
          previous,
          previous.filter(item => ids.includes(item.id)).map(copyOf),
        );
        copies.push(...copied.map(copy => copy.id));
        let at = 0;
        const next = previous.flatMap(item =>
          ids.includes(item.id) ? [item, copied[at++]] : [item],
        );
        return [...new Set(copied.flatMap(copy => copy.group ?? []))].reduce(
          (result, group) =>
            withGroup(
              result,
              copied.filter(copy => copy.group === group).map(copy => copy.id),
              group,
            ),
          next,
        );
      });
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
      const copies = inNewGroups(
        source.items(),
        pasted.map(item => copyOf({ ...item, scene })),
      );
      if (copies.length > 0) commit(previous => [...previous, ...copies]);
      return copies.map(copy => copy.id);
    },
    [commit, source],
  );

  /** Runs an action on the items, as one undo step. */
  const run = useCallback(
    <Args extends Record<string, unknown>>(
      action: EditorAction,
      args: Args,
      context: Omit<ActionContext, 'newId'>,
    ) =>
      commit(previous => action.apply(previous, args, { newId, ...context })),
    [commit],
  );

  return useMemo(
    () => ({
      items,
      latest: source.items,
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
      undo,
      redo,
      run,
      canUndo,
      canRedo,
      sync,
      saved: source.saved,
    }),
    [
      items,
      source,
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
      undo,
      redo,
      run,
      canUndo,
      canRedo,
      sync,
    ],
  );
}

export type ItemsStore = ReturnType<typeof useItems>;
