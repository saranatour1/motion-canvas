import {beforeEach, describe, expect, test, vi} from 'vite-plus/test';
import {api} from '../_generated/api';
import {setup, signIn} from './test.setup';

// R2 isn't reachable in tests: a map of keys to what R2 would report stands
// in for the bucket.
const bucket = vi.hoisted(
  () => new Map<string, {size: number; contentType: string}>(),
);
vi.mock('../lib/media', async original => ({
  ...(await original<typeof import('../lib/media')>()),
  r2: {
    generateUploadUrl: async (key: string) => ({
      key,
      url: `https://r2.test/upload/${key}`,
    }),
    getUrl: async (key: string) => `https://r2.test/signed/${key}`,
    syncMetadata: async () => {},
    getMetadata: async (_: unknown, key: string) => {
      const object = bucket.get(key);
      return object ? {key, ...object} : null;
    },
    deleteObject: async (_: unknown, key: string) => {
      bucket.delete(key);
    },
  },
}));

beforeEach(() => bucket.clear());

/** Puts a file in the stand-in bucket, as the browser would. */
const put = (key: string, size = 10, contentType = 'image/png') =>
  bucket.set(key, {size, contentType});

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
    put(`${alice.userId}/${hash}`);
    expect(await alice.as.action(api.api.media.confirm, {hash})).toBe(
      `/api/media/${alice.userId}/${hash}`,
    );
    // Once stored, reserving it again needs no upload.
    expect(
      await alice.as.mutation(api.api.media.reserve, {
        hash,
        type: 'image/png',
        size: 10,
      }),
    ).toEqual({src: `/api/media/${alice.userId}/${hash}`, uploadUrl: null});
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
      if (confirm) {
        put(`${who.userId}/${file}`);
        await who.as.action(api.api.media.confirm, {hash: file});
      }
    };
    await upload(alice, 'a'.repeat(64), 'first.png');
    await upload(alice, 'b'.repeat(64), '  second.png  ');
    // Not stored yet, so not listed.
    await upload(alice, 'c'.repeat(64), 'pending.png', false);
    await upload(bob, 'd'.repeat(64), 'bob.png');

    const files = await alice.as.query(api.api.media.list, {});
    expect(files.map(file => file.name)).toEqual(['second.png', 'first.png']);
    expect(files[0]).toMatchObject({
      hash: 'b'.repeat(64),
      src: `/api/media/${alice.userId}/${'b'.repeat(64)}`,
    });

    await expect(t.query(api.api.media.list, {})).rejects.toThrow(
      'Sign in first.',
    );
  });

  test('refuses a stored file that breaks the rules, and deletes it', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = `${alice.userId}/${hash}`;
    await alice.as.mutation(api.api.media.reserve, {
      hash,
      type: 'image/png',
      size: 10,
    });
    await expect(
      alice.as.action(api.api.media.confirm, {hash}),
    ).rejects.toThrow("didn't reach storage");

    await alice.as.mutation(api.api.media.reserve, {
      hash,
      type: 'image/png',
      size: 10,
    });
    put(key, 200 * 1024 * 1024, 'video/mp4');
    await expect(
      alice.as.action(api.api.media.confirm, {hash}),
    ).rejects.toThrow('100 MB');
    expect(bucket.has(key)).toBe(false);
    expect(await t.run(ctx => ctx.db.query('media').collect())).toEqual([]);
  });

  test('files load through a signed link', async () => {
    const t = setup();
    const response = await t.fetch(`/media/user1/${hash}`, {
      redirect: 'manual',
    } as RequestInit);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      `https://r2.test/signed/user1/${hash}`,
    );
    // Files from before keys had an owner.
    expect((await t.fetch(`/media/${hash}`)).headers.get('location')).toBe(
      `https://r2.test/signed/${hash}`,
    );
    expect((await t.fetch('/media/../secrets')).status).toBe(404);
  });
});
