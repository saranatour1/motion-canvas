import type { AudioData } from '@saranatour1/core';

export interface ClipSound {
  from: number;
  data: AudioData;
}

const FRAMES_PER_PEAK = 256;
const STEP = 0.5;

const requested = new Set<string>();
const loaded = new Map<string, ClipSound>();
const latest = new Map<string, ClipSound>();
const listeners = new Set<() => void>();

export function onClipSound(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clipSound(
  src: string,
  from: number,
  to: number,
): ClipSound | null {
  const start = Math.max(0, Math.floor(from / STEP) * STEP);
  const end = Math.max(start + STEP, Math.ceil(to / STEP) * STEP);
  const key = `${src}\n${start}\n${end}`;
  if (!requested.has(key)) {
    requested.add(key);
    void decode(src, start, end)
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

export function latestClipSound(src: string): ClipSound | null {
  return latest.get(src) ?? null;
}

async function decode(
  src: string,
  from: number,
  to: number,
): Promise<ClipSound | null> {
  const { ALL_FORMATS, AudioSampleSink, Input, UrlSource } =
    await import('mediabunny');
  const input = new Input({ source: new UrlSource(src), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;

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
  } finally {
    input.dispose();
  }
}
