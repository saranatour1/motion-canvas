import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { type ProjectsMenu, ProjectsView } from './ProjectsView';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const unmounts: (() => void)[] = [];
afterEach(() => unmounts.splice(0).forEach(unmount => unmount()));

function mount(current: string) {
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
      <ProjectsView current={current} onClose={() => {}} projects={projects} />,
    ),
  );
  unmounts.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, projects };
}

const deleteButton = (host: HTMLElement, name: string) =>
  host.querySelector<HTMLButtonElement>(`[aria-label="Delete ${name}"]`)!;

describe('ProjectsView delete', () => {
  it('deletes another project and stays put', async () => {
    const { host, projects } = mount('Intro');
    await act(async () => deleteButton(host, 'Demo').click());
    expect(projects.onDelete).toHaveBeenCalledWith('Demo', true);
    expect(projects.onOpen).not.toHaveBeenCalled();
  });

  it('opens another project after deleting the open one', async () => {
    const { host, projects } = mount('Intro');
    await act(async () => deleteButton(host, 'Intro').click());
    expect(projects.onDelete).toHaveBeenCalledWith('Intro', true);
    expect(projects.onOpen).toHaveBeenCalledWith('Demo');
  });
});

describe('ProjectsView layout', () => {
  afterEach(() => localStorage.clear());

  it('switches to a list and keeps it for next time', async () => {
    const { host } = mount('Intro');
    expect(host.querySelector('ul.divide-y')).toBeNull();
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label="List"]')!.click(),
    );
    expect(host.querySelectorAll('ul.divide-y > li')).toHaveLength(2);
    expect(localStorage.getItem('projects-layout')).toBe('"list"');
  });
});
