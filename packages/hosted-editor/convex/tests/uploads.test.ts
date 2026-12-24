import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import { UPLOAD_EXPIRY } from '../lib/limits';
import { setup, signIn, type Test } from './test.setup';

// R2 isn't reachable in tests. Stand-ins keep each multipart upload's parts,
// and the bucket's objects with what R2 would report about them.
const r2 = vi.hoisted(() => ({
  objects: new Map<string, { size: number; contentType: string }>(),
  uploads: new Map<
    string,
    { key: string; type: string; parts: Map<number, number> }
  >(),
  next: 0,
}));

vi.mock('../lib/media', async original => ({
  ...(await original<typeof import('../lib/media')>()),
  r2: {
    syncMetadata: async () => {},
    getMetadata: async (_: unknown, key: string) => {
      const object = r2.objects.get(key);
      return object ? { key, ...object } : null;
    },
    deleteObject: async (_: unknown, key: string) => {
      r2.objects.delete(key);
    },
    getUrl: async (key: string) => `https://r2.test/${key}?signed`,
  },
}));

vi.mock('../lib/multipart', async original => ({
  ...(await original<typeof import('../lib/multipart')>()),
  createMultipart: async (key: string, type: string) => {
    const id = `upload-${r2.next++}`;
    r2.uploads.set(id, { key, type, parts: new Map() });
    return id;
  },
  partUrls: async (key: string, uploadId: string, parts: number[]) =>
    parts.map(part => ({
      part,
      url: `https://r2.test/${key}/${uploadId}/${part}`,
    })),
  listParts: async (_: string, uploadId: string) => {
    const upload = r2.uploads.get(uploadId);
    return upload
      ? [...upload.parts].map(([PartNumber, Size]) => ({ PartNumber, Size }))
      : null;
  },
  completeMultipart: async (
    key: string,
    uploadId: string,
    expected: number,
  ) => {
    const upload = r2.uploads.get(uploadId);
    if (!upload) return;
    if (upload.parts.size !== expected) throw new Error('Parts are missing.');
    const size = [...upload.parts.values()].reduce((a, b) => a + b, 0);
    r2.objects.set(key, { size, contentType: upload.type });
    r2.uploads.delete(uploadId);
  },
  abortMultipart: async (_: string, uploadId: string) => {
    r2.uploads.delete(uploadId);
  },
}));

const MiB = 1024 * 1024;
const PART = 16 * MiB;
const hash = 'b'.repeat(64);

/** Puts parts to R2, as the browser would with the links. */
function put(size: number, parts: number[]) {
  const upload = [...r2.uploads.values()].at(-1)!;
  for (const part of parts) {
    upload.parts.set(part, Math.min(PART, size - (part - 1) * PART));
  }
}

/** Lets the workflow run for a while: an hour by default, short of expiry. */
async function settle(t: Test, ms = 60 * 60 * 1000) {
  for (let passed = 0; passed < ms; passed += ms / 60) {
    vi.advanceTimersByTime(ms / 60);
    await t.finishInProgressScheduledFunctions();
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  r2.objects.clear();
  r2.uploads.clear();
});
afterEach(() => vi.useRealTimers());

describe('uploads in parts', () => {
  test('uploads a large file, and picks up where it stopped', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const size = 40 * MiB;
    const file = { hash, type: 'video/mp4', size, name: 'talk.mp4' };

    const begun = await alice.as.action(api.api.uploadParts.begin, file);
    expect(begun).toMatchObject({
      src: `/api/media/${alice.userId}/${hash}`,
      stored: false,
      finishing: false,
      partSize: PART,
      uploaded: [],
    });
    const links = await alice.as.action(api.api.uploadParts.parts, {
      hash,
      parts: [1, 2, 3],
    });
    expect(links.map(link => link.part)).toEqual([1, 2, 3]);

    // Two parts go up, then the tab closes. Beginning again lists them.
    put(size, [1, 2]);
    const again = await alice.as.action(api.api.uploadParts.begin, file);
    expect(again).toMatchObject({ stored: false, uploaded: [1, 2] });
    expect(r2.uploads.size).toBe(1);

    put(size, [3]);
    await alice.as.mutation(api.api.uploads.finish, { hash });
    expect(await alice.as.query(api.api.uploads.state, { hash })).toMatchObject(
      {
        state: 'finishing',
      },
    );
    await settle(t);

    expect(await alice.as.query(api.api.uploads.state, { hash })).toEqual({
      state: 'stored',
      src: `/api/media/${alice.userId}/${hash}`,
    });
    const [record] = await t.run(ctx => ctx.db.query('media').collect());
    expect(record.confirmedAt).toBeTypeOf('number');
    expect(record.upload).toBeUndefined();
    const listed = await alice.as.query(api.api.media.list, {});
    expect(listed.map(entry => entry.name)).toEqual(['talk.mp4']);

    // The same file again needs no upload.
    expect(await alice.as.action(api.api.uploadParts.begin, file)).toEqual({
      src: `/api/media/${alice.userId}/${hash}`,
      stored: true,
    });
  });

  test('refuses a file whose parts are missing, and lets it be tried again', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const size = 40 * MiB;
    const file = { hash, type: 'video/mp4', size };
    const used = async () =>
      (await t.run(ctx => ctx.db.get('users', alice.userId)))?.uploadedBytes;
    await alice.as.action(api.api.uploadParts.begin, file);
    expect(await used()).toBe(size);
    put(size, [1, 2]);
    await alice.as.mutation(api.api.uploads.finish, { hash });
    await settle(t);
    expect(await alice.as.query(api.api.uploads.state, { hash })).toEqual({
      state: 'failed',
      error: "The file couldn't be put together. Upload it again.",
    });
    expect(r2.uploads.size).toBe(0);
    expect(await used()).toBe(0);

    const again = await alice.as.action(api.api.uploadParts.begin, file);
    expect(again).toMatchObject({ stored: false, uploaded: [] });
    expect(await used()).toBe(size);
    put(size, [1, 2, 3]);
    await alice.as.mutation(api.api.uploads.finish, { hash });
    await settle(t);
    expect(await alice.as.query(api.api.uploads.state, { hash })).toMatchObject(
      {
        state: 'stored',
      },
    );
    expect(await used()).toBe(size);
  });

  test('drops an upload that was never finished', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.action(api.api.uploadParts.begin, {
      hash,
      type: 'video/mp4',
      size: 40 * MiB,
    });
    put(40 * MiB, [1]);
    await settle(t, UPLOAD_EXPIRY);
    await settle(t);
    expect(await alice.as.query(api.api.uploads.state, { hash })).toEqual({
      state: 'failed',
      error: "The upload wasn't finished in time. Upload the file again.",
    });
    await settle(t, UPLOAD_EXPIRY);
    // R2 drops the parts, and the record goes once a failed upload expires too.
    expect(r2.uploads.size).toBe(0);
    expect(await t.run(ctx => ctx.db.query('media').collect())).toEqual([]);
    expect(await alice.as.query(api.api.uploads.state, { hash })).toBeNull();
  });

  test('checks limits and who asks', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    await expect(
      alice.as.action(api.api.uploadParts.begin, {
        hash,
        type: 'application/zip',
        size: 40 * MiB,
      }),
    ).rejects.toThrow(/images, videos, audio and fonts/);
    await expect(
      alice.as.action(api.api.uploadParts.begin, {
        hash,
        type: 'video/mp4',
        size: 6 * 1024 * MiB,
      }),
    ).rejects.toThrow(/at most 5 GB/);
    await alice.as.action(api.api.uploadParts.begin, {
      hash,
      type: 'video/mp4',
      size: 40 * MiB,
    });
    // Bob has no upload of that file.
    await expect(
      bob.as.action(api.api.uploadParts.parts, { hash, parts: [1] }),
    ).rejects.toThrow(/Start the upload first/);
    await expect(
      bob.as.mutation(api.api.uploads.finish, { hash }),
    ).rejects.toThrow(/Start the upload first/);
    await expect(
      t.action(api.api.uploadParts.parts, { hash, parts: [1] }),
    ).rejects.toThrow(/Sign in first/);
  });

  test('an agent uploads a large file, lists it and finds it', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const { apiKey } = await t.action(internal.model.mcp.createApiKeyForUser, {
      userId: alice.userId,
    });
    const tool = async (name: string, args: Record<string, unknown>) => {
      const response = await t.fetch('/mcp', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': '2025-06-18',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      });
      return (await response.json()).result;
    };
    const size = 40 * MiB;
    const file = { size, type: 'video/mp4', name: 'talk.mp4' };

    const begun = (await tool('upload_media', file)).structuredContent;
    expect(begun).toMatchObject({
      state: 'uploading',
      partSize: PART,
      missing: 3,
    });
    expect(begun.links.map((link: { part: number }) => link.part)).toEqual([
      1, 2, 3,
    ]);
    const again = { ...file, upload: begun.upload };

    put(size, [1, 2]);
    const left = (await tool('upload_media', again)).structuredContent;
    expect(left).toMatchObject({ state: 'uploading', missing: 1 });
    expect(left.links.map((link: { part: number }) => link.part)).toEqual([3]);

    put(size, [3]);
    expect((await tool('upload_media', again)).structuredContent).toMatchObject(
      { state: 'finishing' },
    );
    await settle(t);
    expect((await tool('upload_media', again)).structuredContent).toEqual({
      upload: begun.upload,
      src: begun.src,
      state: 'stored',
    });

    const listed = (await tool('list_media', { kind: 'video', links: true }))
      .structuredContent.files;
    expect(listed).toEqual([
      {
        src: begun.src,
        name: 'talk.mp4',
        type: 'video/mp4',
        size,
        uploadedAt: expect.any(Number),
        transcribed: false,
        link: `https://r2.test/${begun.src.slice('/api/media/'.length)}?signed`,
      },
    ]);
    expect(
      (await tool('list_media', { kind: 'image' })).structuredContent.files,
    ).toEqual([]);

    const bob = await signIn(t, 'Bob');
    const source = (userId: Id<'users'>, src: string) =>
      t.query(internal.model.videoFrames.sourceForUser, {
        userId,
        src,
        fps: 60,
      });
    expect(await source(alice.userId, begun.src)).toMatchObject({
      file: { key: begun.src.slice('/api/media/'.length) },
      from: 0,
      at: 0,
    });
    expect(await source(bob.userId, begun.src)).toBe(
      "The video's file isn't one of your uploads.",
    );
    expect(
      (await tool('upload_media', { ...file, upload: 'nope' })).isError,
    ).toBe(true);
  });
});
