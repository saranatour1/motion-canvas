import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { type QueryCtx, mutation, query } from '../_generated/server';
import { asRef, requireProject as projectAccess } from '../lib/access';
import { vPoster } from '../lib/clips';
import { MAX_CLIPS, MAX_POSTER_LENGTH, MAX_VERSIONS } from '../lib/limits';
import {
  childName,
  documentOf,
  findProject,
  insertProject,
  purgeProject,
} from '../lib/projects';

// Versions: copies of a video the person keeps in the same project, such as
// a shorter cut or one with a new recording. Each is a project of its own
// under the original (`projects.clipOf` with `projects.version`), shown as a
// tab in the editor and as a tile in the media library.

/** The longest a version's title can be. */
const MAX_TITLE = 80;

const FIRST_TITLE = 'Version';

async function requireOwn(ctx: QueryCtx, owner: Id<'users'>, name: string) {
  const project = await findProject(ctx, owner, name);
  if (!project || project.draftOf || project.suggestion) {
    throw new ConvexError(`There is no project named ${name}.`);
  }
  return project;
}

async function requireVersion(ctx: QueryCtx, owner: Id<'users'>, name: string) {
  const project = await requireOwn(ctx, owner, name);
  if (!project.version) throw new ConvexError(`${name} isn't a version.`);
  return project;
}

/** The original a project belongs to: its parent for a version, else itself. */
async function originalOf(ctx: QueryCtx, project: Doc<'projects'>) {
  if (!project.version || !project.clipOf) return project;
  const parent = await ctx.db.get('projects', project.clipOf);
  if (!parent) throw new ConvexError(`${project.name} has no original.`);
  return parent;
}

/** An original's versions, oldest first. */
async function versionsOf(ctx: QueryCtx, original: Doc<'projects'>) {
  const children = await ctx.db
    .query('projects')
    .withIndex('by_clip_of', q => q.eq('clipOf', original._id))
    .take(MAX_CLIPS + MAX_VERSIONS);
  return children
    .filter(child => child.version)
    .sort((a, b) => a.version!.at - b.version!.at);
}

const view = (ref: string, project: Doc<'projects'>, title: string) => ({
  project: asRef(ref, project.owner, project.name),
  title,
  updatedAt: project.updatedAt,
  ...(project.poster ? { poster: project.poster } : {}),
});

const vVersionView = v.object({
  project: v.string(),
  title: v.string(),
  updatedAt: v.number(),
  poster: v.optional(vPoster),
});

/**
 * The original and every version of the video a project belongs to, for the
 * editor's tabs and media library. `null` for a project that doesn't exist
 * yet, a draft or a suggested clip.
 */
const forProject = query({
  args: { project: v.string() },
  returns: v.union(
    v.null(),
    v.object({ original: vVersionView, versions: v.array(vVersionView) }),
  ),
  handler: async (ctx, { project: ref }) => {
    const { owner, name } = await projectAccess(ctx, ref, 'view');
    const project = await findProject(ctx, owner, name);
    if (!project || project.draftOf || project.suggestion) return null;
    const original = await originalOf(ctx, project);
    return {
      original: view(ref, original, 'Original'),
      versions: (await versionsOf(ctx, original)).map(version =>
        view(ref, version, version.version!.title),
      ),
    };
  },
});

/** The first `Version n` title no version of the original has. */
function freeTitle(versions: Doc<'projects'>[]) {
  const taken = new Set(versions.map(version => version.version!.title));
  for (let n = 2; ; n++) {
    const title = `${FIRST_TITLE} ${n}`;
    if (!taken.has(title)) return title;
  }
}

/**
 * Copies a project, the original or one of its versions, into a new version
 * of the original, and returns its name.
 */
const create = mutation({
  args: { project: v.string() },
  returns: v.string(),
  handler: async (ctx, { project: ref }) => {
    const { owner, name } = await projectAccess(ctx, ref, 'edit');
    const source = await requireOwn(ctx, owner, name);
    const original = await originalOf(ctx, source);
    const versions = await versionsOf(ctx, original);
    if (versions.length >= MAX_VERSIONS) {
      throw new ConvexError(
        `${original.name} has ${MAX_VERSIONS} versions, the most it can have. Delete one first.`,
      );
    }
    const title = freeTitle(versions);
    const copy = await childName(ctx, owner, original.name, title);
    const now = Date.now();
    await insertProject(
      ctx,
      {
        owner,
        name: copy,
        rev: 0,
        updatedAt: now,
        clipOf: original._id,
        baseRev: source.rev ?? 0,
        version: { title, at: now },
        ...(source.size ? { size: source.size } : {}),
        ...(source.poster ? { poster: source.poster } : {}),
      },
      await documentOf(ctx, source),
    );
    return asRef(ref, owner, copy);
  },
});

/** Gives a version a new title. Its project name stays the same. */
const rename = mutation({
  args: { project: v.string(), title: v.string() },
  returns: v.null(),
  handler: async (ctx, { project: ref, title: rawTitle }) => {
    const { owner, name } = await projectAccess(ctx, ref, 'edit');
    const version = await requireVersion(ctx, owner, name);
    const title = rawTitle.trim();
    if (!title) throw new ConvexError('Give the version a title.');
    if (title.length > MAX_TITLE) {
      throw new ConvexError(
        `Version titles can be at most ${MAX_TITLE} characters.`,
      );
    }
    await ctx.db.patch('projects', version._id, {
      version: { ...version.version!, title },
    });
    return null;
  },
});

/** Deletes a version and its history. The original is left as it is. */
const remove = mutation({
  args: { project: v.string() },
  returns: v.null(),
  handler: async (ctx, { project: ref }) => {
    const { owner, name } = await projectAccess(ctx, ref, 'edit');
    await purgeProject(ctx, await requireVersion(ctx, owner, name));
    return null;
  },
});

/** Keeps the first video or picture of a project, for its tile. */
const setPoster = mutation({
  args: { project: v.string(), poster: v.optional(vPoster) },
  returns: v.null(),
  handler: async (ctx, { project: ref, poster }) => {
    const { owner, name } = await projectAccess(ctx, ref, 'edit');
    const target = await requireOwn(ctx, owner, name);
    if (poster && poster.src.length > MAX_POSTER_LENGTH) {
      throw new ConvexError(
        `A poster's link can be at most ${MAX_POSTER_LENGTH} characters.`,
      );
    }
    if (
      target.poster?.src !== poster?.src ||
      target.poster?.kind !== poster?.kind
    ) {
      await ctx.db.patch('projects', target._id, { poster });
    }
    return null;
  },
});

export const versionsApi = { forProject, create, rename, remove, setPoster };
