// Plans where a screen recording should zoom in on its own: on the parts of
// the screen where something moves, such as the cursor, typing or a menu
// opening. Pure: it reads how much of each sampled frame changed and where,
// which the browser measures (`recording/motion.ts`), so it can be tested
// and run anywhere.
//
// Real recordings move all the time: a webcam in a corner, a chat that
// scrolls, a playing video, compression noise. So it leaves out the parts of
// the frame that move most of the time, looks at one place at a time, keeps
// zooms apart and caps how many there are a minute, keeping the ones with
// the most going on.

/** The part of a frame that changed, as shares of its width and height. */
export interface MotionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * How much of each cell of a coarse grid over the frame changed, row by
 * row, each from 0 to 1.
 */
export interface MotionGrid {
  cols: number;
  rows: number;
  cells: number[];
}

/** How a frame differs from the one sampled before it. */
export interface MotionSample {
  /** Seconds into the file. */
  time: number;
  /** The share of the frame's pixels that changed, from 0 to 1. */
  changed: number;
  /** Where the changed pixels are, or `null` when none did. */
  box: MotionBox | null;
  /**
   * Where it changed, cell by cell. With it, the parts of the frame that
   * move most of the time are left out and only one place counts at a time.
   */
  grid?: MotionGrid;
}

/** One zoom in, hold and zoom out, as `recording.zoom` takes it. */
export interface PlannedZoom {
  /** When it is all the way in, in seconds into the file. */
  time: number;
  /** How long it stays in, in seconds. */
  hold: number;
  /** The point it zooms into, in percent of the frame. */
  focusX: number;
  focusY: number;
  zoom: number;
  /** How long zooming in and out takes, in seconds. */
  transition: number;
}

/** How readily it zooms: calm zooms least and slowest. */
export type AutoZoomSensitivity = 'calm' | 'balanced' | 'lively';

export interface AutoZoomOptions {
  /** A preset for everything below. `balanced` by default. */
  sensitivity?: AutoZoomSensitivity;
  /** At most this many zooms in any minute. */
  maxPerMinute?: number;
  /** Less of the frame than this changing is noise, such as compression. */
  minChange?: number;
  /** A grid cell counts as moving when more than this share of it changed. */
  cellChange?: number;
  /**
   * A cell that moves in more than this share of the recording's
   * five-second stretches, such as a webcam, a chat that keeps scrolling or
   * a playing video, is left out.
   */
  steadyShare?: number;
  /**
   * More than this changing is a new page or a scroll: nothing to zoom on,
   * and it ends the zoom before it.
   */
  maxChange?: number;
  /** Movement less than this many seconds apart counts as one. */
  gap?: number;
  /** Movement that lasts less than this, in seconds, is left out. */
  minLength?: number;
  /** The shortest time a zoom stays in, in seconds. */
  minHold?: number;
  /** Seconds between one zoom being out and the next starting in. */
  cooldown?: number;
  /** How long zooming in and out takes, in seconds. */
  transition?: number;
  minZoom?: number;
  maxZoom?: number;
  /** How far apart, as a share of the frame, movement is a new place. */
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

/** The settings a sensitivity starts from, to show or override. */
export function autoZoomSettings(
  sensitivity: AutoZoomSensitivity = 'balanced',
): Settings {
  return {...PRESETS[sensitivity]};
}

interface Moment {
  time: number;
  /** The share of the frame that moved, with steady parts left out. */
  changed: number;
  /** The one place that moved, or `null`. */
  box: MotionBox | null;
}

interface Segment {
  start: number;
  end: number;
  box: MotionBox;
  /** How much moved, added up over its samples, to rank it. */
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

/** How far to zoom so the box shows with room around it. */
function zoomFor(box: MotionBox, settings: Settings) {
  const fits = 1 / Math.max(box.width * 1.8, box.height * 1.8, 1e-3);
  return Math.round(clamp(fits, settings.minZoom, settings.maxZoom) * 10) / 10;
}

/** Shorter than this, in seconds, nothing counts as always moving. */
const STEADY_SPAN = 20;
/** The stretches, in seconds, a cell is checked for movement in. */
const STEADY_WINDOW = 5;

/**
 * The cells that move in most stretches of the recording, and the cells around them, since a
 * webcam or a chat moves a little past its edges too. Only over a long
 * enough recording, so a short clip of someone typing still zooms.
 */
function steadyCells(samples: readonly MotionSample[], settings: Settings) {
  const first = samples.find(sample => sample.grid)?.grid;
  const span = (samples.at(-1)?.time ?? 0) - (samples[0]?.time ?? 0);
  if (!first || span < STEADY_SPAN) return null;
  const {cols, rows} = first;
  const from = samples[0].time;
  const windows = Math.ceil(span / STEADY_WINDOW);
  // For each cell, the stretches it moved in.
  const moved = Array.from({length: cols * rows}, () => new Set<number>());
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
  const steady = Array.from<boolean>({length: cols * rows}).fill(false);
  moved.forEach((stretches, cell) => {
    if (stretches.size / windows <= settings.steadyShare) return;
    const col = cell % cols;
    const row = Math.floor(cell / cols);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = col + dx;
        const y = row + dy;
        if (x >= 0 && x < cols && y >= 0 && y < rows) {
          steady[y * cols + x] = true;
        }
      }
    }
  });
  return steady;
}

/**
 * What moved in a sample, read from its grid with the steady cells left
 * out: the share of the rest that moved, and the box of the biggest group of
 * moving cells, so movement in two places doesn't zoom on the middle.
 */
function momentOf(
  sample: MotionSample,
  steady: boolean[] | null,
  settings: Settings,
): Moment {
  const grid = sample.grid;
  if (!grid) {
    return {time: sample.time, changed: sample.changed, box: sample.box};
  }
  const {cols, rows, cells} = grid;
  const moving = cells.map(
    (share, cell) =>
      share > settings.cellChange && !(steady && steady[cell] === true),
  );
  const open = steady ? steady.filter(cell => !cell).length : cells.length;
  const count = moving.filter(Boolean).length;
  if (count === 0 || open === 0) {
    return {time: sample.time, changed: 0, box: null};
  }

  // Groups of moving cells, joined across a one-cell gap.
  const seen = Array.from<boolean>({length: cells.length}).fill(false);
  let best: {cells: number[]; weight: number} | null = null;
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
      const col = cell % cols;
      const row = Math.floor(cell / cols);
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const x = col + dx;
          const y = row + dy;
          const next = y * cols + x;
          if (
            x >= 0 &&
            x < cols &&
            y >= 0 &&
            y < rows &&
            moving[next] &&
            !seen[next]
          ) {
            seen[next] = true;
            queue.push(next);
          }
        }
      }
    }
    if (!best || weight > best.weight) best = {cells: group, weight};
  }

  const group = (best as {cells: number[]}).cells;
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

/** Stretches of movement in one place. */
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
      : {start: moment.time, end: moment.time, box, activity: moment.changed};
  }
  if (current) segments.push(current);
  return segments;
}

/**
 * Joins stretches in about the same place with little time between them,
 * so it stays zoomed in rather than going out and back in.
 */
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

/** Whether one more zoom at `time` keeps every minute within the cap. */
function fitsPerMinute(times: number[], time: number, max: number) {
  const all = [...times, time].sort((a, b) => a - b);
  for (const from of all) {
    if (from < time - 60 || from > time) continue;
    if (all.filter(t => t >= from && t < from + 60).length > max) return false;
  }
  return true;
}

/**
 * The zooms for a recording, from how its sampled frames changed: one for
 * each stretch of movement in one place, in at its start and out after it,
 * never overlapping, with a pause between them and no more than
 * `maxPerMinute` in any minute, keeping the stretches with most going on.
 * Movement in many places at once, such as a scroll or a new page, gets no
 * zoom, and neither do parts of the frame that move most of the time.
 */
export function planZooms(
  samples: readonly MotionSample[],
  given: AutoZoomOptions = {},
): PlannedZoom[] {
  const {sensitivity = 'balanced', ...overrides} = given;
  const settings: Settings = {
    ...PRESETS[sensitivity],
    ...Object.fromEntries(
      Object.entries(overrides).filter(([, value]) => value !== undefined),
    ),
  };
  const sorted = [...samples].sort((a, b) => a.time - b.time);
  const steady = steadyCells(sorted, settings);
  const moments = sorted.map(sample => momentOf(sample, steady, settings));
  // Blips are dropped before stretches are joined, so a chat line or a
  // cursor twitch every few seconds never adds up to one long zoom.
  const segments = mergeNearby(
    segmentsOf(moments, settings).filter(
      segment => segment.end - segment.start >= settings.minLength,
    ),
    settings,
  );

  // The busiest stretches first, each kept if it fits between the ones
  // already kept.
  const {transition, cooldown, minHold} = settings;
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
