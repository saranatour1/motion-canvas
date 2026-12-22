import { describe, expect, test } from 'vite-plus/test';
import { compile, elementsOf } from './compile';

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
