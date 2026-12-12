import type {NodeLibrary} from '@motion-canvas/editor-react';
import type {Project} from '@saranatour1/core';

const PROJECT_SRC = '/project/project.js';
const LIBRARY_SRC = '/project/library.js';

export interface ProjectBundle {
  project: Project;
  /** Without it the editor still opens, but items can't be added. */
  library?: NodeLibrary;
}

let loading: Promise<ProjectBundle> | null = null;
/** What the loaded project came with, before the editor changed it. */
let defaults: {
  project: Project;
  size: ReturnType<Project['meta']['shared']['size']['get']>;
  variables: Project['variables'];
} | null = null;
/** The person's project the editor last opened, if any was yet. */
let opened: {name?: string} | null = null;

/**
 * The project and its node library. They are a separate bundle with their
 * own copy of core, so they are loaded at runtime instead of being part of
 * the app's build. Loaded once per page: opening another project reuses
 * them. A failed load is tried again next time.
 */
export function loadProjectBundle(): Promise<ProjectBundle> {
  loading ??= Promise.all([
    import(/* @vite-ignore */ PROJECT_SRC),
    import(/* @vite-ignore */ LIBRARY_SRC).catch(error => {
      console.warn('The node library could not be loaded.', error);
      return null;
    }),
  ]).then(
    ([module, library]) => {
      const project = module.default as Project;
      defaults = {
        project,
        size: project.meta.shared.size.get(),
        variables: {...project.variables},
      };
      return {project, library: library ?? undefined};
    },
    error => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

/**
 * Called on every visit to the editor, before it renders, with the project
 * being opened. When that is another project than last time, it puts back
 * the video size and variables the bundle came with: the editor sets both on
 * the one shared project, so without this a project with no saved size
 * would open at the last one's.
 */
export function openInBundle(name: string | undefined) {
  const last = opened;
  opened = {name};
  if (!last || !defaults) return;
  // Without `?project`, the editor opens the bundle's own project.
  const own = defaults.project.name;
  if ((last.name ?? own) === (name ?? own)) return;
  defaults.project.meta.shared.size.set(defaults.size);
  defaults.project.variables = {...defaults.variables};
}
