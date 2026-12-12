import {unusedName} from '../items/clips';
import {findEffect, withEffect} from '../items/effects';
import {findItem} from '../items/find';
import type {EditorItem} from '../items/types';
import {
  type Region,
  type VerticalLayout,
  verticalFrame,
} from '../items/vertical';
import {type KeyframeArgs, removeKeyframes, setKeyframes} from './animation';
import {defineAction} from './types';

/** The looks a backdrop can have. */
export const backdropLooks = ['gradient', 'color', 'image'] as const;

export interface StyleRecordingArgs {
  /** The video item to style. */
  id: string;
  /** The size of the scene, 1920 by 1080 when left out. */
  sceneWidth?: number;
  sceneHeight?: number;
  /** The video's width over its height, 16:9 when left out. */
  aspect?: number;
  /** The space left around the video, as a share of the scene, 0.08 by default. */
  padding?: number;
  /** The video's corner radius in pixels, about 1/80 of its width by default. */
  radius?: number;
  /** Whether the video gets a soft drop shadow. True by default. */
  shadow?: boolean;
  /**
   * The backdrop behind it. Its values are those of a `backdrop` item:
   * `look`, `color`, `color2`, `angle`, `src` and `blur`. A backdrop the
   * scene already has is changed rather than added again.
   */
  backdrop?: {
    look?: (typeof backdropLooks)[number];
    color?: string;
    color2?: string;
    angle?: number;
    src?: string;
    blur?: number;
  };
}

/**
 * Makes a video look like a polished product demo: centered with room
 * around it, rounded corners, a soft shadow, on a backdrop that covers the
 * scene.
 */
export const styleRecording = defineAction<StyleRecordingArgs>({
  name: 'recording.style',
  title: 'Style as a screen recording',
  description:
    "Makes a video item look like a polished product demo: centers it with room around it (`padding`, a share of the scene, 0.08 by default), rounds its corners (`radius`), gives it a soft drop shadow (`shadow`, true by default), and puts a `backdrop` item behind it that covers the scene, with a gradient, a color or a picture (`backdrop`: {look, color, color2, angle, src, blur}). A backdrop the scene already has is changed instead of adding another. Pass the video's `aspect` (width / height) when it isn't 16:9, and the scene size when it isn't 1920 x 1080. Zoom into the recording after with the video's own fields.",
  apply(items, args, context) {
    const index = findItem(items, args.id);
    const video = items[index];
    if (video.type !== 'video') {
      throw new Error(`${video.name} is not a video item.`);
    }
    const sceneWidth = positive(args.sceneWidth, 1920);
    const sceneHeight = positive(args.sceneHeight, 1080);
    const aspect = positive(args.aspect, 16 / 9);
    const padding = Math.min(Math.max(args.padding ?? 0.08, 0), 0.45);
    const width = Math.round(
      Math.min(
        sceneWidth * (1 - 2 * padding),
        sceneHeight * (1 - 2 * padding) * aspect,
      ),
    );
    const radius = Math.max(0, args.radius ?? Math.round(width / 80));

    let styled: EditorItem = {
      ...video,
      values: {
        ...video.values,
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        width,
        radius,
      },
    };
    if (args.shadow !== false) {
      styled = withEffect(styled, findEffect('dropShadow'), {
        'fx.dropShadow.color': '#0f172a59',
        'fx.dropShadow.blur': Math.round(width / 24),
        'fx.dropShadow.x': 0,
        'fx.dropShadow.y': Math.round(width / 64),
      });
    }

    const next = [...items];
    next[index] = styled;

    const backdropValues = Object.fromEntries(
      Object.entries(args.backdrop ?? {}).filter(
        ([, value]) => value !== undefined,
      ),
    ) as Record<string, string | number>;
    const existing = next.findIndex(
      item => item.scene === video.scene && item.type === 'backdrop',
    );
    if (existing !== -1) {
      next[existing] = {
        ...next[existing],
        hidden: false,
        values: {...next[existing].values, ...backdropValues},
      };
      return next;
    }

    // Behind everything else of the scene: first of its items, and behind
    // what the scene's own code draws.
    const label = context.label?.('backdrop') ?? 'Backdrop';
    const backdrop: EditorItem = {
      id: context.newId(),
      type: 'backdrop',
      name: label,
      scene: video.scene,
      hidden: false,
      layer: 'back',
      values: backdropValues,
    };
    const first = next.findIndex(item => item.scene === video.scene);
    next.splice(first === -1 ? next.length : first, 0, backdrop);
    return next;
  },
});

function positive(value: number | undefined, fallback: number) {
  return value !== undefined && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

export interface ZoomRecordingArgs {
  /** The image or video item to zoom into. */
  id: string;
  /** When the zoom is all the way in, in seconds into the item's scene. */
  time: number;
  /** How long it stays zoomed in, in seconds. 2 by default. */
  hold?: number;
  /** How far in it zooms: 2 shows half the width. 2 by default. */
  zoom?: number;
  /** The point to zoom into, in percent of the picture. The item's own by default. */
  focusX?: number;
  focusY?: number;
  /** How long zooming in and back out takes, in seconds. 0.6 by default. */
  transition?: number;
  /** The project frame rate, when it isn't the context's. */
  fps?: number;
}

/**
 * Zooms into a point of an image or a video for a while and back out, with
 * smooth easing, as a product demo zooms into what is being clicked.
 */
export const zoomRecording = defineAction<ZoomRecordingArgs>({
  name: 'recording.zoom',
  title: 'Zoom into a recording',
  description:
    "Zooms into a point of an image or a video item and back out, with smooth easing, as a product demo zooms into what is being clicked. `time` is when it is all the way in, in seconds into the scene (at least `transition`); it stays in for `hold` seconds (2), zooms `zoom` times (2: half the width shows), and moving in and out takes `transition` seconds (0.6). `focusX` and `focusY` are the point, in percent of the picture from its top left (the item's own focus when left out). It sets keyframes on the item's zoom, focusX and focusY fields, which set_keyframes can change after; add several zooms one after another for a tour of a screen recording.",
  apply(items, args, context) {
    const index = findItem(items, args.id);
    const item = items[index];
    if (item.type !== 'video' && item.type !== 'image') {
      throw new Error(`${item.name} is not an image or a video item.`);
    }
    const zoom = Math.min(Math.max(args.zoom ?? 2, 1), 10);
    const hold = Math.max(args.hold ?? 2, 0);
    const transition = Math.max(args.transition ?? 0.6, 0.05);
    const focus = {
      focusX: args.focusX ?? Number(item.values.focusX ?? 50),
      focusY: args.focusY ?? Number(item.values.focusY ?? 50),
    };
    // Fully in no sooner than the zoom in takes, from the start of the scene.
    const time = Math.max(args.time, transition);
    const keyframes: KeyframeArgs[] = [
      {time: time - transition, values: {zoom: 1, ...focus}},
      {time, values: {zoom, ...focus}, easing: 'easeInOutCubic'},
      {time: time + hold, values: {zoom, ...focus}, easing: 'linear'},
      {
        time: time + hold + transition,
        values: {zoom: 1, ...focus},
        easing: 'easeInOutCubic',
      },
    ];
    return setKeyframes.apply(
      items,
      {id: item.id, keyframes, fps: args.fps},
      context,
    );
  },
});

export interface SetZoomsArgs {
  /** The image or video item. */
  id: string;
  /**
   * The zooms, each as `recording.zoom` takes them: `time` when it is all
   * the way in, in seconds into the scene, `hold`, `zoom`, `focusX` and
   * `focusY`. They should not overlap.
   */
  zooms: Omit<ZoomRecordingArgs, 'id' | 'fps'>[];
  /** The project frame rate, when it isn't the context's. */
  fps?: number;
}

/**
 * Replaces an item's zooms with a list of them, such as the ones auto zoom
 * finds where a screen recording moves.
 */
export const setZooms = defineAction<SetZoomsArgs>({
  name: 'recording.zooms',
  title: 'Set the zooms of a recording',
  description:
    'Replaces all the zooms of an image or a video item with a list of them, for a tour of a screen recording: each one zooms into a point and back out, like zoom_recording, with `time` (when it is all the way in, in seconds into the scene), and optional `hold`, `zoom`, `focusX`, `focusY` and `transition`. Keep them apart by at least two transitions. An empty list takes every zoom off.',
  apply(items, {id, zooms, fps}, context) {
    const index = findItem(items, id);
    const item = items[index];
    let next = removeKeyframes.apply(
      items,
      {id: item.id, fields: ['zoom', 'focusX', 'focusY']},
      context,
    );
    const cleared = next[index];
    next[index] = {
      ...cleared,
      values: {...cleared.values, zoom: 1},
    };
    for (const zoom of zooms) {
      next = zoomRecording.apply(next, {...zoom, id: item.id, fps}, context);
    }
    return next;
  },
});

export interface MakeVerticalArgs {
  /** The video item to reframe. */
  id: string;
  /**
   * The part of the picture to keep, such as the speakers' cameras without
   * the chat beside them, in percent from the picture's top left. All of it
   * when left out.
   */
  region?: Partial<Region>;
  /**
   * Each speaker's own box, in the same percent, in the order they stack
   * from the top. Takes the place of `region`.
   */
  speakers?: Partial<Region>[];
  /** How the part fills the frame. Picked from the part's shape when left out. */
  layout?: VerticalLayout;
  /** The size of the frame, 1080 by 1920 when left out. */
  sceneWidth?: number;
  sceneHeight?: number;
  /** The video's width over its height, 16:9 when left out. */
  aspect?: number;
}

/** The fields reframing sets, so keyframes on them would undo it. */
const framedFields = [
  'x',
  'y',
  'width',
  'scale',
  'rotation',
  'radius',
  'zoom',
  'focusX',
  'focusY',
  'cropTop',
  'cropRight',
  'cropBottom',
  'cropLeft',
];

/** An item with no keyframe setting any of some fields. */
function withoutKeyframesOn(item: EditorItem, fields: string[]): EditorItem {
  if (!item.keyframes?.length) return item;
  const keyframes = item.keyframes
    .map(keyframe => ({
      ...keyframe,
      values: Object.fromEntries(
        Object.entries(keyframe.values).filter(
          ([key]) => !fields.includes(key),
        ),
      ),
    }))
    .filter(keyframe => Object.keys(keyframe.values).length > 0);
  return {...item, keyframes};
}

const percent = (share: number) => Math.round(share * 10000) / 100;

/**
 * Turns a wide video into a vertical one: keeps the part with the speakers,
 * crops the rest, lays it out in the taller frame and puts the scene's
 * captions centered across it.
 */
export const makeVertical = defineAction<MakeVerticalArgs>({
  name: 'recording.vertical',
  title: 'Make a video vertical',
  description:
    "Turns a wide video item into a vertical one, such as a podcast stream with a chat on the side into a 9:16 short. `region` is the part of the picture to keep ({x, y, width, height} in percent from its top left; all of it when left out), such as the speakers' cameras without the chat. `layout` is how it fills the frame: `fill` crops a window of the frame's shape around the part (one speaker), `split` stacks the part's left and right halves, each filling half the frame (two speakers side by side; it adds a muted copy of the video for the bottom half), and `fit` keeps the part whole across the frame with the captions under it. Left out, a wide part splits and a tall one fills. Better than `region` when the speakers aren't exactly in the left and right halves: pass `speakers`, each speaker's own box (same percent; up to three, in the order they stack from the top), and each gets its own band of the frame, framed on them, with the captions on the seam under the first; one speaker fills the frame around them. Find the boxes by looking: get_frame with `item` shows the video's whole picture with a percent grid. When who is on screen changes, split_clip the video at those frames first and call this on each part with its own speakers. Every captions item in the video's scene moves to the middle of the frame across, with lines wrapping to fit. Call set_video_size with 1080×1920 first; pass sceneWidth and sceneHeight for another size, and the video's `aspect` (width / height) when it isn't 16:9.",
  apply(items, args, context) {
    const index = findItem(items, args.id);
    const video = items[index];
    if (video.type !== 'video') {
      throw new Error(`${video.name} is not a video item.`);
    }
    const frameWidth = positive(args.sceneWidth, 1080);
    const frameHeight = positive(args.sceneHeight, 1920);
    const frame = verticalFrame({
      region: args.region,
      speakers: args.speakers,
      aspect: positive(args.aspect, 16 / 9),
      frameWidth,
      frameHeight,
      layout: args.layout,
    });

    const base = withoutKeyframesOn(video, framedFields);
    const placed = frame.pieces.map((piece, at): EditorItem => ({
      ...base,
      ...(at === 0
        ? {}
        : {
            id: context.newId(),
            name: unusedName(items, video.name),
            keyframes: base.keyframes?.map(keyframe => ({
              ...keyframe,
              id: context.newId(),
            })),
          }),
      values: {
        ...base.values,
        x: Math.round(piece.x),
        y: Math.round(piece.y),
        width: Math.round(piece.width),
        scale: 1,
        rotation: 0,
        radius: 0,
        zoom: 1,
        cropTop: percent(piece.crop.cropTop),
        cropRight: percent(piece.crop.cropRight),
        cropBottom: percent(piece.crop.cropBottom),
        cropLeft: percent(piece.crop.cropLeft),
        // One sound is enough: the copies play without it.
        ...(at === 0 ? {} : {muted: true}),
      },
    }));

    const next: EditorItem[] = [];
    items.forEach((item, at) => {
      if (at === index) {
        next.push(...placed);
        return;
      }
      if (item.scene === video.scene && item.type === 'captions') {
        const captions = withoutKeyframesOn(item, ['x', 'y']);
        next.push({
          ...captions,
          values: {
            ...captions.values,
            x: frame.captions.x,
            y: frame.captions.y,
            maxWidth: frame.captions.maxWidth,
          },
        });
        return;
      }
      next.push(item);
    });

    // Kept whole, the part leaves room around it: a dark backdrop fills it.
    if (
      frame.layout === 'fit' &&
      !next.some(item => item.scene === video.scene && item.type === 'backdrop')
    ) {
      const first = next.findIndex(item => item.scene === video.scene);
      next.splice(first === -1 ? next.length : first, 0, {
        id: context.newId(),
        type: 'backdrop',
        name: context.label?.('backdrop') ?? 'Backdrop',
        scene: video.scene,
        hidden: false,
        layer: 'back',
        values: {look: 'color', color: '#0b0b0f'},
      });
    }
    return next;
  },
});
