import type { Player, Scene } from '@saranatour1/core';
import { findVideoElement, videoElement } from '@saranatour1/core';
import { useEffect, useEffectEvent, useRef } from 'react';
import { clipOf, clipStart, showsAt } from '../items/clips';
import { valuesAt } from '../items/keyframes';
import { NODES_AHEAD, mediaKey } from '../items/sceneItems';
import { fileTime, playsSound, soundGain, speedOf } from '../items/sound';
import type { EditorItem, ItemType } from '../items/types';
import { sceneFrameOf } from './useSceneFrame';

/** How far, in seconds, the sound may drift from the picture before a seek. */
const MAX_DRIFT = 0.15;

/** How far, in seconds, a video waiting for its clip may be from its start. */
const CUE_TOLERANCE = 0.05;

/** The events that tell a video has stopped to wait for its file. */
const STALL_EVENTS = ['waiting', 'seeking', 'stalled'] as const;

/**
 * Plays the sound of the current scene's video and audio items while the
 * player plays, at each item's volume, with its fades.
 *
 * @remarks
 * A video's sound comes from the element its node draws the picture from, so
 * both come from one download and stay together: while the video waits for
 * its file, the picture and its sound wait with it. The video node plays and
 * seeks that element, and this hook only sets how loud it is. Before its clip
 * starts, a video is moved to its first frame, so it has loaded that part when
 * the clip starts.
 *
 * An audio item plays from an audio element of its own, which plays along
 * with the player. It pauses while a video waits for its file, and seeks back
 * into step when it drifts.
 *
 * When the player falls behind the sound, as on a machine that can't draw
 * every frame in time, the player skips ahead to the sound, so the sound never
 * stutters. It follows the player's mute, volume and speed, and stays quiet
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
  const latest = useEffectEvent(() => ({ scene, items, itemTypes }));
  const refresh = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!player) return;
    const sounds = elements.current;
    // The videos whose stalls are listened to, so the audio items pause as
    // soon as one stops, even though no frame is drawn while it waits.
    const watched = new Set<HTMLVideoElement>();

    const update = () => {
      const { scene, items, itemTypes } = latest();
      const state = player.onStateChanged.current;
      const frame = sceneFrameOf(player, scene);
      const fps = player.status.fps;
      const playing = !state.paused && !state.muted;
      const sceneLength = scene ? scene.lastFrame - scene.firstFrame : 0;
      const kept = new Set<string>();
      const videos = new Set<HTMLVideoElement>();
      // The player catches up with one sound at most per frame.
      let caughtUp = false;
      // Whether a video on screen is waiting for its file.
      let stalled = false;

      const sounding = items.flatMap(item => {
        const type = itemTypes.find(other => other.type === item.type);
        if (!playsSound(type) || item.scene !== scene?.name) return [];
        const values = valuesAt(item, type, frame);
        const src = typeof values.src === 'string' ? values.src : '';
        if (!src) return [];
        const duration = (element: HTMLMediaElement) =>
          Number.isFinite(element.duration) ? element.duration : 0;
        const speed = speedOf(values);
        const clipTime = Math.max(0, frame - clipStart(item)) / fps;
        const timeIn = (element: HTMLMediaElement) => {
          const time = fileTime(values, clipTime);
          const length = duration(element);
          return values.loop && length > 0 ? time % length : time;
        };
        const audibleIn = (element: HTMLMediaElement) =>
          playing &&
          !item.hidden &&
          showsAt(item, frame) &&
          speed > 0 &&
          (duration(element) === 0 || timeIn(element) < duration(element));
        const clip = clipOf(item, sceneLength);
        const volume = Math.min(
          Math.max(
            state.volume *
              soundGain(
                values,
                Math.max(0, frame - clip.start) / fps,
                (clip.end - clip.start) / fps,
              ),
            0,
          ),
          1,
        );
        // A faster sound drifts further between two frames.
        const maxDrift = MAX_DRIFT * Math.max(1, speed);
        /** Skips the player ahead to a sound that has got ahead of it. */
        const catchUp = (element: HTMLMediaElement) => {
          if (caughtUp || !scene || state.speed !== 1 || values.loop) {
            return false;
          }
          if (element.currentTime - timeIn(element) <= maxDrift) return false;
          caughtUp = true;
          const start = Number(values.start ?? 0);
          player.requestSeek(
            scene.firstFrame +
              clipStart(item) +
              Math.round(((element.currentTime - start) / speed) * fps),
          );
          return true;
        };
        return [
          {
            item,
            type,
            values,
            src,
            speed,
            volume,
            timeIn,
            audibleIn,
            catchUp,
          },
        ];
      });

      const pictures = sounding
        .filter(sound => sound.type?.node === 'Video' && !sound.item.hidden)
        .sort(
          (a, b) =>
            clipStart(a.item) - clipStart(b.item) || b.volume - a.volume,
        )
        .map(sound => ({ ...sound, media: mediaKey(items, sound.item.id) }))
        .filter(
          (sound, at, all) =>
            all.findIndex(
              other =>
                other.media === sound.media &&
                clipStart(other.item) === clipStart(sound.item),
            ) === at,
        );
      const driven = new Set(
        pictures
          .filter(sound => showsAt(sound.item, frame))
          .map(sound => sound.media),
      );
      const ahead = frame + NODES_AHEAD * fps;
      /** Loads the start of a clip before the clip starts. */
      const cue = (element: HTMLMediaElement, time: number) => {
        if (
          !element.seeking &&
          element.readyState >= HTMLMediaElement.HAVE_METADATA &&
          Math.abs(element.currentTime - time) > CUE_TOLERANCE
        ) {
          element.currentTime = time;
        }
      };
      const isNear = (item: EditorItem) =>
        showsAt(item, frame) ||
        (frame < clipStart(item) && clipStart(item) <= ahead);
      // Videos first, to know whether one is waiting for its file.
      for (const sound of pictures) {
        const { item, values, media } = sound;
        if (!isNear(item)) {
          const loaded = findVideoElement(media, sound.src);
          if (loaded && !driven.has(media) && !loaded.paused) loaded.pause();
          continue;
        }
        const video = videoElement(media, sound.src);
        videos.add(video);
        if (!watched.has(video)) {
          watched.add(video);
          for (const event of STALL_EVENTS) {
            video.addEventListener(event, update);
          }
        }

        if (!showsAt(item, frame)) {
          if (driven.has(media)) continue;
          // Its node isn't drawn outside its clip, so it doesn't stop it.
          if (!video.paused) video.pause();
          video.volume = 0;
          if (frame < clipStart(item)) {
            cue(video, fileTime(values, 0));
            driven.add(media);
          }
          continue;
        }

        if (
          !state.paused &&
          (video.seeking ||
            video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA)
        ) {
          stalled = true;
        }
        const audible = sound.audibleIn(video);
        video.volume = audible ? sound.volume : 0;
        if (audible && !video.paused && !video.seeking) sound.catchUp(video);
      }

      for (const sound of sounding) {
        if (sound.type?.node === 'Video') continue;
        const { item, src } = sound;
        if (!isNear(item)) continue;
        kept.add(item.id);

        let audio = sounds.get(item.id);
        if (!audio) {
          audio = new Audio();
          audio.preload = 'metadata';
          sounds.set(item.id, audio);
        }
        if (audio.getAttribute('src') !== src) audio.src = src;

        if (!sound.audibleIn(audio) || stalled) {
          if (!audio.paused) audio.pause();
          if (frame < clipStart(item)) cue(audio, fileTime(sound.values, 0));
          continue;
        }
        const time = sound.timeIn(audio);
        audio.volume = sound.volume;
        audio.playbackRate = (state.speed > 0 ? state.speed : 1) * sound.speed;
        if (audio.paused) {
          audio.currentTime = time;
          // Refused when the page hasn't been interacted with yet, which the
          // next play after a click fixes.
          audio.play().catch(() => {});
        } else if (
          !sound.catchUp(audio) &&
          Math.abs(audio.currentTime - time) >
            MAX_DRIFT * Math.max(1, sound.speed)
        ) {
          audio.currentTime = time;
        }
      }

      for (const [id, audio] of sounds) {
        if (kept.has(id)) continue;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        sounds.delete(id);
      }
      for (const video of watched) {
        if (videos.has(video)) continue;
        for (const event of STALL_EVENTS) {
          video.removeEventListener(event, update);
        }
        watched.delete(video);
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
      for (const audio of sounds.values()) audio.pause();
      for (const video of watched) {
        for (const event of STALL_EVENTS) {
          video.removeEventListener(event, update);
        }
      }
      watched.clear();
    };
  }, [player]);

  // A change to the items, such as a hidden item or a new source, applies at
  // once, without waiting for the next frame.
  useEffect(() => {
    refresh.current?.();
  }, [scene, items, itemTypes]);
}
