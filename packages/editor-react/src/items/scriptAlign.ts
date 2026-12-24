import type { Cue } from './captions';

export interface PartTime {
  part: number;
  start: number;
  end: number;
  heard: number;
}

export interface PartMark {
  part: number;
  at: number;
}

export const tokenOf = (word: string) =>
  word.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function wordsOf(parts: readonly string[]) {
  return parts.flatMap((part, index) =>
    part
      .split(/\s+/)
      .map(text => ({ part: index, text, token: tokenOf(text) }))
      .filter(word => word.token !== ''),
  );
}

export function matchWords(
  script: readonly string[],
  heard: readonly string[],
) {
  const rows = script.length + 1;
  const columns = heard.length + 1;
  const lengths = new Uint32Array(rows * columns);
  for (let i = script.length - 1; i >= 0; i--) {
    for (let j = heard.length - 1; j >= 0; j--) {
      lengths[i * columns + j] =
        script[i] === heard[j]
          ? lengths[(i + 1) * columns + j + 1] + 1
          : Math.max(
              lengths[(i + 1) * columns + j],
              lengths[i * columns + j + 1],
            );
    }
  }
  const matches = Array.from({ length: heard.length }, () => -1);
  for (let i = 0, j = 0; i < script.length && j < heard.length;) {
    if (script[i] === heard[j]) {
      matches[j] = i;
      i++;
      j++;
    } else if (lengths[(i + 1) * columns + j] >= lengths[i * columns + j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return matches;
}

export function lineUpScript(
  parts: readonly string[],
  cues: readonly Cue[],
  from: number,
  to: number,
) {
  const script = wordsOf(parts);
  const heard = cues.flatMap((cue, line) =>
    (cue.words ?? []).flatMap((word, index) =>
      word.start >= from && word.end <= to
        ? [{ line, index, word, token: tokenOf(word.text) }]
        : [],
    ),
  );
  const matches = matchWords(
    script.map(word => word.token),
    heard.map(word => word.token),
  );

  const spelled = new Map<string, string>();
  const found = parts.map(() => ({
    start: Infinity,
    end: -Infinity,
    count: 0,
  }));
  matches.forEach((match, index) => {
    if (match === -1) return;
    const { line, index: at, word } = heard[index];
    spelled.set(`${line}:${at}`, script[match].text);
    const part = found[script[match].part];
    part.start = Math.min(part.start, word.start);
    part.end = Math.max(part.end, word.end);
    part.count++;
  });

  const times: PartTime[] = found.flatMap((part, index) => {
    const total = script.filter(word => word.part === index).length;
    return part.count >= Math.max(1, Math.ceil(total / 4))
      ? [
          {
            part: index,
            start: part.start,
            end: part.end,
            heard: part.count / total,
          },
        ]
      : [];
  });

  const respelled = cues.map((cue, line) => {
    if (!cue.words?.some((_, index) => spelled.has(`${line}:${index}`))) {
      return cue;
    }
    const words = cue.words.map((word, index) => ({
      ...word,
      text: spelled.get(`${line}:${index}`) ?? word.text,
    }));
    return { ...cue, words, text: words.map(word => word.text).join(' ') };
  });

  return { times, cues: respelled };
}

export function partsFromMarks(marks: readonly PartMark[], length: number) {
  const sorted = [...marks].sort((a, b) => a.at - b.at);
  const latest = new Map<number, PartTime>();
  sorted.forEach((mark, index) => {
    const end = sorted[index + 1]?.at ?? length;
    if (end <= mark.at) return;
    const previous = sorted[index - 1];
    const joined =
      previous?.part === mark.part ? latest.get(mark.part) : undefined;
    latest.set(mark.part, {
      part: mark.part,
      start: joined?.start ?? mark.at,
      end,
      heard: 1,
    });
  });
  return [...latest.values()].sort((a, b) => a.start - b.start);
}
