import { ConvexError, type Infer, v } from 'convex/values';

export const ORG_ROLES = ['owner', 'admin', 'member', 'viewer'] as const;

export const vOrgRole = v.union(
  v.literal('owner'),
  v.literal('admin'),
  v.literal('member'),
  v.literal('viewer'),
);
export type OrgRole = Infer<typeof vOrgRole>;

export const INVITE_ROLES = ['admin', 'member', 'viewer'] as const;

export const vInviteRole = v.union(
  v.literal('admin'),
  v.literal('member'),
  v.literal('viewer'),
);
export type InviteRole = Infer<typeof vInviteRole>;

export const ROLE_INFO: Record<OrgRole, { label: string; summary: string }> = {
  owner: {
    label: 'Owner',
    summary: 'Everything, including deleting the organization.',
  },
  admin: {
    label: 'Admin',
    summary: 'Invites people, changes roles and manages projects.',
  },
  member: {
    label: 'Member',
    summary: 'Edits the projects and shares their own.',
  },
  viewer: {
    label: 'Viewer',
    summary: 'Watches the projects and follows along live.',
  },
};

export const ABILITIES = {
  'projects.view': {
    label: 'Open and watch projects',
    roles: ['owner', 'admin', 'member', 'viewer'],
    denied: 'You need to be in this organization to open its projects.',
  },
  'projects.edit': {
    label: 'Edit projects',
    roles: ['owner', 'admin', 'member'],
    denied: 'Viewers can watch but not edit. Ask an admin for the Member role.',
  },
  'projects.add': {
    label: 'Share their own projects',
    roles: ['owner', 'admin', 'member'],
    denied: 'Viewers can’t share projects with the organization.',
  },
  'projects.remove': {
    label: 'Take anyone’s project out',
    roles: ['owner', 'admin'],
    denied: 'Only admins can take other people’s projects out.',
  },
  'members.invite': {
    label: 'Invite people',
    roles: ['owner', 'admin'],
    denied: 'Only admins can invite people.',
  },
  'members.manage': {
    label: 'Change roles and remove people',
    roles: ['owner', 'admin'],
    denied: 'Only admins can change roles or remove people.',
  },
  'org.rename': {
    label: 'Rename the organization',
    roles: ['owner', 'admin'],
    denied: 'Only admins can rename the organization.',
  },
  'org.delete': {
    label: 'Delete the organization',
    roles: ['owner'],
    denied: 'Only owners can delete the organization.',
  },
} as const satisfies Record<
  string,
  { label: string; roles: readonly OrgRole[]; denied: string }
>;
export type Ability = keyof typeof ABILITIES;

const rank = (role: OrgRole) => ORG_ROLES.length - ORG_ROLES.indexOf(role);

export const allows = (role: OrgRole | null, ability: Ability) =>
  role !== null &&
  (ABILITIES[ability].roles as readonly OrgRole[]).includes(role);

export function authorize(role: OrgRole | null, ability: Ability) {
  if (!allows(role, ability)) throw new ConvexError(ABILITIES[ability].denied);
}

export const abilitiesOf = (role: OrgRole) =>
  (Object.keys(ABILITIES) as Ability[]).filter(ability =>
    allows(role, ability),
  );

/** Whether someone may give a role, or change or remove someone who has one. */
export const outranksOrEquals = (actor: OrgRole, target: OrgRole) =>
  rank(actor) >= rank(target);

/** What an organization role lets someone do in its projects. */
export const projectRoleOf = (role: OrgRole) =>
  allows(role, 'projects.edit') ? ('edit' as const) : ('view' as const);
