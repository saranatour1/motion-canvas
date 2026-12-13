import { MetaField } from '../meta/MetaField.js';
import { ObjectMetaField } from '../meta/ObjectMetaField.js';
import { Random } from './Random.js';
import { SerializedTimeEvent } from './timeEvents/SerializedTimeEvent.js';

/**
 * Create a runtime representation of the scene metadata.
 */
export function createSceneMetadata() {
  return new ObjectMetaField('scene', {
    version: new MetaField('version', 1),
    timeEvents: new MetaField<SerializedTimeEvent[]>('time events', []),
    seed: new MetaField('seed', Random.createSeed()),
  });
}

/**
 * A runtime representation of the scene metadata.
 */
export type SceneMetadata = ReturnType<typeof createSceneMetadata>;
