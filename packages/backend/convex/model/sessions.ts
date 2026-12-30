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
import {
  allows,
  projectRoleOf,
  vOrgRole,
} from '@motion-canvas/shared/permissions';
import { MAX_LOOK_LENGTH, MAX_MEMBERS } from '../lib/limits';
import { findProject, forgetPeople } from '../lib/projects';

export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_');
}

export async function nameOf(ctx: QueryCtx, userId: Id<'users'>) {
  const user = await ctx.db.get('users', userId);
  const username = user?.githubLogin
    ? null
    : await ctx.runQuery(components.authUsername.public.getUsername, {
        userId,
      });
  return user?.name ?? user?.githubLogin ?? username ?? 'Someone';
}

export const vPerson = {
  id: v.id('users'),
  name: v.string(),
  image: v.optional(v.string()),
};

const vHere = v.optional(
  v.object({
    at: v.number(),
    view: v.optional(v.string()),
    scene: v.optional(v.string()),
    item: v.optional(v.string()),
  }),
);

const vOrgChoice = { id: v.id('organizations'), name: v.string() };

export async function personOf(ctx: QueryCtx, userId: Id<'users'>) {
  const user = await ctx.db.get('users', userId);
  return {
    id: userId,
    name: await nameOf(ctx, userId),
    ...(user?.image ? { image: user.image } : {}),
  };
}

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

const forProject = query({
  args: { project: v.string() },
  returns: v.union(
    v.object({
      role: v.union(v.literal('owner'), vRole),
      you: v.id('users'),
      shared: v.string(),
      owner: v.object({ ...vPerson, here: vHere }),
      people: v.array(
        v.object({
          ...vPerson,
          here: vHere,
          role: vRole,
          joinedAt: v.number(),
        }),
      ),
      links: v.optional(v.object({ edit: v.string(), view: v.string() })),
      live: v.boolean(),
      org: v.optional(
        v.object({
          ...vOrgChoice,
          canRemove: v.boolean(),
          people: v.array(
            v.object({ ...vPerson, here: vHere, role: vOrgRole }),
          ),
        }),
      ),
      orgs: v.optional(v.array(v.object(vOrgChoice))),
    }),
    v.null(),
  ),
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

const here = mutation({
  args: {
    project: v.string(),
    scene: v.optional(v.string()),
    item: v.optional(v.string()),
  },
  returns: v.null(),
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

const start = mutation({
  args: { project: v.string() },
  returns: v.object({ edit: v.string(), view: v.string() }),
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

const end = mutation({
  args: { project: v.string() },
  returns: v.null(),
  handler: async (ctx, { project: ref }) => {
    await endSession(ctx, await ownedProject(ctx, ref));
    return null;
  },
});

const newLinks = mutation({
  args: { project: v.string() },
  returns: v.object({ edit: v.string(), view: v.string() }),
  handler: async (ctx, { project: ref }) => {
    const project = await ownedProject(ctx, ref);
    if (!project.session) throw new ConvexError('Start a session first.');
    const session = { edit: newCode(), view: newCode() };
    await ctx.db.patch('projects', project._id, { session });
    return session;
  },
});

const setRole = mutation({
  args: { project: v.string(), person: v.id('users'), role: vRole },
  returns: v.null(),
  handler: async (ctx, { project: ref, person, role }) => {
    const project = await ownedProject(ctx, ref);
    const member = await memberRow(ctx, project._id, person);
    if (!member) throw new ConvexError("They aren't in this session.");
    await ctx.db.patch('members', member._id, { role });
    return null;
  },
});

const remove = mutation({
  args: { project: v.string(), person: v.id('users') },
  returns: v.null(),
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

const join = mutation({
  args: { code: v.string() },
  returns: v.string(),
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

const joined = query({
  args: {},
  returns: v.array(
    v.object({
      project: v.string(),
      name: v.string(),
      owner: v.string(),
      role: vRole,
      updatedAt: v.number(),
      org: v.optional(v.string()),
    }),
  ),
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

export const joinedForUser = internalQuery({
  args: { userId: v.id('users') },
  handler: (ctx, { userId }) => joinedBy(ctx, userId),
});

export const accessForUser = internalQuery({
  args: { userId: v.id('users'), project: v.string(), need: vRole },
  handler: (ctx, { userId, project, need }) =>
    accessTo(ctx, userId, project, need),
});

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

export function namesFor(ctx: QueryCtx, viewer: Id<'users'>) {
  const names = new Map<Id<'users'>, Promise<string>>();
  return (person: Id<'users'>) => {
    if (person === viewer) return Promise.resolve(null);
    if (!names.has(person)) names.set(person, nameOf(ctx, person));
    return names.get(person)!;
  };
}

export const agentFor = (agent: string, person: string | null) =>
  person === null ? agent : `${agent} (${person})`;
