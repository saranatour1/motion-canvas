import { describe, expect, test } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import {
  breakLines,
  cleanWords,
  packTranscript,
  sceneTime,
  unpackTranscript,
} from '../lib/transcript';
import { setup, signIn, type Test } from './test.setup';

async function keyFor(t: Test, userId: string) {
  const { apiKey } = await t.action(internal.model.mcp.createApiKeyForUser, {
    userId,
  });
  return apiKey;
}

async function tool(
  t: Test,
  key: string,
  name: string,
  args: Record<string, unknown>,
) {
  const response = await t.fetch('/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  return (await response.json()).result;
}

const hash = 'b'.repeat(64);

async function withVideo(t: Test, name: string) {
  const user = await signIn(t, name);
  const mediaKey = `${user.userId}/${hash}`;
  await t.run(ctx =>
    ctx.db.insert('media', {
      owner: user.userId,
      hash,
      key: mediaKey,
      type: 'video/mp4',
      size: 10,
      confirmedAt: Date.now(),
    }),
  );
  const key = await keyFor(t, user.userId);
  const src = `/api/media/${mediaKey}`;
  await tool(t, key, 'add_item', {
    project: 'demo',
    type: 'video',
    scene: 'example',
    id: 'talk',
    values: { src },
  });
  return { ...user, key, src };
}

const words = [
  { start: 0, end: 0.4, text: 'So' },
  { start: 0.5, end: 0.8, text: 'um', filler: true },
  { start: 1, end: 1.5, text: 'hello' },
  { start: 1.5, end: 2, text: 'everyone.' },
  { start: 3, end: 3.5, text: 'Welcome' },
  { start: 3.5, end: 4, text: 'back.' },
];

const cuesOf = async (user: Awaited<ReturnType<typeof withVideo>>) => {
  const items =
    (await user.as.query(api.api.projects.load, { name: 'demo' }))?.document
      .items ?? [];
  const captions = items.find(item => item.type === 'captions');
  return JSON.parse(String(captions?.values.cues ?? '[]'));
};

describe('transcripts', () => {
  test('words are cleaned, sorted and packed without losing anything', () => {
    const clean = cleanWords([
      { start: 1, end: 1.5, text: ' hello ', speaker: 1 },
      { start: 0, end: 0.4, text: 'So' },
      { start: 0.5, end: 0.8, text: 'um', filler: true },
      { start: 2, end: 2, text: '  ' },
    ]);
    expect(clean).toEqual([
      { start: 0, end: 0.4, text: 'So' },
      { start: 0.5, end: 0.8, text: 'um', filler: true },
      { start: 1, end: 1.5, text: 'hello', speaker: 1 },
    ]);
    if (typeof clean === 'string') return;
    const transcript = {
      words: clean,
      lines: [0, 2],
      by: 'agent' as const,
      tool: 'whisperx',
      from: 0,
    };
    expect(unpackTranscript(packTranscript(transcript, 1))).toEqual(transcript);
    expect(cleanWords([{ start: 2, end: 1, text: 'no' }])).toContain('Word 0');
    expect(
      cleanWords([{ start: 0, end: 1, text: 'no', speaker: 1.5 }]),
    ).toContain('speaker');
  });

  test('lines break at sentences and pauses', () => {
    expect(breakLines(words)).toEqual([0, 4]);
  });

  test('file times move to where each part plays in the scene', () => {
    const file = { key: 'k' };
    const parts = [
      { file, from: 0, to: 2, at: 0, scene: 'example' },
      { file, from: 3, to: 5, at: 2, speed: 2, scene: 'example' },
    ];
    expect(sceneTime(parts, 1, 1.5)).toEqual({ start: 1, end: 1.5 });
    expect(sceneTime(parts, 3.5, 4)).toEqual({ start: 2.25, end: 2.5 });
    expect(sceneTime(parts, 2.2, 2.6)).toBeNull();
  });

  test('an agent sends a transcript and gets captions and word times', async () => {
    const t = setup();
    const alice = await withVideo(t, 'Alice');

    const missing = await tool(t, alice.key, 'get_transcript', {
      src: alice.src,
    });
    expect(missing.isError).toBe(true);
    expect(missing.content[0].text).toContain('no transcript yet');

    const set = await tool(t, alice.key, 'set_transcript', {
      project: 'demo',
      item: 'talk',
      words,
      language: 'en',
      tool: 'whisperx',
    });
    expect(set.isError, JSON.stringify(set)).toBeFalsy();
    expect(set.structuredContent).toMatchObject({ words: 6, lines: 2 });
    expect(await cuesOf(alice)).toEqual([
      {
        start: 0,
        end: 2,
        text: 'So um hello everyone.',
        words: words.slice(0, 4).map(({ start, end, text }) => ({
          start,
          end,
          text,
        })),
      },
      {
        start: 3,
        end: 4,
        text: 'Welcome back.',
        words: words.slice(4).map(({ start, end, text }) => ({
          start,
          end,
          text,
        })),
      },
    ]);
    expect((await alice.as.query(api.api.media.list, {}))[0].transcribed).toBe(
      true,
    );

    await tool(t, alice.key, 'cut_range', {
      project: 'demo',
      items: ['talk'],
      from: 30,
      to: 60,
      ripple: true,
    });
    const page = await tool(t, alice.key, 'get_transcript', {
      project: 'demo',
      item: 'talk',
      limit: 3,
    });
    expect(page.structuredContent).toMatchObject({
      total: 6,
      next: 3,
      lines: [0],
      by: 'agent',
      tool: 'whisperx',
      language: 'en',
      words: [
        { index: 0, text: 'So', sceneStart: 0, sceneEnd: 0.4 },
        { index: 1, text: 'um', filler: true, cut: true },
        { index: 2, text: 'hello', sceneStart: 0.5, sceneEnd: 1 },
      ],
    });
    const byFile = await tool(t, alice.key, 'get_transcript', {
      src: alice.src,
      offset: 3,
    });
    expect(byFile.structuredContent.words[0]).toEqual({
      index: 3,
      start: 1.5,
      end: 2,
      text: 'everyone.',
    });
    expect(byFile.structuredContent.next).toBeUndefined();
  });

  test('a long transcript arrives in parts', async () => {
    const t = setup();
    const alice = await withVideo(t, 'Alice');
    await tool(t, alice.key, 'set_transcript', {
      src: alice.src,
      words: words.slice(0, 4),
    });
    const later = await tool(t, alice.key, 'set_transcript', {
      src: alice.src,
      words: words.slice(0, 2),
      append: true,
    });
    expect(later.isError).toBe(true);
    expect(later.content[0].text).toContain('at or after the last stored word');
    const appended = await tool(t, alice.key, 'set_transcript', {
      src: alice.src,
      words: words.slice(4),
      append: true,
    });
    expect(appended.structuredContent).toEqual({ words: 6, lines: 2 });
    expect(await cuesOf(alice)).toEqual([]);
    const page = await tool(t, alice.key, 'get_transcript', { src: alice.src });
    expect(page.structuredContent.lines).toEqual([0, 4]);
  });

  test("an agent can't keep a transcript of someone else's file", async () => {
    const t = setup();
    const alice = await withVideo(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    const key = await keyFor(t, bob.userId);
    const refused = await tool(t, key, 'set_transcript', {
      src: alice.src,
      words,
    });
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain("isn't one of your uploads");
  });

  test('an agent reads suggested cuts, adds its own and cuts words by index', async () => {
    const t = setup();
    const alice = await withVideo(t, 'Alice');
    await tool(t, alice.key, 'set_transcript', {
      project: 'demo',
      item: 'talk',
      words,
    });
    const read = async () =>
      (
        await tool(t, alice.key, 'get_transcript', {
          project: 'demo',
          item: 'talk',
        })
      ).structuredContent;
    expect((await read()).suggestions).toMatchObject([
      { kind: 'filler', first: 1, last: 1 },
      { kind: 'pause', first: 4, last: 3 },
    ]);

    const suggested = await tool(t, alice.key, 'suggest_cuts', {
      project: 'demo',
      item: 'talk',
      cuts: [{ from: 2, to: 3, reason: 'Off topic' }],
    });
    expect(suggested.isError, JSON.stringify(suggested)).toBeFalsy();
    expect((await read()).suggestions).toMatchObject([
      { kind: 'filler', first: 1, last: 1 },
      { kind: 'retake', first: 4, last: 3, reason: 'Off topic' },
      { kind: 'pause', first: 4, last: 3 },
    ]);

    const cut = await tool(t, alice.key, 'edit_transcript', {
      project: 'demo',
      item: 'talk',
      cut: [{ first: 1, last: 1 }],
    });
    expect(cut.isError, JSON.stringify(cut)).toBeFalsy();
    const after = await read();
    expect(after.words[1]).toMatchObject({ text: 'um', cut: true });
    expect(after.words[2]).toMatchObject({ sceneStart: 0.55 });

    const back = await tool(t, alice.key, 'edit_transcript', {
      project: 'demo',
      item: 'talk',
      restore: [{ first: 1, last: 1 }],
    });
    expect(back.isError, JSON.stringify(back)).toBeFalsy();
    expect((await read()).words[1]).toMatchObject({ sceneStart: 0.5 });

    const wrong = await tool(t, alice.key, 'edit_transcript', {
      project: 'demo',
      item: 'talk',
      cut: [{ first: 4, last: 9 }],
    });
    expect(wrong.content[0].text).toContain('indexes from 0 to 5');
  });
});
