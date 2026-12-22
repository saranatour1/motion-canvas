import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import { Popover, PopoverPopup, PopoverTrigger } from '../ui/popover';

export type SessionRole = 'edit' | 'view';

export interface SessionPerson {
  id: string;
  name: string;
  image?: string;
  /** Where they last were in the project, and when. */
  here?: { at: number; view?: string; scene?: string; item?: string };
}

/** A project's session, as the person sees it. */
export interface SessionState {
  /** Their part in it: `owner`, or how they joined. */
  role: 'owner' | SessionRole;
  /** Who they are, so they can leave. */
  you: string;
  owner: SessionPerson;
  people: (SessionPerson & { role: SessionRole })[];
  /** The invite links, for the owner while a session runs. */
  links?: Record<SessionRole, string>;
  /** What agents pass as the project, which they copy to their agents. */
  shared: string;
}

/**
 * Sharing the project: a session other people join with a link, and their
 * agents with them. `state` is `undefined` while it loads.
 */
export interface ProjectSession {
  state: SessionState | null | undefined;
  onStart: () => Promise<void>;
  onEnd: () => Promise<void>;
  onNewLinks: () => Promise<void>;
  onSetRole: (person: string, role: SessionRole) => Promise<void>;
  /** Takes someone out, or the person themselves when they leave. */
  onRemove: (person: string) => Promise<void>;
}

const ROLE_LABEL: Record<SessionRole, string> = {
  edit: 'Can edit',
  view: 'Can watch',
};

/** What a person pastes into their agent to work in the session. */
export const agentBrief = (shared: string) =>
  `Work on the shared Motion Canvas project "${shared}" with the motion-canvas MCP tools, passing "${shared}" as \`project\` to every tool. Other people and their agents work on it at the same time: call get_changes before you edit, and split big jobs with create_shards so every agent in the session can claim a part.`;

function Avatar({ person }: { person: SessionPerson }) {
  return person.image ? (
    <img alt="" className="size-6 shrink-0 rounded-full" src={person.image} />
  ) : (
    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted font-medium text-xs">
      {person.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const HERE_FOR = 45_000;

const isHere = (person: SessionPerson, now: number) =>
  (person.here?.at ?? 0) >= now - HERE_FOR;

function useNow(every: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

function Here({ person, now }: { person: SessionPerson; now: number }) {
  if (!person.here || !isHere(person, now)) return null;
  const { view, scene, item } = person.here;
  const where = [view, scene, item].filter(Boolean).join(' · ');
  return (
    <span
      className="block truncate text-emerald-600 text-xs dark:text-emerald-400"
      title={where}
    >
      Here now{where && ` · ${where}`}
    </span>
  );
}

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (what: string, text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(what);
      setTimeout(
        () => setCopied(current => (current === what ? null : current)),
        2000,
      );
    });
  };
  return { copied, copy };
}

/**
 * The Share button in the top bar and its panel: start a session, copy its
 * edit or view link and the brief for agents, see who is in it, and for
 * the owner, change what each person can do, take them out or end it.
 */
export function ShareButton({
  session,
  linkFor,
}: {
  session: ProjectSession;
  /** The link that joins a session, from a link's code. */
  linkFor: (code: string) => string;
}) {
  const { state } = session;
  const { copied, copy } = useCopy();
  const now = useNow(15_000);
  const [error, setError] = useState<string | null>(null);
  const run = (work: Promise<void>) => {
    setError(null);
    work.catch(reason =>
      setError(reason instanceof Error ? reason.message : String(reason)),
    );
  };
  if (state === null) return null;
  const owner = state?.role === 'owner';
  const live = owner ? state.links !== undefined : state !== undefined;
  const count = state?.people.length ?? 0;
  const present = state
    ? [state.owner, ...state.people].filter(
        person => person.id !== state.you && isHere(person, now),
      )
    : [];

  return (
    <Popover>
      <PopoverTrigger
        render={<Button size="sm" variant={live ? 'secondary' : 'ghost'} />}
      >
        {present.length > 0 && (
          <span className="flex -space-x-1.5 *:ring-2 *:ring-background">
            {present.slice(0, 3).map(person => (
              <Avatar key={person.id} person={person} />
            ))}
          </span>
        )}
        Share
        {live && count > 0 && (
          <span className="text-muted-foreground text-xs">{count + 1}</span>
        )}
      </PopoverTrigger>
      <PopoverPopup align="end" className="w-96 gap-3 p-3 text-sm">
        {state === undefined ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : !live ? (
          <>
            <p className="font-medium">Work on this video together</p>
            <p className="text-muted-foreground text-xs">
              Start a session and copy a link. Whoever opens it signs in and
              joins, and their agents can work here too, with the same access.
            </p>
            <Button onClick={() => run(session.onStart())} size="sm">
              Start a session
            </Button>
          </>
        ) : (
          <>
            {state.links ? (
              <div className="flex flex-col gap-1.5">
                {(['edit', 'view'] as const).map(role => (
                  <div className="flex items-center gap-2" key={role}>
                    <span className="flex-1 text-xs">
                      {role === 'edit'
                        ? 'Link to edit with you'
                        : 'Link to watch only'}
                    </span>
                    <Button
                      onClick={() => copy(role, linkFor(state.links![role]))}
                      size="xs"
                      variant="outline"
                    >
                      {copied === role ? 'Copied' : 'Copy link'}
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground text-xs">
                Shared by {state.owner.name}. You{' '}
                {state.role === 'edit' ? 'can edit' : 'can watch'}.
              </p>
            )}
            <div className="flex items-center gap-2">
              <span className="flex-1 text-xs">
                Brief for your agents and subagents
              </span>
              <Button
                onClick={() => copy('agents', agentBrief(state.shared))}
                size="xs"
                variant="outline"
              >
                {copied === 'agents' ? 'Copied' : 'Copy brief'}
              </Button>
            </div>
            <ul className="flex flex-col gap-1.5 border-t pt-2">
              <li className="flex items-center gap-2">
                <Avatar person={state.owner} />
                <span className="min-w-0 flex-1 truncate">
                  {state.owner.name}
                  <Here now={now} person={state.owner} />
                </span>
                <span className="text-muted-foreground text-xs">Owner</span>
              </li>
              {state.people.map(person => (
                <li className="flex items-center gap-2" key={person.id}>
                  <Avatar person={person} />
                  <span className="min-w-0 flex-1 truncate">
                    {person.name}
                    {person.id === state.you && ' (you)'}
                    <Here now={now} person={person} />
                  </span>
                  {owner ? (
                    <>
                      <select
                        aria-label={`What ${person.name} can do`}
                        className="h-6 rounded-md border border-input bg-background px-1 text-xs"
                        onChange={event =>
                          run(
                            session.onSetRole(
                              person.id,
                              event.target.value as SessionRole,
                            ),
                          )
                        }
                        value={person.role}
                      >
                        <option value="edit">{ROLE_LABEL.edit}</option>
                        <option value="view">{ROLE_LABEL.view}</option>
                      </select>
                      <Button
                        onClick={() => run(session.onRemove(person.id))}
                        size="xs"
                        variant="ghost"
                      >
                        Remove
                      </Button>
                    </>
                  ) : (
                    <span className="text-muted-foreground text-xs">
                      {ROLE_LABEL[person.role]}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-1.5 border-t pt-2">
              {owner ? (
                <>
                  <Button
                    onClick={() => run(session.onNewLinks())}
                    size="xs"
                    variant="ghost"
                  >
                    New links
                  </Button>
                  <Button
                    onClick={() => run(session.onEnd())}
                    size="xs"
                    variant="destructive-outline"
                  >
                    End session
                  </Button>
                </>
              ) : (
                <Button
                  onClick={() => run(session.onRemove(state.you))}
                  size="xs"
                  variant="destructive-outline"
                >
                  Leave
                </Button>
              )}
            </div>
          </>
        )}
        {error && (
          <p className="text-destructive-foreground text-xs">{error}</p>
        )}
      </PopoverPopup>
    </Popover>
  );
}
