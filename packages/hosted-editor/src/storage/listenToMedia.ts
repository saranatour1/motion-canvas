import {
  type SoundAnalysis,
  analyzeSound,
  peaksOf,
} from '@motion-canvas/editor-react/sound';
import type {ConvexReactClient} from 'convex/react';
import {useEffect, useRef} from 'react';
import {api} from '../lib/api';

/** Decodes a file's sound in the browser and listens to it. */
export async function listenTo(src: string): Promise<SoundAnalysis> {
  const response = await fetch(src);
  if (!response.ok) throw new Error(`Couldn't download ${src}.`);
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await response.arrayBuffer());
    const channels = Array.from(
      {length: decoded.numberOfChannels},
      (_, index) => decoded.getChannelData(index),
    );
    return analyzeSound(peaksOf(channels), decoded.duration);
  } finally {
    void context.close();
  }
}

interface StoredFile {
  hash: string;
  src: string;
  type: string;
  listened: boolean;
}

/**
 * Listens to the person's uploaded video and audio files that haven't been
 * yet, one at a time, and keeps what it heard so agents can time animations
 * to the music. A file that can't be decoded, such as a video without sound,
 * is tried once per visit.
 */
export function useListenToMedia(
  client: ConvexReactClient,
  files: readonly StoredFile[] | undefined,
) {
  const tried = useRef(new Set<string>());
  const busy = useRef(false);
  useEffect(() => {
    if (!files || busy.current) return;
    const next = files.find(
      file =>
        !file.listened &&
        /^(audio|video)\//.test(file.type) &&
        !tried.current.has(file.hash),
    );
    if (!next) return;
    tried.current.add(next.hash);
    busy.current = true;
    client
      .action(api.media.link, {hash: next.hash})
      .then(listenTo)
      .then(sound =>
        client.mutation(api.media.listen, {hash: next.hash, sound}),
      )
      .catch(() => {})
      .finally(() => {
        busy.current = false;
      });
  }, [client, files]);
}
