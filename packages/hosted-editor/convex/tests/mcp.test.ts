import {describe, expect, test} from 'vite-plus/test';
import {api, internal} from '../_generated/api';
import {mcp} from '../model/mcp';
import {setup, signIn, type Test} from './test.setup';

async function keyFor(t: Test, userId: string, scopes?: string[]) {
  const {apiKey} = await t.action(internal.model.mcp.createApiKeyForUser, {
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
    body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
  });
  return {status: response.status, body: await response.json()};
}

const tool = async (
  t: Test,
  key: string,
  name: string,
  args: Record<string, unknown>,
) => (await call(t, key, 'tools/call', {name, arguments: args})).body.result;

describe('mcp', () => {
  test('the tool setup has no risky gaps', () => {
    expect(mcp.lint()).toEqual([]);
  });

  test("an agent lists, reads and edits the user's project", async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);

    const names = (await call(t, key, 'tools/list')).body.result.tools.map(
      (tool: {name: string}) => tool.name,
    );
    expect(names).toEqual(
      expect.arrayContaining([
        'list_projects',
        'get_project',
        'add_item',
        'trim_video',
      ]),
    );

    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'video',
      scene: 'example',
      id: 'clip',
      values: {src: 'https://example.com/a.mp4'},
    });
    const trimmed = await tool(t, key, 'trim_video', {
      project: 'demo',
      id: 'clip',
      from: 1,
      to: 3,
    });
    expect(trimmed.structuredContent).toEqual({rev: 2});

    expect(
      (await tool(t, key, 'list_projects', {})).structuredContent.projects,
    ).toMatchObject([{name: 'demo'}]);
    const project = (await tool(t, key, 'get_project', {project: 'demo'}))
      .structuredContent;
    expect(project.items).toMatchObject([
      {id: 'clip', values: {start: 1}, clip: {start: 0, end: 120}},
    ]);
    // The editor sees the agent's change.
    expect(
      (await alice.as.query(api.api.projects.load, {name: 'demo'}))?.document
        .items[0].clip,
    ).toEqual({start: 0, end: 120});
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
    expect(JSON.stringify(result.content)).toContain('no item with the id x');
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
      (await tool(t, bobKey, 'get_project', {project: 'demo'}))
        .structuredContent.items,
    ).toEqual([]);
    const removed = await tool(t, bobKey, 'remove_item', {
      project: 'demo',
      id: 'secret',
    });
    expect(removed.isError).toBe(true);
    expect(
      (await alice.as.query(api.api.projects.load, {name: 'demo'}))?.document
        .items,
    ).toHaveLength(1);
  });

  test('a read-only agent can look but not change', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId, ['projects:read']);
    const names = (await call(t, key, 'tools/list')).body.result.tools.map(
      (tool: {name: string}) => tool.name,
    );
    expect(names.sort()).toEqual([
      'export_subtitles',
      'get_job',
      'get_project',
      'list_projects',
    ]);
    const {status} = await call(t, key, 'tools/call', {
      name: 'add_item',
      arguments: {project: 'demo', type: 'rect', scene: 'example'},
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
    expect(imported.structuredContent).toMatchObject({lines: 2});
    const project = await tool(t, key, 'get_project', {project: 'demo'});
    const captions = project.structuredContent.items[0];
    expect(captions).toMatchObject({type: 'captions', scene: 'example'});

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
    const after = await tool(t, key, 'get_project', {project: 'demo'});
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
});
