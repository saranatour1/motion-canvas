import type {
  BoardIssue,
  ProjectsMenu,
  TaskBoard,
} from '@motion-canvas/editor-react';
import { type ConvexReactClient, useMutation, useQuery } from 'convex/react';
import { useMemo } from 'react';
import type { FunctionReturnType } from 'convex/server';
import { api } from '../lib/api';
import { messageOf } from '../lib/convex';

type Row = FunctionReturnType<typeof api.board.list>[number];

const issueOf = ({ _id, _creationTime, board, ...issue }: Row): BoardIssue => ({
  id: _id,
  ...issue,
});

const said = <T>(work: Promise<T>) =>
  work.catch((error: unknown) => {
    throw new Error(messageOf(error), { cause: error });
  });

/**
 * The person's board for the editor: all their videos' issues, or only the
 * open video's when it is shared with them.
 */
export function useBoard(
  client: ConvexReactClient,
  name: string,
  projects: ProjectsMenu,
): TaskBoard {
  const shared = projects.shared?.find(project => project.name === name);
  const scope = useMemo(
    () => (shared ? { project: name } : {}),
    [shared, name],
  );
  const rows = useQuery(api.board.list, scope);
  const team = useQuery(api.board.team, scope);
  const add = useMutation(api.board.add);
  const change = useMutation(api.board.change);
  const remove = useMutation(api.board.remove);
  const list = projects.list;

  return useMemo<TaskBoard>(
    () => ({
      issues: rows?.map(issueOf),
      team,
      videos: shared ? [shared.title] : (list ?? []).map(p => p.name),
      history: async id => {
        const { events } = await said(
          client.query(api.board.issue, { id, ...scope }),
        );
        return events.map(({ _id, _creationTime, board, issue, ...event }) => ({
          id: _id,
          ...event,
        }));
      },
      add: issues => said(add({ ...scope, issues })),
      change: changes => said(change({ ...scope, changes })),
      remove: ids => said(remove({ ...scope, ids })),
    }),
    [rows, team, shared, list, client, scope, add, change, remove],
  );
}
