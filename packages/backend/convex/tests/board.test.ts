import { describe, expect, test } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { setup, signIn } from './test.setup';

const ANY = { kind: 'agent' as const, name: 'Any agent' };

describe('board', () => {
  test('issues, sub-issues and a batch of moves keep their history', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const made = await alice.as.mutation(api.api.board.add, {
      issues: [
        { title: 'Cut the intro', project: 'promo' },
        { title: 'Pick music', project: 'promo', assignee: ANY },
        { title: 'Plan next week' },
      ],
    });
    expect(made.map(issue => issue.number)).toEqual([1, 2, 3]);
    const [sub] = await alice.as.mutation(api.api.board.add, {
      issues: [
        { title: 'Trim the logo', parent: made[0].id, project: 'promo' },
      ],
    });
    await expect(
      alice.as.mutation(api.api.board.change, {
        changes: [{ id: made[0].id, parent: sub.id }],
      }),
    ).rejects.toThrow('under itself');
    await expect(
      alice.as.mutation(api.api.board.add, { issues: [{ title: '  ' }] }),
    ).rejects.toThrow('title');

    await alice.as.mutation(api.api.board.change, {
      changes: [
        { id: made[0].id, status: 'in_progress' },
        { id: made[1].id, status: 'cancelled', note: 'Using the voiceover' },
      ],
    });
    const promo = await alice.as.query(api.api.board.list, {});
    expect(promo.map(issue => [issue.number, issue.status])).toEqual([
      [4, 'todo'],
      [3, 'todo'],
      [2, 'cancelled'],
      [1, 'in_progress'],
    ]);
    const { children, events } = await alice.as.query(api.api.board.issue, {
      id: made[1].id,
    });
    expect(children).toEqual([]);
    expect(events.map(e => [e.kind, e.from, e.to, e.note])).toEqual([
      ['comment', undefined, undefined, 'Using the voiceover'],
      ['status', 'todo', 'cancelled', undefined],
      ['created', undefined, undefined, undefined],
    ]);
    expect(
      (await alice.as.query(api.api.board.issue, { id: made[0].id })).children,
    ).toHaveLength(1);

    await alice.as.mutation(api.api.projects.create, { name: 'promo' });
    const renamed = await alice.as.mutation(api.api.projects.rename, {
      name: 'promo',
      to: 'launch',
    });
    expect(
      await alice.as.query(api.api.board.list, { project: renamed }),
    ).toHaveLength(4);

    await alice.as.mutation(api.api.board.remove, { ids: [made[0].id] });
    expect(
      (await alice.as.query(api.api.board.list, {})).map(i => i.number),
    ).toEqual([3, 2]);
  });

  test('reviews go round again and approving merges the draft', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.projects.create, { name: 'promo' });
    const { project: draft } = await t.mutation(
      internal.model.history.draftForUser,
      { userId: alice.userId, project: 'promo', draft: 'red' },
    );
    await alice.as.mutation(api.api.projects.apply, {
      name: draft,
      operations: [
        {
          op: 'put',
          index: 0,
          item: {
            id: 'dot',
            type: 'circle',
            name: 'Dot',
            scene: 'example',
            hidden: false,
            values: { fill: 'red' },
          },
        },
      ],
    });
    const agent = {
      kind: 'agent' as const,
      id: 'connection',
      name: 'Claude',
    };
    const save = (issues: object[]) =>
      t.mutation(internal.model.board.saveForUser, {
        userId: alice.userId,
        person: alice.userId,
        agent,
        project: 'promo',
        issues: issues as never,
      });
    const {
      created: [made],
    } = await save([{ title: 'Make the dot red', assignee: agent }]);
    expect(
      await t.query(internal.model.board.asksForUser, {
        userId: alice.userId,
        agent: 'connection',
        project: 'promo',
      }),
    ).toEqual([{ id: made.id, number: 1, task: 'Make the dot red' }]);

    await save([
      { id: made.id, status: 'in_progress' },
      { id: made.id, status: 'done', review: 'needed', draft, result: 'Red' },
    ]);
    await alice.as.mutation(api.api.board.change, {
      changes: [{ id: made.id, review: 'changes', note: 'Darker, please' }],
    });
    const asks = await t.query(internal.model.board.asksForUser, {
      userId: alice.userId,
      agent: 'connection',
      project: 'promo',
    });
    expect(asks).toEqual([
      { id: made.id, number: 1, task: 'Make the dot red', changesAsked: true },
    ]);
    await save([{ id: made.id, status: 'done', review: 'needed' }]);
    const [again] = await alice.as.query(api.api.board.list, {});
    expect(again).toMatchObject({ review: 'needed', rounds: 2, draft });

    await alice.as.mutation(api.api.board.change, {
      changes: [{ id: made.id, review: 'reviewing' }],
    });
    await alice.as.mutation(api.api.board.change, {
      changes: [{ id: made.id, review: 'approved' }],
    });
    const { issue, events } = await alice.as.query(api.api.board.issue, {
      id: made.id,
    });
    expect(issue).toMatchObject({
      status: 'done',
      review: 'approved',
      reviewer: { kind: 'person', name: 'Alice' },
    });
    expect(issue.draft).toBeUndefined();
    expect(events[0].note).toBe('Merged its draft into promo.');
    expect(events.some(e => e.kind === 'review' && e.note === 'Round 2')).toBe(
      true,
    );
    const { document } = (await alice.as.query(api.api.projects.load, {
      name: 'promo',
    }))!;
    expect(document.items).toMatchObject([
      { id: 'dot', values: { fill: 'red' } },
    ]);
  });

  test('people in a shared video see only its issues', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    await alice.as.mutation(api.api.projects.create, { name: 'promo' });
    await alice.as.mutation(api.api.board.add, {
      issues: [{ title: 'Shared', project: 'promo' }, { title: 'Private' }],
    });
    const { edit } = await alice.as.mutation(api.api.sessions.start, {
      project: 'promo',
    });
    const project = await bob.as.mutation(api.api.sessions.join, {
      code: edit,
    });
    const seen = await bob.as.query(api.api.board.list, { project });
    expect(seen.map(issue => issue.title)).toEqual(['Shared']);
    const team = await bob.as.query(api.api.board.team, { project });
    expect(team.map(member => member.name)).toEqual([
      'Bob',
      'Alice',
      'Any agent',
    ]);
    await bob.as.mutation(api.api.board.add, {
      project,
      issues: [{ title: 'From Bob' }],
    });
    const all = await alice.as.query(api.api.board.list, {});
    expect(all[0]).toMatchObject({ title: 'From Bob', project: 'promo' });
    await expect(
      bob.as.mutation(api.api.board.change, {
        project,
        changes: [{ id: all[1]._id, title: 'Mine now' }],
      }),
    ).rejects.toThrow("isn't on promo");
  });
});
