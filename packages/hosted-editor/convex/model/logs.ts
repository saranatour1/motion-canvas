import { getAuthUserId } from '@convex-dev/auth/server';
import { v } from 'convex/values';
import { internal } from '../_generated/api';
import { httpAction, internalMutation } from '../_generated/server';
import { appOrigins } from '../lib/appUrl';
import {
  LOG_RETENTION,
  LOG_SWEEP_SIZE,
  MAX_LOG_BODY,
  MAX_LOG_ENTRIES,
} from '../lib/limits';
import { clientIp, parseEntries, vLogEntry } from '../lib/log';

export const record = internalMutation({
  args: {
    entries: v.array(vLogEntry),
    ip: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, { entries, ...from }) => {
    const who = { ...from, user: (await getAuthUserId(ctx)) ?? undefined };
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
  if (entries.length > 0) {
    await ctx.runMutation(internal.model.logs.record, {
      entries,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent')?.slice(0, 500) ?? undefined,
    });
  }
  return new Response(null, { status: 204, headers });
});
