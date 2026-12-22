import { describe, expect, test } from 'vite-plus/test';
import { compile, elementsOf, scenesOf } from './compile';

const SOURCE = `import { Rect, Txt, makeScene2D } from '@motion-canvas/2d';

export default makeScene2D(function* (view) {
  view.add(
    <Rect x={-120} y={40} width={320} fill="#f97316" radius={size}>
      <Txt text={'Hi'} position={[10, 20]} />
    </Rect>,
  );
  for (const at of [1, 2]) view.add(<Rect x={at} />);
});
`;

describe('scene code elements', () => {
  test('lists each element with its literal props', () => {
    const [rect, txt, loop] = elementsOf(SOURCE);
    expect(rect.tag).toBe('Rect');
    expect(rect.line).toBe(5);
    expect(SOURCE.slice(rect.at - 13, rect.at)).toBe('radius={size}');
    expect(SOURCE.slice(rect.start, rect.start + 5)).toBe('<Rect');
    expect(
      Object.fromEntries(
        rect.attributes.map(({ name, value }) => [name, value]),
      ),
    ).toEqual({ x: -120, y: 40, width: 320, fill: '#f97316', radius: null });
    const fill = rect.attributes.find(({ name }) => name === 'fill');
    expect(fill && SOURCE.slice(fill.start, fill.end)).toBe('fill="#f97316"');
    expect(txt.attributes.map(({ value }) => value)).toEqual(['Hi', [10, 20]]);
    expect(loop.attributes[0].value).toBeNull();
  });

  test('tags each element with its place in the list', () => {
    const code = compile(SOURCE);
    expect(code).toMatch(/__element: 0/);
    expect(code).toMatch(/__element: 1/);
    expect(code).toMatch(/__element: 2/);
    expect(code).toMatch(/__guardLoop\(9\)/);
  });

  test('lists the animations of each element, by ref or by variable', () => {
    const source = `export default makeScene2D(function* (view) {
  const box = createRef<Rect>();
  const dot = <Circle size={40} />;
  view.add(<Rect ref={box} />);
  view.add(dot);
  yield* all(box().fill('red', 1).to('#000', 2), dot.position.x(-50, 0.5));
  yield* box().scale(2, speed);
  box().opacity(0);
  view.add(<Txt />);
  yield* box().rotation(angle, 1);
});
`;
    const [dot, box] = elementsOf(source);
    const text = ({ start, end }: { start: number; end: number }) =>
      source.slice(start, end);
    expect(
      box.tweens.map(({ name, line, value, seconds }) => [
        name,
        line,
        text(value),
        value.value,
        seconds?.value,
      ]),
    ).toEqual([
      ['fill', 6, "'red'", 'red', 1],
      ['fill', 6, "'#000'", '#000', 2],
      ['scale', 7, '2', 2, null],
      ['opacity', 8, '0', 0, undefined],
      ['rotation', 10, 'angle', null, 1],
    ]);
    expect(dot.tweens.map(({ name, value }) => [name, value.value])).toEqual([
      ['position.x', -50],
    ]);
  });
});

describe('scene code scenes', () => {
  const names = (source: string) =>
    scenesOf(source).map(({ key, index, scene }) => [
      key,
      index,
      scene.name,
      scene.line,
    ]);

  test('plays exported scenes in the order they are written', () => {
    expect(
      names(`import { makeScene2D } from '@motion-canvas/2d';
export const intro = makeScene2D(function* () {});
const helper = 1;
export const outro = makeScene2D(function* () {});
export default intro;
`),
    ).toEqual([
      ['intro', null, 'intro', 2],
      ['outro', null, 'outro', 4],
    ]);
  });

  test('plays a default list in its order', () => {
    expect(
      names(`const a = makeScene2D(function* () {});
const b = makeScene2D(function* () {});
export default [b, a];
`),
    ).toEqual([
      ['default', 0, 'b', 2],
      ['default', 1, 'a', 1],
    ]);
  });

  test('a single default scene is one scene', () => {
    expect(names(SOURCE)).toEqual([['default', null, 'scene', 3]]);
  });
});

describe('scene code transitions', () => {
  test('finds the transition a scene starts with', () => {
    const source = `const a = makeScene2D(function* (view) {
  yield* waitFor(1);
});
const b = makeScene2D(function* (view) {
  view.add(<Rect />);
  yield* slideTransition(Direction.Left, 0.8);
  yield* waitFor(1);
});
export default [a, b];
`;
    const [first, second] = scenesOf(source).map(({ scene }) => scene);
    expect(first.transition).toBeNull();
    expect(
      source.slice(first.transitionAt ?? 0).startsWith('yield* waitFor'),
    ).toBe(true);
    const { transition } = second;
    expect(
      transition && {
        name: transition.name,
        direction: transition.direction,
        seconds: transition.seconds,
        text: source.slice(transition.start, transition.end),
      },
    ).toEqual({
      name: 'slideTransition',
      direction: 'Left',
      seconds: 0.8,
      text: 'yield* slideTransition(Direction.Left, 0.8);',
    });
  });
});
