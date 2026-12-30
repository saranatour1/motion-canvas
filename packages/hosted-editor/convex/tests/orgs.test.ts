import { describe, expect, test } from 'vite-plus/test';
import { api } from '../_generated/api';
import { setup, signIn, type Test } from './test.setup';

const rect = (id: string) => ({
  op: 'put' as const,
  item: {
    id,
    type: 'rect',
    scene: 'example',
    name: id,
    hidden: false,
    values: {},
  },
  index: 0,
});

async function team(t: Test) {
  const alice = await signIn(t, 'Alice');
  const bob = await signIn(t, 'Bob');
  const cara = await signIn(t, 'Cara');
  await alice.as.mutation(api.api.projects.apply, {
    name: 'Launch',
    operations: [rect('logo')],
  });
  const org = await alice.as.mutation(api.api.orgs.create, { name: 'Studio' });
  const seen = await alice.as.query(api.api.orgs.get, { org });
  const invites = seen!.invites!;
  return { alice, bob, cara, org, invites };
}

describe('organizations', () => {
  test('people join by role and reach shared projects by their role', async () => {
    const t = setup();
    const { alice, bob, cara, org, invites } = await team(t);
    const shared = `~${alice.userId}/Launch`;

    await alice.as.mutation(api.api.orgs.setProject, {
      project: 'Launch',
      org,
    });
    await expect(
      bob.as.query(api.api.projects.load, { name: shared }),
    ).rejects.toThrow("aren't in a session");

    expect(
      await bob.as.mutation(api.api.orgs.join, { code: invites.member }),
    ).toBe(org);
    await cara.as.mutation(api.api.orgs.join, { code: invites.viewer });

    await bob.as.mutation(api.api.projects.apply, {
      name: shared,
      operations: [rect('title')],
    });
    await expect(
      cara.as.mutation(api.api.projects.apply, {
        name: shared,
        operations: [rect('nope')],
      }),
    ).rejects.toThrow('to watch');
    expect(
      (await cara.as.query(api.api.projects.load, { name: shared }))?.document
        .items,
    ).toHaveLength(2);

    expect(await cara.as.query(api.api.sessions.joined, {})).toMatchObject([
      { project: shared, role: 'view', org: 'Studio' },
    ]);
    const asCara = await cara.as.query(api.api.orgs.get, { org });
    expect(asCara).not.toHaveProperty('invites');
    expect(asCara?.abilities).toEqual(['projects.view']);
    const session = await bob.as.query(api.api.sessions.forProject, {
      project: shared,
    });
    expect(session).toMatchObject({
      live: true,
      org: { name: 'Studio', canRemove: false },
    });
  });

  test('roles change only up to your own, and an owner always stays', async () => {
    const t = setup();
    const { alice, bob, cara, org, invites } = await team(t);
    await bob.as.mutation(api.api.orgs.join, { code: invites.admin });
    await cara.as.mutation(api.api.orgs.join, { code: invites.member });

    await expect(
      cara.as.mutation(api.api.orgs.setRole, {
        org,
        person: bob.userId,
        role: 'viewer',
      }),
    ).rejects.toThrow('Only admins');
    await expect(
      bob.as.mutation(api.api.orgs.setRole, {
        org,
        person: cara.userId,
        role: 'owner',
      }),
    ).rejects.toThrow('above your own');
    await expect(
      bob.as.mutation(api.api.orgs.removeMember, { org, person: alice.userId }),
    ).rejects.toThrow('above your role');
    await bob.as.mutation(api.api.orgs.setRole, {
      org,
      person: cara.userId,
      role: 'viewer',
    });
    await expect(
      alice.as.mutation(api.api.orgs.removeMember, {
        org,
        person: alice.userId,
      }),
    ).rejects.toThrow('needs an owner');
    await expect(bob.as.mutation(api.api.orgs.remove, { org })).rejects.toThrow(
      'Only owners',
    );

    const members = (await alice.as.query(api.api.orgs.get, { org }))!.members;
    expect(members.map(m => [m.name, m.role])).toEqual([
      ['Alice', 'owner'],
      ['Bob', 'admin'],
      ['Cara', 'viewer'],
    ]);
  });

  test('leaving takes your projects out, and old invites stop working', async () => {
    const t = setup();
    const { alice, bob, org, invites } = await team(t);
    await bob.as.mutation(api.api.orgs.join, { code: invites.member });
    await bob.as.mutation(api.api.projects.apply, {
      name: 'Mine',
      operations: [rect('a')],
    });
    await bob.as.mutation(api.api.orgs.setProject, { project: 'Mine', org });
    expect(
      (await alice.as.query(api.api.orgs.get, { org }))!.projects,
    ).toMatchObject([{ name: 'Mine', owner: 'Bob', mine: false }]);

    await bob.as.mutation(api.api.orgs.removeMember, {
      org,
      person: bob.userId,
    });
    expect((await alice.as.query(api.api.orgs.get, { org }))!.projects).toEqual(
      [],
    );
    await alice.as.mutation(api.api.orgs.resetInvites, { org });
    await expect(
      bob.as.mutation(api.api.orgs.join, { code: invites.member }),
    ).rejects.toThrow('no longer works');
  });

  test('people in an organization project see each other’s cursors', async () => {
    const t = setup();
    const { alice, bob, org, invites } = await team(t);
    const shared = `~${alice.userId}/Launch`;
    await bob.as.mutation(api.api.orgs.join, { code: invites.viewer });

    await alice.as.mutation(api.api.cursors.move, {
      project: 'Launch',
      x: 0.5,
      y: 0.25,
    });
    expect(
      await bob.as
        .query(api.api.cursors.forProject, { project: shared })
        .catch(() => []),
    ).toEqual([]);

    await alice.as.mutation(api.api.orgs.setProject, {
      project: 'Launch',
      org,
    });
    await alice.as.mutation(api.api.cursors.move, {
      project: 'Launch',
      x: 0.5,
      y: 9,
      item: 'logo',
    });
    expect(
      await bob.as.query(api.api.cursors.forProject, { project: shared }),
    ).toMatchObject([{ name: 'Alice', x: 0.5, y: 2, item: 'logo' }]);
    expect(
      await alice.as.query(api.api.cursors.forProject, { project: 'Launch' }),
    ).toEqual([]);

    await alice.as.mutation(api.api.cursors.move, { project: 'Launch' });
    expect(
      await bob.as.query(api.api.cursors.forProject, { project: shared }),
    ).toEqual([]);
  });
});
