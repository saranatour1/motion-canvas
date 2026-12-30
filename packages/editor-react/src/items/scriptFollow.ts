import { tokenOf } from './scriptAlign';

export const READING_WORDS_PER_SECOND = 2.5;

const LOOK_AHEAD = 4;

export const partWords = (part: string) =>
  part.split(/\s+/).filter(word => tokenOf(word) !== '');

export function wordsReached(part: readonly string[], heard: string) {
  const script = part.map(tokenOf);
  let reached = 0;
  for (const spoken of heard.split(/\s+/).map(tokenOf)) {
    if (spoken === '') continue;
    const end = Math.min(reached + LOOK_AHEAD, script.length);
    for (let index = reached; index < end; index++) {
      if (script[index] === spoken) {
        reached = index + 1;
        break;
      }
    }
  }
  return reached;
}

export const partDone = (count: number, reached: number) =>
  count > 0 && reached >= count - Math.min(1, count - 1);

export const readingSeconds = (count: number) =>
  Math.max(2, count / READING_WORDS_PER_SECOND);
