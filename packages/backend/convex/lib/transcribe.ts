import type { Cue } from '@motion-canvas/editor-react/captions';
import { findItem } from '@motion-canvas/editor-react/actions';
import { getServiceToken, getServiceUrl } from 'convex/server';
import { MAX_TRANSCRIBE_SIZE, TRANSCRIBE_TIMEOUT } from './limits';
import type { ProjectDocument } from './projects';
import { keyFromSrc, r2 } from './media';
import type { Transcript } from './transcript';

export const MODEL = 'openai/whisper-large-v3-turbo';

export const DEFAULT_FPS = 60;

export type MediaFile = { key: string } | { url: string };

export interface Source {
  file: MediaFile;
  from: number;
  to?: number;
  at: number;
  speed?: number;
  scene: string;
}

export function findSource(
  document: ProjectDocument,
  id: string,
  fps: number,
): Source | string {
  let item;
  try {
    item = document.items[findItem(document.items, id)];
  } catch (error) {
    return (error as Error).message;
  }
  if (item.type !== 'video' && item.type !== 'audio') {
    return `${item.name} isn't a video or a sound.`;
  }
  const src = item.values?.src;
  if (typeof src !== 'string' || src === '') return `${item.name} has no file.`;
  const file = mediaFile(src);
  if (!file) return `${item.name}'s file can't be read from the server.`;
  const from = typeof item.values?.start === 'number' ? item.values.start : 0;
  const speed =
    typeof item.values?.speed === 'number' && item.values.speed > 0
      ? item.values.speed
      : 1;
  const clip = item.clip;
  return {
    file,
    from,
    to: clip ? from + ((clip.end - clip.start) / fps) * speed : undefined,
    at: clip ? clip.start / fps : 0,
    speed,
    scene: item.scene,
  };
}

export function mediaFile(src: string): MediaFile | null {
  const key = keyFromSrc(src);
  if (key) return { key };
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  const local =
    url.hostname === 'localhost' ||
    url.hostname.endsWith('.localhost') ||
    /^(127\.|10\.|192\.168\.|0\.|\[)/.test(url.hostname);
  return url.protocol === 'https:' && !local ? { url: url.href } : null;
}

export function audioFormat(type: string): string | null {
  const subtype = type.split(';')[0].trim().toLowerCase().split('/')[1];
  const formats: Record<string, string> = {
    mpeg: 'mp3',
    mp3: 'mp3',
    wav: 'wav',
    'x-wav': 'wav',
    wave: 'wav',
    flac: 'flac',
    mp4: 'mp4',
    'x-m4a': 'm4a',
    m4a: 'm4a',
    ogg: 'ogg',
    webm: 'webm',
    aac: 'aac',
  };
  return (subtype && formats[subtype]) ?? null;
}

export interface Segment {
  start: number;
  end: number;
  text: string;
}

export function toCues(
  segments: readonly Segment[],
  words: readonly Segment[],
  source: Pick<Source, 'from' | 'to' | 'at' | 'speed'>,
): Cue[] {
  const end = source.to ?? Number.POSITIVE_INFINITY;
  const speed = source.speed ?? 1;
  const inside = (piece: Segment) =>
    piece.end > source.from && piece.start < end;
  const place = (piece: Segment) => ({
    start:
      (Math.max(piece.start, source.from) - source.from) / speed + source.at,
    end: (Math.min(piece.end, end) - source.from) / speed + source.at,
    text: piece.text.trim(),
  });
  return segments
    .filter(segment => inside(segment) && segment.text.trim())
    .map(segment => {
      const own = words
        .filter(
          word =>
            inside(word) &&
            word.start >= segment.start &&
            word.end <= segment.end,
        )
        .map(place);
      return { ...place(segment), ...(own.length ? { words: own } : {}) };
    });
}

export interface Transcription {
  segments: Segment[];
  words: Segment[];
  cost?: number;
}

export const fileUrl = async (media: MediaFile) =>
  'key' in media ? await r2.getUrl(media.key) : media.url;

export async function transcribe(
  media: MediaFile,
  language: string | undefined,
): Promise<Transcription> {
  const file = await fetch(await fileUrl(media));
  if (!file.ok) {
    throw new Error(`The video couldn't be downloaded (${file.status}).`);
  }
  const type = file.headers.get('content-type') ?? '';
  const format = audioFormat(type);
  if (!format) throw new Error(`Files of type ${type} can't be transcribed.`);
  const length = Number(file.headers.get('content-length'));
  if (length > MAX_TRANSCRIBE_SIZE) throw new Error(tooLarge());
  const bytes = new Uint8Array(await file.arrayBuffer());
  return transcribeBytes(bytes, format, language);
}

export async function transcribeBytes(
  bytes: Uint8Array,
  format: string,
  language: string | undefined,
): Promise<Transcription> {
  if (bytes.byteLength > MAX_TRANSCRIBE_SIZE) throw new Error(tooLarge());
  const response = await fetch(
    `${await getServiceUrl('ai-gateway')}/v1/audio/transcriptions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await getServiceToken('ai-gateway')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        input_audio: { data: toBase64(bytes), format },
        response_format: 'verbose_json',
        timestamp_granularities: ['segment', 'word'],
        ...(language ? { language } : {}),
      }),
      signal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT),
    },
  ).catch((error: unknown) => {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error(
        `Transcription took over ${TRANSCRIBE_TIMEOUT / 60_000} minutes and was stopped. Try a shorter clip.`,
      );
    }
    throw error;
  });
  const body = (await response.json().catch(() => null)) as {
    segments?: { start: number; end: number; text: string }[];
    words?: { start: number; end: number; word?: string; text?: string }[];
    usage?: { cost?: number };
    error?: { message?: string };
  } | null;
  if (!response.ok || !body) {
    throw new Error(
      `Transcription failed: ${body?.error?.message ?? response.statusText}`,
    );
  }
  return {
    segments: (body.segments ?? []).map(({ start, end, text }) => ({
      start,
      end,
      text,
    })),
    words: (body.words ?? []).map(word => ({
      start: word.start,
      end: word.end,
      text: word.word ?? word.text ?? '',
    })),
    cost: body.usage?.cost,
  };
}

export function keepPart(
  { segments, words, cost }: Transcription,
  start: number,
  part: { keepFrom: number; keepTo: number },
): Transcription {
  const keep = (pieces: readonly Segment[]) =>
    pieces
      .map(piece => ({
        ...piece,
        start: piece.start + start,
        end: piece.end + start,
      }))
      .filter(piece => {
        const middle = (piece.start + piece.end) / 2;
        return middle >= part.keepFrom && middle < part.keepTo;
      });
  return {
    segments: keep(segments),
    words: keep(words),
    ...(cost === undefined ? {} : { cost }),
  };
}

const tooLarge = () =>
  `The file is over ${MAX_TRANSCRIBE_SIZE / 1024 / 1024} MB, the most one transcription takes. Upload a shorter clip or just its sound.`;

export function toBase64(bytes: Uint8Array) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

export function segmentsOf(transcript: Transcript): {
  segments: Segment[];
  words: Segment[];
} {
  const { words, lines } = transcript;
  const segments = lines.map((first, index) => {
    const own = words.slice(first, lines[index + 1] ?? words.length);
    return {
      start: own[0].start,
      end: Math.max(...own.map(word => word.end)),
      text: own.map(word => word.text).join(' '),
    };
  });
  return {
    segments,
    words: words.map(({ start, end, text }) => ({ start, end, text })),
  };
}

export function cuesFor(
  transcript: Transcript,
  sources: readonly Source[],
): Cue[] {
  const { segments, words } = segmentsOf(transcript);
  return sources
    .flatMap(source => toCues(segments, words, source))
    .sort((a, b) => a.start - b.start);
}
