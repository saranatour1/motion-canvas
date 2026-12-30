import {
  type SoundAnalysis,
  analyzeSound,
  peaksOf,
} from '@motion-canvas/editor-react/sound';
import type { ConvexReactClient } from 'convex/react';
import { useEffect, useRef, useState } from 'react';
import { packSound } from '@motion-canvas/shared/sound';
import { api } from '../lib/api';

/** Decodes a file's sound in the browser and listens to it. */
async function listenTo(src: string): Promise<SoundAnalysis> {
  const response = await fetch(src);
  if (!response.ok) throw new Error(`Couldn't download ${src}.`);
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await response.arrayBuffer());
    const channels = Array.from(
      { length: decoded.numberOfChannels },
      (_, index) => decoded.getChannelData(index),
    );
    return analyzeSound(peaksOf(channels), decoded.duration);
  } finally {
    void context.close();
  }
}

/**
 * The largest file listened to. Its whole sound is decoded in memory, which
 * a long video, now that large ones can be uploaded, would run out of.
 */
const MAX_LISTEN_SIZE = 200 * 1024 * 1024;

interface StoredFile {
  hash: string;
  src: string;
  type: string;
  size: number;
  listened: boolean;
}

/**
 * Listens to the person's uploaded video and audio files that haven't been
 * yet, one at a time, and keeps what it heard so agents can time animations
 * to the music. A file that can't be decoded, such as a video without sound,
 * is tried once per visit. Files over `MAX_LISTEN_SIZE` are left alone.
 */
export function useListenToMedia(
  client: ConvexReactClient,
  files: readonly StoredFile[] | undefined,
) {
  const tried = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!files || busy) return;
    const next = files.find(
      file =>
        !file.listened &&
        file.size <= MAX_LISTEN_SIZE &&
        /^(audio|video)\//.test(file.type) &&
        !tried.current.has(file.hash),
    );
    if (!next) return;
    tried.current.add(next.hash);
    setBusy(true);
    client
      .action(api.media.link, { hash: next.hash })
      .then(listenTo)
      .then(sound =>
        client.mutation(api.media.listen, {
          hash: next.hash,
          sound: packSound(sound),
        }),
      )
      .catch(() => {})
      .finally(() => setBusy(false));
  }, [client, files, busy]);
}
