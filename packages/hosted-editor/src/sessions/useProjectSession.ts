import type { LiveCursors, ProjectSession } from '@motion-canvas/editor-react';
import { useMutation, useQuery } from 'convex/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Id } from '../../convex/_generated/dataModel';
import { api } from '../lib/api';
import { messageOf } from '../lib/convex';

const done = (work: Promise<unknown>) =>
  work.then(
    () => {},
    (error: unknown) => {
      throw new Error(messageOf(error), { cause: error });
    },
  );

/** The link that joins a session, from its code. */
export const joinLink = (code: string) =>
  new URL(`/join/${code}`, window.location.origin).toString();

/**
 * The open project's session for the Share button. `onLeave` runs once the
 * person has left a project shared with them.
 */
export function useProjectSession(
  project: string,
  onLeave: () => void,
): ProjectSession {
  const state = useQuery(api.sessions.forProject, { project });
  const start = useMutation(api.sessions.start);
  const end = useMutation(api.sessions.end);
  const newLinks = useMutation(api.sessions.newLinks);
  const setRole = useMutation(api.sessions.setRole);
  const remove = useMutation(api.sessions.remove);
  const setOrg = useMutation(api.orgs.setProject);
  return useMemo(
    () => ({
      state,
      onStart: () => done(start({ project })),
      onEnd: () => done(end({ project })),
      onNewLinks: () => done(newLinks({ project })),
      onSetRole: (person, role) =>
        done(setRole({ project, person: person as Id<'users'>, role })),
      async onRemove(person) {
        await done(remove({ project, person: person as Id<'users'> }));
        if (person === state?.you) onLeave();
      },
      onSetOrg: org =>
        done(
          setOrg({
            project,
            ...(org === null ? {} : { org: org as Id<'organizations'> }),
          }),
        ),
    }),
    [state, project, start, end, newLinks, setRole, remove, setOrg, onLeave],
  );
}

const BEAT = 20_000;

interface Look {
  scene?: string;
  item?: string;
}

/**
 * Tells the session which scene and item the person is looking at: on each
 * change and every little while, only while the project is shared.
 */
export function useLook(project: string, live: boolean) {
  const here = useMutation(api.sessions.here);
  const [look, setLook] = useState<Look>({});
  useEffect(() => {
    if (!live) return;
    const send = () => void here({ project, ...look }).catch(() => {});
    send();
    const timer = setInterval(send, BEAT);
    return () => clearInterval(timer);
  }, [here, project, live, look]);
  return useCallback(
    (next: Look) =>
      setLook(current =>
        current.scene === next.scene && current.item === next.item
          ? current
          : next,
      ),
    [],
  );
}

const CURSOR_EVERY = 80;
const CURSOR_FOR = 30_000;

type CursorAt = { x: number; y: number; item?: string } | null;

/**
 * Other people's cursors on a live project, and the person's own, sent at
 * most every little while as it moves.
 */
export function useCursors(project: string, live: boolean): LiveCursors {
  const rows = useQuery(api.cursors.forProject, live ? { project } : 'skip');
  const move = useMutation(api.cursors.move);
  const now = useNow(5_000);
  const next = useRef<{ at: CursorAt } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const send = useCallback(() => {
    timer.current = null;
    const pending = next.current;
    next.current = null;
    if (pending) void move({ project, ...pending.at }).catch(() => {});
  }, [move, project]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const onMove = useCallback(
    (at: CursorAt) => {
      if (!live) return;
      next.current = { at };
      timer.current ??= setTimeout(send, CURSOR_EVERY);
    },
    [live, send],
  );
  const others = useMemo(
    () =>
      (rows ?? [])
        .filter(row => row.at >= now - CURSOR_FOR)
        .map(row => ({
          id: row.id,
          name: row.name,
          x: row.x,
          y: row.y,
          ...(row.item === undefined ? {} : { item: row.item }),
        })),
    [rows, now],
  );
  return useMemo(() => ({ others, onMove }), [others, onMove]);
}

function useNow(every: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}
