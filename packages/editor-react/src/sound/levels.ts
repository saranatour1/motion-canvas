// How loud each video's sound is over time, for items that move with it,
// such as the sound visualizer. The editor fills it in as sounds load
// (`useSoundLevels`); items read it while they draw.

/** How many loudness values a second are kept. */
const RATE = 60;

interface Levels {
  values: Float32Array;
  rate: number;
  /** Where the values start in the file, in seconds. */
  offset: number;
}

const loaded = new Map<string, Levels>();

/**
 * Keeps the loudness of a sound from its interleaved max/min peak pairs over
 * `duration` seconds, as Motion Canvas's `AudioData` has them, from 0 to 1.
 * The peaks start `offset` seconds into the file.
 */
export function setSoundLevels(
  src: string,
  peaks: ArrayLike<number>,
  duration: number,
  offset = 0,
) {
  const pairs = Math.floor(peaks.length / 2);
  const count = Math.max(1, Math.round(duration * RATE));
  const values = new Float32Array(count);
  let loudest = 0;
  for (let index = 0; index < count; index++) {
    const start = Math.floor((index / count) * pairs);
    const end = Math.max(start + 1, Math.floor(((index + 1) / count) * pairs));
    let sum = 0;
    for (let pair = start; pair < end && pair < pairs; pair++) {
      const swing = (peaks[pair * 2] - peaks[pair * 2 + 1]) / 2;
      sum += swing * swing;
    }
    values[index] = Math.sqrt(sum / (end - start));
    loudest = Math.max(loudest, values[index]);
  }
  if (loudest > 0) {
    for (let index = 0; index < count; index++) values[index] /= loudest;
  }
  loaded.set(src, {values, rate: RATE, offset});
}

export function hasSoundLevels(src: string) {
  return loaded.has(src);
}

/** How loud a sound is at a time, from 0 to 1, or 0 before it has loaded. */
export function levelAt(src: string, time: number): number {
  const sound = loaded.get(src);
  if (!sound) return 0;
  const index = Math.floor((time - sound.offset) * sound.rate);
  return index >= 0 && index < sound.values.length ? sound.values[index] : 0;
}

/**
 * `count` loudness values over the `span` seconds up to `time`, oldest
 * first, each the loudest in its slice.
 */
export function levelsBefore(
  src: string,
  time: number,
  count: number,
  span: number,
): number[] {
  const sound = loaded.get(src);
  const result = Array.from({length: count}, () => 0);
  if (!sound) return result;
  for (let bar = 0; bar < count; bar++) {
    const from = time - span + (bar / count) * span;
    const to = time - span + ((bar + 1) / count) * span;
    let loudest = 0;
    for (
      let index = Math.floor((from - sound.offset) * sound.rate);
      index <= Math.floor((to - sound.offset) * sound.rate);
      index++
    ) {
      if (index >= 0 && index < sound.values.length) {
        loudest = Math.max(loudest, sound.values[index]);
      }
    }
    result[bar] = loudest;
  }
  return result;
}
