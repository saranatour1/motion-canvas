import { describe, expect, it } from 'vite-plus/test';
import { keepCutsAction } from '../actions/transcript';
import { item } from '../testing/fixtures';
import { choicesOf, suggestCuts } from './cuts';
import { defaultItemTypes } from './defaults';
import { takeParts } from './transcript';
import type { EditorItem } from './types';

const said = (text: string, gaps: Record<number, number> = {}) => {
  let time = 0;
  return text.split(' ').map((word, index) => {
    time += gaps[index] ?? 0.1;
    const start = time;
    time += 0.3;
    return { start, end: time, text: word };
  });
};

const video = (): EditorItem[] => [
  { ...item('talk', { src: 'a.mp4', start: 0 }), type: 'video', name: 'Talk' },
];

const partsOf = (items: readonly EditorItem[]) =>
  takeParts(items, 'main', 'a.mp4', 1000, 10);

const kinds = (
  words: ReturnType<typeof said>,
  level?: (time: number) => number,
) =>
  suggestCuts(words, partsOf(video()), 10, { pause: 0.8, level }).map(each => [
    each.kind,
    each.first,
    each.last,
  ]);

describe('suggested cuts', () => {
  it('finds fillers, joining ones said together', () => {
    expect(kinds(said('so um uh we start'))).toEqual([['filler', 1, 2]]);
  });

  it('shortens long pauses to 0.3 s and cuts sound with no words', () => {
    const words = said('one two three', { 1: 1.2, 2: 0.5 });
    const pauses = suggestCuts(words, partsOf(video()), 10, { pause: 0.8 });
    expect(pauses.map(each => [each.kind, each.first])).toEqual([['pause', 1]]);
    expect(pauses[0].to - pauses[0].from).toBeCloseTo(0.9);
    expect(kinds(words, () => 0.5)).toEqual([
      ['sound', 1, 0],
      ['sound', 2, 1],
    ]);
  });

  it('cuts the earlier tries of a line said again', () => {
    expect(kinds(said('we can see that we can see that it works'))).toEqual([
      ['retake', 0, 3],
    ]);
    expect(kinds(said('I think I think so'))).toEqual([['retake', 0, 1]]);
    expect(kinds(said('very very good'))).toEqual([]);
  });

  it('stops suggesting what is cut or kept', () => {
    const words = said('so um we start');
    const parts = partsOf(video());
    const [filler] = suggestCuts(words, parts, 10, { pause: 0.8 });
    const kept = keepCutsAction.apply(
      video(),
      { item: 'Talk', keys: [filler.key] },
      {
        newId: () => 'new',
        fps: 10,
        sceneLength: () => 1000,
        itemType: (type: string) =>
          defaultItemTypes.find(each => each.type === type),
      },
    );
    expect(choicesOf(kept, partsOf(kept)).kept).toEqual([filler.key]);
    expect(
      suggestCuts(
        words,
        partsOf(kept),
        10,
        { pause: 0.8 },
        choicesOf(kept, partsOf(kept)),
      ),
    ).toEqual([]);
  });
});
