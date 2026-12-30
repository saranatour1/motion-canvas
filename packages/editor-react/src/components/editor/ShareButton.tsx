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
  /** Whether other people can be in it, through a session or an organization. */
  live?: boolean;
  /** The organization the project is shared with, and its people. */
  org?: SharedOrg;
  /** For the owner, the organizations they can share it with. */
  orgs?: { id: string; name: string }[];
}

export interface SharedOrg {
  id: string;
  name: string;
  /** Whether the person can take the project out of it. */
  canRemove: boolean;
  people: (SessionPerson & { role: string })[];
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
  /** Shares the project with an organization, or takes it out with `null`. */
  onSetOrg?: (org: string | null) => Promise<void>;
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

/** The other people who have the project open now, each once. */
export function othersHere(state: SessionState, now: number) {
  return [state.owner, ...state.people, ...(state.org?.people ?? [])].filter(
    (person, index, all) =>
      person.id !== state.you &&
      isHere(person, now) &&
      all.findIndex(other => other.id === person.id) === index,
  );
}

/** Whether someone else has the same video open: the original, or the same version or clip. */
export function someoneWithYou(state: SessionState, now: number) {
  const mine = [
    state.owner,
    ...state.people,
    ...(state.org?.people ?? []),
  ].find(person => person.id === state.you)?.here?.view;
  return othersHere(state, now).some(person => person.here?.view === mine);
}

export function useNow(every: number) {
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

function Person({
  person,
  now,
  you,
  children,
}: {
  person: SessionPerson;
  now: number;
  you: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-2">
      <Avatar person={person} />
      <span className="min-w-0 flex-1 truncate">
        {person.name}
        {you && ' (you)'}
        <Here now={now} person={person} />
      </span>
      {children}
    </li>
  );
}

const roleName = (role: string) =>
  role.slice(0, 1).toUpperCase() + role.slice(1);

function OrgSection({
  org,
  now,
  you,
  onRemove,
}: {
  org: SharedOrg;
  now: number;
  you: string;
  onRemove?: () => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded-md border bg-muted/40 p-2">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-xs">
          Shared with <span className="font-medium">{org.name}</span>
        </span>
        {onRemove && (
          <Button onClick={onRemove} size="xs" variant="ghost">
            Take out
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        Owners, admins and members edit. Viewers watch. Everyone sees each
        other’s cursor.
      </p>
      {org.people.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {org.people.map(person => (
            <Person
              key={person.id}
              now={now}
              person={person}
              you={person.id === you}
            >
              <span className="text-muted-foreground text-xs">
                {roleName(person.role)}
              </span>
            </Person>
          ))}
        </ul>
      )}
    </div>
  );
}

function ShareWithOrg({
  orgs,
  onShare,
}: {
  orgs: { id: string; name: string }[];
  onShare: (org: string) => void;
}) {
  const [picked, setPicked] = useState(orgs[0]?.id ?? '');
  if (orgs.length === 0) return null;
  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="Organization"
        className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-1.5 text-xs"
        onChange={event => setPicked(event.target.value)}
        value={picked}
      >
        {orgs.map(org => (
          <option key={org.id} value={org.id}>
            {org.name}
          </option>
        ))}
      </select>
      <Button onClick={() => onShare(picked)} size="xs" variant="outline">
        Share with organization
      </Button>
    </div>
  );
}

/**
 * The Share button in the top bar and its panel: start a session, copy its
 * edit or view link and the brief for agents, share the project with an
 * organization, see who is in it, and for the owner, change what each
 * person can do, take them out or end it.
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
  const live =
    state?.live ?? (owner ? state.links !== undefined : state !== undefined);
  const count = (state?.people.length ?? 0) + (state?.org?.people.length ?? 0);
  const present = state ? othersHere(state, now) : [];
  const onSetOrg = session.onSetOrg;
  const shareWithOrg =
    owner && !state.org && onSetOrg && state.orgs?.length ? (
      <ShareWithOrg onShare={org => run(onSetOrg(org))} orgs={state.orgs} />
    ) : null;
  const inSession = state?.people.some(person => person.id === state.you);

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
            {shareWithOrg && (
              <>
                <p className="text-muted-foreground text-xs">
                  Or share it with everyone in an organization, by their role.
                </p>
                {shareWithOrg}
              </>
            )}
          </>
        ) : (
          <>
            {state.org && (
              <OrgSection
                now={now}
                onRemove={
                  state.org.canRemove && onSetOrg
                    ? () => run(onSetOrg(null))
                    : undefined
                }
                org={state.org}
                you={state.you}
              />
            )}
            {shareWithOrg}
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
            ) : owner ? (
              <div className="flex items-center gap-2">
                <span className="flex-1 text-xs">
                  Bring in someone outside the organization
                </span>
                <Button
                  onClick={() => run(session.onStart())}
                  size="xs"
                  variant="outline"
                >
                  Start a session
                </Button>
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
              <Person
                now={now}
                person={state.owner}
                you={state.owner.id === state.you}
              >
                <span className="text-muted-foreground text-xs">Owner</span>
              </Person>
              {state.people.map(person => (
                <Person
                  key={person.id}
                  now={now}
                  person={person}
                  you={person.id === state.you}
                >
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
                </Person>
              ))}
            </ul>
            {(state.links || inSession) && (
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
            )}
          </>
        )}
        {error && (
          <p className="text-destructive-foreground text-xs">{error}</p>
        )}
      </PopoverPopup>
    </Popover>
  );
}
