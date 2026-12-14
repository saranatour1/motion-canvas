export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

const STEP = 40;
const GAP = 24;

const overlaps = (a: Area, b: Area) =>
  Math.abs(a.x - b.x) * 2 < a.width + b.width + GAP * 2 &&
  Math.abs(a.y - b.y) * 2 < a.height + b.height + GAP * 2;

export function freeSpot(
  taken: Area[],
  size: { width: number; height: number },
  frame: { width: number; height: number },
  start = { x: 0, y: 0 },
): { x: number; y: number } | null {
  const reachX = Math.max((frame.width - size.width) / 2 - GAP, 0);
  const reachY = Math.max((frame.height - size.height) / 2 - GAP, 0);
  const candidates: { x: number; y: number }[] = [];
  for (let x = -reachX; x <= reachX; x += STEP) {
    for (let y = -reachY; y <= reachY; y += STEP) {
      candidates.push({ x: Math.round(x), y: Math.round(y) });
    }
  }
  candidates.push({
    x: Math.min(Math.max(start.x, -reachX), reachX),
    y: Math.min(Math.max(start.y, -reachY), reachY),
  });
  candidates.sort(
    (a, b) =>
      Math.hypot(a.x - start.x, a.y - start.y) -
      Math.hypot(b.x - start.x, b.y - start.y),
  );
  return (
    candidates.find(spot =>
      taken.every(area => !overlaps(area, { ...spot, ...size })),
    ) ?? null
  );
}
