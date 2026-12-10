import type {ProjectStore} from '@motion-canvas/editor-react';
import type {ConvexReactClient} from 'convex/react';
import {api} from '../lib/api';

/** Saves the signed-in person's projects to Convex. */
export function convexProjectStore(client: ConvexReactClient): ProjectStore {
  return {
    async load(project) {
      const document = await client.query(api.projects.load, {name: project});
      return document === null ? null : JSON.parse(document);
    },
    async save(project, document) {
      await client.mutation(api.projects.save, {
        name: project,
        document: JSON.stringify(document),
      });
    },
  };
}
