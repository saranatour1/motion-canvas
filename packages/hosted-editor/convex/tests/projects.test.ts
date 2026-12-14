import { describe, expect, test, vi } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { projectList, setup, signIn } from './test.setup';

const item = (id: string, name = id) => ({
  id,
  type: 'rect',
  scene: 'example',
  name,
  values: {},
});

describe('projects', () => {
  test("starts a project and lists the owner's projects", async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');

    expect(
      await alice.as.mutation(api.api.projects.create, { name: '  Promo  ' }),
    ).toBe('Promo');
    await alice.as.mutation(api.api.projects.apply, {
      name: 'Teaser',
      operations: [{ op: 'put', item: item('a'), index: 0 }],
    });
    // Both, newest change first; created in the same moment, either order.
    expect(
      (await projectList(alice)).map(project => project.name).sort(),
    ).toEqual(['Promo', 'Teaser']);
    expect(
      await alice.as.query(api.api.projects.load, { name: 'Promo' }),
    ).toEqual({ document: { schemaVersion: 1, items: [] }, rev: 0 });
    expect(await projectList(bob)).toEqual([]);

    for (const name of ['Promo', ' ', 'a~b', 'x'.repeat(81)]) {
      await expect(
        alice.as.mutation(api.api.projects.create, { name }),
      ).rejects.toThrow();
    }
  });

  test('applies operations to a project for its owner only', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');

    expect(await alice.as.query(api.api.projects.load, { name: 'demo' })).toBe(
      null,
    );
    expect(
      await alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [
          { op: 'put', item: item('a'), index: 0 },
          { op: 'put', item: item('b'), index: 1 },
        ],
      }),
    ).toEqual({ rev: 1 });
    expect(
      await alice.as.query(api.api.projects.load, { name: 'demo' }),
    ).toEqual({
      document: { schemaVersion: 1, items: [item('a'), item('b')] },
      rev: 1,
    });
    // Bob has his own project of the same name.
    expect(await bob.as.query(api.api.projects.load, { name: 'demo' })).toBe(
      null,
    );
  });

  test('changes, moves and removes items by id, keeping other changes', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const apply = (operations: any[]) =>
      alice.as.mutation(api.api.projects.apply, { name: 'demo', operations });
    await apply([
      { op: 'put', item: item('a'), index: 0 },
      { op: 'put', item: item('b'), index: 1 },
      { op: 'put', item: item('c'), index: 2 },
    ]);
    // Two editors change different items: both changes stay.
    await apply([{ op: 'put', item: item('a', 'renamed'), index: 0 }]);
    await apply([
      { op: 'remove', id: 'b' },
      { op: 'put', item: item('c'), index: 0 },
    ]);
    // Removing an item twice changes nothing.
    expect(await apply([{ op: 'remove', id: 'b' }])).toEqual({ rev: 3 });
    expect(await t.run(ctx => ctx.db.query('changes').collect())).toHaveLength(
      3,
    );
    const project = await alice.as.query(api.api.projects.load, {
      name: 'demo',
    });
    expect(project?.document.items).toEqual([item('c'), item('a', 'renamed')]);
  });

  test('reads and upgrades projects saved as JSON text', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await t.run(ctx =>
      ctx.db.insert('projects', {
        owner: alice.userId,
        name: 'old',
        document: JSON.stringify({ schemaVersion: 1, items: [item('a')] }),
        updatedAt: 0,
      }),
    );
    expect(
      await alice.as.query(api.api.projects.load, { name: 'old' }),
    ).toEqual({
      document: { schemaVersion: 1, items: [item('a')] },
      rev: 0,
    });
    await alice.as.mutation(api.api.projects.apply, {
      name: 'old',
      operations: [{ op: 'put', item: item('b'), index: 1 }],
    });
    const [row] = await t.run(ctx => ctx.db.query('projects').collect());
    expect(row.document).toBeUndefined();
    expect(row.snapshotRev).toBe(1);
    const parts = await t.run(ctx => ctx.db.query('snapshots').collect());
    expect(parts.flatMap(part => part.items)).toEqual([item('a'), item('b')]);
  });

  test('moves documents saved on project rows into their own table', async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const names = Array.from({ length: 20 }, (_, index) => `p${index}`);
    await t.run(async ctx => {
      for (const name of names) {
        await ctx.db.insert('projects', {
          owner: alice.userId,
          name,
          document: { schemaVersion: 1, items: [item(name)] },
          updatedAt: 0,
        });
      }
    });
    await t.mutation(internal.model.projects.moveDocuments, { cursor: null });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();
    const rows = await t.run(ctx => ctx.db.query('projects').collect());
    expect(rows.filter(row => row.document !== undefined)).toEqual([]);
    expect(
      await alice.as.query(api.api.projects.load, { name: 'p13' }),
    ).toEqual({
      document: { schemaVersion: 1, items: [item('p13')] },
      rev: 0,
    });
  });

  test('keeps change details apart and moves ones saved on change rows', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const apply = (operations: { op: 'put'; item: unknown; index: number }[]) =>
      alice.as.mutation(api.api.projects.apply, { name: 'demo', operations });
    await apply([{ op: 'put', item: item('a'), index: 0 }]);
    await apply([{ op: 'put', item: item('a', 'renamed'), index: 0 }]);
    const diff = await alice.as.query(api.api.history.diff, {
      project: 'demo',
      rev: 2,
    });
    expect(diff).toEqual({
      rev: 2,
      kept: true,
      items: [
        { id: 'a', name: 'renamed', change: 'changed', fields: ['name'] },
      ],
    });
    const rows = await t.run(ctx => ctx.db.query('changes').collect());
    expect(rows.map(row => [row.items, row.operations])).toEqual([
      [['a'], undefined],
      [['a'], undefined],
    ]);
    await t.run(async ctx => {
      for (const row of rows) {
        const details = await ctx.db.get('changeDetails', row.detailsId!);
        await ctx.db.delete('changeDetails', row.detailsId!);
        await ctx.db.replace('changes', row._id, {
          project: row.project,
          rev: row.rev,
          by: row.by,
          at: row.at,
          operations: details!.operations,
          before: details!.before,
        });
      }
    });
    await t.mutation(internal.model.history.moveChanges, { cursor: null });
    const moved = await t.run(ctx => ctx.db.query('changes').collect());
    expect(moved.map(row => [row.items, row.operations])).toEqual([
      [['a'], undefined],
      [['a'], undefined],
    ]);
    expect(
      await alice.as.query(api.api.history.diff, { project: 'demo', rev: 2 }),
    ).toEqual(diff);
  });

  test('head tells the revision and size without the document', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    expect(await alice.as.query(api.api.projects.head, { name: 'demo' })).toBe(
      null,
    );
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [{ op: 'put', item: item('a'), index: 0 }],
    });
    await alice.as.mutation(api.api.projects.setSize, {
      name: 'demo',
      width: 1080,
      height: 1920,
    });
    expect(
      await alice.as.query(api.api.projects.head, { name: 'demo' }),
    ).toEqual({ rev: 1, size: { width: 1080, height: 1920 } });
  });

  test('renames, duplicates, deletes, restores and purges projects', async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const names = async () =>
      [...(await projectList(alice)), ...(await projectList(alice, true))].map(
        ({ name, deletedAt }) => `${name}${deletedAt ? ' (deleted)' : ''}`,
      );
    await alice.as.mutation(api.api.projects.apply, {
      name: 'Promo',
      operations: [{ op: 'put', item: item('a'), index: 0 }],
    });

    expect(
      await alice.as.mutation(api.api.projects.rename, {
        name: 'Promo',
        to: ' Launch ',
      }),
    ).toBe('Launch');
    expect(
      await alice.as.mutation(api.api.projects.duplicate, { name: 'Launch' }),
    ).toBe('Launch copy');
    expect(
      await alice.as.mutation(api.api.projects.duplicate, { name: 'Launch' }),
    ).toBe('Launch copy 2');
    expect(
      await alice.as.query(api.api.projects.load, { name: 'Launch copy' }),
    ).toMatchObject({ document: { items: [{ id: 'a' }] } });

    await alice.as.mutation(api.api.projects.setDeleted, {
      name: 'Launch copy',
      deleted: true,
    });
    expect((await names()).sort()).toEqual([
      'Launch',
      'Launch copy (deleted)',
      'Launch copy 2',
    ]);
    expect(
      await t.query(internal.model.projects.listForUser, {
        userId: alice.userId,
      }),
    ).toHaveLength(2);
    await expect(
      alice.as.mutation(api.api.projects.create, { name: 'Launch copy' }),
    ).rejects.toThrow('Recently deleted');
    await expect(
      alice.as.mutation(api.api.projects.purge, { names: ['Launch'] }),
    ).rejects.toThrow();

    await alice.as.mutation(api.api.projects.setDeleted, {
      name: 'Launch copy',
      deleted: false,
    });
    await alice.as.mutation(api.api.projects.setDeleted, {
      name: 'Launch copy 2',
      deleted: true,
    });
    await alice.as.mutation(api.api.projects.purge, {
      names: ['Launch copy 2'],
    });
    expect((await names()).sort()).toEqual(['Launch', 'Launch copy']);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run(ctx => ctx.db.query('changes').collect())).toHaveLength(
      1,
    );
    vi.useRealTimers();
  });

  test('lists projects a page at a time, without drafts or clips', async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    for (const name of ['One', 'Two', 'Three', 'Gone']) {
      vi.advanceTimersByTime(1000);
      await alice.as.mutation(api.api.projects.create, { name });
    }
    await alice.as.mutation(api.api.projects.setDeleted, {
      name: 'Gone',
      deleted: true,
    });
    await t.run(async ctx => {
      const parent = await ctx.db
        .query('projects')
        .withIndex('by_owner_name', q =>
          q.eq('owner', alice.userId).eq('name', 'One'),
        )
        .unique();
      await ctx.db.insert('projects', {
        owner: alice.userId,
        name: 'One draft',
        updatedAt: Date.now() + 1000,
        draftOf: parent!._id,
      });
    });
    const first = await alice.as.query(api.api.projects.list, {
      paginationOpts: { numItems: 2, cursor: null },
    });
    expect(first.page.map(({ name }) => name)).toEqual(['Three', 'Two']);
    const second = await alice.as.query(api.api.projects.list, {
      paginationOpts: { numItems: 2, cursor: first.continueCursor },
    });
    expect(second.page.map(({ name }) => name)).toEqual(['One']);
    expect((await projectList(alice, true)).map(({ name }) => name)).toEqual([
      'Gone',
    ]);
    vi.useRealTimers();
  });

  test('lists only open projects for agents, without drafts or clips', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    for (const name of ['One', 'Two']) {
      await alice.as.mutation(api.api.projects.create, { name });
    }
    await t.mutation(internal.model.history.draftForUser, {
      userId: alice.userId,
      project: 'One',
      draft: 'try',
    });
    await alice.as.mutation(api.api.projects.setDeleted, {
      name: 'Two',
      deleted: true,
    });
    const listed = await t.query(internal.model.projects.listForUser, {
      userId: alice.userId,
    });
    expect(listed.map(project => project.name)).toEqual(['One']);
  });

  test('checks the name of a project that saving starts', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await expect(
      alice.as.mutation(api.api.projects.apply, {
        name: 'a~b',
        operations: [{ op: 'put', item: item('x'), index: 0 }],
      }),
    ).rejects.toThrow("can't have a ~");
    await expect(
      alice.as.mutation(api.api.projects.apply, {
        name: 'x'.repeat(81),
        operations: [{ op: 'put', item: item('x'), index: 0 }],
      }),
    ).rejects.toThrow('at most 80');
  });

  test('refuses more items than a project can hold', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const puts = (from: number) =>
      Array.from({ length: 4100 }, (_, i) => ({
        op: 'put' as const,
        item: { id: `i${from + i}` },
        index: from + i,
      }));
    await alice.as.mutation(api.api.projects.apply, {
      name: 'Many',
      operations: puts(0),
    });
    await expect(
      alice.as.mutation(api.api.projects.apply, {
        name: 'Many',
        operations: puts(4100),
      }),
    ).rejects.toThrow('at most 8192 items');
  });

  test('purges a long history in batches', async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    for (let i = 0; i < 150; i++) {
      await alice.as.mutation(api.api.projects.apply, {
        name: 'Long',
        operations: [{ op: 'put', item: item(`i${i}`), index: 0 }],
      });
    }
    await alice.as.mutation(api.api.projects.setDeleted, {
      name: 'Long',
      deleted: true,
    });
    await alice.as.mutation(api.api.projects.purge, { names: ['Long'] });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const left = await t.run(async ctx => ({
      changes: (await ctx.db.query('changes').collect()).length,
      details: (await ctx.db.query('changeDetails').collect()).length,
    }));
    expect(left).toEqual({ changes: 0, details: 0 });
    vi.useRealTimers();
  });

  test("deletes a purged project's jobs, not a new one's of the same name", async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.projects.create, { name: 'Demo' });
    const job = (kind: 'shard' | 'batch') =>
      t.run(ctx =>
        ctx.db.insert('jobs', {
          owner: alice.userId,
          project: 'Demo',
          kind,
          status: 'running',
          updatedAt: Date.now(),
        }),
      );
    await job('shard');
    await job('batch');
    await alice.as.mutation(api.api.projects.setDeleted, {
      name: 'Demo',
      deleted: true,
    });
    await alice.as.mutation(api.api.projects.purge, { names: ['Demo'] });
    vi.advanceTimersByTime(1000);
    await alice.as.mutation(api.api.projects.create, { name: 'Demo' });
    const kept = await job('shard');
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const left = await t.run(ctx => ctx.db.query('jobs').collect());
    expect(left.map(row => row._id)).toEqual([kept]);
    vi.useRealTimers();
  });

  test('removes projects for good 30 days after they were deleted', async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    for (const name of ['Old', 'New']) {
      await alice.as.mutation(api.api.projects.create, { name });
    }
    await alice.as.mutation(api.api.projects.setDeleted, {
      name: 'Old',
      deleted: true,
    });
    vi.advanceTimersByTime(20 * 24 * 60 * 60 * 1000);
    await alice.as.mutation(api.api.projects.setDeleted, {
      name: 'New',
      deleted: true,
    });
    vi.advanceTimersByTime(11 * 24 * 60 * 60 * 1000);
    await t.mutation(internal.model.projects.sweepDeleted, {});
    expect((await projectList(alice, true)).map(({ name }) => name)).toEqual([
      'New',
    ]);
    vi.useRealTimers();
  });

  test("agents load a user's project through the internal functions", async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [{ op: 'put', item: item('a'), index: 0 }],
    });
    expect(
      await t.query(internal.model.projects.loadForUser, {
        userId: alice.userId,
        name: 'demo',
      }),
    ).toMatchObject({ rev: 1 });
  });

  test('refuses anyone signed out, items without ids and huge projects', async () => {
    const t = setup();
    await expect(
      t.query(api.api.projects.load, { name: 'demo' }),
    ).rejects.toThrow('Sign in first.');
    const alice = await signIn(t, 'Alice');
    await expect(
      alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [{ op: 'put', item: { name: 'no id' }, index: 0 }],
      }),
    ).rejects.toThrow('string id');
    await expect(
      alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [
          {
            op: 'put',
            item: { ...item('a'), code: 'x'.repeat(900_001) },
            index: 0,
          },
        ],
      }),
    ).rejects.toThrow('too large');
  });
});
