import type {Project} from '@saranatour1/core';
import {
  Editor,
  type ActivityHistory,
  type MediaFile,
  type NodeLibrary,
} from '@motion-canvas/editor-react';
import {createFileRoute} from '@tanstack/react-router';
import {type ConvexReactClient, useQuery} from 'convex/react';
import {useEffect, useMemo, useState} from 'react';
import {Account} from '../auth/Account';
import {SignedIn} from '../auth/SignedIn';
import {api} from '../lib/api';
import {Message} from '../components/Message';
import {convex} from '../lib/convex';
import {convexProjectStore} from '../storage/convexProjectStore';
import {useDrawFrames} from '../storage/drawFrames';
import {useListenToMedia} from '../storage/listenToMedia';
import {createUploadMedia} from '../storage/uploadMedia';

const PROJECT_SRC = '/project/project.js';
const LIBRARY_SRC = '/project/library.js';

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

  if (state.status !== 'ready') {
    return (
      <Message>
        {state.status === 'loading'
          ? 'Loading the project'
          : 'The project could not be loaded'}
      </Message>
    );
  }

  // Without Convex, projects stay in the browser and nobody signs in.
  if (!convex) {
    return (
      <Editor
        library={state.library}
        project={state.project}
        sceneLengthVariable="sceneLength"
      />
    );
  }

  return (
    <SignedIn client={convex}>
      <SignedInEditor
        client={convex}
        library={state.library}
        project={state.project}
      />
    </SignedIn>
  );
}

/** The editor for someone signed in, saving to their account. */
function SignedInEditor({
  client,
  project,
  library,
}: {
  client: ConvexReactClient;
  project: Project;
  library?: NodeLibrary;
}) {
  const projectStore = useMemo(() => convexProjectStore(client), [client]);
  const uploadMedia = useMemo(() => createUploadMedia(client), [client]);
  const stored = useQuery(api.media.list);
  useListenToMedia(client, stored);
  useDrawFrames(client, project, library);
  const activity = useQuery(api.history.activity, {project: project.name});
  const history = useMemo<ActivityHistory>(
    () => ({
      diff: rev => client.query(api.history.diff, {project: project.name, rev}),
      restore: rev =>
        client.mutation(api.history.restore, {project: project.name, rev}),
    }),
    [client, project.name],
  );
  const media = useMemo<MediaFile[] | undefined>(
    () =>
      stored?.map(file => ({
        url: file.src,
        name: file.name,
        type: file.type,
        size: file.size,
      })),
    [stored],
  );
  return (
    <Editor
      account={<Account />}
      activity={activity ?? null}
      history={history}
      library={library}
      media={media}
      project={project}
      projectStore={projectStore}
      sceneLengthVariable="sceneLength"
      uploadMedia={uploadMedia}
    />
  );
}
