import { defaultItemTypes } from '@motion-canvas/editor-react/item-types';
import type { ItemValues } from '@motion-canvas/editor-react';
import { v, type Infer } from 'convex/values';
import { keyFromSrc } from './media';

export const vProblem = v.object({
  id: v.string(),
  kind: v.union(
    v.literal('off-canvas'),
    v.literal('short-clip'),
    v.literal('missing-media'),
    v.literal('empty-text'),
    v.literal('keyframe-outside-clip'),
    v.literal('broken-connector'),
    v.literal('open-comment'),
  ),
  item: v.string(),
  name: v.string(),
  scene: v.string(),
  message: v.string(),
});
export type Problem = Infer<typeof vProblem>;

type Values = Record<string, unknown>;
interface CheckedItem {
  id: string;
  type: string;
  name: string;
  scene: string;
  hidden?: boolean;
  values?: Values;
  clip?: { start: number; end: number };
  keyframes?: { frame: number; values?: Values }[];
}

const types = new Map(defaultItemTypes.map(type => [type.type, type]));
const number = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const keyed = (item: CheckedItem, key: string) =>
  (item.keyframes ?? []).some(frame => frame.values && key in frame.values);

export function checkItems(
  items: CheckedItem[],
  media: ReadonlySet<string>,
  size: { width: number; height: number },
): Problem[] {
  const problems: Problem[] = [];
  const ids = new Set(items.map(item => item.id));
  const add = (item: CheckedItem, kind: Problem['kind'], message: string) =>
    problems.push({
      id: `${kind}:${item.id}`,
      kind,
      item: item.id,
      name: item.name,
      scene: item.scene,
      message,
    });

  for (const item of items) {
    const values = item.values ?? {};
    const type = types.get(item.type);

    if (item.type === 'comment') {
      add(
        item,
        'open-comment',
        `The person's comment "${String(values.text ?? '')}" is still open. Do it and remove it, or answer it in your message.`,
      );
      continue;
    }
    if (type?.annotation || item.hidden) continue;

    if (item.clip && item.clip.end - item.clip.start < 1) {
      add(
        item,
        'short-clip',
        'Its clip is shorter than one frame, so it never shows.',
      );
    }

    if ('src' in values && ['image', 'video', 'audio'].includes(item.type)) {
      const src = String(values.src ?? '').trim();
      const key = keyFromSrc(src);
      if (src === '') {
        add(item, 'missing-media', `It has no ${item.type} yet.`);
      } else if (key !== null && !media.has(key)) {
        add(
          item,
          'missing-media',
          `Its ${item.type} is no longer in the media library.`,
        );
      } else if (key === null && !/^(https?:|data:)/.test(src)) {
        add(
          item,
          'missing-media',
          `Its ${item.type} link "${src.slice(0, 60)}" can't be loaded.`,
        );
      }
    }

    if (item.type === 'text' && String(values.text ?? '').trim() === '') {
      add(item, 'empty-text', 'Its text is empty, so nothing shows.');
    }

    if (item.clip) {
      const { start, end } = item.clip;
      const outside = (item.keyframes ?? []).filter(
        frame => frame.frame < start || frame.frame >= end,
      );
      if (outside.length > 0) {
        add(
          item,
          'keyframe-outside-clip',
          `${outside.length} keyframe${outside.length === 1 ? ' is' : 's are'} outside its clip (frames ${start} to ${end}), so ${outside.length === 1 ? 'it' : 'they'} never play.`,
        );
      }
    }

    if (item.type === 'connector') {
      for (const end of ['from', 'to'] as const) {
        const target = values[end];
        if (typeof target === 'string' && target !== '' && !ids.has(target)) {
          add(
            item,
            'broken-connector',
            `It connects ${end} an item that is no longer in the project.`,
          );
        }
      }
    }

    if (
      type?.bounds &&
      !['x', 'y', 'scale', 'rotation'].some(key => keyed(item, key))
    ) {
      const bounds = type.bounds({ ...type.defaults, ...values } as ItemValues);
      const scale = Math.abs(number(values.scale, 1));
      const rotated = number(values.rotation, 0) % 180 !== 0;
      const reach = rotated
        ? Math.hypot(bounds.width, bounds.height) / 2
        : undefined;
      const halfWidth = (reach ?? bounds.width / 2) * scale;
      const halfHeight = (reach ?? bounds.height / 2) * scale;
      const x = number(values.x, 0);
      const y = number(values.y, 0);
      if (
        x + halfWidth < -size.width / 2 ||
        x - halfWidth > size.width / 2 ||
        y + halfHeight < -size.height / 2 ||
        y - halfHeight > size.height / 2
      ) {
        add(
          item,
          'off-canvas',
          `It is entirely off the ${size.width}×${size.height} canvas, at (${Math.round(x)}, ${Math.round(y)}).`,
        );
      }
    }
  }
  return problems;
}
