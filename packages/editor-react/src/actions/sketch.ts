import { findItem } from '../items/find';
import {
  SKETCH_DEFAULTS,
  type SketchPoint,
  type SketchShape,
  centered,
  formatPoints,
  isBoxed,
  pointAlong,
  sketchPoints,
  sketchShapes,
  toScene,
} from '../items/sketch';
import type { EasingName, EditorItem, ItemValues } from '../items/types';
import { addItem } from './builtin';
import { setKeyframes } from './animation';
import { type ActionContext, defineAction } from './types';

export { sketchShapes };
export const sketchPaces = ['smooth', 'steady'] as const;
export const sketchDrawModes = ['on', 'off'] as const;

type Pace = (typeof sketchPaces)[number];

const easingOf = (pace: Pace | undefined): EasingName =>
  pace === 'steady' ? 'linear' : 'easeInOutCubic';

const eased = (pace: Pace | undefined, t: number) =>
  pace === 'steady'
    ? t
    : t < 0.5
      ? 4 * t * t * t
      : 1 - Math.pow(-2 * t + 2, 3) / 2;

const seconds = (value: number | undefined, fallback: number, what: string) => {
  const result = value ?? fallback;
  if (!(result > 0)) throw new Error(`The ${what} has to be more than 0.`);
  return result;
};

const newSeed = (items: readonly EditorItem[]) =>
  (items.filter(item => item.type === 'sketch').length * 7919 + 17) % 9973;

function sketchOf(items: readonly EditorItem[], id: string) {
  const item = items[findItem(items, id)];
  if (item.type !== 'sketch') {
    throw new Error(`${item.name} is a ${item.type}, not a sketch.`);
  }
  return item;
}

function valuesOf(item: EditorItem, context: ActionContext): ItemValues {
  return { ...context.itemType?.(item.type)?.defaults, ...item.values };
}

export interface AddSketchArgs {
  scene: string;
  shape: SketchShape;
  points?: number[][];
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  stroke?: string;
  lineWidth?: number;
  roughness?: number;
  opacity?: number;
  name?: string;
  id?: string;
  drawAt?: number;
  drawFor?: number;
  pace?: Pace;
  fps?: number;
}

export const addSketch = defineAction<AddSketchArgs>({
  name: 'sketch.add',
  title: 'Add a sketch',
  description: `Draws on a scene in a hand-drawn style, to point at something: shape is ${sketchShapes.join(', ')}. pen, highlighter, line and arrow follow \`points\`, a list of [x, y] in scene pixels from the center of the canvas (line and arrow use the first and last); ellipse, rectangle and scribble are centered on \`x\`, \`y\` with \`width\` and \`height\`. roughness (0 to 3, 1 by default) sets how hand-drawn it looks. Pass \`drawAt\` (seconds into the scene) to have it draw itself on over \`drawFor\` seconds (1 by default); its \`end\` (drawn) and \`start\` (erased) values, from 0 to 1, can also be keyframed.`,
  apply(items, args, context) {
    const shape = args.shape;
    if (!sketchShapes.includes(shape)) {
      throw new Error(`The shape has to be one of ${sketchShapes.join(', ')}.`);
    }
    const values: ItemValues = {
      ...SKETCH_DEFAULTS[shape],
      shape,
      seed: newSeed(items),
      roughness: args.roughness ?? 1,
      ...(args.stroke === undefined ? {} : { stroke: args.stroke }),
      ...(args.lineWidth === undefined ? {} : { lineWidth: args.lineWidth }),
      ...(args.opacity === undefined ? {} : { opacity: args.opacity }),
    };
    if (isBoxed(shape)) {
      Object.assign(values, {
        x: args.x ?? 0,
        y: args.y ?? 0,
        width: args.width ?? 360,
        height: args.height ?? 220,
        points: '',
      });
    } else {
      const given = (args.points ?? []).filter(
        point =>
          point.length >= 2 &&
          Number.isFinite(point[0]) &&
          Number.isFinite(point[1]),
      );
      if (given.length < 2) {
        throw new Error(`A ${shape} needs at least two points.`);
      }
      const { center, points } = centered(
        given.map(([x, y]) => [x, y] as SketchPoint),
      );
      Object.assign(values, {
        x: center.x,
        y: center.y,
        points: formatPoints(points),
      });
    }
    const id = args.id ?? context.newId();
    let next = addItem.apply(
      items,
      {
        type: 'sketch',
        scene: args.scene,
        id,
        values,
        ...(args.name === undefined ? {} : { name: args.name }),
      },
      context,
    );
    if (args.drawAt !== undefined) {
      next = drawSketch.apply(
        next,
        {
          id,
          mode: 'on',
          time: args.drawAt,
          duration: args.drawFor,
          pace: args.pace,
          fps: args.fps,
        },
        context,
      );
    }
    return next;
  },
});

export interface DrawSketchArgs {
  id: string;
  mode?: (typeof sketchDrawModes)[number];
  time: number;
  duration?: number;
  pace?: Pace;
  fps?: number;
}

export const drawSketch = defineAction<DrawSketchArgs>({
  name: 'sketch.draw',
  title: 'Draw a sketch on or off',
  description:
    'Animates a sketch like a marker: mode `on` (the default) draws it in from its first point to its last over `duration` seconds (1 by default) starting `time` seconds into its scene; `off` erases it the same way, from its first point. pace is smooth (eases in and out, the default) or steady.',
  apply(items, { id, mode = 'on', time, duration, pace, fps }, context) {
    sketchOf(items, id);
    const length = seconds(duration, 1, 'duration');
    const key = mode === 'off' ? 'start' : 'end';
    return setKeyframes.apply(
      items,
      {
        id,
        fps,
        keyframes: [
          { time, values: { [key]: 0 } },
          { time: time + length, values: { [key]: 1 }, easing: easingOf(pace) },
        ],
      },
      context,
    );
  },
});

export interface FollowPathArgs {
  id: string;
  path: string;
  time: number;
  duration?: number;
  pace?: Pace;
  turn?: boolean;
  fps?: number;
}

export const followPath = defineAction<FollowPathArgs>({
  name: 'sketch.follow',
  title: 'Move along a sketch',
  description:
    "Moves any item, such as a pointer, along a sketch's line, from its first point to its last, over `duration` seconds (1 by default) starting `time` seconds into the scene, by keyframing its x and y. pace is smooth (the default, matching sketch.draw's) or steady. turn: true also turns the item to face the way it goes. Run it with the same time, duration and pace as sketch.draw to make a pointer that draws the line.",
  apply(
    items,
    { id, path, time, duration, pace, turn, fps: givenFps },
    context,
  ) {
    const sketch = sketchOf(items, path);
    const mover = items[findItem(items, id)];
    if (mover.id === sketch.id) {
      throw new Error("A sketch can't move along itself.");
    }
    const length = seconds(duration, 1, 'duration');
    const fps = givenFps ?? context.fps;
    const values = valuesOf(sketch, context);
    const points = toScene(values, sketchPoints(values));
    const steps = Math.max(2, Math.round(length * 12));
    const keyframes = [];
    for (let step = 0; step <= steps; step++) {
      const at = pointAlong(points, eased(pace, step / steps));
      keyframes.push({
        time: time + (length * step) / steps,
        values: {
          x: Math.round(at.x * 10) / 10,
          y: Math.round(at.y * 10) / 10,
          ...(turn ? { rotation: Math.round(at.angle * 10) / 10 } : {}),
        },
        easing: 'linear' as const,
      });
    }
    return setKeyframes.apply(items, { id, keyframes, fps }, context);
  },
});

export interface ScribbleWipeArgs {
  scene: string;
  time: number;
  duration?: number;
  nextScene?: string;
  stroke?: string;
  width?: number;
  height?: number;
  lineWidth?: number;
  roughness?: number;
  fps?: number;
}

export const scribbleWipe = defineAction<ScribbleWipeArgs>({
  name: 'sketch.wipe',
  title: 'Add a scribble wipe',
  description:
    'A transition: a thick hand-drawn scribble covers the whole frame, then uncovers it, as if wiped with a marker. The frame is fully covered `time` seconds into `scene`, and the wipe takes `duration` seconds in all (1 by default). To go from one scene to the next, set `time` to the length of `scene` and give `nextScene`: it covers the end of one and uncovers the start of the other. width and height are the video size (1920 by 1080 by default); lineWidth sets how thick the marker is.',
  apply(items, args, context) {
    const fps = args.fps ?? context.fps;
    const length = seconds(args.duration, 1, 'duration');
    const half = length / 2;
    const height = args.height ?? 1080;
    const values: ItemValues = {
      ...SKETCH_DEFAULTS.scribble,
      shape: 'scribble',
      x: 0,
      y: 0,
      width: args.width ?? 1920,
      height,
      points: '',
      seed: newSeed(items),
      roughness: args.roughness ?? 1,
      lineWidth: args.lineWidth ?? Math.round(height / 4.5),
      stroke: args.stroke ?? '#facc15',
    };
    const frame = (time: number) => Math.max(0, Math.round(time * fps));
    const coverFrom = Math.max(0, args.time - half);
    const label = 'Scribble wipe';
    const add = (
      list: EditorItem[],
      scene: string,
      id: string,
      start: number,
      end: number,
    ): EditorItem[] => {
      const added = addItem.apply(
        list,
        { type: 'sketch', scene, id, name: label, values },
        context,
      );
      return added.map(item =>
        item.id === id ? { ...item, clip: { start, end } } : item,
      );
    };
    const coverId = context.newId();
    const across = args.nextScene !== undefined;
    let next = add(
      [...items],
      args.scene,
      coverId,
      frame(coverFrom),
      across ? frame(args.time) + 1 : frame(args.time + half),
    );
    next = setKeyframes.apply(
      next,
      {
        id: coverId,
        fps,
        keyframes: [
          { time: coverFrom, values: { end: 0 } },
          { time: args.time, values: { end: 1 }, easing: 'easeInCubic' },
          ...(across
            ? []
            : [
                { time: args.time, values: { start: 0 } },
                {
                  time: args.time + half,
                  values: { start: 1 },
                  easing: 'easeOutCubic' as const,
                },
              ]),
        ],
      },
      context,
    );
    if (args.nextScene !== undefined) {
      const uncoverId = context.newId();
      next = add(next, args.nextScene, uncoverId, 0, frame(half));
      next = setKeyframes.apply(
        next,
        {
          id: uncoverId,
          fps,
          keyframes: [
            { time: 0, values: { start: 0 } },
            { time: half, values: { start: 1 }, easing: 'easeOutCubic' },
          ],
        },
        context,
      );
    }
    return next;
  },
});

export const pointerLooks = ['cursor', 'dot', 'ring'] as const;

export interface PointWithSketchArgs {
  id: string;
  time: number;
  duration?: number;
  pace?: Pace;
  look?: (typeof pointerLooks)[number];
  pointer?: string;
  fps?: number;
}

export const pointWithSketch = defineAction<PointWithSketchArgs>({
  name: 'sketch.point',
  title: 'Draw a sketch with a pointer',
  description: `Draws a sketch on, starting \`time\` seconds into its scene over \`duration\` seconds (1 by default), with a pointer at the tip of the line as if it were drawing it. look is ${pointerLooks.join(', ')} (cursor by default). The pointer is a new \`pointer\` item that shows only while it draws, or pass \`pointer\` to move an item you already have.`,
  apply(items, { id, time, duration, pace, look, pointer, fps }, context) {
    const sketch = sketchOf(items, id);
    const length = seconds(duration, 1, 'duration');
    const rate = fps ?? context.fps;
    let next = drawSketch.apply(
      items,
      { id, mode: 'on', time, duration: length, pace, fps },
      context,
    );
    let mover = pointer;
    if (mover === undefined) {
      mover = context.newId();
      next = addItem
        .apply(
          next,
          {
            type: 'pointer',
            scene: sketch.scene,
            id: mover,
            layer: sketch.layer,
            values: { look: look ?? 'cursor' },
          },
          context,
        )
        .map(item =>
          item.id === mover
            ? {
                ...item,
                clip: {
                  start: Math.round(time * rate),
                  end: Math.round((time + length + 0.5) * rate),
                },
              }
            : item,
        );
    }
    return followPath.apply(
      next,
      { id: mover, path: id, time, duration: length, pace, fps },
      context,
    );
  },
});
