import { all } from '../flow/all.js';
import { createSignal } from '../signals/createSignal.js';
import { ThreadGenerator } from '../threading/ThreadGenerator.js';
import { clampRemap } from '../tweening/interpolationFunctions.js';
import { easeInOutCubic, linear } from '../tweening/timingFunctions.js';
import { BBox } from '../types/BBox.js';
import { Vector2 } from '../types/Vector.js';
import { useScene } from '../utils/useScene.js';
import { useTransition } from './useTransition.js';

/**
 * Perform a transition that zooms in on a given area of the scene.
 *
 * @param area - The area on which to zoom in.
 * @param duration - The duration of the transition.
 */
export function* zoomInTransition(area: BBox, duration = 0.6): ThreadGenerator {
  const scale = useScene().getRealSize().div(area.size);

  const currentPosition = Vector2.createSignal(area.position);
  const currentScale = Vector2.createSignal(Vector2.one.div(scale));
  const previousPosition = Vector2.createSignal(0);
  const previousScale = Vector2.createSignal(1);
  const alpha = createSignal(0);

  const endTransition = useTransition(
    ctx => {
      ctx.globalAlpha = clampRemap(0.1, 0.5, 0, 1, alpha());
      ctx.translate(currentPosition.x(), currentPosition.y());
      ctx.scale(currentScale.x(), currentScale.y());
    },
    ctx => {
      ctx.globalAlpha = clampRemap(0.5, 0.9, 1, 0, alpha());
      ctx.translate(previousPosition.x(), previousPosition.y());
      ctx.scale(previousScale.x(), previousScale.y());
    },
  );

  const timing = (v: number) => easeInOutCubic(v * v);
  yield* all(
    currentPosition(Vector2.zero, duration, timing),
    previousPosition(area.position.flipped.mul(scale), duration, timing),
    currentScale(1, duration, timing),
    previousScale(scale, duration, timing),
    alpha(1, duration, linear),
  );

  endTransition();
}
