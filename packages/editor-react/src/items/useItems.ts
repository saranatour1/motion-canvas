import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {usePersistentState} from '../hooks/usePersistentState';
import {parseItems, parseProjectDocument} from '../project/document';
import {
  type ItemOperation,
  applyOperations,
  diffItems,
} from '../project/operations';
import type {ProjectStore, StoredProject} from '../project/store';
import {addItem, removeItem} from '../actions/builtin';
import type {ActionContext, EditorAction} from '../actions/types';
import {splitClip, unusedName} from './clips';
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

type Operations = ItemOperation<EditorItem>[];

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
 * Where the items are saved, as the editor shows it. `local` means there is
 * no project store and the items are kept in this browser only.
 */
export type SyncStatus = 'local' | 'loading' | 'saving' | 'saved' | 'error';

/** How long after the last change the project is saved to the store. */
const SAVE_DELAY = 800;

const unsavedKey = (projectName: string) =>
  `motion-canvas-editor:unsaved:${projectName}`;

function setUnsaved(projectName: string, unsaved: boolean) {
  try {
    if (unsaved) localStorage.setItem(unsavedKey(projectName), '1');
    else localStorage.removeItem(unsavedKey(projectName));
  } catch {
    // Without local storage, the stored copy wins on the next visit.
  }
}

function hasUnsaved(projectName: string) {
  try {
    return localStorage.getItem(unsavedKey(projectName)) !== null;
  } catch {
    return false;
  }
}

/** The stored items, or `null` when the editor can't read them. */
function storedItems(project: StoredProject | null): EditorItem[] | null {
  if (!project) return [];
  return parseProjectDocument(project.document)?.items ?? null;
}

/**
 * The items added to a project's scenes, with their keyframes, saved in the
 * browser per project, and in the project store when there is one.
 *
 * @remarks
 * Frames passed here count from the first frame of the item's scene.
 *
 * Changes are sent to the store as operations. When the store reports a
 * change made elsewhere, such as by an agent or another tab, it is merged
 * under the changes this browser hasn't sent yet.
 */
export function useItems(projectName: string, store?: ProjectStore) {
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

  const [sync, setSync] = useState<SyncStatus>(store ? 'loading' : 'local');
  // The project whose stored copy has been read. Saving waits for it, so a
  // project is never saved over before the editor has seen it.
  const [readyFor, setReadyFor] = useState<string | null>(null);
  // The items the store has, as far as this browser knows. What differs from
  // them is what is sent next.
  const stored = useRef<EditorItem[]>([]);
  // The newest revision of the stored project this browser has seen.
  const rev = useRef(-1);
  // Saves run one after another, so an older one can't finish last.
  const saving = useRef<Promise<void>>(Promise.resolve());
  // Bumped by changes from the store, so the save effect runs again for the
  // changes this browser still has to send.
  const [received, setReceived] = useState(0);

  /** Remembers that this browser has changes the store hasn't got yet. */
  const markChanged = useCallback(() => {
    if (store) setUnsaved(projectName, true);
  }, [store, projectName]);

  /** Shows a stored copy, keeping the changes this browser hasn't sent. */
  const receive = useCallback(
    (project: StoredProject | null, keepLocal: boolean) => {
      const remote = storedItems(project);
      if (!remote) return false;
      const pending = keepLocal
        ? diffItems(stored.current, latest.current)
        : [];
      const merged = applyOperations(remote, pending);
      stored.current = remote;
      rev.current = project?.rev ?? -1;
      if (diffItems(latest.current, merged).length > 0) {
        latest.current = merged;
        setItems(merged);
      }
      setReceived(count => count + 1);
      return true;
    },
    [setItems],
  );

  useEffect(() => {
    setReadyFor(null);
    stored.current = [];
    rev.current = -1;
    if (!store) {
      setSync('local');
      return;
    }
    let cancelled = false;
    let stopWatching: (() => void) | undefined;
    setSync('loading');
    store.load(projectName).then(
      saved => {
        if (cancelled) return;
        // Changes made in this browser that didn't reach the store are kept
        // over the stored copy, and are sent next.
        if (!receive(saved, hasUnsaved(projectName))) {
          console.error(
            `The saved copy of ${projectName} could not be read, so the editor won't save over it.`,
          );
          setSync('error');
          return;
        }
        history.current = emptyHistory();
        countSteps();
        setSync('saved');
        setReadyFor(projectName);
        stopWatching = store.watch?.(projectName, project => {
          if (cancelled || (project?.rev ?? -1) <= rev.current) return;
          receive(project, true);
        });
      },
      error => {
        if (cancelled) return;
        console.error(error);
        setSync('error');
      },
    );
    return () => {
      cancelled = true;
      stopWatching?.();
    };
  }, [store, projectName, receive, countSteps]);

  useEffect(() => {
    if (!store || readyFor !== projectName) return;
    if (diffItems(stored.current, items).length === 0) {
      setUnsaved(projectName, false);
      setSync('saved');
      return;
    }
    setSync('saving');
    const timer = setTimeout(() => {
      saving.current = saving.current
        .then(async () => {
          // Read when the save starts, after any earlier save has finished.
          const sent = latest.current;
          const operations = diffItems(stored.current, sent);
          if (operations.length === 0) return;
          const result = await store.apply(projectName, operations);
          stored.current = applyOperations(stored.current, operations);
          rev.current = Math.max(rev.current, result.rev);
        })
        .then(
          () => {
            if (diffItems(stored.current, latest.current).length === 0) {
              setUnsaved(projectName, false);
              setSync('saved');
            }
          },
          error => {
            console.error(error);
            setSync('error');
          },
        );
    }, SAVE_DELAY);
    return () => clearTimeout(timer);
  }, [store, projectName, readyFor, items, received]);

  /** Shows a change made in this browser, and marks it to be sent. */
  const show = useCallback(
    (next: EditorItem[]) => {
      latest.current = next;
      setItems(next);
      markChanged();
      countSteps();
    },
    [setItems, markChanged, countSteps],
  );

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
      const redo = diffItems(previous, next);
      if (redo.length === 0) return;
      const undo = diffItems(next, previous);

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
    [show],
  );

  /** Takes back the last change. */
  const undo = useCallback(() => {
    const record = history.current;
    const step = record.past.pop();
    if (!step) return;
    record.future.push(step);
    record.lastKind = null;
    show(applyOperations(latest.current, step.undo));
  }, [show]);

  /** Makes the last change that was undone again. */
  const redo = useCallback(() => {
    const record = history.current;
    const step = record.future.pop();
    if (!step) return;
    record.past.push(step);
    record.lastKind = null;
    show(applyOperations(latest.current, step.redo));
  }, [show]);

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
