import { describe, expect, test } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { setup, signIn, type Test } from './test.setup';

async function keyFor(t: Test, userId: string) {
  const { apiKey } = await t.action(internal.model.mcp.createApiKeyForUser, {
    userId,
  });
  return apiKey;
}

/** One MCP tool call, as an agent sends it. */
async function tool(
  t: Test,
  key: string,
  name: string,
  args: Record<string, unknown>,
) {
  const response = await t.fetch('/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  return (await response.json()).result;
}

/** A project with a long talk video and a title over its first seconds. */
async function talk(t: Test, key: string) {
  await tool(t, key, 'add_item', {
    project: 'Talk',
    type: 'video',
    scene: 'example',
    name: 'Talk',
    values: { src: 'https://example.com/talk.mp4' },
  });
  await tool(t, key, 'set_clip', {
    project: 'Talk',
    id: 'Talk',
    start: 0,
    end: 3000,
  });
  await tool(t, key, 'add_item', {
    project: 'Talk',
    type: 'text',
    scene: 'example',
    name: 'Title',
  });
  await tool(t, key, 'set_clip', {
    project: 'Talk',
    id: 'Title',
    start: 0,
    end: 90,
  });
}

describe('clips', () => {
  test('an agent suggests clips that the person reviews', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    await talk(t, key);

    const hook = await tool(t, key, 'suggest_clip', {
      project: 'Talk',
      title: 'Hook: the big reveal',
      pitch: 'Opens on the strongest line, for a Reel.',
      kind: 'hook',
      size: { width: 1080, height: 1920 },
      agent: 'clip scout',
      actions: [
        {
          name: 'clip.cut',
          args: { scene: 'example', from: 0, to: 1200, ripple: true },
        },
        {
          name: 'clip.cut',
          args: { scene: 'example', from: 300, to: 1800, ripple: true },
        },
      ],
    });
    expect(hook.isError).toBeFalsy();
    const clip = hook.structuredContent.project;
    expect(clip).toBe('Talk / Hook: the big reveal');
    expect(
      new URL(hook.structuredContent.url).searchParams.get('project'),
    ).toBe(clip);

    // The clip is cut; the project it came from is not.
    const items = async (project: string) =>
      (await tool(t, key, 'get_project', { project })).structuredContent.items;
    expect(await items(clip)).toMatchObject([
      { name: 'Talk', clip: { start: 0, end: 300 } },
    ]);
    expect(await items('Talk')).toMatchObject([
      { name: 'Talk', clip: { start: 0, end: 3000 } },
      { name: 'Title' },
    ]);

    // A second take with the same title gets its own name.
    const again = await tool(t, key, 'suggest_clip', {
      project: 'Talk',
      title: 'Hook: the big reveal',
      pitch: 'Same moment, with the title kept.',
    });
    expect(again.structuredContent.project).toBe(
      'Talk / Hook: the big reveal (2)',
    );

    // The person sees both under the project, not in the project menu.
    expect(
      (await alice.as.query(api.api.projects.list, {})).map(({ name }) => name),
    ).toEqual(['Talk']);
    const shown = await alice.as.query(api.api.clips.forProject, {
      project: 'Talk',
    });
    expect(shown?.clips.map(c => [c.project, c.status])).toEqual([
      ['Talk / Hook: the big reveal (2)', 'pending'],
      ['Talk / Hook: the big reveal', 'pending'],
    ]);
    expect(shown?.clips[1]).toMatchObject({
      kind: 'hook',
      by: 'clip scout',
      via: { tool: 'suggest_clip' },
      size: { width: 1080, height: 1920 },
    });

    // Inside a clip, the tab shows its suggestion and where it came from.
    expect(
      await alice.as.query(api.api.clips.forProject, { project: clip }),
    ).toMatchObject({
      clip: { title: 'Hook: the big reveal', status: 'pending' },
      parent: { name: 'Talk' },
    });

    await alice.as.mutation(api.api.clips.review, {
      project: clip,
      status: 'approved',
    });
    await alice.as.mutation(api.api.clips.review, {
      project: again.structuredContent.project,
      status: 'rejected',
      feedback: 'Too long, keep it under 10 seconds.',
    });

    // The agent reads the decisions before its next round.
    const listed = await tool(t, key, 'list_clips', { project: 'Talk' });
    expect(
      listed.structuredContent.clips.map(
        (c: { status: string; feedback?: string }) => [c.status, c.feedback],
      ),
    ).toEqual([
      ['rejected', 'Too long, keep it under 10 seconds.'],
      ['approved', undefined],
    ]);

    // The person deletes the rejected one.
    await alice.as.mutation(api.api.clips.remove, {
      project: again.structuredContent.project,
    });
    expect(
      (await alice.as.query(api.api.clips.forProject, { project: 'Talk' }))
        ?.clips.length,
    ).toBe(1);
  });

  test('refuses clips that are wrong, and makes nothing', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    const key = await keyFor(t, alice.userId);
    await talk(t, key);
    const suggest = (args: Record<string, unknown>) =>
      tool(t, key, 'suggest_clip', {
        project: 'Talk',
        title: 'Teaser',
        pitch: 'A teaser.',
        ...args,
      });

    for (const bad of [
      { project: 'Nope' },
      { title: ' ' },
      { pitch: '' },
      { size: { width: 1000, height: 1000 } },
      { name: 'Talk' },
      // A step that fails leaves no clip behind.
      { actions: [{ name: 'item.remove', args: { id: 'Missing' } }] },
    ]) {
      expect((await suggest(bad)).isError).toBe(true);
    }
    expect(
      (await alice.as.query(api.api.clips.forProject, { project: 'Talk' }))
        ?.clips,
    ).toEqual([]);

    // No clips of clips.
    const { project } = (await suggest({})).structuredContent;
    expect((await suggest({ project })).isError).toBe(true);

    // Only the owner reviews, and only clips.
    await expect(
      bob.as.mutation(api.api.clips.review, { project, status: 'approved' }),
    ).rejects.toThrow();
    await expect(
      alice.as.mutation(api.api.clips.review, {
        project: 'Talk',
        status: 'approved',
      }),
    ).rejects.toThrow();
  });
});
