import type { Doc, Id } from '../_generated/dataModel';
import { internal } from '../_generated/api';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { MAX_KEPT_CHANGES, MAX_SNAPSHOT_PARTS } from './limits';

type Item = { id: string };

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
  return rows.length === 0 ? null : (rows.flatMap(row => row.items) as Item[]);
}

export async function legacyItemsAt(
  ctx: QueryCtx,
  change: Doc<'changes'>,
): Promise<Item[] | null> {
  const snapshot = await readSnapshot(ctx, change.project, change.rev);
  if (snapshot) return snapshot;
  const details = change.detailsId
    ? await ctx.db.get('changeDetails', change.detailsId)
    : null;
  return (details?.document?.items as Item[] | undefined) ?? null;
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
