import type {Project} from '@saranatour1/core';
import {
  Editor,
  type ActivityHistory,
  type MediaFile,
  type NodeLibrary,
  type ProjectsMenu,
} from '@motion-canvas/editor-react';
import {createFileRoute} from '@tanstack/react-router';
import {type ConvexReactClient, useMutation, useQuery} from 'convex/react';
import {ConvexError} from 'convex/values';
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
import {createTranscribe} from '../storage/transcribe';

const PROJECT_SRC = '/project/project.js';
const LIBRARY_SRC = '/project/library.js';

export const Route = createFileRoute('/')({
  // The editor needs the canvas and the DOM, so this route renders in the
  // browser only.
  ssr: false,
  component: Home,
  // `?project=<name>` opens one of the person's projects. Without it, the
  // editor opens the project named after the bundle, as it always has.
  validateSearch: (search: Record<string, unknown>): {project?: string} =>
    typeof search.project === 'string' && search.project
      ? {project: search.project}
      : {},
});

/** Opens a project by loading the editor again for it. */
function openProject(name: string) {
  const url = new URL(window.location.href);
  url.searchParams.set('project', name);
  // A fresh page, so nothing of the last project, such as its video size,
  // carries over.
  window.location.assign(url.toString());
}

type State =
  | {status: 'loading'}
  | {status: 'error'}
  | {status: 'ready'; project: Project; library?: NodeLibrary};

function Home() {
  const search = Route.useSearch();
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
        projectName={search.project}
      />
    </SignedIn>
  );
}

/** The editor for someone signed in, saving to their account. */
function SignedInEditor({
  client,
  project,
  library,
  projectName,
}: {
  client: ConvexReactClient;
  project: Project;
  library?: NodeLibrary;
  /** The person's project to open, or the bundle's own name when left out. */
  projectName?: string;
}) {
  const names = useQuery(api.projects.list, {});
  const create = useMutation(api.projects.create);
  const projects = useMemo<ProjectsMenu>(
    () => ({
      names,
      onOpen: openProject,
      async onCreate(name) {
        try {
          openProject(await create({name}));
        } catch (error) {
          // The backend's own message, such as that the name is taken.
          throw new Error(
            error instanceof ConvexError
              ? String(error.data)
              : "The project couldn't be started.",
            {cause: error},
          );
        }
      },
    }),
    [names, create],
  );
  const projectStore = useMemo(() => convexProjectStore(client), [client]);
  const uploadMedia = useMemo(() => createUploadMedia(client), [client]);
  const transcribe = useMemo(() => createTranscribe(client), [client]);
  const stored = useQuery(api.media.list);
  useListenToMedia(client, stored);
  useDrawFrames(client, project, library);
  const name = projectName ?? project.name;
  const activity = useQuery(api.history.activity, {project: name});
  const history = useMemo<ActivityHistory>(
    () => ({
      diff: rev => client.query(api.history.diff, {project: name, rev}),
      restore: rev =>
        client.mutation(api.history.restore, {project: name, rev}),
    }),
    [client, name],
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
      projectName={projectName}
      projectStore={projectStore}
      projects={projects}
      sceneLengthVariable="sceneLength"
      transcribe={transcribe}
      uploadMedia={uploadMedia}
    />
  );
}
