import type {Player, Scene} from '@saranatour1/core';
import {useEffect, useRef} from 'react';
import {clipOf, clipStart, showsAt} from '../items/clips';
import {valuesAt} from '../items/keyframes';
import {fileTime, playsSound, soundGain, speedOf} from '../items/sound';
import type {EditorItem, ItemType} from '../items/types';
import {sceneFrameOf} from './useSceneFrame';

/** How far, in seconds, the sound may drift from the picture before a seek. */
const MAX_DRIFT = 0.15;

/**
 * Plays the sound of the current scene's video and audio items while the
 * player plays, at each item's volume, with its fades.
 *
 * @remarks
 * The editor sets a video's time on every frame instead of playing it, so the
 * video node only shows pictures. Its sound comes from an audio element per
 * item, which plays along with the player. When the player falls behind the
 * sound, as on a machine that can't draw every frame in time, the player skips
 * ahead to the sound, so the sound never stutters. When the sound falls
 * behind, as while it loads, the sound seeks back into step. It follows the player's mute, volume and speed, and stays quiet
 * outside the item's clip and while the item is hidden.
 */
export function useVideoSound(
  player: Player | null,
  scene: Scene | null,
  items: EditorItem[],
  itemTypes: ItemType[],
) {
  const elements = useRef(new Map<string, HTMLAudioElement>());
  // Read on every frame, so the latest items are used without subscribing
  // again each time they change.
  const latest = useRef({scene, items, itemTypes});
  latest.current = {scene, items, itemTypes};
  const refresh = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!player) return;
    const sounds = elements.current;

    const update = () => {
      const {scene, items, itemTypes} = latest.current;
      const state = player.onStateChanged.current;
      const frame = sceneFrameOf(player, scene);
      const fps = player.status.fps;
      const playing = !state.paused && !state.muted;
      const kept = new Set<string>();
      // The player catches up with one sound at most per frame.
      let caughtUp = false;

      for (const item of items) {
        const type = itemTypes.find(other => other.type === item.type);
        if (!playsSound(type) || item.scene !== scene?.name) continue;
        const values = valuesAt(item, type, frame);
        const src = typeof values.src === 'string' ? values.src : '';
        if (!src) continue;
        kept.add(item.id);

        let sound = sounds.get(item.id);
        if (!sound) {
          sound = new Audio();
          sound.preload = 'auto';
          sounds.set(item.id, sound);
        }
        if (sound.getAttribute('src') !== src) sound.src = src;

        const duration = Number.isFinite(sound.duration) ? sound.duration : 0;
        const speed = speedOf(values);
        let time = fileTime(values, Math.max(0, frame - clipStart(item)) / fps);
        if (values.loop && duration > 0) time %= duration;
        const audible =
          playing &&
          !item.hidden &&
          showsAt(item, frame) &&
          speed > 0 &&
          (duration === 0 || time < duration);

        if (!audible) {
          if (!sound.paused) sound.pause();
          continue;
        }
        const sceneLength = scene ? scene.lastFrame - scene.firstFrame : 0;
        const clip = clipOf(item, sceneLength);
        const gain = soundGain(
          values,
          Math.max(0, frame - clip.start) / fps,
          (clip.end - clip.start) / fps,
        );
        sound.volume = Math.min(Math.max(state.volume * gain, 0), 1);
        sound.playbackRate = (state.speed > 0 ? state.speed : 1) * speed;
        // A faster sound drifts further between two frames.
        const maxDrift = MAX_DRIFT * Math.max(1, speed);
        if (sound.paused) {
          sound.currentTime = time;
          // Refused when the page hasn't been interacted with yet, which the
          // next play after a click fixes.
          sound.play().catch(() => {});
        } else {
          const ahead = sound.currentTime - time;
          if (
            ahead > maxDrift &&
            !caughtUp &&
            scene &&
            state.speed === 1 &&
            !values.loop
          ) {
            // The picture is late: skip to where the sound is.
            caughtUp = true;
            const start = Number(values.start ?? 0);
            player.requestSeek(
              scene.firstFrame +
                clipStart(item) +
                Math.round(((sound.currentTime - start) / speed) * fps),
            );
          } else if (Math.abs(ahead) > maxDrift) {
            sound.currentTime = time;
          }
        }
      }

      for (const [id, sound] of sounds) {
        if (kept.has(id)) continue;
        sound.pause();
        sound.removeAttribute('src');
        sound.load();
        sounds.delete(id);
      }
    };

    const unsubscribeFrame = player.onFrameChanged.subscribe(update, false);
    const unsubscribeState = player.onStateChanged.subscribe(update, false);
    refresh.current = update;
    update();
    return () => {
      refresh.current = null;
      unsubscribeFrame();
      unsubscribeState();
      for (const sound of sounds.values()) sound.pause();
    };
  }, [player]);

  // A change to the items, such as a hidden item or a new source, applies at
  // once, without waiting for the next frame.
  useEffect(() => {
    refresh.current?.();
  }, [scene, items, itemTypes]);
}
