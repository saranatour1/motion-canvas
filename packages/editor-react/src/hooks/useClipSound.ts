import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  type ClipSound,
  clipSound,
  latestClipSound,
  onClipSound,
} from '../sound/clipSound';

const SETTLE_DELAY = 400;

export function useClipSound(
  src: string,
  from: number,
  to: number,
): ClipSound | null {
  const [settled, setSettled] = useState({ from, to });
  useEffect(() => {
    if (settled.from === from && settled.to === to) return;
    const timer = setTimeout(() => setSettled({ from, to }), SETTLE_DELAY);
    return () => clearTimeout(timer);
  }, [from, to, settled]);

  return useSyncExternalStore(
    onClipSound,
    () =>
      src
        ? (clipSound(src, settled.from, settled.to) ?? latestClipSound(src))
        : null,
    () => null,
  );
}
