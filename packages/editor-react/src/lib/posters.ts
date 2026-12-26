import { workQueue } from './queue';

const CACHE = 'motion-canvas-editor:posters';
const WIDTH = 320;
const QUALITY = 0.75;
const FRAME_TIME = 0.1;
const TIMEOUT = 20_000;

const made = new Map<string, Promise<string | null>>();
const queued = workQueue(1);

/**
 * A small still of a video, as an object URL, or `null` when none can be
 * made. It is made once from the video's first frame and kept in the
 * browser's cache, so tiles show a picture without loading the video again.
 */
export function posterOf(src: string): Promise<string | null> {
  let poster = made.get(src);
  if (!poster) {
    poster = cached(src).then(
      found =>
        found ??
        queued(() => fromVideo(src)).then(blob => blob && kept(src, blob)),
    );
    made.set(src, poster);
  }
  return poster;
}

/**
 * Makes the still of a video just uploaded from its file on this computer,
 * so its tile never has to load it from the server.
 */
export function keepPoster(src: string, file: File) {
  if (!file.type.startsWith('video/') || made.has(src)) return;
  const local = URL.createObjectURL(file);
  const poster = queued(() => fromVideo(local))
    .then(blob => blob && kept(src, blob))
    .finally(() => URL.revokeObjectURL(local));
  made.set(src, poster);
}

function cacheKey(src: string) {
  return new URL(`/__posters/${encodeURIComponent(src)}`, location.origin);
}

async function cached(src: string): Promise<string | null> {
  try {
    const answer = await (await caches.open(CACHE)).match(cacheKey(src));
    return answer ? URL.createObjectURL(await answer.blob()) : null;
  } catch {
    return null;
  }
}

async function kept(src: string, blob: Blob): Promise<string> {
  try {
    await (await caches.open(CACHE)).put(cacheKey(src), new Response(blob));
  } catch {
    // Without the cache, the still lasts until the page is closed.
  }
  return URL.createObjectURL(blob);
}

/** Draws one early frame of a video, small, then lets the video go. */
function fromVideo(src: string): Promise<Blob | null> {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  return new Promise<Blob | null>(resolve => {
    const timer = setTimeout(() => resolve(null), TIMEOUT);
    const done = (blob: Blob | null) => {
      clearTimeout(timer);
      resolve(blob);
    };
    video.addEventListener('error', () => done(null), { once: true });
    video.addEventListener(
      'loadedmetadata',
      () => {
        video.currentTime = Math.min(FRAME_TIME, video.duration / 2 || 0);
      },
      { once: true },
    );
    video.addEventListener(
      'seeked',
      () => {
        const width = Math.min(WIDTH, video.videoWidth);
        const height = Math.round(
          (width * video.videoHeight) / Math.max(video.videoWidth, 1),
        );
        if (!width || !height) return done(null);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        try {
          canvas.getContext('2d')?.drawImage(video, 0, 0, width, height);
          canvas.toBlob(done, 'image/jpeg', QUALITY);
        } catch {
          done(null);
        }
      },
      { once: true },
    );
    video.src = src;
  }).finally(() => {
    video.removeAttribute('src');
    video.load();
  });
}
