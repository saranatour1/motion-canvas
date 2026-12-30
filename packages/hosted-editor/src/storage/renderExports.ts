import { type EditorItem, defaultItemTypes } from '@motion-canvas/editor-react';
import { type ConvexReactClient, useQuery } from 'convex/react';
import { useEffect, useRef, useState } from 'react';
import type { Id } from '../../convex/_generated/dataModel';
import { loadRenderBundle } from '../bundle/projectBundle';
import { api } from '../lib/api';
import { messageOf } from '../lib/convex';
import { hex } from './uploadMedia';

const HEARTBEAT = 10_000;

export interface ExportRequest {
  id: Id<'exports'>;
  token: string;
  session?: string;
}

export async function renderExport(
  client: ConvexReactClient,
  { id, token, session }: ExportRequest,
): Promise<'done' | 'taken'> {
  const claimed = await client.mutation(api.exports.claim, {
    id,
    token,
    ...(session ? { session } : {}),
  });
  if (!claimed) return 'taken';
  const job = { id, token, claim: claimed.claim };
  let done = 0;
  const beat = setInterval(
    () =>
      void client
        .mutation(api.exports.progress, { ...job, done })
        .catch(() => {}),
    HEARTBEAT,
  );
  try {
    const items = claimed.items as EditorItem[];
    const { project, library } = await loadRenderBundle(
      claimed.size,
      Math.max(0, ...items.map(item => item.clip?.end ?? 0)),
    );
    if (!library) {
      throw new Error('The node library could not be loaded.');
    }
    const { renderVideo } = await import('@motion-canvas/editor-react/render');
    const video = await renderVideo({
      project,
      items,
      itemTypes: defaultItemTypes,
      library,
      scale: claimed.scale,
      name: claimed.project,
      onProgress: value => {
        done = value;
      },
    });
    const hash = hex(
      await crypto.subtle.digest('SHA-256', await video.blob.arrayBuffer()),
    );
    const { uploadUrl } = await client.mutation(api.exports.reserve, {
      ...job,
      hash,
      size: video.blob.size,
    });
    if (uploadUrl) {
      const response = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'video/mp4' },
        body: video.blob,
      });
      if (!response.ok) {
        throw new Error(`The video could not be stored: ${response.status}.`);
      }
    }
    await client.action(api.exports.finish, job);
    return 'done';
  } catch (error) {
    await client
      .action(api.exports.finish, { ...job, error: messageOf(error) })
      .catch(() => {});
    throw error;
  } finally {
    clearInterval(beat);
  }
}

export function useRenderExports(client: ConvexReactClient) {
  const requests = useQuery(api.exports.pending);
  const tried = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!requests || busy) return;
    const next = requests.find(request => !tried.current.has(request.id));
    if (!next) return;
    tried.current.add(next.id);
    setBusy(true);
    renderExport(client, next)
      .catch(error => console.warn('Could not render an export.', error))
      .finally(() => setBusy(false));
  }, [client, requests, busy]);
}
