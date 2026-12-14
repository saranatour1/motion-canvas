/**
 * A resize handle, by the side of the item it sits on: `-1` for the left or
 * top, `1` for the right or bottom and `0` for the middle.
 */
export interface ResizeHandle {
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
}

/** The handles on an item's corners and the middles of its edges. */
export const RESIZE_HANDLES: ResizeHandle[] = [
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
];

/** An item's size and where it sits, as its node has them. */
export interface ItemBox {
  /** The item's width before its scale. */
  width: number;
  /** The item's height before its scale. */
  height: number;
  /** From the item's own coordinates to the canvas's pixels. */
  toCanvas: DOMMatrix;
  /** From the item's own coordinates to its scene's. */
  toScene: DOMMatrix;
}

/** Where a handle is, in the item's own coordinates. */
export function handlePoint(box: ItemBox, handle: ResizeHandle) {
  return { x: (handle.x * box.width) / 2, y: (handle.y * box.height) / 2 };
}

/**
 * How much wider and taller an item gets when a handle is dragged to a point,
 * given in the item's own coordinates, and where its center moves to so that
 * the opposite side stays put.
 *
 * @param keep - Whether the item keeps its proportions.
 */
export function resizeTo(
  box: ItemBox,
  handle: ResizeHandle,
  point: { x: number; y: number },
  keep: boolean,
) {
  const { width, height } = box;
  // The point that stays put: the opposite corner or edge.
  const anchor = { x: (-handle.x * width) / 2, y: (-handle.y * height) / 2 };
  const factor = { x: 1, y: 1 };
  if (handle.x !== 0 && width > 0) {
    factor.x = (handle.x * (point.x - anchor.x)) / width;
  }
  if (handle.y !== 0 && height > 0) {
    factor.y = (handle.y * (point.y - anchor.y)) / height;
  }

  if (keep) {
    let uniform: number;
    if (handle.x !== 0 && handle.y !== 0) {
      // Along the diagonal from the anchor to the dragged corner.
      const dx = point.x - anchor.x;
      const dy = point.y - anchor.y;
      const cx = handle.x * width;
      const cy = handle.y * height;
      const length = cx * cx + cy * cy;
      uniform = length > 0 ? (dx * cx + dy * cy) / length : 1;
    } else {
      uniform = handle.x !== 0 ? factor.x : factor.y;
    }
    factor.x = uniform;
    factor.y = uniform;
  }

  // An item never shrinks below one pixel or flips over.
  const least = {
    x: width > 0 ? 1 / width : 1,
    y: height > 0 ? 1 / height : 1,
  };
  if (keep) {
    const uniform = Math.max(factor.x, least.x, least.y);
    factor.x = uniform;
    factor.y = uniform;
  } else {
    factor.x = Math.max(factor.x, least.x);
    factor.y = Math.max(factor.y, least.y);
  }

  const center = {
    x: handle.x === 0 ? 0 : anchor.x + (handle.x * width * factor.x) / 2,
    y: handle.y === 0 ? 0 : anchor.y + (handle.y * height * factor.y) / 2,
  };
  return { factor, center };
}

/** The cursor for dragging a handle, by which way it points on screen. */
export function resizeCursor(angle: number) {
  const cursors = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
  const step = Math.round((angle / Math.PI) * 4);
  return cursors[((step % 4) + 4) % 4];
}
