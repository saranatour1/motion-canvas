import type { ProjectStore, StoredProject } from '@motion-canvas/editor-react';
import {
  type ItemOperation,
  applyOperations,
} from '@motion-canvas/editor-react/operations';
import type { ConvexReactClient } from 'convex/react';
import { api } from '../lib/api';

type Head = { rev: number; size?: { width: number; height: number } } | null;
type Item = { id: string };
type Document = { schemaVersion: number; items: Item[] };
type Listener = (project: StoredProject | null) => void;

const headOf = (project: StoredProject | null): Head =>
  project && {
    rev: project.rev ?? 0,
    ...(project.size ? { size: project.size } : {}),
  };

const onlySaved = (from: Head, to: Head, saved: Set<number>) => {
  if (!from || !to) return from === to;
  if (JSON.stringify(from.size) !== JSON.stringify(to.size)) return false;
  for (let rev = from.rev + 1; rev <= to.rev; rev++) {
    if (!saved.has(rev)) return false;
  }
  return true;
};

/**
 * Saves the signed-in person's projects to Convex, and reports changes made
 * elsewhere, such as in another tab or by an agent, as they happen. Each
 * project is watched once however many parts of the editor listen. When
 * someone else changed it, only the changes since the copy it has are
 * downloaded, unless there are too many.
 */
export function convexProjectStore(client: ConvexReactClient): ProjectStore {
  const saving = new Set<Promise<unknown>>();
  const savedRevs = new Map<string, Set<number>>();
  const loading = new Map<string, Promise<StoredProject | null>>();
  const loadedHeads = new Map<string, Head>();
  const watchers = new Map<string, Set<Listener>>();
  const copies = new Map<string, StoredProject>();
  const savedIn = (project: string) => {
    let revs = savedRevs.get(project);
    if (!revs) {
      revs = new Set();
      savedRevs.set(project, revs);
    }
    return revs;
  };
  const load = (project: string) => {
    let run = loading.get(project);
    if (!run) {
      run = client.query(api.projects.load, { name: project }).then(
        stored => {
          loading.delete(project);
          loadedHeads.set(project, headOf(stored));
          if (stored) copies.set(project, stored);
          else copies.delete(project);
          return stored;
        },
        error => {
          loading.delete(project);
          throw error;
        },
      );
      loading.set(project, run);
    }
    return run;
  };

  const catchUp = async (project: string) => {
    const copy = copies.get(project);
    if (!copy) return load(project);
    const update = await client.query(api.projects.since, {
      name: project,
      rev: copy.rev,
    });
    if (!update) {
      copies.delete(project);
      return null;
    }
    if ('reload' in update) return load(project);
    const document = copy.document as Document;
    const items = update.changes.reduce(
      (current, change) =>
        applyOperations(current, change.operations as ItemOperation<Item>[]),
      document.items,
    );
    const next: StoredProject = {
      document: { ...document, items },
      rev: update.rev,
      ...(update.size ? { size: update.size } : {}),
    };
    copies.set(project, next);
    return next;
  };

  const startWatching = (project: string, listeners: Set<Listener>) => {
    const watch = client.watchQuery(api.projects.head, { name: project });
    let known: Head | undefined;
    let queue = Promise.resolve();
    const check = async () => {
      await Promise.allSettled(saving);
      const head = watch.localQueryResult();
      if (listeners.size === 0 || head === undefined) return;
      const saved = savedIn(project);
      const from = known === undefined ? loadedHeads.get(project) : known;
      const skip = from !== undefined && onlySaved(from, head, saved);
      known = head;
      for (const rev of saved) {
        if (rev <= (head?.rev ?? -1)) saved.delete(rev);
      }
      if (skip) return;
      const stored = head && (await catchUp(project));
      for (const listener of listeners) listener(stored);
    };
    return watch.onUpdate(() => {
      queue = queue
        .then(check)
        .catch(error => console.warn('Could not reload the project.', error));
    });
  };

  return {
    load,
    apply: (project, operations) => {
      const run = client
        .mutation(api.projects.apply, { name: project, operations })
        .then(result => {
          savedIn(project).add(result.rev);
          return result;
        });
      saving.add(run);
      run.then(
        () => saving.delete(run),
        () => saving.delete(run),
      );
      return run;
    },
    setSize: (project, { width, height }) =>
      client.mutation(api.projects.setSize, { name: project, width, height }),
    watch(project, onChange) {
      let listeners = watchers.get(project);
      let stop: (() => void) | undefined;
      if (!listeners) {
        listeners = new Set();
        watchers.set(project, listeners);
        stop = startWatching(project, listeners);
      }
      listeners.add(onChange);
      const shared = listeners;
      return () => {
        shared.delete(onChange);
        if (shared.size > 0) return;
        watchers.delete(project);
        copies.delete(project);
        stop?.();
      };
    },
  };
}
