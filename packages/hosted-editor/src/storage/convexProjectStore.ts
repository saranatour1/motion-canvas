import type {ProjectStore} from '@motion-canvas/editor-react';
import {ConvexHttpClient} from 'convex/browser';
import {makeFunctionReference} from 'convex/server';

// The functions in `convex/projects.ts`, named by their path, so the app
// doesn't need the code `convex dev` generates.
const load = makeFunctionReference<'query', {name: string}, string | null>(
  'projects:load',
);
const save = makeFunctionReference<
  'mutation',
  {name: string; document: string},
  null
>('projects:save');

/** Saves projects to the Convex deployment at the URL. */
export function convexProjectStore(url: string): ProjectStore {
  const client = new ConvexHttpClient(url);
  return {
    async load(project) {
      const document = await client.query(load, {name: project});
      return document === null ? null : JSON.parse(document);
    },
    async save(project, document) {
      await client.mutation(save, {
        name: project,
        document: JSON.stringify(document),
      });
    },
  };
}
