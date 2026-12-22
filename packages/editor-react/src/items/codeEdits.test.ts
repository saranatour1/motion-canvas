import { describe, expect, test } from 'vite-plus/test';
import {
  canResize,
  movedValues,
  sizedValues,
  withTweenValue,
  withValues,
} from './codeEdits';
import type { CodeElement, CodeValue } from './sceneRunner';

const SOURCE = `<Rect x={10} fill="#fff" radius={size}><Txt text="Hi" /></Rect>`;

function at(text: string) {
  return SOURCE.indexOf(text);
}

const ELEMENTS: CodeElement[] = [
  {
    tag: 'Rect',
    line: 1,
    start: 0,
    at: at('>'),
    attributes: [
      { name: 'x', start: at('x='), end: at('x=') + 6, value: 10 },
      {
        name: 'fill',
        start: at('fill'),
        end: at('fill') + 11,
        value: '#fff',
      },
      {
        name: 'radius',
        start: at('radius'),
        end: at('radius') + 13,
        value: null,
      },
    ],
    tweens: [],
  },
  {
    tag: 'Txt',
    line: 1,
    start: at('<Txt'),
    at: at('Hi"') + 3,
    attributes: [
      { name: 'text', start: at('text'), end: at('text') + 9, value: 'Hi' },
    ],
    tweens: [],
  },
];

const slice = (
  source: string,
  { start, end }: { start: number; end: number },
) => source.slice(start, end);

describe('scene code edits', () => {
  test('replaces a prop and adds a missing one', () => {
    const edit = withValues(SOURCE, ELEMENTS, 0, { x: 125, y: -40.456 });
    expect(edit.source).toBe(
      `<Rect x={125} fill="#fff" radius={size} y={-40.46}><Txt text="Hi" /></Rect>`,
    );
    const [rect, txt] = edit.elements;
    for (const attribute of [...rect.attributes, ...txt.attributes]) {
      expect(slice(edit.source, attribute).startsWith(attribute.name)).toBe(
        true,
      );
    }
    expect(edit.source.slice(txt.at - 9, txt.at)).toBe('text="Hi"');
    expect(edit.source.slice(rect.at - 10, rect.at)).toBe('y={-40.46}');
    const again = withValues(edit.source, edit.elements, 0, { width: 9 });
    expect(again.source).toContain('y={-40.46} width={9}>');
    expect(rect.attributes.find(({ name }) => name === 'y')?.value).toBe(
      -40.456,
    );
  });

  test('writes strings safely and keeps later edits lined up', () => {
    const first = withValues(SOURCE, ELEMENTS, 1, { text: 'Say "hi"' });
    expect(first.source).toContain(`text={"Say \\"hi\\""}`);
    const second = withValues(first.source, first.elements, 0, {
      fill: '#000000',
    });
    const third = withValues(second.source, second.elements, 1, {
      text: 'Bye',
    });
    expect(third.source).toBe(
      `<Rect x={10} fill="#000000" radius={size}><Txt text="Bye" /></Rect>`,
    );
  });

  test('moves by x and y, or by position, but not by code', () => {
    expect(movedValues(ELEMENTS[0], 5, 0)).toEqual({ x: 15 });
    expect(movedValues(ELEMENTS[1], 0, 7)).toEqual({ y: 7 });
    const placed: CodeElement = {
      ...ELEMENTS[1],
      attributes: [{ name: 'position', start: 0, end: 0, value: [1, 2] }],
    };
    expect(movedValues(placed, 3, 4)).toEqual({ position: [4, 6] });
    const coded: CodeElement = {
      ...ELEMENTS[1],
      attributes: [{ name: 'x', start: 0, end: 0, value: null }],
    };
    expect(movedValues(coded, 3, 4)).toBeNull();
    expect(canResize(ELEMENTS[0])).toBe(true);
    expect(
      canResize({
        ...ELEMENTS[0],
        attributes: [{ name: 'size', start: 0, end: 0, value: 40 }],
      }),
    ).toBe(true);
    expect(
      canResize({
        ...ELEMENTS[0],
        attributes: [{ name: 'size', start: 0, end: 0, value: null }],
      }),
    ).toBe(false);
  });

  test('resizes by width and height, or by size', () => {
    expect(sizedValues(ELEMENTS[0], 10, 20)).toEqual({ width: 10, height: 20 });
    const circle: CodeElement = {
      ...ELEMENTS[0],
      attributes: [{ name: 'size', start: 0, end: 0, value: 40 }],
    };
    expect(sizedValues(circle, 50, 50)).toEqual({ size: 50 });
    expect(sizedValues(circle, 50, 60)).toEqual({ size: [50, 60] });
  });

  test('changes the values an animation goes to, keeping the quotes', () => {
    const source = `<Circle ref={dot} fill="red" />;\nyield* dot().fill('blue', 1).to('#000', 2);`;
    const spot = (text: string) => source.indexOf(text);
    const range = (
      text: string,
      name: string,
      value: CodeValue,
      length = text.length,
    ) => ({ name, start: spot(text), end: spot(text) + length, value });
    const elements: CodeElement[] = [
      {
        tag: 'Circle',
        line: 1,
        start: 0,
        at: spot('"red"') + 5,
        attributes: [range('fill="red"', 'fill', 'red')],
        tweens: [
          {
            name: 'fill',
            line: 2,
            value: range("'blue'", 'fill', 'blue'),
            seconds: range('1)', 'seconds', 1, 1),
          },
          {
            name: 'fill',
            line: 2,
            value: range("'#000'", 'fill', '#000'),
            seconds: range('2)', 'seconds', 2, 1),
          },
        ],
      },
    ];
    const first = withTweenValue(source, elements, 0, 0, 'value', '#00ff00');
    const second = withTweenValue(
      first.source,
      first.elements,
      0,
      1,
      'seconds',
      0.5,
    );
    const third = withValues(second.source, second.elements, 0, {
      fill: '#123456',
    });
    expect(third.source).toBe(
      `<Circle ref={dot} fill="#123456" />;\nyield* dot().fill('#00ff00', 1).to('#000', 0.5);`,
    );
    const [tween] = third.elements[0].tweens;
    expect(third.source.slice(tween.value.start, tween.value.end)).toBe(
      "'#00ff00'",
    );
    expect(tween.value.value).toBe('#00ff00');
  });
});
