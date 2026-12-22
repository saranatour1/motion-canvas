import {
  type NodeLibrary,
  fittedSceneLength,
} from '@motion-canvas/editor-react';
import { type Project, Vector2 } from '@saranatour1/core';

const PROJECT_SRC = '/project/project.js';
const LIBRARY_SRC = '/project/library.js';

export const SCENE_LENGTH_VARIABLE = 'sceneLength';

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

let rendering: Promise<Project> | null = null;

export async function loadRenderBundle(
  size: { width: number; height: number } | undefined,
  lastFrame: number,
): Promise<ProjectBundle> {
  const { library } = await loadProjectBundle();
  rendering ??= import(
    /* @vite-ignore */ new URL(`${PROJECT_SRC}?render`, location.origin).href
  ).then(
    module => module.default as Project,
    error => {
      rendering = null;
      throw error;
    },
  );
  const project = await rendering;
  const own = defaults!;
  project.meta.shared.size.set(
    size ? new Vector2(size.width, size.height) : own.size,
  );
  const { fps } = project.meta.getFullPreviewSettings();
  project.variables = {
    ...own.variables,
    ...(lastFrame > 0
      ? {
          [SCENE_LENGTH_VARIABLE]: fittedSceneLength(lastFrame / fps),
        }
      : {}),
  };
  return { project, library };
}
