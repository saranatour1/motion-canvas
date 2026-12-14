import type { NodeLibrary } from '@motion-canvas/editor-react';
import type { Project } from '@saranatour1/core';

const PROJECT_SRC = '/project/project.js';
const LIBRARY_SRC = '/project/library.js';

export interface ProjectBundle {
  project: Project;
  library?: NodeLibrary;
}

let loading: Promise<ProjectBundle> | null = null;
let defaults: {
  project: Project;
  size: ReturnType<Project['meta']['shared']['size']['get']>;
  variables: Project['variables'];
} | null = null;
let opened: { name?: string } | null = null;

export function loadProjectBundle(): Promise<ProjectBundle> {
  loading ??= Promise.all([
    import(/* @vite-ignore */ new URL(PROJECT_SRC, location.origin).href),
    import(/* @vite-ignore */ new URL(LIBRARY_SRC, location.origin).href).catch(
      error => {
        console.warn('The node library could not be loaded.', error);
        return null;
      },
    ),
  ]).then(
    ([module, library]) => {
      const project = module.default as Project;
      defaults = {
        project,
        size: project.meta.shared.size.get(),
        variables: { ...project.variables },
      };
      return { project, library: library ?? undefined };
    },
    error => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

export function openInBundle(name: string | undefined) {
  const last = opened;
  opened = { name };
  if (!last || !defaults) return;
  const own = defaults.project.name;
  if ((last.name ?? own) === (name ?? own)) return;
  defaults.project.meta.shared.size.set(defaults.size);
  defaults.project.variables = { ...defaults.variables };
}
