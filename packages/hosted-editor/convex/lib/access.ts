import { getAuthUserId } from '@convex-dev/auth/server';
import { ConvexError, type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { type OrgRole, projectRoleOf } from './permissions';

/** The signed-in person, or an error for anyone else. */
export async function requireUser(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (userId === null) throw new ConvexError('Sign in first.');
  return userId;
}

export const vRole = v.union(v.literal('edit'), v.literal('view'));
export type Role = Infer<typeof vRole>;

/**
 * Who works on a project and as what: the project's `owner` and `name`, the
 * `person` acting, and their `role`. Shared projects are named
 * `~<owner id>/<name>`, which no project of the person's own can be, as
 * names can't start with a `~`.
 */
export interface ProjectAccess {
  owner: Id<'users'>;
  name: string;
  person: Id<'users'>;
  role: 'owner' | Role;
}

const SHARED = '~';

export const sharedName = (owner: Id<'users'>, name: string) =>
  `${SHARED}${owner}/${name}`;

export const isShared = (name: string) => name.startsWith(SHARED);

/** The project a draft, clip or version is kept under, or itself. */
export async function rootOf(ctx: QueryCtx, project: Doc<'projects'>) {
  let root = project;
  for (let parent = root.draftOf ?? root.clipOf; parent;) {
    const next = await ctx.db.get('projects', parent);
    if (!next) break;
    root = next;
    parent = root.draftOf ?? root.clipOf;
  }
  return root;
}

/** The person's role in an organization, or `null` outside it. */
export async function orgRoleOf(
  ctx: QueryCtx,
  org: Id<'organizations'>,
  person: Id<'users'>,
): Promise<OrgRole | null> {
  const row = await ctx.db
    .query('orgMembers')
    .withIndex('by_org_user', q => q.eq('org', org).eq('user', person))
    .unique();
  return row?.role ?? null;
}

/** Whether other people can be in a project: shared in a session or an organization. */
export const isLive = (root: Doc<'projects'>) =>
  root.session !== undefined || root.org !== undefined;

/** The person's role in a project through its session or organization, or `null`. */
export async function roleIn(
  ctx: QueryCtx,
  project: Doc<'projects'>,
  person: Id<'users'>,
): Promise<'owner' | Role | null> {
  if (project.owner === person) return 'owner';
  const root = await rootOf(ctx, project);
  const member = root.session
    ? await ctx.db
        .query('members')
        .withIndex('by_project_user', q =>
          q.eq('project', root._id).eq('user', person),
        )
        .unique()
    : null;
  const orgRole = root.org ? await orgRoleOf(ctx, root.org, person) : null;
  const roles = [member?.role, orgRole && projectRoleOf(orgRole)];
  if (roles.includes('edit')) return 'edit';
  return roles.includes('view') ? 'view' : null;
}

/**
 * What a person may do with the project named `ref`: their own by name, or
 * one shared with them by its shared name, while they are in its session.
 * `need` is `edit` to change it, which people who joined to watch can't.
 */
export async function accessTo(
  ctx: QueryCtx,
  person: Id<'users'>,
  ref: string,
  need: Role,
): Promise<ProjectAccess> {
  if (!isShared(ref)) {
    return { owner: person, name: ref, person, role: 'owner' };
  }
  const slash = ref.indexOf('/');
  const owner = ctx.db.normalizeId('users', ref.slice(SHARED.length, slash));
  const name = ref.slice(slash + 1);
  const project =
    slash > 0 && owner
      ? await ctx.db
          .query('projects')
          .withIndex('by_owner_name', q =>
            q.eq('owner', owner).eq('name', name),
          )
          .unique()
      : null;
  const role = project && owner ? await roleIn(ctx, project, person) : null;
  if (!project || !owner || !role || project.deletedAt !== undefined) {
    throw new ConvexError(
      `You aren't in a session or organization for ${name}. Ask its owner for a link.`,
    );
  }
  if (need === 'edit' && role === 'view') {
    throw new ConvexError(
      `You joined ${name} to watch. Ask its owner to let you edit.`,
    );
  }
  return { owner, name, person, role };
}

/** `accessTo` for the signed-in person. */
export async function requireProject(ctx: QueryCtx, ref: string, need: Role) {
  return accessTo(ctx, await requireUser(ctx), ref, need);
}

/** A project's name as the caller named its parent: shared or their own. */
export const asRef = (ref: string, owner: Id<'users'>, name: string) =>
  isShared(ref) ? sharedName(owner, name) : name;
