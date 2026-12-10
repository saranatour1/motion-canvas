import {describe, expect, test} from 'vite-plus/test';
import {api} from '../_generated/api';
import {setup, signIn} from './test.setup';

const hash = 'a'.repeat(64);

describe('media', () => {
  test('reserves, confirms and releases uploads', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.media.reserve, {
      hash,
      type: 'image/png',
      size: 10,
    });
    // Reserving the same file again keeps one record.
    await alice.as.mutation(api.api.media.reserve, {
      hash,
      type: 'image/png',
      size: 10,
    });
    await alice.as.mutation(api.api.media.confirm, {hash});
    let rows = await t.run(ctx => ctx.db.query('media').collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].owner).toBe(alice.userId);
    expect(rows[0].confirmedAt).toBeTypeOf('number');

    // A confirmed upload isn't released.
    await alice.as.mutation(api.api.media.release, {hash});
    rows = await t.run(ctx => ctx.db.query('media').collect());
    expect(rows).toHaveLength(1);

    const other = 'b'.repeat(64);
    await alice.as.mutation(api.api.media.reserve, {
      hash: other,
      type: 'video/mp4',
      size: 10,
    });
    await alice.as.mutation(api.api.media.release, {hash: other});
    rows = await t.run(ctx => ctx.db.query('media').collect());
    expect(rows.map(row => row.hash)).toEqual([hash]);
  });

  test('refuses uploads that break the rules', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const reserve = (args: {hash: string; type: string; size: number}) =>
      alice.as.mutation(api.api.media.reserve, args);
    await expect(
      reserve({hash: 'abc', type: 'image/png', size: 1}),
    ).rejects.toThrow('SHA-256');
    await expect(reserve({hash, type: 'text/html', size: 1})).rejects.toThrow(
      'Only images',
    );
    await expect(
      reserve({hash, type: 'image/png', size: 101 * 1024 * 1024}),
    ).rejects.toThrow('100 MB');
    await expect(
      t.mutation(api.api.media.reserve, {hash, type: 'image/png', size: 1}),
    ).rejects.toThrow('Sign in first.');
  });

  test('stops at the upload limit', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await t.run(ctx =>
      ctx.db.insert('media', {
        owner: alice.userId,
        hash: 'c'.repeat(64),
        type: 'video/mp4',
        size: 2 * 1024 * 1024 * 1024 - 5,
      }),
    );
    await expect(
      alice.as.mutation(api.api.media.reserve, {
        hash,
        type: 'image/png',
        size: 10,
      }),
    ).rejects.toThrow('upload space');
  });

  test('lists your stored files, newest first', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    const upload = async (
      who: typeof alice,
      file: string,
      name?: string,
      confirm = true,
    ) => {
      await who.as.mutation(api.api.media.reserve, {
        hash: file,
        type: 'image/png',
        size: 10,
        name,
      });
      if (confirm) await who.as.mutation(api.api.media.confirm, {hash: file});
    };
    await upload(alice, 'a'.repeat(64), 'first.png');
    await upload(alice, 'b'.repeat(64), '  second.png  ');
    // Not stored yet, so not listed.
    await upload(alice, 'c'.repeat(64), 'pending.png', false);
    await upload(bob, 'd'.repeat(64), 'bob.png');

    const files = await alice.as.query(api.api.media.list, {});
    expect(files.map(file => file.name)).toEqual(['second.png', 'first.png']);
    expect(files[0].hash).toBe('b'.repeat(64));

    await expect(t.query(api.api.media.list, {})).rejects.toThrow(
      'Sign in first.',
    );
  });
});
