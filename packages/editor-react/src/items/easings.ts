import {
  easeInCubic,
  easeInOutBack,
  easeInOutCubic,
  easeInOutSine,
  easeOutBack,
  easeOutBounce,
  easeOutCubic,
  easeOutElastic,
  linear,
} from '@saranatour1/core';
import type { EasingName } from './types';

/** The easing a new keyframe gets, the same one Motion Canvas tweens use. */
export const defaultEasing: EasingName = 'easeInOutCubic';

/** The easings a keyframe can use, in the order the inspector lists them. */
export const easingOptions: { value: EasingName; label: string }[] = [
  { value: 'easeInOutCubic', label: 'Smooth' },
  { value: 'linear', label: 'Linear' },
  { value: 'easeInCubic', label: 'Ease in' },
  { value: 'easeOutCubic', label: 'Ease out' },
  { value: 'easeInOutSine', label: 'Gentle' },
  { value: 'easeInOutBack', label: 'Anticipate' },
  { value: 'easeOutBack', label: 'Overshoot' },
  { value: 'easeOutElastic', label: 'Elastic' },
  { value: 'easeOutBounce', label: 'Bounce' },
  { value: 'hold', label: 'Hold, then jump' },
];

const functions: Record<EasingName, (value: number) => number> = {
  easeInOutCubic: value => easeInOutCubic(value),
  linear: value => linear(value),
  easeInCubic: value => easeInCubic(value),
  easeOutCubic: value => easeOutCubic(value),
  easeInOutSine: value => easeInOutSine(value),
  easeInOutBack: value => easeInOutBack(value),
  easeOutBack: value => easeOutBack(value),
  easeOutElastic: value => easeOutElastic(value),
  easeOutBounce: value => easeOutBounce(value),
  hold: value => (value >= 1 ? 1 : 0),
};

export function isEasingName(value: unknown): value is EasingName {
  return typeof value === 'string' && value in functions;
}

/** Eases a progress between 0 and 1. */
export function ease(name: EasingName, progress: number): number {
  return (functions[name] ?? functions[defaultEasing])(progress);
}
