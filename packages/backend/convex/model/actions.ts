import { ConvexError, type PropertyValidators, v } from 'convex/values';
import { internalMutation, mutation } from '../_generated/server';
import { keepClaimed, openShard } from '../lib/shards';
import { requireUser } from '../lib/access';
import { vVia } from '../lib/changes';
import { type ServedAction, actions, runAction, served } from '../lib/actions';

function actionMutation<Args extends PropertyValidators>({
  action,
  args: validators,
}: ServedAction<Args>) {
  return mutation({
    args: { project: v.string(), ...validators },
    returns: v.object({ rev: v.number() }),
    handler: async (ctx, { project, ...args }) => {
      const { rev } = await runAction(
        ctx,
        await requireUser(ctx),
        project,
        action,
        args,
      );
      return { rev };
    },
  });
}

const add = actionMutation(served.addItem);
const update = actionMutation(served.updateItem);
const remove = actionMutation(served.removeItem);
const clip = actionMutation(served.setClip);
const trim = actionMutation(served.trimVideo);
const captions = actionMutation(served.setCaptions);
const keyframes = actionMutation(served.setKeyframes);
const unkey = actionMutation(served.removeKeyframes);
const animate = actionMutation(served.animate);

export const actionsApi = {
  add,
  update,
  remove,
  clip,
  trim,
  captions,
  keyframes,
  unkey,
  animate,
};

export const runForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    name: v.string(),
    args: v.any(),
    by: v.optional(v.string()),
    shard: v.optional(v.id('shards')),
    via: v.optional(vVia),
  },
  handler: async (ctx, { userId, project, name, args, by, shard, via }) => {
    const action = actions.get(name);
    if (!action) throw new ConvexError(`There is no action named ${name}.`);
    const scope = shard && (await openShard(ctx, userId, project, shard));
    if (shard) await keepClaimed(ctx, shard);
    return runAction(
      ctx,
      userId,
      project,
      action,
      args,
      by ?? scope?.claimedBy,
      scope || undefined,
      via,
    );
  },
});
