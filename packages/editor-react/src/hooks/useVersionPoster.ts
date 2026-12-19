import { useEffect, useMemo } from 'react';
import type { EditorItem } from '../items/types';
import {
  type ProjectVersions,
  type VersionPoster,
  allVersions,
} from '../project/store';

const POSTER_KINDS = [
  ['video', 'video'],
  ['image', 'image'],
] as const;

/** The first video in the items, else the first picture. */
export function posterOf(items: EditorItem[]): VersionPoster | undefined {
  for (const [type, kind] of POSTER_KINDS) {
    const src = items.find(
      item => item.type === type && typeof item.values.src === 'string',
    )?.values.src;
    if (typeof src === 'string' && src) return { src, kind };
  }
  return undefined;
}

/**
 * Keeps the open project's tile in the media library showing its first
 * video or picture.
 */
export function useVersionPoster(
  project: string,
  items: EditorItem[],
  loaded: boolean,
  versions: ProjectVersions | undefined,
) {
  const poster = useMemo(() => posterOf(items), [items]);
  const state = versions?.state;
  const shown = state
    ? allVersions(state).find(version => version.project === project)
    : undefined;
  const onPoster = versions?.onPoster;
  const stale =
    shown !== undefined &&
    (shown.poster?.src !== poster?.src || shown.poster?.kind !== poster?.kind);

  useEffect(() => {
    if (loaded && stale) onPoster?.(project, poster);
  }, [loaded, stale, onPoster, project, poster]);
}
