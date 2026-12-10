import {levelAt, levelsBefore} from './levels';

// The shape the sound visualizer item draws: an SVG path of bars, a wave or
// a ring of bars, sized by how loud the sound is around a time.

export type VisualizerStyle = 'bars' | 'wave' | 'ring';

export interface VisualizerShape {
  style: VisualizerStyle;
  width: number;
  height: number;
  /** How many bars, or points of the wave. */
  count: number;
  /** How many seconds of sound the bars show, up to now. */
  span: number;
  /** How tall a silent bar stays, in pixels. */
  floor: number;
}

const fixed = (value: number) => Math.round(value * 10) / 10;

/** The visualizer's SVG path data for a sound at a time of its file. */
export function visualizerPath(
  src: string,
  time: number,
  shape: VisualizerShape,
): string {
  const count = Math.max(2, Math.min(256, Math.round(shape.count)));
  const levels = levelsBefore(src, time, count, Math.max(0.05, shape.span));
  const {width, height, floor} = shape;
  if (shape.style === 'ring') {
    // Bars around a circle that swells with the sound now.
    const radius =
      (Math.min(width, height) / 4) * (1 + 0.15 * levelAt(src, time));
    const reach = Math.min(width, height) / 2 - radius;
    const thickness = (Math.PI * 2 * radius) / count / 2;
    return levels
      .map((level, index) => {
        const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
        const length = floor + level * Math.max(0, reach - floor);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const across = [(-sin * thickness) / 2, (cos * thickness) / 2];
        const inner = [cos * radius, sin * radius];
        const outer = [cos * (radius + length), sin * (radius + length)];
        return (
          `M${fixed(inner[0] - across[0])} ${fixed(inner[1] - across[1])}` +
          `L${fixed(outer[0] - across[0])} ${fixed(outer[1] - across[1])}` +
          `L${fixed(outer[0] + across[0])} ${fixed(outer[1] + across[1])}` +
          `L${fixed(inner[0] + across[0])} ${fixed(inner[1] + across[1])}Z`
        );
      })
      .join('');
  }
  const step = width / count;
  const left = -width / 2;
  if (shape.style === 'wave') {
    // A band, as thick as the sound is loud, mirrored around the middle.
    const half = levels.map(level => (floor + level * (height - floor)) / 2);
    const top = half.map(
      (size, index) => `${fixed(left + (index + 0.5) * step)} ${fixed(-size)}`,
    );
    const bottom = half
      .map(
        (size, index) => `${fixed(left + (index + 0.5) * step)} ${fixed(size)}`,
      )
      .reverse();
    return `M${top.join('L')}L${bottom.join('L')}Z`;
  }
  const bar = step * 0.7;
  return levels
    .map((level, index) => {
      const size = floor + level * (height - floor);
      const x = left + index * step + (step - bar) / 2;
      return `M${fixed(x)} ${fixed(-size / 2)}h${fixed(bar)}v${fixed(size)}h${fixed(-bar)}Z`;
    })
    .join('');
}
