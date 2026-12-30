import {
  Editor,
  type ActivityHistory,
  type AgentCheckpoints,
  type MediaFile,
  type ProjectClips,
  type ProjectVersions,
  type ProjectsMenu,
  ShareButton,
  someoneWithYou,
  useNow,
} from '@motion-canvas/editor-react';
import {
  type ErrorComponentProps,
  createFileRoute,
  useNavigate,
} from '@tanstack/react-router';
import { useLiveQuery } from '@tanstack/react-db';
import {
  type ConvexReactClient,
  useMutation,
  usePaginatedQuery,
  useQuery,
} from 'convex/react';
import { ConvexError } from 'convex/values';
import { useCallback, useMemo } from 'react';
import { useAccount } from '../../../auth/Account';
import { AgentSettings } from '../../../auth/AgentSettings';
import {
  type ProjectBundle,
  SCENE_LENGTH_VARIABLE,
} from '../../../bundle/projectBundle';
import { Message } from '../../../components/Message';
import type { Id } from '../../../../convex/_generated/dataModel';
import { api } from '../../../lib/api';
import {
  activityFor,
  clipsFor,
  mediaCollection,
} from '../../../lib/collections';
import { convex, mcpUrl } from '../../../lib/convex';
import { buttonBase } from '../../../components/styles';
import { appHead } from '../../../seo/site';
import { convexProjectStore } from '../../../storage/convexProjectStore';
import { useDrawFrames } from '../../../storage/drawFrames';
import { useRenderExports } from '../../../storage/renderExports';
import { createTranscribe } from '../../../storage/transcribe';
import { createWatchTranscript } from '../../../storage/transcripts';
import { createUploadMedia } from '../../../storage/uploadMedia';
import { useBoard } from '../../../storage/board';
import {
  joinLink,
  useCursors,
  useLook,
  useProjectSession,
} from '../../../sessions/useProjectSession';

const PROJECT_PAGE = 24;

const projectBundle = () => import('../../../bundle/projectBundle');

function useProjectPages(deleted: boolean) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.projects.list,
    { deleted },
    { initialNumItems: PROJECT_PAGE },
  );
  return useMemo(
    () => ({
      list: status === 'LoadingFirstPage' ? undefined : results,
      more: status === 'CanLoadMore' ? () => loadMore(PROJECT_PAGE) : undefined,
    }),
    [results, status, loadMore],
  );
}

export const Route = createFileRoute('/_app/_signedIn/editor')({
  head: () => appHead('Editor'),
  validateSearch: (search: Record<string, unknown>): { project?: string } =>
    typeof search.project === 'string' && search.project
      ? { project: search.project }
      : {},
  beforeLoad: async ({ search }) =>
    (await projectBundle()).openInBundle(search.project),
  loader: async () => (await projectBundle()).loadProjectBundle(),
  staleTime: Infinity,
  pendingComponent: () => <Message>Loading the project</Message>,
  errorComponent: ProjectError,
  component: Home,
});

function ProjectError({ error, reset }: ErrorComponentProps) {
  const navigate = useNavigate();
  return (
    <main className="flex h-dvh flex-col items-center justify-center gap-4 p-6 text-center text-muted-foreground text-sm">
      <p className="max-w-96">
        {error instanceof ConvexError
          ? String(error.data)
          : 'The project could not be loaded.'}
      </p>
      <div className="flex gap-2">
        <button
          className={`${buttonBase} border border-input text-foreground hover:bg-accent`}
          onClick={reset}
          type="button"
        >
          Try again
        </button>
        <button
          className={`${buttonBase} bg-primary text-primary-foreground hover:bg-primary/90`}
          onClick={() => {
            reset();
            void navigate({ to: '/editor', search: {} });
          }}
          type="button"
        >
          Open your own project
        </button>
      </div>
    </main>
  );
}

const VIDEO_SIZE_KEY = 'motion-canvas-editor:video-size:';

/** What the browser keeps per project that a new version starts from. */
const VERSION_KEYS = [
  VIDEO_SIZE_KEY,
  'motion-canvas-editor:scene-length:',
  'motion-canvas-editor:view:',
];

function copyBrowserState(from: string, to: string) {
  for (const key of VERSION_KEYS) {
    const value = localStorage.getItem(key + from);
    if (value !== null) localStorage.setItem(key + to, value);
  }
}

async function withMessage<T>(work: Promise<T>, fallback?: string) {
  try {
    return await work;
  } catch (error) {
    throw new Error(
      error instanceof ConvexError
        ? String(error.data)
        : (fallback ?? "That didn't work. Try again."),
      { cause: error },
    );
  }
}

function Home() {
  const bundle = Route.useLoaderData();
  const { project: projectName } = Route.useSearch();

  if (!convex) {
    return (
      <Editor
        library={bundle.library}
        project={bundle.project}
        sceneLengthVariable={SCENE_LENGTH_VARIABLE}
      />
    );
  }
  return (
    <SignedInEditor bundle={bundle} client={convex} projectName={projectName} />
  );
}

function SignedInEditor({
  client,
  bundle: { project, library },
  projectName,
}: {
  client: ConvexReactClient;
  bundle: ProjectBundle;
  projectName?: string;
}) {
  const navigate = useNavigate();
  const openProject = useCallback(
    (name: string) =>
      void navigate({ to: '/editor', search: { project: name } }),
    [navigate],
  );

  const open = useProjectPages(false);
  const deleted = useProjectPages(true);
  const create = useMutation(api.projects.create);
  const rename = useMutation(api.projects.rename);
  const duplicate = useMutation(api.projects.duplicate);
  const setDeleted = useMutation(api.projects.setDeleted);
  const purge = useMutation(api.projects.purge);
  const joined = useQuery(api.sessions.joined, {});
  const projects = useMemo<ProjectsMenu>(
    () => ({
      list: open.list,
      shared: joined?.map(({ project, name, owner, ...rest }) => ({
        name: project,
        title: name,
        owner: 'org' in rest ? `${owner} · ${rest.org}` : owner,
      })),
      deleted: deleted.list,
      loadMore: { list: open.more, deleted: deleted.more },
      onOpen: openProject,
      async onCreate(name) {
        openProject(
          await withMessage(
            create({ name }),
            "The project couldn't be started.",
          ),
        );
      },
      onRename: (name, to) =>
        withMessage(rename({ name, to }), "The project couldn't be renamed."),
      onDuplicate: name =>
        withMessage(duplicate({ name }), "The project couldn't be copied."),
      onDelete: async (name, deleted) => {
        await withMessage(
          setDeleted({ name, deleted }),
          deleted
            ? "The project couldn't be deleted."
            : "The project couldn't be restored.",
        );
      },
      onPurge: async names => {
        await withMessage(
          purge({ names }),
          "The projects couldn't be deleted.",
        );
      },
    }),
    [
      open,
      deleted,
      joined,
      create,
      rename,
      duplicate,
      setDeleted,
      purge,
      openProject,
    ],
  );

  const account = useAccount();
  const projectStore = useMemo(() => convexProjectStore(client), [client]);
  const uploadMedia = useMemo(() => createUploadMedia(client), [client]);
  const transcribe = useMemo(() => createTranscribe(client), [client]);
  const transcripts = useMemo(() => createWatchTranscript(client), [client]);
  useDrawFrames(client, project, library);
  useRenderExports(client);

  const { data: stored, isReady: mediaReady } = useLiveQuery(q =>
    q
      .from({ file: mediaCollection! })
      .orderBy(({ file }) => file.uploadedAt, 'desc'),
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

  const deleteMedia = useCallback(
    (file: MediaFile) => {
      const row = stored.find(each => each.src === file.url);
      if (!row) {
        return Promise.reject(new Error("That file isn't in your media."));
      }
      return client.mutation(api.media.remove, { hash: row.hash });
    },
    [client, stored],
  );

  const name = projectName ?? project.name;
  const { data: activityRows, isReady: activityReady } = useLiveQuery(q =>
    q
      .from({ entry: activityFor(name) })
      .orderBy(({ entry }) => entry.rev, 'desc'),
  );
  const history = useMemo<ActivityHistory>(
    () => ({
      diff: rev => client.query(api.history.diff, { project: name, rev }),
      restore: rev =>
        client.mutation(api.history.restore, { project: name, rev }),
    }),
    [client, name],
  );
  const checkpointList = useQuery(api.shards.forProject, { project: name });
  const retryCheckpoint = useMutation(api.shards.retry);
  const checkpoints = useMemo<AgentCheckpoints>(
    () => ({
      list: checkpointList,
      retry: id => withMessage(retryCheckpoint({ id: id as Id<'shards'> })),
    }),
    [checkpointList, retryCheckpoint],
  );
  const board = useBoard(client, name, projects);
  const stepRows = useQuery(api.steps.forProject, { project: name });
  const agentSteps = useMemo(
    () =>
      stepRows?.map(step => ({
        ...step,
        details: () =>
          client.query(api.steps.details, { project: name, id: step.id }),
      })),
    [stepRows, client, name],
  );
  const clipState = useQuery(api.clips.forProject, { project: name });
  const { data: clipRows } = useLiveQuery(q =>
    q.from({ clip: clipsFor(name) }).orderBy(({ clip }) => clip.at, 'desc'),
  );
  const reviewClip = useMutation(api.clips.review);
  const clips = useMemo<ProjectClips>(() => {
    const collection = clipsFor(name);
    return {
      state: clipState && { ...clipState, clips: clipRows },
      onOpen(target) {
        const clip = clipRows.find(c => c.project === target);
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
          collection.has(target)
            ? collection
                .update(target, clip => {
                  clip.status = status;
                  clip.feedback = feedback;
                })
                .when('settled')
            : reviewClip({
                project: target,
                status,
                ...(feedback === undefined ? {} : { feedback }),
              }),
        ),
      onDelete: target =>
        withMessage(collection.delete(target).when('settled')),
    };
  }, [clipState, clipRows, name, reviewClip, openProject]);

  const versionState = useQuery(api.versions.forProject, { project: name });
  const createVersion = useMutation(api.versions.create);
  const renameVersion = useMutation(api.versions.rename);
  const removeVersion = useMutation(api.versions.remove);
  const setPoster = useMutation(api.versions.setPoster);
  const versions = useMemo<ProjectVersions>(
    () => ({
      state: versionState,
      onOpen: openProject,
      async onCreate(from) {
        const made = await withMessage(
          createVersion({ project: from }),
          "The version couldn't be made.",
        );
        copyBrowserState(from, made);
        return made;
      },
      onRename: (project, title) =>
        withMessage(
          renameVersion({ project, title }),
          "The version couldn't be renamed.",
        ),
      onDelete: project =>
        withMessage(
          removeVersion({ project }),
          "The version couldn't be deleted.",
        ),
      onPoster(project, poster) {
        setPoster({ project, ...(poster ? { poster } : {}) }).catch(() => {});
      },
    }),
    [
      versionState,
      openProject,
      createVersion,
      renameVersion,
      removeVersion,
      setPoster,
    ],
  );

  const leave = useCallback(
    () => void navigate({ to: '/editor', search: {} }),
    [navigate],
  );
  const session = useProjectSession(name, leave);
  const role = session.state?.role;
  const live = session.state?.live ?? false;
  const onLook = useLook(name, live);
  const now = useNow(15_000);
  const together =
    live && !!session.state && someoneWithYou(session.state, now);
  const cursors = useCursors(name, together);

  return (
    <Editor
      key={name}
      account={account}
      cursors={together ? cursors : undefined}
      agents={mcpUrl ? <AgentSettings url={mcpUrl} /> : undefined}
      activity={activityReady ? activityRows : null}
      agentSteps={agentSteps}
      board={board}
      checkpoints={checkpoints}
      clips={clips}
      history={history}
      library={library}
      media={media}
      deleteMedia={deleteMedia}
      onLook={onLook}
      project={project}
      projectName={projectName}
      projectStore={projectStore}
      projects={projects}
      readOnly={role === 'view'}
      sceneLengthVariable={SCENE_LENGTH_VARIABLE}
      share={<ShareButton linkFor={joinLink} session={session} />}
      transcribe={transcribe}
      transcripts={transcripts}
      uploadMedia={uploadMedia}
      versions={versions}
    />
  );
}
