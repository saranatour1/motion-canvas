import type {ItemBounds, ItemContext, ItemValues} from './types';

type Point = [number, number];

/** How many points a curve or a path bent by a formula is drawn with. */
const SAMPLES = 64;

/**
 * A math formula of `t`, which runs from 0 at the start of a path to 1 at its
 * end. It may use `len` (the path's length in pixels), `pi`, `e`, the usual
 * operators including `^` and `%`, and the functions in {@link FUNCTIONS}.
 */
export type Formula = (variables: Record<string, number>) => number;

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  abs: Math.abs,
  sqrt: Math.sqrt,
  exp: Math.exp,
  log: Math.log,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
};

const CONSTANTS: Record<string, number> = {pi: Math.PI, e: Math.E};

const formulas = new Map<string, Formula | null>();

/**
 * Turns a formula into a function, or `null` when it can't be read. Only
 * numbers, the variables, the constants and the functions above are allowed,
 * so a formula can't run any other code.
 */
export function compileFormula(source: string): Formula | null {
  const cached = formulas.get(source);
  if (cached !== undefined) return cached;
  let compiled: Formula | null;
  try {
    compiled = parse(source);
  } catch {
    compiled = null;
  }
  formulas.set(source, compiled);
  return compiled;
}

function parse(source: string): Formula {
  const tokens = source.match(/\d*\.?\d+(?:e[+-]?\d+)?|[a-z_]\w*|\S/gi) ?? [];
  let position = 0;
  const peek = () => tokens[position];
  const take = (expected?: string) => {
    const token = tokens[position++];
    if (token === undefined || (expected && token !== expected)) {
      throw new Error(`Expected ${expected ?? 'more'} in the formula.`);
    }
    return token;
  };

  // sum := product (('+' | '-') product)*
  const sum = (): Formula => {
    let left = product();
    while (peek() === '+' || peek() === '-') {
      const operator = take();
      const right = product();
      const previous = left;
      left =
        operator === '+'
          ? v => previous(v) + right(v)
          : v => previous(v) - right(v);
    }
    return left;
  };
  // product := unary (('*' | '/' | '%') unary)*
  const product = (): Formula => {
    let left = unary();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const operator = take();
      const right = unary();
      const previous = left;
      left =
        operator === '*'
          ? v => previous(v) * right(v)
          : operator === '/'
            ? v => previous(v) / right(v)
            : v => previous(v) % right(v);
    }
    return left;
  };
  // unary := '-' unary | power
  const unary = (): Formula => {
    if (peek() === '-') {
      take();
      const inner = unary();
      return v => -inner(v);
    }
    if (peek() === '+') {
      take();
      return unary();
    }
    return power();
  };
  // power := atom ('^' unary)?
  const power = (): Formula => {
    const base = atom();
    if (peek() !== '^') return base;
    take();
    const exponent = unary();
    return v => base(v) ** exponent(v);
  };
  const atom = (): Formula => {
    const token = take();
    if (token === '(') {
      const inner = sum();
      take(')');
      return inner;
    }
    if (/^\d|^\./.test(token)) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw new Error('Bad number.');
      return () => value;
    }
    const name = token.toLowerCase();
    if (Object.hasOwn(FUNCTIONS, name) && peek() === '(') {
      take('(');
      const args: Formula[] = [];
      if (peek() !== ')') {
        args.push(sum());
        while (peek() === ',') {
          take(',');
          args.push(sum());
        }
      }
      take(')');
      const fn = FUNCTIONS[name];
      return v => fn(...args.map(arg => arg(v)));
    }
    if (Object.hasOwn(CONSTANTS, name)) {
      const value = CONSTANTS[name];
      return () => value;
    }
    if (/^[a-z_]\w*$/.test(name)) {
      return v => {
        if (!Object.hasOwn(v, name)) throw new Error(`Unknown name ${name}.`);
        return v[name];
      };
    }
    throw new Error(`Unexpected ${token} in the formula.`);
  };

  if (tokens.length === 0) throw new Error('The formula is empty.');
  const formula = sum();
  if (position < tokens.length) throw new Error('Unexpected end of formula.');
  // Check the names now, so a formula that only fails later is refused here.
  formula({t: 0, len: 1});
  return formula;
}

/**
 * How far from an item's center its edge is, in a direction of unit length.
 * Items without bounds are treated as points.
 */
function edgeDistance(bounds: ItemBounds | null, dx: number, dy: number) {
  if (!bounds) return 0;
  const halfWidth = bounds.width / 2;
  const halfHeight = bounds.height / 2;
  if (bounds.round) {
    // An ellipse.
    const denominator = Math.hypot(dx * halfHeight, dy * halfWidth);
    return denominator === 0 ? 0 : (halfWidth * halfHeight) / denominator;
  }
  const alongX = dx === 0 ? Infinity : halfWidth / Math.abs(dx);
  const alongY = dy === 0 ? Infinity : halfHeight / Math.abs(dy);
  const distance = Math.min(alongX, alongY);
  return Number.isFinite(distance) ? distance : 0;
}

interface End {
  x: number;
  y: number;
  bounds: ItemBounds | null;
}

function endOf(id: unknown, context: ItemContext | undefined): End | null {
  if (typeof id !== 'string' || !id || !context) return null;
  const other = context.item(id);
  if (!other) return null;
  const scale = Math.abs(Number(other.values.scale ?? 1));
  const bounds = other.type.bounds?.(other.values) ?? null;
  return {
    x: Number(other.values.x ?? 0),
    y: Number(other.values.y ?? 0),
    bounds: bounds && {
      ...bounds,
      width: bounds.width * scale,
      height: bounds.height * scale,
    },
  };
}

function cubic(p0: Point, p1: Point, p2: Point, p3: Point): Point[] {
  const points: Point[] = [];
  for (let index = 0; index <= SAMPLES; index++) {
    const t = index / SAMPLES;
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    points.push([
      a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
    ]);
  }
  return points;
}

function lengthOf(points: Point[]) {
  let total = 0;
  for (let index = 1; index < points.length; index++) {
    total += Math.hypot(
      points[index][0] - points[index - 1][0],
      points[index][1] - points[index - 1][1],
    );
  }
  return total;
}

/** Points spread evenly along a path, so a formula bends it evenly. */
function resample(points: Point[], count: number): Point[] {
  const total = lengthOf(points);
  if (total === 0) return points;
  const result: Point[] = [points[0]];
  let segment = 1;
  let walked = 0;
  for (let index = 1; index < count; index++) {
    const target = (total * index) / count;
    while (segment < points.length - 1) {
      const step = Math.hypot(
        points[segment][0] - points[segment - 1][0],
        points[segment][1] - points[segment - 1][1],
      );
      if (walked + step >= target) break;
      walked += step;
      segment++;
    }
    const [ax, ay] = points[segment - 1];
    const [bx, by] = points[segment];
    const step = Math.hypot(bx - ax, by - ay);
    const ratio = step === 0 ? 0 : (target - walked) / step;
    result.push([ax + (bx - ax) * ratio, ay + (by - ay) * ratio]);
  }
  result.push(points[points.length - 1]);
  return result;
}

/** Moves every point sideways by the formula's value there. */
function bend(points: Point[], formula: Formula): Point[] {
  const even = resample(points, SAMPLES);
  const len = lengthOf(even);
  return even.map(([x, y], index) => {
    const before = even[Math.max(0, index - 1)];
    const after = even[Math.min(even.length - 1, index + 1)];
    const dx = after[0] - before[0];
    const dy = after[1] - before[1];
    const size = Math.hypot(dx, dy) || 1;
    const offset = formula({t: index / (even.length - 1), len});
    const amount = Number.isFinite(offset) ? offset : 0;
    // A positive value moves the point to the left of the direction of
    // travel, which is up for a path going right.
    return [x + (dy / size) * amount, y - (dx / size) * amount];
  });
}

/** The path of a connector, in scene coordinates. */
export interface ConnectorPath {
  points: Point[];
  /** False while the items touch, so there's no room for a line. */
  visible: boolean;
}

/**
 * The path of a connector between two items, or `null` while it isn't
 * connected at both ends.
 */
export function connectorPath(
  values: ItemValues,
  context: ItemContext | undefined,
): ConnectorPath | null {
  const from = endOf(values.from, context);
  const to = endOf(values.to, context);
  if (!from || !to) return null;
  // Kept while hidden, so the connector shows again once the items part.
  const hidden: ConnectorPath = {
    points: [
      [from.x, from.y],
      [from.x + 1, from.y],
    ],
    visible: false,
  };

  const startGap = Number(values.startGap ?? 0);
  const endGap = Number(values.endGap ?? 0);
  const amount = Number(values.bend ?? 0);
  const turn = Number(values.turn ?? 0.5);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return hidden;
  const ux = dx / distance;
  const uy = dy / distance;

  let points: Point[];
  if (values.path === 'elbow') {
    // Leave and arrive along the axis the items are furthest apart on.
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    const sx = horizontal ? Math.sign(dx) || 1 : 0;
    const sy = horizontal ? 0 : Math.sign(dy) || 1;
    const start: Point = [
      from.x + sx * (edgeDistance(from.bounds, sx, sy) + startGap),
      from.y + sy * (edgeDistance(from.bounds, sx, sy) + startGap),
    ];
    const end: Point = [
      to.x - sx * (edgeDistance(to.bounds, -sx, -sy) + endGap),
      to.y - sy * (edgeDistance(to.bounds, -sx, -sy) + endGap),
    ];
    if (horizontal) {
      const middle = start[0] + (end[0] - start[0]) * turn;
      points = [start, [middle, start[1]], [middle, end[1]], end];
    } else {
      const middle = start[1] + (end[1] - start[1]) * turn;
      points = [start, [start[0], middle], [end[0], middle], end];
    }
  } else {
    const startOffset = edgeDistance(from.bounds, ux, uy) + startGap;
    const endOffset = edgeDistance(to.bounds, -ux, -uy) + endGap;
    if (startOffset + endOffset >= distance) return hidden;
    const start: Point = [from.x + ux * startOffset, from.y + uy * startOffset];
    const end: Point = [to.x - ux * endOffset, to.y - uy * endOffset];
    if (values.path === 'curved') {
      // The bend pushes both control points to the left of the direction of
      // travel, as the formula does; the handles move each one on its own.
      const nx = uy * amount;
      const ny = -ux * amount;
      const ex = end[0] - start[0];
      const ey = end[1] - start[1];
      points = cubic(
        start,
        [
          start[0] + ex / 3 + nx + Number(values.control1X ?? 0),
          start[1] + ey / 3 + ny + Number(values.control1Y ?? 0),
        ],
        [
          start[0] + (2 * ex) / 3 + nx + Number(values.control2X ?? 0),
          start[1] + (2 * ey) / 3 + ny + Number(values.control2Y ?? 0),
        ],
        end,
      );
    } else {
      points = [start, end];
    }
  }

  const source = String(values.formula ?? '').trim();
  const formula = source ? compileFormula(source) : null;
  return {points: formula ? bend(points, formula) : points, visible: true};
}
