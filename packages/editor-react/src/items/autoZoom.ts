// Plans where a screen recording should zoom in on its own: on the parts of
// the screen where something moves, such as the cursor, typing or a menu
// opening. Pure: it reads how much of each sampled frame changed and where,
// which the browser measures (`recording/motion.ts`), so it can be tested
// and run anywhere.

/** The part of a frame that changed, as shares of its width and height. */
export interface MotionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How a frame differs from the one sampled before it. */
export interface MotionSample {
  /** Seconds into the file. */
  time: number;
  /** The share of the frame's pixels that changed, from 0 to 1. */
  changed: number;
  /** Where the changed pixels are, or `null` when none did. */
  box: MotionBox | null;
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
}

export interface AutoZoomOptions {
  /** Less of the frame than this changing is noise, such as compression. */
  minChange?: number;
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
  /** How long zooming in and out takes, in seconds. */
  transition?: number;
  minZoom?: number;
  maxZoom?: number;
  /** How far apart, as a share of the frame, movement is a new place. */
  distance?: number;
}

const DEFAULTS: Required<AutoZoomOptions> = {
  minChange: 0.0001,
  maxChange: 0.3,
  gap: 0.8,
  minLength: 0.2,
  minHold: 1.2,
  transition: 0.6,
  minZoom: 1.5,
  maxZoom: 2.5,
  distance: 0.3,
};

interface Segment {
  start: number;
  end: number;
  box: MotionBox;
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
function zoomFor(box: MotionBox, options: Required<AutoZoomOptions>) {
  const fits = 1 / Math.max(box.width * 1.8, box.height * 1.8, 1e-3);
  return Math.round(clamp(fits, options.minZoom, options.maxZoom) * 10) / 10;
}

/**
 * The zooms for a recording, from how its sampled frames changed: one for
 * each stretch of movement in one place, in at its start and out after it,
 * never overlapping. Movement in many places at once, such as a scroll or a
 * new page, gets no zoom.
 */
export function planZooms(
  samples: readonly MotionSample[],
  given: AutoZoomOptions = {},
): PlannedZoom[] {
  const options = {...DEFAULTS, ...given};
  const segments: Segment[] = [];
  let current = null as Segment | null;

  for (const sample of [...samples].sort((a, b) => a.time - b.time)) {
    const big = sample.changed > options.maxChange;
    const moving =
      !big && sample.box !== null && sample.changed >= options.minChange;
    if (
      current &&
      (big ||
        (moving &&
          (sample.time - current.end > options.gap ||
            !near(current.box, sample.box!, options.distance))))
    ) {
      segments.push(current);
      current = null;
    }
    if (!moving) continue;
    const box = sample.box as MotionBox;
    const open: Segment | null = current;
    current = open
      ? {start: open.start, end: sample.time, box: union(open.box, box)}
      : {start: sample.time, end: sample.time, box};
  }
  if (current) segments.push(current);

  const zooms: PlannedZoom[] = [];
  let free = -Infinity;
  for (const segment of segments) {
    if (segment.end - segment.start < options.minLength) continue;
    // In just as the movement starts, but not before the last zoom is out.
    const time = Math.max(segment.start, free + options.transition);
    const hold = Math.max(segment.end - time, options.minHold);
    const focus = center(segment.box);
    const previous = zooms.at(-1);
    if (previous && time - (previous.time + previous.hold) < options.gap * 2) {
      // Too close to the zoom before to zoom out and back in: stay in, on
      // the middle of both, unless they are far apart.
      const together = {
        x: previous.focusX / 100,
        y: previous.focusY / 100,
      };
      if (
        Math.hypot(together.x - focus.x, together.y - focus.y) <=
        options.distance
      ) {
        previous.hold = segment.end - previous.time;
        previous.focusX = Math.round(((together.x + focus.x) / 2) * 100);
        previous.focusY = Math.round(((together.y + focus.y) / 2) * 100);
        previous.zoom = Math.min(previous.zoom, zoomFor(segment.box, options));
        free = previous.time + previous.hold + options.transition;
        continue;
      }
    }
    zooms.push({
      time,
      hold,
      focusX: Math.round(focus.x * 100),
      focusY: Math.round(focus.y * 100),
      zoom: zoomFor(segment.box, options),
    });
    free = time + hold + options.transition;
  }
  return zooms;
}
