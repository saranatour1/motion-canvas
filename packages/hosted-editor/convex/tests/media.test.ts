import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { hashBytes } from '../lib/importMedia';
import {
  MAX_UPLOAD_SIZE,
  MAX_UPLOADED_BYTES,
  RESERVATION_EXPIRY,
} from '../lib/limits';
import { packSound, unpackSound } from '../lib/sound';
import { setup, signIn } from './test.setup';

// R2 isn't reachable in tests: a map of keys to what R2 would report stands
// in for the bucket.
const bucket = vi.hoisted(
  () => new Map<string, { size: number; contentType: string }>(),
);
vi.mock('../lib/media', async original => ({
  ...(await original<typeof import('../lib/media')>()),
  uploadUrl: async (key: string, size: number, type: string) =>
    `https://r2.test/upload/${key}?size=${size}&type=${type}`,
  r2: {
    getUrl: async (key: string) => `https://r2.test/signed/${key}`,
    syncMetadata: async () => {},
    getMetadata: async (_: unknown, key: string) => {
      const object = bucket.get(key);
      return object ? { key, ...object } : null;
    },
    deleteObject: async (_: unknown, key: string) => {
      bucket.delete(key);
    },
    store: async (
      _: unknown,
      bytes: Uint8Array,
      { key, type }: { key: string; type: string },
    ) => {
      bucket.set(key, { size: bytes.byteLength, contentType: type });
      return key;
    },
  },
}));

beforeEach(() => bucket.clear());

/** Puts a file in the stand-in bucket, as the browser would. */
const put = (key: string, size = 10, contentType = 'image/png') =>
  bucket.set(key, { size, contentType });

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
    expect(await alice.as.action(api.api.media.confirm, { hash })).toBe(
      `/api/media/${alice.userId}/${hash}`,
    );
    // Once stored, reserving it again needs no upload.
    expect(
      await alice.as.mutation(api.api.media.reserve, {
        hash,
        type: 'image/png',
        size: 10,
      }),
    ).toEqual({ src: `/api/media/${alice.userId}/${hash}`, uploadUrl: null });
    let rows = await t.run(ctx => ctx.db.query('media').collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].owner).toBe(alice.userId);
    expect(rows[0].confirmedAt).toBeTypeOf('number');

    // A confirmed upload isn't released.
    await alice.as.mutation(api.api.media.release, { hash });
    rows = await t.run(ctx => ctx.db.query('media').collect());
    expect(rows).toHaveLength(1);

    const other = 'b'.repeat(64);
    await alice.as.mutation(api.api.media.reserve, {
      hash: other,
      type: 'video/mp4',
      size: 10,
    });
    await alice.as.mutation(api.api.media.release, { hash: other });
    rows = await t.run(ctx => ctx.db.query('media').collect());
    expect(rows.map(row => row.hash)).toEqual([hash]);
  });

  test('signs the upload link for the reserved size and type', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const { uploadUrl } = await alice.as.mutation(api.api.media.reserve, {
      hash,
      type: 'image/png',
      size: 10,
    });
    expect(uploadUrl).toBe(
      `https://r2.test/upload/${alice.userId}/${hash}?size=10&type=image/png`,
    );
  });

  test('refuses a stored file bigger than reserved, and frees its space', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = `${alice.userId}/${hash}`;
    await alice.as.mutation(api.api.media.reserve, {
      hash,
      type: 'video/mp4',
      size: 1,
    });
    put(key, MAX_UPLOAD_SIZE, 'video/mp4');
    await expect(
      alice.as.action(api.api.media.confirm, { hash }),
    ).rejects.toThrow('size it was reserved at');
    expect(bucket.has(key)).toBe(false);
    expect(await t.run(ctx => ctx.db.query('media').collect())).toEqual([]);
    const user = await t.run(ctx => ctx.db.get('users', alice.userId));
    expect(user?.uploadedBytes).toBe(0);
  });

  test('keeps a running total of the space used', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const used = async () =>
      (await t.run(ctx => ctx.db.get('users', alice.userId)))?.uploadedBytes;
    await t.run(ctx =>
      ctx.db.insert('media', {
        owner: alice.userId,
        hash: 'c'.repeat(64),
        type: 'video/mp4',
        size: 100,
        confirmedAt: 1,
      }),
    );
    await alice.as.mutation(api.api.media.reserve, {
      hash,
      type: 'image/png',
      size: 10,
    });
    expect(await used()).toBe(110);
    await alice.as.mutation(api.api.media.release, { hash });
    expect(await used()).toBe(100);

    await t.run(ctx =>
      ctx.db.patch('users', alice.userId, {
        uploadedBytes: MAX_UPLOADED_BYTES - 5,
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

  test('drops a reservation that was never confirmed', async () => {
    vi.useFakeTimers();
    try {
      const t = setup();
      const alice = await signIn(t, 'Alice');
      const key = `${alice.userId}/${hash}`;
      await alice.as.mutation(api.api.media.reserve, {
        hash,
        type: 'image/png',
        size: 10,
      });
      put(key);
      vi.advanceTimersByTime(RESERVATION_EXPIRY + 1000);
      await t.finishInProgressScheduledFunctions();
      expect(await t.run(ctx => ctx.db.query('media').collect())).toEqual([]);
      expect(bucket.has(key)).toBe(false);
      const user = await t.run(ctx => ctx.db.get('users', alice.userId));
      expect(user?.uploadedBytes).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  test('drops old reservations left from before they expired', async () => {
    vi.useFakeTimers();
    try {
      const t = setup();
      const alice = await signIn(t, 'Alice');
      const old = 'd'.repeat(64);
      await t.run(ctx =>
        ctx.db.insert('media', {
          owner: alice.userId,
          hash: old,
          key: `${alice.userId}/${old}`,
          type: 'image/png',
          size: 10,
        }),
      );
      vi.advanceTimersByTime(RESERVATION_EXPIRY + 1000);
      await t.run(ctx =>
        ctx.db.insert('media', {
          owner: alice.userId,
          hash,
          key: `${alice.userId}/${hash}`,
          type: 'image/png',
          size: 10,
        }),
      );
      await t.mutation(internal.model.media.expireReservations, {
        cursor: null,
      });
      const rows = await t.run(ctx => ctx.db.query('media').collect());
      expect(rows.map(row => row.hash)).toEqual([hash]);
    } finally {
      vi.useRealTimers();
    }
  });

  test('refuses uploads that break the rules', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const reserve = (args: { hash: string; type: string; size: number }) =>
      alice.as.mutation(api.api.media.reserve, args);
    await expect(
      reserve({ hash: 'abc', type: 'image/png', size: 1 }),
    ).rejects.toThrow('SHA-256');
    await expect(reserve({ hash, type: 'text/html', size: 1 })).rejects.toThrow(
      'Only images',
    );
    await expect(
      reserve({ hash, type: 'image/png', size: MAX_UPLOAD_SIZE + 1 }),
    ).rejects.toThrow('5 GB');
    await expect(
      t.mutation(api.api.media.reserve, { hash, type: 'image/png', size: 1 }),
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
        size: MAX_UPLOADED_BYTES - 5,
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
        await who.as.action(api.api.media.confirm, { hash: file });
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

  test('deletes a stored file for good, and frees its space', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    const key = `${alice.userId}/${hash}`;
    await alice.as.mutation(api.api.media.reserve, {
      hash,
      type: 'video/mp4',
      size: 10,
    });
    put(key, 10, 'video/mp4');
    await alice.as.action(api.api.media.confirm, { hash });
    await alice.as.mutation(api.api.media.listen, {
      hash,
      sound: {
        bpm: 120,
        beats: [0.5],
        onsets: [],
        levels: [],
        rate: 20,
        duration: 1,
      },
    });

    await expect(
      bob.as.mutation(api.api.media.remove, { hash }),
    ).rejects.toThrow("isn't one of your uploads");
    await alice.as.mutation(api.api.media.remove, { hash });

    expect(bucket.has(key)).toBe(false);
    expect(await alice.as.query(api.api.media.list, {})).toEqual([]);
    expect(await t.run(ctx => ctx.db.query('sounds').collect())).toEqual([]);
    const user = await t.run(ctx => ctx.db.get('users', alice.userId));
    expect(user?.uploadedBytes).toBe(0);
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
      alice.as.action(api.api.media.confirm, { hash }),
    ).rejects.toThrow("didn't reach storage");

    await alice.as.mutation(api.api.media.reserve, {
      hash,
      type: 'image/png',
      size: 10,
    });
    put(key, MAX_UPLOAD_SIZE + 1, 'video/mp4');
    await expect(
      alice.as.action(api.api.media.confirm, { hash }),
    ).rejects.toThrow('5 GB');
    expect(bucket.has(key)).toBe(false);
    expect(await t.run(ctx => ctx.db.query('media').collect())).toEqual([]);
  });

  test('keeps the sound of an hour-long file, packed', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = `${alice.userId}/${hash}`;
    await t.run(ctx =>
      ctx.db.insert('media', {
        owner: alice.userId,
        hash,
        key,
        type: 'audio/mpeg',
        size: 10,
        confirmedAt: 1,
      }),
    );
    const beats = Array.from({ length: 7200 }, (_, index) => index / 2);
    const sound = {
      bpm: 120,
      beats,
      onsets: beats,
      levels: Array.from({ length: 72_000 }, (_, index) => (index % 5) / 4),
      rate: 20,
      duration: 3600,
    };
    await alice.as.mutation(api.api.media.listen, {
      hash,
      sound: packSound(sound),
    });
    const found = await t.query(internal.model.media.soundForUser, {
      userId: alice.userId,
      key,
    });
    const heard = unpackSound(found!.sound!);
    expect(heard.levels).toHaveLength(72_000);
    expect(heard.levels.slice(0, 5)).toEqual([0, 0.251, 0.502, 0.749, 1]);
    expect(heard.beats.at(-1)).toBe(3599.5);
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

  describe('added by agents', () => {
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    const base64 = btoa(String.fromCharCode(...png));

    test('stores a file from base64 data once, as an upload', async () => {
      const t = setup();
      const alice = await signIn(t, 'Alice');
      const pngHash = await hashBytes(png);
      const added = await t.action(internal.model.media.importForUser, {
        userId: alice.userId,
        data: `data:image/png;base64,${base64}`,
        name: 'Logo',
      });
      expect(added).toEqual({
        src: `/api/media/${alice.userId}/${pngHash}`,
        type: 'image/png',
        size: png.byteLength,
        name: 'Logo',
      });
      // The same file again is stored once.
      await t.action(internal.model.media.importForUser, {
        userId: alice.userId,
        data: base64,
        type: 'image/png',
      });
      const listed = await alice.as.query(api.api.media.list, {});
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({ name: 'Logo', type: 'image/png' });
    });

    test('downloads a file from a link', async () => {
      const t = setup();
      const alice = await signIn(t, 'Alice');
      const fetched = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(png, { headers: { 'Content-Type': 'image/png' } }),
        );
      const added = await t.action(internal.model.media.importForUser, {
        userId: alice.userId,
        url: 'https://example.com/pics/cat%20photo.png?size=large',
      });
      fetched.mockRestore();
      expect(added).toMatchObject({ type: 'image/png', name: 'cat photo.png' });
      expect(bucket.get(added.src.replace('/api/media/', ''))).toEqual({
        size: png.byteLength,
        contentType: 'image/png',
      });
    });

    test('refuses pages, other links and unclear data', async () => {
      const t = setup();
      const alice = await signIn(t, 'Alice');
      const add = (args: { url?: string; data?: string; type?: string }) =>
        t.action(internal.model.media.importForUser, {
          userId: alice.userId,
          ...args,
        });
      const fetched = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response('<html></html>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
      );
      await expect(add({ url: 'https://example.com/gallery' })).rejects.toThrow(
        /not to a page/,
      );
      fetched.mockRestore();
      await expect(add({ url: 'file:///etc/passwd' })).rejects.toThrow(
        /Only http and https/,
      );
      for (const url of [
        'http://localhost:3000/a.png',
        'http://127.0.0.1/a.png',
        'http://2130706433/a.png',
        'http://169.254.169.254/latest/meta-data',
        'http://10.1.2.3/a.png',
        'http://[::1]/a.png',
        'http://[fd00::1]/a.png',
        'http://metadata.google.internal/a.png',
      ]) {
        await expect(add({ url })).rejects.toThrow(/private or local/);
      }
      const redirected = new Response(png, {
        headers: { 'Content-Type': 'image/png' },
      });
      Object.defineProperty(redirected, 'url', {
        value: 'http://192.168.1.1/a.png',
      });
      const hop = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(redirected);
      await expect(
        add({ url: 'https://example.com/moved.png' }),
      ).rejects.toThrow(/private or local/);
      hop.mockRestore();
      await expect(add({ data: base64 })).rejects.toThrow(/type/);
      await expect(add({})).rejects.toThrow(/either/);
      expect(await alice.as.query(api.api.media.list, {})).toEqual([]);
    });
  });
});
