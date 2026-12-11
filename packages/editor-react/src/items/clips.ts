import type {EditorItem, ItemClip, ItemType} from './types';

/**
 * When an item shows in a scene of some length, in frames counted from the
 * scene's first frame. An item without a clip shows for the whole scene.
 */
export function clipOf(item: EditorItem, sceneLength: number): ItemClip {
  return item.clip ?? {start: 0, end: Math.max(sceneLength, 1)};
}

/** Whether an item shows at a frame of its scene. */
export function showsAt(item: EditorItem, frame: number): boolean {
  return !item.clip || (frame >= item.clip.start && frame < item.clip.end);
}

/** The frame an item's clip starts on, which its time counts from. */
export function clipStart(item: EditorItem): number {
  return item.clip?.start ?? 0;
}

/**
 * The item with a clip that fits its scene. A clip that covers the whole
 * scene is dropped, so the item keeps showing if the scene gets longer.
 */
function withFittedClip(
  item: EditorItem,
  clip: ItemClip,
  sceneLength: number,
): EditorItem {
  const length = Math.max(sceneLength, 1);
  const start = Math.min(Math.max(Math.round(clip.start), 0), length - 1);
  const end = Math.min(Math.max(Math.round(clip.end), start + 1), length);
  if (start === 0 && end === length) return withoutClip(item);
  return {...item, clip: {start, end}};
}

/**
 * Moves one end of an item's clip to a frame. A later start skips ahead in a
 * video, so the part before the new start is cut off.
 */
export function withClipTrimmed(
  item: EditorItem,
  type: ItemType | undefined,
  edge: 'start' | 'end',
  frame: number,
  sceneLength: number,
  framesToSeconds: (frames: number) => number,
): EditorItem {
  const clip = clipOf(item, sceneLength);
  if (edge === 'end') {
    return withFittedClip(item, {...clip, end: frame}, sceneLength);
  }
  const trimmed = withFittedClip(
    item,
    {...clip, start: Math.min(frame, clip.end - 1)},
    sceneLength,
  );
  const shift = clipStart(trimmed) - clip.start;
  if (shift === 0 || !type?.trimStart) return trimmed;
  return {
    ...trimmed,
    values: type.trimStart(trimmed.values, framesToSeconds(shift)),
  };
}

/**
 * Moves an item's clip by some frames, keeping it inside its scene. The
 * keyframes move with it, so the item moves the same way within its clip.
 */
export function withClipMoved(
  item: EditorItem,
  frames: number,
  sceneLength: number,
): EditorItem {
  const length = Math.max(sceneLength, 1);
  const clip = clipOf(item, length);
  // Neither the clip nor its keyframes can go before the start of the scene.
  const earliest = Math.min(
    clip.start,
    ...(item.keyframes ?? []).map(keyframe => keyframe.frame),
  );
  const shift = Math.round(
    Math.min(Math.max(frames, -earliest), length - clip.end),
  );
  if (shift === 0) return item;
  return withFittedClip(
    {
      ...item,
      keyframes: item.keyframes?.map(keyframe => ({
        ...keyframe,
        frame: keyframe.frame + shift,
      })),
    },
    {start: clip.start + shift, end: clip.end + shift},
    length,
  );
}

/**
 * Splits an item's clip at a frame into two items: the item keeps the part
 * before the frame, and a copy gets the rest. Returns `null` when the frame
 * isn't inside the clip.
 */
export function splitClip(
  item: EditorItem,
  type: ItemType | undefined,
  frame: number,
  sceneLength: number,
  framesToSeconds: (frames: number) => number,
  newId: () => string,
): [EditorItem, EditorItem] | null {
  const clip = clipOf(item, sceneLength);
  const at = Math.round(frame);
  if (at <= clip.start || at >= clip.end) return null;
  const first = withFittedClip(item, {start: clip.start, end: at}, sceneLength);
  const rest = withClipTrimmed(
    {
      ...item,
      id: newId(),
      keyframes: item.keyframes?.map(keyframe => ({...keyframe, id: newId()})),
    },
    type,
    'start',
    at,
    sceneLength,
    framesToSeconds,
  );
  return [first, rest];
}

/**
 * `base` with the first number in brackets after it that no item has, such as
 * Intro (2), for the second part of a split clip.
 */
export function unusedName(items: readonly EditorItem[], name: string) {
  // Splitting Intro (2) again gives Intro (3), not Intro (2) (2).
  const base = name.replace(/ \(\d+\)$/, '');
  const taken = new Set(items.map(item => item.name));
  let count = 2;
  while (taken.has(`${base} (${count})`)) count++;
  return `${base} (${count})`;
}

/** The item showing for its whole scene again. */
export function withoutClip(item: EditorItem): EditorItem {
  if (!item.clip) return item;
  const whole = {...item};
  delete whole.clip;
  return whole;
}
