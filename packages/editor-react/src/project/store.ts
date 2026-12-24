import { createContext, useContext, useEffect, useState } from 'react';
import type { Transcript } from '../items/transcript';
import type { EditorItem } from '../items/types';
import type { ItemOperation } from './operations';

/** A project as a store holds it. */
export interface StoredProject {
  /** The saved document. The editor reads it with `parseProjectDocument`. */
  document: unknown;
  /** Goes up with every change, wherever it was made. */
  rev: number;
  /** The video's size, in pixels, when the store keeps one. */
  size?: { width: number; height: number };
}

/**
 * Where the editor saves projects besides the browser, such as a database.
 *
 * @remarks
 * The editor always keeps a copy in the browser's local storage, so it opens
 * at once and keeps changes made while the store can't be reached. It sends
 * the store operations, not whole documents, so changes made elsewhere at the
 * same time, by another tab or an agent, are kept.
 */
export interface ProjectStore {
  /** The saved project, or `null` when there is none yet. */
  load(project: string): Promise<StoredProject | null>;
  /**
   * Applies changes to the saved items, making the project when it doesn't
   * exist yet, and resolves to the new revision.
   */
  apply(
    project: string,
    operations: ItemOperation<EditorItem>[],
  ): Promise<{ rev: number }>;
  /**
   * Calls `onChange` with the saved project whenever it changes, until the
   * returned function is called. Without it, the editor only sees changes
   * made elsewhere the next time it opens the project.
   */
  watch?(
    project: string,
    onChange: (project: StoredProject | null) => void,
  ): () => void;
  /**
   * Saves the video's size with the project, making the project when it
   * doesn't exist yet. Without it, the size is kept in the browser only.
   */
  setSize?(
    project: string,
    size: { width: number; height: number },
  ): Promise<unknown>;
}

/** How far an upload is, for the editor to show while it runs. */
export interface UploadProgress {
  /**
   * `preparing` while the file is read to name it, `uploading` while it is
   * sent, and `finishing` while the host checks and stores it.
   */
  stage: 'preparing' | 'uploading' | 'finishing';
  /** How much of the stage is done, from 0 to 1. */
  done: number;
}

/**
 * Uploads a file, such as an image or a video, and resolves to the URL items
 * load it from. Hosts that can tell how far an upload is call `onProgress`.
 */
export type UploadMedia = (
  file: File,
  options?: { onProgress?: (progress: UploadProgress) => void },
) => Promise<string>;

export const UploadMediaContext = createContext<UploadMedia | null>(null);

/** The upload function the editor was given, if any. */
export function useUploadMedia() {
  return useContext(UploadMediaContext);
}

/** A file in the media library, such as an uploaded image or video. */
export interface MediaFile {
  /** The URL items load the file from. */
  url: string;
  /** The file's name when it was uploaded, if it is known. */
  name: string | null;
  /** The file's MIME type, such as `image/png`. */
  type: string;
  /** The file's size, in bytes. */
  size: number;
}

/** One saved change to a project, for an activity log. */
export interface ActivityEntry {
  /** The project's revision after the change. */
  rev: number;
  /** Who made it, such as `editor` or an agent's name. */
  by: string;
  /** The AI app and tool that made it, when an agent did. */
  via?: { app: string; tool: string };
  /** When it was saved, in milliseconds since 1970. */
  at: number;
  /** The ids of the items it changed. */
  items?: string[];
  /** The checkpoint's name, when the change only marked one. */
  checkpoint?: string;
}

export function activityKey(entry: ActivityEntry) {
  return entry.checkpoint === undefined
    ? String(entry.rev)
    : `${entry.rev}:${entry.checkpoint}`;
}

/** What one saved change did to each item it touched. */
export interface ActivityDiff {
  /** False when the change was too large to keep, so its items are unknown. */
  kept: boolean;
  items: {
    id: string;
    name: string;
    change: 'added' | 'removed' | 'changed';
    /** The fields that changed, such as `clip` or `values.text`. */
    fields: string[];
  }[];
}

/**
 * Reads an activity log entry's changes and takes the project back to it,
 * for the Activity tab.
 */
export interface ActivityHistory {
  /** What the change at a revision did, or `null` when it isn't kept. */
  diff: (rev: number) => Promise<ActivityDiff | null>;
  /** Takes the project back to how it was right after a revision. */
  restore: (rev: number) => Promise<unknown>;
}

/** A part of a job an agent split into checkpoints. */
export interface AgentCheckpoint {
  id: string;
  /** The job it is part of. */
  group: string;
  name: string;
  task: string;
  status: 'open' | 'claimed' | 'done' | 'failed';
  scene?: string;
  /** The part of the scene it is about, in seconds. */
  from?: number;
  to?: number;
  /** The agent working on it or that finished it. */
  claimedBy?: string;
  claimedAt?: number;
  /** What the agent reported when it finished. */
  result?: string;
  /** The project's revision when it finished, to go back to. */
  rev?: number;
}

/** One tool call an agent made on the project, logged as an evlog wide event. */
export interface AgentStep {
  id: string;
  /** When the call started, in milliseconds since 1970. */
  at: number;
  tool: string;
  /** Whether it only read, changed the project, or coordinated agents. */
  kind: 'read' | 'edit' | 'coordinate';
  /** The agent's name, or the AI app's when it gave none. */
  agent: string;
  app: string;
  status: 'running' | 'done' | 'failed';
  durationMs?: number;
  /** Why it failed. */
  message?: string;
  /** The whole wide event, as JSON. */
  data?: string;
  details?: () => Promise<string | null>;
  shard?: string;
  scene?: string;
  frame?: number;
  /** The items it named or changed. */
  items?: string[];
  /** How many steps a batch had. */
  steps?: number;
  /** The project's revision after the change it made. */
  rev?: number;
}

/** The checkpoints of agents' jobs on a project, for the Activity tab. */
export interface AgentCheckpoints {
  /** Oldest first, or `undefined` while they load. */
  list: AgentCheckpoint[] | undefined;
  /** Opens a failed checkpoint again for the next agent to take. */
  retry: (id: string) => Promise<unknown>;
}

/**
 * Transcribes a video or audio item's sound into captions in its scene, and
 * resolves once the captions are written, or rejects with why it failed.
 */
export type TranscribeItem = (
  project: string,
  item: string,
  fps: number,
) => Promise<void>;

/** Transcribes an item of the open project, by its id. */
type TranscribeHere = (item: string, fps: number) => Promise<void>;

export const TranscribeContext = createContext<TranscribeHere | null>(null);

/** The transcribe function the editor was given, if any. */
export function useTranscribe() {
  return useContext(TranscribeContext);
}

export type WatchTranscript = (
  src: string,
  onChange: (transcript: Transcript | null) => void,
) => () => void;

export const TranscriptsContext = createContext<WatchTranscript | null>(null);

export function useTranscript(src: string | null) {
  const watch = useContext(TranscriptsContext);
  const [heard, setHeard] = useState<{
    src: string;
    transcript: Transcript | null;
  } | null>(null);
  useEffect(() => {
    if (!watch || !src) return;
    return watch(src, transcript => setHeard({ src, transcript }));
  }, [watch, src]);
  if (!watch || !src) return null;
  return heard?.src === src ? heard.transcript : undefined;
}

/** Where a suggested clip stands with the person. */
export type ClipStatus = 'pending' | 'approved' | 'rejected';

/** A clip an agent suggested from a project, kept as a project of its own. */
export interface ClipSuggestion {
  /** The clip's project name, which opens it. */
  project: string;
  title: string;
  /** Why the agent thinks the cut works. */
  pitch: string;
  /** A one-word kind, such as hook, highlight or teaser. */
  kind?: string;
  /** The canvas the clip is meant for, when it isn't the project's. */
  size?: { width: number; height: number };
  status: ClipStatus;
  /** Who suggested it, and through which AI app. */
  by: string;
  via?: { app: string; tool: string };
  /** What the person said when they decided. */
  feedback?: string;
  /** When it was suggested, in milliseconds since 1970. */
  at: number;
}

/**
 * The clips agents suggested, for the Clips tab: from this project, or, when
 * this project is itself a clip, its own suggestion and its parent.
 */
export interface ProjectClips {
  /** `undefined` while they load. */
  state:
    | {
        clip: ClipSuggestion | null;
        parent: { name: string } | null;
        clips: ClipSuggestion[];
      }
    | null
    | undefined;
  /** Opens a project by its name. */
  onOpen: (project: string) => void;
  /** Approves or rejects a clip, or takes it back to waiting. */
  onReview: (
    project: string,
    status: ClipStatus,
    feedback?: string,
  ) => Promise<unknown>;
  /** Deletes a clip. */
  onDelete: (project: string) => Promise<unknown>;
}

/** The original video or one of its versions, as a tab and a media tile. */
export interface ProjectVersion {
  /** Its project name, which opens it. */
  project: string;
  /** Shown on its tab, such as "Original" or "Version 2". */
  title: string;
  /** When it last changed, in milliseconds since 1970. */
  updatedAt: number;
  /** Its first video or picture, for its tile. */
  poster?: VersionPoster;
}

/** A video or a picture that stands for a version in the media library. */
export interface VersionPoster {
  src: string;
  kind: 'video' | 'image';
}

/**
 * The versions of the video the open project belongs to, each a project of
 * its own under the original, for the tabs over the canvas and the media
 * library.
 */
export interface ProjectVersions {
  /** `undefined` while they load, `null` when the project has none to show. */
  state:
    | { original: ProjectVersion; versions: ProjectVersion[] }
    | null
    | undefined;
  /** Opens a project by its name. */
  onOpen: (project: string) => void;
  /** Copies a project into a new version, and resolves to its name. */
  onCreate: (from: string) => Promise<string>;
  onRename: (project: string, title: string) => Promise<unknown>;
  /** Deletes a version for good. */
  onDelete: (project: string) => Promise<unknown>;
  /** Keeps a project's first video or picture, for its tile. */
  onPoster: (project: string, poster: VersionPoster | undefined) => void;
}

/** Every version of the video, the original first. */
export function allVersions(state: NonNullable<ProjectVersions['state']>) {
  return [state.original, ...state.versions];
}

export const MediaFilesContext = createContext<MediaFile[] | undefined>(
  undefined,
);

/** The media library's files the editor was given, if any. */
export function useMediaFiles() {
  return useContext(MediaFilesContext);
}
