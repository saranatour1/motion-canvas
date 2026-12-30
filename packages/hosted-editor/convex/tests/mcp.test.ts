import { describe, expect, test } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { mcp } from '../model/mcp';
import { setup, signIn, type Test } from './test.setup';

async function keyFor(t: Test, userId: string, scopes?: string[]) {
  const { apiKey } = await t.action(internal.model.mcp.createApiKeyForUser, {
    userId,
    scopes,
  });
  return apiKey;
}

/** One MCP request, as an agent sends it. */
async function call(
  t: Test,
  key: string,
  method: string,
  params: Record<string, unknown> = {},
) {
  const response = await t.fetch('/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return { status: response.status, body: await response.json() };
}

const tool = async (
  t: Test,
  key: string,
  name: string,
  args: Record<string, unknown>,
) => (await call(t, key, 'tools/call', { name, arguments: args })).body.result;

async function answerFrame(
  t: Test,
  user: Awaited<ReturnType<typeof signIn>>,
  expected: Record<string, unknown>,
  {
    image,
    ...answer
  }: { image?: Uint8Array<ArrayBuffer>; note?: string; error?: string },
) {
  for (let tries = 0; tries < 100; tries++) {
    const pending = await user.as.query(api.api.frames.pending, {});
    if (pending.length > 0) {
      expect(pending[0]).toMatchObject(expected);
      const stored =
        image &&
        (await t.run(ctx =>
          ctx.storage.store(new Blob([image], { type: 'image/jpeg' })),
        ));
      await user.as.mutation(api.api.frames.finish, {
        id: pending[0].id,
        ...answer,
        ...(stored ? { image: stored } : {}),
      });
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('No frame was asked for.');
}

describe('mcp', () => {
  test('the tool setup has no risky gaps', () => {
    expect(mcp.lint()).toEqual([]);
  });

  test("an agent lists, reads and edits the user's project", async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);

    const names = (await call(t, key, 'tools/list')).body.result.tools.map(
      (tool: { name: string }) => tool.name,
    );
    expect(names).toEqual(
      expect.arrayContaining([
        'list_projects',
        'get_project',
        'add_item',
        'trim_video',
        'split_clip',
        'cut_range',
        'ripple_delete',
      ]),
    );

    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'video',
      scene: 'example',
      id: 'clip',
      values: { src: 'https://example.com/a.mp4' },
    });
    const trimmed = await tool(t, key, 'trim_video', {
      project: 'demo',
      id: 'clip',
      from: 1,
      to: 3,
    });
    // The edit returns the item as it is now, to check.
    expect(trimmed.structuredContent).toMatchObject({
      rev: 2,
      items: [
        { id: 'clip', values: { start: 1 }, clip: { start: 0, end: 120 } },
      ],
    });

    expect(
      (await tool(t, key, 'list_projects', {})).structuredContent.projects,
    ).toMatchObject([{ name: 'demo' }]);
    const project = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(project.items).toMatchObject([
      { id: 'clip', values: { start: 1 }, clip: { start: 0, end: 120 } },
    ]);
    // The editor sees the agent's change.
    expect(
      (await alice.as.query(api.api.projects.load, { name: 'demo' }))?.document
        .items[0].clip,
    ).toEqual({ start: 0, end: 120 });
  });

  test('an agent starts a project, empty or as a copy', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      name: 'Card',
    });

    const empty = await tool(t, key, 'create_project', { project: 'Promo' });
    expect(empty.structuredContent.project).toBe('Promo');
    const link = new URL(empty.structuredContent.url);
    expect(link.pathname).toBe('/editor');
    expect(link.searchParams.get('project')).toBe('Promo');
    const copy = await tool(t, key, 'create_project', {
      project: 'Promo v2',
      from: 'demo',
    });
    expect(copy.isError).toBeFalsy();
    const items = async (project: string) =>
      (await tool(t, key, 'get_project', { project })).structuredContent.items;
    expect(await items('Promo')).toEqual([]);
    expect(await items('Promo v2')).toMatchObject([{ name: 'Card' }]);

    const taken = await tool(t, key, 'create_project', { project: 'demo' });
    expect(taken.isError).toBe(true);
    const missing = await tool(t, key, 'create_project', {
      project: 'Other',
      from: 'nope',
    });
    expect(missing.isError).toBe(true);
  });

  test('an agent cuts a range out of a scene and closes the gap', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const add = (name: string, type: string, values = {}) =>
      tool(t, key, 'add_item', {
        project: 'demo',
        type,
        scene: 'example',
        name,
        values,
      });
    const clip = (id: string, start: number, end: number) =>
      tool(t, key, 'set_clip', { project: 'demo', id, start, end });
    await add('Background', 'rect');
    await add('Intro', 'video', { src: 'https://example.com/a.mp4', start: 2 });
    await clip('Intro', 0, 300);
    await add('Title', 'text');
    await clip('Title', 120, 180);
    await add('Lower third', 'text');
    await clip('Lower third', 150, 240);
    await add('Outro', 'text');
    await clip('Outro', 300, 360);

    const cut = await tool(t, key, 'cut_range', {
      project: 'demo',
      scene: 'example',
      from: 120,
      to: 180,
      ripple: true,
    });
    expect(cut.isError).toBeFalsy();
    expect(cut.structuredContent.removed).toHaveLength(1);
    const project = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(
      project.items.map(({ name, clip, values }: any) => ({
        name,
        clip,
        ...(values.start === undefined ? {} : { start: values.start }),
      })),
    ).toEqual([
      // Shows for the whole scene, so it isn't cut.
      { name: 'Background', clip: undefined },
      // Split around the range; the part after it plays from 1 s later.
      { name: 'Intro', clip: { start: 0, end: 120 }, start: 2 },
      { name: 'Intro (2)', clip: { start: 120, end: 240 }, start: 5 },
      // Starts inside the range: its start is cut off, then it moves back.
      { name: 'Lower third', clip: { start: 120, end: 180 } },
      { name: 'Outro', clip: { start: 240, end: 300 } },
    ]);

    // Deleting a clip with ripple_delete moves the clips after it back.
    const ripple = await tool(t, key, 'ripple_delete', {
      project: 'demo',
      items: ['Lower third'],
    });
    expect(ripple.structuredContent.items).toMatchObject([
      { name: 'Outro', clip: { start: 180, end: 240 } },
    ]);

    const backwards = await tool(t, key, 'cut_range', {
      project: 'demo',
      scene: 'example',
      from: 60,
      to: 30,
    });
    expect(backwards.isError).toBe(true);
  });

  test('an agent groups items and brings them to the front', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    for (const name of ['Logo', 'Title', 'Card']) {
      await tool(t, key, 'add_item', {
        project: 'demo',
        type: 'rect',
        scene: 'example',
        name,
      });
    }
    await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        {
          name: 'item.group',
          args: { items: ['Logo', 'Title'], name: 'Brand' },
        },
      ],
    });
    const grouped = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(
      grouped.items.filter((item: { group?: string }) => item.group),
    ).toMatchObject([
      { name: 'Logo', group: 'Brand' },
      { name: 'Title', group: 'Brand' },
    ]);
    await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        { name: 'item.arrange', args: { items: ['Brand'], to: 'front' } },
        { name: 'item.ungroup', args: { items: ['Logo'] } },
      ],
    });
    const project = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(project.items.map((item: { name: string }) => item.name)).toEqual([
      'Card',
      'Logo',
      'Title',
    ]);
    expect(project.items.some((item: { group?: string }) => item.group)).toBe(
      false,
    );
  });

  test('an agent cuts a section out of a video by splitting it twice', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'video',
      scene: 'example',
      name: 'Intro',
      values: { src: 'https://example.com/a.mp4', start: 2 },
    });
    await tool(t, key, 'set_clip', {
      project: 'demo',
      id: 'Intro',
      start: 30,
      end: 330,
    });

    const split = await tool(t, key, 'split_clip', {
      project: 'demo',
      id: 'Intro',
      frame: 90,
    });
    // The second part goes on from the same moment of the file, 1 s later.
    expect(split.structuredContent.items).toMatchObject([
      { name: 'Intro', values: { start: 2 }, clip: { start: 30, end: 90 } },
      {
        name: 'Intro (2)',
        values: { start: 3 },
        clip: { start: 90, end: 330 },
      },
    ]);
    await tool(t, key, 'split_clip', {
      project: 'demo',
      id: 'Intro (2)',
      frame: 210,
    });
    await tool(t, key, 'remove_item', { project: 'demo', id: 'Intro (2)' });
    const project = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(project.items).toMatchObject([
      { name: 'Intro', values: { start: 2 }, clip: { start: 30, end: 90 } },
      {
        name: 'Intro (3)',
        values: { start: 5 },
        clip: { start: 210, end: 330 },
      },
    ]);

    const outside = await tool(t, key, 'split_clip', {
      project: 'demo',
      id: 'Intro',
      frame: 200,
    });
    expect(outside.isError).toBe(true);
    expect(outside.content[0].text).toContain(
      "isn't inside Intro's clip, which runs from frame 30 to frame 90",
    );
  });

  test('a mistake comes back as a tool error the agent can read', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const result = await tool(t, key, 'remove_item', {
      project: 'demo',
      id: 'x',
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('no item with the id or name "x"');
  });

  test('an agent names items by the label the person gave them', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        {
          name: 'item.add',
          args: { type: 'rect', scene: 'example', id: 'r1' },
        },
        { name: 'item.update', args: { id: 'r1', name: 'Logo' } },
        // A later step finds the item by the name an earlier one gave it.
        { name: 'item.update', args: { id: 'logo', values: { x: 50 } } },
      ],
    });
    const animated = await tool(t, key, 'animate', {
      project: 'demo',
      ids: ['Logo'],
      preset: 'bounce',
      start: 1,
    });
    expect(animated.isError).toBeFalsy();
    const keyframes = await tool(t, key, 'get_keyframes', {
      project: 'demo',
      id: ' LOGO ',
    });
    expect(keyframes.structuredContent.keyframes.length).toBeGreaterThan(0);
    const project = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(project.items).toMatchObject([
      { id: 'r1', name: 'Logo', values: { x: 50 } },
    ]);

    // Two items with one name: the agent is asked for an id.
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'circle',
      scene: 'example',
      id: 'c1',
      name: 'Logo',
    });
    const ambiguous = await tool(t, key, 'remove_item', {
      project: 'demo',
      id: 'Logo',
    });
    expect(ambiguous.isError).toBe(true);
    expect(ambiguous.content[0].text).toContain(
      '2 items are named "Logo": r1 (scene example), c1 (scene example)',
    );
    // An id still wins over a name.
    expect(
      (await tool(t, key, 'remove_item', { project: 'demo', id: 'c1' }))
        .isError,
    ).toBeFalsy();
  });

  test('a wrong field, type or scene is refused with the right ones', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const types = (await tool(t, key, 'get_item_types', {})).structuredContent;
    expect(types.scenes).toEqual(['example']);
    expect(
      types.types.find((type: { type: string }) => type.type === 'rect'),
    ).toMatchObject({ label: 'Rectangle', transform: true });
    expect(
      types.types.find((type: { type: string }) => type.type === 'rect').fields
        .width,
    ).toMatch(/= 320$/);
    expect(Object.keys(types.transform)).toEqual([
      'x',
      'y',
      'rotation',
      'scale',
      'opacity',
    ]);
    const one = (await tool(t, key, 'get_item_types', { types: ['html'] }))
      .structuredContent;
    expect(one.types.map((type: { type: string }) => type.type)).toEqual([
      'html',
    ]);
    expect(types.code).toContain('yield*');
    expect(
      types.types.find((type: { type: string }) => type.type === 'html').use,
    ).toContain('{{name}}');

    const error = async (name: string, args: Record<string, unknown>) =>
      (await tool(t, key, name, { project: 'demo', ...args })).content[0].text;
    expect(
      await error('add_item', { type: 'square', scene: 'example' }),
    ).toContain('There is no item type `square`. The types are rect, circle');
    expect(await error('add_item', { type: 'rect', scene: 'intro' })).toBe(
      'There is no scene named `intro`. The scenes are example.',
    );
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      name: 'Logo',
    });
    expect(
      await error('update_item', { id: 'Logo', values: { color: 'red' } }),
    ).toContain('Logo (rect) has no field `color`. Its fields are x, y,');
    expect(
      await error('update_item', { id: 'Logo', values: { width: '300px' } }),
    ).toBe('Logo\'s `width` must be a number, not "300px".');
    expect(
      await error('set_keyframes', {
        id: 'Logo',
        keyframes: [{ time: 0, values: { colour: 'blue' } }],
      }),
    ).toContain('Logo (rect) has no field `colour` in a keyframe');
    // Effect parameters are fields of every item.
    expect(
      (
        await tool(t, key, 'set_effect', {
          project: 'demo',
          id: 'Logo',
          effect: 'glow',
          values: { radius: 30 },
        })
      ).isError,
    ).toBeFalsy();
    expect(
      await error('update_item', { id: 'Logo', values: { 'fx.glow.size': 3 } }),
    ).toContain('has no field `fx.glow.size`');
    await tool(t, key, 'set_effect', {
      project: 'demo',
      id: 'Logo',
      effect: 'glow',
      remove: true,
    });
    // Fields it has still work, and nothing was stored by the refused edits.
    await tool(t, key, 'update_item', {
      project: 'demo',
      id: 'Logo',
      values: { fill: '#ff0000', width: 300 },
    });
    const project = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(project.items).toHaveLength(1);
    expect(project.items[0].values).toEqual({ fill: '#ff0000', width: 300 });
  });

  test('an agent gives an item code and takes it away', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const code = 'yield* node.opacity(0, 1);';
    const added = await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      name: 'Bars',
      code,
    });
    expect(added.structuredContent.items[0].code).toBe(code);
    await tool(t, key, 'update_item', {
      project: 'demo',
      id: 'Bars',
      values: { width: 200 },
    });
    const read = async () =>
      (await tool(t, key, 'get_project', { project: 'demo' })).structuredContent
        .items[0];
    expect(await read()).toMatchObject({ code, values: { width: 200 } });
    await tool(t, key, 'update_item', {
      project: 'demo',
      id: 'Bars',
      code: '',
    });
    expect((await read()).code).toBeUndefined();
  });

  test('an agent reads only what it needs and sees what its edits did', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const added = await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'circle',
      scene: 'example',
      name: 'Ball',
      values: { fill: '#00ff00' },
    });
    expect(added.structuredContent).toMatchObject({
      rev: 1,
      items: [{ name: 'Ball', type: 'circle', values: { fill: '#00ff00' } }],
    });
    await tool(t, key, 'set_captions', {
      project: 'demo',
      scene: 'example',
      cues: [
        { start: 0, end: 1, text: 'Hello' },
        { start: 1, end: 2, text: 'there' },
      ],
    });

    const project = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(project.scenes).toEqual(['example']);
    const captions = project.items.find(
      (item: { type: string }) => item.type === 'captions',
    );
    // The lines are counted, not sent.
    expect(captions.lines).toBe(2);
    expect(captions.values.cues).toBeUndefined();

    const one = (
      await tool(t, key, 'get_project', { project: 'demo', items: ['ball'] })
    ).structuredContent;
    expect(one.items).toMatchObject([{ name: 'Ball' }]);
    const none = (
      await tool(t, key, 'get_project', { project: 'demo', scene: 'outro' })
    ).structuredContent;
    expect(none.items).toEqual([]);

    const removed = await tool(t, key, 'remove_item', {
      project: 'demo',
      id: 'Ball',
    });
    expect(removed.structuredContent).toEqual({
      rev: 3,
      removed: [added.structuredContent.items[0].id],
    });
  });

  test("an agent never reaches another user's project", async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    await alice.as.mutation(api.api.actions.add, {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      id: 'secret',
    });
    const bobKey = await keyFor(t, bob.userId);
    expect(
      (await tool(t, bobKey, 'get_project', { project: 'demo' }))
        .structuredContent.items,
    ).toEqual([]);
    const removed = await tool(t, bobKey, 'remove_item', {
      project: 'demo',
      id: 'secret',
    });
    expect(removed.isError).toBe(true);
    expect(
      (await alice.as.query(api.api.projects.load, { name: 'demo' }))?.document
        .items,
    ).toHaveLength(1);
  });

  test('an agent makes circles bounce in a wave, then tidies up', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    for (const [id, x] of [
      ['a', -100],
      ['b', 0],
      ['c', 100],
    ] as const) {
      await tool(t, key, 'add_item', {
        project: 'demo',
        type: 'circle',
        scene: 'example',
        id,
        values: { x, y: 20 },
      });
    }

    // Two beats at 120 bpm, each circle a tenth of a second after the last.
    const animated = await tool(t, key, 'animate', {
      project: 'demo',
      ids: ['a', 'b', 'c'],
      preset: 'bounce',
      start: 1,
      bpm: 120,
      beats: 2,
      stagger: 0.1,
    });
    expect(animated.isError).toBeFalsy();
    const c = await tool(t, key, 'get_keyframes', { project: 'demo', id: 'c' });
    expect(
      c.structuredContent.keyframes.map(
        ({ time, values }: { time: number; values: { y: number } }) => [
          time,
          values.y,
        ],
      ),
    ).toEqual([
      [1.2, 20],
      [1.45, -20],
      [1.7, 20],
      [1.95, -20],
      [2.2, 20],
    ]);

    // One item per beat, in turn.
    await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        { name: 'keyframes.remove', args: { id: 'a' } },
        { name: 'keyframes.remove', args: { id: 'b' } },
      ],
    });
    await tool(t, key, 'animate', {
      project: 'demo',
      ids: ['a', 'b'],
      preset: 'pulse',
      times: [0, 1, 2],
      order: 'sequence',
      duration: 0.5,
    });
    const a = await tool(t, key, 'get_keyframes', { project: 'demo', id: 'a' });
    const b = await tool(t, key, 'get_keyframes', { project: 'demo', id: 'b' });
    expect(a.structuredContent.keyframes).toHaveLength(6);
    expect(b.structuredContent.keyframes).toHaveLength(3);
    expect(b.structuredContent.keyframes[1]).toMatchObject({
      time: 1.2,
      values: { scale: 1.2 },
      easing: 'easeOutCubic',
    });

    // Any field, by hand, and then only that field taken out again.
    await tool(t, key, 'set_keyframes', {
      project: 'demo',
      id: 'b',
      keyframes: [
        { time: 0, values: { fill: '#ff0000' } },
        { time: 1, values: { fill: '#0000ff' }, easing: 'linear' },
      ],
    });
    const bad = await tool(t, key, 'set_keyframes', {
      project: 'demo',
      id: 'b',
      keyframes: [{ time: 2, values: { x: 1 }, easing: 'wobbly' }],
    });
    expect(bad.isError).toBe(true);
    await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        { name: 'keyframes.remove', args: { id: 'b', fields: ['fill'] } },
      ],
    });
    const items = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent.items;
    expect(items[1]).toMatchObject({
      id: 'b',
      values: { fill: '#0000ff' },
      keyframes: 3,
    });
  });

  test('agents batch edits, read the feed and go back to a checkpoint', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      id: 'box',
      agent: 'lead',
    });
    const mark = await tool(t, key, 'create_checkpoint', {
      project: 'demo',
      name: 'before circles',
    });
    expect(mark.structuredContent).toEqual({ rev: 1 });

    const batch = await tool(t, key, 'apply_batch', {
      project: 'demo',
      agent: 'subagent 1',
      actions: [
        {
          name: 'item.add',
          args: {
            type: 'circle',
            scene: 'example',
            id: 'a',
            values: { x: -50 },
          },
        },
        {
          name: 'item.add',
          args: {
            type: 'circle',
            scene: 'example',
            id: 'b',
            values: { x: 50 },
          },
        },
        {
          name: 'animation.add',
          args: { ids: ['a', 'b'], preset: 'bounce', bpm: 120, beats: 2 },
        },
        { name: 'item.update', args: { id: 'box', values: { width: 99 } } },
      ],
    });
    expect(batch.isError, JSON.stringify(batch)).toBeFalsy();
    expect(batch.structuredContent).toEqual({ rev: 2 });

    // A batch that fails part way changes nothing.
    const bad = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        { name: 'item.remove', args: { id: 'a' } },
        { name: 'item.remove', args: { id: 'nope' } },
      ],
    });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toContain('Action 2 (item.remove) failed');
    // Arguments are checked against the action's own validators.
    const wrong = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [{ name: 'item.remove', args: { nope: 1 } }],
    });
    expect(wrong.isError).toBe(true);

    const feed = await tool(t, key, 'get_changes', { project: 'demo' });
    expect(feed.structuredContent).toMatchObject({
      rev: 2,
      changes: [
        { rev: 1, by: 'lead', items: ['box'] },
        { rev: 1, checkpoint: 'before circles' },
        { rev: 2, by: 'subagent 1' },
      ],
    });
    expect(feed.structuredContent.changes[2].items.sort()).toEqual([
      'a',
      'b',
      'box',
    ]);
    const since = await tool(t, key, 'get_changes', {
      project: 'demo',
      since: 1,
    });
    expect(since.structuredContent.changes).toHaveLength(1);

    const back = await tool(t, key, 'restore_checkpoint', {
      project: 'demo',
      checkpoint: 'before circles',
    });
    expect(back.structuredContent).toEqual({ rev: 3 });
    const items = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent.items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'box' });
    expect(items[0].values.width).not.toBe(99);
  });

  test('an agent checks a batch with a dry run, then applies it at the revision it read', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      id: 'box',
    });
    const { rev } = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(rev).toBe(1);

    const steps = [
      { name: 'item.update', args: { id: 'box', values: { width: 99 } } },
    ];
    const dry = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: steps,
      dryRun: true,
      expectedRev: rev,
    });
    expect(dry.isError, JSON.stringify(dry)).toBeFalsy();
    expect(dry.structuredContent).toMatchObject({
      dryRun: true,
      rev: 1,
      items: [{ id: 'box', values: { width: 99 } }],
    });
    // A dry run changes nothing.
    expect(
      (await tool(t, key, 'get_project', { project: 'demo' }))
        .structuredContent,
    ).toMatchObject({ rev: 1 });
    // And it fails the way the batch would.
    const badDry = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [{ name: 'item.remove', args: { id: 'nope' } }],
      dryRun: true,
    });
    expect(badDry.isError).toBe(true);

    // Someone edits the project after the agent read it.
    await tool(t, key, 'update_item', {
      project: 'demo',
      id: 'box',
      values: { height: 5 },
      agent: 'someone else',
    });
    const stale = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: steps,
      expectedRev: rev,
    });
    expect(stale.isError).toBe(true);
    expect(stale.content[0].text).toContain(
      'Since revision 1, someone else changed items this batch changes too (box): it is at revision 2 now',
    );
    const staleDry = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: steps,
      expectedRev: rev,
      dryRun: true,
    });
    expect(staleDry.isError).toBe(true);

    const fresh = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: steps,
      expectedRev: 2,
    });
    expect(fresh.isError, JSON.stringify(fresh)).toBeFalsy();
    expect(fresh.structuredContent).toEqual({ rev: 3 });
  });

  test("an agent goes back on its own work and keeps the other agents'", async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    for (const id of ['title', 'logo', 'shared']) {
      await tool(t, key, 'add_item', {
        project: 'demo',
        type: 'rect',
        scene: 'example',
        id,
      });
    }
    await tool(t, key, 'create_checkpoint', {
      project: 'demo',
      name: 'start',
    });
    const width = (id: string, value: number, agent: string) =>
      tool(t, key, 'update_item', {
        project: 'demo',
        id,
        values: { width: value },
        agent,
      });
    await width('title', 11, 'one');
    await width('shared', 12, 'one');
    await width('logo', 21, 'two');
    await width('shared', 22, 'two');
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'circle',
      scene: 'example',
      id: 'extra',
      agent: 'one',
    });

    const back = await tool(t, key, 'restore_checkpoint', {
      project: 'demo',
      checkpoint: 'start',
      only: 'one',
    });
    expect(back.isError, JSON.stringify(back)).toBeFalsy();
    expect(back.structuredContent).toMatchObject({
      undone: ['title', 'extra'],
      kept: ['shared'],
    });
    const { items } = (
      await tool(t, key, 'get_project', { project: 'demo', full: true })
    ).structuredContent;
    const widthOf = (id: string) =>
      items.find((item: { id: string }) => item.id === id)?.values.width;
    expect(items.map((item: { id: string }) => item.id)).not.toContain('extra');
    expect(widthOf('title')).not.toBe(11);
    expect(widthOf('logo')).toBe(21);
    expect(widthOf('shared')).toBe(22);
  });

  test("agents editing different items don't refuse each other's batches", async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    for (const id of ['title', 'logo']) {
      await tool(t, key, 'add_item', {
        project: 'demo',
        type: 'rect',
        scene: 'example',
        id,
      });
    }
    const { rev } = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    const first = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        { name: 'item.update', args: { id: 'title', values: { width: 50 } } },
      ],
      expectedRev: rev,
      agent: 'one',
    });
    expect(first.isError, JSON.stringify(first)).toBeFalsy();
    const second = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        { name: 'item.update', args: { id: 'logo', values: { width: 60 } } },
      ],
      expectedRev: rev,
      agent: 'two',
    });
    expect(second.isError, JSON.stringify(second)).toBeFalsy();
    expect(second.structuredContent).toEqual({ rev: rev + 2 });
    const clash = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        { name: 'item.update', args: { id: 'title', values: { height: 9 } } },
      ],
      expectedRev: rev,
      agent: 'three',
      dryRun: true,
    });
    expect(clash.isError).toBe(true);
    expect(clash.content[0].text).toContain('(title)');
  });

  test('an agent works in a draft, then merges it back', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    for (const id of ['a', 'b']) {
      await tool(t, key, 'add_item', {
        project: 'demo',
        type: 'circle',
        scene: 'example',
        id,
      });
    }
    const draft = await tool(t, key, 'create_draft', {
      project: 'demo',
      draft: 'try',
    });
    const name = draft.structuredContent.project;
    expect(name).toBe('demo~try');

    await tool(t, key, 'update_item', {
      project: name,
      id: 'a',
      values: { fill: '#ff0000' },
    });
    await tool(t, key, 'remove_item', { project: name, id: 'b' });
    // Meanwhile, the person changes the project itself.
    await tool(t, key, 'update_item', {
      project: 'demo',
      id: 'a',
      values: { fill: '#00ff00' },
    });
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      id: 'c',
    });

    const merged = await tool(t, key, 'merge_draft', { draft: name });
    expect(merged.structuredContent).toMatchObject({
      project: 'demo',
      conflicts: ['a'],
    });
    const items = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent.items;
    expect(items.map((item: { id: string }) => item.id)).toEqual(['a', 'c']);
    expect(items[0].values.fill).toBe('#ff0000');
    const gone = await tool(t, key, 'get_project', { project: name });
    expect(gone.structuredContent.items).toEqual([]);

    await tool(t, key, 'create_draft', { project: 'demo', draft: 'scrap' });
    await tool(t, key, 'remove_item', { project: 'demo~scrap', id: 'a' });
    await tool(t, key, 'discard_draft', { draft: 'demo~scrap' });
    const kept = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent.items;
    expect(kept).toHaveLength(2);
  });

  test('a coordinator splits work into shards for subagents', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    // The person's project has two scenes.
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: (
        [
          ['a', 'intro'],
          ['b', 'intro'],
          ['c', 'outro'],
        ] as const
      ).map(([id, scene], index) => ({
        op: 'put' as const,
        item: {
          id,
          type: 'circle',
          scene,
          name: id,
          hidden: false,
          values: {},
        },
        index,
      })),
    });
    const made = await tool(t, key, 'create_shards', {
      project: 'demo',
      group: 'dance',
      shards: [
        {
          name: 'intro a',
          task: 'Make a bounce',
          scene: 'intro',
          items: ['a'],
        },
        { name: 'outro', task: 'Make everything pulse', scene: 'outro' },
      ],
    });
    expect(made.structuredContent.shards).toHaveLength(2);

    const first = (
      await tool(t, key, 'claim_shard', {
        project: 'demo',
        group: 'dance',
        agent: 'sub 1',
      })
    ).structuredContent.shard;
    expect(first).toMatchObject({ name: 'intro a', status: 'claimed' });
    const again = await tool(t, key, 'claim_shard', {
      project: 'demo',
      group: 'dance',
      agent: 'sub 1',
    });
    expect(again.structuredContent.shard.id).toBe(first.id);
    const second = (
      await tool(t, key, 'claim_shard', {
        project: 'demo',
        group: 'dance',
        agent: 'sub 2',
      })
    ).structuredContent.shard;
    expect(second.name).toBe('outro');
    const none = await tool(t, key, 'claim_shard', {
      project: 'demo',
      group: 'dance',
      agent: 'sub 3',
    });
    expect(none.structuredContent.shard).toBeUndefined();

    // Inside the shard: its item, and an item it adds.
    const ok = await tool(t, key, 'animate', {
      project: 'demo',
      shard: first.id,
      ids: ['a'],
      preset: 'bounce',
    });
    expect(ok.isError).toBeFalsy();
    const own = await tool(t, key, 'apply_batch', {
      project: 'demo',
      shard: first.id,
      actions: [
        { name: 'item.add', args: { type: 'rect', scene: 'intro', id: 'new' } },
        { name: 'item.update', args: { id: 'new', values: { width: 10 } } },
      ],
    });
    expect(own.isError, JSON.stringify(own)).toBeFalsy();
    // Outside it: another item of the scene, or another scene.
    const notMine = await tool(t, key, 'update_item', {
      project: 'demo',
      shard: first.id,
      id: 'b',
      values: { x: 1 },
    });
    expect(notMine.content[0].text).toContain("isn't one of shard intro a's");
    const otherScene = await tool(t, key, 'apply_batch', {
      project: 'demo',
      shard: second.id,
      actions: [{ name: 'item.remove', args: { id: 'a' } }],
    });
    expect(otherScene.content[0].text).toContain("isn't in scene outro");

    const feed = await tool(t, key, 'get_changes', {
      project: 'demo',
      since: 1,
    });
    expect(
      feed.structuredContent.changes.map((change: { by: string }) => change.by),
    ).toEqual(['sub 1', 'sub 1']);

    await tool(t, key, 'finish_shard', {
      shard: first.id,
      result: 'a bounces',
    });
    const late = await tool(t, key, 'animate', {
      project: 'demo',
      shard: first.id,
      ids: ['a'],
      preset: 'pulse',
    });
    expect(late.content[0].text).toContain('already finished');
    const list = await tool(t, key, 'list_shards', {
      project: 'demo',
      group: 'dance',
    });
    expect(list.structuredContent.shards).toMatchObject([
      {
        name: 'intro a',
        status: 'done',
        claimedBy: 'sub 1',
        result: 'a bounces',
      },
      { name: 'outro', status: 'claimed', claimedBy: 'sub 2' },
    ]);
    expect(list.structuredContent.shards[0].rev).toBe(3);
    expect(list.structuredContent.shards[1].rev).toBeUndefined();

    await tool(t, key, 'finish_shard', {
      shard: second.id,
      result: 'No outro music to pulse to',
      failed: true,
    });
    await expect(
      alice.as.mutation(api.api.shards.retry, { id: first.id }),
    ).rejects.toThrow("didn't fail");
    await alice.as.mutation(api.api.shards.retry, { id: second.id });
    const shown = await alice.as.query(api.api.shards.forProject, {
      project: 'demo',
    });
    expect(shown).toMatchObject([
      { name: 'intro a', status: 'done', rev: 3 },
      { name: 'outro', status: 'open' },
    ]);
    expect(shown[1]).not.toHaveProperty('claimedBy');
    expect(shown[1]).not.toHaveProperty('result');
    const bob = await signIn(t, 'Bob');
    await expect(
      bob.as.mutation(api.api.shards.retry, { id: second.id }),
    ).rejects.toThrow('gone');
  });

  test('a first draft takes two calls instead of one per step', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const text = (id: string, value: string, y: number) => ({
      name: 'item.add',
      args: { type: 'text', scene: 'example', id, values: { text: value, y } },
    });
    const steps = [
      {
        name: 'item.add',
        args: {
          type: 'rect',
          scene: 'example',
          id: 'backdrop',
          values: { width: 1080, height: 1920, fill: '#101820' },
        },
      },
      text('title', 'Launch day', -600),
      text('subtitle', 'Three things we shipped', -450),
      text('one', 'Faster edits', -100),
      text('two', 'Smaller reads', 100),
      text('three', 'One-call scenes', 300),
      {
        name: 'item.effect',
        args: { id: 'title', effect: 'glow', values: { strength: 2 } },
      },
      {
        name: 'keyframes.set',
        args: {
          id: 'title',
          keyframes: [
            { time: 0, values: { opacity: 0 } },
            { time: 0.5, values: { opacity: 1 } },
          ],
        },
      },
      {
        name: 'animation.add',
        args: {
          ids: ['one', 'two', 'three'],
          preset: 'bounce',
          order: 'sequence',
        },
      },
    ];
    const toolFor: Record<string, string> = {
      'item.add': 'add_item',
      'item.effect': 'set_effect',
      'keyframes.set': 'set_keyframes',
      'animation.add': 'animate',
    };
    const size = { width: 1080, height: 1920 };

    let stepCalls = 0;
    const counted = async (name: string, args: Record<string, unknown>) => {
      stepCalls++;
      const result = await tool(t, key, name, args);
      expect(result.isError, JSON.stringify(result)).toBeFalsy();
      return result;
    };
    await counted('create_project', { project: 'by step' });
    await counted('set_video_size', { project: 'by step', ...size });
    for (const step of steps) {
      await counted(toolFor[step.name], { project: 'by step', ...step.args });
    }

    const made = await tool(t, key, 'create_project', {
      project: 'one call',
      size,
    });
    expect(made.structuredContent.project).toBe('one call');
    const built = await tool(t, key, 'apply_batch', {
      project: 'one call',
      actions: steps,
    });
    expect(built.structuredContent).toEqual({ rev: 1 });

    const read = async (project: string) =>
      (await tool(t, key, 'get_project', { project })).structuredContent;
    const [byStep, oneCall] = [await read('by step'), await read('one call')];
    expect(oneCall.size).toEqual(size);
    expect(oneCall.items).toEqual(byStep.items);
    expect(stepCalls).toBe(11);
  });

  test('a batch applies at once, or behind one already waiting', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const first = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        {
          name: 'item.add',
          args: { type: 'rect', scene: 'example', id: 'box' },
        },
      ],
    });
    expect(first.structuredContent).toEqual({ rev: 1 });

    const queued = await t.run(ctx =>
      ctx.db.insert('jobs', {
        owner: alice.userId,
        project: 'demo',
        kind: 'batch',
        status: 'running',
        actions: [
          { name: 'item.update', args: { id: 'box', values: { height: 7 } } },
        ],
        queuedAt: ctx.db.vars.commitTs,
        updatedAt: 0,
      }),
    );
    const behind = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        { name: 'item.update', args: { id: 'box', values: { height: 8 } } },
      ],
    });
    expect(behind.structuredContent).toEqual({ rev: 3 });
    expect(await t.run(ctx => ctx.db.get('jobs', queued))).toMatchObject({
      status: 'done',
      rev: 2,
    });
  });

  test('the person asks for more while an agent works', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'circle',
      scene: 'example',
      id: 'dot',
    });
    const mine = (
      await tool(t, key, 'create_shards', {
        project: 'demo',
        group: 'intro',
        shards: [
          { name: 'dot', task: 'Make the dot bounce', scene: 'example' },
        ],
      })
    ).structuredContent.shards[0];
    await tool(t, key, 'claim_shard', {
      project: 'demo',
      group: 'intro',
      agent: 'sub 1',
    });
    const [asked] = await alice.as.mutation(api.api.board.add, {
      issues: [
        {
          title: 'Make the dot red',
          project: 'demo',
          assignee: { kind: 'agent', name: 'Any agent' },
        },
      ],
    });

    const inShard = await tool(t, key, 'animate', {
      project: 'demo',
      shard: mine.id,
      ids: ['dot'],
      preset: 'bounce',
    });
    expect(inShard.isError, JSON.stringify(inShard)).toBeFalsy();
    expect(inShard.structuredContent.asks).toBeUndefined();
    const outside = await tool(t, key, 'update_item', {
      project: 'demo',
      id: 'dot',
      values: { x: 5 },
    });
    expect(outside.structuredContent.asks).toEqual([
      { id: asked.id, number: 1, task: 'Make the dot red' },
    ]);
    const finished = await tool(t, key, 'finish_shard', {
      shard: mine.id,
      result: 'Bounces',
    });
    expect(finished.structuredContent.asks).toHaveLength(1);

    const taken = await tool(t, key, 'save_issues', {
      project: 'demo',
      agent: 'sub 1',
      issues: [{ id: asked.id, status: 'in_progress' }],
    });
    expect(taken.isError, JSON.stringify(taken)).toBeFalsy();
    expect(taken.structuredContent.asks).toBeUndefined();
    const changes = await tool(t, key, 'get_changes', { project: 'demo' });
    expect(changes.structuredContent.asks).toBeUndefined();
    const [issue] = await alice.as.query(api.api.board.list, {});
    expect(issue).toMatchObject({
      status: 'in_progress',
      by: { kind: 'person', name: 'Alice' },
    });
  });

  test('an agent times animations to what the editor heard', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const hash = 'a'.repeat(64);
    await t.run(ctx =>
      ctx.db.insert('media', {
        owner: alice.userId,
        hash,
        key: `${alice.userId}/${hash}`,
        type: 'video/mp4',
        size: 10,
        confirmedAt: Date.now(),
      }),
    );
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'video',
      scene: 'example',
      id: 'song',
      values: {
        src: `https://editor.example/api/media/${alice.userId}/${hash}`,
      },
    });
    const early = await tool(t, key, 'get_sound', {
      project: 'demo',
      item: 'song',
    });
    expect(early.content[0].text).toContain("hasn't listened");

    // Beats every half second, and the editor's report of them.
    const beats = Array.from({ length: 20 }, (_, index) => index / 2);
    await alice.as.mutation(api.api.media.listen, {
      hash,
      sound: {
        bpm: 120,
        beats,
        onsets: beats,
        levels: Array.from({ length: 200 }, (_, index) => (index % 10) / 10),
        rate: 20,
        duration: 10,
      },
    });
    expect((await alice.as.query(api.api.media.list, {}))[0].listened).toBe(
      true,
    );
    // The video plays 2 s to 5 s of the file, from 1 s into the scene.
    await tool(t, key, 'trim_video', {
      project: 'demo',
      id: 'song',
      from: 2,
      to: 5,
    });
    await tool(t, key, 'set_clip', {
      project: 'demo',
      id: 'song',
      start: 60,
      end: 240,
    });
    const heard = await tool(t, key, 'get_sound', {
      project: 'demo',
      item: 'song',
      levels: true,
    });
    expect(heard.structuredContent).toMatchObject({
      bpm: 120,
      beats: [1, 1.5, 2, 2.5, 3, 3.5],
      levelsFrom: 1,
      rate: 20,
    });
    expect(heard.structuredContent.levels).toHaveLength(60);

    const bob = await signIn(t, 'Bob');
    await expect(
      bob.as.mutation(api.api.media.listen, {
        hash,
        sound: {
          bpm: 0,
          beats: [],
          onsets: [],
          levels: [],
          rate: 20,
          duration: 1,
        },
      }),
    ).rejects.toThrow("isn't one of your uploads");
  });

  test('an agent draws a flowchart from Mermaid text', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);

    const added = await tool(t, key, 'add_diagram', {
      project: 'demo',
      scene: 'example',
      text: 'flowchart LR\nA[Idea] --> B{Worth it?}\nB -->|yes| C(Build)',
      reveal: 0.5,
    });
    expect(added.isError).toBeFalsy();
    const { items } = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(
      items.map((item: { type: string; name: string }) => [
        item.type,
        item.name,
      ]),
    ).toEqual([
      ['connector', 'Idea → Worth it?'],
      ['connector', 'Worth it? → Build'],
      ['shape', 'Idea'],
      ['shape', 'Worth it?'],
      ['shape', 'Build'],
      ['text', 'yes'],
    ]);

    const refused = await tool(t, key, 'add_diagram', {
      project: 'demo',
      scene: 'example',
      text: '%% nothing here',
    });
    expect(refused.isError).toBe(true);
  });

  test('a read-only agent can look but not change', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId, ['projects:read']);
    const names = (await call(t, key, 'tools/list')).body.result.tools.map(
      (tool: { name: string }) => tool.name,
    );
    expect(names.sort()).toEqual([
      'check_project',
      'export_subtitles',
      'get_actions',
      'get_changes',
      'get_comments',
      'get_diff',
      'get_frame',
      'get_item_types',
      'get_job',
      'get_keyframes',
      'get_project',
      'get_skill',
      'get_sound',
      'get_transcript',
      'get_video_frames',
      'list_clips',
      'list_effects',
      'list_issues',
      'list_media',
      'list_projects',
      'list_shards',
      'list_skills',
    ]);
    const { status } = await call(t, key, 'tools/call', {
      name: 'add_item',
      arguments: { project: 'demo', type: 'rect', scene: 'example' },
    });
    expect(status).toBe(403);
  });

  test('the user can only list their own connections', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await keyFor(t, alice.userId);
    expect(await alice.as.query(api.api.mcp.listConnections, {})).toHaveLength(
      1,
    );
    const bob = await signIn(t, 'Bob');
    expect(await bob.as.query(api.api.mcp.listConnections, {})).toEqual([]);
  });

  test('an agent imports, styles and exports captions', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);

    const imported = await tool(t, key, 'import_subtitles', {
      project: 'demo',
      scene: 'example',
      text: '1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nAgain',
    });
    expect(imported.structuredContent).toMatchObject({ lines: 2 });
    const project = await tool(t, key, 'get_project', { project: 'demo' });
    const captions = project.structuredContent.items[0];
    expect(captions).toMatchObject({ type: 'captions', scene: 'example' });

    const styled = await tool(t, key, 'style_captions', {
      project: 'demo',
      id: captions.id,
      fontSize: 64,
      animation: 'fade',
    });
    expect(styled.isError).toBeFalsy();
    const bad = await tool(t, key, 'style_captions', {
      project: 'demo',
      id: captions.id,
      animation: 'spin',
    });
    expect(bad.isError).toBe(true);

    const vtt = await tool(t, key, 'export_subtitles', {
      project: 'demo',
      id: captions.id,
      format: 'vtt',
    });
    expect(vtt.structuredContent.text).toBe(
      'WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.500\nHello\n\n2\n00:00:03.000 --> 00:00:04.000\nAgain\n',
    );
    const after = await tool(t, key, 'get_project', {
      project: 'demo',
      full: true,
    });
    expect(after.structuredContent.items[0].values).toMatchObject({
      fontSize: 64,
      animation: 'fade',
    });

    const empty = await tool(t, key, 'import_subtitles', {
      project: 'demo',
      scene: 'example',
      text: 'not subtitles',
    });
    expect(empty.isError).toBe(true);
  });
  test('an agent sees a frame that an open editor draws', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const image = new Uint8Array([0, 1, 2]);

    const args = { project: 'demo', scene: 'example', frame: 30, width: 640 };
    const editor = (answer: {
      image?: Uint8Array<ArrayBuffer>;
      error?: string;
    }) => answerFrame(t, alice, args, answer);

    const [seen] = await Promise.all([
      tool(t, key, 'get_frame', args),
      editor({ image }),
    ]);
    expect(seen.isError, JSON.stringify(seen)).toBeFalsy();
    expect(seen.content[0]).toEqual({
      type: 'image',
      data: 'AAEC',
      mimeType: 'image/jpeg',
    });
    expect(await alice.as.query(api.api.frames.pending, {})).toEqual([]);
    expect(
      await t.run(async ctx => ({
        frames: await ctx.db.query('frames').collect(),
        files: await ctx.db.system.query('_storage').collect(),
      })),
    ).toEqual({ frames: [], files: [] });

    const [failed] = await Promise.all([
      tool(t, key, 'get_frame', args),
      editor({ error: 'There is no scene named "example".' }),
    ]);
    expect(failed.isError).toBe(true);
    expect(failed.content[0].text).toContain('no scene named');
  });
  test("an agent sees a video item whole, with the editor's note", async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const note = 'The whole picture of Stream (1920×1080, aspect 1.778).';
    const [seen] = await Promise.all([
      tool(t, key, 'get_frame', { project: 'demo', item: 'Stream' }),
      answerFrame(
        t,
        alice,
        { item: 'Stream', frame: 0 },
        { image: new Uint8Array([0, 1, 2]), note },
      ),
    ]);
    expect(seen.isError, JSON.stringify(seen)).toBeFalsy();
    expect(seen.content[1]).toEqual({ type: 'text', text: note });
  });
  test('an agent does a comment and hands back what to look at', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'text',
      scene: 'example',
      id: 'title',
      values: { text: 'Helo' },
    });
    // The person leaves a comment at 2 s, as the timeline's Comment button does.
    await tool(t, key, 'apply_batch', {
      project: 'demo',
      agent: 'editor',
      actions: [
        {
          name: 'item.add',
          args: {
            type: 'comment',
            scene: 'example',
            id: 'c1',
            values: { text: 'Fix the typo', author: 'Alice' },
          },
        },
        { name: 'clip.set', args: { id: 'c1', start: 120, end: 240 } },
      ],
    });

    const read = await tool(t, key, 'get_comments', { project: 'demo' });
    expect(read.structuredContent).toEqual({
      comments: [
        {
          id: 'c1',
          scene: 'example',
          frame: 120,
          at: 2,
          to: 4,
          text: 'Fix the typo',
          from: 'Alice',
        },
      ],
      toLookAt: [],
    });

    // The fix and the comment going away are one change.
    const fixed = await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        {
          name: 'item.update',
          args: { id: 'title', values: { text: 'Hello' } },
        },
        { name: 'item.remove', args: { id: 'c1' } },
      ],
    });
    expect(fixed.isError, JSON.stringify(fixed)).toBeFalsy();

    const handed = await tool(t, key, 'hand_back', {
      project: 'demo',
      notes: [
        { at: 1.5, name: 'The fixed title' },
        { at: 3, to: 4, name: 'Keep the pause?', question: true },
      ],
    });
    expect(handed.isError, JSON.stringify(handed)).toBeFalsy();
    expect(handed.structuredContent.count).toBe(2);
    const after = (await tool(t, key, 'get_comments', { project: 'demo' }))
      .structuredContent;
    expect(after.comments).toEqual([]);
    expect(after.toLookAt).toMatchObject([
      { frame: 90, at: 1.5, to: 6.5, name: 'The fixed title' },
      { frame: 180, at: 3, to: 4, name: 'Keep the pause?', question: true },
    ]);

    // A new hand-back takes the place of the last one.
    await tool(t, key, 'hand_back', {
      project: 'demo',
      notes: [{ at: 0, name: 'Only this' }],
    });
    expect(
      (await tool(t, key, 'get_comments', { project: 'demo' }))
        .structuredContent.toLookAt,
    ).toMatchObject([{ name: 'Only this' }]);

    // Long names are refused: the person reads them while the place plays.
    const long = await tool(t, key, 'hand_back', {
      project: 'demo',
      notes: [{ at: 0, name: 'x'.repeat(41) }],
    });
    expect(long.isError).toBe(true);
  });
  test('the activity log says which AI app and tool made each change', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const { apiKey: key } = await t.action(
      internal.model.mcp.createApiKeyForUser,
      { userId: alice.userId, name: 'Claude Code' },
    );
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      id: 'box',
      agent: 'layout',
    });
    await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        { name: 'item.update', args: { id: 'box', values: { width: 9 } } },
      ],
    });
    // The person's own edit, from the editor.
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [{ op: 'remove', id: 'box' }],
    });

    const feed = (await tool(t, key, 'get_changes', { project: 'demo' }))
      .structuredContent.changes;
    expect(feed).toMatchObject([
      { rev: 1, by: 'layout', via: { app: 'Claude Code', tool: 'item.add' } },
      { rev: 2, by: 'agent', via: { app: 'Claude Code', tool: 'apply_batch' } },
      { rev: 3, by: 'editor' },
    ]);
    expect(feed[2].via).toBeUndefined();

    const log = await alice.as.query(api.api.history.activity, {
      project: 'demo',
    });
    expect(log.map(entry => [entry.rev, entry.via?.app ?? null])).toEqual([
      [3, null],
      [2, 'Claude Code'],
      [1, 'Claude Code'],
    ]);
    expect(log[0]).toMatchObject({ items: ['box'] });
  });
  test('a change shows what it did, and the editor can go back to it', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId, [
      'projects:read',
      'projects:edit',
    ]);
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      id: 'box',
      name: 'Box',
    });
    await tool(t, key, 'apply_batch', {
      project: 'demo',
      actions: [
        { name: 'item.update', args: { id: 'box', values: { width: 9 } } },
      ],
    });
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [{ op: 'remove', id: 'box' }],
    });

    const added = await tool(t, key, 'get_diff', { project: 'demo', rev: 1 });
    expect(added.structuredContent).toEqual({
      rev: 1,
      kept: true,
      items: [{ id: 'box', name: 'Box', change: 'added', fields: [] }],
    });
    expect(
      await alice.as.query(api.api.history.diff, { project: 'demo', rev: 2 }),
    ).toMatchObject({
      items: [{ id: 'box', change: 'changed', fields: ['values.width'] }],
    });
    expect(
      await alice.as.query(api.api.history.diff, { project: 'demo', rev: 3 }),
    ).toMatchObject({ items: [{ id: 'box', name: 'Box', change: 'removed' }] });
    expect(
      (await tool(t, key, 'get_diff', { project: 'demo', rev: 9 })).isError,
    ).toBe(true);

    // Back to right after the width changed: the box returns, 9 wide.
    const { rev } = await alice.as.mutation(api.api.history.restore, {
      project: 'demo',
      rev: 2,
    });
    expect(rev).toBe(4);
    const project = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(project.items).toMatchObject([{ id: 'box', values: { width: 9 } }]);
    const log = await alice.as.query(api.api.history.activity, {
      project: 'demo',
    });
    expect(log[0]).toMatchObject({ rev: 4, by: 'editor', items: ['box'] });
  });
  test('the check finds what the person would catch, and hand_back waits for it', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId, [
      'projects:read',
      'projects:edit',
    ]);
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [
        {
          op: 'put',
          index: 0,
          item: {
            id: 'far',
            type: 'rect',
            name: 'Far box',
            scene: 'example',
            hidden: false,
            layer: 'front',
            values: { x: 3000, y: 0, width: 100, height: 100 },
          },
        },
        {
          op: 'put',
          index: 1,
          item: {
            id: 'pic',
            type: 'image',
            name: 'Photo',
            scene: 'example',
            hidden: false,
            layer: 'front',
            values: { src: '/api/media/' + 'a'.repeat(64) },
            clip: { start: 10, end: 10 },
          },
        },
        {
          op: 'put',
          index: 2,
          item: {
            id: 'note',
            type: 'comment',
            name: 'Comment',
            scene: 'example',
            hidden: false,
            layer: 'front',
            values: { text: 'cut here', author: 'Alice' },
            clip: { start: 0, end: 60 },
          },
        },
        {
          op: 'put',
          index: 3,
          item: {
            id: 'fine',
            type: 'rect',
            name: 'Fine box',
            scene: 'example',
            hidden: false,
            layer: 'front',
            values: { x: 900, y: 0, width: 300, height: 100 },
          },
        },
      ],
    });

    const { problems } = (
      await tool(t, key, 'check_project', { project: 'demo' })
    ).structuredContent;
    expect(problems.map((p: { id: string }) => p.id).sort()).toEqual([
      'missing-media:pic',
      'off-canvas:far',
      'open-comment:note',
      'short-clip:pic',
    ]);
    // A wider canvas brings the far box in.
    const wide = (
      await tool(t, key, 'check_project', {
        project: 'demo',
        canvas: { width: 7000, height: 1080 },
      })
    ).structuredContent.problems;
    expect(wide.some((p: { id: string }) => p.id === 'off-canvas:far')).toBe(
      false,
    );
    await t.run(async ctx => {
      for (let i = 0; i < 2001; i++) {
        await ctx.db.insert('media', {
          owner: alice.userId,
          hash: i.toString(16).padStart(64, '0'),
          type: 'image/png',
          size: 1,
          confirmedAt: 1,
        });
      }
      await ctx.db.insert('media', {
        owner: alice.userId,
        hash: 'a'.repeat(64),
        type: 'image/png',
        size: 1,
        confirmedAt: 1,
      });
    });
    const stored = (await tool(t, key, 'check_project', { project: 'demo' }))
      .structuredContent.problems;
    expect(
      stored.some((p: { id: string }) => p.id === 'missing-media:pic'),
    ).toBe(false);

    const note = { at: 1, name: 'The new photo' };
    const refused = await tool(t, key, 'hand_back', {
      project: 'demo',
      notes: [note],
    });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.content)).toContain('off-canvas:far');

    const handed = await tool(t, key, 'hand_back', {
      project: 'demo',
      notes: [note],
      accept: [
        'missing-media:pic',
        'off-canvas:far',
        'open-comment:note',
        'short-clip:pic',
      ],
    });
    expect(handed.structuredContent).toMatchObject({ count: 1 });
  });
});
