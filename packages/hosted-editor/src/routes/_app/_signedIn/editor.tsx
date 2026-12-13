import {
  Editor,
  type ActivityHistory,
  type AgentCheckpoints,
  type MediaFile,
  type ProjectClips,
  type ProjectsMenu,
} from '@motion-canvas/editor-react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useLiveQuery } from '@tanstack/react-db';
import { type ConvexReactClient, useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { useCallback, useMemo } from 'react';
import { useAccount } from '../../../auth/Account';
import { AgentSettings } from '../../../auth/AgentSettings';
import {
  type ProjectBundle,
  loadProjectBundle,
  openInBundle,
} from '../../../bundle/projectBundle';
import { Message } from '../../../components/Message';
import type { Id } from '../../../../convex/_generated/dataModel';
import { api } from '../../../lib/api';
import {
  activityFor,
  clipsFor,
  mediaCollection,
  projectsCollection,
} from '../../../lib/collections';
import { convex, mcpUrl } from '../../../lib/convex';
import { appHead } from '../../../seo/site';
import { convexProjectStore } from '../../../storage/convexProjectStore';
import { useDrawFrames } from '../../../storage/drawFrames';
import { createTranscribe } from '../../../storage/transcribe';
import { createUploadMedia } from '../../../storage/uploadMedia';

export const Route = createFileRoute('/_app/_signedIn/editor')({
  head: () => appHead('Editor'),
  validateSearch: (search: Record<string, unknown>): { project?: string } =>
    typeof search.project === 'string' && search.project
      ? { project: search.project }
      : {},
  beforeLoad: ({ search }) => openInBundle(search.project),
  loader: () => loadProjectBundle(),
  staleTime: Infinity,
  pendingComponent: () => <Message>Loading the project</Message>,
  errorComponent: () => <Message>The project could not be loaded</Message>,
  component: Home,
});

const VIDEO_SIZE_KEY = 'motion-canvas-editor:video-size:';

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
        sceneLengthVariable="sceneLength"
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

  const { data: projectRows, isReady: projectsReady } = useLiveQuery(q =>
    q
      .from({ project: projectsCollection! })
      .orderBy(({ project }) => project.rank),
  );
  const create = useMutation(api.projects.create);
  const rename = useMutation(api.projects.rename);
  const duplicate = useMutation(api.projects.duplicate);
  const setDeleted = useMutation(api.projects.setDeleted);
  const purge = useMutation(api.projects.purge);
  const projects = useMemo<ProjectsMenu>(
    () => ({
      list: projectsReady
        ? projectRows.map(({ name, updatedAt, deletedAt }) => ({
            name,
            updatedAt,
            deletedAt,
          }))
        : undefined,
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
      projectRows,
      projectsReady,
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
  useDrawFrames(client, project, library);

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
      retry: id => withMessage(retryCheckpoint({ id: id as Id<'jobs'> })),
    }),
    [checkpointList, retryCheckpoint],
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

  return (
    <Editor
      key={name}
      account={account}
      agents={mcpUrl ? <AgentSettings url={mcpUrl} /> : undefined}
      activity={activityReady ? activityRows : null}
      checkpoints={checkpoints}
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
