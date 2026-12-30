import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import {
  type MutationCtx,
  type QueryCtx,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import { requireUser } from '../lib/access';
import { vVia } from '../lib/changes';
import {
  MAX_SKILLS,
  MAX_SKILL_BODY,
  MAX_SKILL_NAME,
  MAX_SKILL_NOTE,
  MAX_SKILL_VERSIONS,
} from '../lib/limits';
import { type SkillVersion, skillName, vSkillVersion } from '../lib/skills';

type Version = Omit<SkillVersion, 'at'>;

/** A skill as agents list it, without its playbook. */
export const vSkillSummary = v.object({
  name: v.string(),
  description: v.string(),
  version: v.number(),
  change: v.string(),
  by: v.string(),
  at: v.number(),
});

/** A skill as agents read it: the playbook, and what its past versions changed. */
export const vSkill = v.object({
  name: v.string(),
  description: v.string(),
  body: v.string(),
  version: v.number(),
  history: v.array(
    v.object({
      version: v.number(),
      change: v.string(),
      by: v.string(),
      project: v.optional(v.string()),
      at: v.number(),
    }),
  ),
});

/** What saving a skill takes, from an agent or the editor. */
export const vSaveArgs = {
  name: v.string(),
  description: v.optional(v.string()),
  body: v.string(),
  change: v.string(),
  version: v.optional(v.number()),
  project: v.optional(v.string()),
};

function nameOf(name: string) {
  const stored = skillName(name);
  if (!stored) {
    throw new ConvexError('Give the skill a name, such as podcast-shorts.');
  }
  if (stored.length > MAX_SKILL_NAME) {
    throw new ConvexError(
      `A skill's name can be at most ${MAX_SKILL_NAME} characters.`,
    );
  }
  return stored;
}

function note(text: string, what: string) {
  const trimmed = text.trim();
  if (!trimmed) throw new ConvexError(`Give the skill ${what}.`);
  if (trimmed.length > MAX_SKILL_NOTE) {
    throw new ConvexError(
      `A skill's ${what} can be at most ${MAX_SKILL_NOTE} characters.`,
    );
  }
  return trimmed;
}

function find(ctx: QueryCtx, owner: Id<'users'>, name: string) {
  return ctx.db
    .query('skills')
    .withIndex('by_owner_name', q =>
      q.eq('owner', owner).eq('name', skillName(name)),
    )
    .unique();
}

async function requireSkill(ctx: QueryCtx, owner: Id<'users'>, name: string) {
  const skill = await find(ctx, owner, name);
  if (!skill) {
    throw new ConvexError(
      `There is no skill named ${name}. list_skills shows the ones there are.`,
    );
  }
  return skill;
}

async function versionsOf(
  ctx: QueryCtx,
  skill: Doc<'skills'>,
): Promise<SkillVersion[]> {
  const rows = await ctx.db
    .query('skillVersions')
    .withIndex('by_skill_version', q => q.eq('skill', skill._id))
    .order('desc')
    .take(MAX_SKILL_VERSIONS);
  if (rows.length === 0) return skill.versions ?? [];
  return rows.map(({ _id, _creationTime, skill: _skill, ...row }) => ({
    ...row,
    at: _creationTime,
  }));
}

async function current(ctx: QueryCtx, skill: Doc<'skills'>) {
  const [latest] = await versionsOf(ctx, skill);
  return latest;
}

async function summary(ctx: QueryCtx, skill: Doc<'skills'>) {
  const { description, version, change, by, at } = await current(ctx, skill);
  return { name: skill.name, description, version, change, by, at };
}

async function full(ctx: QueryCtx, skill: Doc<'skills'>) {
  const versions = await versionsOf(ctx, skill);
  const { description, body, version } = versions[0];
  return {
    name: skill.name,
    description,
    body,
    version,
    history: versions.map(({ version, change, by, project, at }) => ({
      version,
      change,
      by,
      ...(project ? { project } : {}),
      at,
    })),
  };
}

/** The person's skills, most recently improved first. */
async function listOf(ctx: QueryCtx, owner: Id<'users'>) {
  const skills = await ctx.db
    .query('skills')
    .withIndex('by_owner_name', q => q.eq('owner', owner))
    .take(MAX_SKILLS);
  return skills.sort((a, b) => b.updatedAt - a.updatedAt);
}

async function insertVersion(
  ctx: MutationCtx,
  skill: Id<'skills'>,
  version: Version,
) {
  await ctx.db.insert('skillVersions', { skill, ...version });
  const old = await ctx.db
    .query('skillVersions')
    .withIndex('by_skill_version', q =>
      q.eq('skill', skill).lte('version', version.version - MAX_SKILL_VERSIONS),
    )
    .take(MAX_SKILL_VERSIONS);
  for (const row of old) await ctx.db.delete('skillVersions', row._id);
}

export async function moveVersions(ctx: MutationCtx, skill: Doc<'skills'>) {
  if (!skill.versions) return;
  for (const { at: _at, ...version } of [...skill.versions].reverse()) {
    await ctx.db.insert('skillVersions', { skill: skill._id, ...version });
  }
  await ctx.db.patch('skills', skill._id, { versions: undefined });
}

/**
 * Writes a new version of a skill, or starts one. `version` is the one the
 * writer read; a skill that moved on since is refused, so two agents don't
 * write over each other.
 */
async function save(
  ctx: MutationCtx,
  owner: Id<'users'>,
  {
    name,
    description,
    body,
    change,
    version,
    project,
    by,
    via,
  }: {
    name: string;
    description?: string;
    body: string;
    change: string;
    version?: number;
    project?: string;
    by: string;
    via?: SkillVersion['via'];
  },
) {
  const stored = nameOf(name);
  const playbook = body.trim();
  if (!playbook) throw new ConvexError("A skill's body can't be empty.");
  if (playbook.length > MAX_SKILL_BODY) {
    throw new ConvexError(
      `A skill's body can be at most ${MAX_SKILL_BODY} characters. Fold it down to what matters most.`,
    );
  }
  const existing = await find(ctx, owner, stored);
  const latest = existing && (await current(ctx, existing));
  if (latest && version !== latest.version) {
    throw new ConvexError(
      version === undefined
        ? `${stored} already exists. Read it with get_skill, then pass its \`version\` to rewrite it.`
        : `${stored} is at version ${latest.version} now. Read it again with get_skill and fold your changes into it.`,
    );
  }
  if (!existing && version !== undefined) {
    throw new ConvexError(`There is no skill named ${stored}.`);
  }
  if (!existing && (await listOf(ctx, owner)).length >= MAX_SKILLS) {
    throw new ConvexError(
      `You have ${MAX_SKILLS} skills, the most there can be. Improve one of them instead.`,
    );
  }
  const next: Version = {
    version: latest ? latest.version + 1 : 1,
    description:
      description === undefined && latest
        ? latest.description
        : note(description ?? '', 'a description'),
    body: playbook,
    change: note(change, 'a note on what changed'),
    by,
    ...(via ? { via } : {}),
    ...(project?.trim() ? { project: project.trim() } : {}),
  };
  const updatedAt = Date.now();
  let skill = existing?._id;
  if (existing) {
    await moveVersions(ctx, existing);
    await ctx.db.patch('skills', existing._id, { updatedAt });
  } else {
    skill = await ctx.db.insert('skills', { owner, name: stored, updatedAt });
  }
  await insertVersion(ctx, skill!, next);
  return { name: stored, version: next.version };
}

export const listForUser = internalQuery({
  args: { userId: v.id('users') },
  returns: v.array(vSkillSummary),
  handler: async (ctx, { userId }) =>
    Promise.all((await listOf(ctx, userId)).map(skill => summary(ctx, skill))),
});

export const getForUser = internalQuery({
  args: { userId: v.id('users'), name: v.string() },
  returns: vSkill,
  handler: async (ctx, { userId, name }) =>
    full(ctx, await requireSkill(ctx, userId, name)),
});

export const saveForUser = internalMutation({
  args: {
    userId: v.id('users'),
    ...vSaveArgs,
    by: v.string(),
    via: v.optional(vVia),
  },
  returns: v.object({ name: v.string(), version: v.number() }),
  handler: (ctx, { userId, ...args }) => save(ctx, userId, args),
});

/** The person's skills with every kept version, for the editor. */
const list = query({
  args: {},
  returns: v.array(
    v.object({
      name: v.string(),
      versions: v.array(vSkillVersion),
    }),
  ),
  handler: async ctx => {
    const owner = await requireUser(ctx);
    return Promise.all(
      (await listOf(ctx, owner)).map(async skill => ({
        name: skill.name,
        versions: await versionsOf(ctx, skill),
      })),
    );
  },
});

/** The person's own edit to a skill, or a new one they write. */
const write = mutation({
  args: vSaveArgs,
  returns: v.object({ name: v.string(), version: v.number() }),
  handler: async (ctx, args) =>
    save(ctx, await requireUser(ctx), { ...args, by: 'editor' }),
});

/** Makes a kept version the skill's newest, undoing the rewrites after it. */
const restore = mutation({
  args: { name: v.string(), version: v.number() },
  returns: v.object({ name: v.string(), version: v.number() }),
  handler: async (ctx, { name, version }) => {
    const owner = await requireUser(ctx);
    const skill = await requireSkill(ctx, owner, name);
    const versions = await versionsOf(ctx, skill);
    const kept = versions.find(past => past.version === version);
    if (!kept) throw new ConvexError(`Version ${version} isn't kept anymore.`);
    return save(ctx, owner, {
      name,
      description: kept.description,
      body: kept.body,
      change: `Went back to version ${version}.`,
      version: versions[0].version,
      by: 'editor',
    });
  },
});

const remove = mutation({
  args: { name: v.string() },
  returns: v.null(),
  handler: async (ctx, { name }) => {
    const owner = await requireUser(ctx);
    const skill = await requireSkill(ctx, owner, name);
    const rows = await ctx.db
      .query('skillVersions')
      .withIndex('by_skill_version', q => q.eq('skill', skill._id))
      .take(MAX_SKILL_VERSIONS);
    for (const row of rows) await ctx.db.delete('skillVersions', row._id);
    await ctx.db.delete('skills', skill._id);
    return null;
  },
});

export const skillsApi = { list, write, restore, remove };
