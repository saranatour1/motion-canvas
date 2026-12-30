import { getAuthUserId } from '@convex-dev/auth/server';
import {
  effectCatalog,
  findItem,
  setCaptions,
} from '@motion-canvas/editor-react/actions';
import {
  parseCues,
  parseSubtitles,
  toSrt,
  toVtt,
} from '@motion-canvas/editor-react/captions';
import {
  defaultItemTypes,
  describeItemTypes,
} from '@motion-canvas/editor-react/item-types';
import {
  type McpUser,
  McpServer,
  type ToolCtx,
  callToolResult,
  createTool,
} from '@convex-dev/mcp';
import { ConvexError, type PropertyValidators, v } from 'convex/values';
import { components, internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import { type ServedAction, served } from '../lib/actions';
import { INSTRUCTIONS, ITEM_CODE, itemTypesForAgents } from '../lib/agentGuide';
import { appOrigins } from '../lib/appUrl';
import { MAX_PART_LINKS } from '../lib/limits';
import { LINK_LIFETIME, isHash, keyFromSrc, r2 } from '../lib/media';
import { vItemDiff, vVia } from '../lib/changes';
import { vProblem } from '../lib/check';
import { PROJECT_SCENES } from '../lib/projects';
import { vRole } from '../lib/access';
import { sha256 } from '../lib/hash';
import { actorOf, shared } from '../lib/sharedTools';
import { soundInScene, unpackSound } from '../lib/sound';
import { appName, vAgent, withSteps } from '../lib/steps';
import { DEFAULT_FPS, findSource } from '../lib/transcribe';
import { vJob, vTranscribeArgs } from './captions';
import {
  vSetTranscriptArgs,
  vSetTranscriptResult,
  vTranscriptPage,
  vTranscriptTarget,
} from './transcripts';
import { vExportScale } from './exports';
import { vClip, vSuggestArgs } from './clips';
import { importFile, vImported } from './media';
import type { Begun } from './uploadParts';
import { vCanvas, vHandBackNote } from './reviews';
import { vMember, vReview, vStatus } from '../components/board/validators';
import { vSaveArgs, vSkill, vSkillSummary } from './skills';

const vUpload = v.object({
  upload: v.string(),
  src: v.string(),
  state: v.union(
    v.literal('uploading'),
    v.literal('finishing'),
    v.literal('stored'),
    v.literal('failed'),
  ),
  partSize: v.optional(v.number()),
  missing: v.optional(v.number()),
  links: v.optional(v.array(v.object({ part: v.number(), url: v.string() }))),
  error: v.optional(v.string()),
});

const vMediaFile = v.object({
  src: v.string(),
  name: v.union(v.string(), v.null()),
  type: v.string(),
  size: v.number(),
  uploadedAt: v.number(),
  transcribed: v.boolean(),
  link: v.optional(v.string()),
});

/** A name for a file an agent uploads in parts, whose hash it doesn't know. */
function randomHash() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/** The video's size when nobody has picked one: the project's own. */
const DEFAULT_VIDEO_SIZE = { width: 1920, height: 1080 };

// The editor as an MCP server, so people can work on their projects from
// Claude, ChatGPT or Cursor. They paste `<CONVEX_SITE_URL>/mcp` into their
// agent and approve it on the editor's `/connect` page. Each editor action is
// one tool, and every tool acts only for the user who approved the agent.

const tool = createTool<Id<'users'>>();

/** An item by its id or name, or a ConvexError the agent can act on. */
function itemFor(items: Parameters<typeof findItem>[0], ref: string) {
  try {
    return items[findItem(items, ref)];
  } catch (error) {
    throw new ConvexError((error as Error).message);
  }
}

/** How the edit tools name items, for their descriptions. */
const ITEM_HINT =
  " Name items by `id`: an item's id, or its name as get_project shows it, such as `Logo`; a name used by several items is refused.";

const vItem = v.object({
  id: v.string(),
  type: v.string(),
  name: v.string(),
  scene: v.string(),
  hidden: v.boolean(),
  group: v.optional(v.string()),
  values: v.record(v.string(), v.union(v.string(), v.number(), v.boolean())),
  clip: v.optional(v.object({ start: v.number(), end: v.number() })),
  keyframes: v.optional(v.number()),
  lines: v.optional(v.number()),
  code: v.optional(v.string()),
});

/**
 * An item as agents see it. A captions item's lines are left out of its
 * values, as they can be long; `lines` counts them, and export_subtitles
 * gives their text.
 */
const LONG_TEXT = 240;

const defaultsOf = new Map(
  defaultItemTypes.map(type => [
    type.type,
    type.defaults as Record<string, unknown>,
  ]),
);

const shorten = (text: string) =>
  text.length > LONG_TEXT
    ? `${text.slice(0, 60)}…[${text.length} chars]`
    : text;

function shortView(item: Parameters<typeof findItem>[0][number]) {
  const defaults = defaultsOf.get(item.type) ?? {};
  return {
    ...item,
    values: Object.fromEntries(
      Object.entries(item.values ?? {})
        .filter(([key, value]) => key === 'cues' || defaults[key] !== value)
        .map(([key, value]) => [
          key,
          typeof value === 'string' && key !== 'cues' ? shorten(value) : value,
        ]),
    ),
    ...(item.code ? { code: shorten(item.code) } : {}),
  };
}

function view(item: Parameters<typeof findItem>[0][number], full = true) {
  const shown = full ? item : shortView(item);
  const { cues, ...values } = (shown.values ?? {}) as Record<
    string,
    string | number | boolean
  >;
  const captions = item.type === 'captions';
  return {
    id: item.id,
    type: item.type,
    name: item.name,
    scene: item.scene,
    hidden: Boolean(item.hidden),
    ...(item.group ? { group: item.group } : {}),
    values: captions || cues === undefined ? values : { ...values, cues },
    ...(item.clip ? { clip: item.clip } : {}),
    ...(item.keyframes?.length ? { keyframes: item.keyframes.length } : {}),
    ...(captions ? { lines: parseCues(cues).length } : {}),
    ...(shown.code ? { code: shown.code } : {}),
  };
}

/** What an edit returns: the revision, and the items it changed or removed. */
const vEdited = {
  rev: v.number(),
  items: v.optional(v.array(vItem)),
  removed: v.optional(v.array(v.string())),
};

/** An edit's result as tools return it. */
function edited({
  rev,
  changed,
  removed,
}: {
  rev: number;
  changed: Parameters<typeof findItem>[0];
  removed: string[];
}) {
  return {
    rev,
    ...(changed.length
      ? { items: changed.map(item => view(item, false)) }
      : {}),
    ...(removed.length ? { removed } : {}),
  };
}

/** An editor action as a tool that changes the named project. */
function actionTool(
  { action, args: validators }: ServedAction<PropertyValidators>,
  destructive = false,
) {
  return tool({
    description: `${action.description} Changes the project named \`project\`.${ITEM_HINT} Returns the items as they are after the change, to check it did what you meant. Working on a shard? Pass its id as \`shard\`, and changes outside it are refused.`,
    args: {
      project: v.string(),
      agent: vAgent,
      shard: v.optional(v.id('jobs')),
      ...validators,
    },
    returns: v.object({ ...vEdited, ...vAsks }),
    annotations: {
      title: action.title,
      readOnlyHint: false,
      destructiveHint: destructive,
      idempotentHint: false,
      openWorldHint: false,
    },
    scope: 'projects:edit',
    handler: async (ctx, { project, agent, shard, ...args }, user) =>
      withAsks(
        ctx,
        user,
        project,
        viaFor(ctx, user, action.name)
          .then(via =>
            ctx.runMutation(internal.model.actions.runForUser, {
              userId: user.userId,
              project,
              name: action.name,
              args,
              ...(agent === undefined && shard ? {} : { by: agent ?? 'agent' }),
              ...(shard ? { shard } : {}),
              via,
            }),
          )
          .then(edited),
        shard,
      ),
  });
}

/**
 * The AI app a tool call comes through, by the name of its connection, and
 * the tool, so the activity log can say which app made each change.
 */
async function viaFor(ctx: ToolCtx, user: McpUser<Id<'users'>>, tool: string) {
  return { app: await appName(ctx, user), tool, person: actorOf(user) };
}

const vAsks = {
  asks: v.optional(
    v.array(
      v.object({
        id: v.string(),
        number: v.number(),
        task: v.string(),
        changesAsked: v.optional(v.boolean()),
      }),
    ),
  ),
};

async function asksFor(
  ctx: ToolCtx,
  user: McpUser<Id<'users'>>,
  project?: string,
) {
  return ctx.runQuery(internal.model.board.asksForUser, {
    userId: user.userId,
    agent: user.connectionId,
    project,
  });
}

async function agentMember(
  ctx: ToolCtx,
  user: McpUser<Id<'users'>>,
  agent?: string,
) {
  const app = await appName(ctx, user);
  return {
    kind: 'agent' as const,
    id: user.connectionId,
    name: agent ? `${app} · ${agent}` : app,
  };
}

async function withAsks<T extends object>(
  ctx: ToolCtx,
  user: McpUser<Id<'users'>>,
  project: string,
  result: T | Promise<T>,
  shard?: Id<'jobs'>,
) {
  if (shard) return result;
  const [done, asks] = await Promise.all([result, asksFor(ctx, user, project)]);
  return asks.length > 0 ? { ...done, asks } : done;
}

const brief = (project: string, group: string) =>
  `You are one of several agents editing the Motion Canvas project "${project}". Call claim_shard with project "${project}", group "${group}" and agent set to a short name for yourself, such as "subagent 2", and pass that same \`agent\` on every call you make. Do its task with the edit tools or apply_batch, passing its id as \`shard\`, then call finish_shard with a one-line report as soon as it is done. Claim again and repeat until claim_shard returns no shard.`;

const vWordRanges = v.array(v.object({ first: v.number(), last: v.number() }));

/** Any served action with its arguments, as one step of a batch. */
const vStep = v.union(
  ...Object.values(served).map(({ action, args }) =>
    v.object({ name: v.literal(action.name), args: v.object(args) }),
  ),
);

/** A shard, as the shard tools show it. */
const vShard = v.object({
  id: v.id('jobs'),
  group: v.string(),
  name: v.string(),
  task: v.string(),
  status: v.union(
    v.literal('open'),
    v.literal('claimed'),
    v.literal('done'),
    v.literal('failed'),
  ),
  scene: v.optional(v.string()),
  items: v.optional(v.array(v.string())),
  from: v.optional(v.number()),
  to: v.optional(v.number()),
  claimedBy: v.optional(v.string()),
  claimedAt: v.optional(v.number()),
  result: v.optional(v.string()),
  rev: v.optional(v.number()),
  ask: v.optional(v.boolean()),
});

const STEP_NAMES = Object.values(served)
  .map(({ action }) => action.name)
  .join(', ');

/** How long `apply_batch` waits for its batch before returning its job. */
const BATCH_WAIT = 15_000;

/** Where a comment or a place to look at is, as get_comments gives it. */
const vPlace = {
  id: v.string(),
  scene: v.string(),
  frame: v.number(),
  at: v.number(),
  to: v.optional(v.number()),
};

/** How long `get_frame` waits for an editor to draw the frame. */
const FRAME_WAIT = 30_000;

const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));

async function poll<T>(limit: number, check: () => Promise<T | undefined>) {
  for (
    let waited = 0, delay = 25;
    waited < limit;
    waited += delay, delay = Math.min(delay * 2, 250)
  ) {
    await sleep(delay);
    const result = await check();
    if (result !== undefined) return result;
  }
  return undefined;
}

/** The link that opens a project in the editor. */
function projectUrl(name: string) {
  const url = new URL('/editor', appOrigins()[0]);
  url.searchParams.set('project', name);
  return url.toString();
}

const editHints = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const TOKEN_CHECK_STEP = 60_000;

class CachedMcpServer extends McpServer<Id<'users'>> {
  public override async authenticate(
    ctx: ToolCtx,
    request: Request,
  ): Promise<McpUser<Id<'users'>> | null> {
    const match = request.headers
      .get('Authorization')
      ?.match(/^Bearer\s+(\S+)$/i);
    if (!match) return null;
    const info = await ctx.runQuery(this.component.tokens.verify, {
      hash: await sha256(match[1]),
      now: Math.ceil(Date.now() / TOKEN_CHECK_STEP) * TOKEN_CHECK_STEP,
    });
    if (!info || info.resource !== this.resource) return null;
    if (info.stale) {
      await ctx.runMutation(this.component.tokens.touch, {
        grantId: info.grantId,
      });
    }
    return {
      userId: info.userId as Id<'users'>,
      scopes: info.scopes,
      clientId: info.clientId,
      connectionId: info.grantId,
    };
  }
}

export const mcp: McpServer<Id<'users'>> = new CachedMcpServer(components.mcp, {
  name: 'motion-canvas',
  title: 'Motion Canvas',
  version: '1.0.0',
  instructions: INSTRUCTIONS,
  consentUrl: `${appOrigins()[0]}/connect`,
  // Agents that can only make HTTP requests would need a code-matching step
  // on the consent page. Off until that page has one.
  deviceFlow: false,
  scopes: {
    'projects:read': 'See your projects and what is in them',
    'projects:edit': 'Change your projects',
  },
  tools: shared(
    withSteps({
      list_projects: tool({
        description:
          "Lists the names of the user's projects, newest change first, then `shared`: projects other people opened to the user in a session, with the owner's name and whether the user can `edit` them or only `view`. Pass a shared project's `project` (it starts with `~`) to every tool as it is; drafts, shards and clips in it are shared with everyone in the session, and names in results come back shared too.",
        args: {},
        returns: v.object({
          projects: v.array(
            v.object({ name: v.string(), updatedAt: v.number() }),
          ),
          shared: v.array(
            v.object({
              project: v.string(),
              name: v.string(),
              owner: v.string(),
              role: vRole,
              updatedAt: v.number(),
            }),
          ),
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, _, user) => ({
          projects: await ctx.runQuery(internal.model.projects.listForUser, {
            userId: user.userId,
          }),
          shared: await ctx.runQuery(internal.model.sessions.joinedForUser, {
            userId: user.userId,
          }),
        }),
      }),
      create_project: tool({
        description:
          "Starts a new project for the user, empty or as a copy of the project named `from`, and returns its name and `url`, the link that opens it in the editor; give the person that link. Pass `size` ({width, height} in pixels, as set_video_size takes) to set the video's size too. Then build it with the other tools, passing its name as `project`. Names are at most 80 characters, without a ~, and a name that is taken is refused: list_projects shows the ones in use.",
        args: {
          project: v.string(),
          from: v.optional(v.string()),
          size: v.optional(v.object({ width: v.number(), height: v.number() })),
        },
        returns: v.object({ project: v.string(), url: v.string() }),
        annotations: {
          title: 'Start a project',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
        scope: 'projects:edit',
        handler: async (ctx, { project, from, size }, user) => {
          const name = await ctx.runMutation(
            internal.model.projects.createForUser,
            {
              userId: user.userId,
              name: project,
              ...(from === undefined ? {} : { from }),
              ...(size === undefined ? {} : { size }),
            },
          );
          return { project: name, url: projectUrl(name) };
        },
      }),
      set_video_size: tool({
        description:
          "Sets the video's size in pixels, which the editor, exports and get_frame use: 1920×1080 for landscape (YouTube, X), 1080×1920 for vertical (TikTok, Reels, Shorts), 1080×1350 for an Instagram portrait post, 1080×1080 for square. Sides are rounded to even numbers between 16 and 7680. Items keep their positions, so move them to fit the new shape after.",
        args: { project: v.string(), width: v.number(), height: v.number() },
        returns: v.object({ width: v.number(), height: v.number() }),
        annotations: {
          title: 'Set the video size',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        scope: 'projects:edit',
        handler: async (ctx, { project, width, height }, user) =>
          ctx.runMutation(internal.model.projects.setSizeForUser, {
            userId: user.userId,
            name: project,
            width,
            height,
          }),
      }),
      get_project: tool({
        description:
          "The video's size in pixels (`size`, set with set_video_size) and the items in one of the user's projects: their ids, types, names (the labels the person gives them), scenes, values and clips (in frames), and the project's scenes. `keyframes` is how many keyframes an item has; a captions item's `lines` is how many lines it has, read with export_subtitles. Pass `scene` for one scene's items, or `items` (ids or names) for just those. To stay small, `values` leaves out fields at their default (get_item_types lists the defaults), and long text such as html, css or code is cut to its start, marked `…[N chars]`, unless you name the items in `items` or pass `full: true`. Edits return their items the same short way. Returns no items for a project that doesn't exist yet.",
        args: {
          project: v.string(),
          scene: v.optional(v.string()),
          items: v.optional(v.array(v.string())),
          full: v.optional(v.boolean()),
        },
        returns: v.object({
          rev: v.number(),
          size: v.object({ width: v.number(), height: v.number() }),
          scenes: v.array(v.string()),
          items: v.array(vItem),
          ...vAsks,
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, { project, scene, items: wanted, full }, user) =>
          withAsks(
            ctx,
            user,
            project,
            ctx
              .runQuery(internal.model.projects.loadForUser, {
                userId: user.userId,
                name: project,
              })
              .then(stored => {
                const all = stored?.document.items ?? [];
                const picked = wanted
                  ? wanted.map(ref => itemFor(all, ref))
                  : all.filter(
                      item => scene === undefined || item.scene === scene,
                    );
                return {
                  rev: stored?.rev ?? 0,
                  size: stored?.size ?? DEFAULT_VIDEO_SIZE,
                  scenes: [
                    ...new Set([
                      ...PROJECT_SCENES,
                      ...all.map(item => item.scene),
                    ]),
                  ],
                  items: picked.map(item =>
                    view(item, Boolean(wanted || full)),
                  ),
                };
              }),
          ),
      }),
      get_item_types: tool({
        description:
          "The kinds of items you can add, and each one's fields: the keys `values` takes, each described as `Label: kind options min..max = default`. The kind is number, text, color, font, boolean, select (its options split by |) or item (another item's id). `transform` lists x, y, rotation, scale and opacity once; every type marked `transform: true` takes them too. Any item also takes the parameters of its effects, `fx.<effect>.<param>`, as list_effects shows them. Edits that set a field an item doesn't have, or a value that doesn't suit it, are refused. Also the scenes items can go in, `use`: how to use a type and the tools made for it, and `code`: how to script any item's motion. Pass `types` for just those. x and y count in pixels from the canvas's center, with y going down; the canvas is the project's size, which get_project returns (1920×1080 unless the person or set_video_size picked another).",
        args: { types: v.optional(v.array(v.string())) },
        returns: v.object({
          scenes: v.array(v.string()),
          code: v.string(),
          transform: v.record(v.string(), v.string()),
          types: v.array(
            v.object({
              type: v.string(),
              label: v.string(),
              transform: v.optional(v.boolean()),
              fields: v.record(v.string(), v.string()),
              use: v.optional(v.string()),
            }),
          ),
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (_ctx, { types }) => ({
          scenes: PROJECT_SCENES,
          code: ITEM_CODE,
          ...itemTypesForAgents(describeItemTypes(defaultItemTypes), types),
        }),
      }),
      add_item: actionTool(served.addItem),
      add_media: tool({
        description:
          "Adds an image, video, audio or font file to the user's media, and returns its `src`. Give `url`, a link straight to the file (not to a page showing it), or `data`, the file as base64 or a `data:` URL, with `type` such as image/png for plain base64; use `data` for an image you made. Files can be at most 20 MB; upload bigger ones, or a file on your own machine, with upload_media. To place it, call add_item with type `image`, `video` or `audio` and values {src}. The same file added twice is stored once.",
        args: {
          url: v.optional(v.string()),
          data: v.optional(v.string()),
          type: v.optional(v.string()),
          name: v.optional(v.string()),
        },
        returns: vImported,
        annotations: {
          title: 'Add media',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
        scope: 'projects:edit',
        handler: (ctx, args, user) =>
          importFile(ctx, { userId: user.userId, ...args }),
      }),
      upload_media: tool({
        description:
          "Uploads a file from your own machine to the user's media, up to 5 GB, such as a long recording; you need a shell that can run curl. Call it with the file's `size` in bytes and `type` such as video/mp4. It returns `upload`, the file's `src`, `partSize`, and `links`: put each part's bytes, from (part − 1) × partSize, partSize long (the last part is shorter), to its link, for example `tail -c +$(((part - 1) * partSize + 1)) file | head -c partSize | curl -sf -X PUT --data-binary @- 'link'`. Links work for an hour and come at most 50 at a time. Then call it again with the same `upload`, `size` and `type`: it gives links for the parts still missing, or, once every part is in, stores the file. Keep calling until `state` is stored, then place it with add_item and values {src}. An upload that stopped picks up where it was.",
        args: {
          size: v.number(),
          type: v.string(),
          name: v.optional(v.string()),
          upload: v.optional(v.string()),
        },
        returns: vUpload,
        annotations: {
          title: 'Upload media',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        scope: 'projects:edit',
        handler: async (ctx, { upload, ...file }, user) => {
          if (upload !== undefined && !isHash(upload)) {
            throw new ConvexError('Pass the `upload` upload_media gave.');
          }
          const owner = user.userId;
          const hash = upload ?? randomHash();
          const before =
            upload === undefined
              ? null
              : await ctx.runQuery(internal.model.uploads.stateForUser, {
                  owner,
                  hash,
                });
          const error =
            before?.state === 'failed' && before.error
              ? { error: before.error }
              : {};
          const begun: Begun = await ctx.runAction(
            internal.model.uploadParts.beginForUser,
            { owner, hash, ...file },
          );
          const base = { upload: hash, src: begun.src };
          if (begun.stored) return { ...base, state: 'stored' as const };
          if (!begun.finishing) {
            const count = Math.ceil(file.size / begun.partSize);
            const missing = Array.from(
              { length: count },
              (_, index) => index + 1,
            ).filter(part => !begun.uploaded.includes(part));
            if (missing.length > 0) {
              const links: { part: number; url: string }[] =
                await ctx.runAction(internal.model.uploadParts.partsForUser, {
                  owner,
                  hash,
                  parts: missing.slice(0, MAX_PART_LINKS),
                });
              return {
                ...base,
                ...error,
                state: 'uploading' as const,
                partSize: begun.partSize,
                missing: missing.length,
                links,
              };
            }
            await ctx.runMutation(internal.model.uploads.finishForUser, {
              owner,
              hash,
            });
          }
          const now = await ctx.runQuery(internal.model.uploads.stateForUser, {
            owner,
            hash,
          });
          if (now?.state === 'stored') {
            return { ...base, state: 'stored' as const };
          }
          if (now?.state === 'failed') {
            return {
              ...base,
              state: 'failed' as const,
              error: now.error ?? '',
            };
          }
          return { ...base, state: 'finishing' as const };
        },
      }),
      list_media: tool({
        description:
          "The files in the user's media, newest first, at most 200: each one's `src`, `name`, `type`, `size` in bytes, `uploadedAt`, and `transcribed` when it has a transcript (get_transcript). Pass `kind` (video, image, audio or font) for just those. Place one with add_item and values {src}, or look at a video before placing it with get_video_frames and its `src`. With `links: true`, each also has a `link` that downloads the file for a day, to read it with your own tools such as ffmpeg.",
        args: {
          kind: v.optional(
            v.union(
              v.literal('video'),
              v.literal('image'),
              v.literal('audio'),
              v.literal('font'),
            ),
          ),
          links: v.optional(v.boolean()),
        },
        returns: v.object({ files: v.array(vMediaFile) }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, { kind, links }, user) => {
          const files = await ctx.runQuery(internal.model.media.listForUser, {
            userId: user.userId,
            ...(kind === undefined ? {} : { kind: `${kind}/` }),
          });
          return {
            files: await Promise.all(
              files.map(
                async ({ src, name, type, size, uploadedAt, transcribed }) => {
                  const file = {
                    src,
                    name,
                    type,
                    size,
                    uploadedAt,
                    transcribed,
                  };
                  const key = keyFromSrc(src);
                  return links && key
                    ? {
                        ...file,
                        link: await r2.getUrl(key, {
                          expiresIn: LINK_LIFETIME,
                        }),
                      }
                    : file;
                },
              ),
            ),
          };
        },
      }),
      update_item: actionTool(served.updateItem),
      remove_item: actionTool(served.removeItem, true),
      set_clip: actionTool(served.setClip),
      trim_video: actionTool(served.trimVideo),
      split_clip: actionTool(served.splitClip),
      cut_range: actionTool(served.cutRange, true),
      ripple_delete: actionTool(served.rippleDelete, true),
      set_captions: actionTool(served.setCaptions),
      style_captions: actionTool(served.styleCaptions),
      write_script: actionTool(served.writeScript),
      get_actions: tool({
        description:
          'What each apply_batch step does and the arguments it takes, by name, such as recording.zoom or sketch.draw. Pass `names` for just those steps.',
        args: { names: v.optional(v.array(v.string())) },
        returns: v.array(
          v.object({
            name: v.string(),
            title: v.string(),
            description: v.string(),
          }),
        ),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (_ctx, { names }) =>
          Object.values(served)
            .map(({ action }) => action)
            .filter(action => !names || names.includes(action.name))
            .map(({ name, title, description }) => ({
              name,
              title,
              description,
            })),
      }),
      apply_batch: tool({
        description:
          `Applies many actions to a project as one change: one revision, which restore_checkpoint can undo whole. Build a whole scene this way, its items, animations, effects and keyframes in one call, rather than one tool call each. Each step is an action by name (${STEP_NAMES}) with the arguments get_actions lists for it. ` +
          "Items can be named by id or by name, and a step can name an item an earlier step added. The steps run in order and see each other's changes; if any fails, nothing changes. A batch applies right away, or waits in line behind other agents' batches on the same project, so agents working at once don't overwrite each other. Returns the new revision, or the job to check with get_job if it is still waiting after 15 s. Pass `expectedRev`, the `rev` you read the project at (get_project returns it), and the batch is refused if anyone changed an item it changes or removes since, so you never edit on top of changes you haven't seen: read get_changes and try again. Changes to other items don't refuse it, so agents working on different items at once don't hold each other up. Pass `dryRun: true` to check a batch without changing anything: it returns the project's revision and the items as they would be after it (`items`, `removed`), or the error it would fail with." +
          ' Working on a shard? Pass its id as `shard`, and a batch that goes outside it fails.',
        args: {
          project: v.string(),
          actions: v.array(vStep),
          agent: vAgent,
          shard: v.optional(v.id('jobs')),
          expectedRev: v.optional(v.number()),
          dryRun: v.optional(v.boolean()),
        },
        returns: v.object({
          rev: v.optional(v.number()),
          job: v.optional(v.id('jobs')),
          dryRun: v.optional(v.boolean()),
          items: v.optional(v.array(vItem)),
          removed: v.optional(v.array(v.string())),
          ...vAsks,
        }),
        annotations: { title: 'Apply a batch of edits', ...editHints },
        scope: 'projects:edit',
        handler: async (
          ctx,
          { project, actions, agent, shard, expectedRev, dryRun },
          user,
        ) => {
          if (dryRun) {
            const preview = await ctx.runQuery(
              internal.model.batches.previewForUser,
              {
                userId: user.userId,
                project,
                actions,
                ...(shard ? { shard } : {}),
                ...(expectedRev === undefined ? {} : { expectedRev }),
              },
            );
            return { dryRun: true, ...edited(preview) };
          }
          const applied = async () => {
            const { job, rev } = await ctx.runMutation(
              internal.model.batches.enqueueForUser,
              {
                userId: user.userId,
                project,
                actions,
                ...(agent === undefined && shard
                  ? {}
                  : { by: agent ?? 'agent' }),
                ...(shard ? { shard } : {}),
                ...(expectedRev === undefined ? {} : { expectedRev }),
                via: await viaFor(ctx, user, 'apply_batch'),
              },
            );
            if (rev !== undefined) return { rev };
            const done = await poll(BATCH_WAIT, async () => {
              const state = await ctx.runQuery(
                internal.model.batches.batchForUser,
                { userId: user.userId, id: job },
              );
              if (state?.status === 'failed') {
                throw new ConvexError(state.error ?? 'The batch failed.');
              }
              return state?.status === 'done' ? { rev: state.rev } : undefined;
            });
            return done ?? { job };
          };
          return withAsks(ctx, user, project, applied(), shard);
        },
      }),
      get_changes: tool({
        description:
          "What changed in a project after revision `since` (all kept changes when left out), oldest first: each change's revision, who made it (`editor` for the person, or the agent's name), when, and the ids of the items it touched, plus checkpoints. `rev` is the project's revision now; `oldest` is the oldest change still kept. Call it with your last `rev` to catch up on what others did.",
        args: {
          project: v.string(),
          since: v.optional(v.number()),
          limit: v.optional(v.number()),
        },
        returns: v.object({
          rev: v.number(),
          oldest: v.optional(v.number()),
          changes: v.array(
            v.object({
              rev: v.number(),
              by: v.string(),
              via: v.optional(vVia),
              at: v.number(),
              items: v.optional(v.array(v.string())),
              checkpoint: v.optional(v.string()),
            }),
          ),
          ...vAsks,
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, args, user) =>
          withAsks(
            ctx,
            user,
            args.project,
            ctx.runQuery(internal.model.history.changesForUser, {
              userId: user.userId,
              ...args,
            }),
          ),
      }),
      get_diff: tool({
        description:
          'What one change (a revision from get_changes) did to each item it touched: added, removed, or which fields changed (such as `clip` or `values.text`). `kept` is false when the change was too large to keep, and its items are then unknown. Pair it with restore_checkpoint and `rev` to go back to right after any change.',
        args: { project: v.string(), rev: v.number() },
        returns: v.object({
          rev: v.number(),
          kept: v.boolean(),
          items: v.array(vItemDiff),
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: (ctx, args, user) =>
          ctx.runQuery(internal.model.history.diffForUser, {
            userId: user.userId,
            ...args,
          }),
      }),
      create_checkpoint: tool({
        description:
          'Names the project as it is now, to go back to with restore_checkpoint. A checkpoint with the same name moves here. Only the latest 500 changes are kept, so go back before that many more.',
        args: { project: v.string(), name: v.string(), agent: vAgent },
        returns: v.object({ rev: v.number() }),
        annotations: { title: 'Create a checkpoint', ...editHints },
        scope: 'projects:edit',
        handler: (ctx, { agent, ...args }, user) =>
          ctx.runMutation(internal.model.history.checkpointForUser, {
            userId: user.userId,
            ...args,
            by: agent ?? 'agent',
          }),
      }),
      restore_checkpoint: tool({
        description:
          "Takes the project back to a checkpoint, by name, or to a revision (`rev`), undoing every change after it, including other agents' and the person's. Pass `only`, an agent's name as get_changes shows it in `by` (`editor` for the person), to undo just that agent's changes since then and keep everyone else's: `undone` lists the items put back, and `kept` the ones left as they are because someone else changed them too. Several agents working at once can each go back on their own work this way. It is itself a new change, so it can be undone the same way.",
        args: {
          project: v.string(),
          checkpoint: v.optional(v.string()),
          rev: v.optional(v.number()),
          only: v.optional(v.string()),
          agent: vAgent,
        },
        returns: v.object({
          rev: v.number(),
          undone: v.optional(v.array(v.string())),
          kept: v.optional(v.array(v.string())),
        }),
        annotations: {
          title: 'Restore a checkpoint',
          ...editHints,
          destructiveHint: true,
        },
        scope: 'projects:edit',
        handler: async (ctx, { agent, ...args }, user) =>
          ctx.runMutation(internal.model.history.restoreForUser, {
            userId: user.userId,
            ...args,
            by: agent ?? 'agent',
            via: await viaFor(ctx, user, 'restore_checkpoint'),
          }),
      }),
      suggest_clip: tool({
        description:
          "Suggests a clip cut from a project, such as a hook, a highlight, a teaser or a vertical cut of one long video, for the person to approve, reject or open and edit. It copies the project into a new project under it, applies `actions` to the copy as one change (the same steps apply_batch takes: clip.cut with ripple to keep only the moment, video.trim, captions.style, item.add for a title card, animation.add and so on), and returns the clip's `project` name and `url`. Nothing is made if a step fails. Keep editing it with the other tools by its name. Give a short `title`, and a `pitch` saying why the cut works: who it's for, where it would go, what it opens on. `kind` is one word such as hook, highlight, teaser, quote, recap or vertical; `size` asks for another canvas (1080×1080, 1080×1350 or 1080×1920) when the person opens it. Be creative and offer a few different takes rather than one safe one: find moments with export_subtitles (the words and their times, after transcribe_captions), get_sound (beats and loud parts), get_video_frames (what a recording shows) and get_frame (what the cut looks like); open on the strongest line, cut to the beat, try a cold open, a question hook or a quote card. Before suggesting more, call list_clips: what the person rejected, and their feedback, says what to do differently. You can only suggest; the person decides.",
        args: {
          ...vSuggestArgs,
          actions: v.optional(v.array(vStep)),
          agent: vAgent,
        },
        returns: v.object({
          project: v.string(),
          url: v.string(),
          rev: v.number(),
          items: v.optional(v.array(vItem)),
        }),
        annotations: { title: 'Suggest a clip', ...editHints },
        scope: 'projects:edit',
        handler: async (ctx, { agent, ...args }, user) => {
          const { project, rev, changed } = await ctx.runMutation(
            internal.model.clips.suggestForUser,
            {
              userId: user.userId,
              ...args,
              by: agent ?? 'agent',
              via: await viaFor(ctx, user, 'suggest_clip'),
            },
          );
          return {
            project,
            url: projectUrl(project),
            rev,
            ...(changed?.length
              ? { items: changed.map(item => view(item, false)) }
              : {}),
          };
        },
      }),
      list_clips: tool({
        description:
          "The clips suggested from a project, newest first: each one's `project` name (pass it to the other tools to read or edit it), title, pitch, kind, who suggested it, and `status`: pending (waiting for the person), approved or rejected, with the person's `feedback` when they gave some. `baseRev` is the project's revision the clip was cut from, and `rev` the project's revision now, so a clip with an older `baseRev` may miss later changes. Read it before suggesting more, so you don't repeat what was rejected.",
        args: { project: v.string() },
        returns: v.object({ rev: v.number(), clips: v.array(vClip) }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: (ctx, { project }, user) =>
          ctx.runQuery(internal.model.clips.listForUser, {
            userId: user.userId,
            project,
          }),
      }),
      list_skills: tool({
        description:
          "The person's skills: playbooks for kinds of video, such as a product demo, a podcast short or an explainer, that agents wrote and keep improving. Each has a `name`, a `description` of when to use it, its `version`, and the `change` its latest version made. Call it before you start a video, and read the one that fits with get_skill.",
        args: {},
        returns: v.object({ skills: v.array(vSkillSummary) }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, _, user) => ({
          skills: await ctx.runQuery(internal.model.skills.listForUser, {
            userId: user.userId,
          }),
        }),
      }),
      get_skill: tool({
        description:
          "A skill's playbook (`body`, in Markdown) and what each kept version changed and learned from, newest first. Follow it for the video, and keep its `version` for save_skill.",
        args: { name: v.string() },
        returns: vSkill,
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: (ctx, { name }, user) =>
          ctx.runQuery(internal.model.skills.getForUser, {
            userId: user.userId,
            name,
          }),
      }),
      save_skill: tool({
        description:
          "Writes a skill, so the next video of its kind starts better. After a video, and again after the person's feedback (get_comments, list_clips, what they changed by hand in get_changes), rewrite the skill you followed: keep what worked, fold in what the person asked for or fixed, and drop what they undid. Write the whole `body` as a playbook another agent can follow cold: the look (sizes, fonts, colors, effects), the structure and pacing, the tools and values that worked, and the mistakes to avoid. Keep it short and specific; merge lessons into the steps rather than piling them on the end. `change` says in a line what this version changed and why, such as `Captions one word at a time: the person rewrote them that way`. To rewrite a skill pass the `version` get_skill gave you; a skill that changed since is refused, so read it again. Leave `version` out to start a new skill, with a `name` such as podcast-shorts and a `description` of when to use it. `project` is the video it learned from. The person can read, edit and undo skills in the editor.",
        args: { ...vSaveArgs, agent: vAgent },
        returns: v.object({ name: v.string(), version: v.number() }),
        annotations: { title: 'Save a skill', ...editHints },
        scope: 'projects:edit',
        handler: async (ctx, { agent, ...args }, user) =>
          ctx.runMutation(internal.model.skills.saveForUser, {
            userId: user.userId,
            ...args,
            by: agent ?? 'agent',
            via: await viaFor(ctx, user, 'save_skill'),
          }),
      }),
      create_draft: tool({
        description:
          "Copies a project into a draft and returns the draft's project name, which every other tool takes as `project`. Work there without touching the project, then merge_draft or discard_draft.",
        args: { project: v.string(), draft: v.string() },
        returns: v.object({ project: v.string() }),
        annotations: { title: 'Create a draft', ...editHints },
        scope: 'projects:edit',
        handler: (ctx, args, user) =>
          ctx.runMutation(internal.model.history.draftForUser, {
            userId: user.userId,
            ...args,
          }),
      }),
      merge_draft: tool({
        description:
          "Applies a draft's changes to its project as one change, then deletes the draft. An item that changed in the project too since the draft was made takes the draft's version; their ids come back as `conflicts`.",
        args: { draft: v.string(), agent: vAgent },
        returns: v.object({
          project: v.string(),
          rev: v.number(),
          conflicts: v.array(v.string()),
        }),
        annotations: { title: 'Merge a draft', ...editHints },
        scope: 'projects:edit',
        handler: async (ctx, { draft, agent }, user) =>
          ctx.runMutation(internal.model.history.mergeDraftForUser, {
            userId: user.userId,
            draft,
            by: agent ?? 'agent',
            via: await viaFor(ctx, user, 'merge_draft'),
          }),
      }),
      discard_draft: tool({
        description: 'Deletes a draft without changing its project.',
        args: { draft: v.string() },
        returns: v.null(),
        annotations: {
          title: 'Discard a draft',
          ...editHints,
          destructiveHint: true,
        },
        scope: 'projects:edit',
        handler: (ctx, args, user) =>
          ctx.runMutation(internal.model.history.discardDraftForUser, {
            userId: user.userId,
            ...args,
          }),
      }),
      create_shards: tool({
        description:
          'Splits a job on a project into shards for other agents (subagents) to do at once, as a coordinator. Each shard has a `name`, a `task` saying what to do, and what it covers: a `scene`, and optionally its `items` by id; `from` and `to` (seconds of the scene) say which part of the scene the task is about. An agent working on a shard can only change items in its scene, and only its items when some are listed; items it adds are its own. Give the group a name and start one subagent for each shard (or fewer, as each claims the next when done) with `brief`, the instructions it returns. Then read the reports with list_shards. The person sees the group as a job and its shards as checkpoints in the Activity panel of the editor, ticked off as each is finished, so split even work you do alone into shards, name each in a few words, and finish each one as soon as it is done.',
        args: {
          project: v.string(),
          group: v.string(),
          shards: v.array(
            v.object({
              name: v.string(),
              task: v.string(),
              scene: v.optional(v.string()),
              items: v.optional(v.array(v.string())),
              from: v.optional(v.number()),
              to: v.optional(v.number()),
            }),
          ),
        },
        returns: v.object({
          shards: v.array(v.object({ id: v.id('jobs'), name: v.string() })),
          brief: v.string(),
        }),
        annotations: { title: 'Create shards', ...editHints },
        scope: 'projects:edit',
        handler: async (ctx, args, user) => ({
          shards: await ctx.runMutation(internal.model.shards.createForUser, {
            userId: user.userId,
            ...args,
          }),
          brief: brief(args.project, args.group),
        }),
      }),
      claim_shard: tool({
        description:
          'Takes the next open shard of a group for you, `agent` being your name, or gives back the one you already have. Returns its id, task and what it covers, or no shard when all are taken. Pass the id as `shard` to the edit tools and apply_batch, then call finish_shard. A shard whose agent makes no edit in it for 15 minutes opens again.',
        args: { project: v.string(), group: v.string(), agent: v.string() },
        returns: v.object({ shard: v.optional(vShard) }),
        annotations: { title: 'Claim a shard', ...editHints },
        scope: 'projects:edit',
        handler: async (ctx, args, user) => {
          const shard = await ctx.runMutation(
            internal.model.shards.claimForUser,
            { userId: user.userId, ...args },
          );
          return shard ? { shard } : {};
        },
      }),
      finish_shard: tool({
        description:
          "Finishes your shard with `result`, a short report for the coordinator of what you did, or why you couldn't with `failed: true`. The person sees it ticked off in the editor and can take the project back to how it was right then; `rev` in list_shards is that revision, for restore_checkpoint. Returns any `asks` the person is waiting on.",
        args: {
          shard: v.id('jobs'),
          result: v.string(),
          failed: v.optional(v.boolean()),
        },
        returns: v.object(vAsks),
        annotations: { title: 'Finish a shard', ...editHints },
        scope: 'projects:edit',
        handler: async (ctx, { shard, ...args }, user) => {
          const project = await ctx.runMutation(
            internal.model.shards.finishForUser,
            { userId: user.userId, id: shard, ...args },
          );
          const asks = await asksFor(ctx, user, project);
          return asks.length > 0 ? { asks } : {};
        },
      }),
      list_shards: tool({
        description:
          "A project's shards, or one group's, in the order they were made: each one's status (open, claimed, done or failed), who has it, their report and, once finished, the project's revision then (`rev`). The person can open a failed shard again from the editor.",
        args: { project: v.string(), group: v.optional(v.string()) },
        returns: v.object({ shards: v.array(vShard) }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, args, user) => ({
          shards: await ctx.runQuery(internal.model.shards.listForUser, {
            userId: user.userId,
            ...args,
          }),
        }),
      }),
      list_issues: tool({
        description:
          "The person's board: issues for their videos, newest first, each with its `number`, status (todo, in_progress, done, cancelled, failed), review (needed, reviewing, approved, changes), who it is assigned to, its `parent` for sub-issues, and the `draft` its changes wait in. Give `project` for one video's issues, or `id` for one issue with its sub-issues and history, which holds the reviewers' notes when they asked for changes.",
        args: { project: v.optional(v.string()), id: v.optional(v.string()) },
        returns: v.object({
          issues: v.array(v.any()),
          events: v.optional(v.array(v.any())),
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, { project, id }, user) => {
          if (id === undefined) {
            return {
              issues: await ctx.runQuery(internal.model.board.listForUser, {
                userId: user.userId,
                project,
              }),
            };
          }
          const found = await ctx.runQuery(internal.model.board.issueForUser, {
            userId: user.userId,
            id,
            project,
          });
          return {
            issues: [found.issue, ...found.children],
            events: found.events,
          };
        },
      }),
      save_issues: tool({
        description:
          "Adds issues to the person's board, or changes them, many at once. An entry with `id` changes that issue; one without adds it and needs a `title`. `project` puts them on a video. Set `status`, `assignee` ({kind: 'agent'} for any agent, or a person or agent from list_issues), `parent` (an issue id) to make a sub-issue, `result` for a one-line report, `review` needed when the person should check it, and `note` to leave a comment. Put a draft's name in `draft` so approving the review merges it into the video.",
        args: {
          project: v.optional(v.string()),
          agent: vAgent,
          issues: v.array(
            v.object({
              id: v.optional(v.string()),
              title: v.optional(v.string()),
              notes: v.optional(v.union(v.string(), v.null())),
              status: v.optional(vStatus),
              review: v.optional(v.union(vReview, v.null())),
              draft: v.optional(v.union(v.string(), v.null())),
              parent: v.optional(v.union(v.string(), v.null())),
              assignee: v.optional(v.union(vMember, v.null())),
              result: v.optional(v.string()),
              note: v.optional(v.string()),
            }),
          ),
        },
        returns: v.object({
          created: v.array(v.object({ id: v.string(), number: v.number() })),
          updated: v.array(v.any()),
          ...vAsks,
        }),
        annotations: { title: 'Save issues', ...editHints },
        scope: 'projects:edit',
        handler: async (ctx, { project, agent, issues }, user) => {
          const saved = await ctx.runMutation(
            internal.model.board.saveForUser,
            {
              userId: user.userId,
              person: actorOf(user),
              agent: await agentMember(ctx, user, agent),
              project,
              issues,
            },
          );
          const asks = await asksFor(ctx, user, project);
          return asks.length > 0 ? { ...saved, asks } : saved;
        },
      }),
      get_sound: tool({
        description:
          "What the editor heard in a video item's sound (`item` is its id or name), for timing animations to it: `bpm` (0 when there is no steady beat), `beats` on that tempo, and `onsets` where notes, hits or words start, all in seconds of the item's scene and only for the part it plays. Pass the beats as `times` to animate to move on the music. With `levels: true`, also how loud it is, from 0 to 1, `rate` times a second from `levelsFrom`. The editor listens to each uploaded video once it's open in a browser. Pass `fps`, the project's frame rate, when it isn't 60.",
        args: {
          project: v.string(),
          item: v.string(),
          levels: v.optional(v.boolean()),
          fps: v.optional(v.number()),
        },
        returns: v.object({
          bpm: v.number(),
          beats: v.array(v.number()),
          onsets: v.array(v.number()),
          levels: v.optional(v.array(v.number())),
          levelsFrom: v.optional(v.number()),
          rate: v.optional(v.number()),
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, { project, item, levels, fps }, user) => {
          const stored = await ctx.runQuery(
            internal.model.projects.loadForUser,
            {
              userId: user.userId,
              name: project,
            },
          );
          if (!stored) {
            throw new ConvexError(`There is no project named ${project}.`);
          }
          const source = findSource(stored.document, item, fps ?? DEFAULT_FPS);
          if (typeof source === 'string') throw new ConvexError(source);
          if (!('key' in source.file)) {
            throw new ConvexError(
              'Only uploaded videos have their sound analyzed. Upload the file in the editor.',
            );
          }
          const found = await ctx.runQuery(internal.model.media.soundForUser, {
            userId: user.userId,
            key: source.file.key,
          });
          if (!found) {
            throw new ConvexError(
              "The video's file isn't one of your uploads.",
            );
          }
          if (!found.sound) {
            throw new ConvexError(
              "The editor hasn't listened to this video yet. Ask the person to open the project in the editor; it takes a few seconds.",
            );
          }
          return soundInScene(
            unpackSound(found.sound),
            source,
            levels ?? false,
          );
        },
      }),
      list_effects: tool({
        description:
          "The effects set_effect can put on an item, by group (Color, Blur & shadow, Reveal, Transform, Distort, Stylize, Generate): each one's id, what it does, and its parameters with their type, default and range. Sizes are in pixels of the item; colors are hex, such as #ff8800 or #00000080. Pass `group` to list one group.",
        args: { group: v.optional(v.string()) },
        returns: v.object({
          effects: v.array(
            v.object({
              id: v.string(),
              label: v.string(),
              group: v.string(),
              description: v.string(),
              params: v.array(
                v.object({
                  key: v.string(),
                  type: v.string(),
                  default: v.union(v.string(), v.number()),
                  min: v.optional(v.number()),
                  max: v.optional(v.number()),
                  options: v.optional(v.array(v.string())),
                }),
              ),
            }),
          ),
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (_ctx, { group }) => ({
          effects: effectCatalog().filter(
            effect =>
              !group || effect.group.toLowerCase() === group.toLowerCase(),
          ),
        }),
      }),
      set_effect: actionTool(served.setEffect),
      remove_background: tool({
        description:
          `Takes the background out from behind an image or a video item, so only its subject shows over what is behind it. You decide how, as well as you can: look at the item first with get_frame. For a plain backdrop or a green screen, pass \`color\`, the background's hex color, and it is keyed out with the colorKey effect; tune \`tolerance\` (0 to 1.8, default 0.3: higher takes in more shades) and \`softness\` (0 to 1, default 0.1: a softer edge), and check the result with get_frame. For anything else, such as a person in a room, make a cutout yourself from the item's file (its \`src\`; a path such as \`/api/media/…\` is on the editor at ${appOrigins()[0]}): the same picture with a transparent background (with a segmentation model if you can run code, or any tool you have), and pass it as \`url\`, a link straight to the file, or \`data\`, base64 or a \`data:\` URL with \`type\` such as image/png; or as \`cutout\`, the \`src\` add_media returned. Use a PNG or WebP for an image; for a video, a WebM with an alpha channel, the same length and timing as the original. The cutout takes the place of the item's file and the original is kept, so \`restore: true\` puts the background back, whichever way it was removed. Changes the project named \`project\`.` +
          ITEM_HINT +
          ' Returns the item as it is after the change.',
        args: {
          project: v.string(),
          id: v.string(),
          url: v.optional(v.string()),
          data: v.optional(v.string()),
          type: v.optional(v.string()),
          cutout: v.optional(v.string()),
          color: v.optional(v.string()),
          tolerance: v.optional(v.number()),
          softness: v.optional(v.number()),
          restore: v.optional(v.boolean()),
          agent: vAgent,
          shard: v.optional(v.id('jobs')),
        },
        returns: v.object(vEdited),
        annotations: { title: 'Remove background', ...editHints },
        scope: 'projects:edit',
        handler: async (
          ctx,
          { project, url, data, type, cutout, agent, shard, ...args },
          user,
        ) => {
          if (url !== undefined || data !== undefined) {
            if (cutout !== undefined) {
              throw new ConvexError(
                'Give the cutout once: as `url`, `data` or `cutout`.',
              );
            }
            const file = await importFile(ctx, {
              userId: user.userId,
              ...(url === undefined ? {} : { url }),
              ...(data === undefined ? {} : { data }),
              ...(type === undefined ? {} : { type }),
            });
            if (!/^(image|video)\//.test(file.type)) {
              throw new ConvexError(
                `The cutout is ${file.type}; give an image or a video with a transparent background.`,
              );
            }
            cutout = file.src;
          }
          return edited(
            await ctx.runMutation(internal.model.actions.runForUser, {
              userId: user.userId,
              project,
              name: served.removeBackground.action.name,
              args: { ...args, ...(cutout === undefined ? {} : { cutout }) },
              ...(agent === undefined && shard ? {} : { by: agent ?? 'agent' }),
              ...(shard ? { shard } : {}),
              via: await viaFor(ctx, user, 'remove_background'),
            }),
          );
        },
      }),
      set_keyframes: actionTool(served.setKeyframes),
      animate: actionTool(served.animate),
      add_diagram: actionTool(served.addDiagram),
      get_comments: tool({
        description:
          "The person's comments on a project's timeline (`comments`: what they want changed, where), and what an agent last handed back that they haven't watched yet (`toLookAt`). Each has its item `id`, its `scene`, and where it is in frames and seconds from the start of the scene. Do each comment, then take it away with remove_item, or as an `item.remove` step in the apply_batch that does the fix, so one change holds both. Leave a comment you couldn't do and say why when you hand back. Pass `fps` when the project isn't 60.",
        args: {
          project: v.string(),
          scene: v.optional(v.string()),
          fps: v.optional(v.number()),
        },
        returns: v.object({
          comments: v.array(
            v.object({
              ...vPlace,
              text: v.string(),
              from: v.optional(v.string()),
            }),
          ),
          toLookAt: v.array(
            v.object({
              ...vPlace,
              name: v.string(),
              note: v.optional(v.string()),
              question: v.optional(v.boolean()),
            }),
          ),
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, { project, scene, fps = DEFAULT_FPS }, user) => {
          const stored = await ctx.runQuery(
            internal.model.projects.loadForUser,
            {
              userId: user.userId,
              name: project,
            },
          );
          const notes = (stored?.document.items ?? []).filter(
            item =>
              (item.type === 'comment' || item.type === 'review') &&
              (scene === undefined || item.scene === scene),
          );
          const place = (item: (typeof notes)[number]) => {
            const start = item.clip?.start ?? 0;
            return {
              id: item.id,
              scene: item.scene,
              frame: start,
              at: start / fps,
              ...(item.clip ? { to: item.clip.end / fps } : {}),
            };
          };
          const byTime = (a: { at: number }, b: { at: number }) => a.at - b.at;
          return {
            comments: notes
              .filter(item => item.type === 'comment')
              .map(item => ({
                ...place(item),
                text: String(item.values?.text ?? ''),
                ...(item.values?.author
                  ? { from: String(item.values.author) }
                  : {}),
              }))
              .sort(byTime),
            toLookAt: notes
              .filter(item => item.type === 'review')
              .map(item => ({
                ...place(item),
                name: String(item.values?.name ?? ''),
                ...(item.values?.note
                  ? { note: String(item.values.note) }
                  : {}),
                ...(item.values?.question ? { question: true } : {}),
              }))
              .sort(byTime),
          };
        },
      }),
      check_project: tool({
        description:
          "Checks a project for what the person would otherwise catch in review, from its items: items entirely off the canvas, clips shorter than a frame, images and videos with no file or one no longer in the media library, empty text, keyframes outside their item's clip, connectors to items that are gone, and the person's comments still open. Run it before hand_back, which refuses while it finds problems. `canvas` is the video's size, 1920×1080 when left out. For what only the picture shows, look with get_frame.",
        args: { project: v.string(), canvas: v.optional(vCanvas) },
        returns: v.object({ problems: v.array(vProblem) }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: (ctx, args, user) =>
          ctx.runQuery(internal.model.reviews.checkForUser, {
            userId: user.userId,
            ...args,
          }),
      }),
      hand_back: tool({
        description:
          "When you finish a round of edits, hand back the 2 to 5 places the person should watch first: a stretch that stands for a sweeping change, the new shot, the thing you weren't sure about. Each has `at` (and optionally `to`) in seconds from the start of its `scene`, a `name` of at most 40 characters saying what's there, an optional `note` of at most 80 for the trade-off or what to listen for, and `question: true` when you want their answer, which they leave as a comment. The editor plays them one after another. This replaces what was handed back before; pass an empty list to take it back. Put the detail in your message, not here. It runs check_project first and refuses while it finds problems: fix them, or pass the ids of ones that are fine as they are in `accept` and say why in your message. Pass `canvas` when the video isn't 1920×1080.",
        args: {
          project: v.string(),
          notes: v.array(vHandBackNote),
          fps: v.optional(v.number()),
          agent: vAgent,
          accept: v.optional(v.array(v.string())),
          canvas: v.optional(vCanvas),
        },
        returns: v.object({ rev: v.number(), count: v.number() }),
        annotations: { title: 'Hand back for review', ...editHints },
        scope: 'projects:edit',
        handler: async (
          ctx,
          { project, notes, fps, agent, accept, canvas },
          user,
        ) =>
          ctx.runMutation(internal.model.reviews.handBackForUser, {
            userId: user.userId,
            project,
            notes,
            ...(accept === undefined ? {} : { accept }),
            ...(canvas === undefined ? {} : { canvas }),
            ...(fps === undefined ? {} : { fps }),
            by: agent ?? 'agent',
            via: await viaFor(ctx, user, 'hand_back'),
          }),
      }),
      get_video_frames: tool({
        description:
          "Shows you frames of a video item's own file (`item` is its id or name in `project`), or of a video in the user's media not placed yet (`src` from list_media, its times then being seconds of the file), with no editor open, to see what a long recording shows and find its moments. Leave out `times` for an overview: `count` frames (12 at most, 12 by default) spread from `from` to `to`, seconds of the item's scene, the whole part the item plays when left out; each is the nearest keyframe before its time, so it can be a few seconds early. Pass `times`, up to 12 seconds of the scene, to see exactly those frames. Each picture is followed by the second of the scene it shows. `width` is in pixels, 480 by default. Read the words with export_subtitles after transcribe_captions, skim with an overview, then look closer with `times`. Pass `fps`, the project's frame rate, when it isn't 60.",
        args: {
          project: v.optional(v.string()),
          item: v.optional(v.string()),
          src: v.optional(v.string()),
          times: v.optional(v.array(v.number())),
          from: v.optional(v.number()),
          to: v.optional(v.number()),
          count: v.optional(v.number()),
          width: v.optional(v.number()),
          fps: v.optional(v.number()),
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, { fps, ...args }, user) => {
          const frames = await ctx.runAction(
            internal.model.videoFrames.framesForUser,
            { userId: user.userId, fps: fps ?? DEFAULT_FPS, ...args },
          );
          return callToolResult({
            content: frames.flatMap(({ data, mimeType, at }) => [
              { type: 'image' as const, data, mimeType },
              { type: 'text' as const, text: `${at} s` },
            ]),
          });
        },
      }),
      get_frame: tool({
        description:
          "Shows you one frame of a project as a picture, drawn by the editor exactly as the video will look, so you can check your work: text that runs off the canvas, an item hidden behind another, colors that clash. `frame` counts from the start of `scene` (the first scene when left out); `width` is in pixels, 960 by default. The person needs the editor open in a browser (any project), since that is where frames are drawn; if none is open, ask them to open it and try again. Pass `item` (an image or a video item, by id or name) to see that item's whole picture instead, uncropped, at `frame` of its scene, with a grid every 5% (labelled every 10%) in percent from its top left and its crop now outlined in yellow: read the part to keep, such as each speaker's camera for the `speakers` of the recording.vertical step or a crop, straight off the grid, and the file's `aspect` from the note under it.",
        args: {
          project: v.string(),
          scene: v.optional(v.string()),
          frame: v.optional(v.number()),
          width: v.optional(v.number()),
          item: v.optional(v.string()),
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, { project, scene, frame, width, item }, user) => {
          const job = await ctx.runMutation(
            internal.model.frames.requestForUser,
            {
              userId: user.userId,
              project,
              ...(scene === undefined ? {} : { scene }),
              ...(item === undefined ? {} : { item }),
              frame: frame ?? 0,
              width: width ?? 960,
            },
          );
          const drawn = await poll(FRAME_WAIT, async () => {
            const result = await ctx.runQuery(
              internal.model.frames.resultForUser,
              { userId: user.userId, id: job },
            );
            if (result?.status === 'failed') {
              throw new ConvexError(
                result.error ?? 'The editor couldn’t draw the frame.',
              );
            }
            return result?.status === 'done' && result.image
              ? { image: result.image, note: result.note }
              : undefined;
          });
          if (drawn) {
            await ctx.runMutation(internal.model.frames.closeForUser, {
              userId: user.userId,
              id: job,
            });
            const [head, data] = drawn.image.split(',', 2);
            const mimeType = head.slice('data:'.length, head.indexOf(';'));
            return callToolResult({
              content: [
                { type: 'image', data, mimeType },
                {
                  type: 'text',
                  text:
                    drawn.note ??
                    `Frame ${frame ?? 0} of ${scene ?? 'the first scene'} in ${project}.`,
                },
              ],
            });
          }
          const message =
            'No editor answered. Frames are drawn by the editor, so ask the person to open it in a browser, then try again.';
          await ctx.runMutation(internal.model.frames.closeForUser, {
            userId: user.userId,
            id: job,
            error: message,
          });
          throw new ConvexError(message);
        },
      }),
      export_video: tool({
        description:
          "Renders a project to an MP4, with its sound, exactly as the editor's Export does, and stores it in the person's media library. Returns a job id: call get_job with it until its status is done or failed; a done export has `url`, a link to download the video that you can give the person, and `progress` from 0 to 1 while it renders. It renders in an editor the person has open in a browser (any project, even in a background tab), so if it stays at no progress, ask them to open the editor. Rendering takes a few times as long as the video plays. `scale` 0.5 renders it at half the video's size.",
        args: { project: v.string(), scale: v.optional(vExportScale) },
        returns: v.object({ job: v.id('jobs') }),
        annotations: {
          title: 'Export the video',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
        scope: 'projects:edit',
        handler: async (ctx, { project, scale }, user) => ({
          job: await ctx.runMutation(internal.model.exports.requestForUser, {
            userId: user.userId,
            project,
            ...(scale === undefined ? {} : { scale }),
          }),
        }),
      }),
      get_keyframes: tool({
        description:
          "An item's keyframes, earliest first: each one's id, its time in seconds and frame in its scene, the fields it sets, and its easing. `id` is the item's id or name. Pass `fps`, the project's frame rate, when it isn't 60.",
        args: {
          project: v.string(),
          id: v.string(),
          fps: v.optional(v.number()),
        },
        returns: v.object({
          keyframes: v.array(
            v.object({
              id: v.string(),
              time: v.number(),
              frame: v.number(),
              values: v.record(
                v.string(),
                v.union(v.string(), v.number(), v.boolean()),
              ),
              easing: v.string(),
            }),
          ),
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, { project, id, fps }, user) => {
          const stored = await ctx.runQuery(
            internal.model.projects.loadForUser,
            {
              userId: user.userId,
              name: project,
            },
          );
          const item = itemFor(stored?.document.items ?? [], id);
          const rate = fps ?? 60;
          return {
            keyframes: [...(item.keyframes ?? [])]
              .sort((a, b) => a.frame - b.frame)
              .map(keyframe => ({
                id: keyframe.id,
                time: keyframe.frame / rate,
                frame: keyframe.frame,
                values: keyframe.values,
                easing: keyframe.easing,
              })),
          };
        },
      }),
      transcribe_captions: tool({
        description:
          "Starts transcribing the sound of a video or audio item into captions, and returns a job id. Call get_job with it until its status is done or failed; it usually takes under a minute. The lines are written to the video's scene: to its first captions item, which is added when the scene has none, or to the captions item `into`. Only the part of the video the item plays is transcribed, timed to where it plays. Long videos are transcribed in pieces side by side, up to 3 hours of sound, so an hour takes a few minutes. When the file already has a transcript (set_transcript) covering the part, it is used instead, for free and at once. It leaves out most filler words such as um; to keep them, transcribe the file yourself and send it with set_transcript. `language` is an ISO-639-1 code such as `en`; it is detected when left out. Pass `fps`, the project's frame rate, when it isn't 60.",
        args: vTranscribeArgs,
        returns: v.object({ job: v.id('jobs') }),
        annotations: {
          title: 'Transcribe captions',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: true,
        },
        scope: 'projects:edit',
        handler: async (ctx, args, user) => ({
          job: await ctx.runMutation(
            internal.model.captions.transcribeForUser,
            {
              userId: user.userId,
              ...args,
            },
          ),
        }),
      }),
      get_job: tool({
        description:
          "A job's status: running, done or failed. A done transcription names the captions item it wrote, a done export has the `url` of its video, and a failed one says why. `cost` is what it cost, in US dollars.",
        args: { job: v.id('jobs') },
        returns: v.object({ job: v.union(vJob, v.null()) }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, { job }, user) => ({
          job: await ctx.runQuery(internal.model.captions.jobForUser, {
            userId: user.userId,
            id: job,
          }),
        }),
      }),
      import_subtitles: tool({
        description:
          "Replaces a captions item's lines with ones read from SubRip (.srt) or WebVTT (.vtt) text. Give `id` for a captions item, or `scene` for that scene's first captions item, which is added when the scene has none. Times in the file count from the start of the scene.",
        args: {
          project: v.string(),
          text: v.string(),
          id: v.optional(v.string()),
          scene: v.optional(v.string()),
        },
        returns: v.object({ rev: v.number(), lines: v.number() }),
        annotations: {
          title: 'Import subtitles',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        scope: 'projects:edit',
        handler: async (ctx, { project, text, id, scene }, user) => {
          const cues = parseSubtitles(text);
          if (cues.length === 0) {
            throw new ConvexError('No subtitle lines were found in the text.');
          }
          const { rev } = await ctx.runMutation(
            internal.model.actions.runForUser,
            {
              userId: user.userId,
              project,
              name: setCaptions.name,
              args: {
                ...(id === undefined ? {} : { id }),
                ...(scene === undefined ? {} : { scene }),
                cues,
              },
            },
          );
          return { rev, lines: cues.length };
        },
      }),
      export_subtitles: tool({
        description:
          "A captions item's lines as SubRip (.srt) or WebVTT (.vtt) text, with times from the start of its scene. `id` is the item's id or name. For each word's time, use get_transcript.",
        args: {
          project: v.string(),
          id: v.string(),
          format: v.optional(v.union(v.literal('srt'), v.literal('vtt'))),
        },
        returns: v.object({ text: v.string() }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, { project, id, format }, user) => {
          const stored = await ctx.runQuery(
            internal.model.projects.loadForUser,
            {
              userId: user.userId,
              name: project,
            },
          );
          const item = itemFor(stored?.document.items ?? [], id);
          if (item.type !== 'captions') {
            throw new ConvexError(`${item.name} isn't a captions item.`);
          }
          const cues = parseCues(item.values?.cues);
          return { text: format === 'vtt' ? toVtt(cues) : toSrt(cues) };
        },
      }),
      set_transcript: tool({
        description:
          "Keeps what is said in a video or audio file, word by word, from your own speech-to-text tool. Download the file with list_media and `links: true`, transcribe it on your machine with word timestamps, keeping filler words such as um and uh (for example faster-whisper or whisperX with word_timestamps and an initial prompt full of fillers, or a verbatim model), and send every word with its `start` and `end` in seconds of the file, not of a scene. Mark fillers with `filler: true` and speakers with `speaker` (0, 1, ...) when your tool tells them. Name the file by `src` from list_media, or by `project` and the video or audio `item` playing it. `lines` is the index of the first word of each caption line; left out, lines break at pauses and sentence ends. The transcript is kept with the file, so every project using it can read it with get_transcript, and transcribe_captions uses it for free. With `project` and `item`, it also writes caption lines for every part of the file playing in that item's scene, replacing the scene's first captions item, unless `captions: false`. A long file can be sent in parts: pass `append: true` with each part after the first, its words starting after the last one sent and its `lines` counted from its own first word. Sending without `append` replaces the transcript. `language` is an ISO-639-1 code; `tool` names what transcribed it. Pass `fps`, the project's frame rate, when it isn't 60.",
        args: vSetTranscriptArgs,
        returns: vSetTranscriptResult,
        annotations: {
          title: 'Set transcript',
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
        scope: 'projects:edit',
        handler: (ctx, args, user) =>
          ctx.runMutation(internal.model.transcripts.setForUser, {
            userId: user.userId,
            ...args,
          }),
      }),
      get_transcript: tool({
        description:
          "What is said in a video or audio file, word by word: each word's `index`, `start` and `end` in seconds of the file, `text`, and `filler` and `speaker` when known. Name the file by `src` from list_media, or by `project` and an `item` playing it; with an item, each word also has `sceneStart` and `sceneEnd`, where it plays in the item's scene counting every part of the file there, or `cut: true` when no part plays it. `lines` are the indexes of words that start caption lines. With an item, `suggestions` are the cuts the Transcript tab suggests on this page: fillers, long pauses, lines said again and your own from suggest_cuts, each with a `key`, `kind`, `reason`, the seconds of the file `from` and `to`, and the words `first` to `last` (a pause has `last` before `first`). Words come `limit` at a time (1000 by default, 5000 at most) from `offset`; `next` is the offset of the next page. `by` is agent (set_transcript) or editor (transcribe_captions, which leaves out most fillers), and `from` and `to` are the seconds of the file it covers. Pass `fps`, the project's frame rate, when it isn't 60.",
        args: {
          ...vTranscriptTarget,
          offset: v.optional(v.number()),
          limit: v.optional(v.number()),
        },
        returns: vTranscriptPage,
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async (ctx, args, user) => {
          const page = await ctx.runQuery(
            internal.model.transcripts.getForUser,
            {
              userId: user.userId,
              ...args,
            },
          );
          if (!page) {
            throw new ConvexError(
              'The file has no transcript yet. Transcribe it and send it with set_transcript, or use transcribe_captions.',
            );
          }
          return page;
        },
      }),
      edit_transcript: tool({
        description: `Cuts words out of a video or audio \`item\`, or puts cut words back, by their indexes from get_transcript: each of \`cut\` and \`restore\` is a list of word ranges from \`first\` to \`last\`. Cuts fall in the pauses around the words and ripple, as cut_range does, so later clips, keyframes and caption lines move back; restoring opens time again. Cut only when the person asked for it; otherwise suggest_cuts and let them decide.${ITEM_HINT} Working on a shard? Pass its id as \`shard\`.`,
        args: {
          project: v.string(),
          item: v.string(),
          cut: v.optional(vWordRanges),
          restore: v.optional(vWordRanges),
          agent: vAgent,
          shard: v.optional(v.id('jobs')),
        },
        returns: v.object({ ...vEdited, ...vAsks }),
        annotations: {
          title: 'Cut or restore words',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
        },
        scope: 'projects:edit',
        handler: async (
          ctx,
          { project, item, cut = [], restore = [], agent, shard },
          user,
        ) => {
          if (cut.length === 0 && restore.length === 0) {
            throw new ConvexError('Pass word ranges to `cut` or `restore`.');
          }
          const spans = (ranges: typeof cut) =>
            ranges.length
              ? ctx.runQuery(internal.model.transcripts.spansForUser, {
                  userId: user.userId,
                  project,
                  item,
                  ranges,
                })
              : Promise.resolve([]);
          const [cuts, restores] = await Promise.all([
            spans(cut),
            spans(restore),
          ]);
          const steps = [
            ...(cuts.length
              ? [
                  {
                    name: served.cutWords.action.name,
                    args: {
                      item,
                      ranges: cuts.map(({ from, to }) => ({ from, to })),
                    },
                  },
                ]
              : []),
            ...[...restores]
              .sort((a, b) => b.from - a.from)
              .map(span => ({
                name: served.restoreWords.action.name,
                args: { item, ...span },
              })),
          ];
          const via = await viaFor(ctx, user, 'edit_transcript');
          const run = (step: (typeof steps)[number]) =>
            ctx.runMutation(internal.model.actions.runForUser, {
              userId: user.userId,
              project,
              ...step,
              ...(agent === undefined && shard ? {} : { by: agent ?? 'agent' }),
              ...(shard ? { shard } : {}),
              via,
            });
          let result = await run(steps[0]);
          for (const step of steps.slice(1)) result = await run(step);
          return withAsks(ctx, user, project, edited(result), shard);
        },
      }),
      suggest_cuts: actionTool(served.suggestCuts),
    }),
  ),
});

/** For the consent page and the editor's "Connected agents" settings. */
export const mcpApi = mcp.api({
  // Convex Auth checks the session with `runQuery`, which every function
  // these run in has, though the type only promises `auth`.
  getUserId: ctx => getAuthUserId(ctx as Parameters<typeof getAuthUserId>[0]),
});

/** Makes an API key for a user. Internal: only deploy keys can call it. */
export const { createApiKeyForUser } = mcp.internalApi();
