import { removeBackground } from '@motion-canvas/editor-react/actions';
import type { EditorItem } from '@motion-canvas/editor-react';
import { describe, expect, test, vi } from 'vite-plus/test';
import { internal } from '../_generated/api';
import { setup, signIn, type Test } from './test.setup';

// R2 isn't reachable in tests: a map of keys stands in for the bucket.
const bucket = vi.hoisted(
  () => new Map<string, { size: number; contentType: string }>(),
);
vi.mock('../lib/media', async original => ({
  ...(await original<typeof import('../lib/media')>()),
  r2: {
    getMetadata: async (_: unknown, key: string) => {
      const object = bucket.get(key);
      return object ? { key, ...object } : null;
    },
    deleteObject: async (_: unknown, key: string) => {
      bucket.delete(key);
    },
    store: async (
      _: unknown,
      bytes: Uint8Array,
      { key, type }: { key: string; type: string },
    ) => {
      bucket.set(key, { size: bytes.byteLength, contentType: type });
      return key;
    },
  },
}));

const photo: EditorItem = {
  id: 'photo',
  type: 'image',
  name: 'Photo',
  scene: 'example',
  hidden: false,
  layer: 'front',
  values: { src: '/api/media/u/original', width: 400 },
};

const context = { newId: () => 'k', fps: 60 };
const run = (
  item: EditorItem,
  args: Omit<Parameters<typeof removeBackground.apply>[1], 'id'>,
) => removeBackground.apply([item], { id: item.id, ...args }, context)[0];

describe('remove background', () => {
  test('a cutout takes the place of the file, and restore puts it back', () => {
    const cut = run(photo, { cutout: '/api/media/u/cutout' });
    expect(cut.values).toMatchObject({
      src: '/api/media/u/cutout',
      originalSrc: '/api/media/u/original',
    });
    // A second cutout keeps the first original.
    const again = run(cut, { cutout: '/api/media/u/better' });
    expect(again.values.originalSrc).toBe('/api/media/u/original');
    const back = run(again, { restore: true });
    expect(back.values).toMatchObject({
      src: '/api/media/u/original',
      originalSrc: '',
    });
  });

  test('a color is keyed out, and a cutout or restore takes the key off', () => {
    const keyed = run(photo, { color: '#00ff00', tolerance: 0.5 });
    expect(keyed.values).toMatchObject({
      src: '/api/media/u/original',
      effects: 'colorKey',
      'fx.colorKey.color': '#00ff00',
      'fx.colorKey.tolerance': 0.5,
      'fx.colorKey.softness': 0.1,
    });
    const cut = run(keyed, { cutout: '/api/media/u/cutout' });
    expect(cut.values).not.toHaveProperty('effects');
    expect(cut.values.src).toBe('/api/media/u/cutout');
    // Keying after a cutout keys the original.
    const rekeyed = run(cut, { color: '#ffffff' });
    expect(rekeyed.values).toMatchObject({
      src: '/api/media/u/original',
      originalSrc: '',
      effects: 'colorKey',
    });
    const back = run(rekeyed, { restore: true });
    expect(back.values).not.toHaveProperty('effects');
    expect(back.values).not.toHaveProperty('fx.colorKey.color');
  });

  test('wrong items and arguments are refused with what would work', () => {
    const rect = { ...photo, id: 'box', type: 'rect', name: 'Box' };
    expect(() => run(rect, { color: '#00ff00' })).toThrow(
      /only images and videos/,
    );
    expect(() => run(photo, {})).toThrow(/one of `cutout`, `color`/);
    expect(() =>
      run(photo, { color: '#00ff00', cutout: '/api/media/u/cutout' }),
    ).toThrow(/one of/);
    expect(() => run(photo, { color: 'green' })).toThrow(/hex color/);
    expect(() => run(photo, { cutout: '/x', softness: 0.2 })).toThrow(
      /go with `color`/,
    );
    expect(() => run(photo, { restore: true })).toThrow(/already/);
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

describe('remove_background over MCP', () => {
  test('an agent keys out a color, uploads a cutout and restores', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'image',
      scene: 'example',
      id: 'photo',
      name: 'Photo',
      values: { src: 'https://example.com/photo.jpg' },
    });

    const keyed = await tool(t, key, 'remove_background', {
      project: 'demo',
      id: 'Photo',
      color: '#ffffff',
    });
    expect(keyed.isError).toBeFalsy();
    expect(keyed.structuredContent.items[0].values).toMatchObject({
      effects: 'colorKey',
      'fx.colorKey.color': '#ffffff',
    });

    const png = btoa(String.fromCharCode(137, 80, 78, 71, 9, 9, 9));
    const cut = await tool(t, key, 'remove_background', {
      project: 'demo',
      id: 'photo',
      data: `data:image/png;base64,${png}`,
    });
    expect(cut.isError).toBeFalsy();
    const values = cut.structuredContent.items[0].values;
    expect(values.src).toMatch(/^\/api\/media\//);
    expect(values.originalSrc).toBe('https://example.com/photo.jpg');
    expect(values).not.toHaveProperty('effects');

    const font = await tool(t, key, 'remove_background', {
      project: 'demo',
      id: 'photo',
      data: btoa('not a picture'),
      type: 'font/woff2',
    });
    expect(font.isError).toBe(true);

    const back = await tool(t, key, 'remove_background', {
      project: 'demo',
      id: 'photo',
      restore: true,
    });
    expect(back.structuredContent.items[0].values).toMatchObject({
      src: 'https://example.com/photo.jpg',
    });
    expect(back.structuredContent.items[0].values).not.toHaveProperty(
      'originalSrc',
    );
  });
});
