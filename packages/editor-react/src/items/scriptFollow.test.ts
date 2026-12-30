import { describe, expect, it } from 'vite-plus/test';
import {
  partDone,
  partWords,
  readingSeconds,
  wordsReached,
} from './scriptFollow';

const part = partWords('Hello there, and welcome — to the show!');

describe('wordsReached', () => {
  it('counts the words read so far, ignoring case and punctuation', () => {
    expect(wordsReached(part, 'hello There and')).toBe(3);
  });

  it('skips a word the listener missed', () => {
    expect(wordsReached(part, 'hello and welcome')).toBe(4);
  });

  it('ignores words that are not in the script', () => {
    expect(wordsReached(part, 'um hello uh there like')).toBe(2);
  });

  it('does not jump far ahead on a word said early', () => {
    expect(wordsReached(part, 'show')).toBe(0);
  });

  it('is zero when nothing was heard', () => {
    expect(wordsReached(part, '')).toBe(0);
  });
});

describe('partDone', () => {
  it('is done one word before the end, so a missed last word still moves on', () => {
    expect(partDone(part.length, part.length - 1)).toBe(true);
    expect(partDone(part.length, part.length - 2)).toBe(false);
  });

  it('needs the only word of a one-word part', () => {
    expect(partDone(1, 0)).toBe(false);
    expect(partDone(1, 1)).toBe(true);
  });
});

describe('readingSeconds', () => {
  it('reads two and a half words a second, at least two seconds', () => {
    expect(readingSeconds(10)).toBe(4);
    expect(readingSeconds(1)).toBe(2);
  });
});
