import type { Player, Project } from '@saranatour1/core';
import { useEffect } from 'react';
import { usePersistentState } from './usePersistentState';

/** The shortest scene length, in seconds, the editor sets. */
export const MIN_SCENE_LENGTH = 0.1;

export const fittedSceneLength = (seconds: number) =>
  Math.max(Math.ceil(seconds * 10) / 10, MIN_SCENE_LENGTH);

function parseLength(stored: unknown): number | null {
  if (typeof stored !== 'number' || !Number.isFinite(stored)) return null;
  return stored >= MIN_SCENE_LENGTH ? stored : null;
}

/**
 * The length, in seconds, that the editor gives the project's scenes, saved
 * in the browser per project. `null` leaves the length to the scenes.
 *
 * @remarks
 * The length is passed to the scenes as the project variable named
 * `variable`, so a scene follows it by waiting for that long:
 *
 * ```ts
 * yield* waitFor(useScene().variables.get('sceneLength', 5)());
 * ```
 *
 * The scenes are recalculated whenever the length changes, so the timeline
 * and renders follow it.
 */
export function useSceneLength(
  player: Player | null,
  project: Project,
  variable: string | undefined,
  /** The name the length is saved under, when it isn't the project's own. */
  name = project.name,
) {
  const [seconds, setSeconds] = usePersistentState<number | null>(
    `motion-canvas-editor:scene-length:${name}`,
    null,
    parseLength,
  );

  useEffect(() => {
    if (!player || !variable || seconds === null) return;
    const variables = { ...project.variables, [variable]: seconds };
    // Renders read the project's variables, and the player its scenes'.
    project.variables = variables;
    player.setVariables(variables);
    for (const scene of player.playback.onScenesRecalculated.current) {
      scene.reload();
    }
  }, [player, project, variable, seconds]);

  return [seconds, setSeconds] as const;
}
