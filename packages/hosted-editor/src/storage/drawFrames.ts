import type { Project } from '@saranatour1/core';
import {
  type EditorItem,
  type NodeLibrary,
  defaultItemTypes,
} from '@motion-canvas/editor-react';
import { type ConvexReactClient, useQuery } from 'convex/react';
import { useEffect, useRef, useState } from 'react';
import type { Id } from '../../convex/_generated/dataModel';
import { api } from '../lib/api';

export function useDrawFrames(
  client: ConvexReactClient,
  project: Project,
  library: NodeLibrary | undefined,
) {
  const requests = useQuery(api.frames.pending);
  const handled = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!requests || !library || busy) return;
    const next = requests.find(request => !handled.current.has(request.id));
    if (!next) return;
    handled.current.add(next.id);
    setBusy(true);

    const draw = async () => {
      const stored = await client.query(api.projects.load, {
        name: next.project,
      });
      if (!stored) {
        throw new Error(`There is no project named ${next.project}.`);
      }
      const items = stored.document.items as EditorItem[];
      const { renderSourceFrame, renderStill } =
        await import('@motion-canvas/editor-react/render');
      if (next.item !== undefined) {
        const { image, note } = await renderSourceFrame({
          items,
          item: next.item,
          frame: next.frame,
          fps: project.meta.getFullPreviewSettings().fps,
          width: next.width,
        });
        return { image: await upload(client, image), note };
      }
      const { image, note } = await renderStill({
        project,
        items,
        itemTypes: defaultItemTypes,
        library,
        scene: next.scene,
        frame: next.frame,
        width: next.width,
      });
      return { image: await upload(client, image), note };
    };
    draw()
      .then(
        drawn => client.mutation(api.frames.finish, { id: next.id, ...drawn }),
        (error: unknown) =>
          client.mutation(api.frames.finish, {
            id: next.id,
            error: error instanceof Error ? error.message : String(error),
          }),
      )
      .catch(error => console.warn('Could not answer a frame request.', error))
      .finally(() => setBusy(false));
  }, [client, project, library, requests, busy]);
}

async function upload(client: ConvexReactClient, image: Blob) {
  const response = await fetch(await client.mutation(api.frames.uploadUrl), {
    method: 'POST',
    headers: { 'Content-Type': image.type },
    body: image,
  });
  if (!response.ok) throw new Error('Could not upload the frame.');
  const { storageId } = (await response.json()) as {
    storageId: Id<'_storage'>;
  };
  return storageId;
}
