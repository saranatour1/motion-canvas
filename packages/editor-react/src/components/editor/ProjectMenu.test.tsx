import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ProjectsMenu } from './ProjectsView';
import { ProjectMenu } from './TopBar';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const unmounts: (() => void)[] = [];
afterEach(() => unmounts.splice(0).forEach(unmount => unmount()));

async function open(current: string) {
  const projects: ProjectsMenu = {
    list: [
      { name: 'Intro', updatedAt: Date.now() },
      { name: 'Demo', updatedAt: Date.now() },
    ],
    deleted: [],
    onOpen: vi.fn(),
    onCreate: vi.fn(() => Promise.resolve()),
    onRename: vi.fn((_name: string, to: string) => Promise.resolve(to)),
    onDuplicate: vi.fn((name: string) => Promise.resolve(name)),
    onDelete: vi.fn(() => Promise.resolve()),
    onPurge: vi.fn(() => Promise.resolve()),
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <ProjectMenu
        current={current}
        onShowAll={() => {}}
        projects={projects}
      />,
    ),
  );
  unmounts.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('[title="Open or start a project"]')!
      .click(),
  );
  return projects;
}

const deleteButton = (name: string) =>
  document.querySelector<HTMLButtonElement>(`[aria-label="Delete ${name}"]`)!;

describe('ProjectMenu delete', () => {
  it('shows a delete button on every project', async () => {
    await open('Intro');
    expect(deleteButton('Intro')).not.toBeNull();
    expect(deleteButton('Demo')).not.toBeNull();
  });

  it('deletes another project without opening it', async () => {
    const projects = await open('Intro');
    await act(async () => deleteButton('Demo').click());
    expect(projects.onDelete).toHaveBeenCalledWith('Demo', true);
    expect(projects.onOpen).not.toHaveBeenCalled();
  });

  it('opens another project after deleting the open one', async () => {
    const projects = await open('Intro');
    await act(async () => deleteButton('Intro').click());
    expect(projects.onDelete).toHaveBeenCalledWith('Intro', true);
    expect(projects.onOpen).toHaveBeenCalledWith('Demo');
  });
});

describe('ProjectMenu shared projects', () => {
  it('shows shared projects by their own name and opens them', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const onOpen = vi.fn();
    const projects: ProjectsMenu = {
      list: [{ name: 'Intro', updatedAt: Date.now() }],
      deleted: [],
      shared: [
        { name: '~a/Launch', title: 'Launch', owner: 'Alice' },
        { name: '~a/Promo', title: 'Promo', owner: 'Alice' },
      ],
      onOpen,
      onCreate: vi.fn(() => Promise.resolve()),
      onRename: vi.fn((_name: string, to: string) => Promise.resolve(to)),
      onDuplicate: vi.fn((name: string) => Promise.resolve(name)),
      onDelete: vi.fn(() => Promise.resolve()),
      onPurge: vi.fn(() => Promise.resolve()),
    };
    act(() =>
      root.render(
        <ProjectMenu
          current="~a/Launch"
          onShowAll={() => {}}
          projects={projects}
        />,
      ),
    );
    unmounts.push(() => {
      act(() => root.unmount());
      host.remove();
    });
    const trigger = host.querySelector<HTMLButtonElement>(
      '[title="Open or start a project"]',
    )!;
    expect(trigger.textContent).toBe('Launch');
    await act(async () => trigger.click());
    expect(deleteButton('~a/Launch')).toBeNull();
    expect(document.body.textContent).toContain('Shared with you');
    const promo = [...document.querySelectorAll('[role="menuitem"]')].find(
      item => item.textContent?.startsWith('Promo'),
    ) as HTMLElement;
    await act(async () => promo.click());
    expect(onOpen).toHaveBeenCalledWith('~a/Promo');
  });
});
