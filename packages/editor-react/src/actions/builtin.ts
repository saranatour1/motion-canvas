import { type Cue, serializeCues } from '../items/captions';
import { cutRange, rippleDelete, splitClip, unusedName } from '../items/clips';
import { findItem } from '../items/find';
import { freezeFrame, retimeRange } from '../items/retime';
import type { EditorItem, ItemValues } from '../items/types';
import { animate, removeKeyframes, setKeyframes } from './animation';
import { arrangeItems, groupItems, ungroupItems } from './arrange';
import { setEffect } from './effects';
import { removeBackground } from './background';
import { addDiagram } from './diagram';
import {
  addSketch,
  drawSketch,
  followPath,
  pointWithSketch,
  scribbleWipe,
} from './sketch';
import {
  makeVertical,
  setZooms,
  styleRecording,
  zoomRecording,
} from './recording';
import { type ActionContext, defineAction } from './types';
import { speedOf } from '../items/sound';

/** A value an action can set, such as a size, a color or a flag. */
export type ActionValue = string | number | boolean;

function replaced(
  items: readonly EditorItem[],
  index: number,
  item: EditorItem,
): EditorItem[] {
  const next = [...items];
  next[index] = item;
  return next;
}

export interface AddItemArgs {
  type: string;
  scene: string;
  values?: Record<string, ActionValue>;
  name?: string;
  layer?: 'front' | 'back';
  id?: string;
  code?: string;
}

export const addItem = defineAction<AddItemArgs>({
  name: 'item.add',
  title: 'Add an item',
  description:
    "Adds an item of a type, such as rect, circle, text, image or video, to a scene; get_item_types lists the types, their fields and the scenes. Values left out take the type's defaults. Returns with the item last in its scene, so it shows in front.",
  apply(items, args, context) {
    const label = context.label?.(args.type) ?? args.type;
    const count = items.filter(item => item.type === args.type).length;
    const item: EditorItem = {
      id: args.id ?? context.newId(),
      type: args.type,
      name: args.name ?? `${label} ${count + 1}`,
      scene: args.scene,
      hidden: false,
      layer: args.layer ?? 'front',
      values: (args.values ?? {}) as ItemValues,
      ...(args.code?.trim() ? { code: args.code } : {}),
    };
    return [...items, item];
  },
});

export interface UpdateItemArgs {
  id: string;
  name?: string;
  hidden?: boolean;
  values?: Record<string, ActionValue>;
  code?: string;
}

export const updateItem = defineAction<UpdateItemArgs>({
  name: 'item.update',
  title: 'Change an item',
  description:
    "Changes an item's name, whether it is hidden, its code (an empty string removes it), or some of its values. Values given replace the item's values for the whole scene; keyframed values keep their keyframes.",
  apply(items, { id, name, hidden, values, code }) {
    const index = findItem(items, id);
    const { code: before, ...item } = items[index];
    const kept = code === undefined ? before : code.trim() ? code : undefined;
    return replaced(items, index, {
      ...item,
      ...(name === undefined ? {} : { name }),
      ...(hidden === undefined ? {} : { hidden }),
      values: { ...item.values, ...(values as ItemValues | undefined) },
      ...(kept === undefined ? {} : { code: kept }),
    });
  },
});

export interface RemoveItemArgs {
  id: string;
}

export const removeItem = defineAction<RemoveItemArgs>({
  name: 'item.remove',
  title: 'Delete an item',
  description: 'Deletes an item, with its keyframes.',
  apply(items, { id }) {
    const index = findItem(items, id);
    return items.filter((_, at) => at !== index);
  },
});

export interface SetClipArgs {
  id: string;
  /** The first frame, from the start of the scene. */
  start?: number;
  /** The frame after the last one. */
  end?: number;
}

export const setClip = defineAction<SetClipArgs>({
  name: 'clip.set',
  title: 'Set when an item shows',
  description:
    "Sets the frames an item shows between in its scene: from `start` up to, not including, `end`. Frames count from the scene's first frame. Leave both out to show the item for the whole scene.",
  apply(items, { id, start, end }) {
    const index = findItem(items, id);
    const { clip: _, ...item } = items[index];
    if (start === undefined && end === undefined) {
      return replaced(items, index, item);
    }
    const from = Math.max(0, Math.round(start ?? 0));
    const to = Math.round(end ?? Number.MAX_SAFE_INTEGER);
    if (!(to > from)) throw new Error('The end must come after the start.');
    return replaced(items, index, { ...item, clip: { start: from, end: to } });
  },
});

export interface TrimVideoArgs {
  id: string;
  /** Seconds into the video file. */
  from: number;
  /** Seconds into the video file. */
  to: number;
  /** The project frame rate, when it isn't the context's. */
  fps?: number;
}

export const trimVideo = defineAction<TrimVideoArgs>({
  name: 'video.trim',
  title: 'Trim a video',
  description:
    "Plays only part of a video or audio item: from `from` to `to`, in seconds of the file. The item keeps the frame it starts on in its scene, and shows for as long as that part lasts. The file itself is not changed. Pass `fps`, the project's frame rate, when it isn't 60.",
  apply(items, { id, from, to, fps: givenFps }, context) {
    const fps = givenFps ?? context.fps;
    const index = findItem(items, id);
    const item = items[index];
    if (item.type !== 'video' && item.type !== 'audio') {
      throw new Error(`${item.name} isn't a video or a sound.`);
    }
    if (!(from >= 0 && to > from)) {
      throw new Error(
        "`to` must come after `from`, and `from` can't be negative.",
      );
    }
    const start = item.clip?.start ?? 0;
    // A faster file plays the part in fewer seconds of the scene.
    const speed = speedOf(item.values) || 1;
    return replaced(items, index, {
      ...item,
      values: { ...item.values, start: from },
      clip: {
        start,
        end: start + Math.max(1, Math.round(((to - from) / speed) * fps)),
      },
    });
  },
});

export interface SplitClipArgs {
  id: string;
  /** The frame to cut at, counted from the start of the item's scene. */
  frame: number;
  /** The name of the second part. */
  name?: string;
}

export const splitClipAction = defineAction<SplitClipArgs>({
  name: 'clip.split',
  title: 'Split a clip',
  description:
    "Cuts an item's clip in two at `frame`, counted from the start of its scene: the item keeps the part before the frame, and a copy, added right after it, gets the rest, named `name` or the item's name with a number, such as Intro (2). A video's copy carries on from the same moment of the file, so playback looks unchanged until you trim or move a part. The frame must be inside the clip. Split twice and remove the middle part to cut a section out.",
  apply(items, { id, frame, name }, context) {
    const index = findItem(items, id);
    const item = items[index];
    const parts = splitClip(
      item,
      context.itemType?.(item.type),
      frame,
      // The scene's length isn't known here. An item without a clip shows
      // for the whole scene, so its second part shows until the scene ends.
      Number.MAX_SAFE_INTEGER,
      frames => frames / context.fps,
      () => context.newId(),
    );
    if (!parts) {
      const start = item.clip?.start ?? 0;
      const end = item.clip ? `frame ${item.clip.end}` : 'the end of the scene';
      throw new Error(
        `Frame ${frame} isn't inside ${item.name}'s clip, which runs from frame ${start} to ${end}.`,
      );
    }
    const [first, rest] = parts;
    return [
      ...items.slice(0, index),
      first,
      { ...rest, name: name ?? unusedName(items, item.name) },
      ...items.slice(index + 1),
    ];
  },
});

export interface CutRangeArgs {
  /** The scene to cut, when `items` is left out. */
  scene?: string;
  /** Only these items, by id or name. */
  items?: string[];
  /** The first frame to cut, from the start of the scene. */
  from: number;
  /** The frame after the last one to cut. */
  to: number;
  /** Moves what comes after the cut back, so no gap is left. */
  ripple?: boolean;
}

export const cutRangeAction = defineAction<CutRangeArgs>({
  name: 'clip.cut',
  title: 'Cut out a range',
  description:
    "Cuts the frames from `from` up to, not including, `to` out of the clips of a scene, or of just the `items` named: a clip inside the range is deleted, one that overlaps it is trimmed, and one that spans it is split in two around it, with the second part named like split_clip names it. A video's later part skips ahead in its file, so the cut part is never played. Items without a clip show for the whole scene and are left alone, unless named in `items`. With `ripple`, every clip after the range moves back by its length, with its keyframes and the scene's caption lines, so no gap is left: the way to cut a section out of a whole edit at once.",
  apply(items, { scene, items: refs, from, to, ripple }, context) {
    return cutRange(items, {
      ...rangeTarget(items, scene, refs, context),
      from,
      to,
      ripple,
    });
  },
});

function rangeTarget(
  items: readonly EditorItem[],
  scene: string | undefined,
  refs: string[] | undefined,
  context: ActionContext,
) {
  const ids = refs?.map(ref => items[findItem(items, ref)].id);
  const where =
    scene ?? (ids ? items.find(item => item.id === ids[0])?.scene : undefined);
  if (where === undefined) {
    throw new Error('Name a `scene` or some `items` to change.');
  }
  return {
    scene: where,
    ids,
    sceneLength: context.sceneLength?.(where) ?? Number.MAX_SAFE_INTEGER,
    typeOf: (item: EditorItem) => context.itemType?.(item.type),
    framesToSeconds: (frames: number) => frames / context.fps,
    newId: () => context.newId(),
  };
}

export interface RetimeRangeArgs {
  scene?: string;
  items?: string[];
  from: number;
  to: number;
  speed: number;
}

export const retimeRangeAction = defineAction<RetimeRangeArgs>({
  name: 'clip.retime',
  title: 'Speed up or slow down a range',
  description:
    "Plays the frames from `from` up to, not including, `to` of a scene `speed` times as fast as they play now: 2 for twice as fast, 0.5 for slow motion. Every video or audio clip in the range, or just the `items` named, is split at the range's edges and its part inside gets its own speed, so its sound follows; other clips in the range, such as titles, stretch or shrink with it, and so do keyframes. Clips after the range move by the time gained or lost, like cut_range with ripple. Each part is an item of its own, so crop, zoom and effects can be set on just that part.",
  apply(items, { scene, items: refs, from, to, speed }, context) {
    return retimeRange(items, {
      ...rangeTarget(items, scene, refs, context),
      from,
      to,
      factor: speed,
    });
  },
});

export interface FreezeFrameArgs {
  scene?: string;
  items?: string[];
  frame: number;
  seconds: number;
  fps?: number;
}

export const freezeFrameAction = defineAction<FreezeFrameArgs>({
  name: 'clip.freeze',
  title: 'Freeze a frame',
  description:
    "Holds the picture at `frame` of a scene for `seconds`, as a pause: every video or audio clip showing at that frame, or just the `items` named, is split there and gets a still, silent part (speed 0) in between. Other clips showing at the frame last longer by the pause, and everything after the frame moves later by it. Pass `fps`, the project's frame rate, when it isn't 60.",
  apply(items, { scene, items: refs, frame, seconds, fps }, context) {
    return freezeFrame(items, {
      ...rangeTarget(items, scene, refs, context),
      frame,
      length: Math.round(seconds * (fps ?? context.fps)),
    });
  },
});

export interface RippleDeleteArgs {
  /** The items to delete, by id or name. */
  items: string[];
}

export const rippleDeleteAction = defineAction<RippleDeleteArgs>({
  name: 'clip.rippleDelete',
  title: 'Delete and close the gap',
  description:
    'Deletes items, then moves every clip that starts after one of them back by its length, with its keyframes, so the gap it leaves is closed. Caption lines after the gap move back too, and lines inside it are dropped. Clips that overlap a deleted one, and items without a clip, stay where they are.',
  apply(items, { items: refs }, context) {
    const ids = refs.map(ref => items[findItem(items, ref)].id);
    return rippleDelete(
      items,
      ids,
      Number.MAX_SAFE_INTEGER,
      frames => frames / context.fps,
    );
  },
});

export interface SetCaptionsArgs {
  /** A captions item. */
  id?: string;
  /** The scene whose first captions item changes, when `id` is left out. */
  scene?: string;
  cues: Cue[];
}

export const setCaptions = defineAction<SetCaptionsArgs>({
  name: 'captions.set',
  title: 'Set captions',
  description:
    "Replaces the lines of a captions item. Each cue shows `text` from `start` to `end`, in seconds from the start of the item's scene; `words` optionally times each word for highlighting. Give `id` to change a captions item, or `scene` to change that scene's first captions item, which is added when the scene has none. Pass an empty list to clear the captions.",
  apply(items, { id, scene, cues }, context) {
    const value = serializeCues(cues);
    if (id !== undefined) {
      const index = findItem(items, id);
      const item = items[index];
      if (item.type !== 'captions') {
        throw new Error(`${item.name} isn't a captions item.`);
      }
      return replaced(items, index, {
        ...item,
        values: { ...item.values, cues: value },
      });
    }
    if (scene === undefined) {
      throw new Error('Give the id of a captions item, or a scene.');
    }
    const index = items.findIndex(
      item => item.type === 'captions' && item.scene === scene,
    );
    if (index !== -1) {
      const item = items[index];
      return replaced(items, index, {
        ...item,
        values: { ...item.values, cues: value },
      });
    }
    const label = context.label?.('captions') ?? 'Captions';
    const count = items.filter(item => item.type === 'captions').length;
    return [
      ...items,
      {
        id: context.newId(),
        type: 'captions',
        name: `${label} ${count + 1}`,
        scene,
        hidden: false,
        layer: 'front',
        values: { cues: value },
      },
    ];
  },
});

export interface StyleCaptionsArgs {
  /** A captions item. */
  id: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: '400' | '500' | '700' | '900';
  /** A CSS color, such as `#ffffff`. */
  fill?: string;
  /** The outline color. */
  stroke?: string;
  /** The outline width. */
  lineWidth?: number;
  /** How each line comes in. */
  animation?: 'none' | 'fade' | 'pop';
  /** `line` shows each whole line, `words` a few words at a time. */
  display?: 'line' | 'words';
  /** How many words show at once, with `display: words`. */
  wordsAtOnce?: number;
  /** Whether the word being spoken gets its own color. */
  highlightWord?: boolean;
  /** The color of the word being spoken. */
  highlightFill?: string;
  /** Where the lines show, from the center of the canvas. */
  x?: number;
  y?: number;
  /** How wide a line gets before it wraps, in pixels; 0 for no limit. */
  maxWidth?: number;
}

export const styleCaptions = defineAction<StyleCaptionsArgs>({
  name: 'captions.style',
  title: 'Style captions',
  description:
    'Changes how a captions item looks: font size, font, weight (400, 500, 700 or 900), fill and outline colors, outline width, how each line comes in (none, fade or pop), whether it shows whole lines or a few words at a time (display line or words, with wordsAtOnce, such as 1 for word by word), whether the word being spoken is highlighted (highlightWord, in highlightFill), where the lines show (x and y from the center of the canvas), and how wide a line gets before it wraps, still centered (maxWidth in pixels, 0 for no limit). Values left out stay as they are.',
  apply(items, { id, ...style }) {
    const index = findItem(items, id);
    const item = items[index];
    if (item.type !== 'captions') {
      throw new Error(`${item.name} isn't a captions item.`);
    }
    const values = Object.fromEntries(
      Object.entries(style).filter(([, value]) => value !== undefined),
    ) as ItemValues;
    return replaced(items, index, {
      ...item,
      values: { ...item.values, ...values },
    });
  },
});

/** The actions every editor has. */
export const builtinActions = [
  addItem,
  updateItem,
  removeItem,
  groupItems,
  ungroupItems,
  arrangeItems,
  setClip,
  trimVideo,
  splitClipAction,
  cutRangeAction,
  retimeRangeAction,
  freezeFrameAction,
  rippleDeleteAction,
  setCaptions,
  styleCaptions,
  setKeyframes,
  removeKeyframes,
  animate,
  setEffect,
  removeBackground,
  addDiagram,
  styleRecording,
  zoomRecording,
  setZooms,
  makeVertical,
  addSketch,
  drawSketch,
  followPath,
  pointWithSketch,
  scribbleWipe,
];
