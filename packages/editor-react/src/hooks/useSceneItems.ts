import type { Player } from '@saranatour1/core';
import { useEffect, useMemo, useState } from 'react';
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

  useEffect(() => {
    if (!player || !library) return;
    const created = new SceneItems(player, library, typeMap);
    setController(created);
    return () => {
      created.dispose();
      setController(null);
    };
    // The type map is passed on with the items below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, library]);

  useEffect(() => {
    controller?.setItems(items, typeMap);
  }, [controller, items, typeMap]);

  return controller;
}
