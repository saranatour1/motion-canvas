import {
  applyOperations,
  diffItems,
} from '@motion-canvas/editor-react/operations';
import { describe, expect, test } from 'vite-plus/test';

// The editor's item operations, which the projects functions apply.

const a = { id: 'a', n: 1 };
const b = { id: 'b', n: 2 };
const c = { id: 'c', n: 3 };

describe('item operations', () => {
  test.each([
    ['nothing', [a, b], [a, b]],
    ['an add', [a], [a, b]],
    ['a removal', [a, b, c], [a, c]],
    ['a change', [a, b], [a, { ...b, n: 9 }]],
    ['a move', [a, b, c], [c, a, b]],
    ['everything at once', [a, b, c], [{ id: 'd', n: 4 }, c, { ...a, n: 0 }]],
  ])('the diff of %s turns one list into the other', (_, from, to) => {
    expect(applyOperations(from, diffItems(from, to))).toEqual(to);
  });

  test('an unchanged list makes no operations', () => {
    expect(diffItems([a, b], [{ ...a }, b])).toEqual([]);
  });

  test('a diff still applies after another change to other items', () => {
    const mine = diffItems([a, b], [{ ...a, n: 7 }, b]);
    const theirs = applyOperations([a, b], diffItems([a, b], [a, b, c]));
    expect(applyOperations(theirs, mine)).toEqual([{ ...a, n: 7 }, b, c]);
  });

  test('undo is the diff back', () => {
    const before = [a, b, c];
    const after = [c, { ...a, n: 5 }];
    const done = applyOperations(before, diffItems(before, after));
    expect(applyOperations(done, diffItems(after, before))).toEqual(before);
  });
});
