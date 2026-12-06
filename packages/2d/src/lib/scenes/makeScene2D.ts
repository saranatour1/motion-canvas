import {
  createSceneMetadata,
  DescriptionOf,
  ThreadGeneratorFactory,
} from '@motion-canvas/core';
import type {View2D} from '../components/index.js';
import {Scene2D} from './Scene2D.js';

export function makeScene2D(
  runner: ThreadGeneratorFactory<View2D>,
): DescriptionOf<Scene2D> {
  return {
    klass: Scene2D,
    config: runner,
    stack: new Error().stack,
    meta: createSceneMetadata(),
    plugins: ['@motion-canvas/2d/editor'],
  };
}
