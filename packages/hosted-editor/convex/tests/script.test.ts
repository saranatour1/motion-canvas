import { describe, expect, test } from 'vite-plus/test';
import { keyFor, setup, signIn, tool } from './test.setup';

const words = (text: string, start: number) =>
  text.split(' ').map((word, index) => ({
    text: word,
    start: start + index * 0.5,
    end: start + index * 0.5 + 0.4,
  }));

describe('the voiceover script over MCP', () => {
  test('an agent drafts it, then lines up the recording and closes the gaps', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const written = await tool(t, key, 'write_script', {
      project: 'demo',
      scene: 'example',
      text: 'Hello there.\n\nNext part here.',
    });
    expect(written.isError).toBeFalsy();
    await tool(t, key, 'write_script', {
      project: 'demo',
      scene: 'example',
      text: 'Hello there.\n\nNext part here.',
    });
    await tool(t, key, 'add_item', {
      project: 'demo',
      type: 'audio',
      scene: 'example',
      id: 'voice',
      name: 'Voiceover',
      values: { src: 'https://example.com/voice.webm' },
    });
    await tool(t, key, 'set_clip', {
      project: 'demo',
      id: 'voice',
      start: 0,
      end: 600,
    });
    await tool(t, key, 'set_captions', {
      project: 'demo',
      scene: 'example',
      cues: [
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
      ],
    });
    const lined = await tool(t, key, 'line_up_script', {
      project: 'demo',
      id: 'Voiceover',
    });
    expect(lined.isError).toBeFalsy();
    const closed = await tool(t, key, 'close_script_gaps', {
      project: 'demo',
      scene: 'example',
    });
    expect(closed.isError).toBeFalsy();
    const { items } = (await tool(t, key, 'get_project', { project: 'demo' }))
      .structuredContent;
    expect(
      items.filter((item: { type: string }) => item.type === 'script'),
    ).toHaveLength(1);
    expect(
      items
        .filter((item: { type: string }) => item.type === 'scriptPart')
        .map((item: { name: string }) => item.name),
    ).toEqual(['Part 1', 'Part 2']);
  });
});
