import { describe, expect, it } from 'vite-plus/test';
import { serializeCues } from '../items/captions';
import { defaultItemTypes } from '../items/defaults';
import { SCRIPT_PART_TYPE } from '../items/script';
import type { EditorItem } from '../items/types';
import { item } from '../testing/fixtures';
import {
  closeScriptGapsAction,
  lineUpScriptAction,
  writeScriptAction,
} from './script';

let next = 0;
const context = {
  newId: () => `new${++next}`,
  fps: 10,
  itemType: (type: string) => defaultItemTypes.find(each => each.type === type),
};

const words = (text: string, start: number) =>
  text.split(' ').map((word, index) => ({
    text: word,
    start: start + index * 0.5,
    end: start + index * 0.5 + 0.4,
  }));

const project = (): EditorItem[] => [
  {
    ...item('notes', { text: 'Hello there.\n\nNext part here.' }),
    type: 'script',
  },
  {
    ...item('voice', { src: 'voice.webm' }),
    type: 'audio',
    name: 'Voiceover',
    clip: { start: 0, end: 100 },
  },
  {
    ...item('captions', {
      cues: serializeCues([
        {
          start: 1,
          end: 2,
          text: 'hello there',
          words: words('hello there', 1),
        },
        {
          start: 6,
          end: 8,
          text: 'next part here',
          words: words('next part here', 6),
        },
      ]),
    }),
    type: 'captions',
  },
];

describe('script.lineUp', () => {
  it('splits the voiceover between parts and marks each part', () => {
    const items = lineUpScriptAction.apply(project(), { id: 'voice' }, context);
    const pieces = items.filter(each => each.type === 'audio');
    expect(pieces.map(each => [each.name, each.clip])).toEqual([
      ['Voiceover · Part 1', { start: 0, end: 40 }],
      ['Voiceover · Part 2', { start: 40, end: 100 }],
    ]);
    const parts = items.filter(each => each.type === SCRIPT_PART_TYPE);
    expect(parts.map(each => [each.values.part, each.clip])).toEqual([
      [1, { start: 9, end: 22 }],
      [2, { start: 59, end: 77 }],
    ]);
    const captions = items.find(each => each.type === 'captions');
    expect(String(captions?.values.cues)).toContain('Hello there.');
  });

  it('uses the teleprompter marks when nothing was transcribed', () => {
    const items = lineUpScriptAction.apply(
      project().filter(each => each.type !== 'captions'),
      {
        id: 'voice',
        marks: [
          { part: 0, at: 0 },
          { part: 1, at: 4 },
        ],
      },
      context,
    );
    expect(
      items.filter(each => each.type === 'audio').map(each => each.clip),
    ).toEqual([
      { start: 0, end: 40 },
      { start: 40, end: 100 },
    ]);
  });

  it('refuses a scene without notes', () => {
    expect(() =>
      lineUpScriptAction.apply(project().slice(1), { id: 'voice' }, context),
    ).toThrow('no speaker notes');
  });
});

describe('script.closeGaps', () => {
  it('cuts the time between parts out of the scene', () => {
    const lined = lineUpScriptAction.apply(project(), { id: 'voice' }, context);
    const closed = closeScriptGapsAction.apply(
      lined,
      { scene: 'main' },
      context,
    );
    const parts = closed.filter(each => each.type === SCRIPT_PART_TYPE);
    expect(parts.map(each => each.clip)).toEqual([
      { start: 9, end: 22 },
      { start: 22, end: 40 },
    ]);
    expect(() =>
      closeScriptGapsAction.apply(closed, { scene: 'main' }, context),
    ).toThrow('no gaps');
  });
});

describe('script.write', () => {
  it('replaces the notes of a scene that has them', () => {
    const items = writeScriptAction.apply(
      project(),
      { scene: 'main', text: 'One.\n\nTwo.' },
      context,
    );
    expect(items).toHaveLength(3);
    expect(items[0].values.text).toBe('One.\n\nTwo.');
  });

  it('adds notes to a scene without them, behind everything', () => {
    const items = writeScriptAction.apply(
      project().slice(1),
      { scene: 'intro', text: 'Hi.' },
      context,
    );
    expect(items.at(-1)).toMatchObject({
      type: 'script',
      scene: 'intro',
      layer: 'back',
      values: { text: 'Hi.' },
    });
  });
});
