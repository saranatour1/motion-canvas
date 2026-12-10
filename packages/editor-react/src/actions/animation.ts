import type {
  EasingName,
  EditorItem,
  ItemValues,
  Keyframe,
} from '../items/types';
import type {ActionValue} from './builtin';
import {defineAction} from './types';

// Actions that animate items with keyframes. They only build keyframes, so
// they import no easing code and run on the server as they do in the browser.

/** Every easing a keyframe can use. */
export const easingNames = [
  'easeInOutCubic',
  'linear',
  'easeInCubic',
  'easeOutCubic',
  'easeInOutSine',
  'easeInOutBack',
  'easeOutBack',
  'easeOutElastic',
  'easeOutBounce',
  'hold',
] as const satisfies readonly EasingName[];

/** The easing a keyframe gets when none is given. */
const DEFAULT_EASING: EasingName = 'easeInOutCubic';

/** The values items have before they are changed. */
const BASE: Record<string, number> = {
  x: 0,
  y: 0,
  rotation: 0,
  scale: 1,
  opacity: 1,
};

function findIndex(items: readonly EditorItem[], id: string) {
  const index = items.findIndex(item => item.id === id);
  if (index === -1) throw new Error(`There is no item with the id ${id}.`);
  return index;
}

function frameOf(seconds: number, fps: number) {
  if (!(seconds >= 0)) throw new Error("Times can't be negative.");
  return Math.round(seconds * fps);
}

/**
 * Sets values in the keyframe at a frame, making it when there is none. A
 * given easing replaces the keyframe's.
 */
function keyed(
  item: EditorItem,
  frame: number,
  values: ItemValues,
  easing: EasingName | undefined,
  newId: () => string,
): EditorItem {
  const keyframes = item.keyframes ?? [];
  const existing = keyframes.find(keyframe => keyframe.frame === frame);
  if (existing) {
    return {
      ...item,
      keyframes: keyframes.map(keyframe =>
        keyframe === existing
          ? {
              ...keyframe,
              values: {...keyframe.values, ...values},
              easing: easing ?? keyframe.easing,
            }
          : keyframe,
      ),
    };
  }
  const added: Keyframe = {
    id: newId(),
    frame,
    values: {...values},
    easing: easing ?? DEFAULT_EASING,
  };
  return {
    ...item,
    keyframes: [...keyframes, added].sort((a, b) => a.frame - b.frame),
  };
}

export interface KeyframeArgs {
  /** Seconds into the item's scene. */
  time: number;
  /** The fields this keyframe sets, such as `x`, `scale` or `fill`. */
  values: Record<string, ActionValue>;
  /** How the values move from the keyframe before to this one. */
  easing?: (typeof easingNames)[number];
}

export interface SetKeyframesArgs {
  id: string;
  keyframes: KeyframeArgs[];
  /** The project frame rate, when it isn't the context's. */
  fps?: number;
}

export const setKeyframes = defineAction<SetKeyframesArgs>({
  name: 'keyframes.set',
  title: 'Set keyframes',
  description: `Animates an item: each keyframe sets some of its fields (such as x, y, scale, rotation, opacity or fill) at a time, in seconds into its scene. Between two keyframes that set a field, it moves from one value to the other with the later keyframe's easing: ${easingNames.join(', ')}. Numbers and hex colors move smoothly; other values switch. A keyframe at a time that already has one adds its values to it. Before its first keyframe a field holds the first value, after its last the last value. Pass \`fps\`, the project's frame rate, when it isn't 60.`,
  apply(items, {id, keyframes, fps: givenFps}, context) {
    const fps = givenFps ?? context.fps;
    const index = findIndex(items, id);
    let item = items[index];
    for (const {time, values, easing} of keyframes) {
      if (Object.keys(values).length === 0) {
        throw new Error('Each keyframe needs at least one value.');
      }
      item = keyed(item, frameOf(time, fps), values, easing, context.newId);
    }
    const next = [...items];
    next[index] = item;
    return next;
  },
});

export interface RemoveKeyframesArgs {
  id: string;
  /** Keyframes to remove, by id. All of them when left out. */
  keyframes?: string[];
  /** Only stop animating these fields, keeping the others' keyframes. */
  fields?: string[];
}

export const removeKeyframes = defineAction<RemoveKeyframesArgs>({
  name: 'keyframes.remove',
  title: 'Remove keyframes',
  description:
    "Removes an item's keyframes: the ones listed in `keyframes` by id, or all of them. With `fields`, only those fields stop being animated. A field that no keyframe sets any more keeps the value it had in the last removed keyframe that set it.",
  apply(items, {id, keyframes: ids, fields}) {
    const index = findIndex(items, id);
    const item = items[index];
    const all = [...(item.keyframes ?? [])].sort((a, b) => a.frame - b.frame);
    const targeted = (keyframe: Keyframe) =>
      ids === undefined || ids.includes(keyframe.id);
    const removes = (key: string) =>
      fields === undefined || fields.includes(key);

    const values = {...item.values};
    const kept: Keyframe[] = [];
    for (const keyframe of all) {
      if (!targeted(keyframe)) {
        kept.push(keyframe);
        continue;
      }
      const remaining: ItemValues = {};
      for (const [key, value] of Object.entries(keyframe.values)) {
        if (removes(key)) values[key] = value;
        else remaining[key] = value;
      }
      if (Object.keys(remaining).length > 0) {
        kept.push({...keyframe, values: remaining});
      }
    }
    const next = [...items];
    const {keyframes: _, ...rest} = item;
    next[index] =
      kept.length > 0 ? {...rest, values, keyframes: kept} : {...rest, values};
    return next;
  },
});

/** The kinds of motion `animate` makes. */
export const animationPresets = [
  'bounce',
  'pulse',
  'shake',
  'sway',
  'spin',
] as const;

type Preset = (typeof animationPresets)[number];

/** A preset's keys within one beat: where, from 0 to 1, and how far. */
interface PresetShape {
  field: string;
  amount: number;
  /** The beat's keys, `at` from 0 to 1, `by` times the amount. */
  keys: {at: number; by: number; easing: EasingName}[];
  /** Whether each beat adds to the last, as spins do. */
  adds?: boolean;
  /** Whether the amount multiplies the base value instead of adding to it. */
  scales?: boolean;
}

const PRESETS: Record<Preset, PresetShape> = {
  // Up is negative y.
  bounce: {
    field: 'y',
    amount: 40,
    keys: [
      {at: 0.5, by: -1, easing: 'easeOutCubic'},
      {at: 1, by: 0, easing: 'easeInCubic'},
    ],
  },
  pulse: {
    field: 'scale',
    amount: 0.2,
    scales: true,
    keys: [
      {at: 0.4, by: 1, easing: 'easeOutCubic'},
      {at: 1, by: 0, easing: 'easeInOutSine'},
    ],
  },
  shake: {
    field: 'x',
    amount: 10,
    keys: [
      {at: 0.25, by: 1, easing: 'linear'},
      {at: 0.5, by: -1, easing: 'linear'},
      {at: 0.75, by: 1, easing: 'linear'},
      {at: 1, by: 0, easing: 'linear'},
    ],
  },
  sway: {
    field: 'rotation',
    amount: 15,
    keys: [
      {at: 0.25, by: 1, easing: 'easeOutCubic'},
      {at: 0.75, by: -1, easing: 'easeInOutSine'},
      {at: 1, by: 0, easing: 'easeInCubic'},
    ],
  },
  spin: {
    field: 'rotation',
    amount: 360,
    adds: true,
    keys: [{at: 1, by: 1, easing: 'easeInOutCubic'}],
  },
};

export interface AnimateArgs {
  /** The items to animate, in the order a wave or sequence goes through. */
  ids: string[];
  preset: Preset;
  /** Seconds into the scene of the first beat. Ignored with `times`. */
  start?: number;
  /** Beats per minute, so each beat lasts 60 / bpm seconds. */
  bpm?: number;
  /** How many beats. Ignored with `times`. */
  beats?: number;
  /** When each beat starts, in seconds, in place of `start`, `bpm` and `beats`. */
  times?: number[];
  /** How long each motion lasts, in seconds. A beat by default. */
  duration?: number;
  /**
   * `together` moves every item on every beat. `sequence` moves one item per
   * beat, going through `ids` in turn.
   */
  order?: 'together' | 'sequence';
  /** Seconds each item starts after the one before, for a wave. */
  stagger?: number;
  /** How far: pixels for bounce and shake, degrees for sway and spin, a fraction of the size for pulse. */
  amount?: number;
  fps?: number;
}

export const animate = defineAction<AnimateArgs>({
  name: 'animation.add',
  title: 'Animate items',
  description:
    "Adds a ready-made motion to items as keyframes, on a beat: bounce (jumps up), pulse (grows and shrinks), shake (side to side), sway (rocks), spin (turns once). Give the beats as `times` in seconds, or as `start`, `bpm` and `beats` (one beat by default, of 0.5 s without `bpm`). `order: 'sequence'` moves one item per beat in turn; `stagger` delays each item after the one before, for a wave. `amount` is how far: pixels for bounce and shake, degrees for sway and spin, a fraction of the size for pulse. Each motion lasts `duration` seconds, a beat by default. Other keyframes stay, and keyframe ids show in get_keyframes. Pass `fps`, the project's frame rate, when it isn't 60.",
  apply(items, args, context) {
    const fps = args.fps ?? context.fps;
    const shape = PRESETS[args.preset];
    if (!shape) throw new Error(`There is no preset named ${args.preset}.`);
    if (args.ids.length === 0) throw new Error('Name at least one item.');
    if (args.bpm !== undefined && !(args.bpm > 0)) {
      throw new Error('`bpm` must be above 0.');
    }
    const beat = args.bpm ? 60 / args.bpm : 0.5;
    const times =
      args.times ??
      Array.from(
        {length: Math.max(1, Math.round(args.beats ?? 1))},
        (_, index) => (args.start ?? 0) + index * beat,
      );
    const duration = args.duration ?? beat;
    if (!(duration > 0)) throw new Error('`duration` must be above 0.');
    const steps = shape.keys.length;
    if (Math.round(duration * fps) < steps) {
      throw new Error(
        `A ${args.preset} needs at least ${steps} frames; make \`duration\` longer.`,
      );
    }
    const amount = args.amount ?? shape.amount;
    const stagger = args.stagger ?? 0;
    const sequence = args.order === 'sequence';

    const next = [...items];
    args.ids.forEach((id, position) => {
      const index = findIndex(next, id);
      let item = next[index];
      const stored = item.values[shape.field];
      const base = typeof stored === 'number' ? stored : BASE[shape.field];
      let turns = 0;
      times.forEach((time, beatIndex) => {
        if (sequence && beatIndex % args.ids.length !== position) return;
        const begin = time + position * stagger;
        const origin = shape.adds ? base + turns * amount : base;
        const valueAt = (by: number) =>
          shape.scales ? base * (1 + by * amount) : origin + by * amount;
        item = keyed(
          item,
          frameOf(begin, fps),
          {[shape.field]: valueAt(0)},
          undefined,
          context.newId,
        );
        for (const key of shape.keys) {
          item = keyed(
            item,
            frameOf(begin + key.at * duration, fps),
            {[shape.field]: valueAt(key.by)},
            key.easing,
            context.newId,
          );
        }
        turns += 1;
      });
      next[index] = item;
    });
    return next;
  },
});
