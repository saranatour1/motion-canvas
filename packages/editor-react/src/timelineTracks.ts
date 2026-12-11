/** A kind of track on the timeline. */
export type TrackKind =
  | 'scenes'
  | 'comments'
  | 'captions'
  | 'audio'
  | 'shapes'
  | 'text'
  | 'images'
  | 'video';

export const trackKinds: TrackKind[] = [
  'scenes',
  'comments',
  'captions',
  'audio',
  'shapes',
  'text',
  'images',
  'video',
];

/** The timeline's tracks: their order, and which are hidden or collapsed. */
export interface TimelineTracks {
  order: TrackKind[];
  hidden: TrackKind[];
  collapsed: TrackKind[];
  /** Shows the keyframes on the item tracks. */
  keyframes: boolean;
}

export const defaultTimelineTracks: TimelineTracks = {
  order: trackKinds,
  hidden: [],
  collapsed: [],
  keyframes: true,
};

function isKind(value: unknown): value is TrackKind {
  return trackKinds.includes(value as TrackKind);
}

function kinds(value: unknown): TrackKind[] {
  return Array.isArray(value) ? [...new Set(value.filter(isKind))] : [];
}

/** Reads stored track settings, dropping anything that isn't valid. */
export function parseTimelineTracks(stored: unknown): TimelineTracks {
  if (!stored || typeof stored !== 'object') return defaultTimelineTracks;
  const value = stored as Record<string, unknown>;
  const order = kinds(value.order);
  return {
    // Kinds added in a later version go at the end.
    order: [...order, ...trackKinds.filter(kind => !order.includes(kind))],
    hidden: kinds(value.hidden),
    collapsed: kinds(value.collapsed),
    keyframes: value.keyframes !== false,
  };
}
