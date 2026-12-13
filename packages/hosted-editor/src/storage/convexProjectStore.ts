import type { ProjectStore } from '@motion-canvas/editor-react';
import type { ConvexReactClient } from 'convex/react';
import { api } from '../lib/api';

type Head = { rev: number; size?: { width: number; height: number } } | null;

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
 * elsewhere, such as in another tab or by an agent, as they happen.
 */
export function convexProjectStore(client: ConvexReactClient): ProjectStore {
  const saving = new Set<Promise<unknown>>();
  const savedRevs = new Map<string, Set<number>>();
  const savedIn = (project: string) => {
    let revs = savedRevs.get(project);
    if (!revs) {
      revs = new Set();
      savedRevs.set(project, revs);
    }
    return revs;
  };
  const load = (project: string) =>
    client.query(api.projects.load, { name: project });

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
      const watch = client.watchQuery(api.projects.head, { name: project });
      let live = true;
      let known: Head | undefined;
      let queue = Promise.resolve();
      const check = async () => {
        await Promise.allSettled(saving);
        const head = watch.localQueryResult();
        if (!live || head === undefined) return;
        const saved = savedIn(project);
        const skip = known !== undefined && onlySaved(known, head, saved);
        known = head;
        for (const rev of saved) {
          if (rev <= (head?.rev ?? -1)) saved.delete(rev);
        }
        if (skip) return;
        const stored = head && (await load(project));
        if (live) onChange(stored);
      };
      const stop = watch.onUpdate(() => {
        queue = queue
          .then(check)
          .catch(error => console.warn('Could not reload the project.', error));
      });
      return () => {
        live = false;
        stop();
      };
    },
  };
}
