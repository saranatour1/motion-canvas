import { describe, expect, it } from 'vite-plus/test';
import { arrangeItems, groupItems, ungroupItems } from '../actions/arrange';
import { ids, item } from '../testing/fixtures';
import { toggledSelection, withGroupMates } from './groups';
import type { EditorItem } from './types';

const context = {
  newId: () => 'new',
  fps: 60,
  itemType: (type: string) =>
    type === 'comment' ? ({ annotation: true } as never) : undefined,
};

const inGroup = (id: string, group: string) => ({ ...item(id), group });
const groups = (items: EditorItem[]) => items.map(each => each.group);

describe('groups', () => {
  it('groups items next to the frontmost one', () => {
    const next = groupItems.apply(
      [item('a'), item('b'), item('c'), item('d')],
      { items: ['a', 'c'] },
      context,
    );
    expect(ids(next)).toEqual(['b', 'a', 'c', 'd']);
    expect(groups(next)).toEqual([undefined, 'Group 1', 'Group 1', undefined]);
  });

  it('takes whole groups in and names the next group', () => {
    const next = groupItems.apply(
      [inGroup('a', 'Group 1'), inGroup('b', 'Group 1'), item('c')],
      { items: ['a', 'c'], name: 'Card' },
      context,
    );
    expect(groups(next)).toEqual(['Card', 'Card', 'Card']);
  });

  it('refuses one item or items of two scenes', () => {
    expect(() =>
      groupItems.apply([item('a'), item('b')], { items: ['a'] }, context),
    ).toThrow('at least two');
    expect(() =>
      groupItems.apply(
        [item('a'), { ...item('b'), scene: 'other' }],
        { items: ['a', 'b'] },
        context,
      ),
    ).toThrow('same scene');
  });

  it('ungroups by the group name', () => {
    const next = ungroupItems.apply(
      [inGroup('a', 'Card'), inGroup('b', 'Card'), item('c')],
      { items: ['Card'] },
      context,
    );
    expect(groups(next)).toEqual([undefined, undefined, undefined]);
  });

  it('selects and deselects a group together', () => {
    const items = [inGroup('a', 'G'), inGroup('b', 'G'), item('c')];
    expect(withGroupMates(items, ['c', 'b'])).toEqual(['a', 'c', 'b']);
    expect(toggledSelection(items, ['a', 'b', 'c'], 'b')).toEqual(['c']);
    expect(toggledSelection(items, ['c'], 'a')).toEqual(['c', 'a']);
  });
});

describe('arrange', () => {
  const stack = [
    item('a'),
    inGroup('b', 'G'),
    inGroup('c', 'G'),
    { ...item('note'), type: 'comment' },
    item('d'),
    { ...item('x'), scene: 'other' },
    item('e'),
  ];
  const arrange = (
    refs: string[],
    to: 'front' | 'forward' | 'backward' | 'back',
  ) => ids(arrangeItems.apply(stack, { items: refs, to }, context));

  it('moves one step past the next item or group', () => {
    expect(arrange(['a'], 'forward')).toEqual([
      'b',
      'c',
      'a',
      'note',
      'd',
      'x',
      'e',
    ]);
    expect(arrange(['d'], 'backward')).toEqual([
      'a',
      'd',
      'b',
      'note',
      'c',
      'x',
      'e',
    ]);
  });

  it('moves a group as one, all the way', () => {
    expect(arrange(['b'], 'front')).toEqual([
      'a',
      'd',
      'e',
      'note',
      'b',
      'x',
      'c',
    ]);
    expect(arrange(['G'], 'back')).toEqual([
      'b',
      'c',
      'a',
      'note',
      'd',
      'x',
      'e',
    ]);
  });

  it('keeps items already at the top', () => {
    expect(arrange(['e'], 'forward')).toEqual(ids(stack));
  });
});
