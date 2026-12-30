import { describe, expect, test, vi } from 'vite-plus/test';
import { internal } from '../_generated/api';
import {
  GUEST_LOG_LINES_PER_MINUTE,
  LOG_RETENTION,
  MAX_LOG_ENTRIES,
  USER_LOG_LINES_PER_MINUTE,
} from '../lib/limits';
import { setup, signIn } from './test.setup';

const send = (
  t: { fetch: (path: string, init?: RequestInit) => Promise<Response> },
  body: unknown,
  headers: Record<string, string> = {},
) =>
  t.fetch('/log', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.7, 10.0.0.1',
      'user-agent': 'TestBrowser/1.0',
      ...headers,
    },
    body: JSON.stringify(body),
  });

const batch = Array.from({ length: MAX_LOG_ENTRIES }, () => ({
  level: 'info',
  event: 'spam',
}));

describe('logs', () => {
  test('records who sent each line: user, IP and user agent', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const t = setup();
    const { userId, as } = await signIn(t, 'Ada');
    const response = await send(as, [
      { level: 'info', event: 'upload', data: '{"size":10}', path: '/editor' },
      { level: 'error', event: 'export', message: 'Encoder failed' },
      { level: 'loud', event: 'nope' },
      { level: 'info' },
    ]);
    expect(response.status).toBe(204);
    const logs = await t.run(ctx => ctx.db.query('logs').collect());
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({
      level: 'info',
      event: 'upload',
      data: '{"size":10}',
      path: '/editor',
      user: userId,
      ip: '203.0.113.7',
      userAgent: 'TestBrowser/1.0',
    });
    expect(logs[1]).toMatchObject({
      event: 'export',
      message: 'Encoder failed',
    });
    vi.restoreAllMocks();
  });

  test('takes lines from people who are not signed in', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = setup();
    await send(t, [{ level: 'warn', event: 'uncaught', message: 'boom' }]);
    const [log] = await t.run(ctx => ctx.db.query('logs').collect());
    expect(log.user).toBeUndefined();
    expect(log.ip).toBe('203.0.113.7');
    vi.restoreAllMocks();
  });

  test('refuses other sites and bodies that are not JSON', async () => {
    const t = setup();
    const foreign = await send(t, [{ level: 'info', event: 'x' }], {
      origin: 'https://elsewhere.example',
    });
    expect(foreign.status).toBe(403);
    const broken = await t.fetch('/log', { method: 'POST', body: 'nope' });
    expect(broken.status).toBe(400);
    expect(await t.run(ctx => ctx.db.query('logs').collect())).toEqual([]);
  });

  test('allows the editor origin', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const t = setup();
    const response = await send(t, [{ level: 'info', event: 'export' }], {
      origin: 'http://localhost:4173',
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(
      'http://localhost:4173',
    );
    vi.restoreAllMocks();
  });

  test('caps how many lines each signed-in user can send', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const t = setup();
    const ada = await signIn(t, 'Ada');
    const grace = await signIn(t, 'Grace');
    for (let sent = 0; sent < USER_LOG_LINES_PER_MINUTE; sent += batch.length) {
      expect((await send(ada.as, batch)).status).toBe(204);
    }
    const refused = await send(ada.as, batch);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await send(grace.as, batch)).status).toBe(204);
    const logs = await t.run(ctx => ctx.db.query('logs').collect());
    expect(logs).toHaveLength(USER_LOG_LINES_PER_MINUTE + batch.length);
    vi.restoreAllMocks();
  });

  test('caps lines from signed-out senders together, whatever IP they give', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const t = setup();
    const { as } = await signIn(t, 'Ada');
    for (
      let sent = 0;
      sent < GUEST_LOG_LINES_PER_MINUTE;
      sent += batch.length
    ) {
      const ip = `198.51.100.${sent / batch.length}`;
      expect((await send(t, batch, { 'x-forwarded-for': ip })).status).toBe(
        204,
      );
    }
    const refused = await send(t, batch, { 'x-forwarded-for': '192.0.2.1' });
    expect(refused.status).toBe(429);
    expect((await send(as, batch)).status).toBe(204);
    vi.restoreAllMocks();
  });

  test('sweep deletes lines older than the retention', async () => {
    const t = setup();
    const now = Date.now();
    await t.run(async ctx => {
      await ctx.db.insert('logs', {
        level: 'info',
        event: 'old',
        at: now - LOG_RETENTION - 1000,
      });
      await ctx.db.insert('logs', { level: 'info', event: 'new', at: now });
    });
    await t.mutation(internal.model.logs.sweep, {});
    const logs = await t.run(ctx => ctx.db.query('logs').collect());
    expect(logs.map(log => log.event)).toEqual(['new']);
  });
});
