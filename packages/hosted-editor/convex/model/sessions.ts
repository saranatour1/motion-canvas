import { ConvexError, v } from 'convex/values';
import { components } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import {
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server';
import {
  accessTo,
  isLive,
  rootOf,
  requireProject,
  requireUser,
  sharedName,
  vRole,
  type ProjectAccess,
} from '../lib/access';
import { orgMembersOf, orgProjectsOf, orgsOf } from '../lib/orgs';
import { allows, projectRoleOf } from '../lib/permissions';
import { MAX_LOOK_LENGTH, MAX_MEMBERS } from '../lib/limits';
import { findProject, forgetPeople } from '../lib/projects';

// A session opens one project to other people: its owner copies an edit or
// a view link, people who open it join, and their agents work on the project
// with the same access. Ending the session takes everyone out.

/** A code for an invite link, hard to guess. */
export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_');
}

/** How the editor and agents name a person. */
export async function nameOf(ctx: QueryCtx, userId: Id<'users'>) {
  const user = await ctx.db.get('users', userId);
  const username = user?.githubLogin
    ? null
    : await ctx.runQuery(components.authUsername.public.getUsername, {
        userId,
      });
  return user?.name ?? user?.githubLogin ?? username ?? 'Someone';
}

export async function personOf(ctx: QueryCtx, userId: Id<'users'>) {
  const user = await ctx.db.get('users', userId);
  return {
    id: userId,
    name: await nameOf(ctx, userId),
    ...(user?.image ? { image: user.image } : {}),
  };
}

/** The signed-in person's own project, not a draft or a clip. */
async function ownedProject(ctx: QueryCtx, ref: string) {
  const access = await requireProject(ctx, ref, 'view');
  const project = await findProject(ctx, access.owner, access.name);
  if (access.role !== 'owner') {
    throw new ConvexError("Only the project's owner can change its session.");
  }
  const root = project && (await rootOf(ctx, project));
  if (!root || root.draftOf) {
    throw new ConvexError('Save the project before you share it.');
  }
  return root;
}

const membersOf = (ctx: QueryCtx, project: Id<'projects'>) =>
  ctx.db
    .query('members')
    .withIndex('by_project_user', q => q.eq('project', project))
    .take(MAX_MEMBERS);

async function memberRow(
  ctx: QueryCtx,
  project: Id<'projects'>,
  user: Id<'users'>,
) {
  return ctx.db
    .query('members')
    .withIndex('by_project_user', q =>
      q.eq('project', project).eq('user', user),
    )
    .unique();
}

/**
 * A project's session as the signed-in person sees it: their role, the
 * owner, the people in it, the name agents use for it, and for the owner,
 * the codes of its two links. `null` for a project they can't open.
 */
const forProject = query({
  args: { project: v.string() },
  handler: async (ctx, { project: ref }) => {
    const access = await requireProject(ctx, ref, 'view').catch(() => null);
    if (!access) return null;
    const project = await findProject(ctx, access.owner, access.name);
    const root = project && (await rootOf(ctx, project));
    const members = root?.session ? await membersOf(ctx, root._id) : [];
    const here = root && isLive(root) ? await presenceOf(ctx, root._id) : [];
    const hereOf = (user: Id<'users'>) => {
      const row = here.find(entry => entry.user === user);
      return row
        ? {
            here: {
              at: row.at,
              ...(row.view === root!.name
                ? {}
                : { view: row.view.slice(root!.name.length + 3) }),
              ...(row.scene === undefined ? {} : { scene: row.scene }),
              ...(row.item === undefined ? {} : { item: row.item }),
            },
          }
        : {};
    };
    return {
      role: access.role,
      you: access.person,
      shared: sharedName(access.owner, root?.name ?? access.name),
      owner: {
        ...(await personOf(ctx, access.owner)),
        ...hereOf(access.owner),
      },
      people: await Promise.all(
        members.map(async member => ({
          ...(await personOf(ctx, member.user)),
          ...hereOf(member.user),
          role: member.role,
          joinedAt: member._creationTime,
        })),
      ),
      ...(access.role === 'owner' && root?.session
        ? { links: root.session }
        : {}),
      live: !!root && isLive(root),
      ...(root?.org ? { org: await orgOf(ctx, root.org, access, hereOf) } : {}),
      ...(access.role === 'owner'
        ? { orgs: await orgChoices(ctx, access.person) }
        : {}),
    };
  },
});

/** The organization a project is shared with, and who in it is here. */
async function orgOf(
  ctx: QueryCtx,
  orgId: Id<'organizations'>,
  access: ProjectAccess,
  hereOf: (user: Id<'users'>) => object,
) {
  const org = await ctx.db.get('organizations', orgId);
  const members = await orgMembersOf(ctx, orgId);
  const mine = members.find(member => member.user === access.person)?.role;
  return {
    id: orgId,
    name: org?.name ?? 'Organization',
    canRemove:
      access.role === 'owner' || allows(mine ?? null, 'projects.remove'),
    people: await Promise.all(
      members
        .filter(member => member.user !== access.owner)
        .map(async member => ({
          ...(await personOf(ctx, member.user)),
          ...hereOf(member.user),
          role: member.role,
        })),
    ),
  };
}

/** The organizations a person can share their projects with. */
async function orgChoices(ctx: QueryCtx, person: Id<'users'>) {
  const rows = await orgsOf(ctx, person);
  const orgs = await Promise.all(
    rows
      .filter(row => allows(row.role, 'projects.add'))
      .map(async row => {
        const org = await ctx.db.get('organizations', row.org);
        return org ? [{ id: org._id, name: org.name }] : [];
      }),
  );
  return orgs.flat();
}

export const presenceOf = (ctx: QueryCtx, project: Id<'projects'>) =>
  ctx.db
    .query('presence')
    .withIndex('by_project_user', q => q.eq('project', project))
    .take(MAX_MEMBERS + 1);

/**
 * Says the signed-in person has a project open, and which scene and item
 * they are looking at, while it is in a session. The editor sends it again
 * every little while, and the Share panel shows who is here.
 */
const here = mutation({
  args: {
    project: v.string(),
    scene: v.optional(v.string()),
    item: v.optional(v.string()),
  },
  handler: async (ctx, { project: ref, scene, item }) => {
    const access = await requireProject(ctx, ref, 'view');
    const project = await findProject(ctx, access.owner, access.name);
    const root = project && (await rootOf(ctx, project));
    if (!root || !isLive(root)) return null;
    const row = await ctx.db
      .query('presence')
      .withIndex('by_project_user', q =>
        q.eq('project', root._id).eq('user', access.person),
      )
      .unique();
    const fields = {
      at: Date.now(),
      view: access.name,
      scene: scene?.slice(0, MAX_LOOK_LENGTH),
      item: item?.slice(0, MAX_LOOK_LENGTH),
    };
    if (row) await ctx.db.replace('presence', row._id, { ...row, ...fields });
    else {
      await ctx.db.insert('presence', {
        project: root._id,
        user: access.person,
        ...fields,
      });
    }
    return null;
  },
});

/** Starts a session on the signed-in person's project, keeping its links. */
const start = mutation({
  args: { project: v.string() },
  handler: async (ctx, { project: ref }) => {
    const project = await ownedProject(ctx, ref);
    const session = project.session ?? { edit: newCode(), view: newCode() };
    await ctx.db.patch('projects', project._id, { session });
    return session;
  },
});

async function endSession(ctx: MutationCtx, project: Doc<'projects'>) {
  for (const member of await membersOf(ctx, project._id)) {
    await ctx.db.delete('members', member._id);
  }
  if (!project.org) await forgetPeople(ctx, project._id);
  await ctx.db.patch('projects', project._id, { session: undefined });
}

/** Ends a session: its links stop working and everyone in it is taken out. */
const end = mutation({
  args: { project: v.string() },
  handler: async (ctx, { project: ref }) => {
    await endSession(ctx, await ownedProject(ctx, ref));
    return null;
  },
});

/** New links for a session, so the old ones stop working. */
const newLinks = mutation({
  args: { project: v.string() },
  handler: async (ctx, { project: ref }) => {
    const project = await ownedProject(ctx, ref);
    if (!project.session) throw new ConvexError('Start a session first.');
    const session = { edit: newCode(), view: newCode() };
    await ctx.db.patch('projects', project._id, { session });
    return session;
  },
});

/** Lets someone in the session edit, or only watch. */
const setRole = mutation({
  args: { project: v.string(), person: v.id('users'), role: vRole },
  handler: async (ctx, { project: ref, person, role }) => {
    const project = await ownedProject(ctx, ref);
    const member = await memberRow(ctx, project._id, person);
    if (!member) throw new ConvexError("They aren't in this session.");
    await ctx.db.patch('members', member._id, { role });
    return null;
  },
});

/**
 * Takes someone out of a session: the owner can take out anyone, and
 * anyone can leave.
 */
const remove = mutation({
  args: { project: v.string(), person: v.id('users') },
  handler: async (ctx, { project: ref, person }) => {
    const me = await requireUser(ctx);
    const access = await accessTo(ctx, me, ref, 'view');
    if (access.role !== 'owner' && person !== me) {
      throw new ConvexError("Only the project's owner can take people out.");
    }
    const project = await findProject(ctx, access.owner, access.name);
    const root = project && (await rootOf(ctx, project));
    const member = root && (await memberRow(ctx, root._id, person));
    if (member) await ctx.db.delete('members', member._id);
    if (root) await forgetPeople(ctx, root._id, person);
    return null;
  },
});

/**
 * Joins the session a link is for, and returns the name to open the
 * project by. An edit link lets someone who joined to watch edit too.
 */
const join = mutation({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const me = await requireUser(ctx);
    const byEdit = await ctx.db
      .query('projects')
      .withIndex('by_edit_link', q => q.eq('session.edit', code))
      .unique();
    const project =
      byEdit ??
      (await ctx.db
        .query('projects')
        .withIndex('by_view_link', q => q.eq('session.view', code))
        .unique());
    if (!project || project.deletedAt !== undefined) {
      throw new ConvexError('This link no longer works. Ask for a new one.');
    }
    if (project.owner === me) return project.name;
    const role = byEdit ? ('edit' as const) : ('view' as const);
    const member = await memberRow(ctx, project._id, me);
    if (member) {
      if (role === 'edit') await ctx.db.patch('members', member._id, { role });
    } else {
      if ((await membersOf(ctx, project._id)).length >= MAX_MEMBERS) {
        throw new ConvexError('This session is full.');
      }
      await ctx.db.insert('members', {
        project: project._id,
        user: me,
        role,
      });
    }
    return sharedName(project.owner, project.name);
  },
});

/** The projects shared with a person, newest join first. */
async function joinedBy(ctx: QueryCtx, userId: Id<'users'>) {
  const rows = await ctx.db
    .query('members')
    .withIndex('by_user', q => q.eq('user', userId))
    .order('desc')
    .take(MAX_MEMBERS);
  const joined = await Promise.all(
    rows.map(async member => {
      const project = await ctx.db.get('projects', member.project);
      if (!project?.session || project.deletedAt !== undefined) return [];
      return [
        {
          project: sharedName(project.owner, project.name),
          name: project.name,
          owner: await nameOf(ctx, project.owner),
          role: member.role,
          updatedAt: project.updatedAt,
        },
      ];
    }),
  );
  const seen = new Set(joined.flat().map(entry => entry.project));
  const viaOrgs = await Promise.all(
    (await orgsOf(ctx, userId)).map(async row => {
      const org = await ctx.db.get('organizations', row.org);
      const projects = org ? await orgProjectsOf(ctx, org._id) : [];
      return Promise.all(
        projects
          .filter(project => project.owner !== userId)
          .map(async project => ({
            project: sharedName(project.owner, project.name),
            name: project.name,
            owner: await nameOf(ctx, project.owner),
            role: projectRoleOf(row.role),
            updatedAt: project.updatedAt,
            org: org!.name,
          })),
      );
    }),
  );
  const fromOrgs = viaOrgs.flat(2).filter(entry => {
    if (seen.has(entry.project)) return false;
    seen.add(entry.project);
    return true;
  });
  return [...joined.flat(), ...fromOrgs];
}

/** The projects shared with the signed-in person. */
const joined = query({
  args: {},
  handler: async ctx => joinedBy(ctx, await requireUser(ctx)),
});

export const sessionsApi = {
  forProject,
  start,
  end,
  newLinks,
  setRole,
  remove,
  join,
  joined,
  here,
};

/** The projects shared with a user an agent acts for. */
export const joinedForUser = internalQuery({
  args: { userId: v.id('users') },
  handler: (ctx, { userId }) => joinedBy(ctx, userId),
});

/** What a user an agent acts for may do with a project, by its name. */
export const accessForUser = internalQuery({
  args: { userId: v.id('users'), project: v.string(), need: vRole },
  handler: (ctx, { userId, project, need }) =>
    accessTo(ctx, userId, project, need),
});

/**
 * The owner of a job's project when it is shared with the user an agent
 * acts for, or `null` for their own job or one that is gone.
 */
async function jobOf(ctx: QueryCtx, raw: string) {
  for (const table of ['jobs', 'shards', 'exports'] as const) {
    const id = ctx.db.normalizeId(table, raw);
    if (id) return await ctx.db.get(table, id);
  }
  return null;
}

export const jobOwnerForUser = internalQuery({
  args: { userId: v.id('users'), job: v.string(), need: vRole },
  handler: async (ctx, { userId, job: raw, need }) => {
    const job = await jobOf(ctx, raw);
    if (!job || job.owner === userId) return null;
    await accessTo(ctx, userId, sharedName(job.owner, job.project), need);
    return job.owner;
  },
});

/**
 * Names people for a viewer: `null` for the viewer themselves, otherwise
 * their name, looked up once each.
 */
export function namesFor(ctx: QueryCtx, viewer: Id<'users'>) {
  const names = new Map<Id<'users'>, Promise<string>>();
  return (person: Id<'users'>) => {
    if (person === viewer) return Promise.resolve(null);
    if (!names.has(person)) names.set(person, nameOf(ctx, person));
    return names.get(person)!;
  };
}

/** An agent named with the person it works for, when that isn't the viewer. */
export const agentFor = (agent: string, person: string | null) =>
  person === null ? agent : `${agent} (${person})`;
