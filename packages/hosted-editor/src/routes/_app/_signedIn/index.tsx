import {
  Editor,
  type ActivityHistory,
  type MediaFile,
  type ProjectClips,
  type ProjectsMenu,
} from '@motion-canvas/editor-react';
import {createFileRoute, useNavigate} from '@tanstack/react-router';
import {useLiveQuery} from '@tanstack/react-db';
import {type ConvexReactClient, useMutation, useQuery} from 'convex/react';
import {ConvexError} from 'convex/values';
import {useCallback, useMemo} from 'react';
import {useAccount} from '../../../auth/Account';
import {AgentSettings} from '../../../auth/AgentSettings';
import {
  type ProjectBundle,
  loadProjectBundle,
  openInBundle,
} from '../../../bundle/projectBundle';
import {Message} from '../../../components/Message';
import {api} from '../../../lib/api';
import {mediaCollection, projectsCollection} from '../../../lib/collections';
import {convex, mcpUrl} from '../../../lib/convex';
import {convexProjectStore} from '../../../storage/convexProjectStore';
import {useDrawFrames} from '../../../storage/drawFrames';
import {createTranscribe} from '../../../storage/transcribe';
import {createUploadMedia} from '../../../storage/uploadMedia';

export const Route = createFileRoute('/_app/_signedIn/')({
  // `?project=<name>` opens one of the person's projects. Without it, the
  // editor opens the project named after the bundle, as it always has.
  validateSearch: (search: Record<string, unknown>): {project?: string} =>
    typeof search.project === 'string' && search.project
      ? {project: search.project}
      : {},
  // Runs on every visit, also on Back and Forward, so a project never opens
  // with the settings the last one left on the shared project.
  beforeLoad: ({search}) => openInBundle(search.project),
  // The bundle is loaded once. Opening another project only changes the
  // URL: the page stays, and only the editor below is made again.
  loader: () => loadProjectBundle(),
  staleTime: Infinity,
  pendingComponent: () => <Message>Loading the project</Message>,
  errorComponent: () => <Message>The project could not be loaded</Message>,
  component: Home,
});

/** Where the editor keeps a project's canvas size, by the project's name. */
const VIDEO_SIZE_KEY = 'motion-canvas-editor:video-size:';

/** Rejects with the backend's own message, such as that a name is taken. */
async function withMessage<T>(work: Promise<T>, fallback?: string) {
  try {
    return await work;
  } catch (error) {
    throw new Error(
      error instanceof ConvexError
        ? String(error.data)
        : (fallback ?? "That didn't work. Try again."),
      {cause: error},
    );
  }
}

function Home() {
  const bundle = Route.useLoaderData();
  const {project: projectName} = Route.useSearch();

  // Without Convex, projects stay in the browser and nobody signs in.
  if (!convex) {
    return (
      <Editor
        library={bundle.library}
        project={bundle.project}
        sceneLengthVariable="sceneLength"
      />
    );
  }
  return (
    <SignedInEditor bundle={bundle} client={convex} projectName={projectName} />
  );
}

/** The editor for someone signed in, saving to their account. */
function SignedInEditor({
  client,
  bundle: {project, library},
  projectName,
}: {
  client: ConvexReactClient;
  bundle: ProjectBundle;
  /** The person's project to open, or the bundle's own name when left out. */
  projectName?: string;
}) {
  const navigate = useNavigate();
  // Another project opens in place: the URL changes, the editor below is
  // made again for it, and the page, sign-in and lists stay.
  const openProject = useCallback(
    (name: string) => void navigate({to: '/', search: {project: name}}),
    [navigate],
  );

  const {data: projectRows, isReady: projectsReady} = useLiveQuery(q =>
    q.from({project: projectsCollection!}).orderBy(({project}) => project.rank),
  );
  const create = useMutation(api.projects.create);
  const projects = useMemo<ProjectsMenu>(
    () => ({
      names: projectsReady ? projectRows.map(row => row.name) : undefined,
      onOpen: openProject,
      async onCreate(name) {
        openProject(
          await withMessage(create({name}), "The project couldn't be started."),
        );
      },
    }),
    [projectRows, projectsReady, create, openProject],
  );

  const account = useAccount();
  const projectStore = useMemo(() => convexProjectStore(client), [client]);
  const uploadMedia = useMemo(() => createUploadMedia(client), [client]);
  const transcribe = useMemo(() => createTranscribe(client), [client]);
  useDrawFrames(client, project, library);

  const {data: stored, isReady: mediaReady} = useLiveQuery(q =>
    q
      .from({file: mediaCollection!})
      .orderBy(({file}) => file.uploadedAt, 'desc'),
  );
  const media = useMemo<MediaFile[] | undefined>(
    () =>
      mediaReady
        ? stored.map(file => ({
            url: file.src,
            name: file.name,
            type: file.type,
            size: file.size,
          }))
        : undefined,
    [stored, mediaReady],
  );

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
  const clipState = useQuery(api.clips.forProject, {project: name});
  const reviewClip = useMutation(api.clips.review);
  const removeClip = useMutation(api.clips.remove);
  const clips = useMemo<ProjectClips>(
    () => ({
      state: clipState,
      onOpen(target) {
        const clip = clipState?.clips.find(c => c.project === target);
        // A clip opens on the canvas it was made for, or the one this
        // project uses, unless it already has its own.
        const key = (of: string) => `${VIDEO_SIZE_KEY}${of}`;
        if (clip && localStorage.getItem(key(target)) === null) {
          const size = clip.size
            ? JSON.stringify(clip.size)
            : localStorage.getItem(key(name));
          if (size !== null) localStorage.setItem(key(target), size);
        }
        openProject(target);
      },
      onReview: (target, status, feedback) =>
        withMessage(
          reviewClip({
            project: target,
            status,
            ...(feedback === undefined ? {} : {feedback}),
          }),
        ),
      onDelete: target => withMessage(removeClip({project: target})),
    }),
    [clipState, name, reviewClip, removeClip, openProject],
  );

  return (
    <Editor
      // Each project gets an editor of its own, so nothing of the last one,
      // such as its selection or player, carries over.
      key={name}
      account={account}
      agents={mcpUrl ? <AgentSettings url={mcpUrl} /> : undefined}
      activity={activity ?? null}
      clips={clips}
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
