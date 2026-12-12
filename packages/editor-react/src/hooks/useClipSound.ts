import {useEffect, useState, useSyncExternalStore} from 'react';
import {
  type ClipSound,
  clipSound,
  latestClipSound,
  onClipSound,
} from '../sound/clipSound';

/** How long the times have to stay put before another part is loaded. */
const SETTLE_DELAY = 400;

/**
 * The sound of the video at `src` from `from` to `to` seconds, loaded once
 * the times stop changing, so trimming a clip doesn't load every step. Until
 * then it's the part that loaded last, or `null`.
 */
export function useClipSound(
  src: string,
  from: number,
  to: number,
): ClipSound | null {
  const [settled, setSettled] = useState({from, to});
  useEffect(() => {
    if (settled.from === from && settled.to === to) return;
    const timer = setTimeout(() => setSettled({from, to}), SETTLE_DELAY);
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
