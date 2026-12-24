import { tokenOf } from './scriptAlign';
import {
  type FileRange,
  type TakePart,
  type TranscriptWord,
  cutSpan,
  wordFrames,
} from './transcript';
import type { EditorItem } from './types';

export const cutKinds = ['retake', 'filler', 'pause', 'sound'] as const;

export type CutKind = (typeof cutKinds)[number];

export interface CutPick extends FileRange {
  kind: CutKind;
  reason: string;
}

export interface CutSuggestion extends CutPick {
  key: string;
  first: number;
  last: number;
}

export interface CutChoices {
  kept: string[];
  picks: CutPick[];
}

export interface CutOptions {
  pause: number;
  level?: (time: number) => number | null;
}

const FILLERS = new Set([
  'um',
  'umm',
  'uhm',
  'uh',
  'uhh',
  'er',
  'erm',
  'ah',
  'hmm',
  'hm',
  'mm',
  'mhm',
]);
const SOUND_GAP = 0.3;
const SOUND_EDGE = 0.05;
const KEEP_PAUSE = 0.3;
const RETAKE_WORDS = 4;
const RETAKE_SECONDS = 30;
const RETAKE_EXTRA = 8;
const LOUD = 0.12;

export const keyOf = (kind: CutKind, from: number) =>
  `${kind}:${from.toFixed(2)}`;

export function choicesOf(
  items: readonly EditorItem[],
  parts: readonly TakePart[],
) {
  const kept = new Set<string>();
  const picks = new Map<string, CutPick>();
  for (const part of parts) {
    const raw = items.find(item => item.id === part.id)?.values.cuts;
    if (typeof raw !== 'string' || !raw) continue;
    const choices = parseChoices(raw);
    for (const key of choices.kept) kept.add(key);
    for (const pick of choices.picks) {
      picks.set(keyOf(pick.kind, pick.from), pick);
    }
  }
  return { kept: [...kept], picks: [...picks.values()] };
}

function parseChoices(raw: string): CutChoices {
  try {
    const parsed = JSON.parse(raw) as Partial<CutChoices>;
    return {
      kept: Array.isArray(parsed.kept) ? parsed.kept.filter(isString) : [],
      picks: Array.isArray(parsed.picks) ? parsed.picks.filter(isPick) : [],
    };
  } catch {
    return { kept: [], picks: [] };
  }
}

const isString = (value: unknown): value is string => typeof value === 'string';

const isPick = (value: unknown): value is CutPick =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as CutPick).from === 'number' &&
  typeof (value as CutPick).to === 'number' &&
  typeof (value as CutPick).reason === 'string' &&
  cutKinds.includes((value as CutPick).kind);

export function withChoices(
  items: readonly EditorItem[],
  parts: readonly TakePart[],
  choices: CutChoices,
): EditorItem[] {
  const first = parts[0]?.id;
  const ids = new Set(parts.map(part => part.id));
  const raw =
    choices.kept.length || choices.picks.length
      ? JSON.stringify({ kept: choices.kept, picks: choices.picks })
      : '';
  return items.map(item => {
    if (!ids.has(item.id)) return item;
    const value = item.id === first ? raw : '';
    if ((item.values.cuts ?? '') === value) return item;
    return { ...item, values: { ...item.values, cuts: value } };
  });
}

export function suggestCuts(
  words: readonly TranscriptWord[],
  parts: readonly TakePart[],
  fps: number,
  options: CutOptions,
  choices: CutChoices = { kept: [], picks: [] },
): CutSuggestion[] {
  const played = words.map(word => wordFrames(parts, word, fps) !== null);
  const plays = (range: FileRange) =>
    wordFrames(parts, { start: range.from, end: range.to }, fps) !== null;
  const found: CutSuggestion[] = [];
  const add = (pick: CutPick, first: number, last: number) => {
    found.push({ ...pick, key: keyOf(pick.kind, pick.from), first, last });
  };

  for (let index = 0; index < words.length; index++) {
    if (!played[index] || !isFiller(words[index])) continue;
    let last = index;
    while (
      last + 1 < words.length &&
      played[last + 1] &&
      isFiller(words[last + 1])
    ) {
      last++;
    }
    const said = words
      .slice(index, last + 1)
      .map(word => word.text)
      .join(' ');
    add(
      {
        kind: 'filler',
        ...cutSpan(words, index, last),
        reason: `Filler: “${said}”`,
      },
      index,
      last,
    );
    index = last;
  }

  for (let index = 1; index < words.length; index++) {
    const before = words[index - 1];
    const after = words[index];
    const gap = { from: before.end, to: after.start };
    const length = gap.to - gap.from;
    if (
      length <= SOUND_GAP ||
      !played[index - 1] ||
      !played[index] ||
      !plays(gap)
    ) {
      continue;
    }
    const loud = options.level && loudness(options.level, gap);
    if (loud) {
      add(
        {
          kind: 'sound',
          from: gap.from + SOUND_EDGE,
          to: gap.to - SOUND_EDGE,
          reason: `Sound with no words for ${length.toFixed(1)} s, often an um`,
        },
        index,
        index - 1,
      );
    } else if (length > options.pause) {
      add(
        {
          kind: 'pause',
          from: gap.from + KEEP_PAUSE / 2,
          to: gap.to - KEEP_PAUSE / 2,
          reason: `Pause of ${length.toFixed(1)} s, shortened to ${KEEP_PAUSE} s`,
        },
        index,
        index - 1,
      );
    }
  }

  const tokens = words.map(word => tokenOf(word.text));
  for (let first = 0; first < words.length; first++) {
    const again = retakeOf(tokens, words, played, first);
    if (again === null) continue;
    const said = words
      .slice(first, first + RETAKE_WORDS)
      .map(word => word.text)
      .join(' ');
    add(
      {
        kind: 'retake',
        ...cutSpan(words, first, again - 1),
        reason: `Said again: “${said}…”, keeping the last try`,
      },
      first,
      again - 1,
    );
    first = again - 1;
  }

  for (const pick of choices.picks) {
    if (!plays(pick)) continue;
    const first = words.findIndex(word => word.end > pick.from);
    const after = words.findIndex(word => word.start >= pick.to);
    add(
      pick,
      first < 0 ? words.length : first,
      (after < 0 ? words.length : after) - 1,
    );
  }

  const kept = new Set(choices.kept);
  const seen = new Set<string>();
  return found
    .filter(
      each => !kept.has(each.key) && !seen.has(each.key) && seen.add(each.key),
    )
    .sort((a, b) => a.from - b.from);
}

function isFiller(word: TranscriptWord) {
  return word.filler === true || FILLERS.has(tokenOf(word.text));
}

function loudness(level: (time: number) => number | null, gap: FileRange) {
  let loud = 0;
  let count = 0;
  for (
    let time = gap.from + SOUND_EDGE;
    time < gap.to - SOUND_EDGE;
    time += 0.05
  ) {
    const value = level(time);
    if (value === null) return false;
    count++;
    if (value > LOUD) loud++;
  }
  return count > 0 && loud / count > 0.5;
}

function retakeOf(
  tokens: readonly string[],
  words: readonly TranscriptWord[],
  played: readonly boolean[],
  first: number,
) {
  if (!played[first] || !tokens[first]) return null;
  for (let again = first + 1; again < words.length; again++) {
    if (words[again].start - words[first].start > RETAKE_SECONDS) break;
    if (again - first > RETAKE_WORDS + RETAKE_EXTRA) break;
    let same = 0;
    while (
      first + same < again &&
      again + same < words.length &&
      played[first + same] &&
      played[again + same] &&
      tokens[first + same] &&
      tokens[first + same] === tokens[again + same]
    ) {
      same++;
    }
    if (same >= RETAKE_WORDS || (same > 1 && same === again - first)) {
      return again;
    }
  }
  return null;
}

export const savedSeconds = (suggestions: readonly CutSuggestion[]) =>
  suggestions.reduce((sum, each) => sum + (each.to - each.from), 0);
