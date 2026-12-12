// Measures where a video moves, in the browser: it seeks a hidden copy of the
// video to evenly spaced times, draws each frame small, and compares it with
// the one before. `planZooms` turns the result into zooms.

import type {MotionBox, MotionGrid, MotionSample} from '../items/autoZoom';

export interface SampleMotionOptions {
  /** The first second of the file to look at. */
  from: number;
  /** The last second of the file to look at. */
  to: number;
  /** Seconds between two sampled frames. */
  step?: number;
  /** How wide frames are drawn to be compared, in pixels. */
  width?: number;
  /** How much a pixel's brightness must change, from 0 to 255. */
  threshold?: number;
  /** How many cells across the grid of where it moved has. */
  cols?: number;
  /**
   * The part of the picture to look at, such as what the item's crop
   * leaves, as shares of its width and height. Boxes and grids are then in
   * shares of that part. All of it by default.
   */
  region?: MotionBox;
  /** Called with how much is done, from 0 to 1. */
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}

function loaded(video: HTMLVideoElement) {
  return new Promise<void>((resolve, reject) => {
    if (video.readyState >= 2) return resolve();
    video.addEventListener('loadeddata', () => resolve(), {once: true});
    video.addEventListener(
      'error',
      () => reject(new Error('The video could not be loaded.')),
      {once: true},
    );
  });
}

function seek(video: HTMLVideoElement, time: number) {
  return new Promise<void>(resolve => {
    if (Math.abs(video.currentTime - time) < 1e-3 && video.readyState >= 2) {
      resolve();
      return;
    }
    video.addEventListener('seeked', () => resolve(), {once: true});
    video.currentTime = time;
  });
}

/** The value at a share of the way through sorted numbers. */
const at = (sorted: number[], share: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];

/**
 * Where the changed pixels are, leaving out the few furthest ones, so a
 * speck of noise across the screen doesn't stretch the box.
 */
function boxOf(xs: number[], ys: number[], width: number, height: number) {
  if (xs.length === 0) return null;
  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  const left = at(xs, 0.05);
  const right = at(xs, 0.95);
  const top = at(ys, 0.05);
  const bottom = at(ys, 0.95);
  const box: MotionBox = {
    x: left / width,
    y: top / height,
    width: (right - left + 1) / width,
    height: (bottom - top + 1) / height,
  };
  return box;
}

/**
 * How each sampled frame of a video differs from the one before it: the
 * share of pixels that changed, and where. The video has to be served with
 * CORS, like any video the editor exports.
 */
export async function sampleMotion(
  src: string,
  {
    from,
    to,
    step = 0.2,
    width = 320,
    threshold = 24,
    cols = 32,
    region = {x: 0, y: 0, width: 1, height: 1},
    onProgress,
    signal,
  }: SampleMotionOptions,
): Promise<MotionSample[]> {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  video.src = src;
  try {
    await loaded(video);
    const end = Math.min(to, video.duration || to);
    const source = {
      x: region.x * video.videoWidth,
      y: region.y * video.videoHeight,
      width: Math.max(1, region.width * video.videoWidth),
      height: Math.max(1, region.height * video.videoHeight),
    };
    const height = Math.max(
      1,
      Math.round((width * source.height) / source.width),
    );
    const rows = Math.max(1, Math.round((cols * height) / width));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', {willReadFrequently: true});
    if (!context) throw new Error('The browser cannot read video frames.');

    const samples: MotionSample[] = [];
    let previous: Uint8ClampedArray | null = null;
    const count = Math.max(1, Math.floor((end - from) / step) + 1);
    for (let index = 0; index < count; index++) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      const time = from + index * step;
      await seek(video, time);
      context.drawImage(
        video,
        source.x,
        source.y,
        source.width,
        source.height,
        0,
        0,
        width,
        height,
      );
      const pixels = context.getImageData(0, 0, width, height).data;
      const brightness = new Uint8ClampedArray(width * height);
      for (let i = 0; i < brightness.length; i++) {
        const p = i * 4;
        brightness[i] =
          (pixels[p] * 77 + pixels[p + 1] * 150 + pixels[p + 2] * 29) >> 8;
      }
      if (previous) {
        const xs: number[] = [];
        const ys: number[] = [];
        const counts = Array.from<number>({length: cols * rows}).fill(0);
        for (let i = 0; i < brightness.length; i++) {
          if (Math.abs(brightness[i] - previous[i]) > threshold) {
            const x = i % width;
            const y = Math.floor(i / width);
            xs.push(x);
            ys.push(y);
            counts[
              Math.min(rows - 1, Math.floor((y * rows) / height)) * cols +
                Math.min(cols - 1, Math.floor((x * cols) / width))
            ]++;
          }
        }
        const cellPixels = (width * height) / (cols * rows);
        const grid: MotionGrid = {
          cols,
          rows,
          cells: counts.map(
            count => Math.round(Math.min(1, count / cellPixels) * 1000) / 1000,
          ),
        };
        samples.push({
          time,
          changed: xs.length / brightness.length,
          box: boxOf(xs, ys, width, height),
          grid,
        });
      }
      previous = brightness;
      onProgress?.((index + 1) / count);
    }
    return samples;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
