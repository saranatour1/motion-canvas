import type { Player } from '@saranatour1/core';
import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { SceneItems } from '../items/sceneItems';
import type { EditorItem, ItemType, NodeLibrary } from '../items/types';

/**
 * Keeps the items in the player's scenes. Returns `null` until there is a
 * player, or when there is no node library to make the items with.
 */
export function useSceneItems(
  player: Player | null,
  library: NodeLibrary | undefined,
  items: EditorItem[],
  types: ItemType[],
): SceneItems | null {
  const typeMap = useMemo(
    () => new Map(types.map(type => [type.type, type])),
    [types],
  );
  const [controller, setController] = useState<SceneItems | null>(null);
  const currentTypes = useEffectEvent(() => typeMap);

  useEffect(() => {
    if (!player || !library) return;
    const created = new SceneItems(player, library, currentTypes());
    setController(created);
    return () => {
      created.dispose();
      setController(null);
    };
  }, [player, library]);

  useEffect(() => {
    controller?.setItems(items, typeMap);
  }, [controller, items, typeMap]);

  return controller;
}
