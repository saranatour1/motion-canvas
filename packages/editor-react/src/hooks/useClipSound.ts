import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  type ClipSound,
  clipSound,
  latestClipSound,
  loadedClipSound,
  onClipSound,
} from '../sound/clipSound';

const SETTLE_DELAY = 400;

/**
 * The sound of part of a file. It is only decoded while `wanted`; until then
 * a part decoded before is still given.
 */
export function useClipSound(
  src: string,
  from: number,
  to: number,
  wanted = true,
): ClipSound | null {
  const [settled, setSettled] = useState({ from, to });
  useEffect(() => {
    if (settled.from === from && settled.to === to) return;
    const timer = setTimeout(() => setSettled({ from, to }), SETTLE_DELAY);
    return () => clearTimeout(timer);
  }, [from, to, settled]);

  return useSyncExternalStore(
    onClipSound,
    () => {
      if (!src) return null;
      if (!wanted) return loadedClipSound(src, settled.from, settled.to);
      return clipSound(src, settled.from, settled.to) ?? latestClipSound(src);
    },
    () => null,
  );
}
