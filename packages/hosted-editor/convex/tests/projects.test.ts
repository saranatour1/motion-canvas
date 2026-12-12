import {describe, expect, test, vi} from 'vite-plus/test';
import {api, internal} from '../_generated/api';
import {setup, signIn} from './test.setup';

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
      await alice.as.mutation(api.api.projects.create, {name: '  Promo  '}),
    ).toBe('Promo');
    await alice.as.mutation(api.api.projects.apply, {
      name: 'Teaser',
      operations: [{op: 'put', item: item('a'), index: 0}],
    });
    // Both, newest change first; created in the same moment, either order.
    expect(
      [...(await alice.as.query(api.api.projects.list, {}))].sort(),
    ).toEqual(['Promo', 'Teaser']);
    expect(
      await alice.as.query(api.api.projects.load, {name: 'Promo'}),
    ).toEqual({document: {schemaVersion: 1, items: []}, rev: 0});
    expect(await bob.as.query(api.api.projects.list, {})).toEqual([]);

    for (const name of ['Promo', ' ', 'a~b', 'x'.repeat(81)]) {
      await expect(
        alice.as.mutation(api.api.projects.create, {name}),
      ).rejects.toThrow();
    }
  });

  test('applies operations to a project for its owner only', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');

    expect(await alice.as.query(api.api.projects.load, {name: 'demo'})).toBe(
      null,
    );
    expect(
      await alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [
          {op: 'put', item: item('a'), index: 0},
          {op: 'put', item: item('b'), index: 1},
        ],
      }),
    ).toEqual({rev: 1});
    expect(await alice.as.query(api.api.projects.load, {name: 'demo'})).toEqual(
      {
        document: {schemaVersion: 1, items: [item('a'), item('b')]},
        rev: 1,
      },
    );
    // Bob has his own project of the same name.
    expect(await bob.as.query(api.api.projects.load, {name: 'demo'})).toBe(
      null,
    );
  });

  test('changes, moves and removes items by id, keeping other changes', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const apply = (operations: any[]) =>
      alice.as.mutation(api.api.projects.apply, {name: 'demo', operations});
    await apply([
      {op: 'put', item: item('a'), index: 0},
      {op: 'put', item: item('b'), index: 1},
      {op: 'put', item: item('c'), index: 2},
    ]);
    // Two editors change different items: both changes stay.
    await apply([{op: 'put', item: item('a', 'renamed'), index: 0}]);
    await apply([
      {op: 'remove', id: 'b'},
      {op: 'put', item: item('c'), index: 0},
    ]);
    // Removing an item twice changes nothing.
    expect(await apply([{op: 'remove', id: 'b'}])).toEqual({rev: 4});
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
        document: JSON.stringify({schemaVersion: 1, items: [item('a')]}),
        updatedAt: 0,
      }),
    );
    expect(await alice.as.query(api.api.projects.load, {name: 'old'})).toEqual({
      document: {schemaVersion: 1, items: [item('a')]},
      rev: 0,
    });
    await alice.as.mutation(api.api.projects.apply, {
      name: 'old',
      operations: [{op: 'put', item: item('b'), index: 1}],
    });
    const [row] = await t.run(ctx => ctx.db.query('projects').collect());
    expect(row.document).toBeUndefined();
    const stored = await t.run(ctx => ctx.db.get('documents', row.documentId!));
    expect(stored?.document).toEqual({
      schemaVersion: 1,
      items: [item('a'), item('b')],
    });
  });

  test('moves documents saved on project rows into their own table', async () => {
    vi.useFakeTimers();
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const names = Array.from({length: 20}, (_, index) => `p${index}`);
    await t.run(async ctx => {
      for (const name of names) {
        await ctx.db.insert('projects', {
          owner: alice.userId,
          name,
          document: {schemaVersion: 1, items: [item(name)]},
          updatedAt: 0,
        });
      }
    });
    await t.mutation(internal.model.projects.moveDocuments, {cursor: null});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();
    const rows = await t.run(ctx => ctx.db.query('projects').collect());
    expect(rows.filter(row => row.document !== undefined)).toEqual([]);
    expect(await alice.as.query(api.api.projects.load, {name: 'p13'})).toEqual({
      document: {schemaVersion: 1, items: [item('p13')]},
      rev: 0,
    });
  });

  test('keeps change details apart and moves ones saved on change rows', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const apply = (operations: {op: 'put'; item: unknown; index: number}[]) =>
      alice.as.mutation(api.api.projects.apply, {name: 'demo', operations});
    await apply([{op: 'put', item: item('a'), index: 0}]);
    await apply([{op: 'put', item: item('a', 'renamed'), index: 0}]);
    const diff = await alice.as.query(api.api.history.diff, {
      project: 'demo',
      rev: 2,
    });
    expect(diff).toEqual({
      rev: 2,
      kept: true,
      items: [{id: 'a', name: 'renamed', change: 'changed', fields: ['name']}],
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
    await t.mutation(internal.model.history.moveChanges, {cursor: null});
    const moved = await t.run(ctx => ctx.db.query('changes').collect());
    expect(moved.map(row => [row.items, row.operations])).toEqual([
      [['a'], undefined],
      [['a'], undefined],
    ]);
    expect(
      await alice.as.query(api.api.history.diff, {project: 'demo', rev: 2}),
    ).toEqual(diff);
  });

  test('head tells the revision and size without the document', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    expect(await alice.as.query(api.api.projects.head, {name: 'demo'})).toBe(
      null,
    );
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [{op: 'put', item: item('a'), index: 0}],
    });
    await alice.as.mutation(api.api.projects.setSize, {
      name: 'demo',
      width: 1080,
      height: 1920,
    });
    expect(await alice.as.query(api.api.projects.head, {name: 'demo'})).toEqual(
      {rev: 1, size: {width: 1080, height: 1920}},
    );
  });

  test("agents load a user's project through the internal functions", async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [{op: 'put', item: item('a'), index: 0}],
    });
    expect(
      await t.query(internal.model.projects.loadForUser, {
        userId: alice.userId,
        name: 'demo',
      }),
    ).toMatchObject({rev: 1});
  });

  test('refuses anyone signed out, items without ids and huge projects', async () => {
    const t = setup();
    await expect(
      t.query(api.api.projects.load, {name: 'demo'}),
    ).rejects.toThrow('Sign in first.');
    const alice = await signIn(t, 'Alice');
    await expect(
      alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [{op: 'put', item: {name: 'no id'}, index: 0}],
      }),
    ).rejects.toThrow('string id');
    await expect(
      alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [
          {
            op: 'put',
            item: {...item('a'), code: 'x'.repeat(900_001)},
            index: 0,
          },
        ],
      }),
    ).rejects.toThrow('too large');
  });
});
