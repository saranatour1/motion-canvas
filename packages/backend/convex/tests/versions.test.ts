import { describe, expect, test } from 'vite-plus/test';
import { api } from '../_generated/api';
import { projectList, setup, signIn } from './test.setup';

const video = (id: string, src: string) => ({
  id,
  type: 'video',
  scene: 'example',
  name: id,
  values: { src },
});

async function itemsOf(
  { as }: Awaited<ReturnType<typeof signIn>>,
  name: string,
) {
  return (await as.query(api.api.projects.load, { name }))?.document.items;
}

describe('versions', () => {
  test('keeps versions of a video under the original', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.projects.create, { name: 'Talk' });
    await alice.as.mutation(api.api.projects.apply, {
      name: 'Talk',
      operations: [
        { op: 'put', item: video('a', 'https://example.com/a.mp4'), index: 0 },
      ],
    });
    await alice.as.mutation(api.api.versions.setPoster, {
      project: 'Talk',
      poster: { src: 'https://example.com/a.mp4', kind: 'video' },
    });

    const second = await alice.as.mutation(api.api.versions.create, {
      project: 'Talk',
    });
    expect(second).toBe('Talk / Version 2');
    expect(await itemsOf(alice, second)).toEqual([
      video('a', 'https://example.com/a.mp4'),
    ]);

    await alice.as.mutation(api.api.projects.apply, {
      name: second,
      operations: [
        { op: 'put', item: video('b', 'https://example.com/b.mp4'), index: 1 },
      ],
    });
    const third = await alice.as.mutation(api.api.versions.create, {
      project: second,
    });
    expect(third).toBe('Talk / Version 3');
    expect(await itemsOf(alice, third)).toHaveLength(2);
    expect(await itemsOf(alice, 'Talk')).toHaveLength(1);

    await alice.as.mutation(api.api.versions.rename, {
      project: third,
      title: '  Short cut ',
    });
    const both = { original: 'Talk', versions: [second, third] };
    for (const name of [both.original, ...both.versions]) {
      const shown = await alice.as.query(api.api.versions.forProject, {
        project: name,
      });
      expect(shown?.original).toMatchObject({
        project: 'Talk',
        title: 'Original',
        poster: { src: 'https://example.com/a.mp4', kind: 'video' },
      });
      expect(
        shown?.versions.map(({ project, title }) => [project, title]),
      ).toEqual([
        [second, 'Version 2'],
        [third, 'Short cut'],
      ]);
    }
    expect((await projectList(alice)).map(project => project.name)).toEqual([
      'Talk',
    ]);

    await alice.as.mutation(api.api.versions.remove, { project: second });
    expect(
      (
        await alice.as.query(api.api.versions.forProject, { project: 'Talk' })
      )?.versions.map(({ title }) => title),
    ).toEqual(['Short cut']);
    expect(
      await alice.as.mutation(api.api.versions.create, { project: 'Talk' }),
    ).toBe('Talk / Version 2');
  });

  test("refuses what isn't a version, and other people's projects", async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    await alice.as.mutation(api.api.projects.create, { name: 'Talk' });
    await expect(
      alice.as.mutation(api.api.versions.rename, {
        project: 'Talk',
        title: 'Main',
      }),
    ).rejects.toThrow("Talk isn't a version.");
    await expect(
      alice.as.mutation(api.api.versions.remove, { project: 'Talk' }),
    ).rejects.toThrow("Talk isn't a version.");
    await expect(
      bob.as.mutation(api.api.versions.create, { project: 'Talk' }),
    ).rejects.toThrow('There is no project named Talk.');
    expect(
      await bob.as.query(api.api.versions.forProject, { project: 'Talk' }),
    ).toBeNull();
    const version = await alice.as.mutation(api.api.versions.create, {
      project: 'Talk',
    });
    await expect(
      alice.as.mutation(api.api.versions.rename, {
        project: version,
        title: '   ',
      }),
    ).rejects.toThrow('Give the version a title.');
  });
});
