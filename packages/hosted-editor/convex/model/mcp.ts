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
import { type ServedAction, served, staleMessage } from '../lib/actions';
import { appOrigins } from '../lib/appUrl';
import { vItemDiff, vVia } from '../lib/changes';
import { vProblem } from '../lib/check';
import { PROJECT_SCENES } from '../lib/projects';
import { vRole } from '../lib/access';
import { ASKS } from '../lib/shards';
import { actorOf, shared } from '../lib/sharedTools';
import { soundInScene, unpackSound } from '../lib/sound';
import { appName, withSteps } from '../lib/steps';
import { DEFAULT_FPS, findSource } from '../lib/transcribe';
import { vJob, vTranscribeArgs } from './captions';
import { vClip, vSuggestArgs } from './clips';
import { importFile, vImported } from './media';
import { vCanvas, vHandBackNote } from './reviews';
import { vSaveArgs, vSkill, vSkillSummary } from './skills';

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
      agent: v.optional(v.string()),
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
        edited(
          await ctx.runMutation(internal.model.actions.runForUser, {
            userId: user.userId,
            project,
            name: action.name,
            args,
            ...(agent === undefined && shard ? {} : { by: agent ?? 'agent' }),
            ...(shard ? { shard } : {}),
            via: await viaFor(ctx, user, action.name),
          }),
        ),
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
  asks: v.optional(v.array(v.object({ id: v.id('jobs'), task: v.string() }))),
};

async function withAsks<T extends object>(
  ctx: ToolCtx,
  user: McpUser<Id<'users'>>,
  project: string,
  result: T,
  shard?: Id<'jobs'>,
) {
  if (shard) return result;
  const asks = await ctx.runQuery(internal.model.shards.asksForUser, {
    userId: user.userId,
    project,
  });
  return asks.length > 0 ? { ...result, asks } : result;
}

const brief = (project: string, group: string) =>
  `You are one of several agents editing the Motion Canvas project "${project}". Call claim_shard with project "${project}", group "${group}" and agent set to a short name for yourself, such as "subagent 2". Do its task with the edit tools or apply_batch, passing its id as \`shard\`, then call finish_shard with a one-line report as soon as it is done. Claim again and repeat until claim_shard returns no shard.`;

/** Names the agent in the project's history. */
const vAgent = v.optional(v.string());
const AGENT_HINT =
  " `agent` names you in the project's history, such as `subagent 2`.";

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

export const mcp: McpServer<Id<'users'>> = new McpServer(components.mcp, {
  name: 'motion-canvas',
  title: 'Motion Canvas',
  version: '1.0.0',
  instructions:
    "Edits the user's Motion Canvas video projects. Call list_projects, or create_project to start a new one (give the person the link it returns), then get_project to see a project's items, and get_item_types for the kinds of items, the fields each has, and the scenes. Set only the fields get_item_types lists; anything else is refused with the right ones. Items have names the person gives them in the editor, such as Logo; every tool that takes an item's `id` also takes its name, so when the person names an item, pass that name. Then change items with the other tools: each edit returns the items as they are after it, so check them against what the person asked for. On a big project, pass `scene` or `items` to get_project to read less. To use an image or a video from the web, or one you made, call add_media, then add_item with its src; for music or a voiceover, add an item of type `audio`, which has volume, muted, fadeIn and fadeOut like a video. Set `speed` on a video or audio item for slow motion (0.5), fast forward (2) or a freeze frame (0), and trim it after; to change the speed of only part of it, call retime_range on a range of frames, and freeze_frame to pause on a frame for some seconds. Both split the clip into parts, each an item of its own, so crop, zoom and effects can go on one part. Crop an image or a video with cropTop, cropRight, cropBottom and cropLeft, in percent of its size. Text items (type `text`) have italic, textAlign, letterSpacing, an outline (stroke, lineWidth) and a box behind them like a highlighter (boxed: true, background, boxPadding, boxRadius). Changes show up live in the editor. Items are drawn in the order get_project lists them, the last in front; arrange_items brings items forward or to the front and sends them backward or to the back. group_items puts items in a named group that moves and arranges as one (get_project shows each item's `group`), and ungroup_items takes them out. Items belong to scenes by name; frames count from the start of their scene. To cut a video, use trim_video for one part of the file, split_clip at a frame, or cut_range to take a range of frames out of a scene's clips (or some items'), with `ripple` to close the gap; ripple_delete deletes clips and moves the later ones back. set_clip moves when any item shows. For a video with a voiceover or a narrator, draft the spoken script before you build anything: call write_script for each scene with what the speaker says, a blank line between parts, one part for each thing that happens on screen. Write it to be heard: short sentences, one idea a part, about 2.5 words a second, so a part fits the time its visuals show. Then build each scene to follow its parts in order. The script never shows in the video; get_project lists it as the scene's `script` item, and the person reads it on a teleprompter while recording. Once the voiceover is recorded and transcribed, line_up_script splits it at each part and marks the parts, and close_script_gaps cuts the pauses between them. For captions, call transcribe_captions on a video or audio item, or set_captions or import_subtitles; style them with style_captions, which can also show a few words at a time (display words, wordsAtOnce 1 for word by word) and highlight the word being spoken. To animate, use animate for ready-made motions on a beat (bounce, pulse, shake, sway, spin), timed to a video's music with the beats from get_sound, or set_keyframes for any field; see them with get_keyframes. For looks such as a glow, blur, drop shadow, vignette, color grade, wipe reveal, chromatic aberration, film grain, rain or snow, call list_effects, then set_effect on the item; animate an effect's values, such as `fx.evolve.progress` for a wipe, with set_keyframes. To cut a person or an object out of an image or a video, call remove_background: key out a plain or green background by its color, or give it a cutout you made with a transparent background. For a screen recording or product demo, call style_recording on the video: it centers it with room around it, rounds its corners, adds a soft shadow and puts a `backdrop` item (a gradient, a color or a picture covering the scene) behind it. To turn a wide video, such as a podcast stream with a chat beside the speakers, into a vertical short, call set_video_size with 1080×1920, then look at the video with get_frame and its `item` (the whole picture with a percent grid) to find where each speaker is, and call make_vertical with each speaker's box as `speakers`: it frames each one in its own band, or fills the frame for one, and centers the captions across it. To zoom into what is being clicked, call zoom_recording with the time and the point (focusX, focusY in percent); images and videos also have zoom, focusX and focusY fields to keyframe. For a flowchart or any boxes-and-arrows diagram, call add_diagram with Mermaid flowchart text; it lays out labeled shapes (type `shape`, with `label` and `figure` rectangle, ellipse or diamond) joined by connectors (type `connector`, with `from` and `to` items) that follow them, and `reveal` builds it up step by step. To point at something on screen the way a person would with a marker, call add_sketch: hand-drawn circles, boxes, arrows, lines, highlighter strokes or freehand pen lines (type `sketch`). draw_sketch makes one write itself on or erase itself off; point_with_sketch draws it with a cursor at the tip, and follow_sketch moves any item along its line. For a transition, scribble_wipe covers the frame with a thick marker scribble and uncovers it, within a scene or from one scene into the next. For bars, a wave or a ring that move with a video's sound, add an item of type `visualizer` with values {source: the video item's id, style: bars, wave or ring, width, height, count, span (seconds shown), fill}. For any HTML and CSS, such as cards, lower thirds, tables or styled text, add an item of type `html` with values {html, css, variables (one `name: value` per line, used as {{name}} in the html and var(--name) in the css), width, height, and optional fontFamily, fontSize, fontWeight, color, textAlign, lineHeight, background, padding, radius, borderWidth, borderColor, resolution}; scripts in the html never run, but CSS @keyframes animations in the css follow the timeline (from when the item starts showing), so they scrub and export frame by frame. For code, add an item of type `code` with {code, language (such as typescript, python or rust; text for none), theme (such as github-dark, github-light, dracula or nord), fontSize}; set `lines` to the lines to highlight, counted from 1, like `2-4, 7`, and the others are dimmed (left empty, nothing is dimmed); keyframe `lines` with set_keyframes to walk through the code. For charts, plots, counters and diagrams that build up over time, give an item `code` with add_item or update_item, written like a Motion Canvas scene: it plays from when the item starts showing, with `node` (the item's node) and `values`, and each `yield*` plays a step, such as `yield* node.opacity(1, 0.5)`. In scope are all, any, chain, sequence, delay, loop, loopFor, every, run, waitFor, tween, spring, createSignal, createComputed, createRef, map, remap, clamp, range, useTime, Vector2, Color, BBox, Spacing, linear and the easing functions (easeInOutCubic, easeOutBack and the rest), and the node classes Node, Layout, Rect, Circle, Line, Path, Polygon, Ray, Spline, Grid and Txt, so `node.add(new Rect({ ... }))` adds bars or labels inside an item; a rect or a layout makes a good container. Code without `yield` runs before every frame instead, with node, frame, time in seconds and values. Check the result with get_frame. For a whole scene written as a Motion Canvas TypeScript file, add an item of type `sceneCode` with `source`: TSX that imports from @motion-canvas/2d and @motion-canvas/core and ends in `export default makeScene2D(function* (view) { ... })`; for several scenes in one item, export each as `export const intro = makeScene2D(...)` and they play one after another in the order written, each shown by name on the timeline. It runs sandboxed in the person's browser, drawn over its scene for as long as the item shows, and get_frame lists any errors in its code under the picture. The person can drag, resize and restyle its shapes in the editor, which rewrites `source`, so read it again with get_project before changing it. When the person asks you to do their comments, read them with get_comments, and when you finish a round, hand_back the few places they should watch first. To see what you made, call get_frame for a picture of any frame, drawn as the video will look; it needs the editor open in a browser. Each tool call is a slow round trip, so build in as few as you can: create_project takes the video size, and one apply_batch puts every item, animation, effect and keyframe of a scene in one call; keep the single edit tools for small fixes. Several agents can work at once: catch up with get_changes, mark a checkpoint before risky work, or work in a draft and merge it. To offer the person shorter cuts of a long video, such as hooks, highlights or a vertical teaser, call suggest_clip for each (a few different takes), and list_clips to see which they approved or rejected and why. To split a big job into checkpoints the person can follow in the editor, or among subagents, call create_shards; each agent calls claim_shard, edits with its shard id, and finish_shard as soon as that part is done; the coordinator reads list_shards. Skills are the person's playbooks for kinds of video that get better with every one: before you start, call list_skills and follow the one that fits with get_skill; when you finish, and again after the person's feedback, rewrite it with save_skill, or start one for a new kind of video, so the next video like it starts where this one ended. When you split a job among subagents, give each the skill's name to read. The person can ask for more from the editor while you work: those asks come back as `asks` on get_project, get_changes, finish_shard and edits made outside a shard. Don't save them for after your current part. Take each with claim_shard (group \"" +
    ASKS +
    '"), do it right away, or hand it to a subagent, and finish_shard it with a one-line answer the person reads in the editor.',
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
        handler: async (ctx, { project, scene, items: wanted, full }, user) => {
          const stored = await ctx.runQuery(
            internal.model.projects.loadForUser,
            {
              userId: user.userId,
              name: project,
            },
          );
          const all = stored?.document.items ?? [];
          const picked = wanted
            ? wanted.map(ref => itemFor(all, ref))
            : all.filter(item => scene === undefined || item.scene === scene);
          return withAsks(ctx, user, project, {
            rev: stored?.rev ?? 0,
            size: stored?.size ?? DEFAULT_VIDEO_SIZE,
            scenes: [
              ...new Set([...PROJECT_SCENES, ...all.map(item => item.scene)]),
            ],
            items: picked.map(item => view(item, Boolean(wanted || full))),
          });
        },
      }),
      get_item_types: tool({
        description:
          "The kinds of items you can add, and each one's fields: the keys `values` takes, what each holds (number, text, color, font, boolean, select with its options, or item for another item's id), its limits and its default. Any item also takes the parameters of its effects, `fx.<effect>.<param>`, as list_effects shows them. Edits that set a field an item doesn't have, or a value that doesn't suit it, are refused. Also the scenes items can go in. x and y count in pixels from the canvas's center, with y going down; the canvas is the project's size, which get_project returns (1920×1080 unless the person or set_video_size picked another).",
        args: {},
        returns: v.object({
          scenes: v.array(v.string()),
          types: v.array(
            v.object({
              type: v.string(),
              label: v.string(),
              fields: v.array(
                v.object({
                  key: v.string(),
                  label: v.string(),
                  type: v.string(),
                  min: v.optional(v.number()),
                  max: v.optional(v.number()),
                  options: v.optional(v.array(v.string())),
                }),
              ),
              defaults: v.record(
                v.string(),
                v.union(v.string(), v.number(), v.boolean()),
              ),
            }),
          ),
        }),
        annotations: { readOnlyHint: true, openWorldHint: false },
        scope: 'projects:read',
        handler: async () => ({
          scenes: PROJECT_SCENES,
          types: describeItemTypes(defaultItemTypes),
        }),
      }),
      add_item: actionTool(served.addItem),
      add_media: tool({
        description:
          "Adds an image, video, audio or font file to the user's media, and returns its `src`. Give `url`, a link straight to the file (not to a page showing it), or `data`, the file as base64 or a `data:` URL, with `type` such as image/png for plain base64; use `data` for an image you made. Files can be at most 20 MB; bigger ones are uploaded in the editor. To place it, call add_item with type `image`, `video` or `audio` and values {src}. The same file added twice is stored once.",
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
      update_item: actionTool(served.updateItem),
      remove_item: actionTool(served.removeItem, true),
      group_items: actionTool(served.groupItems),
      ungroup_items: actionTool(served.ungroupItems),
      arrange_items: actionTool(served.arrangeItems),
      set_clip: actionTool(served.setClip),
      trim_video: actionTool(served.trimVideo),
      split_clip: actionTool(served.splitClip),
      cut_range: actionTool(served.cutRange, true),
      retime_range: actionTool(served.retimeRange),
      freeze_frame: actionTool(served.freezeFrame),
      ripple_delete: actionTool(served.rippleDelete, true),
      set_captions: actionTool(served.setCaptions),
      style_captions: actionTool(served.styleCaptions),
      write_script: actionTool(served.writeScript),
      line_up_script: actionTool(served.lineUpScript),
      close_script_gaps: actionTool(served.closeScriptGaps, true),
      apply_batch: tool({
        description:
          `Applies many actions to a project as one change: one revision, which restore_checkpoint can undo whole. Build a whole scene this way, its items, animations, effects and keyframes in one call, rather than one tool call each. Each step is an action by name (${STEP_NAMES}) with the arguments its own tool takes, minus \`project\`. ` +
          "Items can be named by id or by name, and a step can name an item an earlier step added. The steps run in order and see each other's changes; if any fails, nothing changes. A batch applies right away, or waits in line behind other agents' batches on the same project, so agents working at once don't overwrite each other. Returns the new revision, or the job to check with get_job if it is still waiting after 15 s. Pass `expectedRev`, the `rev` you read the project at (get_project returns it), and the batch is refused if anyone changed the project since, so you never edit on top of changes you haven't seen: read get_changes and try again. Pass `dryRun: true` to check a batch without changing anything: it returns the project's revision and the items as they would be after it (`items`, `removed`), or the error it would fail with." +
          AGENT_HINT +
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
              },
            );
            if (expectedRev !== undefined && preview.rev !== expectedRev) {
              throw new ConvexError(staleMessage(expectedRev, preview.rev));
            }
            return { dryRun: true, ...edited(preview) };
          }
          const { job, rev } = await ctx.runMutation(
            internal.model.batches.enqueueForUser,
            {
              userId: user.userId,
              project,
              actions,
              ...(agent === undefined && shard ? {} : { by: agent ?? 'agent' }),
              ...(shard ? { shard } : {}),
              ...(expectedRev === undefined ? {} : { expectedRev }),
              via: await viaFor(ctx, user, 'apply_batch'),
            },
          );
          if (rev !== undefined) {
            return withAsks(ctx, user, project, { rev }, shard);
          }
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
          return withAsks(ctx, user, project, done ?? { job }, shard);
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
            await ctx.runQuery(internal.model.history.changesForUser, {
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
          'Names the project as it is now, to go back to with restore_checkpoint. A checkpoint with the same name moves here. Only the latest 500 changes are kept, so go back before that many more.' +
          AGENT_HINT,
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
          "Takes the project back to a checkpoint, by name, or to a revision (`rev`), undoing every change after it, including other agents' and the person's. It is itself a new change, so it can be undone the same way." +
          AGENT_HINT,
        args: {
          project: v.string(),
          checkpoint: v.optional(v.string()),
          rev: v.optional(v.number()),
          agent: vAgent,
        },
        returns: v.object({ rev: v.number() }),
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
          "Suggests a clip cut from a project, such as a hook, a highlight, a teaser or a vertical cut of one long video, for the person to approve, reject or open and edit. It copies the project into a new project under it, applies `actions` to the copy as one change (the same steps apply_batch takes: clip.cut with ripple to keep only the moment, video.trim, captions.style, item.add for a title card, animation.add and so on), and returns the clip's `project` name and `url`. Nothing is made if a step fails. Keep editing it with the other tools by its name. Give a short `title`, and a `pitch` saying why the cut works: who it's for, where it would go, what it opens on. `kind` is one word such as hook, highlight, teaser, quote, recap or vertical; `size` asks for another canvas (1080×1080, 1080×1350 or 1080×1920) when the person opens it. Be creative and offer a few different takes rather than one safe one: find moments with export_subtitles (the words and their times, after transcribe_captions), get_sound (beats and loud parts) and get_frame (what it looks like); open on the strongest line, cut to the beat, try a cold open, a question hook or a quote card. Before suggesting more, call list_clips: what the person rejected, and their feedback, says what to do differently. You can only suggest; the person decides." +
          AGENT_HINT,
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
          "Writes a skill, so the next video of its kind starts better. After a video, and again after the person's feedback (get_comments, list_clips, what they changed by hand in get_changes), rewrite the skill you followed: keep what worked, fold in what the person asked for or fixed, and drop what they undid. Write the whole `body` as a playbook another agent can follow cold: the look (sizes, fonts, colors, effects), the structure and pacing, the tools and values that worked, and the mistakes to avoid. Keep it short and specific; merge lessons into the steps rather than piling them on the end. `change` says in a line what this version changed and why, such as `Captions one word at a time: the person rewrote them that way`. To rewrite a skill pass the `version` get_skill gave you; a skill that changed since is refused, so read it again. Leave `version` out to start a new skill, with a `name` such as podcast-shorts and a `description` of when to use it. `project` is the video it learned from. The person can read, edit and undo skills in the editor." +
          AGENT_HINT,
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
          "Applies a draft's changes to its project as one change, then deletes the draft. An item that changed in the project too since the draft was made takes the draft's version; their ids come back as `conflicts`." +
          AGENT_HINT,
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
          const asks = await ctx.runMutation(
            internal.model.shards.finishForUser,
            { userId: user.userId, id: shard, ...args },
          );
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
          AGENT_HINT +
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
      remove_keyframes: actionTool(served.removeKeyframes, true),
      animate: actionTool(served.animate),
      add_diagram: actionTool(served.addDiagram),
      style_recording: actionTool(served.styleRecording),
      zoom_recording: actionTool(served.zoomRecording),
      set_zooms: actionTool(served.setZooms),
      make_vertical: actionTool(served.makeVertical),
      add_sketch: actionTool(served.addSketch),
      draw_sketch: actionTool(served.drawSketch),
      point_with_sketch: actionTool(served.pointWithSketch),
      follow_sketch: actionTool(served.followPath),
      scribble_wipe: actionTool(served.scribbleWipe),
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
      get_frame: tool({
        description:
          "Shows you one frame of a project as a picture, drawn by the editor exactly as the video will look, so you can check your work: text that runs off the canvas, an item hidden behind another, colors that clash. `frame` counts from the start of `scene` (the first scene when left out); `width` is in pixels, 960 by default. The person needs the editor open in a browser (any project), since that is where frames are drawn; if none is open, ask them to open it and try again. Pass `item` (an image or a video item, by id or name) to see that item's whole picture instead, uncropped, at `frame` of its scene, with a grid every 5% (labelled every 10%) in percent from its top left and its crop now outlined in yellow: read the part to keep, such as each speaker's camera for make_vertical's `speakers` or a crop, straight off the grid, and the file's `aspect` from the note under it.",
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
          "Starts transcribing the sound of a video or audio item into captions, and returns a job id. Call get_job with it until its status is done or failed; it usually takes under a minute. The lines are written to the video's scene: to its first captions item, which is added when the scene has none, or to the captions item `into`. Only the part of the video the item plays is kept, timed to where it plays. Files over 12 MB can't be transcribed yet. `language` is an ISO-639-1 code such as `en`; it is detected when left out. Pass `fps`, the project's frame rate, when it isn't 60.",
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
          "A job's status: running, done or failed. A done transcription names the captions item it wrote; a failed one says why. `cost` is what it cost, in US dollars.",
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
          "A captions item's lines as SubRip (.srt) or WebVTT (.vtt) text, with times from the start of its scene. `id` is the item's id or name.",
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
