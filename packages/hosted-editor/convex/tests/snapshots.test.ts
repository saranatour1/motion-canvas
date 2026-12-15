import { describe, expect, test, vi } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { MAX_ITEM_LENGTH, SNAPSHOT_EVERY } from '../lib/limits';
import { setup, signIn } from './test.setup';

const put = (id: string, values: Record<string, unknown> = {}, index = 0) => ({
  op: 'put' as const,
  item: { id, type: 'rect', name: id, scene: 'example', values },
  index,
});

async function snapshotRevs(t: ReturnType<typeof setup>) {
  const rows = await t.run(ctx => ctx.db.query('snapshots').collect());
  return [...new Set(rows.map(row => row.rev))].sort((a, b) => a - b);
}

async function settle(t: ReturnType<typeof setup>) {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

describe('snapshots', () => {
  test('a save adds a change and leaves the snapshot alone', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    for (let index = 0; index < 5; index++) {
      await alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [put(`i${index}`, {}, index)],
      });
    }
    expect(await snapshotRevs(t)).toEqual([1]);
    const stored = await alice.as.query(api.api.projects.load, {
      name: 'demo',
    });
    expect(stored?.rev).toBe(5);
    expect(stored?.document.items.map(item => item.id)).toEqual([
      'i0',
      'i1',
      'i2',
      'i3',
      'i4',
    ]);
  });

  test(`takes a new snapshot every ${SNAPSHOT_EVERY} changes and drops the old one`, async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    for (let index = 0; index <= SNAPSHOT_EVERY; index++) {
      await alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [put('a', { width: index })],
      });
    }
    await settle(t);
    vi.useRealTimers();
    expect(await snapshotRevs(t)).toEqual([SNAPSHOT_EVERY + 1]);
    const stored = await alice.as.query(api.api.projects.load, {
      name: 'demo',
    });
    expect(stored?.document.items).toEqual([
      put('a', { width: SNAPSHOT_EVERY }).item,
    ]);
  });

  test('keeps a project larger than one Convex document', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const text = 'x'.repeat(300_000);
    for (let index = 0; index < 5; index++) {
      await alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [put(`i${index}`, { text }, index)],
      });
    }
    const stored = await alice.as.query(api.api.projects.load, {
      name: 'demo',
    });
    expect(stored?.document.items).toHaveLength(5);
    const parts = await t.run(ctx => ctx.db.query('snapshots').collect());
    expect(parts.length).toBeGreaterThan(1);
  });

  test('refuses an item too large for a row', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await expect(
      alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [put('a', { text: 'x'.repeat(MAX_ITEM_LENGTH) })],
      }),
    ).rejects.toThrow('too large');
  });

  test('a checkpoint keeps its snapshot until it is replaced', async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const apply = (width: number) =>
      alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [put('a', { width })],
      });
    const checkpoint = () =>
      t.mutation(internal.model.history.checkpointForUser, {
        userId: alice.userId,
        project: 'demo',
        name: 'start',
      });
    await apply(0);
    await apply(1);
    await checkpoint();
    for (let width = 2; width < SNAPSHOT_EVERY + 4; width++) await apply(width);
    await settle(t);
    expect(await snapshotRevs(t)).toEqual([2, SNAPSHOT_EVERY + 2]);

    await t.mutation(internal.model.history.restoreForUser, {
      userId: alice.userId,
      project: 'demo',
      checkpoint: 'start',
    });
    const stored = await alice.as.query(api.api.projects.load, {
      name: 'demo',
    });
    expect(stored?.document.items).toEqual([put('a', { width: 1 }).item]);

    await checkpoint();
    await settle(t);
    vi.useRealTimers();
    expect(await snapshotRevs(t)).toEqual([stored!.rev]);
  });
});
