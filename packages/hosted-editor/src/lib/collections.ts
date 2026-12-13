import { convexCollectionOptions } from '@tanstack/convex-db-collection';
import { type Collection, createCollection } from '@tanstack/react-db';
import { type ClipStatus, activityKey } from '@motion-canvas/editor-react';
import type { ConvexReactClient } from 'convex/react';
import { api } from './api';
import { convex } from './convex';

const client = convex;

const each =
  <M>(call: (mutation: M) => Promise<unknown>) =>
  async ({ transaction }: { transaction: { mutations: M[] } }) => {
    await Promise.all(transaction.mutations.map(call));
  };

const perProject = <T extends Pick<Collection<object>, 'cleanup'>>(
  make: (client: ConvexReactClient, project: string) => T,
) => {
  const made = new Map<string, T>();
  const get = (project: string) => {
    let collection = made.get(project);
    if (!collection) {
      collection = make(client!, project);
      made.set(project, collection);
    }
    return collection;
  };
  return Object.assign(get, { made });
};

export const mediaCollection = client
  ? createCollection(
      convexCollectionOptions({
        id: 'media',
        client,
        query: api.media.list,
        queryArgs: {},
        getKey: file => file.hash,
      }),
    )
  : null;

export const projectsCollection = client
  ? createCollection(
      convexCollectionOptions({
        id: 'projects',
        client,
        query: api.projects.list,
        queryArgs: {},
        select: projects =>
          projects.map((project, rank) => ({ ...project, rank })),
        getKey: project => project.name,
      }),
    )
  : null;

export const connectionsCollection = client
  ? createCollection(
      convexCollectionOptions({
        id: 'connections',
        client,
        query: api.mcp.listConnections,
        queryArgs: {},
        getKey: connection => connection.id,
        onDelete: each(({ key }: { key: string }) =>
          client.mutation(api.mcp.revokeConnection, { id: key }),
        ),
      }),
    )
  : null;

export const clipsFor = perProject((client, project) =>
  createCollection(
    convexCollectionOptions({
      id: `clips:${project}`,
      client,
      query: api.clips.forProject,
      queryArgs: { project },
      select: state => state?.clips ?? [],
      getKey: clip => clip.project,
      onUpdate: each(
        ({
          key,
          modified: { status, feedback },
        }: {
          key: string;
          modified: { status: ClipStatus; feedback?: string };
        }) =>
          client.mutation(api.clips.review, {
            project: key,
            status,
            ...(feedback === undefined ? {} : { feedback }),
          }),
      ),
      onDelete: each(({ key }: { key: string }) =>
        client.mutation(api.clips.remove, { project: key }),
      ),
    }),
  ),
);

export const activityFor = perProject((client, project) =>
  createCollection(
    convexCollectionOptions({
      id: `activity:${project}`,
      client,
      query: api.history.activity,
      queryArgs: { project },
      getKey: activityKey,
    }),
  ),
);

export function forgetCollections() {
  const all = [
    mediaCollection,
    projectsCollection,
    connectionsCollection,
    ...clipsFor.made.values(),
    ...activityFor.made.values(),
  ];
  clipsFor.made.clear();
  activityFor.made.clear();
  for (const collection of all) {
    collection?.cleanup({ dependents: true }).catch(() => {});
  }
}
