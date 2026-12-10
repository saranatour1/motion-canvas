import {v} from 'convex/values';
import {serializeCues} from '../items/captions';
import type {EditorItem, ItemValues} from '../items/types';
import {defineAction} from './types';

const vValue = v.union(v.string(), v.number(), v.boolean());

function find(items: readonly EditorItem[], id: string) {
  const index = items.findIndex(item => item.id === id);
  if (index === -1) throw new Error(`There is no item with the id ${id}.`);
  return index;
}

function replaced(
  items: readonly EditorItem[],
  index: number,
  item: EditorItem,
): EditorItem[] {
  const next = [...items];
  next[index] = item;
  return next;
}

export const addItem = defineAction({
  name: 'item.add',
  title: 'Add an item',
  description:
    "Adds an item of a type, such as rect, circle, text, image or video, to a scene. Values left out take the type's defaults. Returns with the item last in its scene, so it shows in front.",
  args: {
    type: v.string(),
    scene: v.string(),
    values: v.optional(v.record(v.string(), vValue)),
    name: v.optional(v.string()),
    layer: v.optional(v.union(v.literal('front'), v.literal('back'))),
    id: v.optional(v.string()),
  },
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
    };
    return [...items, item];
  },
});

export const updateItem = defineAction({
  name: 'item.update',
  title: 'Change an item',
  description:
    "Changes an item's name, whether it is hidden, or some of its values. Values given replace the item's values for the whole scene; keyframed values keep their keyframes.",
  args: {
    id: v.string(),
    name: v.optional(v.string()),
    hidden: v.optional(v.boolean()),
    values: v.optional(v.record(v.string(), vValue)),
  },
  apply(items, {id, name, hidden, values}) {
    const index = find(items, id);
    const item = items[index];
    return replaced(items, index, {
      ...item,
      ...(name === undefined ? {} : {name}),
      ...(hidden === undefined ? {} : {hidden}),
      values: {...item.values, ...(values as ItemValues | undefined)},
    });
  },
});

export const removeItem = defineAction({
  name: 'item.remove',
  title: 'Delete an item',
  description: 'Deletes an item, with its keyframes.',
  args: {id: v.string()},
  apply(items, {id}) {
    find(items, id);
    return items.filter(item => item.id !== id);
  },
});

export const setClip = defineAction({
  name: 'clip.set',
  title: 'Set when an item shows',
  description:
    "Sets the frames an item shows between in its scene: from `start` up to, not including, `end`. Frames count from the scene's first frame. Leave both out to show the item for the whole scene.",
  args: {
    id: v.string(),
    start: v.optional(v.number()),
    end: v.optional(v.number()),
  },
  apply(items, {id, start, end}) {
    const index = find(items, id);
    const {clip: _, ...item} = items[index];
    if (start === undefined && end === undefined) {
      return replaced(items, index, item);
    }
    const from = Math.max(0, Math.round(start ?? 0));
    const to = Math.round(end ?? Number.MAX_SAFE_INTEGER);
    if (!(to > from)) throw new Error('The end must come after the start.');
    return replaced(items, index, {...item, clip: {start: from, end: to}});
  },
});

export const trimVideo = defineAction({
  name: 'video.trim',
  title: 'Trim a video',
  description:
    "Plays only part of a video item: from `from` to `to`, in seconds of the video file. The item keeps the frame it starts on in its scene, and shows for as long as that part lasts. The file itself is not changed. Pass `fps`, the project's frame rate, when it isn't 60.",
  args: {
    id: v.string(),
    from: v.number(),
    to: v.number(),
    fps: v.optional(v.number()),
  },
  apply(items, {id, from, to, fps: givenFps}, context) {
    const fps = givenFps ?? context.fps;
    const index = find(items, id);
    const item = items[index];
    if (item.type !== 'video') throw new Error(`${item.name} isn't a video.`);
    if (!(from >= 0 && to > from)) {
      throw new Error(
        "`to` must come after `from`, and `from` can't be negative.",
      );
    }
    const start = item.clip?.start ?? 0;
    return replaced(items, index, {
      ...item,
      values: {...item.values, start: from},
      clip: {start, end: start + Math.max(1, Math.round((to - from) * fps))},
    });
  },
});

const vTimed = {start: v.number(), end: v.number(), text: v.string()};

export const setCaptions = defineAction({
  name: 'captions.set',
  title: 'Set captions',
  description:
    "Replaces the lines of a captions item. Each cue shows `text` from `start` to `end`, in seconds from the start of the item's scene; `words` optionally times each word for highlighting. Give `id` to change a captions item, or `scene` to change that scene's first captions item, which is added when the scene has none. Pass an empty list to clear the captions.",
  args: {
    id: v.optional(v.string()),
    scene: v.optional(v.string()),
    cues: v.array(
      v.object({...vTimed, words: v.optional(v.array(v.object(vTimed)))}),
    ),
  },
  apply(items, {id, scene, cues}, context) {
    const value = serializeCues(cues);
    if (id !== undefined) {
      const index = find(items, id);
      const item = items[index];
      if (item.type !== 'captions') {
        throw new Error(`${item.name} isn't a captions item.`);
      }
      return replaced(items, index, {
        ...item,
        values: {...item.values, cues: value},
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
        values: {...item.values, cues: value},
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
        values: {cues: value},
      },
    ];
  },
});

/** The actions every editor has. */
export const builtinActions = [
  addItem,
  updateItem,
  removeItem,
  setClip,
  trimVideo,
  setCaptions,
];
