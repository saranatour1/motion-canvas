import type {Project} from '@saranatour1/core';
import {Editor, type NodeLibrary} from '@motion-canvas/editor-react';
import {createFileRoute} from '@tanstack/react-router';
import {useEffect, useState} from 'react';
import {convexProjectStore} from '../storage/convexProjectStore';
import {uploadMedia} from '../storage/uploadMedia';

const PROJECT_SRC = '/project/project.js';
const LIBRARY_SRC = '/project/library.js';

// Projects are saved to Convex when the app is built with its URL, which
// `convex dev` writes to `.env.local`. Without it, they stay in the browser.
const CONVEX_URL = import.meta.env.VITE_CONVEX_URL;
const projectStore = CONVEX_URL ? convexProjectStore(CONVEX_URL) : undefined;

export const Route = createFileRoute('/')({
  // The editor needs the canvas and the DOM, so this route renders in the
  // browser only.
  ssr: false,
  component: Home,
});

type State =
  | {status: 'loading'}
  | {status: 'error'}
  | {status: 'ready'; project: Project; library?: NodeLibrary};

function Home() {
  const [state, setState] = useState<State>({status: 'loading'});

  useEffect(() => {
    let disposed = false;
    // The project is a separate bundle with its own copy of core, so it is
    // loaded at runtime instead of being part of the app's build. The node
    // library comes from the same bundle; without it the editor still opens,
    // but items can't be added.
    Promise.all([
      import(/* @vite-ignore */ PROJECT_SRC),
      import(/* @vite-ignore */ LIBRARY_SRC).catch(error => {
        console.warn('The node library could not be loaded.', error);
        return null;
      }),
    ])
      .then(([project, library]) => {
        if (disposed) return;
        setState({
          status: 'ready',
          project: project.default,
          library: library ?? undefined,
        });
      })
      .catch(error => {
        console.error(error);
        if (!disposed) setState({status: 'error'});
      });
    return () => {
      disposed = true;
    };
  }, []);

  if (state.status === 'ready') {
    return (
      <Editor
        library={state.library}
        project={state.project}
        projectStore={projectStore}
        sceneLengthVariable="sceneLength"
        uploadMedia={uploadMedia}
      />
    );
  }

  return (
    <main className="flex h-dvh items-center justify-center text-muted-foreground text-sm">
      {state.status === 'loading'
        ? 'Loading the project'
        : 'The project could not be loaded'}
    </main>
  );
}
