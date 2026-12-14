import { describe, expect, it } from 'vite-plus/test';
import {
  anchorOperations,
  applyAnchored,
  applyOperations,
  diffItems,
} from './operations';

type Thing = { id: string; v: number };
const thing = (id: string, v = 0): Thing => ({ id, v });

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function randomList(next: () => number, pool: string[]): Thing[] {
  const picked = pool.filter(() => next() < 0.6);
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [picked[i], picked[j]] = [picked[j], picked[i]];
  }
  return picked.map(id => thing(id, Math.floor(next() * 3)));
}

describe('applyOperations', () => {
  it('adds, moves, replaces and removes by id', () => {
    const items = [thing('a'), thing('b'), thing('c')];
    expect(
      applyOperations(items, [
        { op: 'put', item: thing('d'), index: 1 },
        { op: 'put', item: thing('a', 5), index: 3 },
        { op: 'remove', id: 'b' },
      ]),
    ).toEqual([thing('d'), thing('c'), thing('a', 5)]);
  });

  it('clamps indexes and ignores removing what is gone', () => {
    const items = [thing('a')];
    expect(
      applyOperations(items, [
        { op: 'put', item: thing('b'), index: 99 },
        { op: 'put', item: thing('c'), index: -4 },
        { op: 'remove', id: 'zz' },
      ]),
    ).toEqual([thing('c'), thing('a'), thing('b')]);
  });

  it('does not change its input and can be applied twice', () => {
    const items = [thing('a'), thing('b')];
    const operations = [
      { op: 'put' as const, item: thing('b', 1), index: 0 },
      { op: 'remove' as const, id: 'a' },
    ];
    const once = applyOperations(items, operations);
    expect(items).toEqual([thing('a'), thing('b')]);
    expect(applyOperations(once, operations)).toEqual(once);
  });
});

describe('diffItems', () => {
  it('makes no operations for equal lists', () => {
    const items = [thing('a'), thing('b')];
    expect(diffItems(items, items)).toEqual([]);
    expect(diffItems(items, structuredClone(items))).toEqual([]);
  });

  it('makes one put for a changed item and one remove for a gone item', () => {
    expect(
      diffItems(
        [thing('a'), thing('b'), thing('c')],
        [thing('a', 1), thing('c')],
      ),
    ).toEqual([
      { op: 'remove', id: 'b' },
      { op: 'put', item: thing('a', 1), index: 0 },
    ]);
  });

  it('turns any list into any other', () => {
    const next = random(7);
    const pool = 'abcdefgh'.split('');
    for (let run = 0; run < 500; run++) {
      const from = randomList(next, pool);
      const to = randomList(next, pool);
      expect(applyOperations(from, diffItems(from, to))).toEqual(to);
    }
  });
});

describe('applyAnchored', () => {
  const replay = (from: Thing[], to: Thing[], on: Thing[]) =>
    applyAnchored(on, anchorOperations(from, diffItems(from, to)));

  it('turns any list into any other', () => {
    const next = random(11);
    const pool = 'abcdefgh'.split('');
    for (let run = 0; run < 500; run++) {
      const from = randomList(next, pool);
      const to = randomList(next, pool);
      expect(replay(from, to, from)).toEqual(to);
    }
  });

  it('changes an item in place after others were added around it', () => {
    const before = [thing('a'), thing('b'), thing('c')];
    const after = [thing('a'), thing('b', 2), thing('c')];
    const elsewhere = [thing('x'), thing('a'), thing('b', 2), thing('c', 9)];
    expect(replay(after, before, elsewhere)).toEqual([
      thing('x'),
      thing('a'),
      thing('b'),
      thing('c', 9),
    ]);
  });

  it('puts an item back next to its neighbours', () => {
    const before = [thing('a'), thing('b'), thing('c')];
    const after = [thing('a'), thing('c')];
    expect(
      replay(after, before, [thing('x'), thing('y'), thing('a'), thing('c')]),
    ).toEqual([thing('x'), thing('y'), thing('a'), thing('b'), thing('c')]);
    expect(replay(after, before, [thing('c'), thing('x')])).toEqual([
      thing('b'),
      thing('c'),
      thing('x'),
    ]);
  });

  it('moves an item back after others were added', () => {
    const before = [thing('a'), thing('b'), thing('c')];
    const moved = [thing('b'), thing('c'), thing('a')];
    expect(
      replay(moved, before, [thing('b'), thing('x'), thing('c'), thing('a')]),
    ).toEqual([thing('a'), thing('b'), thing('x'), thing('c')]);
  });
});
