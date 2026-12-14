import { setEffect } from '@motion-canvas/editor-react/actions';
import type { EditorItem } from '@motion-canvas/editor-react';
import {
  EFFECTS,
  effectProps,
  withEffect,
  withoutEffect,
} from '@motion-canvas/editor-react/effects';
import { describe, expect, test } from 'vite-plus/test';
import { internal } from '../_generated/api';
import { setup, signIn, type Test } from './test.setup';

const rect: EditorItem = {
  id: 'box',
  type: 'rect',
  name: 'Box',
  scene: 'example',
  hidden: false,
  layer: 'front',
  values: { width: 200 },
};

const context = { newId: () => 'k', fps: 60 };

describe('effects', () => {
  test('every effect has a unique id and a way to draw', () => {
    const ids = EFFECTS.map(effect => effect.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const effect of EFFECTS) {
      expect(Boolean(effect.glsl) !== Boolean(effect.canvas)).toBe(true);
      for (const param of effect.params) {
        if (effect.glsl) expect(effect.glsl).toContain(`$${param.key}`);
      }
    }
  });

  test('a new effect starts at its defaults, last in the list', () => {
    const [item] = setEffect.apply(
      [rect],
      { id: 'box', effect: 'glow' },
      context,
    );
    const [next] = setEffect.apply(
      [item],
      { id: 'box', effect: 'vignette', values: { amount: 0.8 } },
      context,
    );
    expect(next.values).toMatchObject({
      width: 200,
      effects: 'glow,vignette',
      'fx.glow.radius': 24,
      'fx.vignette.amount': 0.8,
      'fx.vignette.mode': 'darken',
    });
  });

  test('an effect moves, changes and comes off with its keyframes', () => {
    let item = withEffect(
      rect,
      EFFECTS.find(e => e.id === 'glow')!,
    );
    item = withEffect(
      item,
      EFFECTS.find(e => e.id === 'blur')!,
    );
    [item] = setEffect.apply(
      [item],
      { id: 'box', effect: 'blur', position: 0, values: { radius: 3 } },
      context,
    );
    expect(item.values.effects).toBe('blur,glow');
    expect(item.values['fx.blur.radius']).toBe(3);

    item = {
      ...item,
      keyframes: [
        {
          id: 'a',
          frame: 0,
          values: { 'fx.glow.radius': 0, x: 0 },
          easing: 'linear',
        },
        {
          id: 'b',
          frame: 30,
          values: { 'fx.glow.radius': 50 },
          easing: 'linear',
        },
      ],
    };
    const off = withoutEffect(item, 'glow');
    expect(off.values.effects).toBe('blur');
    expect(Object.keys(off.values)).not.toContain('fx.glow.radius');
    expect(off.keyframes).toEqual([
      { id: 'a', frame: 0, values: { x: 0 }, easing: 'linear' },
    ]);
    expect(withoutEffect(off, 'blur').values).not.toHaveProperty('effects');
  });

  test('wrong names and values are refused with what would work', () => {
    expect(() =>
      setEffect.apply([rect], { id: 'box', effect: 'sparkle' }, context),
    ).toThrow(/no effect named sparkle.*glow/);
    expect(() =>
      setEffect.apply(
        [rect],
        { id: 'box', effect: 'glow', values: { size: 3 } },
        context,
      ),
    ).toThrow(/no parameter size.*radius/);
    expect(() =>
      setEffect.apply(
        [rect],
        { id: 'box', effect: 'glow', values: { color: 'red' } },
        context,
      ),
    ).toThrow(/hex color/);
  });

  test('effects become a shader, a blur and a shadow on the node', () => {
    let item = rect;
    for (const id of ['dropShadow', 'chromaticAberration', 'blur', 'glow']) {
      item = withEffect(
        item,
        EFFECTS.find(effect => effect.id === id)!,
      );
    }
    const props = effectProps(item.values, 1.5, 2);
    expect(props['filters.blur']).toBe(8);
    expect(props.shadowBlur).toBe(20);
    expect(props.shadowOffset).toEqual([0, 12]);
    const shader = props.shaders as {
      fragment: string;
      uniforms: Record<string, unknown>;
    };
    expect(shader.fragment).toContain('vec4 fx_s2(vec2 uv)');
    expect(shader.fragment).toContain('outColor = fx_s2(sourceUV)');
    expect(shader.uniforms).toMatchObject({
      fx_time: 1.5,
      fx_scale: 2,
      fx1_amount: 6,
      fx2_radius: 24,
      fx2_color: [1, 1, 1, 1],
    });
    // Room for the glow, the widest effect.
    expect(props.cachePadding).toBe(26);
    expect(effectProps(rect.values, 0, 1).shaders).toEqual([]);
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

describe('effects over MCP', () => {
  test('an agent lists effects, adds a wipe and animates it', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);

    const reveal = (await tool(t, key, 'list_effects', { group: 'reveal' }))
      .structuredContent.effects;
    expect(reveal.map((effect: { id: string }) => effect.id)).toContain(
      'evolve',
    );

    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'rect',
      scene: 'example',
      id: 'box',
    });
    const added = await tool(t, key, 'set_effect', {
      project: 'demo',
      id: 'box',
      effect: 'evolve',
      values: { angle: 90 },
    });
    expect(added.isError).toBeFalsy();
    await tool(t, key, 'set_keyframes', {
      project: 'demo',
      id: 'box',
      keyframes: [
        { time: 0, values: { 'fx.evolve.progress': 0 } },
        { time: 1, values: { 'fx.evolve.progress': 1 } },
      ],
    });
    const project = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(project.items[0]).toMatchObject({
      values: { effects: 'evolve', 'fx.evolve.angle': 90 },
      keyframes: 2,
    });

    const wrong = await tool(t, key, 'set_effect', {
      project: 'demo',
      id: 'box',
      effect: 'nope',
    });
    expect(wrong.isError).toBe(true);
  });
});
