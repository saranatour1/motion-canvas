import type { StoredProject } from '@motion-canvas/editor-react';
import { type FunctionReference, getFunctionName } from 'convex/server';
import type { ConvexReactClient } from 'convex/react';
import { describe, expect, test } from 'vite-plus/test';
import { convexProjectStore } from '../../../hosted-editor/src/storage/convexProjectStore';
import { api } from '../_generated/api';
import { SYNC_MAX_CHANGES } from '../lib/limits';
import { setup, signIn } from './test.setup';

const put = (id: string, values: Record<string, unknown> = {}, index = 0) => ({
  op: 'put' as const,
  item: { id, type: 'rect', name: id, scene: 'example', values },
  index,
});

type User = Awaited<ReturnType<typeof signIn>>;
type Ref = FunctionReference<'query' | 'mutation'>;

type Run = (ref: Ref, args: object) => Promise<unknown>;

function fakeClient(user: User) {
  const as = user.as as unknown as { query: Run; mutation: Run };
  const queries: string[] = [];
  const watches: { ref: Ref; args: object; updates: (() => void)[] }[] = [];
  let heads = new Map<object, unknown>();
  const client = {
    query: (ref: Ref, args: object) => {
      queries.push(getFunctionName(ref));
      return as.query(ref, args);
    },
    mutation: (ref: Ref, args: object) => as.mutation(ref, args),
    watchQuery: (ref: Ref, args: object) => {
      const watch = { ref, args, updates: [] as (() => void)[] };
      watches.push(watch);
      return {
        localQueryResult: () => heads.get(watch),
        onUpdate: (update: () => void) => {
          watch.updates.push(update);
          return () => {};
        },
      };
    },
  };
  const refresh = async () => {
    const next = new Map<object, unknown>();
    for (const watch of watches) {
      next.set(watch, await as.query(watch.ref, watch.args));
    }
    heads = next;
    for (const watch of watches) for (const update of watch.updates) update();
    await new Promise(resolve => setTimeout(resolve, 50));
  };
  return {
    client: client as unknown as ConvexReactClient,
    queries,
    refresh,
  };
}

const itemsOf = (project: StoredProject | null | undefined) =>
  (project!.document as { items: { id: string; values: object }[] }).items;

describe('editor sync', () => {
  test('an open tab downloads only the changes made elsewhere', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const apply = (operations: ReturnType<typeof put>[]) =>
      alice.as.mutation(api.api.projects.apply, { name: 'demo', operations });
    await apply([put('a')]);
    const { client, queries, refresh } = fakeClient(alice);
    const store = convexProjectStore(client);
    await store.load('demo');
    const seen: (StoredProject | null)[] = [];
    store.watch!('demo', project => seen.push(project));
    await refresh();

    await apply([put('b', {}, 1)]);
    await apply([put('a', { width: 4 })]);
    await refresh();
    expect(itemsOf(seen.at(-1)).map(item => item.id)).toEqual(['a', 'b']);
    expect(seen.at(-1)?.rev).toBe(3);
    expect(itemsOf(seen.at(-1))[0].values).toEqual({ width: 4 });
    expect(queries.filter(name => name.endsWith(':load'))).toHaveLength(1);
    expect(queries.filter(name => name.endsWith(':since'))).toHaveLength(1);
  });

  test('loads again when it fell too far behind', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const apply = (width: number) =>
      alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [put('a', { width })],
      });
    await apply(0);
    const { client, queries, refresh } = fakeClient(alice);
    const store = convexProjectStore(client);
    await store.load('demo');
    const seen: (StoredProject | null)[] = [];
    store.watch!('demo', project => seen.push(project));
    await refresh();
    for (let width = 1; width <= SYNC_MAX_CHANGES + 1; width++) {
      await apply(width);
    }
    await refresh();
    expect(seen.at(-1)?.rev).toBe(SYNC_MAX_CHANGES + 2);
    expect(queries.filter(name => name.endsWith(':load'))).toHaveLength(2);
  });
});
