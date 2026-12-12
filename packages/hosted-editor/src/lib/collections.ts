import {convexCollectionOptions} from '@tanstack/convex-db-collection';
import {createCollection} from '@tanstack/react-db';
import {api} from './api';
import {convex} from './convex';

/**
 * The signed-in person's stored files, mirrored from Convex. The collection
 * lives outside React, so opening another project or another page keeps the
 * rows instead of fetching them again and showing an empty library.
 *
 * Sync starts with the first reader, which is behind the sign-in gate, so
 * the query never runs for someone signed out.
 */
export const mediaCollection = convex
  ? createCollection(
      convexCollectionOptions({
        id: 'media',
        client: convex,
        query: api.media.list,
        queryArgs: {},
        getKey: file => file.hash,
      }),
    )
  : null;

/**
 * The signed-in person's projects, most recently changed first. Convex sends
 * names only, so each row keeps its place in that order as `rank`.
 */
export const projectsCollection = convex
  ? createCollection(
      convexCollectionOptions({
        id: 'projects',
        client: convex,
        query: api.projects.list,
        queryArgs: {},
        select: names => names.map((name, rank) => ({name, rank})),
        getKey: project => project.name,
      }),
    )
  : null;

/**
 * Drops the mirrored rows, so the next person to sign in on this browser
 * never sees them. They load again for whoever reads them next.
 */
export function forgetCollections() {
  for (const collection of [mediaCollection, projectsCollection]) {
    collection?.cleanup({dependents: true}).catch(() => {});
  }
}
