import { COLORS } from './agents';

/** Someone else's cursor over the canvas, as a share of the video's width and height. */
export interface LiveCursor {
  id: string;
  name: string;
  x: number;
  y: number;
  /** The item they have selected. */
  item?: string;
}

/** Other people's cursors, and a way to send the person's own. */
export interface LiveCursors {
  others: LiveCursor[];
  /** Called as the person's cursor moves, with `null` once it leaves the canvas. */
  onMove: (at: { x: number; y: number; item?: string } | null) => void;
}

const hash = (text: string) =>
  [...text].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);

export const personColor = (id: string) => COLORS[hash(id) % COLORS.length];

export function CursorLayer({ cursors }: { cursors: LiveCursor[] }) {
  return cursors.map(cursor => {
    const color = personColor(cursor.id).hex;
    return (
      <div
        aria-label={`${cursor.name}'s cursor`}
        className="pointer-events-none absolute z-10 transition-[left,top] duration-100 ease-linear"
        key={cursor.id}
        style={{ left: `${cursor.x * 100}%`, top: `${cursor.y * 100}%` }}
      >
        <svg
          aria-hidden
          className="drop-shadow"
          fill={color}
          height="18"
          stroke="white"
          strokeWidth="1.5"
          viewBox="0 0 16 18"
          width="16"
        >
          <path d="M1 1l13 7.5-6 1.5-3 6.5z" />
        </svg>
        <span
          className="absolute top-4 left-3 whitespace-nowrap rounded-full px-2 py-0.5 font-medium text-[11px] text-white shadow"
          style={{ backgroundColor: color }}
        >
          {cursor.name}
        </span>
      </div>
    );
  });
}
