import {
  type McpUser,
  type ToolCtx,
  type ToolDefinition,
} from '@convex-dev/mcp';
import { ConvexError, v } from 'convex/values';
import { createRequestLogger, initLogger } from 'evlog';
import { components, internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import { MAX_STEP_ITEMS } from './limits';
import { logFailure } from './log';
import { actorOf } from './sharedTools';

initLogger({ env: { service: 'motion-canvas-mcp' }, pretty: false });

const COORDINATE = new Set([
  'create_shards',
  'claim_shard',
  'finish_shard',
  'list_shards',
  'list_issues',
  'save_issues',
  'create_checkpoint',
  'create_draft',
  'merge_draft',
  'discard_draft',
  'list_skills',
  'get_skill',
  'save_skill',
  'hand_back',
]);

type Tool = ToolDefinition<any, any, Id<'users'>>;
type Args = Record<string, unknown>;

/** Names the agent in the project's history and on its card in the editor. */
export const vAgent = v.optional(v.string());
const AGENT_HINT =
  ' Pass `agent`, a short name for yourself such as `subagent 2`, on every call, the same each time: the person sees each agent by that name, and calls without one show as a single agent.';

const apps = new WeakMap<object, Promise<string>>();

async function lookUpApp(ctx: ToolCtx, user: McpUser<Id<'users'>>) {
  const grants = await ctx.runQuery(components.mcp.grants.list, {
    userId: actorOf(user),
  });
  return (
    grants.find(other => other._id === user.connectionId)?.name ?? 'An AI app'
  );
}

/** The name the person gave the AI app a tool call comes through. */
export function appName(ctx: ToolCtx, user: McpUser<Id<'users'>>) {
  let app = apps.get(user);
  if (!app) {
    app = lookUpApp(ctx, user);
    apps.set(user, app);
  }
  return app;
}

const text = (value: unknown) =>
  typeof value === 'string' && value !== '' ? value : undefined;

const names = (list: unknown) =>
  Array.isArray(list)
    ? list.flatMap(entry =>
        typeof entry === 'string'
          ? [entry]
          : typeof entry === 'object' && entry !== null && 'name' in entry
            ? [String(entry.name)]
            : [],
      )
    : [];

const capped = (list: string[]) =>
  list.length ? [...new Set(list)].slice(0, MAX_STEP_ITEMS) : undefined;

function asked(args: Args) {
  const id = text(args.id);
  return {
    agent: text(args.agent),
    shard: text(args.shard) as Id<'shards'> | undefined,
    scene: text(args.scene),
    frame: typeof args.frame === 'number' ? args.frame : undefined,
    items: capped([...(id ? [id] : []), ...names(args.items)]),
    steps: Array.isArray(args.actions) ? args.actions.length : undefined,
  };
}

function outcome(result: unknown) {
  if (typeof result !== 'object' || result === null) return {};
  const found = result as Args;
  return {
    rev: typeof found.rev === 'number' ? found.rev : undefined,
    items: capped([...names(found.items), ...names(found.removed)]),
  };
}

function failure(error: unknown) {
  if (error instanceof ConvexError) return String(error.data);
  return error instanceof Error ? error.message : String(error);
}

function without({ agent: _, ...args }: Args) {
  return args;
}

function logged(name: string, tool: Tool): Tool {
  const kind = COORDINATE.has(name)
    ? ('coordinate' as const)
    : tool.annotations?.readOnlyHint
      ? ('read' as const)
      : ('edit' as const);
  const named = Boolean(tool.args && 'agent' in tool.args);
  return {
    ...tool,
    description: tool.description + AGENT_HINT,
    args: named ? tool.args : { ...tool.args, agent: vAgent },
    handler: async (ctx, args: Args, user) => {
      const log = createRequestLogger({ operation: name });
      const project = text(args.project);
      const started = appName(ctx, user)
        .then(app => {
          const step = {
            tool: name,
            kind,
            app,
            person: actorOf(user),
            ...asked(args),
          };
          log.set({ user: user.userId, project, step });
          return project
            ? ctx.runMutation(internal.model.steps.start, {
                userId: user.userId,
                project,
                step,
              })
            : undefined;
        })
        .catch((error: unknown) => {
          logFailure('step.start', { tool: name, project }, error);
          return undefined;
        });
      let problem: string | undefined;
      let result: unknown;
      try {
        result = await tool.handler(ctx, named ? args : without(args), user);
        log.set({ result: outcome(result) });
        return result;
      } catch (error) {
        problem = failure(error);
        if (error instanceof ConvexError) log.warn(problem);
        else log.error(error as Error);
        throw error;
      } finally {
        const id = await started;
        const event = log.emit();
        if (id) {
          await ctx.runMutation(internal.model.steps.finish, {
            id,
            level:
              problem === undefined
                ? 'info'
                : event?.level === 'error'
                  ? 'error'
                  : 'warn',
            failed: problem !== undefined,
            durationMs: Number(event?.durationMs ?? 0),
            ...(problem === undefined
              ? {}
              : { message: problem.slice(0, 2000) }),
            data: JSON.stringify(event ?? {}).slice(0, 4000),
            ...outcome(result),
          });
        }
      }
    },
  };
}

/** Each tool call as one evlog wide event, kept as a live step on its project. */
export function withSteps(tools: Record<string, Tool>) {
  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [name, logged(name, tool)]),
  );
}
