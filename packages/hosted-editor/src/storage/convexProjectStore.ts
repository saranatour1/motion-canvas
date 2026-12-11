import type {ProjectStore} from '@motion-canvas/editor-react';
import type {ConvexReactClient} from 'convex/react';
import {api} from '../lib/api';

/**
 * Saves the signed-in person's projects to Convex, and reports changes made
 * elsewhere, such as in another tab or by an agent, as they happen.
 */
export function convexProjectStore(client: ConvexReactClient): ProjectStore {
  return {
    load: project => client.query(api.projects.load, {name: project}),
    apply: (project, operations) =>
      client.mutation(api.projects.apply, {name: project, operations}),
    setSize: (project, {width, height}) =>
      client.mutation(api.projects.setSize, {name: project, width, height}),
    watch(project, onChange) {
      const watch = client.watchQuery(api.projects.load, {name: project});
      return watch.onUpdate(() => {
        const result = watch.localQueryResult();
        if (result !== undefined) onChange(result);
      });
    },
  };
}
