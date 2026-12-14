import { describe, expect, test } from 'vite-plus/test';
import { addItem, removeItem } from '@motion-canvas/editor-react/actions';
import { v } from 'convex/values';
import { api, internal } from '../_generated/api';
import { serve } from '../lib/actions';
import { setup, signIn } from './test.setup';

const items = async (as: Awaited<ReturnType<typeof signIn>>['as']) =>
  (await as.query(api.api.projects.load, { name: 'demo' }))?.document.items ??
  [];

describe('actions', () => {
  test('add, change, trim and remove items, as the editor would', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.actions.add, {
      project: 'demo',
      type: 'video',
      scene: 'example',
      id: 'clip',
      values: { src: 'https://example.com/a.mp4' },
    });
    expect(await items(alice.as)).toMatchObject([
      { id: 'clip', type: 'video', name: 'Video 1', layer: 'front' },
    ]);

    await alice.as.mutation(api.api.actions.update, {
      project: 'demo',
      id: 'clip',
      name: 'Intro',
      values: { width: 800 },
    });
    // Cut the part from 2 s to 9 s of the file, at 30 fps.
    await alice.as.mutation(api.api.actions.trim, {
      project: 'demo',
      id: 'clip',
      from: 2,
      to: 9,
      fps: 30,
    });
    expect(await items(alice.as)).toMatchObject([
      {
        name: 'Intro',
        values: { src: 'https://example.com/a.mp4', width: 800, start: 2 },
        clip: { start: 0, end: 210 },
      },
    ]);

    await alice.as.mutation(api.api.actions.clip, {
      project: 'demo',
      id: 'clip',
    });
    expect((await items(alice.as))[0].clip).toBeUndefined();

    await alice.as.mutation(api.api.actions.remove, {
      project: 'demo',
      id: 'clip',
    });
    expect(await items(alice.as)).toEqual([]);
  });

  test('explains what went wrong', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await expect(
      alice.as.mutation(api.api.actions.remove, {
        project: 'demo',
        id: 'nope',
      }),
    ).rejects.toThrow('There is no item with the id or name "nope".');
    await alice.as.mutation(api.api.actions.add, {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      id: 'box',
    });
    await expect(
      alice.as.mutation(api.api.actions.trim, {
        project: 'demo',
        id: 'box',
        from: 0,
        to: 1,
      }),
    ).rejects.toThrow("isn't a video");
  });

  test('agents run actions by name for the user they act for', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await t.mutation(internal.model.actions.runForUser, {
      userId: alice.userId,
      project: 'demo',
      name: 'item.add',
      args: { type: 'text', scene: 'example', values: { text: 'Hi' } },
    });
    expect(await items(alice.as)).toMatchObject([
      { type: 'text', values: { text: 'Hi' } },
    ]);
    await expect(
      t.mutation(internal.model.actions.runForUser, {
        userId: alice.userId,
        project: 'demo',
        name: 'item.explode',
        args: {},
      }),
    ).rejects.toThrow('There is no action named item.explode.');
  });

  test('sets captions, adding a captions item when the scene has none', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.actions.captions, {
      project: 'demo',
      scene: 'example',
      cues: [
        { start: 2, end: 3, text: ' Second ' },
        { start: 0, end: 1.5, text: 'First' },
        // Ends before it starts, so it's dropped.
        { start: 4, end: 4, text: 'Never' },
      ],
    });
    const [added] = await items(alice.as);
    expect(added).toMatchObject({ type: 'captions', scene: 'example' });
    expect(JSON.parse(String(added.values.cues))).toEqual([
      { start: 0, end: 1.5, text: 'First' },
      { start: 2, end: 3, text: 'Second' },
    ]);

    // The scene's captions item is changed, not a second one added.
    await alice.as.mutation(api.api.actions.captions, {
      project: 'demo',
      scene: 'example',
      cues: [],
    });
    const after = await items(alice.as);
    expect(after).toHaveLength(1);
    expect(after[0].values.cues).toBe('[]');

    await alice.as.mutation(api.api.actions.add, {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      id: 'box',
    });
    await expect(
      alice.as.mutation(api.api.actions.captions, {
        project: 'demo',
        id: 'box',
        cues: [],
      }),
    ).rejects.toThrow("isn't a captions item");
  });

  test('refuses anyone signed out', async () => {
    const t = setup();
    await expect(
      t.mutation(api.api.actions.remove, { project: 'demo', id: 'a' }),
    ).rejects.toThrow('Sign in first.');
  });
});

test("validators that don't match an action's arguments don't compile", () => {
  // @ts-expect-error: `scene` is missing.
  serve(addItem, { type: v.string() });
  // @ts-expect-error: `id` is a string.
  serve(removeItem, { id: v.number() });
  // @ts-expect-error: `extra` isn't an argument.
  serve(removeItem, { id: v.string(), extra: v.string() });
  expect(serve(removeItem, { id: v.string() }).action).toBe(removeItem);
});
