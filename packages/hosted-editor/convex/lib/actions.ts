import {
  type EditorAction,
  addDiagram,
  addSketch,
  drawSketch,
  followPath,
  pointWithSketch,
  pointerLooks,
  scribbleWipe,
  sketchDrawModes,
  sketchPaces,
  sketchShapes,
  addItem,
  backdropLooks,
  styleRecording,
  zoomRecording,
  setZooms,
  closeScriptGapsAction,
  lineUpScriptAction,
  writeScriptAction,
  makeVertical,
  verticalLayouts,
  cutRangeAction,
  cutKinds,
  cutWordsAction,
  keepCutsAction,
  restoreWordsAction,
  suggestCutsAction,
  freezeFrameAction,
  retimeRangeAction,
  rippleDeleteAction,
  animate,
  animationPresets,
  diagramDirections,
  diagramLines,
  easingNames,
  removeKeyframes,
  setKeyframes,
  removeItem,
  groupItems,
  ungroupItems,
  arrangeItems,
  arrangeTargets,
  setCaptions,
  setEffect,
  setClip,
  removeBackground,
  splitClipAction,
  styleCaptions,
  trimVideo,
  updateItem,
} from '@motion-canvas/editor-react/actions';
import {
  checkChange,
  defaultItemTypes,
} from '@motion-canvas/editor-react/item-types';
import { diffItems } from '@motion-canvas/editor-react/operations';
import {
  ConvexError,
  type ObjectType,
  type PropertyValidators,
  v,
} from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import {
  PROJECT_SCENES,
  applyToProject,
  type ProjectDocument,
  documentOf,
  findProject,
} from './projects';
import { type Via, changesSince, touched } from './changes';
import { MAX_KEPT_CHANGES } from './limits';
import { type Shard, outsideShard } from './shards';

// The editor's actions, run on a stored project. The same code runs when a
// person clicks in the editor. The editor types each action's arguments in
// plain TypeScript; here they get the Convex validators that check them when
// they come from outside, from a client or an agent.

/** The frame rate actions assume when they aren't given one. */
const DEFAULT_FPS = 60;

/** An action with the validators for its arguments. */
export interface ServedAction<Args extends PropertyValidators> {
  action: EditorAction<ObjectType<Args>>;
  args: Args;
}

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/**
 * Pairs an action with validators for its arguments. It doesn't compile
 * when the validators accept other arguments than the action's type.
 */
export function serve<
  Args extends object,
  Validators extends PropertyValidators,
>(
  action: EditorAction<Args>,
  args: Validators &
    (Same<ObjectType<Validators>, Args> extends true
      ? unknown
      : { "The validators don't match the action's arguments": never }),
): ServedAction<Validators> {
  return {
    action: action as unknown as EditorAction<ObjectType<Validators>>,
    args,
  };
}

const vTimed = { start: v.number(), end: v.number(), text: v.string() };
const vFileRange = { from: v.number(), to: v.number() };
const vValues = v.record(
  v.string(),
  v.union(v.string(), v.number(), v.boolean()),
);

const literals = <T extends string>(names: readonly [T, T, ...T[]]) =>
  v.union(...names.map(name => v.literal(name)));

const vRegion = v.object({
  x: v.optional(v.number()),
  y: v.optional(v.number()),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
});

/** Every action the backend can run, with its validators. */
export const served = {
  addItem: serve(addItem, {
    type: v.string(),
    scene: v.string(),
    values: v.optional(vValues),
    name: v.optional(v.string()),
    layer: v.optional(v.union(v.literal('front'), v.literal('back'))),
    id: v.optional(v.string()),
    code: v.optional(v.string()),
  }),
  updateItem: serve(updateItem, {
    id: v.string(),
    name: v.optional(v.string()),
    hidden: v.optional(v.boolean()),
    values: v.optional(vValues),
    code: v.optional(v.string()),
  }),
  removeItem: serve(removeItem, { id: v.string() }),
  groupItems: serve(groupItems, {
    items: v.array(v.string()),
    name: v.optional(v.string()),
  }),
  ungroupItems: serve(ungroupItems, { items: v.array(v.string()) }),
  arrangeItems: serve(arrangeItems, {
    items: v.array(v.string()),
    to: literals(arrangeTargets),
  }),
  setClip: serve(setClip, {
    id: v.string(),
    start: v.optional(v.number()),
    end: v.optional(v.number()),
  }),
  trimVideo: serve(trimVideo, {
    id: v.string(),
    from: v.number(),
    to: v.number(),
    fps: v.optional(v.number()),
  }),
  splitClip: serve(splitClipAction, {
    id: v.string(),
    frame: v.number(),
    name: v.optional(v.string()),
  }),
  cutRange: serve(cutRangeAction, {
    scene: v.optional(v.string()),
    items: v.optional(v.array(v.string())),
    from: v.number(),
    to: v.number(),
    ripple: v.optional(v.boolean()),
  }),
  retimeRange: serve(retimeRangeAction, {
    scene: v.optional(v.string()),
    items: v.optional(v.array(v.string())),
    from: v.number(),
    to: v.number(),
    speed: v.number(),
  }),
  freezeFrame: serve(freezeFrameAction, {
    scene: v.optional(v.string()),
    items: v.optional(v.array(v.string())),
    frame: v.number(),
    seconds: v.number(),
    fps: v.optional(v.number()),
  }),
  rippleDelete: serve(rippleDeleteAction, { items: v.array(v.string()) }),
  cutWords: serve(cutWordsAction, {
    item: v.string(),
    ranges: v.array(v.object(vFileRange)),
  }),
  restoreWords: serve(restoreWordsAction, {
    item: v.string(),
    ...vFileRange,
    words: v.optional(v.array(v.object(vTimed))),
  }),
  keepCuts: serve(keepCutsAction, {
    item: v.string(),
    keys: v.array(v.string()),
    keep: v.optional(v.boolean()),
  }),
  suggestCuts: serve(suggestCutsAction, {
    item: v.string(),
    cuts: v.array(
      v.object({
        ...vFileRange,
        reason: v.string(),
        kind: v.optional(literals(cutKinds)),
      }),
    ),
  }),
  setCaptions: serve(setCaptions, {
    id: v.optional(v.string()),
    scene: v.optional(v.string()),
    cues: v.array(
      v.object({ ...vTimed, words: v.optional(v.array(v.object(vTimed))) }),
    ),
  }),
  styleCaptions: serve(styleCaptions, {
    id: v.string(),
    fontSize: v.optional(v.number()),
    fontFamily: v.optional(v.string()),
    fontWeight: v.optional(
      v.union(
        v.literal('400'),
        v.literal('500'),
        v.literal('700'),
        v.literal('900'),
      ),
    ),
    fill: v.optional(v.string()),
    stroke: v.optional(v.string()),
    lineWidth: v.optional(v.number()),
    animation: v.optional(
      v.union(v.literal('none'), v.literal('fade'), v.literal('pop')),
    ),
    display: v.optional(v.union(v.literal('line'), v.literal('words'))),
    wordsAtOnce: v.optional(v.number()),
    highlightWord: v.optional(v.boolean()),
    highlightFill: v.optional(v.string()),
    x: v.optional(v.number()),
    y: v.optional(v.number()),
    maxWidth: v.optional(v.number()),
  }),
  setKeyframes: serve(setKeyframes, {
    id: v.string(),
    keyframes: v.array(
      v.object({
        time: v.number(),
        values: vValues,
        easing: v.optional(literals(easingNames)),
      }),
    ),
    fps: v.optional(v.number()),
  }),
  removeKeyframes: serve(removeKeyframes, {
    id: v.string(),
    keyframes: v.optional(v.array(v.string())),
    fields: v.optional(v.array(v.string())),
  }),
  setEffect: serve(setEffect, {
    id: v.string(),
    effect: v.string(),
    values: v.optional(vValues),
    position: v.optional(v.number()),
    remove: v.optional(v.boolean()),
  }),
  removeBackground: serve(removeBackground, {
    id: v.string(),
    cutout: v.optional(v.string()),
    color: v.optional(v.string()),
    tolerance: v.optional(v.number()),
    softness: v.optional(v.number()),
    restore: v.optional(v.boolean()),
  }),
  animate: serve(animate, {
    ids: v.array(v.string()),
    preset: literals(animationPresets),
    start: v.optional(v.number()),
    bpm: v.optional(v.number()),
    beats: v.optional(v.number()),
    times: v.optional(v.array(v.number())),
    duration: v.optional(v.number()),
    order: v.optional(v.union(v.literal('together'), v.literal('sequence'))),
    stagger: v.optional(v.number()),
    amount: v.optional(v.number()),
    fps: v.optional(v.number()),
  }),
  addDiagram: serve(addDiagram, {
    scene: v.string(),
    text: v.string(),
    direction: v.optional(literals(diagramDirections)),
    lines: v.optional(literals(diagramLines)),
    x: v.optional(v.number()),
    y: v.optional(v.number()),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    fontSize: v.optional(v.number()),
    fill: v.optional(v.string()),
    textColor: v.optional(v.string()),
    lineColor: v.optional(v.string()),
    reveal: v.optional(v.number()),
    start: v.optional(v.number()),
    fps: v.optional(v.number()),
  }),
  styleRecording: serve(styleRecording, {
    id: v.string(),
    sceneWidth: v.optional(v.number()),
    sceneHeight: v.optional(v.number()),
    aspect: v.optional(v.number()),
    padding: v.optional(v.number()),
    radius: v.optional(v.number()),
    shadow: v.optional(v.boolean()),
    backdrop: v.optional(
      v.object({
        look: v.optional(literals(backdropLooks)),
        color: v.optional(v.string()),
        color2: v.optional(v.string()),
        angle: v.optional(v.number()),
        src: v.optional(v.string()),
        blur: v.optional(v.number()),
      }),
    ),
  }),
  zoomRecording: serve(zoomRecording, {
    id: v.string(),
    time: v.number(),
    hold: v.optional(v.number()),
    zoom: v.optional(v.number()),
    focusX: v.optional(v.number()),
    focusY: v.optional(v.number()),
    transition: v.optional(v.number()),
    fps: v.optional(v.number()),
  }),
  makeVertical: serve(makeVertical, {
    id: v.string(),
    region: v.optional(vRegion),
    speakers: v.optional(v.array(vRegion)),
    layout: v.optional(literals(verticalLayouts)),
    sceneWidth: v.optional(v.number()),
    sceneHeight: v.optional(v.number()),
    aspect: v.optional(v.number()),
  }),
  setZooms: serve(setZooms, {
    id: v.string(),
    zooms: v.array(
      v.object({
        time: v.number(),
        hold: v.optional(v.number()),
        zoom: v.optional(v.number()),
        focusX: v.optional(v.number()),
        focusY: v.optional(v.number()),
        transition: v.optional(v.number()),
      }),
    ),
    fps: v.optional(v.number()),
  }),
  addSketch: serve(addSketch, {
    scene: v.string(),
    shape: literals(sketchShapes),
    points: v.optional(v.array(v.array(v.number()))),
    x: v.optional(v.number()),
    y: v.optional(v.number()),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    stroke: v.optional(v.string()),
    lineWidth: v.optional(v.number()),
    roughness: v.optional(v.number()),
    opacity: v.optional(v.number()),
    name: v.optional(v.string()),
    id: v.optional(v.string()),
    drawAt: v.optional(v.number()),
    drawFor: v.optional(v.number()),
    pace: v.optional(literals(sketchPaces)),
    fps: v.optional(v.number()),
  }),
  drawSketch: serve(drawSketch, {
    id: v.string(),
    mode: v.optional(literals(sketchDrawModes)),
    time: v.number(),
    duration: v.optional(v.number()),
    pace: v.optional(literals(sketchPaces)),
    fps: v.optional(v.number()),
  }),
  pointWithSketch: serve(pointWithSketch, {
    id: v.string(),
    time: v.number(),
    duration: v.optional(v.number()),
    pace: v.optional(literals(sketchPaces)),
    look: v.optional(literals(pointerLooks)),
    pointer: v.optional(v.string()),
    fps: v.optional(v.number()),
  }),
  followPath: serve(followPath, {
    id: v.string(),
    path: v.string(),
    time: v.number(),
    duration: v.optional(v.number()),
    pace: v.optional(literals(sketchPaces)),
    turn: v.optional(v.boolean()),
    fps: v.optional(v.number()),
  }),
  scribbleWipe: serve(scribbleWipe, {
    scene: v.string(),
    time: v.number(),
    duration: v.optional(v.number()),
    nextScene: v.optional(v.string()),
    stroke: v.optional(v.string()),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    lineWidth: v.optional(v.number()),
    roughness: v.optional(v.number()),
    fps: v.optional(v.number()),
  }),
  writeScript: serve(writeScriptAction, {
    scene: v.string(),
    text: v.string(),
  }),
  lineUpScript: serve(lineUpScriptAction, {
    id: v.string(),
    marks: v.optional(v.array(v.object({ part: v.number(), at: v.number() }))),
  }),
  closeScriptGaps: serve(closeScriptGapsAction, { scene: v.string() }),
};

/** Every action the backend can run, by name. */
export const actions = new Map<string, EditorAction>(
  Object.values(served).map(({ action }) => [action.name, action]),
);

/** One action and its arguments, as a batch lists them. */
export interface Step {
  action: EditorAction;
  args: Record<string, unknown>;
}

/**
 * Runs actions one after another on a project's items without saving
 * anything, and returns what they would change. Throws when any of them
 * fails, or when the change goes outside the shard.
 */
export function planActions(
  items: ProjectDocument['items'],
  steps: Step[],
  shard?: Shard,
) {
  let next = items;
  for (const [index, { action, args }] of steps.entries()) {
    try {
      const before = next;
      next = action.apply(before, args, {
        newId: () => crypto.randomUUID(),
        label: type => defaultItemTypes.find(kind => kind.type === type)?.label,
        itemType: type => defaultItemTypes.find(kind => kind.type === type),
        fps: DEFAULT_FPS,
      });
      checkChange(before, next, defaultItemTypes, PROJECT_SCENES);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ConvexError(
        steps.length > 1
          ? `Action ${index + 1} (${action.name}) failed: ${message}`
          : message,
      );
    }
  }
  if (shard) {
    const outside = outsideShard(shard, items, next);
    if (outside) throw new ConvexError(outside);
  }
  const operations = diffItems(items, next);
  // What the change did, so an agent can check it without reading the
  // whole project again.
  const changed = new Set(
    operations.flatMap(op => (op.op === 'put' ? [op.item.id] : [])),
  );
  const kept = new Set(next.map(item => item.id));
  return {
    operations,
    changed: next.filter(item => changed.has(item.id)),
    removed: items.filter(item => !kept.has(item.id)).map(item => item.id),
  };
}

/**
 * Runs actions one after another on a user's project, as one change, and
 * returns the new revision. Nothing changes when any of them fails, or when
 * `expectedRev` is given and the project has moved on from it.
 */
export async function runActions(
  ctx: MutationCtx,
  owner: Id<'users'>,
  project: string,
  steps: Step[],
  by?: string,
  shard?: Shard,
  expectedRev?: number,
  via?: Via,
) {
  const stored = await findProject(ctx, owner, project);
  const items = (await documentOf(ctx, stored)).items;
  const { operations, changed, removed } = planActions(items, steps, shard);
  if (expectedRev !== undefined) {
    await checkFresh(ctx, stored, expectedRev, changed, removed);
  }
  const { rev } = await applyToProject(
    ctx,
    owner,
    project,
    operations,
    by,
    via,
  );
  return { rev, changed, removed };
}

function staleMessage(expected: number, rev: number, items?: string[]) {
  const what = items
    ? `Since revision ${expected}, someone else changed items this batch changes too (${items.join(', ')})`
    : `The project changed since revision ${expected}`;
  return `${what}: it is at revision ${rev} now. Read what changed with get_changes (since ${expected}), then send the batch again with expectedRev ${rev}.`;
}

/**
 * Refuses a batch planned at `expectedRev` when a change made since touched
 * any item it changes or removes. Changes to other items don't stop it, so
 * agents working on different items at once don't refuse each other.
 */
export async function checkFresh(
  ctx: QueryCtx,
  stored: Doc<'projects'> | null,
  expectedRev: number,
  changed: { id: string }[],
  removed: string[],
) {
  const rev = stored?.rev ?? 0;
  if (rev === expectedRev) return;
  if (!stored || expectedRev > rev) {
    throw new ConvexError(staleMessage(expectedRev, rev));
  }
  const rows = await changesSince(ctx, stored._id, expectedRev).take(
    MAX_KEPT_CHANGES,
  );
  if (rows[0]?.rev !== expectedRev + 1 || rows.at(-1)?.rev !== rev) {
    throw new ConvexError(staleMessage(expectedRev, rev));
  }
  const mine = new Set([...changed.map(item => item.id), ...removed]);
  const both = [...new Set(rows.flatMap(touched).filter(id => mine.has(id)))];
  if (both.length > 0) {
    throw new ConvexError(staleMessage(expectedRev, rev, both));
  }
}

/** Runs an action on a user's project and returns the new revision. */
export function runAction(
  ctx: MutationCtx,
  owner: Id<'users'>,
  project: string,
  action: EditorAction,
  args: Record<string, unknown>,
  by?: string,
  shard?: Shard,
  via?: Via,
) {
  return runActions(
    ctx,
    owner,
    project,
    [{ action, args }],
    by,
    shard,
    undefined,
    via,
  );
}

/** The actions of a batch by name, or an error for a name there isn't. */
export function stepsOf(list: { name: string; args: unknown }[]): Step[] {
  return list.map(({ name, args }) => {
    const action = actions.get(name);
    if (!action) throw new ConvexError(`There is no action named ${name}.`);
    return { action, args: args as Record<string, unknown> };
  });
}
