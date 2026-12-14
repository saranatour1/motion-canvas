import { defaultItemTypes } from '@motion-canvas/editor-react/item-types';
import { describe, expect, test } from 'vite-plus/test';

const code = defaultItemTypes.find(type => type.type === 'code')!;

function selection(lines: string) {
  return code.toProps?.({ ...code.defaults, lines }, 0)?.selection;
}

describe('code block', () => {
  test('highlights the listed lines, counted from 1', () => {
    expect(selection('2-4, 7')).toEqual([
      [
        [1, 0],
        [3, Infinity],
      ],
      [
        [6, 0],
        [6, Infinity],
      ],
    ]);
  });

  test('highlights every line when none is listed', () => {
    expect(selection('')).toEqual([
      [
        [0, 0],
        [Infinity, Infinity],
      ],
    ]);
    expect(selection('nonsense')).toEqual(selection(''));
  });

  test('draws plain until the colors have loaded', () => {
    const props = code.toProps?.({ ...code.defaults }, 0);
    expect(props?.highlighter).toBeNull();
    expect(props?.fill).toBe('#ffffff');
  });

  test('has a language, a theme and highlighted lines to set', () => {
    const keys = code.fields.map(field => field.key);
    expect(keys).toEqual(
      expect.arrayContaining(['language', 'theme', 'lines']),
    );
  });
});
