import type { Player, Scene } from '@saranatour1/core';
import { useCallback, useSyncExternalStore } from 'react';

const noScenes: Scene[] = [];

/** The player's scenes, and the one that is playing. */
export function useScenes(player: Player | null): {
  scenes: Scene[];
  current: Scene | null;
} {
  const subscribeScenes = useCallback(
    (onChange: () => void) =>
      player?.playback.onScenesRecalculated.subscribe(onChange, false) ??
      (() => {}),
    [player],
  );
  const scenes = useSyncExternalStore(
    subscribeScenes,
    () => player?.playback.onScenesRecalculated.current ?? noScenes,
  );

  const subscribeCurrent = useCallback(
    (onChange: () => void) =>
      player?.playback.onSceneChanged.subscribe(onChange, false) ?? (() => {}),
    [player],
  );
  const current = useSyncExternalStore(subscribeCurrent, () =>
    player ? player.playback.currentScene : null,
  );

  return { scenes, current };
}
