import { findItem } from '../items/find';
import type { EditorItem } from '../items/types';
import type { ActionContext } from './types';

export function rangeTarget(
  items: readonly EditorItem[],
  scene: string | undefined,
  refs: string[] | undefined,
  context: ActionContext,
) {
  const ids = refs?.map(ref => items[findItem(items, ref)].id);
  const where =
    scene ?? (ids ? items.find(item => item.id === ids[0])?.scene : undefined);
  if (where === undefined) {
    throw new Error('Name a `scene` or some `items` to change.');
  }
  return {
    scene: where,
    ids,
    sceneLength: context.sceneLength?.(where) ?? Number.MAX_SAFE_INTEGER,
    typeOf: (item: EditorItem) => context.itemType?.(item.type),
    framesToSeconds: (frames: number) => frames / context.fps,
    newId: () => context.newId(),
  };
}
