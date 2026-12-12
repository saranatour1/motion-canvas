import type {AudioData} from '@saranatour1/core';
import {ALL_FORMATS, AudioSampleSink, Input, UrlSource} from 'mediabunny';

// The sound of part of a video, for the timeline's waveform and beats and for
// the sound visualizer. Motion Canvas's own audio resources download and
// decode the whole file, which for a long video is hundreds of megabytes even
// when only a few seconds of it are used. This reads the file with range
// requests and decodes only the part between two times.

/** The sound of a video from `from` seconds into it, as long as it lasts. */
export interface ClipSound {
  /** Where the sound starts in the video, in seconds. */
  from: number;
  /** Peaks over `data.duration` seconds from `from`, as `AudioData` has them. */
  data: AudioData;
}

/** How many decoded frames each max/min peak pair covers, as in core. */
const FRAMES_PER_PEAK = 256;

/** How the requested times are rounded, so small changes reuse a load. */
const STEP = 0.5;

const loads = new Map<string, Promise<ClipSound | null>>();
const loaded = new Map<string, ClipSound>();
/** The last sound that loaded for each source, whatever its times. */
const latest = new Map<string, ClipSound>();
const listeners = new Set<() => void>();

const keyOf = (src: string, from: number, to: number) =>
  `${src}\n${from}\n${to}`;

function range(from: number, to: number): [number, number] {
  const start = Math.max(0, Math.floor(from / STEP) * STEP);
  return [start, Math.max(start + STEP, Math.ceil(to / STEP) * STEP)];
}

/** Calls `listener` whenever a sound finishes loading. */
export function onClipSound(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The sound of the video at `src` between `from` and `to` seconds, if it has
 * loaded. It starts loading it if it hasn't, and {@link onClipSound} says
 * when it has.
 */
export function clipSound(
  src: string,
  from: number,
  to: number,
): ClipSound | null {
  const [start, end] = range(from, to);
  const key = keyOf(src, start, end);
  const sound = loaded.get(key);
  if (sound) return sound;
  if (!loads.has(key)) {
    loads.set(
      key,
      decode(src, start, end).then(
        result => {
          if (result) {
            loaded.set(key, result);
            latest.set(src, result);
          }
          for (const listener of listeners) listener();
          return result;
        },
        () => null,
      ),
    );
  }
  return null;
}

/**
 * The last sound that loaded for `src`, whatever part of it, so a clip being
 * dragged keeps its waveform while the new part loads.
 */
export function latestClipSound(src: string): ClipSound | null {
  return latest.get(src) ?? null;
}

async function decode(
  src: string,
  from: number,
  to: number,
): Promise<ClipSound | null> {
  const input = new Input({source: new UrlSource(src), formats: ALL_FORMATS});
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;

    const peaks: number[] = [];
    let absoluteMax = 0;
    let frames = 0;
    let sampleRate = 0;
    let first: number | null = null;
    // The peak pair being filled, carried from one decoded sample to the next.
    let high = -Infinity;
    let low = Infinity;
    let filled = 0;
    let channel = new Float32Array(0);

    for await (const sample of new AudioSampleSink(track).samples(from, to)) {
      try {
        first ??= sample.timestamp;
        sampleRate = sample.sampleRate;
        const count = sample.numberOfFrames;
        if (channel.length < count) channel = new Float32Array(count);
        const view = channel.subarray(0, count);
        // The loudest of the channels, frame by frame, as core does.
        const top = new Float32Array(count).fill(-Infinity);
        const bottom = new Float32Array(count).fill(Infinity);
        for (let plane = 0; plane < sample.numberOfChannels; plane++) {
          sample.copyTo(view, {planeIndex: plane, format: 'f32-planar'});
          for (let index = 0; index < count; index++) {
            if (view[index] > top[index]) top[index] = view[index];
            if (view[index] < bottom[index]) bottom[index] = view[index];
          }
        }
        for (let index = 0; index < count; index++) {
          if (top[index] > high) high = top[index];
          if (bottom[index] < low) low = bottom[index];
          if (++filled === FRAMES_PER_PEAK) {
            peaks.push(high, low);
            absoluteMax = Math.max(absoluteMax, high, -low);
            high = -Infinity;
            low = Infinity;
            filled = 0;
          }
        }
        frames += count;
      } finally {
        sample.close();
      }
    }
    if (first === null || sampleRate === 0) return null;
    return {
      from: first,
      data: {
        peaks,
        absoluteMax,
        length: peaks.length / 2,
        sampleRate: (sampleRate / FRAMES_PER_PEAK) * 2,
        duration: frames / sampleRate,
      },
    };
  } finally {
    input.dispose();
  }
}
