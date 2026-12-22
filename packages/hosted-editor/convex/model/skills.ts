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

const current = (skill: Doc<'skills'>) => skill.versions[0];

function summary(skill: Doc<'skills'>) {
  const { description, version, change, by, at } = current(skill);
  return { name: skill.name, description, version, change, by, at };
}

function full(skill: Doc<'skills'>) {
  const { description, body, version } = current(skill);
  return {
    name: skill.name,
    description,
    body,
    version,
    history: skill.versions.map(({ version, change, by, project, at }) => ({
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
  if (existing && version !== current(existing).version) {
    throw new ConvexError(
      version === undefined
        ? `${stored} already exists. Read it with get_skill, then pass its \`version\` to rewrite it.`
        : `${stored} is at version ${current(existing).version} now. Read it again with get_skill and fold your changes into it.`,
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
  const next: SkillVersion = {
    version: existing ? current(existing).version + 1 : 1,
    description:
      description === undefined && existing
        ? current(existing).description
        : note(description ?? '', 'a description'),
    body: playbook,
    change: note(change, 'a note on what changed'),
    by,
    ...(via ? { via } : {}),
    ...(project?.trim() ? { project: project.trim() } : {}),
    at: Date.now(),
  };
  if (existing) {
    await ctx.db.patch('skills', existing._id, {
      versions: [next, ...existing.versions].slice(0, MAX_SKILL_VERSIONS),
      updatedAt: next.at,
    });
  } else {
    await ctx.db.insert('skills', {
      owner,
      name: stored,
      versions: [next],
      updatedAt: next.at,
    });
  }
  return { name: stored, version: next.version };
}

export const listForUser = internalQuery({
  args: { userId: v.id('users') },
  returns: v.array(vSkillSummary),
  handler: async (ctx, { userId }) => (await listOf(ctx, userId)).map(summary),
});

export const getForUser = internalQuery({
  args: { userId: v.id('users'), name: v.string() },
  returns: vSkill,
  handler: async (ctx, { userId, name }) =>
    full(await requireSkill(ctx, userId, name)),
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
    return (await listOf(ctx, owner)).map(({ name, versions }) => ({
      name,
      versions,
    }));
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
    const kept = skill.versions.find(past => past.version === version);
    if (!kept) throw new ConvexError(`Version ${version} isn't kept anymore.`);
    return save(ctx, owner, {
      name,
      description: kept.description,
      body: kept.body,
      change: `Went back to version ${version}.`,
      version: current(skill).version,
      by: 'editor',
    });
  },
});

const remove = mutation({
  args: { name: v.string() },
  returns: v.null(),
  handler: async (ctx, { name }) => {
    const owner = await requireUser(ctx);
    await ctx.db.delete('skills', (await requireSkill(ctx, owner, name))._id);
    return null;
  },
});

export const skillsApi = { list, write, restore, remove };
