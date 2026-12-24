import { findItem } from '../items/find';
import {
  type FileRange,
  type TranscriptWord,
  cutFile,
  restoreFile,
} from '../items/transcript';
import { rangeTarget } from './range';
import { defineAction } from './types';

export interface CutWordsArgs {
  item: string;
  ranges: FileRange[];
}

export const cutWordsAction = defineAction<CutWordsArgs>({
  name: 'transcript.cut',
  title: 'Cut words out of a video',
  description:
    "Cuts what is said between `from` and `to`, in seconds of the video's file, out of a video or sound `item` and every other part of the same file in its scene, as cut_range with ripple does: later clips, keyframes and caption lines move back, so no gap is left. Take the times from get_transcript, from just before the first word to just after the last, in the pauses around them. Several `ranges` cut at once.",
  apply(items, { item, ranges }, context) {
    const id = items[findItem(items, item)].id;
    return cutFile(
      items,
      id,
      ranges,
      rangeTarget(items, undefined, [id], context),
    );
  },
});

export interface RestoreWordsArgs {
  item: string;
  from: number;
  to: number;
  words?: TranscriptWord[];
}

export const restoreWordsAction = defineAction<RestoreWordsArgs>({
  name: 'transcript.restore',
  title: 'Put cut words back into a video',
  description:
    "Plays the part of the video's file between `from` and `to`, in seconds of the file, again where it was cut from a video or sound `item`: between the parts of the file it sat between, opening time there so everything later moves on. An edge within 0.3 s of a part joins it. Pass the `words` said there, from get_transcript, to add them as a caption line.",
  apply(items, { item, from, to, words }, context) {
    const id = items[findItem(items, item)].id;
    return restoreFile(
      items,
      id,
      { from, to },
      rangeTarget(items, undefined, [id], context),
      words,
    );
  },
});
