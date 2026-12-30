import { describe, expect, test, vi } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { ordersFor } from '../lib/items';
import { MAX_ITEM_LENGTH } from '../lib/limits';
import { setup, signIn } from './test.setup';

const put = (id: string, values: Record<string, unknown> = {}, index = 0) => ({
  op: 'put' as const,
  item: { id, type: 'rect', name: id, scene: 'example', values },
  index,
});

type Test = ReturnType<typeof setup>;

const rowsOf = (t: Test) =>
  t.run(ctx => ctx.db.query('items').withIndex('by_project_order').collect());

const settle = (t: Test) => t.finishAllScheduledFunctions(vi.runAllTimers);

describe('items', () => {
  test('each item is one row, in order, and an edit writes only its row', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    for (let index = 0; index < 4; index++) {
      await alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [put(`i${index}`, {}, index)],
      });
    }
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [put('front', {}, 0)],
    });
    const before = await rowsOf(t);
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [put('i2', { width: 5 }, 3)],
    });
    const after = await rowsOf(t);
    expect(after.map(row => row.key)).toEqual([
      'front',
      'i0',
      'i1',
      'i2',
      'i3',
    ]);
    const changed = after.filter(
      row =>
        before.find(old => old._id === row._id)?.item !== row.item &&
        JSON.stringify(before.find(old => old._id === row._id)?.item) !==
          JSON.stringify(row.item),
    );
    expect(changed.map(row => row.key)).toEqual(['i2']);
    const stored = await alice.as.query(api.api.projects.load, {
      name: 'demo',
    });
    expect(stored?.document.items.map(item => item.id)).toEqual([
      'front',
      'i0',
      'i1',
      'i2',
      'i3',
    ]);
    expect(await t.run(ctx => ctx.db.query('snapshots').collect())).toEqual([]);
  });

  test('orders keep the rows that stay in place', () => {
    expect(ordersFor([0, 1, 2])).toEqual([0, 1, 2]);
    expect(ordersFor([undefined, 0, 1])).toEqual([-1, 0, 1]);
    expect(ordersFor([0, 2, 1])).toEqual([0, 0.5, 1]);
    const moved = ordersFor([1, 0, undefined]);
    expect(moved[0]).toBeLessThan(moved[1]);
    expect(moved[1]).toBeLessThan(moved[2]);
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

  test('a checkpoint is saved as a file and restored from it', async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const apply = (width: number) =>
      alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [put('a', { width })],
      });
    await apply(0);
    await apply(1);
    await t.mutation(internal.model.history.checkpointForUser, {
      userId: alice.userId,
      project: 'demo',
      name: 'start',
    });
    await settle(t);
    const marker = await t.run(async ctx =>
      (await ctx.db.query('changes').collect()).find(row => row.checkpoint),
    );
    expect(marker?.file).toBeDefined();
    for (let width = 2; width < 6; width++) await apply(width);
    await t.run(async ctx => {
      for (const row of await ctx.db.query('changes').collect()) {
        if (row.rev === 4 && row.detailsId) {
          await ctx.db.delete('changeDetails', row.detailsId);
          await ctx.db.patch('changes', row._id, { detailsId: undefined });
        }
      }
    });
    await alice.as.action(api.api.history.restore, { project: 'demo', rev: 2 });
    const stored = await alice.as.query(api.api.projects.load, {
      name: 'demo',
    });
    expect(stored?.document.items).toEqual([put('a', { width: 1 }).item]);
    vi.useRealTimers();
  });

  test('a project saved as snapshots moves to rows on its next change', async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const project = await t.run(async ctx => {
      const id = await ctx.db.insert('projects', {
        owner: alice.userId,
        name: 'old',
        rev: 1,
        snapshotRev: 1,
        updatedAt: 1,
      });
      await ctx.db.insert('snapshots', {
        project: id,
        rev: 1,
        part: 0,
        items: [put('a').item, put('b').item],
      });
      return id;
    });
    expect(
      (await alice.as.query(api.api.projects.load, { name: 'old' }))?.document
        .items,
    ).toHaveLength(2);
    await alice.as.mutation(api.api.projects.apply, {
      name: 'old',
      operations: [put('c', {}, 2)],
    });
    await settle(t);
    vi.useRealTimers();
    const left = await t.run(async ctx => ({
      project: await ctx.db.get('projects', project),
      snapshots: await ctx.db.query('snapshots').collect(),
    }));
    expect(left.project?.snapshotRev).toBeUndefined();
    expect(left.snapshots).toEqual([]);
    expect((await rowsOf(t)).map(row => row.key)).toEqual(['a', 'b', 'c']);
  });
  test('a project saved as snapshots restores its checkpoint before and after it moves', async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await t.run(async ctx => {
      const id = await ctx.db.insert('projects', {
        owner: alice.userId,
        name: 'old',
        rev: 3,
        snapshotRev: 3,
        updatedAt: 1,
      });
      for (const [rev, width] of [
        [1, 0],
        [3, 2],
      ]) {
        await ctx.db.insert('snapshots', {
          project: id,
          rev,
          part: 0,
          items: [put('a', { width }).item],
        });
      }
      await ctx.db.insert('changes', {
        project: id,
        rev: 1,
        by: 'editor',
        checkpoint: 'start',
      });
      for (const rev of [2, 3]) {
        await ctx.db.insert('changes', {
          project: id,
          rev,
          by: 'editor',
          items: ['a'],
        });
      }
    });
    const restore = () =>
      alice.as.action(api.api.history.restore, { project: 'old', rev: 1 });
    const items = async () =>
      (await alice.as.query(api.api.projects.load, { name: 'old' }))?.document
        .items;
    await restore();
    expect(await items()).toEqual([put('a', { width: 0 }).item]);
    await alice.as.mutation(api.api.projects.apply, {
      name: 'old',
      operations: [put('a', { width: 5 })],
    });
    await settle(t);
    await t.mutation(internal.migrations.projectItems, {});
    await settle(t);
    const left = await t.run(async ctx => ({
      snapshots: await ctx.db.query('snapshots').collect(),
      marker: (await ctx.db.query('changes').collect()).find(
        row => row.checkpoint,
      ),
    }));
    expect(left.snapshots).toEqual([]);
    expect(left.marker?.file).toBeDefined();
    expect(await items()).toEqual([put('a', { width: 5 }).item]);
    await restore();
    expect(await items()).toEqual([put('a', { width: 0 }).item]);
    vi.useRealTimers();
  });
});
