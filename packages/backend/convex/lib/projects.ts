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
import { dropSnapshot, isCheckpoint, readSnapshot } from './snapshots';
import { dropItems, itemRows, writeItems } from './items';
import {
  MAX_ITEM_LENGTH,
  MAX_KEPT_CHANGES,
  MAX_MEMBERS,
  MAX_PROJECT_ITEMS,
  MAX_PROJECT_LENGTH,
  UPDATED_AT_STEP,
} from './limits';

export const PROJECT_SCHEMA_VERSION = 1;

export const PROJECT_SCENES = ['example'];

export const vProjectDocument = v.object({
  schemaVersion: v.number(),
  items: v.array(v.any()),
});

export type ProjectDocument = Infer<typeof vProjectDocument>;

export const vItemOperation = v.union(
  v.object({ op: v.literal('put'), item: v.any(), index: v.number() }),
  v.object({ op: v.literal('remove'), id: v.string() }),
);

type Item = { id: string };

const emptyDocument = (): ProjectDocument => ({
  schemaVersion: PROJECT_SCHEMA_VERSION,
  items: [],
});

async function legacyItems(ctx: QueryCtx, project: Doc<'projects'>) {
  const rev = project.snapshotRev!;
  const [snapshot, rows] = await Promise.all([
    readSnapshot(ctx, project._id, rev),
    changesSince(ctx, project._id, rev).take(MAX_KEPT_CHANGES),
  ]);
  let items = snapshot ?? [];
  for (const row of rows) {
    if (row.checkpoint !== undefined) continue;
    const { operations } = await withDetails(ctx, row);
    if (!operations) {
      throw new ConvexError(`Change ${row.rev} of this project is missing.`);
    }
    items = applyOperations(items, operations as ItemOperation<Item>[]);
  }
  return items;
}

async function itemsOf(ctx: QueryCtx, project: Doc<'projects'> | null) {
  if (!project) return [];
  if (project.snapshotRev !== undefined) return legacyItems(ctx, project);
  return (await itemRows(ctx, project._id)).map(row => row.item as Item);
}

export async function documentOf(
  ctx: QueryCtx,
  project: Doc<'projects'> | null,
): Promise<ProjectDocument> {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    items: await itemsOf(ctx, project),
  };
}

type ProjectFields = Omit<WithoutSystemFields<Doc<'projects'>>, 'snapshotRev'>;

export async function insertProject(
  ctx: MutationCtx,
  fields: ProjectFields,
  document: ProjectDocument,
) {
  const id = await ctx.db.insert('projects', fields);
  await writeItems(ctx, id, [], document.items);
  return id;
}

export async function moveToItems(ctx: MutationCtx, project: Doc<'projects'>) {
  const rev = project.snapshotRev;
  if (rev === undefined) return project;
  const items = await legacyItems(ctx, project);
  await writeItems(ctx, project._id, await itemRows(ctx, project._id), items);
  await ctx.db.patch('projects', project._id, { snapshotRev: undefined });
  if (!(await isCheckpoint(ctx, project._id, rev))) {
    await dropSnapshot(ctx, project._id, rev);
  }
  const markers = await ctx.db
    .query('changes')
    .withIndex('by_project_checkpoint', q =>
      q.eq('project', project._id).gte('checkpoint', ''),
    )
    .take(MAX_KEPT_CHANGES);
  for (const marker of markers) {
    await ctx.scheduler.runAfter(0, internal.model.checkpoints.save, {
      change: marker._id,
    });
  }
  return { ...project, snapshotRev: undefined };
}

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
  await dropItems(ctx, project._id);
  const members = await ctx.db
    .query('members')
    .withIndex('by_project_user', q => q.eq('project', project._id))
    .take(MAX_MEMBERS);
  for (const member of members) await ctx.db.delete('members', member._id);
  await forgetPeople(ctx, project._id);
  await ctx.db.delete('projects', project._id);
}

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

export function findProject(ctx: QueryCtx, owner: Id<'users'>, name: string) {
  return ctx.db
    .query('projects')
    .withIndex('by_owner_name', q => q.eq('owner', owner).eq('name', name))
    .unique();
}

export async function revOf(ctx: QueryCtx, project: Doc<'projects'>) {
  const last = await ctx.db
    .query('changes')
    .withIndex('by_project_rev', q => q.eq('project', project._id))
    .order('desc')
    .first();
  return Math.max(last?.rev ?? 0, project.rev ?? 0);
}

export async function loadProject(
  ctx: QueryCtx,
  owner: Id<'users'>,
  name: string,
) {
  const project = await findProject(ctx, owner, name);
  if (!project) return null;
  return {
    document: await documentOf(ctx, project),
    rev: await revOf(ctx, project),
    ...(project.size ? { size: project.size } : {}),
  };
}

const MIN_VIDEO_SIDE = 16;
const MAX_VIDEO_SIDE = 7680;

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

export async function applyToProject(
  ctx: MutationCtx,
  owner: Id<'users'>,
  name: string,
  operations: Infer<typeof vItemOperation>[],
  by: string = EDITOR,
  via?: Via,
  person: Id<'users'> = owner,
) {
  const found = await findProject(ctx, owner, name);
  const project = found && (await moveToItems(ctx, found));
  const rows = project ? await itemRows(ctx, project._id) : [];
  const items = rows.map(row => row.item as Item);
  const document = applyToDocument(
    { schemaVersion: PROJECT_SCHEMA_VERSION, items },
    operations,
  );
  const diff = diffItems(items, document.items as Item[]);
  const current = project ? await revOf(ctx, project) : 0;
  if (project && diff.length === 0) return { rev: current };
  const rev = current + 1;
  const updatedAt = Date.now();
  if (project && updatedAt - project.updatedAt >= UPDATED_AT_STEP) {
    await ctx.db.patch('projects', project._id, { updatedAt });
  }
  const id =
    project?._id ??
    (await insertProject(
      ctx,
      { owner, name: await newProjectName(ctx, owner, name), rev, updatedAt },
      document,
    ));
  if (project) {
    const changed = new Set(
      diff.map(operation =>
        operation.op === 'put' ? operation.item.id : operation.id,
      ),
    );
    await writeItems(ctx, project._id, rows, document.items, changed);
  }
  await recordChange(ctx, {
    project: id,
    rev,
    by,
    via,
    person,
    items,
    operations,
  });
  return { rev };
}

export async function purgeProject(ctx: MutationCtx, project: Doc<'projects'>) {
  await deleteProject(ctx, project);
  await ctx.scheduler.runAfter(0, internal.model.projects.purgeHistory, {
    project: project._id,
    owner: project.owner,
    name: project.name,
    before: Date.now(),
  });
}

export const MAX_PROJECT_NAME = 80;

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
