import type {Player} from '@saranatour1/core';
import {useEffect, useMemo} from 'react';
import {clipSound, onClipSound} from '../sound/clipSound';
import {setSoundLevels} from '../sound/levels';
import {clipOf} from '../items/clips';
import {speedOf} from '../items/sound';
import type {EditorItem} from '../items/types';

/** A sound a visualizer follows, and for a video the part of it shown. */
interface Followed {
  src: string;
  /** For a video, the seconds of it its clip shows. */
  part?: [number, number];
}

/**
 * Loads the loudness of every sound a sound visualizer follows, so the
 * visualizers can draw it, and draws the frame again once a sound loads. A
 * video can be far longer than its clip, so only the part it shows is loaded.
 */
export function useSoundLevels(player: Player | null, items: EditorItem[]) {
  const followed = useMemo(() => {
    const result = new Map<string, Followed>();
    for (const item of items) {
      if (item.type !== 'visualizer') continue;
      const source = items.find(other => other.id === item.values.source);
      const src = source?.values.src;
      if (!source || typeof src !== 'string' || !src) continue;
      if (source.type !== 'video' || !player) {
        result.set(src, {src});
        continue;
      }
      const start = Number(source.values.start ?? 0);
      // Without a clip, the video plays for its whole scene.
      const scene = player.playback.onScenesRecalculated.current.find(
        candidate => candidate.name === source.scene,
      );
      const sceneLength = scene ? scene.lastFrame - scene.firstFrame : 0;
      const clip = clipOf(source, sceneLength);
      const length = player.status.framesToSeconds(clip.end - clip.start);
      result.set(src, {
        src,
        part: [start, start + length * speedOf(source.values)],
      });
    }
    return [...result.values()].sort((a, b) => a.src.localeCompare(b.src));
  }, [items, player]);
  const key = JSON.stringify(followed);

  useEffect(() => {
    if (!player || followed.length === 0) return;
    const unsubscribers = followed.map(({src, part}) => {
      if (!part) {
        return player.audioResources.get(src).onData.subscribe(data => {
          if (data.duration <= 0) return;
          setSoundLevels(src, data.peaks, data.duration);
          player.requestRender();
        });
      }
      const [from, to] = part;
      let shown: unknown = null;
      const update = () => {
        const sound = clipSound(src, from, to);
        if (!sound || sound === shown || sound.data.duration <= 0) return;
        shown = sound;
        setSoundLevels(src, sound.data.peaks, sound.data.duration, sound.from);
        player.requestRender();
      };
      update();
      return onClipSound(update);
    });
    return () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
    };
    // `key` changes only when the followed sounds do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, key]);
}
