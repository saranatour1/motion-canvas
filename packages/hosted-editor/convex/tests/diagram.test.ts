import { addDiagram } from '@motion-canvas/editor-react/actions';
import type { EditorItem } from '@motion-canvas/editor-react';
import { describe, expect, test } from 'vite-plus/test';

// The diagram action reads text and lays out shapes and connectors. It runs
// for agents here as it does in the editor.

let count = 0;
const context = { newId: () => `id${++count}`, fps: 60 };
const build = (text: string, args: Record<string, unknown> = {}) =>
  addDiagram.apply([], { scene: 'example', text, ...args }, context);

const shapes = (items: EditorItem[]) =>
  items.filter(item => item.type === 'shape');
const connectors = (items: EditorItem[]) =>
  items.filter(item => item.type === 'connector');
const byName = (items: EditorItem[], name: string) =>
  items.find(item => item.name === name)!;

describe('diagram.add', () => {
  test('reads plain lines and joins the steps in order', () => {
    const items = build('Idea -> Plan -> Build');
    expect(shapes(items).map(item => item.name)).toEqual([
      'Idea',
      'Plan',
      'Build',
    ]);
    const links = connectors(items);
    expect(links.map(link => link.name)).toEqual([
      'Idea → Plan',
      'Plan → Build',
    ]);
    const idea = byName(items, 'Idea');
    const plan = byName(items, 'Plan');
    expect(links[0].values).toMatchObject({ from: idea.id, to: plan.id });
    // It flows down by default, centered on the canvas.
    expect(Number(plan.values.y)).toBeGreaterThan(Number(idea.values.y));
    expect(idea.values.x).toBe(plan.values.x);
    expect(Number(plan.values.y)).toBe(0);
  });

  test('reads Mermaid shapes, link styles and labels', () => {
    const items = build(`flowchart LR
      A[Start] --> B{Ok?}
      B -->|yes| C((Done))
      B -. no .-> D(Retry)
      D ==> A
      %% a comment
      classDef hot fill:#f00`);
    expect(shapes(items).map(item => [item.name, item.values.figure])).toEqual(
      expect.arrayContaining([
        ['Start', 'rectangle'],
        ['Ok?', 'diamond'],
        ['Done', 'ellipse'],
        ['Retry', 'rectangle'],
      ]),
    );
    // Left to right.
    expect(Number(byName(items, 'Ok?').values.x)).toBeGreaterThan(
      Number(byName(items, 'Start').values.x),
    );
    expect(byName(items, 'Retry → Start').values).toMatchObject({
      lineWidth: 12,
      // A loop back curves around the steps in between.
      path: 'curved',
    });
    expect(byName(items, 'Ok? → Retry').values.lineStyle).toBe('dashed');
    const labels = items.filter(item => item.type === 'text');
    expect(labels.map(item => item.values.text).sort()).toEqual(['no', 'yes']);
  });

  test('fans out with &, and keeps dashes inside labels', () => {
    const items = build('A[Sign-in] --> B & C\nB --- C');
    expect(shapes(items).map(item => item.name)).toEqual(['Sign-in', 'B', 'C']);
    expect(connectors(items)).toHaveLength(3);
    expect(byName(items, 'B → C').values.endArrow).toBe(false);
  });

  test('scales a big diagram down to fit the area', () => {
    const steps = Array.from({ length: 20 }, (_, index) => `Step ${index}`);
    const items = build(steps.join(' -> '), { width: 1600, height: 900 });
    const ys = shapes(items).map(item => Number(item.values.y));
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(900);
    expect(Number(shapes(items)[0].values.fontSize)).toBeLessThan(40);
  });

  test('reveals one step after another', () => {
    const items = build('A -> B', { reveal: 1 });
    const [a, b] = shapes(items);
    expect(a.keyframes?.map(keyframe => keyframe.frame)).toEqual([0, 30]);
    // B's link is drawn first, then B comes in.
    expect(b.keyframes?.map(keyframe => keyframe.frame)).toEqual([90, 120]);
    expect(
      connectors(items)[0].keyframes?.map(keyframe => [
        keyframe.frame,
        keyframe.values.end,
      ]),
    ).toEqual([
      [60, 0],
      [90, 1],
    ]);
  });

  test('refuses text without nodes', () => {
    expect(() => build('flowchart TD\n%% nothing')).toThrow('no nodes');
  });
});
