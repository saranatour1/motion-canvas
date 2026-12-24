import { describe, expect, it } from 'vite-plus/test';
import { parseCues, serializeCues } from '../items/captions';
import { defaultItemTypes } from '../items/defaults';
import { cutSpan, takeParts, wordFrames } from '../items/transcript';
import type { EditorItem } from '../items/types';
import { item } from '../testing/fixtures';
import { cutWordsAction, restoreWordsAction } from './transcript';

let next = 0;
const context = {
  newId: () => `new${++next}`,
  fps: 10,
  sceneLength: () => 100,
  itemType: (type: string) => defaultItemTypes.find(each => each.type === type),
};

const words = [
  { start: 0, end: 0.4, text: 'So' },
  { start: 0.5, end: 0.8, text: 'um', filler: true },
  { start: 1, end: 1.5, text: 'hello' },
  { start: 6, end: 7, text: 'later' },
];

const project = (): EditorItem[] => [
  {
    ...item('talk', { src: 'a.mp4', start: 0 }),
    type: 'video',
    name: 'Talk',
  },
  { ...item('title'), clip: { start: 60, end: 80 } },
  {
    ...item('captions', {
      cues: serializeCues([{ start: 6, end: 7, text: 'later' }]),
    }),
    type: 'captions',
  },
];

const clips = (items: readonly EditorItem[]) =>
  items
    .filter(each => each.clip)
    .map(each => [each.id, each.clip, each.values.start]);

describe('transcript edits', () => {
  it('cuts in the pauses around the words', () => {
    expect(cutSpan(words, 1, 1)).toEqual({ from: 0.45, to: 0.9 });
    expect(cutSpan(words, 0, 0).from).toBe(0);
    expect(cutSpan(words, 3, 3).to).toBe(7.15);
  });

  it('cuts words out and ripples everything after them', () => {
    const cut = cutWordsAction.apply(
      project(),
      { item: 'Talk', ranges: [cutSpan(words, 1, 1)] },
      context,
    );
    expect(clips(cut)).toEqual([
      ['talk', { start: 0, end: 5 }, 0],
      [expect.any(String), { start: 5, end: 96 }, 0.9],
      ['title', { start: 56, end: 76 }, undefined],
    ]);
    expect(
      parseCues(cut.find(each => each.id === 'captions')?.values.cues),
    ).toEqual([{ start: 5.6, end: 6.6, text: 'later' }]);
    const parts = takeParts(cut, 'main', 'a.mp4', 100, 10);
    expect(wordFrames(parts, words[1], 10)).toBeNull();
    expect(wordFrames(parts, words[2], 10)).toEqual({ start: 6, end: 11 });
  });

  it('puts cut words back where they were, joining the parts again', () => {
    const cut = cutWordsAction.apply(
      project(),
      { item: 'talk', ranges: [cutSpan(words, 1, 1)] },
      context,
    );
    const back = restoreWordsAction.apply(
      cut,
      { item: 'talk', ...cutSpan(words, 1, 1), words: [words[1]] },
      context,
    );
    expect(clips(back)).toEqual([
      ['talk', { start: 0, end: 100 }, 0],
      ['title', { start: 60, end: 80 }, undefined],
    ]);
    expect(
      parseCues(back.find(each => each.id === 'captions')?.values.cues),
    ).toEqual([
      {
        start: 0.5,
        end: 0.9,
        text: 'um',
        words: [{ start: 0.5, end: 0.8, text: 'um' }],
      },
      { start: 6, end: 7, text: 'later' },
    ]);
    expect(() =>
      restoreWordsAction.apply(back, { item: 'talk', from: 1, to: 2 }, context),
    ).toThrow('already play');
  });

  it('restores words from the middle of a long cut as a part of their own', () => {
    const cut = cutWordsAction.apply(
      project(),
      { item: 'talk', ranges: [{ from: 1, to: 5 }] },
      context,
    );
    const back = restoreWordsAction.apply(
      cut,
      { item: 'talk', from: 2, to: 3 },
      context,
    );
    expect(clips(back)).toEqual([
      ['talk', { start: 0, end: 10 }, 0],
      [expect.any(String), { start: 10, end: 20 }, 2],
      [expect.any(String), { start: 20, end: 70 }, 5],
      ['title', { start: 30, end: 50 }, undefined],
    ]);
  });
});
