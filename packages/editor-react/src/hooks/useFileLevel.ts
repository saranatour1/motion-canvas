import { useMemo, useSyncExternalStore } from 'react';
import { type ClipSound, clipSound, onClipSound } from '../sound/clipSound';

const LONGEST = 30 * 60;

export function useFileLevel(src: string, from: number, to: number) {
  const listened = to > from && to - from <= LONGEST;
  const sound = useSyncExternalStore(
    onClipSound,
    () => (listened ? clipSound(src, from, to) : null),
    () => null,
  );
  return useMemo(() => (sound ? levelOf(sound) : undefined), [sound]);
}

function levelOf({ from, data }: ClipSound) {
  const pairs = Math.floor(data.peaks.length / 2);
  const loudest = data.absoluteMax || 1;
  return (time: number) => {
    const pair = Math.floor(((time - from) / data.duration) * pairs);
    if (pair < 0 || pair >= pairs) return null;
    return (data.peaks[pair * 2] - data.peaks[pair * 2 + 1]) / 2 / loudest;
  };
}
