import {
  addSketch,
  drawSketch,
  followPath,
  pointWithSketch,
  scribbleWipe,
} from '@motion-canvas/editor-react/actions';
import {
  checkChange,
  defaultItemTypes,
} from '@motion-canvas/editor-react/item-types';
import type { EditorItem } from '@motion-canvas/editor-react';
import { describe, expect, test } from 'vite-plus/test';

let count = 0;
const context = {
  newId: () => `id${++count}`,
  fps: 60,
  itemType: (type: string) => defaultItemTypes.find(kind => kind.type === type),
  label: (type: string) =>
    defaultItemTypes.find(kind => kind.type === type)?.label,
};
const scenes = ['intro', 'outro'];

const valid = (before: EditorItem[], after: EditorItem[]) =>
  expect(() =>
    checkChange(before, after, defaultItemTypes, scenes),
  ).not.toThrow();

const stroke = () =>
  addSketch.apply(
    [],
    {
      scene: 'intro',
      shape: 'pen',
      points: [
        [100, 100],
        [200, 150],
        [300, 100],
      ],
      id: 'pen',
    },
    context,
  );

describe('sketch.add', () => {
  test('centers a pen stroke on its points', () => {
    const items = stroke();
    valid([], items);
    expect(items[0]).toMatchObject({
      id: 'pen',
      type: 'sketch',
      name: 'Sketch 1',
      values: { shape: 'pen', x: 200, y: 125, points: '-100,-25 0,25 100,-25' },
    });
  });

  test('draws boxed shapes from a center and a size', () => {
    const items = addSketch.apply(
      [],
      {
        scene: 'intro',
        shape: 'ellipse',
        x: 10,
        y: 20,
        width: 300,
        height: 100,
      },
      context,
    );
    valid([], items);
    expect(items[0].values).toMatchObject({ x: 10, y: 20, width: 300 });
  });

  test('refuses a line without two points', () => {
    expect(() =>
      addSketch.apply(
        [],
        { scene: 'intro', shape: 'arrow', points: [[0, 0]] },
        context,
      ),
    ).toThrow('two points');
  });

  test('can draw itself on when it is added', () => {
    const [item] = addSketch.apply(
      [],
      {
        scene: 'intro',
        shape: 'rectangle',
        drawAt: 1,
        drawFor: 0.5,
      },
      context,
    );
    expect(item.keyframes?.map(key => [key.frame, key.values.end])).toEqual([
      [60, 0],
      [90, 1],
    ]);
  });
});

describe('sketch.draw', () => {
  test('erases from the start of the line', () => {
    const [item] = drawSketch.apply(
      stroke(),
      { id: 'pen', mode: 'off', time: 2, duration: 1 },
      context,
    );
    expect(item.keyframes?.map(key => [key.frame, key.values.start])).toEqual([
      [120, 0],
      [180, 1],
    ]);
  });

  test('only animates sketches', () => {
    expect(() =>
      drawSketch.apply(
        [{ ...stroke()[0], type: 'rect' }],
        { id: 'pen', time: 0 },
        context,
      ),
    ).toThrow('not a sketch');
  });
});

describe('sketch.point and sketch.follow', () => {
  test('a pointer rides the tip of the line from start to end', () => {
    const before = stroke();
    const items = pointWithSketch.apply(
      before,
      { id: 'pen', time: 0, duration: 1, pace: 'steady' },
      context,
    );
    valid(before, items);
    const pointer = items.find(item => item.type === 'pointer')!;
    expect(pointer.clip).toEqual({ start: 0, end: 90 });
    const keys = pointer.keyframes!;
    expect(keys[0].values).toMatchObject({ x: 100, y: 100 });
    expect(keys.at(-1)!.values).toMatchObject({ x: 300, y: 100 });
    expect(keys.at(-1)!.frame).toBe(60);
  });

  test('moves any item along a moved and scaled sketch', () => {
    const items = followPath.apply(
      [
        {
          ...stroke()[0],
          values: { ...stroke()[0].values, x: 0, y: 0, scale: 2 },
        },
        {
          id: 'logo',
          type: 'rect',
          name: 'Logo',
          scene: 'intro',
          hidden: false,
          layer: 'front',
          values: {},
        },
      ],
      { id: 'Logo', path: 'pen', time: 1 },
      context,
    );
    const logo = items.find(item => item.id === 'logo')!;
    expect(logo.keyframes![0].values).toMatchObject({ x: -200, y: -50 });
    expect(logo.keyframes!.at(-1)!.values).toMatchObject({ x: 200, y: -50 });
  });
});

describe('sketch.wipe', () => {
  test('covers and uncovers within a scene', () => {
    const items = scribbleWipe.apply(
      [],
      { scene: 'intro', time: 2, duration: 1 },
      context,
    );
    valid([], items);
    expect(items).toHaveLength(1);
    expect(items[0].clip).toEqual({ start: 90, end: 150 });
    expect(items[0].values).toMatchObject({ shape: 'scribble', width: 1920 });
  });

  test('covers the end of one scene and uncovers the next', () => {
    const items = scribbleWipe.apply(
      [],
      { scene: 'intro', time: 4, duration: 1, nextScene: 'outro' },
      context,
    );
    valid([], items);
    const [cover, uncover] = items;
    expect(cover).toMatchObject({
      scene: 'intro',
      clip: { start: 210, end: 241 },
    });
    expect(uncover).toMatchObject({
      scene: 'outro',
      clip: { start: 0, end: 30 },
    });
    expect(uncover.values.seed).toBe(cover.values.seed);
    expect(uncover.keyframes?.map(key => key.values.start)).toEqual([0, 1]);
  });
});
