// Listening to a sound: how loud it is over time, where its notes and hits
// start (onsets), its tempo, and the beats on that tempo. Pure, so the same
// code runs in the browser and on the server.

/** What listening to a sound finds. Times are seconds into the file. */
export interface SoundAnalysis {
  /** The tempo, in beats per minute, or 0 when there is no steady beat. */
  bpm: number;
  /** The beats on that tempo, lined up with the onsets near them. */
  beats: number[];
  /** Where sounds start: notes, hits, words. */
  onsets: number[];
  /** How loud it is, from 0 to 1, `rate` times a second. */
  levels: number[];
  /** How many levels a second. */
  rate: number;
  /** How long the sound is, in seconds. */
  duration: number;
}

/** How many loudness values a second the analysis keeps. */
export const LEVEL_RATE = 20;

/** The frame rate onsets and tempo are found at. */
const FRAME_RATE = 100;

const MIN_BPM = 60;
const MAX_BPM = 200;

/** The shortest gap between two onsets, in seconds. */
const MIN_GAP = 0.08;

/**
 * Loudness, `rate` times a second, from interleaved max/min peak pairs that
 * cover `duration` seconds evenly, such as Motion Canvas's `AudioData`.
 */
function envelope(peaks: ArrayLike<number>, duration: number, rate: number) {
  const pairs = Math.floor(peaks.length / 2);
  const count = Math.max(0, Math.round(duration * rate));
  const result = new Float64Array(count);
  if (pairs === 0 || count === 0) return result;
  for (let index = 0; index < count; index++) {
    const start = Math.floor((index / count) * pairs);
    const end = Math.max(start + 1, Math.floor(((index + 1) / count) * pairs));
    let sum = 0;
    for (let pair = start; pair < end && pair < pairs; pair++) {
      const swing = (peaks[pair * 2] - peaks[pair * 2 + 1]) / 2;
      sum += swing * swing;
    }
    result[index] = Math.sqrt(sum / (end - start));
  }
  return result;
}

/** How much louder each frame gets than the one before, on a log scale. */
function novelty(energy: Float64Array) {
  const result = new Float64Array(energy.length);
  for (let index = 1; index < energy.length; index++) {
    const rise =
      Math.log1p(100 * energy[index]) - Math.log1p(100 * energy[index - 1]);
    result[index] = Math.max(0, rise);
  }
  return result;
}

/** The frames where novelty peaks above the local average. */
function pickOnsets(curve: Float64Array, rate: number): number[] {
  const window = Math.round(rate * 0.5);
  let total = 0;
  for (const value of curve) total += value;
  const average = total / (curve.length || 1);
  let spread = 0;
  for (const value of curve) spread += (value - average) ** 2;
  const deviation = Math.sqrt(spread / (curve.length || 1));
  const gap = Math.round(rate * MIN_GAP);
  const onsets: number[] = [];
  let last = -gap;
  for (let index = 1; index < curve.length - 1; index++) {
    const value = curve[index];
    if (value <= curve[index - 1] || value < curve[index + 1]) continue;
    let sum = 0;
    let count = 0;
    for (
      let other = Math.max(0, index - window);
      other < Math.min(curve.length, index + window);
      other++
    ) {
      sum += curve[other];
      count++;
    }
    const mean = sum / count;
    if (value > mean + 2 * deviation && value > 0.15 && index - last >= gap) {
      onsets.push(index);
      last = index;
    }
  }
  return onsets;
}

/** The beat period, in frames, that best repeats the novelty, or 0. */
function findPeriod(curve: Float64Array, rate: number) {
  const shortest = Math.floor((60 / MAX_BPM) * rate);
  const longest = Math.ceil((60 / MIN_BPM) * rate);
  let mean = 0;
  for (const value of curve) mean += value;
  mean /= curve.length || 1;
  let variance = 0;
  for (const value of curve) variance += (value - mean) ** 2;
  variance /= curve.length || 1;
  let best = 0;
  let bestScore = 0;
  let bestCorrelation = 0;
  for (let lag = shortest; lag <= longest; lag++) {
    let score = 0;
    for (let index = lag; index < curve.length; index++) {
      score += (curve[index] - mean) * (curve[index - lag] - mean);
    }
    score /= curve.length - lag || 1;
    // Lean toward tempos people tap along to, around 120 bpm.
    const bpm = (60 * rate) / lag;
    const weight = Math.exp(-0.5 * Math.log2(bpm / 120) ** 2);
    if (score * weight > bestScore) {
      bestScore = score * weight;
      bestCorrelation = variance > 0 ? score / variance : 0;
      best = lag;
    }
  }
  // A steady beat repeats itself closely; noise and speech don't.
  return bestCorrelation > 0.25 ? best : 0;
}

/** Beats every `period` frames, at the offset that lands on most novelty. */
function placeBeats(curve: Float64Array, period: number) {
  let bestOffset = 0;
  let bestScore = -1;
  for (let offset = 0; offset < period; offset++) {
    let score = 0;
    for (let index = offset; index < curve.length; index += period) {
      score += curve[index];
    }
    if (score > bestScore) {
      bestScore = score;
      bestOffset = offset;
    }
  }
  const beats: number[] = [];
  const reach = Math.max(1, Math.round(period / 8));
  for (let index = bestOffset; index < curve.length; index += period) {
    // Move each beat onto the strongest frame near it.
    let at = index;
    for (
      let other = Math.max(0, index - reach);
      other <= Math.min(curve.length - 1, index + reach);
      other++
    ) {
      if (curve[other] > curve[at]) at = other;
    }
    beats.push(at);
  }
  return beats;
}

const round = (value: number, places = 3) =>
  Math.round(value * 10 ** places) / 10 ** places;

/**
 * Listens to a sound given as interleaved max/min peak pairs over `duration`
 * seconds, as Motion Canvas's `AudioData` has them.
 */
export function analyzeSound(
  peaks: ArrayLike<number>,
  duration: number,
): SoundAnalysis {
  const energy = envelope(peaks, duration, FRAME_RATE);
  const curve = novelty(energy);
  const onsets = pickOnsets(curve, FRAME_RATE);
  const period = findPeriod(curve, FRAME_RATE);
  const beats = period > 0 ? placeBeats(curve, period) : [];

  const loudness = envelope(peaks, duration, LEVEL_RATE);
  let loudest = 0;
  for (const value of loudness) loudest = Math.max(loudest, value);
  return {
    bpm: period > 0 ? round((60 * FRAME_RATE) / period, 1) : 0,
    beats: beats.map(frame => round(frame / FRAME_RATE)),
    onsets: onsets.map(frame => round(frame / FRAME_RATE)),
    levels: Array.from(loudness, value =>
      loudest > 0 ? round(value / loudest, 2) : 0,
    ),
    rate: LEVEL_RATE,
    duration: round(duration),
  };
}

/**
 * Interleaved max/min peak pairs of a decoded sound, one pair per `size`
 * samples, every channel mixed by taking the widest swing.
 */
export function peaksOf(
  channels: readonly Float32Array[],
  size = 256,
): Float32Array {
  const length = channels[0]?.length ?? 0;
  const count = Math.floor(length / size);
  const peaks = new Float32Array(count * 2);
  for (let index = 0; index < count; index++) {
    let max = -1;
    let min = 1;
    for (const channel of channels) {
      for (let sample = index * size; sample < (index + 1) * size; sample++) {
        const value = channel[sample];
        if (value > max) max = value;
        if (value < min) min = value;
      }
    }
    peaks[index * 2] = max;
    peaks[index * 2 + 1] = min;
  }
  return peaks;
}
