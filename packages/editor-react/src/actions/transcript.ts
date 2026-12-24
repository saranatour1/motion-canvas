import { type CutKind, choicesOf, keyOf, withChoices } from '../items/cuts';
import { findItem } from '../items/find';
import {
  type FileRange,
  type TranscriptWord,
  cutFile,
  restoreFile,
  takeOf,
  takeParts,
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

export interface KeepCutsArgs {
  item: string;
  keys: string[];
  keep?: boolean;
}

export const keepCutsAction = defineAction<KeepCutsArgs>({
  name: 'transcript.keep',
  title: 'Keep what suggested cuts would remove',
  description:
    'Stops suggesting the cuts named by their `keys`, from get_transcript, for a video or sound `item`, so their words stay. Pass `keep: false` to suggest them again.',
  apply(items, { item, keys, keep = true }, context) {
    const id = items[findItem(items, item)].id;
    const { scene, src } = takeOf(items, id);
    const parts = takeParts(
      items,
      scene,
      src,
      context.sceneLength?.(scene) ?? Number.MAX_SAFE_INTEGER,
      context.fps,
    );
    const choices = choicesOf(items, parts);
    const kept = new Set(choices.kept);
    for (const key of keys) {
      if (keep) kept.add(key);
      else kept.delete(key);
    }
    return withChoices(items, parts, { ...choices, kept: [...kept] });
  },
});

export interface SuggestCutsArgs {
  item: string;
  cuts: { from: number; to: number; reason: string; kind?: CutKind }[];
}

export const suggestCutsAction = defineAction<SuggestCutsArgs>({
  name: 'transcript.suggest',
  title: 'Suggest cuts for the person to settle',
  description:
    "Marks parts of a video or sound `item` as suggested cuts, shown in the person's Transcript tab with your `reason` and Cut and Keep, without cutting anything. Each of `cuts` gives `from` and `to` in seconds of the video's file, from get_transcript, and a `kind`: retake (the default), filler, pause or sound.",
  apply(items, { item, cuts }, context) {
    const id = items[findItem(items, item)].id;
    const { scene, src } = takeOf(items, id);
    const parts = takeParts(
      items,
      scene,
      src,
      context.sceneLength?.(scene) ?? Number.MAX_SAFE_INTEGER,
      context.fps,
    );
    const choices = choicesOf(items, parts);
    const picks = cuts.map(({ kind = 'retake', ...cut }) => ({ kind, ...cut }));
    const added = new Set(picks.map(pick => keyOf(pick.kind, pick.from)));
    return withChoices(items, parts, {
      kept: choices.kept.filter(key => !added.has(key)),
      picks: [
        ...choices.picks.filter(
          pick => !added.has(keyOf(pick.kind, pick.from)),
        ),
        ...picks,
      ],
    });
  },
});
