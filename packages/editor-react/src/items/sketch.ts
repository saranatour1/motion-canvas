import type { ItemBounds, ItemValues } from './types';

export type SketchPoint = [number, number];

export const sketchShapes = [
  'pen',
  'highlighter',
  'line',
  'arrow',
  'ellipse',
  'rectangle',
  'scribble',
] as const;

export type SketchShape = (typeof sketchShapes)[number];

export const sketchShapeOptions: { value: SketchShape; label: string }[] = [
  { value: 'pen', label: 'Pen' },
  { value: 'highlighter', label: 'Highlighter' },
  { value: 'line', label: 'Line' },
  { value: 'arrow', label: 'Arrow' },
  { value: 'ellipse', label: 'Circle' },
  { value: 'rectangle', label: 'Box' },
  { value: 'scribble', label: 'Scribble' },
];

const BOXED: readonly SketchShape[] = ['ellipse', 'rectangle', 'scribble'];

export const isBoxed = (shape: unknown) => BOXED.includes(shape as SketchShape);

export const isSketchShape = (shape: unknown): shape is SketchShape =>
  sketchShapes.includes(shape as SketchShape);

export const shapeOf = (values: ItemValues): SketchShape =>
  isSketchShape(values.shape) ? values.shape : 'pen';

export function parsePoints(text: unknown): SketchPoint[] {
  const points: SketchPoint[] = [];
  for (const pair of String(text ?? '')
    .trim()
    .split(/\s+/)) {
    const [x, y] = pair.split(',').map(Number);
    if (Number.isFinite(x) && Number.isFinite(y)) points.push([x, y]);
  }
  return points;
}

const tidy = (value: number) => Math.round(value * 10) / 10;

export const formatPoints = (points: SketchPoint[]) =>
  points.map(([x, y]) => `${tidy(x)},${tidy(y)}`).join(' ');

function randomFrom(seed: number) {
  let state = Math.floor(seed * 2654435761) >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function smooth(points: SketchPoint[], steps: number): SketchPoint[] {
  if (points.length < 3) return points;
  const result: SketchPoint[] = [points[0]];
  for (let index = 0; index < points.length - 1; index++) {
    const p0 = points[Math.max(index - 1, 0)];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[Math.min(index + 2, points.length - 1)];
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const at = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b +
          (c - a) * t +
          (2 * a - 5 * b + 4 * c - d) * t2 +
          (3 * b - a - 3 * c + d) * t3);
      result.push([
        at(p0[0], p1[0], p2[0], p3[0]),
        at(p0[1], p1[1], p2[1], p3[1]),
      ]);
    }
  }
  return result;
}

function bowed(
  from: SketchPoint,
  to: SketchPoint,
  bow: number,
  samples: number,
): SketchPoint[] {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy) || 1;
  const normal: SketchPoint = [-dy / length, dx / length];
  const points: SketchPoint[] = [];
  for (let step = 0; step <= samples; step++) {
    const t = step / samples;
    const lift = 4 * t * (1 - t) * bow;
    points.push([
      from[0] + dx * t + normal[0] * lift,
      from[1] + dy * t + normal[1] * lift,
    ]);
  }
  return points;
}

function ellipse(
  width: number,
  height: number,
  rough: number,
  random: () => number,
) {
  const samples = 56;
  const start = random() * Math.PI * 2;
  const sweep = Math.PI * 2 + (0.18 + random() * 0.22) * (rough > 0 ? 1 : 0);
  const phase = random() * Math.PI * 2;
  const drift = (0.03 + random() * 0.04) * (random() < 0.5 ? -1 : 1) * rough;
  const points: SketchPoint[] = [];
  for (let step = 0; step <= samples; step++) {
    const t = step / samples;
    const angle = start + sweep * t;
    const wave = 1 + Math.sin(angle * 2 + phase) * 0.025 * rough + drift * t;
    points.push([
      (Math.cos(angle) * width * wave) / 2,
      (Math.sin(angle) * height * wave) / 2,
    ]);
  }
  return points;
}

function rectangle(
  width: number,
  height: number,
  rough: number,
  random: () => number,
) {
  const shift = () => (random() - 0.5) * 0.04 * Math.min(width, height) * rough;
  const corners: SketchPoint[] = [
    [-width / 2 + shift(), -height / 2 + shift()],
    [width / 2 + shift(), -height / 2 + shift()],
    [width / 2 + shift(), height / 2 + shift()],
    [-width / 2 + shift(), height / 2 + shift()],
  ];
  const points: SketchPoint[] = [];
  for (let side = 0; side < 4; side++) {
    const bow = (random() - 0.5) * 0.06 * Math.min(width, height) * rough;
    const segment = bowed(corners[side], corners[(side + 1) % 4], bow, 10);
    points.push(...(side === 0 ? segment : segment.slice(1)));
  }
  if (rough > 0) {
    const [first, next] = [corners[0], corners[1]];
    const overshoot = 0.08 + random() * 0.06;
    points.push([
      first[0] + (next[0] - first[0]) * overshoot,
      first[1] + (next[1] - first[1]) * overshoot + shift(),
    ]);
  }
  return points;
}

export function scribbleRows(height: number, lineWidth: number) {
  return Math.max(1, Math.ceil(height / Math.max(lineWidth / 2.5, 1)));
}

function scribble(
  width: number,
  height: number,
  lineWidth: number,
  rough: number,
  random: () => number,
) {
  const rows = scribbleRows(height, lineWidth);
  const gap = height / rows;
  const reach = width / 2 + lineWidth / 2;
  const points: SketchPoint[] = [];
  for (let row = 0; row <= rows; row++) {
    const y = -height / 2 + gap * row;
    const wobble = () => (random() - 0.5) * gap * 0.25 * rough;
    points.push([
      row % 2 === 0 ? -reach : reach,
      y + wobble() + (row % 2 === 0 ? 0 : gap * 0.3),
    ]);
  }
  return smooth(points, 6);
}

export function sketchPoints(values: ItemValues): SketchPoint[] {
  const shape = shapeOf(values);
  const rough = Math.max(0, Number(values.roughness ?? 1) || 0);
  const random = randomFrom(Number(values.seed ?? 1) || 1);
  const width = Math.max(1, Number(values.width ?? 0) || 0);
  const height = Math.max(1, Number(values.height ?? 0) || 0);
  if (shape === 'ellipse') return ellipse(width, height, rough, random);
  if (shape === 'rectangle') return rectangle(width, height, rough, random);
  if (shape === 'scribble') {
    const lineWidth = Math.max(1, Number(values.lineWidth ?? 0) || 0);
    return scribble(width, height, lineWidth, rough, random);
  }
  const points = parsePoints(values.points);
  if (points.length === 0) return [[0, 0]];
  if (shape === 'line' || shape === 'arrow') {
    const from = points[0];
    const to = points.at(-1)!;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    return bowed(from, to, (random() - 0.5) * 0.08 * length * rough, 16);
  }
  return smooth(points, 4);
}

export function sketchBounds(values: ItemValues): ItemBounds {
  const width = Number(values.lineWidth ?? 0) || 0;
  if (isBoxed(values.shape)) {
    return {
      width: Number(values.width ?? 0) + width,
      height: Number(values.height ?? 0) + width,
    };
  }
  const points = parsePoints(values.points);
  if (points.length === 0) return { width, height: width };
  const xs = points.map(([x]) => Math.abs(x));
  const ys = points.map(([, y]) => Math.abs(y));
  return {
    width: Math.max(...xs) * 2 + width,
    height: Math.max(...ys) * 2 + width,
  };
}

export function resizeSketch(
  values: ItemValues,
  factor: { x: number; y: number },
): ItemValues {
  if (isBoxed(values.shape)) {
    return {
      width: Math.max(1, Math.round(Number(values.width ?? 0) * factor.x)),
      height: Math.max(1, Math.round(Number(values.height ?? 0) * factor.y)),
    };
  }
  return {
    points: formatPoints(
      parsePoints(values.points).map(([x, y]) => [x * factor.x, y * factor.y]),
    ),
  };
}

export function centered(points: SketchPoint[]) {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const center = {
    x: Math.round((Math.min(...xs) + Math.max(...xs)) / 2),
    y: Math.round((Math.min(...ys) + Math.max(...ys)) / 2),
  };
  return {
    center,
    points: points.map(([x, y]) => [x - center.x, y - center.y] as SketchPoint),
  };
}

export function toScene(values: ItemValues, points: SketchPoint[]) {
  const scale = Number(values.scale ?? 1);
  const angle = (Number(values.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const x = Number(values.x ?? 0);
  const y = Number(values.y ?? 0);
  return points.map(
    ([px, py]) =>
      [
        x + (px * cos - py * sin) * scale,
        y + (px * sin + py * cos) * scale,
      ] as SketchPoint,
  );
}

export function pointAlong(points: SketchPoint[], share: number) {
  const lengths = [0];
  for (let index = 1; index < points.length; index++) {
    const [ax, ay] = points[index - 1];
    const [bx, by] = points[index];
    lengths.push(lengths[index - 1] + Math.hypot(bx - ax, by - ay));
  }
  const total = lengths.at(-1) ?? 0;
  const wanted = Math.min(Math.max(share, 0), 1) * total;
  let index = 1;
  while (index < points.length - 1 && lengths[index] < wanted) index++;
  const from = points[Math.max(index - 1, 0)];
  const to = points[Math.min(index, points.length - 1)];
  const span = lengths[index] - lengths[index - 1] || 1;
  const t = points.length > 1 ? (wanted - lengths[index - 1]) / span : 0;
  return {
    x: from[0] + (to[0] - from[0]) * t,
    y: from[1] + (to[1] - from[1]) * t,
    angle: (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI,
  };
}

export const SKETCH_DEFAULTS: Record<SketchShape, ItemValues> = {
  pen: { lineWidth: 8, opacity: 1 },
  highlighter: { lineWidth: 36, opacity: 0.45 },
  line: { lineWidth: 8, opacity: 1 },
  arrow: { lineWidth: 8, opacity: 1 },
  ellipse: { lineWidth: 8, opacity: 1 },
  rectangle: { lineWidth: 8, opacity: 1 },
  scribble: { lineWidth: 240, opacity: 1 },
};

export const pointerLookOptions = [
  { value: 'cursor', label: 'Cursor' },
  { value: 'dot', label: 'Dot' },
  { value: 'ring', label: 'Ring' },
];

const CURSOR: SketchPoint[] = [
  [0, 0],
  [0, 26],
  [6.5, 20],
  [11, 30],
  [15, 28.2],
  [10.6, 18.6],
  [19, 18.6],
];

export function pointerPath(values: ItemValues) {
  const size = Math.max(1, Number(values.size ?? 48) || 1);
  if (values.look === 'dot' || values.look === 'ring') {
    const r = tidy(size / 2);
    const inner = tidy(size / 3);
    const ring =
      values.look === 'ring'
        ? ` M ${inner} 0 A ${inner} ${inner} 0 1 1 ${-inner} 0 A ${inner} ${inner} 0 1 1 ${inner} 0 Z`
        : '';
    return `M ${r} 0 A ${r} ${r} 0 1 0 ${-r} 0 A ${r} ${r} 0 1 0 ${r} 0 Z${ring}`;
  }
  const scale = size / 30;
  return `M ${CURSOR.map(([x, y]) => `${tidy(x * scale)} ${tidy(y * scale)}`).join(' L ')} Z`;
}

export function pointerBounds(values: ItemValues): ItemBounds {
  const size = Number(values.size ?? 48) || 0;
  return values.look === 'dot' || values.look === 'ring'
    ? { width: size, height: size, round: true }
    : { width: size * 1.3, height: size * 2 };
}
