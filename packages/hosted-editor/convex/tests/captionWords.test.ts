import { captionAt, timedWords } from '@motion-canvas/editor-react/captions';
import { describe, expect, test } from 'vite-plus/test';

const cue = {
  start: 1,
  end: 4,
  text: 'one two three four',
  words: [
    { start: 1, end: 1.5, text: 'one' },
    { start: 1.5, end: 2, text: 'two' },
    { start: 2.5, end: 3, text: 'three' },
    { start: 3, end: 4, text: 'four' },
  ],
};

describe('caption words', () => {
  test('a whole line, with the word being spoken lit', () => {
    expect(captionAt([cue], 2.2, { highlightWord: true })).toEqual({
      start: 1,
      // "two" stays lit in the gap before "three".
      words: [
        { text: 'one' },
        { text: 'two', on: true },
        { text: 'three' },
        { text: 'four' },
      ],
    });
    expect(captionAt([cue], 2.2, {})?.words.some(word => word.on)).toBe(false);
    expect(captionAt([cue], 5, {})).toBeNull();
  });

  test('a few words at a time', () => {
    const show = { display: 'words', wordsAtOnce: 2 };
    expect(captionAt([cue], 1.2, show)).toEqual({
      start: 1,
      words: [{ text: 'one' }, { text: 'two' }],
    });
    expect(captionAt([cue], 2.6, show)).toEqual({
      start: 2.5,
      words: [{ text: 'three' }, { text: 'four' }],
    });
    expect(
      captionAt([cue], 3.5, { display: 'words', wordsAtOnce: 1 })?.words,
    ).toEqual([{ text: 'four' }]);
  });

  test('lines without word times share their time by word length', () => {
    const words = timedWords({ start: 0, end: 6, text: 'a bb' });
    expect(words).toEqual([
      { start: 0, end: 2.4, text: 'a' },
      { start: 2.4, end: 6, text: 'bb' },
    ]);
  });
});
