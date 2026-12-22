import { describe, expect, test } from 'vite-plus/test';
import { api } from '../_generated/api';
import { MAX_SKILL_VERSIONS } from '../lib/limits';
import { keyFor, setup, signIn, tool } from './test.setup';

const PLAYBOOK = '1. Open on the result.\n2. Captions one word at a time.';

describe('skills', () => {
  test('an agent starts a skill, and the next one reads and improves it', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);

    const started = await tool(t, key, 'save_skill', {
      name: 'Podcast Shorts',
      description: 'Vertical shorts cut from a podcast stream',
      body: PLAYBOOK,
      change: 'First take',
      project: 'Episode 1',
      agent: 'editor agent',
    });
    expect(started.structuredContent).toEqual({
      name: 'podcast-shorts',
      version: 1,
    });

    const listed = await tool(t, key, 'list_skills', {});
    expect(listed.structuredContent.skills).toMatchObject([
      {
        name: 'podcast-shorts',
        description: 'Vertical shorts cut from a podcast stream',
        version: 1,
        change: 'First take',
        by: 'editor agent',
      },
    ]);

    const read = await tool(t, key, 'get_skill', { name: 'podcast shorts' });
    expect(read.structuredContent).toMatchObject({
      body: PLAYBOOK,
      version: 1,
      history: [{ version: 1, change: 'First take', project: 'Episode 1' }],
    });

    const improved = await tool(t, key, 'save_skill', {
      name: 'podcast-shorts',
      body: `${PLAYBOOK}\n3. Cut on the beat.`,
      change: 'The person tightened the cuts to the beat',
      version: 1,
    });
    expect(improved.structuredContent.version).toBe(2);
    const after = await tool(t, key, 'get_skill', { name: 'podcast-shorts' });
    expect(after.structuredContent.description).toBe(
      'Vertical shorts cut from a podcast stream',
    );
    expect(
      after.structuredContent.history.map(
        (v: { version: number }) => v.version,
      ),
    ).toEqual([2, 1]);
  });

  test('a rewrite from an old version or without one is refused', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    const first = {
      name: 'demo',
      description: 'Product demos',
      body: PLAYBOOK,
      change: 'First take',
    };
    await tool(t, key, 'save_skill', first);

    const again = await tool(t, key, 'save_skill', first);
    expect(again.isError).toBe(true);
    expect(again.content[0].text).toContain('already exists');

    await tool(t, key, 'save_skill', { ...first, version: 1, change: 'More' });
    const stale = await tool(t, key, 'save_skill', {
      ...first,
      version: 1,
      change: 'Late',
    });
    expect(stale.isError).toBe(true);
    expect(stale.content[0].text).toContain('version 2');

    const nameless = await tool(t, key, 'save_skill', {
      ...first,
      name: '  ',
    });
    expect(nameless.isError).toBe(true);
  });

  test('a skill keeps its last versions', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const key = await keyFor(t, alice.userId);
    await tool(t, key, 'save_skill', {
      name: 'demo',
      description: 'Product demos',
      body: 'v1',
      change: 'v1',
    });
    for (let version = 1; version <= MAX_SKILL_VERSIONS + 2; version++) {
      await tool(t, key, 'save_skill', {
        name: 'demo',
        body: `v${version + 1}`,
        change: `v${version + 1}`,
        version,
      });
    }
    const [skill] = await alice.as.query(api.api.skills.list, {});
    expect(skill.versions).toHaveLength(MAX_SKILL_VERSIONS);
    expect(skill.versions[0].version).toBe(MAX_SKILL_VERSIONS + 3);
  });

  test('the person edits, goes back and deletes in the editor', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    const key = await keyFor(t, alice.userId);
    await tool(t, key, 'save_skill', {
      name: 'demo',
      description: 'Product demos',
      body: 'Zoom on every click.',
      change: 'First take',
    });
    await alice.as.mutation(api.api.skills.write, {
      name: 'demo',
      body: 'Zoom only on the important clicks.',
      change: 'Too much zoom',
      version: 1,
    });
    expect(await bob.as.query(api.api.skills.list, {})).toEqual([]);
    await expect(
      bob.as.mutation(api.api.skills.remove, { name: 'demo' }),
    ).rejects.toThrow('There is no skill named demo');

    await alice.as.mutation(api.api.skills.restore, {
      name: 'demo',
      version: 1,
    });
    const read = await tool(t, key, 'get_skill', { name: 'demo' });
    expect(read.structuredContent).toMatchObject({
      body: 'Zoom on every click.',
      version: 3,
      history: [
        { change: 'Went back to version 1.', by: 'editor' },
        { change: 'Too much zoom', by: 'editor' },
        { change: 'First take', by: 'agent' },
      ],
    });

    await alice.as.mutation(api.api.skills.remove, { name: 'demo' });
    const gone = await tool(t, key, 'get_skill', { name: 'demo' });
    expect(gone.isError).toBe(true);
  });
});
