import type { WatchTranscript } from '@motion-canvas/editor-react';
import type { ConvexReactClient } from 'convex/react';
import { api } from '../lib/api';

export function createWatchTranscript(
  client: ConvexReactClient,
): WatchTranscript {
  return (src, onChange) => {
    const watch = client.watchQuery(api.transcripts.forFile, { src });
    const report = () => {
      try {
        const result = watch.localQueryResult();
        if (result !== undefined) onChange(result);
      } catch {
        onChange(null);
      }
    };
    report();
    return watch.onUpdate(report);
  };
}
