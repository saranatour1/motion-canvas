import type {Player, Scene} from '@saranatour1/core';
import {useSubscribableValue} from './useSubscribableValue';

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
