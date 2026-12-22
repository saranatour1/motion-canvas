import { attributeOf } from './codeEdits';
import type { CodeElement, CodeValue } from './sceneRunner';

type Props = Record<string, CodeValue>;

const COLORS = new Set(['fill', 'stroke', 'shadowColor', 'background']);

const NODE: Props = { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 };

const SHAPE: Props = {
  fill: '#ffffff',
  stroke: '#ffffff',
  lineWidth: 4,
  shadowColor: '#000000',
  shadowBlur: 0,
};

const BOX: Props = { width: 200, height: 200 };

const CURVE: Props = { stroke: '#ffffff', lineWidth: 8, start: 0, end: 1 };

const TAGS: Record<string, Props> = {
  Node: NODE,
  Layout: { ...NODE, ...BOX, gap: 0, padding: 0 },
  Rect: { ...NODE, ...BOX, ...SHAPE, radius: 16 },
  Circle: { ...NODE, size: 200, ...SHAPE, startAngle: 0, endAngle: 360 },
  Polygon: { ...NODE, size: 200, ...SHAPE, sides: 6 },
  Txt: {
    ...NODE,
    ...SHAPE,
    text: 'Text',
    fontSize: 48,
    fontFamily: 'Roboto',
    fontWeight: 400,
    letterSpacing: 0,
  },
  Line: { ...NODE, ...CURVE, radius: 0 },
  Spline: { ...NODE, ...CURVE, smoothness: 0.4 },
  Ray: { ...NODE, ...CURVE },
  Path: { ...NODE, ...SHAPE, start: 0, end: 1 },
  Img: { ...NODE, ...BOX, radius: 0 },
  Video: { ...NODE, ...BOX, radius: 0 },
  Grid: { ...NODE, ...BOX, stroke: '#ffffff', lineWidth: 2, spacing: 80 },
};

export function isColorProp(name: string) {
  return COLORS.has(name);
}

export function addableProps(element: CodeElement): [string, CodeValue][] {
  const sized = attributeOf(element, 'size');
  const boxed = attributeOf(element, 'width') || attributeOf(element, 'height');
  return Object.entries(TAGS[element.tag] ?? NODE).filter(
    ([name]) =>
      !attributeOf(element, name) &&
      !(sized && (name === 'width' || name === 'height')) &&
      !(boxed && name === 'size') &&
      !(attributeOf(element, 'position') && (name === 'x' || name === 'y')),
  );
}
