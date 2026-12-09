import {
  ArrowIcon,
  CircleIcon,
  CodeIcon,
  CurveIcon,
  GridIcon,
  ImageIcon,
  MathIcon,
  PolygonIcon,
  RectangleIcon,
  TextIcon,
  VideoIcon,
} from '../components/editor/icons';
import {toFontFamily} from '../fonts/fontFamily';
import type {ItemField, ItemType, ItemValues} from './types';

const transform: ItemField[] = [
  {key: 'x', label: 'X', type: 'number', step: 1, group: 'Transform'},
  {key: 'y', label: 'Y', type: 'number', step: 1, group: 'Transform'},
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
  {key: 'stroke', label: 'Stroke', type: 'color', group: 'Appearance'},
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

const shapeProps = (values: ItemValues) => ({
  fill: values.fill,
  stroke: values.stroke,
  lineWidth: Number(values.lineWidth ?? 0),
});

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
    toProps: values => ({...shapeProps(values), size: Number(values.size)}),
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
    toProps: values => ({
      ...shapeProps(values),
      sides: Math.max(3, Math.round(Number(values.sides))),
      size: Number(values.size),
    }),
  },
  {
    type: 'text',
    label: 'Text',
    icon: TextIcon,
    node: 'Txt',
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
      {key: 'fontFamily', label: 'Font', type: 'font', group: 'Text'},
      {
        key: 'fontWeight',
        label: 'Weight',
        type: 'select',
        group: 'Text',
        options: [
          {value: '400', label: 'Regular'},
          {value: '500', label: 'Medium'},
          {value: '700', label: 'Bold'},
        ],
      },
      {...fill, label: 'Color'},
    ],
    defaults: {
      ...transformDefaults,
      text: 'Hello',
      fontSize: 72,
      fontFamily: 'system-ui, sans-serif',
      fontWeight: '700',
      fill: '#ffffff',
    },
    toProps: values => ({
      text: String(values.text),
      fontSize: Number(values.fontSize),
      fontFamily: toFontFamily(String(values.fontFamily)),
      fontWeight: Number(values.fontWeight),
      fill: values.fill,
    }),
  },
  {
    type: 'image',
    label: 'Image',
    icon: ImageIcon,
    node: 'Img',
    fields: [
      ...transform,
      {
        key: 'src',
        label: 'Image URL',
        type: 'text',
        placeholder: 'https://…',
        group: 'Image',
      },
      size('width', 'Width'),
      size('radius', 'Corner radius'),
    ],
    defaults: {
      ...transformDefaults,
      src: '',
      width: 400,
      radius: 0,
    },
    toProps: values =>
      values.src
        ? {
            src: String(values.src),
            width: Number(values.width),
            radius: Number(values.radius),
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
      {key: 'stroke', label: 'Color', type: 'color', group: 'Appearance'},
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
      {key: 'bend', label: 'Bend', type: 'number', step: 1, group: 'Size'},
      {key: 'stroke', label: 'Color', type: 'color', group: 'Appearance'},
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
      {key: 'fill', label: 'Color', type: 'color', group: 'Code block'},
    ],
    defaults: {
      ...transformDefaults,
      code: 'const answer = 42;',
      fontSize: 36,
      fill: '#ffffff',
    },
    toProps: values => ({
      code: String(values.code),
      fontSize: Number(values.fontSize),
      fontFamily: 'monospace',
      fill: values.fill,
    }),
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
      {key: 'fill', label: 'Color', type: 'color', group: 'Formula'},
      size('height', 'Height'),
    ],
    defaults: {
      ...transformDefaults,
      tex: 'e^{i\\pi} + 1 = 0',
      fill: '#ffffff',
      height: 120,
    },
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
      ...transform,
      {
        key: 'src',
        label: 'Video URL',
        type: 'text',
        placeholder: 'https://…',
        group: 'Video',
      },
      size('width', 'Width'),
      {
        key: 'start',
        label: 'Start at (s)',
        type: 'number',
        min: 0,
        step: 0.1,
        group: 'Video',
      },
      {key: 'loop', label: 'Loop', type: 'boolean', group: 'Video'},
    ],
    defaults: {
      ...transformDefaults,
      src: '',
      width: 640,
      start: 0,
      loop: false,
    },
    toProps: (values, time) =>
      values.src
        ? {
            src: String(values.src),
            width: Number(values.width),
            time: Number(values.start) + time,
            loop: Boolean(values.loop),
          }
        : null,
  },
];
