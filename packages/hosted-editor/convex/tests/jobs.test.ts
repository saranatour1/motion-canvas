import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { JOB_TIMEOUT } from '../lib/limits';
import { audioFormat, keepPart, mediaFile, toCues } from '../lib/transcribe';
import { setup, signIn, type Test } from './test.setup';

// The AI Gateway isn't reachable in tests, so the download and the gateway
// call are replaced with a fixed transcription.
const transcribe = vi.hoisted(() => vi.fn());
const transcribeBytes = vi.hoisted(() => vi.fn());
vi.mock('../lib/transcribe', async original => ({
  ...(await original<typeof import('../lib/transcribe')>()),
  fileUrl: async () => 'https://media.test/file',
  transcribe,
  transcribeBytes,
}));
const pieces = vi.hoisted(() => ({
  soundParts: vi.fn(),
  soundPiece: vi.fn(),
}));
vi.mock('@motion-canvas/editor-react/pieces', () => pieces);

beforeEach(() => {
  vi.useFakeTimers();
  transcribe.mockReset();
  transcribeBytes.mockReset();
  pieces.soundParts.mockReset().mockResolvedValue(null);
  pieces.soundPiece.mockReset();
});
afterEach(() => vi.useRealTimers());

const said = {
  segments: [
    { start: 0, end: 2, text: ' Hello there.' },
    { start: 2.5, end: 4, text: ' General Kenobi.' },
  ],
  words: [
    { start: 0, end: 1, text: 'Hello' },
    { start: 1, end: 2, text: 'there.' },
  ],
  cost: 0.0001,
};

const hash = 'f'.repeat(64);

/** A user with a stored upload, and a project with a video of it. */
async function withVideo(t: Test, name: string) {
  const user = await signIn(t, name);
  const key = `${user.userId}/${hash}`;
  await t.run(ctx =>
    ctx.db.insert('media', {
      owner: user.userId,
      hash,
      key,
      type: 'video/mp4',
      size: 10,
      confirmedAt: Date.now(),
    }),
  );
  await user.as.mutation(api.api.actions.add, {
    project: 'demo',
    type: 'video',
    scene: 'example',
    id: 'clip',
    // From any origin, as an editor running anywhere saves it.
    values: { src: `http://localhost:4173/api/media/${key}` },
  });
  return { ...user, key };
}

/** Runs a job's work, but not the timeout that would stop it. */
async function runJob(t: Test) {
  vi.advanceTimersByTime(1000);
  await t.finishInProgressScheduledFunctions();
}

const items = async (as: Awaited<ReturnType<typeof signIn>>['as']) =>
  (await as.query(api.api.projects.load, { name: 'demo' }))?.document.items ??
  [];

describe('jobs', () => {
  test('a transcription writes captions to the video scene', async () => {
    transcribe.mockResolvedValue(said);
    const t = setup();
    const alice = await withVideo(t, 'Alice');

    const job = await alice.as.mutation(api.api.captions.transcribe, {
      project: 'demo',
      item: 'clip',
      language: 'en',
    });
    expect(
      await alice.as.query(api.api.captions.job, { id: job }),
    ).toMatchObject({ status: 'running', item: 'clip' });
    await runJob(t);

    expect(transcribe).toHaveBeenCalledWith({ key: alice.key }, 'en');
    const done = await alice.as.query(api.api.captions.job, { id: job });
    expect(done).toMatchObject({ status: 'done', cost: 0.0001 });
    const captions = (await items(alice.as)).find(
      item => item.type === 'captions',
    );
    expect(captions).toMatchObject({ id: done?.captions, scene: 'example' });
    expect(JSON.parse(String(captions?.values.cues))).toEqual([
      {
        start: 0,
        end: 2,
        text: 'Hello there.',
        words: [
          { start: 0, end: 1, text: 'Hello' },
          { start: 1, end: 2, text: 'there.' },
        ],
      },
      { start: 2.5, end: 4, text: 'General Kenobi.' },
    ]);
  });

  test('a long video is transcribed in pieces, joined without repeats', async () => {
    const t = setup();
    const alice = await withVideo(t, 'alice');
    pieces.soundParts.mockResolvedValue([
      { keepFrom: 0, keepTo: 600 },
      { keepFrom: 600, keepTo: 1200 },
    ]);
    pieces.soundPiece.mockImplementation(
      async (_url: string, part: { keepFrom: number }) => ({
        bytes: new Uint8Array(1),
        format: 'mp4',
        start: Math.max(0, part.keepFrom - 2),
      }),
    );
    transcribeBytes
      .mockResolvedValueOnce({
        segments: [
          { start: 0, end: 3, text: 'First.' },
          { start: 598, end: 601, text: 'Across.' },
        ],
        words: [],
        cost: 0.01,
      })
      .mockResolvedValueOnce({
        segments: [
          { start: 0, end: 3, text: 'Across.' },
          { start: 10, end: 12, text: 'Second.' },
        ],
        words: [],
        cost: 0.02,
      });
    const job = await alice.as.mutation(api.api.captions.transcribe, {
      project: 'demo',
      item: 'clip',
    });
    await runJob(t);

    expect(transcribe).not.toHaveBeenCalled();
    expect(
      await alice.as.query(api.api.captions.job, { id: job }),
    ).toMatchObject({ status: 'done', cost: 0.03 });
    const captions = (await items(alice.as)).find(
      item => item.type === 'captions',
    );
    expect(
      (
        JSON.parse(String(captions?.values.cues)) as {
          start: number;
          text: string;
        }[]
      ).map(({ start, text }) => [start, text]),
    ).toEqual([
      [0, 'First.'],
      [598, 'Across.'],
      [608, 'Second.'],
    ]);
  });

  test("a file's transcript is kept, and used again for free", async () => {
    transcribe.mockResolvedValue(said);
    const t = setup();
    const alice = await withVideo(t, 'Alice');
    const first = await alice.as.mutation(api.api.captions.transcribe, {
      project: 'demo',
      item: 'clip',
      language: 'en',
    });
    await runJob(t);
    const kept = await t.query(internal.model.transcripts.getForUser, {
      userId: alice.userId,
      src: `/api/media/${alice.key}`,
    });
    expect(kept).toMatchObject({
      total: 2,
      lines: [0],
      by: 'editor',
      language: 'en',
      from: 0,
    });

    const again = await alice.as.mutation(api.api.captions.transcribe, {
      project: 'demo',
      item: 'clip',
    });
    await runJob(t);
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(
      await alice.as.query(api.api.captions.job, { id: again }),
    ).toMatchObject({ status: 'done', cost: 0 });
    expect(
      await alice.as.query(api.api.captions.job, { id: first }),
    ).toMatchObject({ status: 'done' });
  });

  test("the editor's transcription never replaces an agent's", async () => {
    transcribe.mockResolvedValue(said);
    const t = setup();
    const alice = await withVideo(t, 'Alice');
    await t.mutation(internal.model.transcripts.setForUser, {
      userId: alice.userId,
      src: `/api/media/${alice.key}`,
      words: [{ start: 5, end: 6, text: 'Agent.' }],
    });
    await t.mutation(internal.model.transcripts.keepHeard, {
      owner: alice.userId,
      key: alice.key,
      segments: said.segments,
      words: said.words,
      from: 0,
    });
    const kept = await t.query(internal.model.transcripts.getForUser, {
      userId: alice.userId,
      src: `/api/media/${alice.key}`,
    });
    expect(kept).toMatchObject({ by: 'agent', words: [{ text: 'Agent.' }] });
  });

  test('a failed transcription says why', async () => {
    transcribe.mockRejectedValue(new Error('The file is too long.'));
    const t = setup();
    const alice = await withVideo(t, 'Alice');
    const job = await alice.as.mutation(api.api.captions.transcribe, {
      project: 'demo',
      item: 'clip',
    });
    await runJob(t);
    expect(
      await alice.as.query(api.api.captions.job, { id: job }),
    ).toMatchObject({ status: 'failed', error: 'The file is too long.' });
    expect((await items(alice.as)).map(item => item.type)).toEqual(['video']);
  });

  test('a job whose work never reports back still ends', async () => {
    const t = setup();
    const alice = await withVideo(t, 'Alice');
    const job = await alice.as.mutation(api.api.captions.transcribe, {
      project: 'demo',
      item: 'clip',
    });
    const scheduled = await t.run(ctx =>
      ctx.db.system.query('_scheduled_functions').collect(),
    );
    const watchdog = scheduled.find(call => call.name.endsWith(':fail'));
    expect(watchdog?.scheduledTime).toBeGreaterThanOrEqual(
      Date.now() + JOB_TIMEOUT - 1000,
    );
    expect(watchdog?.args[0]).toMatchObject({ job });
  });

  test('only videos of your own projects, a few at a time', async () => {
    transcribe.mockReturnValue(new Promise(() => {}));
    const t = setup();
    const alice = await withVideo(t, 'Alice');
    const bob = await signIn(t, 'Bob');

    await expect(
      alice.as.mutation(api.api.captions.transcribe, {
        project: 'demo',
        item: 'nope',
      }),
    ).rejects.toThrow('There is no item with the id or name "nope".');
    await expect(
      bob.as.mutation(api.api.captions.transcribe, {
        project: 'demo',
        item: 'clip',
      }),
    ).rejects.toThrow('There is no project named demo.');

    // Bob's video of Alice's upload isn't his to transcribe.
    await bob.as.mutation(api.api.actions.add, {
      project: 'demo',
      type: 'video',
      scene: 'example',
      id: 'theirs',
      values: { src: `/api/media/${alice.key}` },
    });
    await expect(
      bob.as.mutation(api.api.captions.transcribe, {
        project: 'demo',
        item: 'theirs',
      }),
    ).rejects.toThrow("isn't one of your uploads");

    const job = await alice.as.mutation(api.api.captions.transcribe, {
      project: 'demo',
      item: 'clip',
    });
    expect(await bob.as.query(api.api.captions.job, { id: job })).toBeNull();
    await alice.as.mutation(api.api.captions.transcribe, {
      project: 'demo',
      item: 'clip',
    });
    await expect(
      alice.as.mutation(api.api.captions.transcribe, {
        project: 'demo',
        item: 'clip',
      }),
    ).rejects.toThrow('already running');
    expect(
      await t.query(internal.model.captions.jobForUser, {
        userId: alice.userId,
        id: job,
      }),
    ).toMatchObject({ status: 'running' });
  });
});

describe('transcription helpers', () => {
  test('keeps only the part of the file the item plays, where it plays', () => {
    const cues = toCues(
      [
        { start: 0, end: 4, text: 'Before' },
        { start: 9, end: 12, text: 'Across the start' },
        { start: 14, end: 16, text: 'Inside' },
        { start: 30, end: 31, text: 'After' },
      ],
      [{ start: 14, end: 15, text: 'Inside' }],
      { from: 10, to: 20, at: 2 },
    );
    expect(cues).toEqual([
      { start: 2, end: 4, text: 'Across the start' },
      {
        start: 6,
        end: 8,
        text: 'Inside',
        words: [{ start: 6, end: 7, text: 'Inside' }],
      },
    ]);
  });

  test('reads uploads from storage, and only public https links', () => {
    const key = `abc123/${hash}`;
    expect(mediaFile(`/api/media/${key}`)).toEqual({ key });
    expect(mediaFile(`http://localhost:4173/api/media/${hash}`)).toEqual({
      key: hash,
    });
    expect(mediaFile('https://example.com/a.mp4')).toEqual({
      url: 'https://example.com/a.mp4',
    });
    expect(mediaFile('http://localhost:4173/video.mp4')).toBeNull();
    expect(mediaFile('https://127.0.0.1/video.mp4')).toBeNull();
  });

  test('keeps what starts in the part a piece answers for', () => {
    expect(
      keepPart(
        {
          segments: [
            { start: 0, end: 1, text: 'Overlap before' },
            { start: 3, end: 5, text: 'Kept' },
            { start: 13, end: 14, text: 'Overlap after' },
          ],
          words: [{ start: 3, end: 4, text: 'Kept' }],
        },
        8,
        { keepFrom: 10, keepTo: 20 },
      ),
    ).toEqual({
      segments: [{ start: 11, end: 13, text: 'Kept' }],
      words: [{ start: 11, end: 12, text: 'Kept' }],
    });
  });

  test('names file encodings the way the gateway does', () => {
    expect(audioFormat('audio/mpeg')).toBe('mp3');
    expect(audioFormat('video/mp4')).toBe('mp4');
    expect(audioFormat('audio/webm; codecs=opus')).toBe('webm');
    expect(audioFormat('image/png')).toBeNull();
  });
});
