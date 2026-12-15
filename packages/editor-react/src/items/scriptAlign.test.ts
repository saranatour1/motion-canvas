import { describe, expect, it } from 'vite-plus/test';
import type { Cue } from './captions';
import { lineUpScript, matchWords, partsFromMarks } from './scriptAlign';

const timed = (text: string, start: number, step = 0.5): Cue => {
  const words = text.split(' ').map((word, index) => ({
    text: word,
    start: start + index * step,
    end: start + index * step + step * 0.8,
  }));
  return { start, end: words.at(-1)!.end, text, words };
};

describe('matchWords', () => {
  it('matches words in order, skipping extra ones', () => {
    expect(matchWords(['a', 'b', 'c'], ['a', 'um', 'b', 'c'])).toEqual([
      0, -1, 1, 2,
    ]);
  });
});

describe('lineUpScript', () => {
  const parts = ['Hello there, friends.', 'Today we build a video.'];

  it('times each part from the words that match it', () => {
    const cues = [
      timed('hello there friends', 1),
      timed('today we build a video', 4),
    ];
    const { times } = lineUpScript(parts, cues, 0, 10);
    expect(times.map(time => [time.part, time.start, time.heard])).toEqual([
      [0, 1, 1],
      [1, 4, 1],
    ]);
    expect(times[1].end).toBeCloseTo(6.4);
  });

  it('spells matched words as the notes do', () => {
    const cues = [timed('hello there friends', 1)];
    const { cues: spelled } = lineUpScript(parts, cues, 0, 10);
    expect(spelled[0].text).toBe('Hello there, friends.');
  });

  it('leaves out a part that was skipped', () => {
    const cues = [timed('today we build a video', 0)];
    expect(
      lineUpScript(parts, cues, 0, 10).times.map(time => time.part),
    ).toEqual([1]);
  });

  it('only reads words inside the range', () => {
    const cues = [timed('hello there friends', 20)];
    expect(lineUpScript(parts, cues, 0, 10).times).toEqual([]);
  });
});

describe('partsFromMarks', () => {
  it('keeps the last take of a part', () => {
    const marks = [
      { part: 0, at: 0 },
      { part: 1, at: 3 },
      { part: 0, at: 5 },
      { part: 1, at: 8 },
    ];
    expect(
      partsFromMarks(marks, 12).map(time => [time.part, time.start, time.end]),
    ).toEqual([
      [0, 5, 8],
      [1, 8, 12],
    ]);
  });
});
