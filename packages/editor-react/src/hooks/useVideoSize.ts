import type { Project } from '@saranatour1/core';
import { Vector2 } from '@saranatour1/core';
import { useCallback, useEffect } from 'react';
import type { ProjectStore, StoredProject } from '../project/store';
import type { PlayerHandle } from './usePlayer';
import { usePersistentState } from './usePersistentState';

/** A video size, in pixels. */
export interface VideoSize {
  width: number;
  height: number;
}

/** A shape the video can take, with the size it gets. */
interface VideoShape {
  label: string;
  hint: string;
  size: VideoSize;
}

/** The shapes the preview bar offers, widest first. */
export const VIDEO_SHAPES: VideoShape[] = [
  { label: '16:9', hint: 'Landscape', size: { width: 1920, height: 1080 } },
  { label: '1:1', hint: 'Square', size: { width: 1080, height: 1080 } },
  { label: '4:5', hint: 'Portrait post', size: { width: 1080, height: 1350 } },
  { label: '9:16', hint: 'Vertical', size: { width: 1080, height: 1920 } },
];

/** The ratio of a size in its smallest whole numbers, such as 16:9. */
export function aspectRatio(width: number, height: number) {
  let a = Math.round(width);
  let b = Math.round(height);
  while (b) [a, b] = [b, a % b];
  return a ? `${Math.round(width) / a}:${Math.round(height) / a}` : '';
}

function parseSize(stored: unknown): VideoSize | null {
  if (typeof stored !== 'object' || stored === null) return null;
  const { width, height } = stored as Partial<VideoSize>;
  const valid = (value: unknown) =>
    typeof value === 'number' && Number.isInteger(value) && value > 0;
  return valid(width) && valid(height)
    ? { width: width as number, height: height as number }
    : null;
}

/** The smallest and largest side a video can have, in pixels. */
export const MIN_VIDEO_SIDE = 16;
const MAX_VIDEO_SIDE = 7680;

/**
 * A video size from any width and height: whole, even numbers (as video
 * encoders need) between the smallest and largest side.
 */
export function videoSize(width: number, height: number): VideoSize {
  const side = (value: number) =>
    Math.min(
      Math.max(Math.round((Number(value) || 0) / 2) * 2, MIN_VIDEO_SIDE),
      MAX_VIDEO_SIDE,
    );
  return { width: side(width), height: side(height) };
}

/**
 * The size of the video, saved in the browser per project, and with the
 * project itself when its store keeps sizes, so it follows the project to
 * other browsers and agents see it. `null` keeps the size the project sets.
 *
 * @remarks
 * A new size goes to the project's settings, so renders use it, and to the
 * player and the stage, so the preview redraws at once.
 */
export function useVideoSize(
  handle: PlayerHandle | null,
  project: Project,
  /** The name the size is saved under, when it isn't the project's own. */
  name = project.name,
  store?: ProjectStore,
) {
  const [size, setLocalSize] = usePersistentState<VideoSize | null>(
    `motion-canvas-editor:video-size:${name}`,
    null,
    parseSize,
  );

  // The size saved with the project wins over the browser's copy, and a
  // change made elsewhere, such as by an agent, shows at once.
  useEffect(() => {
    if (!store?.setSize) return;
    let live = true;
    const take = (stored: StoredProject | null) => {
      const saved = parseSize(stored?.size);
      if (!live || !saved) return;
      setLocalSize(previous =>
        previous?.width === saved.width && previous.height === saved.height
          ? previous
          : saved,
      );
    };
    store.load(name).then(take, () => {});
    const stop = store.watch?.(name, take);
    return () => {
      live = false;
      stop?.();
    };
  }, [store, name, setLocalSize]);

  const setSize = useCallback(
    (next: VideoSize) => {
      const fitted = videoSize(next.width, next.height);
      setLocalSize(fitted);
      store?.setSize?.(name, fitted).catch(error => {
        console.warn('Could not save the video size with the project.', error);
      });
    },
    [store, name, setLocalSize],
  );

  useEffect(() => {
    if (!handle || size === null) return;
    project.meta.shared.size.set(new Vector2(size.width, size.height));
    const settings = {
      ...project.meta.getFullRenderingSettings(),
      ...project.meta.getFullPreviewSettings(),
    };
    handle.stage.configure(settings);
    void handle.player.configure(settings);
  }, [handle, project, size]);

  return [size, setSize] as const;
}
