import type {
  FieldInfo,
  ItemTypeInfo,
} from '@motion-canvas/editor-react/item-types';

export const INSTRUCTIONS = [
  "Edits the user's Motion Canvas video projects. Work in this order:",
  '1. list_projects, or create_project with the video `size` (give the person the link it returns). get_project shows the items; get_item_types the kinds of items, their fields and how to use each. Set only the fields it lists.',
  '2. list_skills, then follow the one that fits with get_skill.',
  '3. For a voiceover, write_script each scene first: short spoken parts, one for each thing on screen, about 2.5 words a second. Build each scene to follow its parts.',
  '4. Build each scene in one apply_batch (get_actions describes its steps): its items, animations, effects and keyframes together. Every call is a slow round trip, so keep the single tools for small fixes.',
  '5. Look at the result with get_frame and fix what looks wrong.',
  '6. hand_back the few places the person should watch first, then save_skill with what you learned. When the person wants the video file, export_video it and give them its `url`.',
  'Any tool that takes an item `id` also takes its name, such as Logo. Several agents can work at once: each passes its own short `agent` name on every call, so the person sees each one at work; catch up with get_changes, and create_checkpoint before risky work. To split a job, or to show progress, create_shards; each agent calls claim_shard, passes the shard id to its edits and calls finish_shard as soon as its part is done. When the person asks you to do their comments, read get_comments.',
  "Results can carry `asks`: issues on the person's board assigned to you. Take each at once with save_issues (status in_progress), do it, then save it done with a one-line `result`. Set review needed when the person should check it; to have them approve changes before they reach the video, work in a create_draft and put its name in `draft`.",
].join('\n');

export const ITEM_CODE =
  'Any item can take `code` (add_item, update_item), written like a Motion Canvas scene, for charts, counters and diagrams that build up: it plays from when the item shows, with `node` (the item) and `values`, and each `yield*` plays a step, such as `yield* node.opacity(1, 0.5)`. In scope are all, any, chain, sequence, delay, loop, loopFor, every, run, waitFor, tween, spring, createSignal, createComputed, createRef, map, remap, clamp, range, useTime, Vector2, Color, BBox, Spacing, linear and the easings (easeInOutCubic, easeOutBack and the rest), and the node classes Node, Layout, Rect, Circle, Line, Path, Polygon, Ray, Spline, Grid and Txt, so `node.add(new Rect({...}))` adds bars or labels. Code without `yield` runs before every frame instead, with node, frame, time and values. Check it with get_frame.';

export const TYPE_USES: Record<string, string> = {
  text: '`boxed: true` puts a box behind it like a highlighter (background, boxPadding, boxRadius); stroke and lineWidth outline it.',
  image:
    'Upload a file with add_media first. Crop in percent of its size; zoom with focusX and focusY, which set_keyframes can animate. remove_background cuts out a subject.',
  video:
    'Upload a file with add_media, or a big one from your machine with upload_media; list_media shows what is already there. `speed` 0.5 is slow motion, 2 fast forward, 0 a freeze. trim_video, split_clip and cut_range cut it. In apply_batch, clip.retime and clip.freeze change part of it, recording.style gives a screen recording the product-demo look, recording.zoom zooms into a click, and recording.vertical turns it into 9:16 (find each speaker with get_frame and `item`). To clean up someone talking: download it (list_media with `links: true`), transcribe it with ums kept, send it with set_transcript, read get_transcript with the `item` for its suggestions and words, add retakes and other picks with suggest_cuts, and hand_back for the person to settle them in the Transcript tab; edit_transcript cuts words by index when they ask you to cut.',
  audio:
    'Music or a voiceover, from add_media. To caption it, transcribe it yourself with ums kept and send the words with set_transcript, or use transcribe_captions.',
  captions:
    'Make with set_transcript (your own word-by-word transcription), transcribe_captions, set_captions or import_subtitles, and style with style_captions: `display: words` with wordsAtOnce 1 shows word by word, and highlightWord marks the word being spoken.',
  visualizer:
    "Bars, a wave or a ring that move with a video's sound: `source` is the video item's id.",
  html: 'Cards, lower thirds, tables or styled text. `variables` holds one `name: value` per line, used as {{name}} in the html and var(--name) in the css. Scripts never run, but CSS @keyframes follow the timeline from when the item shows.',
  code: '`lines` highlights lines counted from 1, such as `2-4, 7`, and dims the rest; keyframe `lines` with set_keyframes to walk through the code.',
  sceneCode:
    "A whole scene as TSX that imports from @motion-canvas/2d and @motion-canvas/core and ends in `export default makeScene2D(function* (view) {...})`; several scenes as `export const intro = makeScene2D(...)` play in the order written, and a scene that starts with `yield* fadeTransition(0.6)` or `yield* slideTransition(Direction.Left, 0.6)` (imported from @motion-canvas/core) blends in from the one before. It runs sandboxed in the person's browser and get_frame lists its errors. The person can drag and restyle its shapes, which rewrites `source`, so read it again before changing it.",
  shape:
    'For flowcharts, add_diagram lays out labeled shapes and connectors from Mermaid flowchart text, and `reveal` builds it up step by step.',
  connector: 'Joins `from` and `to` items and follows them as they move.',
  sketch:
    'Hand-drawn marks, made with apply_batch steps: sketch.add draws one, sketch.draw writes it on or off, sketch.point draws it with a cursor at the tip, sketch.follow moves an item along it, and sketch.wipe is a marker-scribble transition.',
  backdrop:
    'Covers the scene behind everything; the recording.style step of apply_batch adds one behind a screen recording.',
};

const TRANSFORM = ['x', 'y', 'rotation', 'scale', 'opacity'];

const describeField = (field: FieldInfo, value: unknown) => {
  const limits =
    field.min !== undefined || field.max !== undefined
      ? ` ${field.min ?? ''}..${field.max ?? ''}`
      : '';
  const options = field.options ? ` ${field.options.join('|')}` : '';
  const fallback = value === undefined ? '' : ` = ${String(value)}`;
  return `${field.label}: ${field.type}${options}${limits}${fallback}`;
};

const describeFields = (info: ItemTypeInfo, skip: string[] = []) =>
  Object.fromEntries(
    info.fields
      .filter(field => !skip.includes(field.key))
      .map(field => [
        field.key,
        describeField(field, info.defaults[field.key]),
      ]),
  );

export function itemTypesForAgents(infos: ItemTypeInfo[], only?: string[]) {
  const sample = infos.find(info =>
    TRANSFORM.every(key => info.fields.some(field => field.key === key)),
  );
  const transform = sample
    ? Object.fromEntries(
        Object.entries(describeFields(sample)).filter(([key]) =>
          TRANSFORM.includes(key),
        ),
      )
    : {};
  const shares = (info: ItemTypeInfo) => {
    const fields = describeFields(info);
    return (
      sample !== undefined &&
      TRANSFORM.every(key => fields[key] === transform[key])
    );
  };
  const types = infos
    .filter(info => !only || only.includes(info.type))
    .map(info => {
      const shared = shares(info);
      const use = TYPE_USES[info.type];
      return {
        type: info.type,
        label: info.label,
        ...(shared ? { transform: true } : {}),
        fields: describeFields(info, shared ? TRANSFORM : []),
        ...(use ? { use } : {}),
      };
    });
  return { transform, types };
}
