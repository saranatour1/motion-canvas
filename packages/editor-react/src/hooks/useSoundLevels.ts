import type {Player} from '@saranatour1/core';
import {useEffect, useMemo} from 'react';
import {setSoundLevels} from '../sound/levels';
import type {EditorItem} from '../items/types';

/**
 * Loads the loudness of every video a sound visualizer follows, so the
 * visualizers can draw it, and draws the frame again once a sound loads.
 */
export function useSoundLevels(player: Player | null, items: EditorItem[]) {
  const sources = useMemo(() => {
    const result = new Set<string>();
    for (const item of items) {
      if (item.type !== 'visualizer') continue;
      const source = items.find(other => other.id === item.values.source);
      const src = source?.values.src;
      if (typeof src === 'string' && src) result.add(src);
    }
    return [...result].sort();
  }, [items]);
  const key = sources.join('\n');

  useEffect(() => {
    if (!player || sources.length === 0) return;
    const unsubscribers = sources.map(src =>
      player.audioResources.get(src).onData.subscribe(data => {
        if (data.duration <= 0) return;
        setSoundLevels(src, data.peaks, data.duration);
        player.requestRender();
      }),
    );
    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
    };
    // `key` changes only when the set of sources does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, key]);
}
