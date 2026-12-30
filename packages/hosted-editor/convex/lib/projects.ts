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
import {
  EDITOR,
  type Via,
  changesSince,
  recordChange,
  withDetails,
} from './changes';
import {
  dropSnapshot,
  insertSnapshot,
  readSnapshot,
  takeSnapshot,
} from './snapshots';
import {
  MAX_ITEM_LENGTH,
  MAX_KEPT_CHANGES,
  MAX_MEMBERS,
  MAX_PROJECT_ITEMS,
  MAX_PROJECT_LENGTH,
  SNAPSHOT_CHANGES_LENGTH,
  SNAPSHOT_EVERY,
} from './limits';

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

const emptyDocument = (): ProjectDocument => ({
  schemaVersion: PROJECT_SCHEMA_VERSION,
  items: [],
});

/**
 * A project's document: its latest snapshot with the changes since applied,
 * and how many changes, of what length, those were.
 */
async function stateOf(ctx: QueryCtx, project: Doc<'projects'> | null) {
  if (!project || project.snapshotRev === undefined) {
    return { document: emptyDocument(), changes: 0, length: 0 };
  }
  const [snapshot, rows] = await Promise.all([
    readSnapshot(ctx, project._id, project.snapshotRev),
    changesSince(ctx, project._id, project.snapshotRev).take(MAX_KEPT_CHANGES),
  ]);
  const detailed = await Promise.all(
    rows
      .filter(row => row.checkpoint === undefined)
      .map(row => withDetails(ctx, row)),
  );
  let items = snapshot?.items ?? [];
  let changes = 0;
  let length = 0;
  for (const { rev, operations } of detailed) {
    if (!operations) {
      throw new ConvexError(`Change ${rev} of this project is missing.`);
    }
    items = applyOperations(items, operations as ItemOperation<Item>[]);
    changes += 1;
    length += JSON.stringify(operations).length;
  }
  return {
    document: { schemaVersion: PROJECT_SCHEMA_VERSION, items },
    changes,
    length,
  };
}

export async function documentOf(
  ctx: QueryCtx,
  project: Doc<'projects'> | null,
): Promise<ProjectDocument> {
  return (await stateOf(ctx, project)).document;
}

type ProjectFields = Omit<WithoutSystemFields<Doc<'projects'>>, 'snapshotRev'>;

export async function insertProject(
  ctx: MutationCtx,
  fields: ProjectFields,
  document: ProjectDocument,
) {
  const rev = fields.rev ?? 0;
  const id = await ctx.db.insert('projects', { ...fields, snapshotRev: rev });
  await insertSnapshot(ctx, id, rev, document.items);
  return id;
}

/** Forgets who is here and their cursors on a project: everyone's, or one person's. */
export async function forgetPeople(
  ctx: MutationCtx,
  project: Id<'projects'>,
  user?: Id<'users'>,
) {
  for (const table of ['presence', 'cursors'] as const) {
    const rows = await ctx.db
      .query(table)
      .withIndex('by_project_user', q => q.eq('project', project))
      .take(MAX_MEMBERS + 1);
    for (const row of rows) {
      if (user === undefined || row.user === user) {
        await ctx.db.delete(table, row._id);
      }
    }
  }
}

export async function deleteProject(
  ctx: MutationCtx,
  project: Doc<'projects'>,
) {
  if (project.snapshotRev !== undefined) {
    await dropSnapshot(ctx, project._id, project.snapshotRev);
  }
  const members = await ctx.db
    .query('members')
    .withIndex('by_project_user', q => q.eq('project', project._id))
    .take(MAX_MEMBERS);
  for (const member of members) await ctx.db.delete('members', member._id);
  await forgetPeople(ctx, project._id);
  await ctx.db.delete('projects', project._id);
}

/**
 * Applies operations to a document. Refuses ones that would leave it
 * unreadable or too large, and documents from a newer editor.
 */
type InlineItem = Item & { values?: Record<string, unknown> };

function refuseInlineFiles(item: InlineItem, old?: InlineItem) {
  for (const [key, value] of Object.entries(item.values ?? {})) {
    if (
      typeof value === 'string' &&
      value.startsWith('data:') &&
      old?.values?.[key] !== value
    ) {
      throw new ConvexError(
        `Item ${item.id} has a file written into \`${key}\`. Add the file with add_media and use the src it returns.`,
      );
    }
  }
}

export function applyToDocument(
  document: ProjectDocument,
  operations: Infer<typeof vItemOperation>[],
): ProjectDocument {
  if (document.schemaVersion > PROJECT_SCHEMA_VERSION) {
    throw new ConvexError(
      'This project was saved by a newer editor. Reload to update.',
    );
  }
  const before = new Map(
    (document.items as Item[]).map(item => [item.id, item as InlineItem]),
  );
  for (const operation of operations) {
    if (operation.op !== 'put') continue;
    if (typeof operation.item?.id !== 'string') {
      throw new ConvexError('Every item needs a string id.');
    }
    refuseInlineFiles(operation.item, before.get(operation.item.id));
    if (JSON.stringify(operation.item).length > MAX_ITEM_LENGTH) {
      throw new ConvexError(
        `Item ${operation.item.id} is too large to save. Split it into smaller items.`,
      );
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
  person: Id<'users'> = owner,
) {
  const project = await findProject(ctx, owner, name);
  const state = await stateOf(ctx, project);
  const items = state.document.items as Item[];
  const document = applyToDocument(state.document, operations);
  if (project && diffItems(items, document.items as Item[]).length === 0) {
    return { rev: project.rev ?? 0 };
  }
  const rev = (project?.rev ?? 0) + 1;
  const updatedAt = Date.now();
  if (project) await ctx.db.patch('projects', project._id, { rev, updatedAt });
  const id =
    project?._id ??
    (await insertProject(
      ctx,
      { owner, name: await newProjectName(ctx, owner, name), rev, updatedAt },
      document,
    ));
  const kept = await recordChange(ctx, {
    project: id,
    rev,
    by,
    via,
    person,
    items,
    operations,
  });
  if (
    project &&
    (!kept ||
      project.snapshotRev === undefined ||
      state.changes + 1 >= SNAPSHOT_EVERY ||
      state.length + JSON.stringify(operations).length >=
        SNAPSHOT_CHANGES_LENGTH)
  ) {
    await takeSnapshot(ctx, project, rev, document.items);
  }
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
 * A free name for a project kept under another, such as a clip or a version,
 * from its parent's name and its title, such as `Talk / Hook`, numbered
 * when that is taken.
 */
export async function childName(
  ctx: QueryCtx,
  owner: Id<'users'>,
  parent: string,
  title: string,
) {
  const base = `${parent} / ${title.replaceAll('~', '-')}`;
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : ` (${n})`;
    const name =
      base.slice(0, MAX_PROJECT_NAME - suffix.length).trimEnd() + suffix;
    if (!(await findProject(ctx, owner, name))) return name;
  }
}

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
  let document = emptyDocument();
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
