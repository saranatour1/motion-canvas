import type { Player } from '@saranatour1/core';
import { useEffect, useRef } from 'react';

const VIEW_KEY = 'motion-canvas-editor:view:';

/** How long the playhead rests before where it is gets saved. */
const SAVE_DELAY = 400;

interface LastView {
  frame: number;
  selected: string[];
}

function readView(project: string): LastView | null {
  try {
    const stored = JSON.parse(localStorage.getItem(VIEW_KEY + project) ?? '');
    return typeof stored?.frame === 'number' && Array.isArray(stored.selected)
      ? stored
      : null;
  } catch {
    return null;
  }
}

function saveView(project: string, view: LastView) {
  try {
    localStorage.setItem(VIEW_KEY + project, JSON.stringify(view));
  } catch {
    // Storage can be full or unavailable; the view just isn't kept.
  }
}

/**
 * Brings a project back the way it was last left in this browser: the
 * playhead where it stopped and the same items selected. Saves both as they
 * change.
 */
export function useLastView(
  project: string,
  player: Player | null,
  loaded: boolean,
  itemIds: string[],
  selected: string[],
  select: (ids: string[]) => void,
) {
  const restored = useRef(false);
  const view = useRef<LastView>({ frame: 0, selected: [] });
  // A seek waits until the scenes are measured, or it would stop at frame 0.
  const pendingSeek = useRef<number | null>(null);

  useEffect(() => {
    if (!player || !loaded || restored.current) return;
    restored.current = true;
    const last = readView(project);
    if (!last) return;
    view.current = last;
    if (player.onDurationChanged.current > 0) player.requestSeek(last.frame);
    else pendingSeek.current = last.frame;
    const ids = new Set(itemIds);
    const still = last.selected.filter(id => ids.has(id));
    if (still.length > 0) select(still);
  }, [player, loaded, project, itemIds, select]);

  useEffect(() => {
    if (!restored.current) return;
    view.current = { ...view.current, selected };
    saveView(project, view.current);
  }, [project, selected]);

  useEffect(() => {
    if (!player) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopDuration = player.onDurationChanged.subscribe(duration => {
      const frame = pendingSeek.current;
      if (frame === null || duration <= 0) return;
      pendingSeek.current = null;
      player.requestSeek(frame);
    });
    const stopFrames = player.onFrameChanged.subscribe(frame => {
      if (!restored.current || pendingSeek.current !== null) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        view.current = { ...view.current, frame };
        saveView(project, view.current);
      }, SAVE_DELAY);
    }, false);
    return () => {
      clearTimeout(timer);
      stopDuration();
      stopFrames();
    };
  }, [player, project]);
}
