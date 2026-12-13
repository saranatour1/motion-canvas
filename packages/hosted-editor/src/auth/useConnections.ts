import { useLiveQuery } from '@tanstack/react-db';
import { connectionsCollection } from '../lib/collections';

export function useConnections() {
  const { data, isReady } = useLiveQuery(q =>
    q
      .from({ connection: connectionsCollection! })
      .orderBy(({ connection }) => connection.createdAt, 'desc'),
  );
  return {
    connections: isReady ? data : undefined,
    revoke: (id: string) => {
      connectionsCollection!
        .delete(id)
        .when('settled')
        .catch(() => {});
    },
  };
}
