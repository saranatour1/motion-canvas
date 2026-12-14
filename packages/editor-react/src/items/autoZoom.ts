export interface MotionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MotionGrid {
  cols: number;
  rows: number;
  cells: number[];
}

export interface MotionSample {
  time: number;
  changed: number;
  box: MotionBox | null;
  grid?: MotionGrid;
}

export interface PlannedZoom {
  time: number;
  hold: number;
  focusX: number;
  focusY: number;
  zoom: number;
  transition: number;
}

export type AutoZoomSensitivity = 'calm' | 'balanced' | 'lively';

export interface AutoZoomOptions {
  sensitivity?: AutoZoomSensitivity;
  maxPerMinute?: number;
  minChange?: number;
  cellChange?: number;
  steadyShare?: number;
  maxChange?: number;
  gap?: number;
  minLength?: number;
  minHold?: number;
  cooldown?: number;
  transition?: number;
  minZoom?: number;
  maxZoom?: number;
  distance?: number;
}

type Settings = Required<Omit<AutoZoomOptions, 'sensitivity'>>;

const PRESETS: Record<AutoZoomSensitivity, Settings> = {
  calm: {
    maxPerMinute: 3,
    minChange: 0.002,
    cellChange: 0.08,
    steadyShare: 0.5,
    maxChange: 0.25,
    gap: 1.2,
    minLength: 1,
    minHold: 2.5,
    cooldown: 3,
    transition: 1,
    minZoom: 1.4,
    maxZoom: 2,
    distance: 0.3,
  },
  balanced: {
    maxPerMinute: 5,
    minChange: 0.001,
    cellChange: 0.05,
    steadyShare: 0.6,
    maxChange: 0.3,
    gap: 1,
    minLength: 0.6,
    minHold: 1.8,
    cooldown: 2,
    transition: 0.8,
    minZoom: 1.5,
    maxZoom: 2.2,
    distance: 0.3,
  },
  lively: {
    maxPerMinute: 10,
    minChange: 0.0002,
    cellChange: 0.025,
    steadyShare: 0.75,
    maxChange: 0.3,
    gap: 0.8,
    minLength: 0.3,
    minHold: 1.2,
    cooldown: 1,
    transition: 0.6,
    minZoom: 1.5,
    maxZoom: 2.5,
    distance: 0.3,
  },
};

export function autoZoomSettings(
  sensitivity: AutoZoomSensitivity = 'balanced',
): Settings {
  return { ...PRESETS[sensitivity] };
}

interface Moment {
  time: number;
  changed: number;
  box: MotionBox | null;
}

interface Segment {
  start: number;
  end: number;
  box: MotionBox;
  activity: number;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const center = (box: MotionBox) => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

function union(a: MotionBox, b: MotionBox): MotionBox {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

function near(a: MotionBox, b: MotionBox, distance: number) {
  const ca = center(a);
  const cb = center(b);
  return Math.hypot(ca.x - cb.x, ca.y - cb.y) <= distance;
}

function zoomFor(box: MotionBox, settings: Settings) {
  const fits = 1 / Math.max(box.width * 1.8, box.height * 1.8, 1e-3);
  return Math.round(clamp(fits, settings.minZoom, settings.maxZoom) * 10) / 10;
}

const STEADY_SPAN = 20;

const STEADY_WINDOW = 5;

function neighbours(cell: number, cols: number, rows: number, reach: number) {
  const col = cell % cols;
  const row = Math.floor(cell / cols);
  const cells: number[] = [];
  for (
    let y = Math.max(0, row - reach);
    y <= Math.min(rows - 1, row + reach);
    y++
  ) {
    for (
      let x = Math.max(0, col - reach);
      x <= Math.min(cols - 1, col + reach);
      x++
    ) {
      cells.push(y * cols + x);
    }
  }
  return cells;
}

function steadyCells(samples: readonly MotionSample[], settings: Settings) {
  const first = samples.find(sample => sample.grid)?.grid;
  const span = (samples.at(-1)?.time ?? 0) - (samples[0]?.time ?? 0);
  if (!first || span < STEADY_SPAN) return null;
  const { cols, rows } = first;
  const from = samples[0].time;
  const windows = Math.ceil(span / STEADY_WINDOW);
  const moved = Array.from({ length: cols * rows }, () => new Set<number>());
  for (const sample of samples) {
    const grid = sample.grid;
    if (!grid || grid.cols !== cols || grid.rows !== rows) continue;
    const window = Math.min(
      windows - 1,
      Math.floor((sample.time - from) / STEADY_WINDOW),
    );
    grid.cells.forEach((share, cell) => {
      if (share > settings.cellChange) moved[cell].add(window);
    });
  }
  const steady = Array.from<boolean>({ length: cols * rows }).fill(false);
  moved.forEach((stretches, cell) => {
    if (stretches.size / windows <= settings.steadyShare) return;
    for (const next of neighbours(cell, cols, rows, 1)) steady[next] = true;
  });
  return steady;
}

function momentOf(
  sample: MotionSample,
  steady: boolean[] | null,
  settings: Settings,
): Moment {
  const grid = sample.grid;
  if (!grid) {
    return { time: sample.time, changed: sample.changed, box: sample.box };
  }
  const { cols, rows, cells } = grid;
  const moving = cells.map(
    (share, cell) =>
      share > settings.cellChange && !(steady && steady[cell] === true),
  );
  const open = steady ? steady.filter(cell => !cell).length : cells.length;
  const count = moving.filter(Boolean).length;
  if (count === 0 || open === 0) {
    return { time: sample.time, changed: 0, box: null };
  }
  const seen = Array.from<boolean>({ length: cells.length }).fill(false);
  let best: { cells: number[]; weight: number } | null = null;
  for (let startCell = 0; startCell < cells.length; startCell++) {
    if (!moving[startCell] || seen[startCell]) continue;
    const group: number[] = [];
    let weight = 0;
    const queue = [startCell];
    seen[startCell] = true;
    while (queue.length > 0) {
      const cell = queue.pop() as number;
      group.push(cell);
      weight += cells[cell];
      for (const next of neighbours(cell, cols, rows, 2)) {
        if (moving[next] && !seen[next]) {
          seen[next] = true;
          queue.push(next);
        }
      }
    }
    if (!best || weight > best.weight) best = { cells: group, weight };
  }

  const group = (best as { cells: number[] }).cells;
  const xs = group.map(cell => cell % cols);
  const ys = group.map(cell => Math.floor(cell / cols));
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return {
    time: sample.time,
    changed: count / open,
    box: {
      x: left / cols,
      y: top / rows,
      width: (Math.max(...xs) - left + 1) / cols,
      height: (Math.max(...ys) - top + 1) / rows,
    },
  };
}

function segmentsOf(moments: Moment[], settings: Settings) {
  const segments: Segment[] = [];
  let current = null as Segment | null;
  for (const moment of moments) {
    const big = moment.changed > settings.maxChange;
    const moving =
      !big && moment.box !== null && moment.changed >= settings.minChange;
    if (
      current &&
      (big ||
        (moving &&
          (moment.time - current.end > settings.gap ||
            !near(current.box, moment.box!, settings.distance))))
    ) {
      segments.push(current);
      current = null;
    }
    if (!moving) continue;
    const box = moment.box as MotionBox;
    const open: Segment | null = current;
    current = open
      ? {
          start: open.start,
          end: moment.time,
          box: union(open.box, box),
          activity: open.activity + moment.changed,
        }
      : { start: moment.time, end: moment.time, box, activity: moment.changed };
  }
  if (current) segments.push(current);
  return segments;
}

function mergeNearby(segments: Segment[], settings: Settings) {
  const merged: Segment[] = [];
  const within = settings.cooldown + settings.transition * 2;
  for (const segment of segments) {
    const previous = merged.at(-1);
    if (
      previous &&
      segment.start - previous.end <= within &&
      near(previous.box, segment.box, settings.distance)
    ) {
      merged[merged.length - 1] = {
        start: previous.start,
        end: segment.end,
        box: union(previous.box, segment.box),
        activity: previous.activity + segment.activity,
      };
    } else {
      merged.push(segment);
    }
  }
  return merged;
}

function fitsPerMinute(times: number[], time: number, max: number) {
  const all = [...times, time].sort((a, b) => a - b);
  for (const from of all) {
    if (from < time - 60 || from > time) continue;
    if (all.filter(t => t >= from && t < from + 60).length > max) return false;
  }
  return true;
}

export function planZooms(
  samples: readonly MotionSample[],
  given: AutoZoomOptions = {},
): PlannedZoom[] {
  const { sensitivity = 'balanced', ...overrides } = given;
  const settings: Settings = {
    ...PRESETS[sensitivity],
    ...Object.fromEntries(
      Object.entries(overrides).filter(([, value]) => value !== undefined),
    ),
  };
  const sorted = [...samples].sort((a, b) => a.time - b.time);
  const steady = steadyCells(sorted, settings);
  const moments = sorted.map(sample => momentOf(sample, steady, settings));
  const segments = mergeNearby(
    segmentsOf(moments, settings).filter(
      segment => segment.end - segment.start >= settings.minLength,
    ),
    settings,
  );
  const { transition, cooldown, minHold } = settings;
  const kept: PlannedZoom[] = [];
  const ranked = [...segments].sort((a, b) => b.activity - a.activity);
  for (const segment of ranked) {
    const time = Math.max(segment.start, transition);
    const hold = Math.max(segment.end - time, minHold);
    const startsIn = time - transition;
    const endsOut = time + hold + transition;
    const clashes = kept.some(
      other =>
        startsIn < other.time + other.hold + transition + cooldown &&
        other.time - transition < endsOut + cooldown,
    );
    if (clashes) continue;
    if (
      !fitsPerMinute(
        kept.map(other => other.time),
        time,
        Math.max(1, Math.floor(settings.maxPerMinute)),
      )
    ) {
      continue;
    }
    const focus = center(segment.box);
    kept.push({
      time: Math.round(time * 100) / 100,
      hold: Math.round(hold * 100) / 100,
      focusX: Math.round(focus.x * 100),
      focusY: Math.round(focus.y * 100),
      zoom: zoomFor(segment.box, settings),
      transition,
    });
  }
  return kept.sort((a, b) => a.time - b.time);
}
