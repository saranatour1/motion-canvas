import type { Player, Scene } from '@saranatour1/core';
import { useCallback, useSyncExternalStore } from 'react';
import { useSubscribableValue } from './useSubscribableValue';

/** The frame a scene is on, counted from its own first frame. */
export function sceneFrameOf(player: Player, scene: Scene | null): number {
  return scene ? Math.max(0, player.status.frame - scene.firstFrame) : 0;
}

/**
 * The frame the current scene is on, counted from its own first frame, which
 * is how keyframes count. Re-renders on every frame.
 */
export function useSceneFrame(player: Player, scene: Scene | null): number {
  const frame = useSubscribableValue(player.onFrameChanged);
  return scene ? Math.max(0, frame - scene.firstFrame) : 0;
}

/**
 * Reads the current scene's frame through `view`, and re-renders only when
 * what `view` returns changes. A panel that shows the same thing on most
 * frames uses it to skip the frames in between. `view` should return a
 * number, a string or a boolean, which are compared by value.
 */
export function useSceneFrameView<T>(
  player: Player,
  scene: Scene | null,
  view: (frame: number) => T,
): T {
  const subscribe = useCallback(
    (onChange: () => void) => player.onFrameChanged.subscribe(onChange, false),
    [player],
  );
  return useSyncExternalStore(subscribe, () =>
    view(sceneFrameOf(player, scene)),
  );
}
