// The whole picture of an image or a video item, uncropped, with a grid in
// percent over it, so an agent can see where the speakers are and read the
// region to keep straight off the picture.

import {findItem} from '../items/find';
import {fileTime} from '../items/sound';
import type {EditorItem} from '../items/types';

export interface SourceFrameOptions {
  items: EditorItem[];
  /** The image or video item, by id or name. */
  item: string;
  /** The frame, counted from the first frame of the item's scene. */
  frame: number;
  /** The editor's frames per second, to turn the frame into a time. */
  fps: number;
  /** How wide the picture is, in pixels. */
  width: number;
}

export interface SourceFrame {
  image: Blob;
  /** What the picture shows, in words, for the agent. */
  note: string;
}

const percent = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 100) : 0;
};

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}.`));
    image.src = src;
  });
}

function loadVideoAt(src: string, time: number): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.preload = 'auto';
    video.playsInline = true;
    const fail = () => reject(new Error(`Could not load ${src}.`));
    video.onerror = fail;
    video.onloadedmetadata = () => {
      const end = Number.isFinite(video.duration) ? video.duration : time;
      video.onseeked = () => resolve(video);
      video.currentTime = Math.min(Math.max(time, 0), Math.max(end - 0.05, 0));
    };
    video.src = src;
  });
}

/**
 * Draws an image or a video item's whole picture at a frame of its scene,
 * with lines every 10% across and down, labelled, and the item's crop
 * outlined, for picking a part of it to keep.
 */
export async function renderSourceFrame({
  items,
  item: ref,
  frame,
  fps,
  width,
}: SourceFrameOptions): Promise<SourceFrame> {
  const item = items[findItem(items, ref)];
  if (item.type !== 'video' && item.type !== 'image') {
    throw new Error(`${item.name} is not an image or a video item.`);
  }
  const src = String(item.values.src ?? '');
  if (!src) throw new Error(`${item.name} has no file.`);

  let picture: CanvasImageSource;
  let sourceWidth: number;
  let sourceHeight: number;
  let at = '';
  let dispose = () => {};
  if (item.type === 'video') {
    const sceneTime = Math.max(frame, 0) / fps;
    const clipTime = Math.max(0, sceneTime - (item.clip?.start ?? 0) / fps);
    const time = fileTime(item.values, clipTime);
    const video = await loadVideoAt(src, time);
    picture = video;
    sourceWidth = video.videoWidth;
    sourceHeight = video.videoHeight;
    at = `, ${video.currentTime.toFixed(2)} s into the file`;
    dispose = () => {
      video.removeAttribute('src');
      video.load();
    };
  } else {
    const image = await loadImage(src);
    picture = image;
    sourceWidth = image.naturalWidth;
    sourceHeight = image.naturalHeight;
  }
  if (!sourceWidth || !sourceHeight) {
    dispose();
    throw new Error(`${item.name}'s file has no picture.`);
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round((width * sourceHeight) / sourceWidth);
  const context = canvas.getContext('2d')!;
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  dispose();

  const w = canvas.width;
  const h = canvas.height;
  const font = Math.max(10, Math.round(w / 70));
  context.font = `600 ${font}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  context.textBaseline = 'top';
  for (let step = 1; step < 20; step++) {
    const major = step % 2 === 0;
    const x = Math.round((w * step) / 20) + 0.5;
    const y = Math.round((h * step) / 20) + 0.5;
    context.lineWidth = 1;
    context.setLineDash(major ? [] : [4, 6]);
    context.strokeStyle = major
      ? 'rgba(255, 255, 255, 0.7)'
      : 'rgba(255, 255, 255, 0.35)';
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, h);
    context.moveTo(0, y);
    context.lineTo(w, y);
    context.stroke();
    if (!major) continue;
    const label = String(step * 5);
    for (const [lx, ly] of [
      [x + 3, 3],
      [3, y + 3],
    ]) {
      const box = context.measureText(label).width + 6;
      context.fillStyle = 'rgba(0, 0, 0, 0.65)';
      context.fillRect(lx - 1, ly - 1, box, font + 4);
      context.fillStyle = '#ffffff';
      context.fillText(label, lx + 2, ly + 1);
    }
  }
  context.setLineDash([]);

  // Where the item is cropped now, if it is.
  const left = percent(item.values.cropLeft);
  const top = percent(item.values.cropTop);
  const right = percent(item.values.cropRight);
  const bottom = percent(item.values.cropBottom);
  const cropped = left + top + right + bottom > 0;
  if (cropped) {
    context.lineWidth = Math.max(2, Math.round(w / 400));
    context.strokeStyle = '#facc15';
    context.strokeRect(
      (w * left) / 100,
      (h * top) / 100,
      (w * (100 - left - right)) / 100,
      (h * (100 - top - bottom)) / 100,
    );
  }

  const image = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      blob =>
        blob ? resolve(blob) : reject(new Error('The frame came out empty.')),
      'image/jpeg',
      0.85,
    ),
  );
  const aspect = Math.round((sourceWidth / sourceHeight) * 1000) / 1000;
  const note =
    `The whole picture of ${item.name} (${sourceWidth}×${sourceHeight}, aspect ${aspect}${at}), uncropped. ` +
    'Lines every 5%: solid and labelled every 10%, in percent from the top left. ' +
    (cropped
      ? `The yellow box is its crop now (left ${left}%, top ${top}%, right ${right}%, bottom ${bottom}%).`
      : 'It is not cropped.');
  return {image, note};
}
