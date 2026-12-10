import {createContext, useContext} from 'react';
import type {ProjectDocument} from './document';

/**
 * Where the editor saves projects besides the browser, such as a database.
 *
 * @remarks
 * The editor always keeps a copy in the browser's local storage, so it opens
 * at once and keeps changes made while the store can't be reached.
 */
export interface ProjectStore {
  /**
   * The saved project, as it was stored, or `null` when there is none yet.
   * The editor reads it with `parseProjectDocument`.
   */
  load(project: string): Promise<unknown>;
  save(project: string, document: ProjectDocument): Promise<void>;
}

/**
 * Uploads a file, such as an image or a video, and resolves to the URL items
 * load it from.
 */
export type UploadMedia = (file: File) => Promise<string>;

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
