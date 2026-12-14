import { styleRecording } from '@motion-canvas/editor-react/actions';
import type { EditorItem } from '@motion-canvas/editor-react';
import { describe, expect, test } from 'vite-plus/test';
import { internal } from '../_generated/api';
import { setup, signIn, type Test } from './test.setup';

const video: EditorItem = {
  id: 'rec',
  type: 'video',
  name: 'Recording',
  scene: 'example',
  hidden: false,
  layer: 'front',
  values: { src: 'https://example.com/a.mp4', width: 640, x: 300, scale: 2 },
};

const title: EditorItem = {
  id: 'title',
  type: 'text',
  name: 'Title',
  scene: 'example',
  hidden: false,
  layer: 'front',
  values: {},
};

const context = { newId: () => 'bg', fps: 60 };

describe('styling a screen recording', () => {
  test('centers and rounds the video, with a shadow and a backdrop behind', () => {
    const items = styleRecording.apply([title, video], { id: 'rec' }, context);
    expect(items.map(item => item.id)).toEqual(['bg', 'title', 'rec']);
    expect(items[0]).toMatchObject({
      type: 'backdrop',
      scene: 'example',
      layer: 'back',
    });
    // 8% of a 1920 x 1080 scene around a 16:9 video: the height is what
    // limits it.
    expect(items[2].values).toMatchObject({
      x: 0,
      y: 0,
      scale: 1,
      width: 1613,
      radius: 20,
      effects: 'dropShadow',
      'fx.dropShadow.blur': 67,
    });
  });

  test('fits a tall video by its height, without a shadow', () => {
    const [, styled] = styleRecording.apply(
      [video],
      { id: 'rec', aspect: 9 / 16, padding: 0.1, shadow: false, radius: 8 },
      context,
    );
    expect(styled.values.width).toBe(486);
    expect(styled.values.radius).toBe(8);
    expect(styled.values).not.toHaveProperty('effects');
  });

  test('changes the backdrop the scene has instead of adding another', () => {
    const once = styleRecording.apply([video], { id: 'rec' }, context);
    const twice = styleRecording.apply(
      once,
      { id: 'rec', backdrop: { look: 'color', color: '#111827' } },
      { ...context, newId: () => 'other' },
    );
    expect(twice.filter(item => item.type === 'backdrop')).toHaveLength(1);
    expect(twice[0].values).toEqual({ look: 'color', color: '#111827' });
  });

  test('only styles videos', () => {
    expect(() =>
      styleRecording.apply([title], { id: 'title' }, context),
    ).toThrow('not a video');
  });
});

describe('styling a screen recording over MCP', () => {
  test('an agent styles a video on a picture backdrop', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'video',
      scene: 'example',
      id: 'rec',
      values: { src: 'https://example.com/a.mp4' },
    });
    const result = await tool(t, key, 'style_recording', {
      project: 'demo',
      id: 'rec',
      backdrop: {
        look: 'image',
        src: 'https://example.com/city.jpg',
        blur: 12,
      },
    });
    expect(result.isError).toBeFalsy();
    const project = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(project.items[0]).toMatchObject({
      type: 'backdrop',
      values: { look: 'image', src: 'https://example.com/city.jpg', blur: 12 },
    });
    expect(project.items[1].values).toMatchObject({ radius: 20 });
  });
});

async function keyFor(t: Test, userId: string) {
  const { apiKey } = await t.action(internal.model.mcp.createApiKeyForUser, {
    userId,
  });
  return apiKey;
}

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
