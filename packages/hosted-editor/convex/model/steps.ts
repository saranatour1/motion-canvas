import { v } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import { internalMutation, query } from '../_generated/server';
import { requireProject } from '../lib/access';
import { AGENT_STEPS_SHOWN } from '../lib/limits';
import { vAgentStep, vAgentStepKind, vLevel } from '../lib/log';
import { agentFor, namesFor } from './sessions';

const vStarted = v.object({
  tool: v.string(),
  kind: vAgentStepKind,
  app: v.string(),
  person: v.optional(v.id('users')),
  agent: v.optional(v.string()),
  shard: v.optional(v.id('jobs')),
  scene: v.optional(v.string()),
  frame: v.optional(v.number()),
  items: v.optional(v.array(v.string())),
  steps: v.optional(v.number()),
});

export const start = internalMutation({
  args: { userId: v.id('users'), project: v.string(), step: vStarted },
  returns: v.id('logs'),
  handler: async (ctx, { userId, project, step }) => {
    const shard = step.shard && (await ctx.db.get('jobs', step.shard));
    const agent =
      step.agent ??
      (shard?.owner === userId ? shard.shard?.claimedBy : undefined) ??
      step.app;
    return await ctx.db.insert('logs', {
      level: 'info',
      event: `mcp.${step.tool}`,
      at: Date.now(),
      user: userId,
      project,
      step: { ...step, agent, status: 'running' },
    });
  },
});

export const finish = internalMutation({
  args: {
    id: v.id('logs'),
    level: vLevel,
    failed: v.boolean(),
    durationMs: v.number(),
    message: v.optional(v.string()),
    data: v.string(),
    items: v.optional(v.array(v.string())),
    rev: v.optional(v.number()),
  },
  handler: async (ctx, { id, failed, durationMs, items, rev, ...rest }) => {
    const row = await ctx.db.get('logs', id);
    if (!row?.step) return;
    await ctx.db.patch('logs', id, {
      ...rest,
      step: {
        ...row.step,
        status: failed ? 'failed' : 'done',
        durationMs,
        ...(items?.length ? { items } : {}),
        ...(rev === undefined ? {} : { rev }),
      },
    });
  },
});

const vStepView = v.object({
  id: v.id('logs'),
  at: v.number(),
  level: vLevel,
  message: v.optional(v.string()),
  ...vAgentStep.fields,
});

const view = ({ _id, at, level, message, step }: Doc<'logs'>) => ({
  id: _id,
  at,
  level,
  ...(message === undefined ? {} : { message }),
  ...step!,
});

const forProject = query({
  args: { project: v.string() },
  returns: v.array(vStepView),
  handler: async (ctx, { project: ref }) => {
    const {
      owner,
      name,
      person: viewer,
    } = await requireProject(ctx, ref, 'view');
    const rows = await ctx.db
      .query('logs')
      .withIndex('by_user_project_at', q =>
        q.eq('user', owner).eq('project', name),
      )
      .order('desc')
      .take(AGENT_STEPS_SHOWN);
    const nameFor = namesFor(ctx, viewer);
    return Promise.all(
      rows
        .filter(row => row.step)
        .map(async row => {
          const shown = view(row);
          const person = await nameFor(row.step!.person ?? owner);
          return { ...shown, agent: agentFor(shown.agent, person) };
        }),
    );
  },
});

const details = query({
  args: { project: v.string(), id: v.id('logs') },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { project: ref, id }) => {
    const { owner, name } = await requireProject(ctx, ref, 'view');
    const row = await ctx.db.get('logs', id);
    if (!row?.step || row.user !== owner || row.project !== name) return null;
    return row.data ?? null;
  },
});

export const stepsApi = { forProject, details };
