// The sound of an item that plays one, such as a video or a piece of music:
// how loud it is at a moment of its clip. Pure, so the preview and the export
// work it out the same way.

import type { ItemField, ItemType, ItemValues } from './types';

/** The fields that set how an item's sound plays. */
export const soundFields: ItemField[] = [
  {
    key: 'volume',
    label: 'Volume',
    type: 'number',
    min: 0,
    max: 1,
    step: 0.05,
    group: 'Sound',
  },
  { key: 'muted', label: 'Mute', type: 'boolean', group: 'Sound' },
  {
    key: 'fadeIn',
    label: 'Fade in (s)',
    type: 'number',
    min: 0,
    step: 0.1,
    group: 'Sound',
  },
  {
    key: 'fadeOut',
    label: 'Fade out (s)',
    type: 'number',
    min: 0,
    step: 0.1,
    group: 'Sound',
  },
];

export const soundDefaults: ItemValues = {
  volume: 1,
  muted: false,
  fadeIn: 0,
  fadeOut: 0,
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/**
 * How loud an item's sound is, from 0 to 1, `time` seconds into a clip that
 * lasts `length` seconds: its volume, unless it is muted, faded in over the
 * start of the clip and out over its end.
 */
export function soundGain(
  values: ItemValues,
  time: number,
  length: number,
): number {
  if (values.muted === true) return 0;
  const volume = Number(values.volume ?? 1);
  let gain = clamp(Number.isFinite(volume) ? volume : 1, 0, 1);
  const fadeIn = Math.max(0, Number(values.fadeIn ?? 0) || 0);
  const fadeOut = Math.max(0, Number(values.fadeOut ?? 0) || 0);
  if (fadeIn > 0) gain *= clamp(time / fadeIn, 0, 1);
  if (fadeOut > 0 && Number.isFinite(length)) {
    gain *= clamp((length - time) / fadeOut, 0, 1);
  }
  return gain;
}

/** Whether items of a type play a sound: videos and audio. */
export const playsSound = (type: ItemType | undefined) =>
  type?.node === 'Video' || type?.node === 'Audio';

/** The field that sets how fast a video or a sound plays. */
export const speedField: ItemField = {
  key: 'speed',
  label: 'Speed',
  type: 'number',
  min: 0,
  max: 16,
  step: 0.25,
  group: 'Speed',
};

/**
 * How fast an item's file plays: 1 is normal, 2 twice as fast, 0.5 slow
 * motion, and 0 holds the frame it starts at (a freeze frame, without
 * sound).
 */
export function speedOf(values: ItemValues): number {
  const speed = Number(values.speed ?? 1);
  return Number.isFinite(speed) ? Math.min(Math.max(speed, 0), 16) : 1;
}

/** How far into its file an item is, `time` seconds into its clip. */
export function fileTime(values: ItemValues, time: number): number {
  return Number(values.start ?? 0) + time * speedOf(values);
}
