import type { TranscribeItem } from '@motion-canvas/editor-react';
import type { ConvexReactClient } from 'convex/react';
import { ConvexError } from 'convex/values';
import { api } from '../lib/api';

/** How often to try again while a new item hasn't reached the server. */
const RETRIES = 5;

const messageOf = (error: unknown) =>
  error instanceof ConvexError
    ? String(error.data)
    : error instanceof Error
      ? error.message
      : String(error);

/**
 * Transcribes an item with the server's captions job, and resolves once the
 * captions are written to its scene, which the editor then shows.
 */
export function createTranscribe(client: ConvexReactClient): TranscribeItem {
  return async (project, item, fps) => {
    let id;
    for (let attempt = 0; ; attempt++) {
      try {
        id = await client.mutation(api.captions.transcribe, {
          project,
          item,
          fps,
        });
        break;
      } catch (error) {
        // An item added a moment ago may not be saved yet.
        const message = messageOf(error);
        if (attempt >= RETRIES || !/no item|no project/i.test(message)) {
          throw new Error(message, { cause: error });
        }
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
    const job = id;
    await new Promise<void>((resolve, reject) => {
      const watch = client.watchQuery(api.captions.job, { id: job });
      const check = () => {
        const current = watch.localQueryResult();
        if (current?.status === 'done') {
          stop();
          resolve();
        } else if (current?.status === 'failed') {
          stop();
          reject(new Error(current.error ?? 'The transcription failed.'));
        }
      };
      const stop = watch.onUpdate(check);
      check();
    });
  };
}
