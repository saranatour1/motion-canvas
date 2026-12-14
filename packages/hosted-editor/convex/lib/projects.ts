import {
  type ItemOperation,
  applyOperations,
  diffItems,
} from '@motion-canvas/editor-react/operations';
import { ConvexError, type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import type { WithoutSystemFields } from 'convex/server';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { EDITOR, type Via, recordChange } from './changes';
import { MAX_PROJECT_ITEMS, MAX_PROJECT_LENGTH } from './limits';

// The project document and the operations that change it. The operations are
// the editor's own (`@motion-canvas/editor-react/operations`), so a change
// made here means the same as one made in the browser.

/** The version of the document this backend writes. Keep it in step with the editor. */
export const PROJECT_SCHEMA_VERSION = 1;

/**
 * The scenes every hosted project has, as `project/src/project.ts` lists
 * them. Items can only be added to these, or to a scene items already use.
 */
export const PROJECT_SCENES = ['example'];

/**
 * The document as stored. Items are the editor's to shape: this backend
 * only relies on each having a string `id`.
 */
export const vProjectDocument = v.object({
  schemaVersion: v.number(),
  items: v.array(v.any()),
});

export type ProjectDocument = Infer<typeof vProjectDocument>;

/** One change to the items: the editor's `ItemOperation`. */
export const vItemOperation = v.union(
  v.object({ op: v.literal('put'), item: v.any(), index: v.number() }),
  v.object({ op: v.literal('remove'), id: v.string() }),
);

type Item = { id: string };

/** Reads a stored document, including one saved as JSON text. */
export function readDocument(
  stored: string | ProjectDocument | undefined,
): ProjectDocument {
  if (stored === undefined) {
    return { schemaVersion: PROJECT_SCHEMA_VERSION, items: [] };
  }
  if (typeof stored !== 'string') return stored;
  const parsed: unknown = JSON.parse(stored);
  // Before version 1, the editor kept a bare list of items.
  if (Array.isArray(parsed)) {
    return { schemaVersion: PROJECT_SCHEMA_VERSION, items: parsed };
  }
  return parsed as ProjectDocument;
}

export async function documentOf(
  ctx: QueryCtx,
  project: Doc<'projects'> | null,
): Promise<ProjectDocument> {
  const row = project?.documentId
    ? await ctx.db.get('documents', project.documentId)
    : null;
  return row?.document ?? readDocument(project?.document);
}

async function saveDocument(
  ctx: MutationCtx,
  project: Doc<'projects'>,
  document: ProjectDocument,
) {
  if (project.documentId) {
    await ctx.db.replace('documents', project.documentId, { document });
    return {};
  }
  const documentId = await ctx.db.insert('documents', { document });
  return { documentId, document: undefined };
}

type ProjectFields = Omit<
  WithoutSystemFields<Doc<'projects'>>,
  'document' | 'documentId'
>;

export async function insertProject(
  ctx: MutationCtx,
  fields: ProjectFields,
  document: ProjectDocument,
) {
  const documentId = await ctx.db.insert('documents', { document });
  return ctx.db.insert('projects', { ...fields, documentId });
}

export async function deleteProject(
  ctx: MutationCtx,
  project: Doc<'projects'>,
) {
  if (project.documentId) {
    await ctx.db.delete('documents', project.documentId);
  }
  await ctx.db.delete('projects', project._id);
}

export async function moveDocument(ctx: MutationCtx, project: Doc<'projects'>) {
  if (project.document === undefined) return;
  const document = await documentOf(ctx, project);
  await ctx.db.patch(
    'projects',
    project._id,
    await saveDocument(ctx, project, document),
  );
}

/**
 * Applies operations to a document. Refuses ones that would leave it
 * unreadable or too large, and documents from a newer editor.
 */
export function applyToDocument(
  document: ProjectDocument,
  operations: Infer<typeof vItemOperation>[],
): ProjectDocument {
  if (document.schemaVersion > PROJECT_SCHEMA_VERSION) {
    throw new ConvexError(
      'This project was saved by a newer editor. Reload to update.',
    );
  }
  for (const operation of operations) {
    if (operation.op === 'put' && typeof operation.item?.id !== 'string') {
      throw new ConvexError('Every item needs a string id.');
    }
  }
  const items = applyOperations(
    document.items as Item[],
    operations as ItemOperation<Item>[],
  );
  const next = { schemaVersion: PROJECT_SCHEMA_VERSION, items };
  if (items.length > MAX_PROJECT_ITEMS) {
    throw new ConvexError(
      `A project can have at most ${MAX_PROJECT_ITEMS} items.`,
    );
  }
  if (JSON.stringify(next).length > MAX_PROJECT_LENGTH) {
    throw new ConvexError('The project is too large to save.');
  }
  return next;
}

/** A user's project by name, or `null`. */
export function findProject(ctx: QueryCtx, owner: Id<'users'>, name: string) {
  return ctx.db
    .query('projects')
    .withIndex('by_owner_name', q => q.eq('owner', owner).eq('name', name))
    .unique();
}

/** A user's project and its revision, or `null`. */
export async function loadProject(
  ctx: QueryCtx,
  owner: Id<'users'>,
  name: string,
) {
  const project = await findProject(ctx, owner, name);
  if (!project) return null;
  return {
    document: await documentOf(ctx, project),
    rev: project.rev ?? 0,
    ...(project.size ? { size: project.size } : {}),
  };
}

/** The smallest and largest side a video can have, in pixels. */
const MIN_VIDEO_SIDE = 16;
const MAX_VIDEO_SIDE = 7680;

/**
 * Saves the video's size with a user's project, making the project when it
 * doesn't exist yet. Sides are rounded to even numbers, as encoders need.
 */
export async function setProjectSize(
  ctx: MutationCtx,
  owner: Id<'users'>,
  name: string,
  size: { width: number; height: number },
) {
  const side = (value: number) => {
    if (!Number.isFinite(value)) {
      throw new ConvexError('The width and height must be numbers.');
    }
    return Math.min(
      Math.max(Math.round(value / 2) * 2, MIN_VIDEO_SIDE),
      MAX_VIDEO_SIDE,
    );
  };
  const fitted = { width: side(size.width), height: side(size.height) };
  let project = await findProject(ctx, owner, name);
  if (!project) {
    await createProject(ctx, owner, name);
    project = await findProject(ctx, owner, name);
  }
  if (!project) throw new ConvexError(`There is no project named ${name}.`);
  await ctx.db.patch('projects', project._id, {
    size: fitted,
    updatedAt: Date.now(),
  });
  return fitted;
}

/**
 * Applies operations to a user's project, making it when it doesn't exist,
 * and returns the new revision. The change goes into the project's history
 * as made `by` the editor or an agent.
 */
export async function applyToProject(
  ctx: MutationCtx,
  owner: Id<'users'>,
  name: string,
  operations: Infer<typeof vItemOperation>[],
  by: string = EDITOR,
  via?: Via,
) {
  const project = await findProject(ctx, owner, name);
  const current = await documentOf(ctx, project);
  const items = current.items as Item[];
  const document = applyToDocument(current, operations);
  if (project && diffItems(items, document.items as Item[]).length === 0) {
    return { rev: project.rev ?? 0 };
  }
  const rev = (project?.rev ?? 0) + 1;
  const updatedAt = Date.now();
  if (project) {
    await ctx.db.patch('projects', project._id, {
      ...(await saveDocument(ctx, project, document)),
      rev,
      updatedAt,
    });
  }
  const id =
    project?._id ??
    (await insertProject(
      ctx,
      { owner, name: await newProjectName(ctx, owner, name), rev, updatedAt },
      document,
    ));
  await recordChange(ctx, { project: id, rev, by, via, items, operations });
  return { rev };
}

/** Deletes a project for good, with its history and the clips cut from it. */
export async function purgeProject(ctx: MutationCtx, project: Doc<'projects'>) {
  await deleteProject(ctx, project);
  await ctx.scheduler.runAfter(0, internal.model.projects.purgeHistory, {
    project: project._id,
    owner: project.owner,
    name: project.name,
    before: Date.now(),
  });
}

/** The longest name a project can have. */
export const MAX_PROJECT_NAME = 80;

/**
 * A name for a new project, trimmed. Refuses a name that is taken, blank,
 * too long or has a `~`, which drafts' names use.
 */
export async function newProjectName(
  ctx: QueryCtx,
  owner: Id<'users'>,
  rawName: string,
) {
  const name = rawName.trim();
  if (!name) throw new ConvexError('Give the project a name.');
  if (name.length > MAX_PROJECT_NAME) {
    throw new ConvexError(
      `Project names can be at most ${MAX_PROJECT_NAME} characters.`,
    );
  }
  if (name.includes('~')) {
    throw new ConvexError("Project names can't have a ~ in them.");
  }
  const taken = await findProject(ctx, owner, name);
  if (taken?.deletedAt !== undefined) {
    throw new ConvexError(`A project named ${name} is in Recently deleted.`);
  }
  if (taken) {
    throw new ConvexError(`There is already a project named ${name}.`);
  }
  return name;
}

/**
 * Starts an empty project, or a copy of the project named `from`, and
 * returns its name. Refuses a name that is taken, blank, too long or has a
 * `~`, which drafts' names use.
 */
export async function createProject(
  ctx: MutationCtx,
  owner: Id<'users'>,
  rawName: string,
  from?: string,
) {
  const name = await newProjectName(ctx, owner, rawName);
  let document = readDocument(undefined);
  if (from !== undefined) {
    const source = await findProject(ctx, owner, from);
    if (!source) throw new ConvexError(`There is no project named ${from}.`);
    document = await documentOf(ctx, source);
  }
  await insertProject(
    ctx,
    { owner, name, rev: 0, updatedAt: Date.now() },
    document,
  );
  return name;
}
