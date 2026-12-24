import {
  ArrowIcon,
  CaptionsIcon,
  CommentIcon,
  NotesIcon,
  ReviewIcon,
  CircleIcon,
  CodeIcon,
  ConnectorIcon,
  CurveIcon,
  GridIcon,
  HtmlIcon,
  ImageIcon,
  SceneCodeIcon,
  LabeledShapeIcon,
  MathIcon,
  PolygonIcon,
  RectangleIcon,
  SoundIcon,
  VisualizerIcon,
  TextIcon,
  VideoIcon,
  BackdropIcon,
  PointerIcon,
  SketchIcon,
} from '../components/editor/icons';
import { toFontFamily } from '../fonts/fontFamily';
import { captionAt, parseCues } from './captions';
import {
  codeHighlighter,
  codeLanguages,
  codeThemes,
  highlightedLines,
  isHighlighted,
} from './codeHighlight';
import { connectorPath } from './connector';
import {
  isBoxed,
  pointerBounds,
  pointerLookOptions,
  pointerPath,
  resizeSketch,
  sketchBounds,
  sketchPoints,
  sketchShapeOptions,
} from './sketch';
import { fillVariables, htmlItemCss, parseVariables } from './html';
import {
  fileTime,
  soundDefaults,
  soundFields,
  speedField,
  speedOf,
} from './sound';
import { type VisualizerStyle, visualizerPath } from '../sound/visualizer';
import { type CropShares, zoomDefaults, zoomFields, zoomedCrop } from './zoom';
import type { ItemBounds, ItemField, ItemType, ItemValues } from './types';
import { SCRIPT_PART_TYPE, SCRIPT_TYPE } from './script';
import { SCENE_CODE_STARTER } from './sceneCode';

const transform: ItemField[] = [
  { key: 'x', label: 'X', type: 'number', step: 1, group: 'Transform' },
  { key: 'y', label: 'Y', type: 'number', step: 1, group: 'Transform' },
  {
    key: 'rotation',
    label: 'Rotation',
    type: 'number',
    step: 1,
    group: 'Transform',
  },
  {
    key: 'scale',
    label: 'Scale',
    type: 'number',
    min: 0,
    step: 0.1,
    group: 'Transform',
  },
  {
    key: 'opacity',
    label: 'Opacity',
    type: 'number',
    min: 0,
    max: 1,
    step: 0.05,
    group: 'Transform',
  },
];

const transformDefaults: ItemValues = {
  x: 0,
  y: 0,
  rotation: 0,
  scale: 1,
  opacity: 1,
};

const fill: ItemField = {
  key: 'fill',
  label: 'Fill',
  type: 'color',
  group: 'Appearance',
};

const stroke: ItemField[] = [
  { key: 'stroke', label: 'Stroke', type: 'color', group: 'Appearance' },
  {
    key: 'lineWidth',
    label: 'Stroke width',
    type: 'number',
    min: 0,
    step: 1,
    group: 'Appearance',
  },
];

const size = (key: string, label: string): ItemField => ({
  key,
  label,
  type: 'number',
  min: 0,
  step: 1,
  group: 'Size',
});

/** The sides a picture can be cropped from. */
const CROP_SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const;

/** How much of each side of an image or a video is cut off, in percent. */
const cropFields: ItemField[] = CROP_SIDES.map(side => ({
  key: `crop${side}`,
  label: `${side} (%)`,
  type: 'number',
  min: 0,
  max: 100,
  step: 1,
  group: 'Crop',
}));

const cropDefaults: ItemValues = {
  cropTop: 0,
  cropRight: 0,
  cropBottom: 0,
  cropLeft: 0,
};

/** The crop props of a node, as shares from 0 to 1. */
const cropProps = (values: ItemValues) =>
  Object.fromEntries(
    CROP_SIDES.map(side => [
      `crop${side}`,
      Math.min(Math.max(Number(values[`crop${side}`] ?? 0) || 0, 0), 100) / 100,
    ]),
  ) as unknown as CropShares;

/** A rough size for a block of text, since its real size isn't known. */
const textBounds = (text: unknown, fontSize: unknown, widthPerChar: number) => {
  const lines = String(text ?? '').split('\n');
  const size = Number(fontSize ?? 0);
  return {
    width: Math.max(...lines.map(line => line.length)) * size * widthPerChar,
    height: lines.length * size * 1.25,
  };
};

const box = (width: unknown, height: unknown): ItemBounds => ({
  width: Number(width ?? 0),
  height: Number(height ?? 0),
});

const round = (size: unknown): ItemBounds => ({
  ...box(size, size),
  round: true,
});

/** A size after resizing, in whole pixels and never below one. */
const scaled = (value: unknown, factor: number) =>
  Math.max(1, Math.round(Number(value ?? 0) * factor));

/** Resizes by changing one field, keeping the item's proportions. */
const resizeBy = (key: string) => ({
  keepsProportions: true,
  resize: (values: ItemValues, factor: { x: number }) => ({
    [key]: scaled(values[key], factor.x),
  }),
});

/** Resizes by changing the width and the height on their own. */
const resizeBox = (values: ItemValues, factor: { x: number; y: number }) => ({
  width: scaled(values.width, factor.x),
  height: scaled(values.height, factor.y),
});

const shapeProps = (values: ItemValues) => ({
  fill: values.fill,
  stroke: values.stroke,
  lineWidth: Number(values.lineWidth ?? 0),
});

/** The outlines a labeled shape can have. */
const figureOptions = [
  { value: 'rectangle', label: 'Rectangle' },
  { value: 'ellipse', label: 'Ellipse' },
  { value: 'diamond', label: 'Diamond' },
];

/** The items the editor offers when it isn't given its own list. */
export const defaultItemTypes: ItemType[] = [
  {
    type: 'rect',
    label: 'Rectangle',
    icon: RectangleIcon,
    node: 'Rect',
    fields: [
      ...transform,
      size('width', 'Width'),
      size('height', 'Height'),
      size('radius', 'Corner radius'),
      fill,
      ...stroke,
    ],
    defaults: {
      ...transformDefaults,
      width: 320,
      height: 200,
      radius: 24,
      fill: '#68abdf',
      stroke: '#ffffff',
      lineWidth: 0,
    },
    bounds: values => box(values.width, values.height),
    resize: resizeBox,
    toProps: values => ({
      ...shapeProps(values),
      width: Number(values.width),
      height: Number(values.height),
      radius: Number(values.radius),
    }),
  },
  {
    type: 'circle',
    label: 'Circle',
    icon: CircleIcon,
    node: 'Circle',
    fields: [...transform, size('size', 'Diameter'), fill, ...stroke],
    defaults: {
      ...transformDefaults,
      size: 200,
      fill: '#e6a700',
      stroke: '#ffffff',
      lineWidth: 0,
    },
    bounds: values => round(values.size),
    ...resizeBy('size'),
    toProps: values => ({ ...shapeProps(values), size: Number(values.size) }),
  },
  {
    type: 'polygon',
    label: 'Polygon',
    icon: PolygonIcon,
    node: 'Polygon',
    fields: [
      ...transform,
      {
        key: 'sides',
        label: 'Sides',
        type: 'number',
        min: 3,
        max: 32,
        step: 1,
        group: 'Size',
      },
      size('size', 'Size'),
      fill,
      ...stroke,
    ],
    defaults: {
      ...transformDefaults,
      sides: 6,
      size: 220,
      fill: '#99c47a',
      stroke: '#ffffff',
      lineWidth: 0,
    },
    bounds: values => round(values.size),
    ...resizeBy('size'),
    toProps: values => ({
      ...shapeProps(values),
      sides: Math.max(3, Math.round(Number(values.sides))),
      size: Number(values.size),
    }),
  },
  {
    type: 'shape',
    label: 'Labeled shape',
    icon: LabeledShapeIcon,
    // A box, an ellipse or a diamond with text in it, as diagrams are made
    // of. The node library has to have a `DiagramShape`.
    node: 'DiagramShape',
    fields: [
      ...transform,
      {
        key: 'label',
        label: 'Text',
        type: 'text',
        multiline: true,
        group: 'Text',
      },
      {
        key: 'fontSize',
        label: 'Font size',
        type: 'number',
        min: 1,
        step: 1,
        group: 'Text',
      },
      { key: 'fontFamily', label: 'Font', type: 'font', group: 'Text' },
      {
        key: 'fontWeight',
        label: 'Weight',
        type: 'select',
        group: 'Text',
        options: [
          { value: '400', label: 'Regular' },
          { value: '500', label: 'Medium' },
          { value: '700', label: 'Bold' },
        ],
      },
      { key: 'labelFill', label: 'Text color', type: 'color', group: 'Text' },
      {
        key: 'figure',
        label: 'Shape',
        type: 'select',
        group: 'Size',
        options: figureOptions,
      },
      size('width', 'Width'),
      size('height', 'Height'),
      {
        ...size('radius', 'Corner radius'),
        shown: values => (values.figure ?? 'rectangle') === 'rectangle',
      },
      fill,
      ...stroke,
    ],
    defaults: {
      ...transformDefaults,
      label: 'Step',
      fontSize: 40,
      fontFamily: 'system-ui, sans-serif',
      fontWeight: '500',
      labelFill: '#ffffff',
      figure: 'rectangle',
      width: 280,
      height: 140,
      radius: 20,
      fill: '#2f6fb0',
      stroke: '#ffffff',
      lineWidth: 0,
    },
    bounds: values => ({
      ...box(values.width, values.height),
      round: values.figure === 'ellipse',
      diamond: values.figure === 'diamond',
    }),
    resize: resizeBox,
    toProps: values => ({
      ...shapeProps(values),
      width: Number(values.width),
      height: Number(values.height),
      radius: values.figure === 'rectangle' ? Number(values.radius) : 0,
      figure: String(values.figure),
      label: String(values.label ?? ''),
      labelFill: values.labelFill,
      fontSize: Number(values.fontSize),
      fontFamily: toFontFamily(String(values.fontFamily)),
      fontWeight: Number(values.fontWeight),
    }),
  },
  {
    type: 'text',
    label: 'Text',
    icon: TextIcon,
    node: 'TextBox',
    fields: [
      ...transform,
      {
        key: 'text',
        label: 'Text',
        type: 'text',
        multiline: true,
        group: 'Text',
      },
      {
        key: 'fontSize',
        label: 'Font size',
        type: 'number',
        min: 1,
        step: 1,
        group: 'Text',
      },
      { key: 'fontFamily', label: 'Font', type: 'font', group: 'Text' },
      {
        key: 'fontWeight',
        label: 'Weight',
        type: 'select',
        group: 'Text',
        options: [
          { value: '400', label: 'Regular' },
          { value: '500', label: 'Medium' },
          { value: '700', label: 'Bold' },
          { value: '900', label: 'Black' },
        ],
      },
      { key: 'italic', label: 'Italic', type: 'boolean', group: 'Text' },
      { ...fill, label: 'Color' },
      {
        key: 'textAlign',
        label: 'Align',
        type: 'select',
        group: 'Text',
        options: [
          { value: 'left', label: 'Left' },
          { value: 'center', label: 'Center' },
          { value: 'right', label: 'Right' },
        ],
      },
      {
        key: 'letterSpacing',
        label: 'Letter spacing',
        type: 'number',
        step: 0.5,
        group: 'Text',
      },
      { key: 'stroke', label: 'Outline', type: 'color', group: 'Outline' },
      {
        key: 'lineWidth',
        label: 'Outline width',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Outline',
      },
      { key: 'boxed', label: 'Box behind', type: 'boolean', group: 'Box' },
      {
        key: 'background',
        label: 'Box color',
        type: 'color',
        group: 'Box',
        shown: values => values.boxed === true,
      },
      {
        key: 'boxPadding',
        label: 'Padding',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Box',
        shown: values => values.boxed === true,
      },
      {
        key: 'boxRadius',
        label: 'Corner radius',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Box',
        shown: values => values.boxed === true,
      },
    ],
    defaults: {
      ...transformDefaults,
      text: 'Hello',
      fontSize: 72,
      fontFamily: 'system-ui, sans-serif',
      fontWeight: '700',
      italic: false,
      fill: '#ffffff',
      textAlign: 'left',
      letterSpacing: 0,
      stroke: '#000000',
      lineWidth: 0,
      boxed: false,
      background: '#facc15',
      boxPadding: 16,
      boxRadius: 8,
    },
    bounds: values => {
      const text = textBounds(values.text, values.fontSize, 0.55);
      const padding =
        values.boxed === true ? Number(values.boxPadding) || 0 : 0;
      return {
        width: text.width + padding * 2,
        height: text.height + padding * 2,
      };
    },
    ...resizeBy('fontSize'),
    toProps: values => ({
      text: String(values.text),
      fontSize: Number(values.fontSize),
      fontFamily: toFontFamily(String(values.fontFamily)),
      fontWeight: Number(values.fontWeight),
      fontStyle: values.italic === true ? 'italic' : 'normal',
      fill: values.fill,
      textAlign: String(values.textAlign ?? 'left'),
      letterSpacing: Number(values.letterSpacing ?? 0) || 0,
      stroke: String(values.stroke ?? '#000000'),
      lineWidth: Math.max(0, Number(values.lineWidth ?? 0) || 0),
      // The outline goes behind the letters, so it doesn't thin them.
      strokeFirst: true,
      background: values.boxed === true ? String(values.background ?? '') : '',
      boxPadding: Number(values.boxPadding ?? 16) || 0,
      boxRadius: Number(values.boxRadius ?? 8) || 0,
    }),
  },
  {
    type: 'image',
    label: 'Image',
    icon: ImageIcon,
    node: 'Img',
    fields: [
      ...cropFields,
      ...transform,
      {
        key: 'src',
        label: 'Image URL',
        type: 'text',
        placeholder: 'https://…',
        upload: 'image/*',
        group: 'Image',
      },
      size('width', 'Width'),
      size('radius', 'Corner radius'),
      ...zoomFields,
    ],
    defaults: {
      ...transformDefaults,
      src: '',
      // The file from before its background was removed.
      originalSrc: '',
      width: 400,
      radius: 0,
      ...cropDefaults,
      ...zoomDefaults,
    },
    bounds: values => box(values.width, values.width),
    ...resizeBy('width'),
    toProps: values =>
      values.src
        ? {
            src: String(values.src),
            width: Number(values.width),
            radius: Number(values.radius),
            ...zoomedCrop(cropProps(values), values),
          }
        : null,
  },
  {
    type: 'arrow',
    label: 'Arrow',
    icon: ArrowIcon,
    node: 'Line',
    fields: [
      ...transform,
      size('length', 'Length'),
      { key: 'stroke', label: 'Color', type: 'color', group: 'Appearance' },
      {
        key: 'lineWidth',
        label: 'Width',
        type: 'number',
        min: 1,
        step: 1,
        group: 'Appearance',
      },
      {
        key: 'endArrow',
        label: 'Arrow head',
        type: 'boolean',
        group: 'Appearance',
      },
    ],
    defaults: {
      ...transformDefaults,
      length: 300,
      stroke: '#ffffff',
      lineWidth: 8,
      endArrow: true,
    },
    bounds: values => box(values.length, values.lineWidth),
    toProps: values => {
      const half = Number(values.length) / 2;
      return {
        points: [
          [-half, 0],
          [half, 0],
        ],
        stroke: values.stroke,
        lineWidth: Number(values.lineWidth),
        endArrow: Boolean(values.endArrow),
        lineCap: 'round',
        arrowSize: Number(values.lineWidth) * 2.5,
      };
    },
  },
  {
    type: 'curve',
    label: 'Curve',
    icon: CurveIcon,
    node: 'CubicBezier',
    fields: [
      ...transform,
      size('length', 'Length'),
      { key: 'bend', label: 'Bend', type: 'number', step: 1, group: 'Size' },
      { key: 'stroke', label: 'Color', type: 'color', group: 'Appearance' },
      {
        key: 'lineWidth',
        label: 'Width',
        type: 'number',
        min: 1,
        step: 1,
        group: 'Appearance',
      },
      {
        key: 'end',
        label: 'Drawn',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.05,
        group: 'Appearance',
      },
      {
        key: 'endArrow',
        label: 'Arrow head',
        type: 'boolean',
        group: 'Appearance',
      },
    ],
    defaults: {
      ...transformDefaults,
      length: 400,
      bend: 200,
      stroke: '#ffffff',
      lineWidth: 8,
      end: 1,
      endArrow: false,
    },
    bounds: values => box(values.length, Math.abs(Number(values.bend))),
    toProps: values => {
      const half = Number(values.length) / 2;
      const bend = -Number(values.bend);
      return {
        p0: [-half, 0],
        p1: [-half / 2, bend],
        p2: [half / 2, bend],
        p3: [half, 0],
        stroke: values.stroke,
        lineWidth: Number(values.lineWidth),
        end: Number(values.end),
        endArrow: Boolean(values.endArrow),
        lineCap: 'round',
        arrowSize: Number(values.lineWidth) * 2.5,
      };
    },
  },
  {
    type: 'connector',
    label: 'Connector',
    icon: ConnectorIcon,
    node: 'Line',
    // It follows the items its ends are attached to, which may move on
    // their own.
    timed: true,
    fields: [
      { key: 'from', label: 'From', type: 'item', group: 'Connect' },
      { key: 'to', label: 'To', type: 'item', group: 'Connect' },
      // Where each end is drawn while it isn't attached to an item.
      {
        key: 'startX',
        shown: values => !values.from,
        label: 'Start X',
        type: 'number',
        step: 1,
        group: 'Connect',
      },
      {
        key: 'startY',
        shown: values => !values.from,
        label: 'Start Y',
        type: 'number',
        step: 1,
        group: 'Connect',
      },
      {
        key: 'endX',
        shown: values => !values.to,
        label: 'End X',
        type: 'number',
        step: 1,
        group: 'Connect',
      },
      {
        key: 'endY',
        shown: values => !values.to,
        label: 'End Y',
        type: 'number',
        step: 1,
        group: 'Connect',
      },
      {
        key: 'path',
        label: 'Path',
        type: 'select',
        group: 'Path',
        options: [
          { value: 'straight', label: 'Straight' },
          { value: 'curved', label: 'Curved' },
          { value: 'elbow', label: 'Elbow' },
        ],
      },
      { key: 'bend', label: 'Bend', type: 'number', step: 1, group: 'Path' },
      {
        key: 'turn',
        label: 'Elbow at',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.05,
        group: 'Path',
      },
      {
        key: 'startGap',
        label: 'Start gap',
        type: 'number',
        step: 1,
        group: 'Path',
      },
      {
        key: 'endGap',
        label: 'End gap',
        type: 'number',
        step: 1,
        group: 'Path',
      },
      {
        key: 'radius',
        label: 'Corner radius',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Path',
      },
      {
        key: 'control1X',
        label: 'Handle 1 X',
        type: 'number',
        step: 1,
        group: 'Fine-tune',
      },
      {
        key: 'control1Y',
        label: 'Handle 1 Y',
        type: 'number',
        step: 1,
        group: 'Fine-tune',
      },
      {
        key: 'control2X',
        label: 'Handle 2 X',
        type: 'number',
        step: 1,
        group: 'Fine-tune',
      },
      {
        key: 'control2Y',
        label: 'Handle 2 Y',
        type: 'number',
        step: 1,
        group: 'Fine-tune',
      },
      {
        key: 'formula',
        label: 'Offset formula',
        type: 'text',
        placeholder: 'sin(t * pi * 2) * 30',
        group: 'Fine-tune',
      },
      { key: 'stroke', label: 'Color', type: 'color', group: 'Appearance' },
      {
        key: 'lineWidth',
        label: 'Width',
        type: 'number',
        min: 1,
        step: 1,
        group: 'Appearance',
      },
      {
        key: 'lineStyle',
        label: 'Line',
        type: 'select',
        group: 'Appearance',
        options: [
          { value: 'solid', label: 'Solid' },
          { value: 'dashed', label: 'Dashed' },
          { value: 'dotted', label: 'Dotted' },
        ],
      },
      {
        key: 'startArrow',
        label: 'Start arrowhead',
        type: 'boolean',
        group: 'Appearance',
      },
      {
        key: 'endArrow',
        label: 'End arrowhead',
        type: 'boolean',
        group: 'Appearance',
      },
      {
        key: 'arrowSize',
        label: 'Arrowhead size',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Appearance',
      },
      {
        key: 'end',
        label: 'Drawn',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.05,
        group: 'Appearance',
      },
      {
        key: 'opacity',
        label: 'Opacity',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.05,
        group: 'Appearance',
      },
    ],
    defaults: {
      from: '',
      to: '',
      startX: -150,
      startY: 0,
      endX: 150,
      endY: 0,
      path: 'straight',
      bend: 80,
      turn: 0.5,
      startGap: 12,
      endGap: 12,
      radius: 24,
      control1X: 0,
      control1Y: 0,
      control2X: 0,
      control2Y: 0,
      formula: '',
      stroke: '#ffffff',
      lineWidth: 6,
      lineStyle: 'solid',
      startArrow: false,
      endArrow: true,
      arrowSize: 18,
      end: 1,
      opacity: 1,
    },
    toProps: (values, _time, context) => {
      const path = connectorPath(values, context);
      const width = Number(values.lineWidth);
      return {
        // The points are in scene coordinates, so the node stays at the
        // origin.
        x: 0,
        y: 0,
        rotation: 0,
        scale: 1,
        opacity: path.visible ? Number(values.opacity) : 0,
        points: path.points,
        stroke: values.stroke,
        lineWidth: width,
        lineDash:
          values.lineStyle === 'dashed'
            ? [width * 3, width * 2]
            : values.lineStyle === 'dotted'
              ? [0, width * 2]
              : [],
        lineCap: 'round',
        lineJoin: 'round',
        radius: values.path === 'elbow' ? Number(values.radius) : 0,
        startArrow: Boolean(values.startArrow),
        endArrow: Boolean(values.endArrow),
        arrowSize: Number(values.arrowSize),
        end: Number(values.end),
      };
    },
  },
  {
    type: 'sketch',
    label: 'Sketch',
    icon: SketchIcon,
    node: 'Line',
    fields: [
      ...transform,
      {
        key: 'shape',
        label: 'Shape',
        type: 'select',
        options: sketchShapeOptions,
        group: 'Sketch',
      },
      {
        key: 'points',
        label: 'Points',
        type: 'text',
        group: 'Sketch',
        shown: () => false,
      },
      { ...size('width', 'Width'), shown: values => isBoxed(values.shape) },
      { ...size('height', 'Height'), shown: values => isBoxed(values.shape) },
      { key: 'stroke', label: 'Color', type: 'color', group: 'Sketch' },
      {
        key: 'lineWidth',
        label: 'Width',
        type: 'number',
        min: 1,
        step: 1,
        group: 'Sketch',
      },
      {
        key: 'roughness',
        label: 'Hand-drawn',
        type: 'number',
        min: 0,
        max: 3,
        step: 0.5,
        group: 'Sketch',
      },
      {
        key: 'seed',
        label: 'Variation',
        type: 'number',
        min: 1,
        step: 1,
        group: 'Sketch',
      },
      {
        key: 'end',
        label: 'Drawn',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.05,
        group: 'Sketch',
      },
      {
        key: 'start',
        label: 'Erased',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.05,
        group: 'Sketch',
      },
    ],
    defaults: {
      ...transformDefaults,
      shape: 'ellipse',
      points: '',
      width: 360,
      height: 220,
      stroke: '#ffffff',
      lineWidth: 8,
      roughness: 1,
      seed: 1,
      start: 0,
      end: 1,
    },
    bounds: sketchBounds,
    resize: resizeSketch,
    toProps: values => ({
      points: sketchPoints(values),
      stroke: values.stroke,
      lineWidth: Number(values.lineWidth),
      lineCap: 'round',
      lineJoin: 'round',
      start: Number(values.start ?? 0),
      end: Number(values.end ?? 1),
      endArrow: values.shape === 'arrow',
      arrowSize: Number(values.lineWidth) * 3,
    }),
  },
  {
    type: 'pointer',
    label: 'Pointer',
    icon: PointerIcon,
    node: 'Path',
    fields: [
      ...transform,
      {
        key: 'look',
        label: 'Look',
        type: 'select',
        options: pointerLookOptions,
        group: 'Pointer',
      },
      size('size', 'Size'),
      { key: 'fill', label: 'Fill', type: 'color', group: 'Pointer' },
      { key: 'stroke', label: 'Outline', type: 'color', group: 'Pointer' },
      {
        key: 'lineWidth',
        label: 'Outline width',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Pointer',
      },
    ],
    defaults: {
      ...transformDefaults,
      look: 'cursor',
      size: 48,
      fill: '#ffffff',
      stroke: '#111111',
      lineWidth: 3,
    },
    bounds: values => pointerBounds(values),
    ...resizeBy('size'),
    toProps: values => ({
      data: pointerPath(values),
      fill: values.fill,
      stroke: values.stroke,
      lineWidth: Number(values.lineWidth),
      lineJoin: 'round',
    }),
  },
  {
    type: 'code',
    label: 'Code block',
    icon: CodeIcon,
    node: 'Code',
    fields: [
      ...transform,
      {
        key: 'code',
        label: 'Code',
        type: 'text',
        multiline: true,
        code: true,
        group: 'Code block',
      },
      {
        key: 'fontSize',
        label: 'Font size',
        type: 'number',
        min: 1,
        step: 1,
        group: 'Code block',
      },
      {
        key: 'language',
        label: 'Language',
        type: 'select',
        options: codeLanguages,
        group: 'Code block',
      },
      {
        key: 'theme',
        label: 'Theme',
        type: 'select',
        options: codeThemes,
        group: 'Code block',
        shown: values => isHighlighted(values.language),
      },
      {
        key: 'fill',
        label: 'Color',
        type: 'color',
        group: 'Code block',
        shown: values => !isHighlighted(values.language),
      },
      {
        key: 'lines',
        label: 'Highlight lines',
        type: 'text',
        placeholder: '2-4, 7',
        group: 'Code block',
      },
    ],
    defaults: {
      ...transformDefaults,
      code: 'const answer = 42;',
      fontSize: 36,
      fill: '#ffffff',
      language: 'typescript',
      theme: 'github-dark',
      lines: '',
    },
    bounds: values => textBounds(values.code, values.fontSize, 0.6),
    ...resizeBy('fontSize'),
    // Shiki's colors load on first use. Meanwhile the code is drawn plain.
    loading: values =>
      isHighlighted(values.language)
        ? codeHighlighter(
            String(values.language),
            String(values.theme),
          ).pending()
        : null,
    toProps: values => {
      const highlighter = isHighlighted(values.language)
        ? codeHighlighter(String(values.language), String(values.theme))
        : null;
      // Once the load is done, or failed and the code stays plain.
      const ready =
        highlighter !== null &&
        highlighter.pending() === null &&
        highlighter.initialize();
      return {
        code: String(values.code),
        fontSize: Number(values.fontSize),
        fontFamily: 'monospace',
        highlighter: ready ? highlighter : null,
        fill: (ready && highlighter.foreground()) || values.fill,
        // The lines not listed are dimmed, as the Code node dims what isn't
        // selected.
        selection: highlightedLines(values.lines),
      };
    },
  },
  {
    type: 'latex',
    label: 'Math (LaTeX)',
    icon: MathIcon,
    node: 'Latex',
    fields: [
      ...transform,
      {
        key: 'tex',
        label: 'LaTeX',
        type: 'text',
        multiline: true,
        placeholder: 'e^{i\\pi} + 1 = 0',
        group: 'Formula',
      },
      { key: 'fill', label: 'Color', type: 'color', group: 'Formula' },
      size('height', 'Height'),
    ],
    defaults: {
      ...transformDefaults,
      tex: 'e^{i\\pi} + 1 = 0',
      fill: '#ffffff',
      height: 120,
    },
    bounds: values => {
      const shown = String(values.tex)
        .replace(/\\[a-z]+/gi, 'x')
        .replace(/[{}^_]/g, '');
      const height = Number(values.height);
      return box(Math.max(shown.length * 0.45, 1.5) * height, height);
    },
    ...resizeBy('height'),
    toProps: values =>
      String(values.tex).trim()
        ? {
            tex: String(values.tex),
            fill: values.fill,
            height: Number(values.height),
          }
        : null,
  },
  {
    type: 'grid',
    label: 'Grid',
    icon: GridIcon,
    node: 'Grid',
    fields: [
      ...transform,
      size('width', 'Width'),
      size('height', 'Height'),
      size('spacing', 'Spacing'),
      ...stroke,
    ],
    defaults: {
      ...transformDefaults,
      width: 800,
      height: 600,
      spacing: 80,
      stroke: '#666666',
      lineWidth: 2,
    },
    bounds: values => box(values.width, values.height),
    resize: resizeBox,
    toProps: values => ({
      width: Number(values.width),
      height: Number(values.height),
      spacing: Math.max(1, Number(values.spacing)),
      stroke: values.stroke,
      lineWidth: Number(values.lineWidth),
    }),
  },
  {
    type: 'video',
    label: 'Video',
    icon: VideoIcon,
    node: 'Video',
    timed: true,
    fields: [
      ...cropFields,
      ...transform,
      {
        key: 'src',
        label: 'Video URL',
        type: 'text',
        placeholder: 'https://…',
        upload: 'video/*',
        group: 'Video',
      },
      size('width', 'Width'),
      size('radius', 'Corner radius'),
      {
        key: 'start',
        label: 'Start at (s)',
        type: 'number',
        min: 0,
        step: 0.1,
        group: 'Video',
      },
      { key: 'loop', label: 'Loop', type: 'boolean', group: 'Video' },
      { ...speedField, group: 'Video' },
      ...zoomFields,
      ...soundFields,
    ],
    defaults: {
      ...transformDefaults,
      src: '',
      // The file from before its background was removed.
      originalSrc: '',
      cuts: '',
      width: 640,
      radius: 0,
      start: 0,
      loop: false,
      speed: 1,
      ...cropDefaults,
      ...zoomDefaults,
      ...soundDefaults,
    },
    // A 16:9 picture, shaped by what the crop and the zoom leave of it.
    bounds: values => {
      const shown = zoomedCrop(cropProps(values), values);
      const width = Math.max(1 - shown.cropLeft - shown.cropRight, 0.01);
      const height = Math.max(1 - shown.cropTop - shown.cropBottom, 0.01);
      return box(
        values.width,
        (Number(values.width) * 9 * height) / (16 * width),
      );
    },
    ...resizeBy('width'),
    // Cutting off the start of the clip skips that part of the video.
    trimStart: (values, seconds) => ({
      ...values,
      start: Math.max(0, fileTime(values, seconds)),
    }),
    toProps: (values, time) =>
      values.src
        ? {
            src: String(values.src),
            width: Number(values.width),
            radius: Number(values.radius ?? 0),
            time: fileTime(values, time),
            playbackRate: speedOf(values),
            ...zoomedCrop(cropProps(values), values),
            loop: Boolean(values.loop),
            // While the preview plays, the video plays along and is only
            // seeked when it drifts, instead of being seeked on every frame,
            // which shows stale frames. Renders still seek exactly.
            playing: true,
            // The sound comes from the same element, at the volume the editor
            // sets for the player's mute and volume.
            muted: false,
          }
        : null,
  },
  {
    type: 'sceneCode',
    label: 'Scene code',
    icon: SceneCodeIcon,
    node: 'SceneCode',
    background: true,
    sandboxed: true,
    timed: true,
    fields: [
      {
        key: 'source',
        label: 'Code',
        type: 'text',
        multiline: true,
        code: true,
        typescript: true,
        group: 'Scene code',
      },
    ],
    defaults: { source: SCENE_CODE_STARTER },
    toProps: () => ({}),
  },
  {
    type: 'backdrop',
    label: 'Backdrop',
    icon: BackdropIcon,
    // Covers the whole scene, whatever its size: the wallpaper a screen
    // recording sits on.
    node: 'Backdrop',
    background: true,
    fields: [
      {
        key: 'look',
        label: 'Look',
        type: 'select',
        options: [
          { value: 'gradient', label: 'Gradient' },
          { value: 'color', label: 'Color' },
          { value: 'image', label: 'Image' },
        ],
        group: 'Backdrop',
      },
      {
        key: 'color',
        label: 'Color',
        type: 'color',
        group: 'Backdrop',
        shown: values => values.look !== 'image',
      },
      {
        key: 'color2',
        label: 'Second color',
        type: 'color',
        group: 'Backdrop',
        shown: values => values.look === 'gradient',
      },
      {
        key: 'angle',
        label: 'Angle',
        type: 'number',
        step: 1,
        group: 'Backdrop',
        shown: values => values.look === 'gradient',
      },
      {
        key: 'src',
        label: 'Image URL',
        type: 'text',
        placeholder: 'https://…',
        upload: 'image/*',
        group: 'Backdrop',
        shown: values => values.look === 'image',
      },
      {
        key: 'blur',
        label: 'Blur',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Backdrop',
        shown: values => values.look === 'image',
      },
      {
        key: 'opacity',
        label: 'Opacity',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.05,
        group: 'Backdrop',
      },
    ],
    defaults: {
      look: 'gradient',
      color: '#c7d2fe',
      color2: '#fbcfe8',
      angle: 135,
      src: '',
      blur: 0,
      opacity: 1,
    },
    toProps: values => {
      const look = String(values.look ?? 'gradient');
      const src = look === 'image' ? String(values.src ?? '') : '';
      return {
        look,
        color: String(values.color ?? '#c7d2fe'),
        color2: String(values.color2 ?? '#fbcfe8'),
        angle: Number(values.angle ?? 135),
        blur: Number(values.blur ?? 0),
        // Only an image backdrop waits for its picture to load.
        ...(src ? { src } : {}),
      };
    },
  },
  {
    type: 'audio',
    label: 'Audio',
    icon: SoundIcon,
    // Nothing is drawn: the sound plays from the preview's own audio element,
    // and is mixed into exports.
    node: 'Audio',
    timed: true,
    fields: [
      {
        key: 'src',
        label: 'Audio URL',
        type: 'text',
        placeholder: 'https://…',
        upload: 'audio/*',
        group: 'Audio',
      },
      {
        key: 'start',
        label: 'Start at (s)',
        type: 'number',
        min: 0,
        step: 0.1,
        group: 'Audio',
      },
      { key: 'loop', label: 'Loop', type: 'boolean', group: 'Audio' },
      { ...speedField, group: 'Audio' },
      ...soundFields,
    ],
    defaults: {
      src: '',
      start: 0,
      loop: false,
      speed: 1,
      cuts: '',
      ...soundDefaults,
    },
    // Cutting off the start of the clip skips that part of the sound.
    trimStart: (values, seconds) => ({
      ...values,
      start: Math.max(0, fileTime(values, seconds)),
    }),
    toProps: () => null,
  },
  {
    type: 'captions',
    label: 'Captions',
    icon: CaptionsIcon,
    node: 'CaptionText',
    timed: true,
    fields: [
      ...transform,
      {
        key: 'fontSize',
        label: 'Font size',
        type: 'number',
        min: 1,
        step: 1,
        group: 'Captions',
      },
      { key: 'fontFamily', label: 'Font', type: 'font', group: 'Captions' },
      {
        key: 'fontWeight',
        label: 'Weight',
        type: 'select',
        group: 'Captions',
        options: [
          { value: '400', label: 'Regular' },
          { value: '500', label: 'Medium' },
          { value: '700', label: 'Bold' },
          { value: '900', label: 'Black' },
        ],
      },
      { key: 'fill', label: 'Color', type: 'color', group: 'Captions' },
      { key: 'stroke', label: 'Outline', type: 'color', group: 'Captions' },
      {
        key: 'maxWidth',
        label: 'Max width (0 for none)',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Captions',
      },
      {
        key: 'lineWidth',
        label: 'Outline width',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Captions',
      },
      {
        key: 'animation',
        label: 'Animation',
        type: 'select',
        group: 'Captions',
        options: [
          { value: 'none', label: 'None' },
          { value: 'fade', label: 'Fade in' },
          { value: 'pop', label: 'Pop in' },
        ],
      },
      {
        key: 'display',
        label: 'Show',
        type: 'select',
        group: 'Words',
        options: [
          { value: 'line', label: 'Whole line' },
          { value: 'words', label: 'A few words at a time' },
        ],
      },
      {
        key: 'wordsAtOnce',
        label: 'Words at once',
        type: 'number',
        min: 1,
        max: 12,
        step: 1,
        group: 'Words',
        shown: values => values.display === 'words',
      },
      {
        key: 'highlightWord',
        label: 'Highlight spoken word',
        type: 'boolean',
        group: 'Words',
      },
      {
        key: 'highlightFill',
        label: 'Highlight color',
        type: 'color',
        group: 'Words',
        shown: values => values.highlightWord === true,
      },
    ],
    defaults: {
      ...transformDefaults,
      y: 380,
      cues: '[]',
      display: 'line',
      wordsAtOnce: 3,
      highlightWord: false,
      highlightFill: '#facc15',
      fontSize: 64,
      fontFamily: 'system-ui, sans-serif',
      fontWeight: '700',
      fill: '#ffffff',
      stroke: '#000000',
      lineWidth: 8,
      animation: 'pop',
      maxWidth: 0,
    },
    bounds: values => {
      // The longest line, since the one showing changes with time.
      const longest = parseCues(values.cues).reduce(
        (text, cue) => (cue.text.length > text.length ? cue.text : text),
        'Captions',
      );
      const bounds = textBounds(longest, values.fontSize, 0.55);
      const maxWidth = Number(values.maxWidth);
      if (!(maxWidth > 0) || bounds.width <= maxWidth) return bounds;
      // Wrapped onto as many lines as the max width takes.
      return {
        width: maxWidth,
        height: bounds.height * Math.ceil(bounds.width / maxWidth),
      };
    },
    ...resizeBy('fontSize'),
    toProps: (values, time) => {
      const shown = captionAt(parseCues(values.cues), time, values);
      // How far into what shows, from 0 to 1 over the first fifth of a
      // second: a line, or a few words.
      const entry = shown ? Math.min(1, (time - shown.start) / 0.2) : 1;
      const eased = 1 - (1 - entry) ** 3;
      const opacity = Number(values.opacity ?? 1);
      const scale = Number(values.scale ?? 1);
      return {
        words: JSON.stringify(shown?.words ?? []),
        highlightFill: String(values.highlightFill ?? '#facc15'),
        fontSize: Number(values.fontSize),
        fontFamily: toFontFamily(String(values.fontFamily)),
        fontWeight: Number(values.fontWeight),
        fill: values.fill,
        stroke: values.stroke,
        lineWidth: Number(values.lineWidth ?? 0),
        // The outline goes behind the letters, so it doesn't thin them.
        strokeFirst: true,
        textAlign: 'center',
        // Lines longer than the max width wrap, still centered, so they
        // stay inside a narrow frame such as a vertical video.
        ...(Number(values.maxWidth) > 0
          ? { width: Number(values.maxWidth), textWrap: true }
          : { width: null, textWrap: false }),
        opacity:
          values.animation === 'fade' || values.animation === 'pop'
            ? opacity * eased
            : opacity,
        scale: values.animation === 'pop' ? scale * (0.8 + 0.2 * eased) : scale,
      };
    },
  },
  {
    type: 'visualizer',
    label: 'Sound visualizer',
    icon: VisualizerIcon,
    node: 'Path',
    // It moves with the sound, not with keyframes.
    timed: true,
    fields: [
      ...transform,
      {
        key: 'source',
        label: 'Sound from video',
        type: 'item',
        group: 'Visualizer',
      },
      {
        key: 'style',
        label: 'Style',
        type: 'select',
        group: 'Visualizer',
        options: [
          { value: 'bars', label: 'Bars' },
          { value: 'wave', label: 'Wave' },
          { value: 'ring', label: 'Ring' },
        ],
      },
      size('width', 'Width'),
      size('height', 'Height'),
      {
        key: 'count',
        label: 'Bars',
        type: 'number',
        min: 2,
        max: 256,
        step: 1,
        group: 'Visualizer',
      },
      {
        key: 'span',
        label: 'Seconds shown',
        type: 'number',
        min: 0.05,
        step: 0.1,
        group: 'Visualizer',
      },
      { key: 'fill', label: 'Color', type: 'color', group: 'Visualizer' },
    ],
    defaults: {
      ...transformDefaults,
      source: '',
      style: 'bars',
      width: 800,
      height: 200,
      count: 48,
      span: 2,
      fill: '#ffffff',
    },
    bounds: values => box(values.width, values.height),
    resize: resizeBox,
    toProps: (values, _time, context) => {
      const video = context?.item(String(values.source));
      const src = typeof video?.values.src === 'string' ? video.values.src : '';
      const time = video
        ? Number(video.values.start ?? 0) + (video.time ?? 0)
        : 0;
      return {
        data: visualizerPath(src, time, {
          style: String(values.style) as VisualizerStyle,
          width: Number(values.width),
          height: Number(values.height),
          count: Number(values.count),
          span: Number(values.span),
          floor: 4,
        }),
        fill: values.fill,
      };
    },
  },
  {
    type: 'html',
    label: 'HTML',
    icon: HtmlIcon,
    node: 'Html',
    fields: [
      ...transform,
      {
        key: 'html',
        label: 'HTML',
        type: 'text',
        multiline: true,
        code: true,
        placeholder: '<h1>{{title}}</h1>',
        group: 'Content',
      },
      {
        key: 'css',
        label: 'CSS',
        type: 'text',
        multiline: true,
        code: true,
        placeholder: 'h1 { color: var(--accent); }',
        group: 'Content',
      },
      {
        key: 'variables',
        label: 'Variables',
        type: 'text',
        multiline: true,
        code: true,
        placeholder: 'title: Hello\naccent: #6c5ce7',
        group: 'Content',
      },
      size('width', 'Width'),
      size('height', 'Height'),
      { key: 'fontFamily', label: 'Font', type: 'font', group: 'Text' },
      {
        key: 'fontSize',
        label: 'Font size',
        type: 'number',
        min: 1,
        step: 1,
        group: 'Text',
      },
      {
        key: 'fontWeight',
        label: 'Weight',
        type: 'select',
        group: 'Text',
        options: [
          { value: '400', label: 'Regular' },
          { value: '500', label: 'Medium' },
          { value: '700', label: 'Bold' },
          { value: '900', label: 'Black' },
        ],
      },
      { key: 'color', label: 'Color', type: 'color', group: 'Text' },
      {
        key: 'textAlign',
        label: 'Align',
        type: 'select',
        group: 'Text',
        options: [
          { value: 'left', label: 'Left' },
          { value: 'center', label: 'Center' },
          { value: 'right', label: 'Right' },
        ],
      },
      {
        key: 'lineHeight',
        label: 'Line height',
        type: 'number',
        min: 0,
        step: 0.05,
        group: 'Text',
      },
      { key: 'background', label: 'Background', type: 'color', group: 'Box' },
      {
        key: 'padding',
        label: 'Padding',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Box',
      },
      {
        key: 'radius',
        label: 'Corner radius',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Box',
      },
      {
        key: 'borderWidth',
        label: 'Border width',
        type: 'number',
        min: 0,
        step: 1,
        group: 'Box',
      },
      { key: 'borderColor', label: 'Border', type: 'color', group: 'Box' },
      {
        key: 'resolution',
        label: 'Sharpness',
        type: 'number',
        min: 0.5,
        max: 8,
        step: 0.5,
        group: 'Box',
      },
    ],
    defaults: {
      ...transformDefaults,
      html: [
        '<span class="tag">{{tag}}</span>',
        '<h1>{{title}}</h1>',
        '<p>Change the HTML, CSS and variables in the inspector.</p>',
      ].join('\n'),
      css: [
        '.tag {',
        '  display: inline-block;',
        '  padding: 4px 14px;',
        '  border-radius: 999px;',
        '  background: var(--accent);',
        '  font-size: 0.45em;',
        '  letter-spacing: 0.08em;',
        '  text-transform: uppercase;',
        '}',
        'h1 { margin: 16px 0 8px; font-size: 1.4em; }',
        'p { margin: 0; font-size: 0.55em; opacity: 0.7; }',
      ].join('\n'),
      variables: 'tag: New\ntitle: Hello from HTML\naccent: #6c5ce7',
      width: 960,
      height: 360,
      fontFamily: 'system-ui, sans-serif',
      fontSize: 56,
      fontWeight: '700',
      color: '#ffffff',
      textAlign: 'left',
      lineHeight: 1.2,
      background: '#1e1e2e',
      padding: 40,
      radius: 32,
      borderWidth: 0,
      borderColor: '#ffffff',
      resolution: 2,
    },
    bounds: values => box(values.width, values.height),
    resize: resizeBox,
    // CSS animations in the HTML follow the playhead.
    timed: true,
    toProps: (values, time) => {
      const variables = parseVariables(String(values.variables ?? ''));
      return {
        width: Number(values.width),
        height: Number(values.height),
        html: fillVariables(String(values.html ?? ''), variables),
        css: htmlItemCss(values, variables),
        resolution: Number(values.resolution ?? 2),
        time,
      };
    },
  },
  {
    type: 'comment',
    label: 'Comment',
    icon: CommentIcon,
    node: 'Node',
    annotation: true,
    fields: [
      {
        key: 'text',
        label: 'Comment',
        type: 'text',
        multiline: true,
        placeholder: 'What should change here?',
        group: 'Comment',
      },
      { key: 'author', label: 'From', type: 'text', group: 'Comment' },
    ],
    defaults: { text: '', author: '' },
  },
  {
    type: 'review',
    label: 'To look at',
    icon: ReviewIcon,
    node: 'Node',
    annotation: true,
    fields: [
      { key: 'name', label: 'What', type: 'text', group: 'To look at' },
      {
        key: 'note',
        label: 'Note',
        type: 'text',
        multiline: true,
        group: 'To look at',
      },
      {
        key: 'question',
        label: 'Asks you',
        type: 'boolean',
        group: 'To look at',
      },
    ],
    defaults: { name: '', note: '', question: false },
  },
  {
    type: SCRIPT_TYPE,
    label: 'Speaker notes',
    icon: NotesIcon,
    node: 'Node',
    annotation: true,
    fields: [
      {
        key: 'text',
        label: 'Speaker notes',
        type: 'text',
        multiline: true,
        group: 'Speaker notes',
      },
    ],
    defaults: { text: '' },
  },
  {
    type: SCRIPT_PART_TYPE,
    label: 'Script part',
    icon: NotesIcon,
    node: 'Node',
    annotation: true,
    fields: [
      {
        key: 'text',
        label: 'Said',
        type: 'text',
        multiline: true,
        group: 'Script part',
      },
    ],
    defaults: { text: '', part: 1, heard: 1 },
  },
];
