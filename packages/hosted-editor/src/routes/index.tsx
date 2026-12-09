import type {Project} from '@saranatour1/core';
import {Editor} from '@motion-canvas/editor-react';
import {createFileRoute} from '@tanstack/react-router';
import {useEffect, useState} from 'react';

const PROJECT_SRC = '/project/project.js';

export const Route = createFileRoute('/')({
  // The editor needs the canvas and the DOM, so this route renders in the
  // browser only.
  ssr: false,
  component: Home,
});

type State =
  | {status: 'loading'}
  | {status: 'error'}
  | {status: 'ready'; project: Project};

function Home() {
  const [state, setState] = useState<State>({status: 'loading'});

  useEffect(() => {
    let disposed = false;
    // The project is a separate bundle with its own copy of core, so it is
    // loaded at runtime instead of being part of the app's build.
    import(/* @vite-ignore */ PROJECT_SRC)
      .then(module => {
        if (!disposed) setState({status: 'ready', project: module.default});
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
    return <Editor project={state.project} />;
  }

  return (
    <main className="flex h-dvh items-center justify-center text-muted-foreground text-sm">
      {state.status === 'loading'
        ? 'Loading the project'
        : 'The project could not be loaded'}
    </main>
  );
}
