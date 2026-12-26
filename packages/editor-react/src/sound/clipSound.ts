import type { AudioData } from '@saranatour1/core';
import type { InputAudioTrack } from 'mediabunny';

export interface ClipSound {
  from: number;
  data: AudioData;
}

const FRAMES_PER_PEAK = 256;
const STEP = 0.5;
const PARALLEL_DECODES = 2;

const requested = new Set<string>();
const loaded = new Map<string, ClipSound>();
const latest = new Map<string, ClipSound>();
const listeners = new Set<() => void>();
const waiting: (() => void)[] = [];
let decoding = 0;
const tracks = new Map<string, Promise<InputAudioTrack | null>>();

export function onClipSound(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clipSound(
  src: string,
  from: number,
  to: number,
): ClipSound | null {
  const { start, end, key } = part(src, from, to);
  if (!requested.has(key)) {
    requested.add(key);
    void queued(() => decode(src, start, end))
      .then(sound => {
        if (!sound) return;
        loaded.set(key, sound);
        latest.set(src, sound);
        for (const listener of listeners) listener();
      })
      .catch(() => {});
  }
  return loaded.get(key) ?? null;
}

export function loadedClipSound(
  src: string,
  from: number,
  to: number,
): ClipSound | null {
  const { key } = part(src, from, to);
  return loaded.get(key) ?? null;
}

export function latestClipSound(src: string): ClipSound | null {
  return latest.get(src) ?? null;
}

function part(src: string, from: number, to: number) {
  const start = Math.max(0, Math.floor(from / STEP) * STEP);
  const end = Math.max(start + STEP, Math.ceil(to / STEP) * STEP);
  return { start, end, key: `${src}\n${start}\n${end}` };
}

/**
 * Runs a decode once fewer than {@link PARALLEL_DECODES} are running, the
 * latest asked for first, so the waveforms on screen come before older ones
 * and the picture's own download isn't crowded out.
 */
async function queued<T>(work: () => Promise<T>): Promise<T> {
  if (decoding >= PARALLEL_DECODES) {
    await new Promise<void>(resolve => waiting.push(resolve));
  }
  decoding++;
  try {
    return await work();
  } finally {
    decoding--;
    waiting.pop()?.();
  }
}

/** The sound track of a file, read once for every clip of it. */
function audioTrack(src: string): Promise<InputAudioTrack | null> {
  let track = tracks.get(src);
  if (!track) {
    track = (async () => {
      const { ALL_FORMATS, Input, UrlSource } = await import('mediabunny');
      const input = new Input({
        source: new UrlSource(src),
        formats: ALL_FORMATS,
      });
      const found = await input.getPrimaryAudioTrack();
      return found && (await found.canDecode()) ? found : null;
    })();
    track.catch(() => tracks.delete(src));
    tracks.set(src, track);
  }
  return track;
}

async function decode(
  src: string,
  from: number,
  to: number,
): Promise<ClipSound | null> {
  const track = await audioTrack(src);
  if (!track) return null;
  const { AudioSampleSink } = await import('mediabunny');
  const peaks: number[] = [];
  let absoluteMax = 0;
  let frames = 0;
  let sampleRate = 0;
  let first: number | null = null;
  let high = -Infinity;
  let low = Infinity;
  let filled = 0;
  let buffer = new Float32Array(0);

  for await (const sample of new AudioSampleSink(track).samples(from, to)) {
    try {
      first ??= sample.timestamp;
      sampleRate = sample.sampleRate;
      const channels = sample.numberOfChannels;
      const size = sample.numberOfFrames * channels;
      if (buffer.length < size) buffer = new Float32Array(size);
      sample.copyTo(buffer, { planeIndex: 0, format: 'f32' });
      for (let index = 0; index < size; index++) {
        high = Math.max(high, buffer[index]);
        low = Math.min(low, buffer[index]);
        if ((index + 1) % channels === 0 && ++filled === FRAMES_PER_PEAK) {
          peaks.push(high, low);
          absoluteMax = Math.max(absoluteMax, high, -low);
          high = -Infinity;
          low = Infinity;
          filled = 0;
        }
      }
      frames += sample.numberOfFrames;
    } finally {
      sample.close();
    }
  }
  if (first === null) return null;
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
}
