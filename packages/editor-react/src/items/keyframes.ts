import { defaultEasing, ease, isEasingName } from './easings';
import { effectField } from './effects/fields';
import type {
  EasingName,
  EditorItem,
  ItemField,
  ItemType,
  ItemValue,
  ItemValues,
  Keyframe,
} from './types';

/**
 * Keyframes, and how an item's values follow them.
 *
 * @remarks
 * Each keyframe sets some of an item's fields at one frame of its scene. The
 * keyframes that set a field make up that field's track: before the first one
 * the field holds the first value, after the last one the last value, and in
 * between it moves from one value to the next with the later keyframe's
 * easing. Numbers and hex colors move smoothly, and other values switch when
 * the later keyframe is reached. A field that no keyframe sets keeps its value
 * from `item.values` for the whole scene.
 *
 * Every function here returns a new item and leaves the one it is given as it
 * was.
 */

/** The fields a new keyframe sets when the item doesn't move yet. */
const TRANSFORM_KEYS = ['x', 'y', 'rotation', 'scale', 'opacity'];

/** The item's keyframes, earliest first. */
export function sortedKeyframes(item: EditorItem): Keyframe[] {
  return [...(item.keyframes ?? [])].sort((a, b) => a.frame - b.frame);
}

export function hasKeyframes(item: EditorItem): boolean {
  return (item.keyframes?.length ?? 0) > 0;
}

/** Whether any keyframe sets the field. */
export function isAnimated(item: EditorItem, key: string): boolean {
  return item.keyframes?.some(keyframe => key in keyframe.values) ?? false;
}

export function keyframeAt(
  item: EditorItem,
  frame: number,
): Keyframe | undefined {
  return item.keyframes?.find(keyframe => keyframe.frame === frame);
}

/**
 * The fields that "Add keyframe" sets: the ones that already move, or the
 * position, rotation, scale and opacity when none does.
 */
export function keysToKey(item: EditorItem, type: ItemType): string[] {
  const animated = new Set(
    (item.keyframes ?? []).flatMap(keyframe => Object.keys(keyframe.values)),
  );
  if (animated.size > 0) return [...animated];
  return type.fields
    .map(field => field.key)
    .filter(key => TRANSFORM_KEYS.includes(key));
}

/** The item's values at a frame of its scene. */
export function valuesAt(
  item: EditorItem,
  type: ItemType | null | undefined,
  frame: number,
): ItemValues {
  const values: ItemValues = { ...type?.defaults, ...item.values };
  const keyframes = sortedKeyframes(item);
  if (keyframes.length === 0) return values;

  const fields = new Map(type?.fields.map(field => [field.key, field]));
  const keys = new Set(
    keyframes.flatMap(keyframe => Object.keys(keyframe.values)),
  );
  for (const key of keys) {
    const track = keyframes.filter(keyframe => key in keyframe.values);
    values[key] = trackValue(
      track,
      key,
      frame,
      fields.get(key) ?? effectField(key),
    );
  }
  return values;
}

function trackValue(
  track: Keyframe[],
  key: string,
  frame: number,
  field: ItemField | undefined,
): ItemValue {
  const first = track[0];
  if (frame <= first.frame) return first.values[key];
  for (let index = 1; index < track.length; index++) {
    const next = track[index];
    if (frame >= next.frame) continue;
    const previous = track[index - 1];
    const progress = (frame - previous.frame) / (next.frame - previous.frame);
    return interpolate(
      previous.values[key],
      next.values[key],
      ease(next.easing, progress),
      field,
    );
  }
  return track[track.length - 1].values[key];
}

function interpolate(
  from: ItemValue,
  to: ItemValue,
  progress: number,
  field: ItemField | undefined,
): ItemValue {
  if (typeof from === 'number' && typeof to === 'number') {
    const value = from + (to - from) * progress;
    // Easings such as Overshoot go past the end, which a field with limits,
    // such as opacity, can't take.
    if (field?.type === 'number') {
      return Math.min(
        field.max ?? Infinity,
        Math.max(field.min ?? -Infinity, value),
      );
    }
    return value;
  }
  if (typeof from === 'string' && typeof to === 'string') {
    const start = parseHexColor(from);
    const end = parseHexColor(to);
    if (start && end) {
      return mixColors(start, end, Math.min(1, Math.max(0, progress)));
    }
  }
  return progress >= 1 ? to : from;
}

type Rgba = [number, number, number, number];

/** Reads `#rgb`, `#rgba`, `#rrggbb` and `#rrggbbaa` colors. */
export function parseHexColor(value: string): Rgba | null {
  const match = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(
    value.trim(),
  );
  if (!match) return null;
  let digits = match[1];
  if (digits.length <= 4) {
    digits = [...digits].map(digit => digit + digit).join('');
  }
  if (digits.length === 6) digits += 'ff';
  return [0, 2, 4, 6].map(start =>
    Number.parseInt(digits.slice(start, start + 2), 16),
  ) as Rgba;
}

function mixColors(from: Rgba, to: Rgba, progress: number): string {
  const mixed = from.map((channel, index) =>
    Math.round(channel + (to[index] - channel) * progress),
  );
  const opaque = mixed[3] === 255;
  return `#${(opaque ? mixed.slice(0, 3) : mixed)
    .map(channel => channel.toString(16).padStart(2, '0'))
    .join('')}`;
}

/**
 * Changes values at a frame. A field that moves gets the value in a keyframe
 * at that frame, made if there is none, and any other field changes for the
 * whole scene.
 */
export function withValuesAt(
  item: EditorItem,
  values: ItemValues,
  frame: number,
  newId: () => string,
): EditorItem {
  const keyed: ItemValues = {};
  const fixed: ItemValues = {};
  for (const [key, value] of Object.entries(values)) {
    if (isAnimated(item, key)) keyed[key] = value;
    else fixed[key] = value;
  }
  let next = item;
  if (Object.keys(fixed).length > 0) {
    next = { ...next, values: { ...next.values, ...fixed } };
  }
  if (Object.keys(keyed).length > 0) {
    next = withKeyframe(next, keyed, frame, newId);
  }
  return next;
}

/**
 * Sets values in the keyframe at a frame, and makes that keyframe if there is
 * none.
 */
export function withKeyframe(
  item: EditorItem,
  values: ItemValues,
  frame: number,
  newId: () => string,
): EditorItem {
  const at = toFrame(frame);
  const keyframes = item.keyframes ?? [];
  const existing = keyframes.find(keyframe => keyframe.frame === at);
  if (existing) {
    return {
      ...item,
      keyframes: keyframes.map(keyframe =>
        keyframe === existing
          ? { ...keyframe, values: { ...keyframe.values, ...values } }
          : keyframe,
      ),
    };
  }
  return {
    ...item,
    keyframes: [
      ...keyframes,
      { id: newId(), frame: at, values: { ...values }, easing: defaultEasing },
    ],
  };
}

/**
 * Keys a field at a frame with the value it has there, or, when the keyframe
 * at that frame already sets it, takes it out of that keyframe.
 */
export function withKeyToggled(
  item: EditorItem,
  key: string,
  frame: number,
  value: ItemValue,
  newId: () => string,
): EditorItem {
  const existing = keyframeAt(item, toFrame(frame));
  if (existing && key in existing.values) {
    return withoutKeys(item, existing.id, [key]);
  }
  return withKeyframe(item, { [key]: value }, frame, newId);
}

export function withKeyframeRemoved(item: EditorItem, id: string): EditorItem {
  return withoutKeys(item, id);
}

/**
 * Takes fields out of a keyframe, or all of them, and drops the keyframe once
 * it sets nothing. A field that no keyframe sets any more keeps the value it
 * had in this one, so it doesn't jump back to an old value.
 */
function withoutKeys(
  item: EditorItem,
  id: string,
  keys?: string[],
): EditorItem {
  const keyframes = item.keyframes ?? [];
  const target = keyframes.find(keyframe => keyframe.id === id);
  if (!target) return item;

  const removed = keys ?? Object.keys(target.values);
  const remaining = { ...target.values };
  for (const key of removed) delete remaining[key];
  const next = keyframes.flatMap(keyframe => {
    if (keyframe !== target) return [keyframe];
    return Object.keys(remaining).length > 0
      ? [{ ...keyframe, values: remaining }]
      : [];
  });

  const values = { ...item.values };
  for (const key of removed) {
    if (
      key in target.values &&
      !next.some(keyframe => key in keyframe.values)
    ) {
      values[key] = target.values[key];
    }
  }
  return { ...item, values, keyframes: next };
}

/**
 * Moves a keyframe to another frame. If another keyframe is there already,
 * the two become one, and the moved keyframe's values win.
 */
export function withKeyframeMoved(
  item: EditorItem,
  id: string,
  frame: number,
): EditorItem {
  const at = toFrame(frame);
  const keyframes = item.keyframes ?? [];
  const moving = keyframes.find(keyframe => keyframe.id === id);
  if (!moving || moving.frame === at) return item;
  const other = keyframes.find(
    keyframe => keyframe.frame === at && keyframe !== moving,
  );
  const moved: Keyframe = {
    ...moving,
    frame: at,
    values: other ? { ...other.values, ...moving.values } : moving.values,
  };
  return {
    ...item,
    keyframes: keyframes
      .filter(keyframe => keyframe !== other)
      .map(keyframe => (keyframe === moving ? moved : keyframe)),
  };
}

export function withKeyframeEasing(
  item: EditorItem,
  id: string,
  easing: EasingName,
): EditorItem {
  return {
    ...item,
    keyframes: (item.keyframes ?? []).map(keyframe =>
      keyframe.id === id ? { ...keyframe, easing } : keyframe,
    ),
  };
}

/** Removes every keyframe, keeping the values the item has at a frame. */
export function withoutMotion(
  item: EditorItem,
  type: ItemType | null | undefined,
  frame: number,
): EditorItem {
  return { ...item, values: valuesAt(item, type, frame), keyframes: [] };
}

/** Shifts an item's position, in every keyframe too. */
export function withOffset(
  item: EditorItem,
  dx: number,
  dy: number,
): EditorItem {
  const shift = (values: ItemValues): ItemValues => {
    const next = { ...values };
    if (typeof next.x === 'number') next.x += dx;
    if (typeof next.y === 'number') next.y += dy;
    return next;
  };
  return {
    ...item,
    values: shift({
      ...item.values,
      x: Number(item.values.x ?? 0),
      y: Number(item.values.y ?? 0),
    }),
    keyframes: item.keyframes?.map(keyframe => ({
      ...keyframe,
      values: shift(keyframe.values),
    })),
  };
}

/** Reads keyframes saved in the browser, dropping any that don't fit. */
export function parseKeyframes(stored: unknown): Keyframe[] | undefined {
  if (!Array.isArray(stored)) return undefined;
  const frames = new Set<number>();
  const keyframes: Keyframe[] = [];
  for (const entry of stored) {
    if (!entry || typeof entry !== 'object') continue;
    const { id, frame, values, easing } = entry as Record<string, unknown>;
    if (
      typeof id !== 'string' ||
      typeof frame !== 'number' ||
      !Number.isFinite(frame) ||
      !values ||
      typeof values !== 'object' ||
      Array.isArray(values)
    ) {
      continue;
    }
    const at = toFrame(frame);
    if (frames.has(at)) continue;
    frames.add(at);
    keyframes.push({
      id,
      frame: at,
      values: values as ItemValues,
      easing: isEasingName(easing) ? easing : defaultEasing,
    });
  }
  return keyframes;
}

function toFrame(frame: number) {
  return Math.max(0, Math.round(frame));
}
