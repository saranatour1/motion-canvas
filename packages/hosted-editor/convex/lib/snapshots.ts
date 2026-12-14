import type { Doc, Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import {
  MAX_KEPT_CHANGES,
  MAX_PROJECT_ITEMS,
  MAX_SNAPSHOT_PARTS,
  SNAPSHOT_PART_LENGTH,
} from './limits';

type Item = { id: string };

export function splitParts(items: readonly unknown[]) {
  const parts: unknown[][] = [];
  let part: unknown[] = [];
  let length = 0;
  for (const item of items) {
    const size = JSON.stringify(item).length;
    if (
      part.length > 0 &&
      (length + size > SNAPSHOT_PART_LENGTH || part.length >= MAX_PROJECT_ITEMS)
    ) {
      parts.push(part);
      part = [];
      length = 0;
    }
    part.push(item);
    length += size;
  }
  if (part.length > 0) parts.push(part);
  return parts;
}

export async function readSnapshot(
  ctx: QueryCtx,
  project: Id<'projects'>,
  rev: number,
) {
  const rows = await ctx.db
    .query('snapshots')
    .withIndex('by_project_rev_part', q =>
      q.eq('project', project).eq('rev', rev),
    )
    .take(MAX_SNAPSHOT_PARTS);
  if (rows.length === 0) return null;
  return {
    items: rows.flatMap(row => row.items) as Item[],
    parts: rows.map(row => row._id),
  };
}

export async function insertSnapshot(
  ctx: MutationCtx,
  project: Id<'projects'>,
  rev: number,
  items: readonly unknown[],
) {
  const parts = splitParts(items);
  if (parts.length === 0) parts.push([]);
  for (const [part, chunk] of parts.entries()) {
    await ctx.db.insert('snapshots', { project, rev, part, items: chunk });
  }
}

export async function isCheckpoint(
  ctx: QueryCtx,
  project: Id<'projects'>,
  rev: number,
) {
  const rows = await ctx.db
    .query('changes')
    .withIndex('by_project_rev', q => q.eq('project', project).eq('rev', rev))
    .take(MAX_KEPT_CHANGES);
  return rows.some(row => row.checkpoint !== undefined);
}

export function dropSnapshot(
  ctx: MutationCtx,
  project: Id<'projects'>,
  rev: number,
) {
  return ctx.scheduler.runAfter(0, internal.model.projects.dropSnapshot, {
    project,
    rev,
  });
}

/**
 * Makes the snapshot at `rev` the project's latest, and drops the one before
 * it unless a checkpoint keeps it.
 */
export async function takeSnapshot(
  ctx: MutationCtx,
  project: Doc<'projects'>,
  rev: number,
  items: readonly unknown[],
) {
  if (project.snapshotRev === rev) return;
  await insertSnapshot(ctx, project._id, rev, items);
  await ctx.db.patch('projects', project._id, {
    snapshotRev: rev,
    document: undefined,
    documentId: undefined,
  });
  if (project.documentId) {
    await ctx.db.delete('documents', project.documentId);
  }
  const previous = project.snapshotRev;
  if (
    previous !== undefined &&
    !(await isCheckpoint(ctx, project._id, previous))
  ) {
    await dropSnapshot(ctx, project._id, previous);
  }
}

/** Lets go of a checkpoint's snapshot, once nothing else keeps it. */
export async function releaseSnapshot(
  ctx: MutationCtx,
  project: Id<'projects'>,
  rev: number,
) {
  const row = await ctx.db.get('projects', project);
  if (row?.snapshotRev === rev) return;
  if (await isCheckpoint(ctx, project, rev)) return;
  await dropSnapshot(ctx, project, rev);
}
