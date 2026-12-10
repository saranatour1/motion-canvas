import type {Project} from '@saranatour1/core';
import {
  Editor,
  type MediaFile,
  type NodeLibrary,
} from '@motion-canvas/editor-react';
import {createFileRoute} from '@tanstack/react-router';
import {ConvexAuthProvider, useAuthToken} from '@convex-dev/auth/react';
import {useConvexAuth, useQuery} from 'convex/react';
import type {ConvexReactClient} from 'convex/react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {Account} from '../auth/Account';
import {PickUsername} from '../auth/PickUsername';
import {SignIn} from '../auth/SignIn';
import {api, authApi} from '../lib/api';
import {convex} from '../lib/convex';
import {convexProjectStore} from '../storage/convexProjectStore';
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
    <ConvexAuthProvider api={authApi} client={convex}>
      <SignedInEditor
        client={convex}
        library={state.library}
        project={state.project}
      />
    </ConvexAuthProvider>
  );
}

function Message({children}: {children: string}) {
  return (
    <main className="flex h-dvh items-center justify-center text-muted-foreground text-sm">
      {children}
    </main>
  );
}

/** The editor, once someone has signed in, saving to their account. */
function SignedInEditor({
  client,
  project,
  library,
}: {
  client: ConvexReactClient;
  project: Project;
  library?: NodeLibrary;
}) {
  const {isLoading, isAuthenticated} = useConvexAuth();
  // Uploads read the token when they start, so a refreshed one is used.
  const token = useRef<string | null>(null);
  token.current = useAuthToken();
  const projectStore = useMemo(() => convexProjectStore(client), [client]);
  const uploadMedia = useMemo(() => createUploadMedia(() => token.current), []);
  const me = useQuery(api.users.me, isAuthenticated ? {} : 'skip');
  const stored = useQuery(api.media.list, isAuthenticated ? {} : 'skip');
  const media = useMemo<MediaFile[] | undefined>(
    () =>
      stored?.map(file => ({
        url: `/api/media/${file.hash}`,
        name: file.name,
        type: file.type,
        size: file.size,
      })),
    [stored],
  );

  if (isLoading) return <Message>Signing in</Message>;
  if (!isAuthenticated) return <SignIn />;
  // A new passkey account picks its username before the editor opens.
  if (me === undefined) return <Message>Signing in</Message>;
  if (me?.needsUsername) return <PickUsername />;
  return (
    <Editor
      account={<Account />}
      library={library}
      media={media}
      project={project}
      projectStore={projectStore}
      sceneLengthVariable="sceneLength"
      uploadMedia={uploadMedia}
    />
  );
}
