import { ConvexError, v } from 'convex/values';
import { HOUR, RateLimiter } from '@convex-dev/rate-limiter';
import { components, internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import {
  action,
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server';
import {
  orgRoleOf,
  requireProject,
  requireUser,
  rootOf,
  sharedName,
} from '../lib/access';
import {
  MAX_LOOK_LENGTH,
  MAX_ORG_MEMBERS,
  MAX_ORG_PROJECTS,
  MAX_ORGS,
  INVITE_EMAILS_PER_HOUR,
} from '../lib/limits';
import {
  type Ability,
  type InviteRole,
  abilitiesOf,
  INVITE_ROLES,
  vInviteRole,
  authorize,
  outranksOrEquals,
  ROLE_INFO,
  vAbility,
  vOrgRole,
} from '@motion-canvas/shared/permissions';
import { findProject, forgetPeople } from '../lib/projects';
import { appOrigins } from '../lib/appUrl';
import { logFailure } from '../lib/log';
import {
  cleanEmail,
  emailFrom,
  emailReady,
  inviteEmail,
  sendEmail,
} from '../lib/email';
import {
  orgMembersOf as membersOf,
  orgProjectsOf as projectsOf,
  orgsOf,
} from '../lib/orgs';
import { nameOf, newCode, personOf, presenceOf, vPerson } from './sessions';

type Invites = Record<InviteRole, string>;

async function invitesOf(
  ctx: QueryCtx,
  org: Doc<'organizations'>,
): Promise<Invites | undefined> {
  const rows = await ctx.db
    .query('orgInvites')
    .withIndex('by_org', q => q.eq('org', org._id))
    .take(INVITE_ROLES.length);
  if (rows.length === 0) return org.invites;
  return Object.fromEntries(rows.map(row => [row.role, row.code])) as Invites;
}

async function dropInvites(ctx: MutationCtx, org: Id<'organizations'>) {
  const rows = await ctx.db
    .query('orgInvites')
    .withIndex('by_org', q => q.eq('org', org))
    .take(INVITE_ROLES.length);
  for (const row of rows) await ctx.db.delete('orgInvites', row._id);
}

export async function writeInvites(
  ctx: MutationCtx,
  org: Id<'organizations'>,
  codes?: Invites,
) {
  await dropInvites(ctx, org);
  const invites = {} as Invites;
  for (const role of INVITE_ROLES) {
    invites[role] = codes?.[role] ?? newCode();
    await ctx.db.insert('orgInvites', { org, role, code: invites[role] });
  }
  return invites;
}

async function acting(
  ctx: QueryCtx,
  orgId: Id<'organizations'>,
  ability: Ability,
) {
  const me = await requireUser(ctx);
  const org = await ctx.db.get('organizations', orgId);
  const role = org ? await orgRoleOf(ctx, org._id, me) : null;
  authorize(role, ability);
  return { me, org: org!, role: role! };
}

async function memberRow(
  ctx: QueryCtx,
  org: Id<'organizations'>,
  user: Id<'users'>,
) {
  const row = await ctx.db
    .query('orgMembers')
    .withIndex('by_org_user', q => q.eq('org', org).eq('user', user))
    .unique();
  if (!row) throw new ConvexError("They aren't in this organization.");
  return row;
}

async function keepAnOwner(
  ctx: QueryCtx,
  org: Id<'organizations'>,
  leaving: Doc<'orgMembers'>,
) {
  if (leaving.role !== 'owner') return;
  const owners = (await membersOf(ctx, org)).filter(m => m.role === 'owner');
  if (owners.length <= 1) {
    throw new ConvexError(
      'An organization needs an owner. Make someone else an owner first.',
    );
  }
}

async function whereIs(ctx: QueryCtx, projects: Doc<'projects'>[]) {
  const here = new Map<Id<'users'>, { at: number; project: string }>();
  for (const project of projects) {
    for (const row of await presenceOf(ctx, project._id)) {
      const seen = here.get(row.user);
      if (!seen || seen.at < row.at) {
        here.set(row.user, { at: row.at, project: project.name });
      }
    }
  }
  return here;
}

const vOrgSummary = {
  id: v.id('organizations'),
  name: v.string(),
  role: vOrgRole,
  abilities: v.array(vAbility),
};

const mine = query({
  args: {},
  returns: v.array(v.object(vOrgSummary)),
  handler: async ctx => {
    const me = await requireUser(ctx);
    const rows = await orgsOf(ctx, me);
    const orgs = await Promise.all(
      rows.map(async row => {
        const org = await ctx.db.get('organizations', row.org);
        return org
          ? [
              {
                id: org._id,
                name: org.name,
                role: row.role,
                abilities: abilitiesOf(row.role),
              },
            ]
          : [];
      }),
    );
    return orgs.flat();
  },
});

const get = query({
  args: { org: v.id('organizations') },
  returns: v.union(
    v.object({
      ...vOrgSummary,
      you: v.id('users'),
      members: v.array(
        v.object({
          ...vPerson,
          role: vOrgRole,
          joinedAt: v.number(),
          here: v.optional(v.object({ at: v.number(), project: v.string() })),
        }),
      ),
      projects: v.array(
        v.object({
          project: v.string(),
          name: v.string(),
          owner: v.string(),
          mine: v.boolean(),
          updatedAt: v.number(),
          here: v.array(v.object({ user: v.id('users'), at: v.number() })),
        }),
      ),
      invites: v.optional(
        v.object({ admin: v.string(), member: v.string(), viewer: v.string() }),
      ),
    }),
    v.null(),
  ),
  handler: async (ctx, { org: orgId }) => {
    const me = await requireUser(ctx);
    const org = await ctx.db.get('organizations', orgId);
    const role = org ? await orgRoleOf(ctx, org._id, me) : null;
    if (!org || !role) return null;
    const abilities = abilitiesOf(role);
    const projects = await projectsOf(ctx, org._id);
    const here = await whereIs(ctx, projects);
    const members = await membersOf(ctx, org._id);
    return {
      id: org._id,
      name: org.name,
      you: me,
      role,
      abilities,
      members: await Promise.all(
        members.map(async member => ({
          ...(await personOf(ctx, member.user)),
          role: member.role,
          joinedAt: member._creationTime,
          ...(here.has(member.user) ? { here: here.get(member.user) } : {}),
        })),
      ),
      projects: await Promise.all(
        projects.map(async project => ({
          project:
            project.owner === me
              ? project.name
              : sharedName(project.owner, project.name),
          name: project.name,
          owner: (await personOf(ctx, project.owner)).name,
          mine: project.owner === me,
          updatedAt: project.updatedAt,
          here: [...here]
            .filter(([, where]) => where.project === project.name)
            .map(([user, where]) => ({ user, at: where.at })),
        })),
      ),
      ...(abilities.includes('members.invite')
        ? { invites: await invitesOf(ctx, org) }
        : {}),
    };
  },
});

const vName = v.string();

function cleanName(name: string) {
  const trimmed = name.trim().slice(0, MAX_LOOK_LENGTH);
  if (!trimmed) throw new ConvexError('Give the organization a name.');
  return trimmed;
}

const create = mutation({
  args: { name: vName },
  returns: v.id('organizations'),
  handler: async (ctx, { name }) => {
    const me = await requireUser(ctx);
    if ((await orgsOf(ctx, me)).length >= MAX_ORGS) {
      throw new ConvexError("You're in as many organizations as you can be.");
    }
    const org = await ctx.db.insert('organizations', {
      name: cleanName(name),
    });
    await writeInvites(ctx, org);
    await ctx.db.insert('orgMembers', { org, user: me, role: 'owner' });
    return org;
  },
});

const rename = mutation({
  args: { org: v.id('organizations'), name: vName },
  returns: v.null(),
  handler: async (ctx, { org, name }) => {
    await acting(ctx, org, 'org.rename');
    await ctx.db.patch('organizations', org, { name: cleanName(name) });
    return null;
  },
});

const remove = mutation({
  args: { org: v.id('organizations') },
  returns: v.null(),
  handler: async (ctx, { org }) => {
    await acting(ctx, org, 'org.delete');
    for (const project of await projectsOf(ctx, org)) {
      await ctx.db.patch('projects', project._id, { org: undefined });
      if (!project.session) await forgetPeople(ctx, project._id);
    }
    for (const member of await membersOf(ctx, org)) {
      await ctx.db.delete('orgMembers', member._id);
    }
    await dropInvites(ctx, org);
    await ctx.db.delete('organizations', org);
    return null;
  },
});

const resetInvites = mutation({
  args: { org: v.id('organizations') },
  returns: v.object({
    admin: v.string(),
    member: v.string(),
    viewer: v.string(),
  }),
  handler: async (ctx, { org }) => {
    await acting(ctx, org, 'members.invite');
    await ctx.db.patch('organizations', org, { invites: undefined });
    return await writeInvites(ctx, org);
  },
});

async function byInvite(ctx: QueryCtx, code: string) {
  const invite = await ctx.db
    .query('orgInvites')
    .withIndex('by_code', q => q.eq('code', code))
    .unique();
  const org = invite && (await ctx.db.get('organizations', invite.org));
  if (invite && org) return { org, role: invite.role };
  for (const role of INVITE_ROLES) {
    const org = await ctx.db
      .query('organizations')
      .withIndex(`by_${role}_invite`, q => q.eq(`invites.${role}`, code))
      .unique();
    if (org) return { org, role };
  }
  return null;
}

const join = mutation({
  args: { code: v.string() },
  returns: v.id('organizations'),
  handler: async (ctx, { code }) => {
    const me = await requireUser(ctx);
    const found = await byInvite(ctx, code);
    if (!found) {
      throw new ConvexError('This invite no longer works. Ask for a new one.');
    }
    const { org, role } = found;
    const row = await ctx.db
      .query('orgMembers')
      .withIndex('by_org_user', q => q.eq('org', org._id).eq('user', me))
      .unique();
    if (row) {
      if (!outranksOrEquals(row.role, role)) {
        await ctx.db.patch('orgMembers', row._id, { role });
      }
      return org._id;
    }
    if ((await membersOf(ctx, org._id)).length >= MAX_ORG_MEMBERS) {
      throw new ConvexError('This organization is full.');
    }
    if ((await orgsOf(ctx, me)).length >= MAX_ORGS) {
      throw new ConvexError("You're in as many organizations as you can be.");
    }
    await ctx.db.insert('orgMembers', { org: org._id, user: me, role });
    return org._id;
  },
});

const setRole = mutation({
  args: {
    org: v.id('organizations'),
    person: v.id('users'),
    role: vOrgRole,
  },
  returns: v.null(),
  handler: async (ctx, { org, person, role }) => {
    const { role: mine } = await acting(ctx, org, 'members.manage');
    const target = await memberRow(ctx, org, person);
    if (!outranksOrEquals(mine, target.role) || !outranksOrEquals(mine, role)) {
      throw new ConvexError("You can't change a role above your own.");
    }
    if (role !== 'owner') await keepAnOwner(ctx, org, target);
    await ctx.db.patch('orgMembers', target._id, { role });
    return null;
  },
});

async function dropFromOrgProjects(
  ctx: MutationCtx,
  org: Id<'organizations'>,
  person: Id<'users'>,
) {
  for (const project of await projectsOf(ctx, org)) {
    if (project.owner === person) {
      await ctx.db.patch('projects', project._id, { org: undefined });
    }
    if (!project.session) await forgetPeople(ctx, project._id, person);
  }
}

const removeMember = mutation({
  args: { org: v.id('organizations'), person: v.id('users') },
  returns: v.null(),
  handler: async (ctx, { org, person }) => {
    const me = await requireUser(ctx);
    const target = await memberRow(ctx, org, person);
    if (person !== me) {
      const { role } = await acting(ctx, org, 'members.manage');
      if (!outranksOrEquals(role, target.role)) {
        throw new ConvexError("You can't remove someone above your role.");
      }
    }
    await keepAnOwner(ctx, org, target);
    await dropFromOrgProjects(ctx, org, person);
    await ctx.db.delete('orgMembers', target._id);
    return null;
  },
});

async function ownRoot(ctx: QueryCtx, ref: string) {
  const access = await requireProject(ctx, ref, 'view');
  const project = await findProject(ctx, access.owner, access.name);
  const root = project && (await rootOf(ctx, project));
  if (!root || root.draftOf) {
    throw new ConvexError('Save the project before you share it.');
  }
  return { access, root };
}

const setProject = mutation({
  args: { project: v.string(), org: v.optional(v.id('organizations')) },
  returns: v.null(),
  handler: async (ctx, { project: ref, org }) => {
    const { access, root } = await ownRoot(ctx, ref);
    if (org) {
      if (access.role !== 'owner') {
        throw new ConvexError("Only the project's owner can share it.");
      }
      await acting(ctx, org, 'projects.add');
      if ((await projectsOf(ctx, org)).length >= MAX_ORG_PROJECTS) {
        throw new ConvexError(
          'This organization has as many projects as it can.',
        );
      }
    } else if (access.role !== 'owner' && root.org) {
      await acting(ctx, root.org, 'projects.remove');
    }
    await ctx.db.patch('projects', root._id, { org });
    return null;
  },
});

const emailLimits = new RateLimiter(components.rateLimiter, {
  inviteEmails: {
    kind: 'token bucket',
    rate: INVITE_EMAILS_PER_HOUR,
    period: HOUR,
  },
});

export const prepareInvite = internalMutation({
  args: { org: v.id('organizations'), email: v.string(), role: vInviteRole },
  handler: async (ctx, { org: orgId, email, role }) => {
    const { me, org, role: mine } = await acting(ctx, orgId, 'members.invite');
    if (!outranksOrEquals(mine, role)) {
      throw new ConvexError("You can't invite someone above your own role.");
    }
    const to = cleanEmail(email);
    if (!to) throw new ConvexError("That doesn't look like an email address.");
    if (!emailReady()) {
      throw new ConvexError(
        "Email invites aren't set up yet. Copy a link and send it instead.",
      );
    }
    const { ok } = await emailLimits.limit(ctx, 'inviteEmails', { key: me });
    if (!ok) {
      throw new ConvexError(
        "You've sent a lot of invites. Try again in a little while.",
      );
    }
    return {
      to,
      from: await nameOf(ctx, me),
      org: org.name,
      role: ROLE_INFO[role].label,
      link: `${appOrigins()[0]}/invite/${(await invitesOf(ctx, org))?.[role]}`,
    };
  },
});

const inviteByEmail = action({
  args: { org: v.id('organizations'), email: v.string(), role: vInviteRole },
  returns: v.object({ to: v.string(), from: v.string() }),
  handler: async (ctx, args): Promise<{ to: string; from: string }> => {
    const invite = await ctx.runMutation(
      internal.model.orgs.prepareInvite,
      args,
    );
    try {
      await sendEmail(inviteEmail(invite));
    } catch (error) {
      logFailure('org.invite_email', { org: args.org }, error);
      throw error;
    }
    return { to: invite.to, from: emailFrom() };
  },
});

const emailSender = query({
  args: {},
  returns: v.object({ ready: v.boolean(), from: v.string() }),
  handler: () => ({ ready: emailReady(), from: emailFrom() }),
});

export const orgsApi = {
  mine,
  get,
  create,
  rename,
  remove,
  resetInvites,
  join,
  setRole,
  removeMember,
  setProject,
  inviteByEmail,
  emailSender,
};
