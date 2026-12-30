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
import { EXPORT_AGE, EXPORT_HANDOFF, EXPORT_LEASE } from '../lib/limits';
import { keyFor, setup, signIn, tool, type Test } from './test.setup';

const bucket = vi.hoisted(
  () => new Map<string, { size: number; contentType: string }>(),
);
vi.mock('../lib/media', async original => ({
  ...(await original<typeof import('../lib/media')>()),
  uploadUrl: async (key: string) => `https://r2.test/upload/${key}`,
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
  },
}));

beforeEach(() => bucket.clear());

const hash = 'e'.repeat(64);

async function start(t: Test) {
  const alice = await signIn(t, 'Alice');
  await alice.as.mutation(api.api.projects.create, { name: 'demo' });
  await alice.as.mutation(api.api.projects.apply, {
    name: 'demo',
    operations: [
      {
        op: 'put',
        index: 0,
        item: {
          id: 'a',
          type: 'rect',
          scene: 'example',
          clip: { start: 0, end: 90 },
        },
      },
    ],
  });
  const key = await keyFor(t, alice.userId);
  const { job } = (await tool(t, key, 'export_video', { project: 'demo' }))
    .structuredContent as { job: Id<'exports'> };
  const [pending] = await alice.as.query(api.api.exports.pending, {});
  return { alice, key, job, token: pending.token };
}

const jobOf = (t: Test, key: string, job: Id<'exports'>) =>
  tool(t, key, 'get_job', { job }).then(
    result =>
      (result.structuredContent as { job: Record<string, unknown> | null }).job,
  );

describe('exports', () => {
  test('an editor renders an export into the person’s media', async () => {
    const t = setup();
    const { alice, key, job, token } = await start(t);
    expect(await jobOf(t, key, job)).toMatchObject({ status: 'running' });

    const claimed = await t.mutation(api.api.exports.claim, { id: job, token });
    expect(claimed).toMatchObject({ project: 'demo', scale: 1 });
    expect(claimed?.items).toHaveLength(1);
    expect(await alice.as.query(api.api.exports.pending, {})).toEqual([]);
    expect(
      await t.mutation(api.api.exports.claim, { id: job, token }),
    ).toBeNull();

    const claim = claimed!.claim;
    await t.mutation(api.api.exports.progress, {
      id: job,
      token,
      claim,
      done: 0.5,
    });
    expect(await jobOf(t, key, job)).toMatchObject({ progress: 0.5 });

    const { uploadUrl } = await t.mutation(api.api.exports.reserve, {
      id: job,
      token,
      claim,
      hash,
      size: 2000,
    });
    expect(uploadUrl).toBe(`https://r2.test/upload/${alice.userId}/${hash}`);
    bucket.set(`${alice.userId}/${hash}`, {
      size: 2000,
      contentType: 'video/mp4',
    });
    await t.action(api.api.exports.finish, { id: job, token, claim });

    expect(await jobOf(t, key, job)).toMatchObject({
      status: 'done',
      progress: 1,
      url: `http://localhost:4173/api/media/${alice.userId}/${hash}`,
    });
    const [file] = await alice.as.query(api.api.media.list, {});
    expect(file).toMatchObject({ name: 'demo.mp4', type: 'video/mp4' });
  });

  test('refuses a wrong token, and a renderer that lost its claim', async () => {
    const t = setup();
    const { job, token } = await start(t);
    await expect(
      t.mutation(api.api.exports.claim, { id: job, token: 'x' }),
    ).rejects.toThrow('isn’t valid');
    const claimed = await t.mutation(api.api.exports.claim, { id: job, token });
    await expect(
      t.mutation(api.api.exports.progress, {
        id: job,
        token,
        claim: claimed!.claim + 1,
        done: 0.1,
      }),
    ).rejects.toThrow('took this export over');
  });

  test('gives a stalled export to the next renderer, then fails it', async () => {
    vi.useFakeTimers();
    try {
      const t = setup();
      const { alice, key, job, token } = await start(t);
      await t.mutation(api.api.exports.claim, { id: job, token });
      vi.advanceTimersByTime(EXPORT_LEASE * 2 + 1000);
      await t.finishInProgressScheduledFunctions();
      expect(await alice.as.query(api.api.exports.pending, {})).toEqual([
        { id: job, token },
      ]);
      vi.advanceTimersByTime(EXPORT_AGE);
      await t.run(ctx =>
        ctx.runMutation(internal.model.exports.watch, { id: job }),
      );
      expect(await jobOf(t, key, job)).toMatchObject({
        status: 'failed',
        error: expect.stringContaining('No editor was open'),
      });
    } finally {
      vi.useRealTimers();
    }
  });

  test('a renderer that fails says why', async () => {
    const t = setup();
    const { key, job, token } = await start(t);
    const claimed = await t.mutation(api.api.exports.claim, { id: job, token });
    await t.action(api.api.exports.finish, {
      id: job,
      token,
      claim: claimed!.claim,
      error: 'Out of memory.',
    });
    expect(await jobOf(t, key, job)).toMatchObject({
      status: 'failed',
      error: 'Out of memory.',
    });
  });

  describe('on Browser Run', () => {
    const calls: { method: string; url: string }[] = [];
    const realFetch = globalThis.fetch;

    beforeEach(() => {
      calls.length = 0;
      vi.useFakeTimers();
      vi.stubEnv('BROWSER_RUN_ACCOUNT_ID', 'acct');
      vi.stubEnv('BROWSER_RUN_TOKEN', 'secret');
      vi.stubGlobal(
        'fetch',
        async (input: string | URL, init?: RequestInit) => {
          const url = String(input);
          if (!url.startsWith('https://api.cloudflare.com/')) {
            return realFetch(input, init);
          }
          calls.push({ method: init?.method ?? 'GET', url });
          return Response.json({ sessionId: 'session-1', id: 'tab' });
        },
      );
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    const settle = async (t: Test) => {
      vi.advanceTimersByTime(1);
      await t.finishInProgressScheduledFunctions();
    };

    const launched = async (t: Test) => {
      const started = await start(t);
      vi.advanceTimersByTime(EXPORT_HANDOFF + 1000);
      await settle(t);
      return started;
    };

    test('opens the render page in a browser, and closes it when done', async () => {
      const t = setup();
      const { job, token } = await launched(t);
      const base =
        'https://api.cloudflare.com/client/v4/accounts/acct/browser-run/devtools/browser';
      expect(calls[0]).toEqual({
        method: 'POST',
        url: `${base}?keep_alive=1200000`,
      });
      const page = new URL(new URL(calls[1].url).searchParams.get('url')!);
      expect(calls[1].method).toBe('PUT');
      expect(page.pathname).toBe('/render');
      expect(Object.fromEntries(page.searchParams)).toEqual({
        job,
        token,
        session: 'session-1',
      });

      const claimed = await t.mutation(api.api.exports.claim, {
        id: job,
        token,
        session: 'session-1',
      });
      await t.action(api.api.exports.finish, {
        id: job,
        token,
        claim: claimed!.claim,
        error: 'Out of memory.',
      });
      await settle(t);
      expect(calls.at(-1)).toEqual({
        method: 'DELETE',
        url: `${base}/session-1`,
      });
    });

    test('closes the browser when an open editor takes the export', async () => {
      const t = setup();
      const { job, token } = await launched(t);
      await t.mutation(api.api.exports.claim, { id: job, token });
      await settle(t);
      expect(calls.map(call => call.method)).toEqual(['POST', 'PUT', 'DELETE']);
      const row = await t.run(ctx => ctx.db.get('exports', job));
      expect(row?.session).toBeUndefined();
    });

    test('starts no browser when an editor claims it first', async () => {
      const t = setup();
      const { job, token } = await start(t);
      await t.mutation(api.api.exports.claim, { id: job, token });
      vi.advanceTimersByTime(EXPORT_HANDOFF + 1000);
      await settle(t);
      expect(calls).toEqual([]);
    });
  });
});
