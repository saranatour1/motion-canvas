import { describe, expect, test } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { setup, signIn, type Test } from './test.setup';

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

describe('agent steps', () => {
  test('each tool call on a project is a step with its wide event', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    const { apiKey } = await t.action(internal.model.mcp.createApiKeyForUser, {
      userId: alice.userId,
    });

    await tool(t, apiKey, 'add_item', {
      project: 'demo',
      agent: 'sub 1',
      type: 'circle',
      scene: 'example',
      name: 'Ball',
    });
    await tool(t, apiKey, 'get_project', { project: 'demo' });
    const failed = await tool(t, apiKey, 'remove_item', {
      project: 'demo',
      id: 'nope',
    });
    expect(failed.isError).toBe(true);
    await tool(t, apiKey, 'list_effects', {});

    const steps = await alice.as.query(api.api.steps.forProject, {
      project: 'demo',
    });
    expect(steps.map(step => [step.tool, step.kind, step.status])).toEqual([
      ['remove_item', 'edit', 'failed'],
      ['get_project', 'read', 'done'],
      ['add_item', 'edit', 'done'],
    ]);
    const [removed, , added] = steps;
    expect(added).toMatchObject({ agent: 'sub 1', items: ['Ball'], rev: 1 });
    expect(added).not.toHaveProperty('data');
    const data = await alice.as.query(api.api.steps.details, {
      project: 'demo',
      id: added.id,
    });
    expect(JSON.parse(data!)).toMatchObject({
      operation: 'add_item',
      service: 'motion-canvas-mcp',
      project: 'demo',
    });
    expect(removed).toMatchObject({ level: 'warn', items: ['nope'] });
    expect(removed.message).toContain('no item with the id or name "nope"');
    expect(steps.every(step => step.durationMs !== undefined)).toBe(true);

    expect(
      await bob.as.query(api.api.steps.forProject, { project: 'demo' }),
    ).toEqual([]);
    expect(
      await bob.as.query(api.api.steps.details, {
        project: 'demo',
        id: added.id,
      }),
    ).toBeNull();
  });

  test("a subagent's step is named after the shard it claimed", async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const { apiKey } = await t.action(internal.model.mcp.createApiKeyForUser, {
      userId: alice.userId,
    });
    const made = await tool(t, apiKey, 'create_shards', {
      project: 'demo',
      group: 'dance',
      shards: [{ name: 'intro', task: 'Add a ball', scene: 'intro' }],
    });
    const shard = made.structuredContent.shards[0].id;
    await tool(t, apiKey, 'claim_shard', {
      project: 'demo',
      group: 'dance',
      agent: 'sub 2',
    });
    await tool(t, apiKey, 'add_item', {
      project: 'demo',
      shard,
      type: 'circle',
      scene: 'intro',
    });

    const steps = await alice.as.query(api.api.steps.forProject, {
      project: 'demo',
    });
    expect(steps.map(step => [step.tool, step.agent, step.kind])).toEqual([
      ['add_item', 'sub 2', 'edit'],
      ['claim_shard', 'sub 2', 'coordinate'],
      ['create_shards', 'CLI key', 'coordinate'],
    ]);
  });

  test('agents of one app each show by the name they pass to any tool', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const { apiKey } = await t.action(internal.model.mcp.createApiKeyForUser, {
      userId: alice.userId,
    });
    await tool(t, apiKey, 'add_item', {
      project: 'demo',
      agent: 'lead',
      type: 'circle',
      scene: 'example',
      name: 'Ball',
    });
    const read = await tool(t, apiKey, 'get_project', {
      project: 'demo',
      agent: 'sub 1',
    });
    expect(read.isError).toBeFalsy();
    await tool(t, apiKey, 'update_item', {
      project: 'demo',
      agent: 'sub 2',
      id: 'Ball',
      values: { x: 10 },
    });
    await tool(t, apiKey, 'get_changes', { project: 'demo' });

    const steps = await alice.as.query(api.api.steps.forProject, {
      project: 'demo',
    });
    expect(steps.map(step => [step.tool, step.agent])).toEqual([
      ['get_changes', 'CLI key'],
      ['update_item', 'sub 2'],
      ['get_project', 'sub 1'],
      ['add_item', 'lead'],
    ]);
  });
});
