import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { type FunctionReturnType } from 'convex/server';
import { useAction, useMutation, useQuery } from 'convex/react';
import { useEffect, useState } from 'react';
import type { Id } from '../../../../convex/_generated/dataModel';
import {
  ABILITIES,
  type Ability,
  INVITE_ROLES,
  type InviteRole,
  ORG_ROLES,
  type OrgRole,
  ROLE_INFO,
  outranksOrEquals,
} from '../../../../convex/lib/permissions';
import { Message } from '../../../components/Message';
import {
  buttonBase,
  dateTime,
  input,
  smallButton,
} from '../../../components/styles';
import { api } from '../../../lib/api';
import { convex, messageOf } from '../../../lib/convex';
import { appHead } from '../../../seo/site';

type OrgId = Id<'organizations'>;
type Org = NonNullable<FunctionReturnType<typeof api.orgs.get>>;
type Member = Org['members'][number];

export const Route = createFileRoute('/_app/_signedIn/org')({
  head: () => appHead('Organizations'),
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search.id === 'string' && search.id ? { id: search.id } : {},
  component: Organizations,
});

const HERE_FOR = 45_000;

const inviteLink = (code: string) =>
  new URL(`/invite/${code}`, window.location.origin).toString();

function useNow(every: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

function useRun() {
  const [error, setError] = useState<string | null>(null);
  const run = (work: Promise<unknown>) => {
    setError(null);
    work.catch(reason => setError(messageOf(reason)));
  };
  return { error, run };
}

function Avatar({
  person,
  size = 'size-8',
}: {
  person: { name: string; image?: string };
  size?: string;
}) {
  return person.image ? (
    <img
      alt=""
      className={`${size} shrink-0 rounded-full object-cover`}
      src={person.image}
    />
  ) : (
    <span
      className={`${size} flex shrink-0 items-center justify-center rounded-full bg-muted font-medium text-muted-foreground text-xs`}
    >
      {person.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function RoleBadge({ role }: { role: OrgRole }) {
  const tone: Record<OrgRole, string> = {
    owner: 'bg-primary text-primary-foreground',
    admin: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
    member: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
    viewer: 'bg-muted text-muted-foreground',
  };
  return (
    <span
      className={`inline-flex h-5 w-fit items-center rounded-full px-2 font-medium text-[11px] ${tone[role]}`}
    >
      {ROLE_INFO[role].label}
    </span>
  );
}

function Card({
  title,
  hint,
  action,
  children,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <header className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="font-semibold text-sm">{title}</h2>
          {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Organizations() {
  if (!convex) {
    return <Message>Organizations need the editor's backend.</Message>;
  }
  return <OrganizationsPage />;
}

function OrganizationsPage() {
  const { id } = Route.useSearch();
  const navigate = useNavigate();
  const mine = useQuery(api.orgs.mine, {});
  const create = useMutation(api.orgs.create);
  const [name, setName] = useState('');
  const { error, run } = useRun();
  const selected = (mine?.find(org => org.id === id) ?? mine?.[0])?.id;
  const pick = (org: string) =>
    void navigate({ to: '/org', search: { id: org }, replace: true });

  return (
    <main className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
        <header className="flex items-center gap-3">
          <h1 className="flex-1 font-semibold text-lg">Organizations</h1>
          <Link className={smallButton} to="/editor">
            Back to the editor
          </Link>
        </header>
        <div className="grid gap-6 md:grid-cols-[14rem_1fr]">
          <nav className="flex flex-col gap-1">
            {mine?.map(org => (
              <button
                className={`flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                  org.id === selected
                    ? 'bg-accent font-medium'
                    : 'text-muted-foreground hover:bg-accent/60'
                }`}
                key={org.id}
                onClick={() => pick(org.id)}
                type="button"
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 font-semibold text-primary text-xs">
                  {org.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 truncate">{org.name}</span>
              </button>
            ))}
            <form
              className="mt-3 flex flex-col gap-2 border-t pt-3"
              onSubmit={event => {
                event.preventDefault();
                run(
                  create({ name }).then(org => {
                    setName('');
                    pick(org);
                  }),
                );
              }}
            >
              <input
                aria-label="Organization name"
                className={input}
                onChange={event => setName(event.target.value)}
                placeholder="New organization"
                value={name}
              />
              <button
                className={`${buttonBase} bg-primary text-primary-foreground hover:bg-primary/90`}
                type="submit"
              >
                Create
              </button>
              {error && (
                <p className="text-destructive-foreground text-xs">{error}</p>
              )}
            </form>
          </nav>
          {mine === undefined ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : selected ? (
            <OrgDetail
              id={selected}
              key={selected}
              onGone={() => void navigate({ to: '/org', search: {} })}
            />
          ) : (
            <Empty />
          )}
        </div>
      </div>
    </main>
  );
}

function Empty() {
  return (
    <section className="flex flex-col items-start gap-2 rounded-xl border border-dashed p-6 text-sm">
      <p className="font-medium">Work on videos as a team</p>
      <p className="text-muted-foreground">
        Create an organization, then send an invite link for the role each
        person should have. Projects you share with it open for everyone in it,
        and you see each other's cursors live.
      </p>
    </section>
  );
}

function OrgDetail({ id, onGone }: { id: OrgId; onGone: () => void }) {
  const org = useQuery(api.orgs.get, { org: id });
  const now = useNow(15_000);
  const { error, run } = useRun();
  if (org === undefined) {
    return <p className="text-muted-foreground text-sm">Loading…</p>;
  }
  if (org === null) {
    return (
      <p className="text-muted-foreground text-sm">
        You aren't in this organization any more.
      </p>
    );
  }
  const can = (ability: Ability) => org.abilities.includes(ability);
  const here = (member: Member) =>
    member.here && member.here.at >= now - HERE_FOR ? member.here : null;
  const people = new Map(org.members.map(member => [member.id, member]));

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <OrgHeader org={org} renamable={can('org.rename')} run={run} />
      {error && <p className="text-destructive-foreground text-xs">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card
            hint="Everyone here opens the organization's projects by their role."
            title={`People · ${org.members.length}`}
          >
            <ul className="flex flex-col divide-y">
              {org.members.map(member => (
                <MemberRow
                  can={can('members.manage')}
                  key={member.id}
                  member={member}
                  org={org}
                  here={here(member)}
                  run={run}
                />
              ))}
            </ul>
          </Card>
          <Card
            hint="Share one of your projects from its Share button in the editor."
            title={`Projects · ${org.projects.length}`}
          >
            {org.projects.length === 0 ? (
              <p className="text-muted-foreground text-xs">
                No projects shared yet.
              </p>
            ) : (
              <ul className="flex flex-col divide-y">
                {org.projects.map(project => (
                  <ProjectRow
                    canRemove={project.mine || can('projects.remove')}
                    key={project.project}
                    people={project.here
                      .filter(entry => entry.at >= now - HERE_FOR)
                      .flatMap(entry => people.get(entry.user) ?? [])}
                    project={project}
                    run={run}
                  />
                ))}
              </ul>
            )}
          </Card>
          <RolesTable role={org.role} />
        </div>
        <div className="flex flex-col gap-4">
          {org.invites && <EmailInvite org={org} />}
          {org.invites && <Invites id={id} invites={org.invites} run={run} />}
          <Leave
            can={can('org.delete')}
            id={id}
            onGone={onGone}
            org={org}
            run={run}
          />
        </div>
      </div>
    </div>
  );
}

type Run = (work: Promise<unknown>) => void;

function OrgHeader({
  org,
  renamable,
  run,
}: {
  org: Org;
  renamable: boolean;
  run: Run;
}) {
  const rename = useMutation(api.orgs.rename);
  const [name, setName] = useState<string | null>(null);
  return (
    <header className="flex items-center gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 font-semibold text-lg text-primary">
        {org.name.slice(0, 1).toUpperCase()}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {name !== null ? (
          <form
            className="flex gap-2"
            onSubmit={event => {
              event.preventDefault();
              run(rename({ org: org.id, name }).then(() => setName(null)));
            }}
          >
            <input
              aria-label="Organization name"
              autoFocus
              className={`${input} h-8 flex-1`}
              onChange={event => setName(event.target.value)}
              value={name}
            />
            <button className={smallButton} type="submit">
              Save
            </button>
          </form>
        ) : (
          <h2 className="flex items-center gap-2 font-semibold text-base">
            <span className="truncate">{org.name}</span>
            {renamable && (
              <button
                className="cursor-pointer text-muted-foreground text-xs hover:text-foreground"
                onClick={() => setName(org.name)}
                type="button"
              >
                Rename
              </button>
            )}
          </h2>
        )}
        <p className="flex items-center gap-2 text-muted-foreground text-xs">
          You are <RoleBadge role={org.role} />
          <span>{ROLE_INFO[org.role].summary}</span>
        </p>
      </div>
    </header>
  );
}

function MemberRow({
  member,
  org,
  can,
  here,
  run,
}: {
  member: Member;
  org: Org;
  can: boolean;
  here: Member['here'] | null;
  run: Run;
}) {
  const setRole = useMutation(api.orgs.setRole);
  const remove = useMutation(api.orgs.removeMember);
  const you = member.id === org.you;
  const manage = can && !you && outranksOrEquals(org.role, member.role);
  return (
    <li className="flex items-center gap-3 py-2.5">
      <Avatar person={member} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">
          {member.name}
          {you && <span className="text-muted-foreground"> (you)</span>}
        </span>
        {here ? (
          <span className="flex items-center gap-1.5 truncate text-emerald-600 text-xs dark:text-emerald-400">
            <span className="size-1.5 rounded-full bg-current" />
            Here now in {here.project}
          </span>
        ) : (
          <span className="text-muted-foreground text-xs">
            Joined {dateTime.format(member.joinedAt)}
          </span>
        )}
      </div>
      {manage ? (
        <>
          <select
            aria-label={`${member.name}'s role`}
            className="h-7 rounded-md border border-input bg-background px-1.5 text-xs"
            onChange={event =>
              run(
                setRole({
                  org: org.id,
                  person: member.id,
                  role: event.target.value as OrgRole,
                }),
              )
            }
            value={member.role}
          >
            {ORG_ROLES.filter(role => outranksOrEquals(org.role, role)).map(
              role => (
                <option key={role} value={role}>
                  {ROLE_INFO[role].label}
                </option>
              ),
            )}
          </select>
          <button
            className={`${smallButton} text-destructive-foreground`}
            onClick={() => run(remove({ org: org.id, person: member.id }))}
            type="button"
          >
            Remove
          </button>
        </>
      ) : (
        <RoleBadge role={member.role} />
      )}
    </li>
  );
}

function ProjectRow({
  project,
  people,
  canRemove,
  run,
}: {
  project: Org['projects'][number];
  people: Member[];
  canRemove: boolean;
  run: Run;
}) {
  const setProject = useMutation(api.orgs.setProject);
  return (
    <li className="flex items-center gap-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col">
        <Link
          className="truncate font-medium text-sm hover:underline"
          search={{ project: project.project }}
          to="/editor"
        >
          {project.name}
        </Link>
        <span className="text-muted-foreground text-xs">
          {project.mine ? 'Yours' : project.owner} · edited{' '}
          {dateTime.format(project.updatedAt)}
        </span>
      </div>
      {people.length > 0 && (
        <span
          className="flex -space-x-1.5 *:ring-2 *:ring-card"
          title={`Here now: ${people.map(person => person.name).join(', ')}`}
        >
          {people.slice(0, 4).map(person => (
            <Avatar key={person.id} person={person} size="size-6" />
          ))}
        </span>
      )}
      {canRemove && (
        <button
          className={smallButton}
          onClick={() => run(setProject({ project: project.project }))}
          type="button"
        >
          Take out
        </button>
      )}
    </li>
  );
}

function EmailInvite({ org }: { org: Org }) {
  const sender = useQuery(api.orgs.emailSender, {});
  const invite = useAction(api.orgs.inviteByEmail);
  const roles = INVITE_ROLES.filter(role => outranksOrEquals(org.role, role));
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('member');
  const [sent, setSent] = useState<string | null>(null);
  const { error, run } = useRun();
  if (!sender) return null;
  return (
    <Card
      hint={
        sender.ready
          ? `We email them a link to join. It comes from ${sender.from}, so ask them to look for it there, and in spam if it doesn’t show up.`
          : `Email invites aren’t turned on yet. Once they are, invites come from ${sender.from}. For now, copy a link below.`
      }
      title="Invite by email"
    >
      {sender.ready && (
        <form
          className="flex flex-col gap-2"
          onSubmit={event => {
            event.preventDefault();
            setSent(null);
            run(
              invite({ org: org.id, email, role }).then(({ to }) => {
                setSent(to);
                setEmail('');
              }),
            );
          }}
        >
          <input
            aria-label="Email address"
            autoComplete="email"
            className={input}
            onChange={event => setEmail(event.target.value)}
            placeholder="name@example.com"
            required
            type="email"
            value={email}
          />
          <div className="flex gap-2">
            <select
              aria-label="Role"
              className={`${input} min-w-0 flex-1`}
              onChange={event => setRole(event.target.value as InviteRole)}
              value={role}
            >
              {roles.map(option => (
                <option key={option} value={option}>
                  {ROLE_INFO[option].label}
                </option>
              ))}
            </select>
            <button
              className={`${buttonBase} bg-primary text-primary-foreground hover:bg-primary/90`}
              type="submit"
            >
              Send invite
            </button>
          </div>
          {sent && (
            <p className="text-emerald-600 text-xs dark:text-emerald-400">
              Invite sent to {sent} from {sender.from}.
            </p>
          )}
          {error && (
            <p className="text-destructive-foreground text-xs">{error}</p>
          )}
        </form>
      )}
    </Card>
  );
}

function Invites({
  id,
  invites,
  run,
}: {
  id: OrgId;
  invites: NonNullable<Org['invites']>;
  run: Run;
}) {
  const reset = useMutation(api.orgs.resetInvites);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (role: string, code: string) =>
    void navigator.clipboard.writeText(inviteLink(code)).then(() => {
      setCopied(role);
      setTimeout(
        () => setCopied(current => (current === role ? null : current)),
        2000,
      );
    });
  return (
    <Card
      action={
        <button
          className={smallButton}
          onClick={() => run(reset({ org: id }))}
          type="button"
        >
          New links
        </button>
      }
      hint="Send the link for the role they should have. Whoever opens it signs in and joins."
      title="Invite people"
    >
      <ul className="flex flex-col gap-2">
        {INVITE_ROLES.map(role => (
          <li className="flex items-center gap-2" key={role}>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <RoleBadge role={role} />
              <span className="text-muted-foreground text-xs">
                {ROLE_INFO[role].summary}
              </span>
            </div>
            <button
              className={smallButton}
              onClick={() => copy(role, invites[role])}
              type="button"
            >
              {copied === role ? 'Copied' : 'Copy link'}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function RolesTable({ role }: { role: OrgRole }) {
  return (
    <Card
      hint="What each role can do. Nobody can give a role above their own."
      title="Roles"
    >
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1.5 pr-3 font-medium">Can</th>
              {ORG_ROLES.map(column => (
                <th
                  className={`px-2 py-1.5 text-center font-medium ${
                    column === role ? 'text-foreground' : ''
                  }`}
                  key={column}
                >
                  {ROLE_INFO[column].label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {(Object.keys(ABILITIES) as Ability[]).map(ability => (
              <tr key={ability}>
                <td className="py-1.5 pr-3">{ABILITIES[ability].label}</td>
                {ORG_ROLES.map(column => (
                  <td
                    className={`px-2 py-1.5 text-center ${
                      column === role ? 'bg-accent/60' : ''
                    }`}
                    key={column}
                  >
                    {(ABILITIES[ability].roles as readonly OrgRole[]).includes(
                      column,
                    ) ? (
                      <span
                        aria-label="Yes"
                        className="text-emerald-600 dark:text-emerald-400"
                      >
                        ✓
                      </span>
                    ) : (
                      <span
                        aria-label="No"
                        className="text-muted-foreground/50"
                      >
                        –
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Leave({
  id,
  org,
  can,
  onGone,
  run,
}: {
  id: OrgId;
  org: Org;
  can: boolean;
  onGone: () => void;
  run: Run;
}) {
  const leave = useMutation(api.orgs.removeMember);
  const remove = useMutation(api.orgs.remove);
  const [sure, setSure] = useState<'leave' | 'delete' | null>(null);
  const ask = (what: 'leave' | 'delete', work: () => Promise<unknown>) => {
    if (sure !== what) return setSure(what);
    run(work().then(onGone));
  };
  return (
    <Card
      hint="Projects you shared go back to you alone."
      title="Leave or delete"
    >
      <div className="flex flex-wrap gap-2">
        <button
          className={`${smallButton} text-destructive-foreground`}
          onClick={() =>
            ask('leave', () => leave({ org: id, person: org.you }))
          }
          type="button"
        >
          {sure === 'leave' ? 'Click again to leave' : 'Leave organization'}
        </button>
        {can && (
          <button
            className={`${smallButton} border-destructive/40 text-destructive-foreground`}
            onClick={() => ask('delete', () => remove({ org: id }))}
            type="button"
          >
            {sure === 'delete'
              ? 'Click again to delete'
              : 'Delete organization'}
          </button>
        )}
      </div>
    </Card>
  );
}
