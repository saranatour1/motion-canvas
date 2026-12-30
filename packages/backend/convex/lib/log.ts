import { ConvexError, type Infer, v } from 'convex/values';

type Context = Record<string, string | number | boolean | null | undefined>;

export function logFailure(event: string, context: Context, error?: unknown) {
  const line = JSON.stringify({ event, ...context, ...describe(error) });
  if (error instanceof ConvexError) console.warn(line);
  else console.error(line);
}

function describe(error: unknown) {
  if (error === undefined) return {};
  if (error instanceof ConvexError) return { error: String(error.data) };
  if (error instanceof Error) {
    return { error: error.message, name: error.name, stack: error.stack };
  }
  return { error: String(error) };
}

export const vLevel = v.union(
  v.literal('info'),
  v.literal('warn'),
  v.literal('error'),
);

export const vLogEntry = v.object({
  level: vLevel,
  event: v.string(),
  message: v.optional(v.string()),
  stack: v.optional(v.string()),
  data: v.optional(v.string()),
  path: v.optional(v.string()),
  at: v.number(),
});

export const vAgentStepKind = v.union(
  v.literal('read'),
  v.literal('edit'),
  v.literal('coordinate'),
);

export const vAgentStepStatus = v.union(
  v.literal('running'),
  v.literal('done'),
  v.literal('failed'),
);

export const vAgentStep = v.object({
  tool: v.string(),
  kind: vAgentStepKind,
  agent: v.string(),
  person: v.optional(v.id('users')),
  app: v.string(),
  status: vAgentStepStatus,
  shard: v.optional(v.union(v.id('jobs'), v.id('shards'))),
  scene: v.optional(v.string()),
  frame: v.optional(v.number()),
  items: v.optional(v.array(v.string())),
  steps: v.optional(v.number()),
  rev: v.optional(v.number()),
  durationMs: v.optional(v.number()),
});

export const vLog = v.object({
  ...vLogEntry.fields,
  user: v.optional(v.id('users')),
  ip: v.optional(v.string()),
  userAgent: v.optional(v.string()),
  project: v.optional(v.string()),
  step: v.optional(vAgentStep),
});

export type LogEntry = Infer<typeof vLogEntry>;

const LIMITS = {
  event: 100,
  message: 2000,
  stack: 8000,
  data: 4000,
  path: 500,
};
const LEVELS = new Set(['info', 'warn', 'error']);

export function parseEntries(body: unknown, max: number): LogEntry[] {
  const list = Array.isArray(body) ? body.slice(0, max) : [];
  const now = Date.now();
  return list.flatMap(raw => {
    if (typeof raw !== 'object' || raw === null) return [];
    const entry = raw as Record<string, unknown>;
    const text = (name: keyof typeof LIMITS) => {
      const value = entry[name];
      return typeof value === 'string' && value !== ''
        ? value.slice(0, LIMITS[name])
        : undefined;
    };
    const event = text('event');
    const level = entry.level;
    if (!event || typeof level !== 'string' || !LEVELS.has(level)) return [];
    const at = typeof entry.at === 'number' ? entry.at : now;
    return [
      {
        level: level as LogEntry['level'],
        event,
        message: text('message'),
        stack: text('stack'),
        data: text('data'),
        path: text('path'),
        at: Math.min(Math.max(at, now - 24 * 60 * 60 * 1000), now),
      },
    ];
  });
}

export function clientIp(request: Request): string | undefined {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0];
  return (
    forwarded?.trim() ||
    request.headers.get('x-real-ip') ||
    request.headers.get('cf-connecting-ip') ||
    undefined
  );
}
