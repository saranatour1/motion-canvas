import { describe, expect, test } from 'vite-plus/test';
import {
  cueAt,
  parseCues,
  parseSubtitles,
  toSrt,
} from '@motion-canvas/editor-react/captions';

// The captions helpers are pure, and the server runs them in captions.set, so
// they are tested here with the Convex functions.

describe('captions', () => {
  test('reads SubRip', () => {
    const cues = parseSubtitles(
      '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\nHello <i>there</i>\r\n\r\n2\r\n00:01:02,000 --> 00:01:03,000\r\nTwo\r\nlines\r\n',
    );
    expect(cues).toEqual([
      { start: 1, end: 2.5, text: 'Hello there' },
      { start: 62, end: 63, text: 'Two\nlines' },
    ]);
    expect(toSrt(cues)).toBe(
      '1\n00:00:01,000 --> 00:00:02,500\nHello there\n\n2\n00:01:02,000 --> 00:01:03,000\nTwo\nlines',
    );
  });

  test('reads WebVTT, skipping notes and cue settings', () => {
    const cues = parseSubtitles(
      'WEBVTT\n\nNOTE made by hand\n\nintro\n00:00.500 --> 00:02.000 align:start\nHi\n\n00:03.000 --> 00:01.000\nBackwards\n',
    );
    expect(cues).toEqual([{ start: 0.5, end: 2, text: 'Hi' }]);
  });

  test('finds the line at a time', () => {
    const cues = parseCues(
      JSON.stringify([
        { start: 1, end: 2, text: 'b' },
        { start: 0, end: 1, text: 'a' },
      ]),
    );
    expect(cueAt(cues, 0.5)?.text).toBe('a');
    expect(cueAt(cues, 1)?.text).toBe('b');
    expect(cueAt(cues, 2)).toBeNull();
    expect(parseCues('not json')).toEqual([]);
  });
});
