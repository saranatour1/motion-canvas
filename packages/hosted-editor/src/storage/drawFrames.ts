import type { Project } from '@saranatour1/core';
import {
  type EditorItem,
  type NodeLibrary,
  defaultItemTypes,
} from '@motion-canvas/editor-react';
import { type ConvexReactClient, useQuery } from 'convex/react';
import { useEffect, useRef } from 'react';
import { api } from '../lib/api';

/**
 * Draws the frames agents ask to see, one at a time, while the editor is
 * open. Each comes from the stored items of the project the agent named, so
 * an agent can look at any of the person's projects, not only the open one,
 * and the preview doesn't move.
 */
export function useDrawFrames(
  client: ConvexReactClient,
  project: Project,
  library: NodeLibrary | undefined,
) {
  const requests = useQuery(api.frames.pending);
  const handled = useRef(new Set<string>());
  const busy = useRef(false);

  useEffect(() => {
    if (!requests || !library || busy.current) return;
    const next = requests.find(request => !handled.current.has(request.id));
    if (!next) return;
    handled.current.add(next.id);
    busy.current = true;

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
        return { image: await dataUrl(image), note };
      }
      const blob = await renderStill({
        project,
        items,
        itemTypes: defaultItemTypes,
        library,
        scene: next.scene,
        frame: next.frame,
        width: next.width,
      });
      return { image: await dataUrl(blob) };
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
      .finally(() => {
        // The answered request leaves the list, which runs this again for
        // the next one.
        busy.current = false;
      });
  }, [client, project, library, requests]);
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
