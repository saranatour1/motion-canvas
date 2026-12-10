import {
  type EditorAction,
  builtinActions,
} from '@motion-canvas/editor-react/actions';
import {diffItems} from '@motion-canvas/editor-react/operations';
import {ConvexError} from 'convex/values';
import type {Id} from '../_generated/dataModel';
import type {MutationCtx} from '../_generated/server';
import {applyToProject, findProject, readDocument} from './projects';

// The editor's actions, run on a stored project. The same code runs when a
// person clicks in the editor.

/** The frame rate actions assume when they aren't given one. */
const DEFAULT_FPS = 60;

/** Every action the backend can run, by name. */
export const actions = new Map<string, EditorAction>(
  builtinActions.map(action => [action.name, action]),
);

/** Runs an action on a user's project and returns the new revision. */
export async function runAction(
  ctx: MutationCtx,
  owner: Id<'users'>,
  project: string,
  action: EditorAction,
  args: Record<string, unknown>,
) {
  const stored = await findProject(ctx, owner, project);
  const items = readDocument(stored?.document).items;
  let next;
  try {
    next = action.apply(items, args, {
      newId: () => crypto.randomUUID(),
      fps: DEFAULT_FPS,
    });
  } catch (error) {
    throw new ConvexError(
      error instanceof Error ? error.message : String(error),
    );
  }
  return applyToProject(ctx, owner, project, diffItems(items, next));
}
