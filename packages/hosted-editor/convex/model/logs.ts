import { getAuthUserId } from '@convex-dev/auth/server';
import { MINUTE, RateLimiter } from '@convex-dev/rate-limiter';
import { v } from 'convex/values';
import { components, internal } from '../_generated/api';
import { httpAction, internalMutation } from '../_generated/server';
import { appOrigins } from '../lib/appUrl';
import {
  GUEST_LOG_LINES_PER_MINUTE,
  LOG_RETENTION,
  LOG_SWEEP_SIZE,
  MAX_LOG_BODY,
  MAX_LOG_ENTRIES,
  USER_LOG_LINES_PER_MINUTE,
} from '../lib/limits';
import { clientIp, parseEntries, vLogEntry } from '../lib/log';

const logLimits = new RateLimiter(components.rateLimiter, {
  userLogs: {
    kind: 'token bucket',
    rate: USER_LOG_LINES_PER_MINUTE,
    period: MINUTE,
  },
  guestLogs: {
    kind: 'token bucket',
    rate: GUEST_LOG_LINES_PER_MINUTE,
    period: MINUTE,
  },
});

export const record = internalMutation({
  args: {
    entries: v.array(vLogEntry),
    ip: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  },
  returns: v.union(v.number(), v.null()),
  handler: async (ctx, { entries, ...from }) => {
    const user = (await getAuthUserId(ctx)) ?? undefined;
    const count = entries.length;
    const { ok, retryAfter } = user
      ? await logLimits.limit(ctx, 'userLogs', { key: user, count })
      : await logLimits.limit(ctx, 'guestLogs', { count });
    if (!ok) return retryAfter;
    const who = { ...from, user };
    for (const entry of entries) {
      await ctx.db.insert('logs', { ...entry, ...who });
      const line = JSON.stringify({
        ...entry,
        ...who,
        event: `client.${entry.event}`,
      });
      if (entry.level === 'error') console.error(line);
      else if (entry.level === 'warn') console.warn(line);
      else console.log(line);
    }
    return null;
  },
});

export const sweep = internalMutation({
  args: {},
  handler: async ctx => {
    const logs = await ctx.db
      .query('logs')
      .withIndex('by_at', q => q.lt('at', Date.now() - LOG_RETENTION))
      .take(LOG_SWEEP_SIZE);
    await Promise.all(logs.map(log => ctx.db.delete('logs', log._id)));
    if (logs.length === LOG_SWEEP_SIZE) {
      await ctx.scheduler.runAfter(0, internal.model.logs.sweep, {});
    }
  },
});

function cors(request: Request): Record<string, string> {
  const origin = request.headers.get('origin');
  if (!origin || !appOrigins().includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

export const preflight = httpAction(async (_, request) => {
  return new Response(null, { status: 204, headers: cors(request) });
});

export const receive = httpAction(async (ctx, request) => {
  const headers = cors(request);
  if (
    request.headers.get('origin') &&
    !headers['access-control-allow-origin']
  ) {
    return new Response(null, { status: 403 });
  }
  const body = await request.text();
  if (body.length > MAX_LOG_BODY) {
    return new Response(null, { status: 413, headers });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400, headers });
  }
  const entries = parseEntries(parsed, MAX_LOG_ENTRIES);
  if (entries.length === 0) {
    return new Response(null, { status: 204, headers });
  }
  const retryAfter = await ctx.runMutation(internal.model.logs.record, {
    entries,
    ip: clientIp(request),
    userAgent: request.headers.get('user-agent')?.slice(0, 500) ?? undefined,
  });
  if (retryAfter !== null) {
    return new Response(null, {
      status: 429,
      headers: {
        ...headers,
        'retry-after': String(Math.ceil(retryAfter / 1000)),
      },
    });
  }
  return new Response(null, { status: 204, headers });
});
