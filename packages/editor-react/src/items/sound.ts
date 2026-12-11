// The sound of an item that plays one, such as a video or a piece of music:
// how loud it is at a moment of its clip. Pure, so the preview and the export
// work it out the same way.

import type {ItemField, ItemType, ItemValues} from './types';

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
  {key: 'muted', label: 'Mute', type: 'boolean', group: 'Sound'},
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
