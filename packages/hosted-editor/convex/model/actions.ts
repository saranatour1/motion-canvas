import {
  type EditorAction,
  addItem,
  removeItem,
  setCaptions,
  setClip,
  trimVideo,
  updateItem,
} from '@motion-canvas/editor-react/actions';
import {ConvexError, v} from 'convex/values';
import {internalMutation, mutation} from '../_generated/server';
import {requireUser} from '../lib/access';
import {actions, runAction} from '../lib/actions';

// One mutation per editor action, so Convex checks each one's arguments and
// lists them with their types. `project` names the project to change.

function actionMutation<Action extends EditorAction>(action: Action) {
  return mutation({
    args: {project: v.string(), ...action.args},
    handler: async (ctx, {project, ...args}) =>
      runAction(ctx, await requireUser(ctx), project, action, args),
  });
}

const add = actionMutation(addItem);
const update = actionMutation(updateItem);
const remove = actionMutation(removeItem);
const clip = actionMutation(setClip);
const trim = actionMutation(trimVideo);
const captions = actionMutation(setCaptions);

/**
 * `item.add`, `item.update`, `item.remove`, `clip.set`, `video.trim` and
 * `captions.set`.
 */
export const actionsApi = {add, update, remove, clip, trim, captions};

/**
 * Runs any action by name for a user that an agent acts for. The caller
 * checks the arguments, as an MCP tool does with the action's validators.
 */
export const runForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    name: v.string(),
    args: v.any(),
  },
  handler: async (ctx, {userId, project, name, args}) => {
    const action = actions.get(name);
    if (!action) throw new ConvexError(`There is no action named ${name}.`);
    return runAction(ctx, userId, project, action, args);
  },
});
