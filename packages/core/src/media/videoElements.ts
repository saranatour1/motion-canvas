// Kept on the global object, so the editor and the project share the
// elements even when each is built with its own copy of this library.
const POOL = Symbol.for('@saranatour1/core/videoElements');
const pool: Map<string, HTMLVideoElement> = ((globalThis as any)[POOL] ??=
  new Map<string, HTMLVideoElement>());

/**
 * The element that plays a video, one per key and source.
 *
 * @remarks
 * A video node draws its frames from this element, and an editor can play its
 * sound from the same one, so the picture and the sound come from one
 * download and can't drift apart. Asking for it before the node exists starts
 * the download early.
 *
 * @param key - The key of the node that shows the video.
 * @param src - The source of the video.
 */
export function videoElement(
  key: string,
  src: string,
  startAt = 0,
): HTMLVideoElement {
  const id = `${key}/${src}`;
  let video = pool.get(id);
  if (!video) {
    video = document.createElement('video');
    // Like images, so a video from another site doesn't taint the canvas,
    // which would stop the frames from being read for an export.
    video.crossOrigin = 'anonymous';
    // Without it, browsers only load the start of the file and wait for a
    // play to load the rest.
    video.preload = 'auto';
    video.playsInline = true;
    if (startAt > 0) {
      const element = video;
      element.preload = 'metadata';
      element.addEventListener(
        'loadedmetadata',
        () => {
          if (element.currentTime === 0) element.currentTime = startAt;
          element.preload = 'auto';
        },
        { once: true },
      );
    }
    video.src = src;
    pool.set(id, video);
  }
  return video;
}

/**
 * The element {@link videoElement} made for a key and source, if it made one.
 */
export function findVideoElement(
  key: string,
  src: string,
): HTMLVideoElement | null {
  return pool.get(`${key}/${src}`) ?? null;
}
