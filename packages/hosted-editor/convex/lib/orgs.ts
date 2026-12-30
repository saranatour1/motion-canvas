import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { MAX_ORG_MEMBERS, MAX_ORG_PROJECTS, MAX_ORGS } from './limits';

export const orgMembersOf = (ctx: QueryCtx, org: Id<'organizations'>) =>
  ctx.db
    .query('orgMembers')
    .withIndex('by_org_user', q => q.eq('org', org))
    .take(MAX_ORG_MEMBERS);

export const orgProjectsOf = (ctx: QueryCtx, org: Id<'organizations'>) =>
  ctx.db
    .query('projects')
    .withIndex('by_org', q => q.eq('org', org).eq('deletedAt', undefined))
    .order('desc')
    .take(MAX_ORG_PROJECTS);

export const orgsOf = (ctx: QueryCtx, user: Id<'users'>) =>
  ctx.db
    .query('orgMembers')
    .withIndex('by_user', q => q.eq('user', user))
    .take(MAX_ORGS);
