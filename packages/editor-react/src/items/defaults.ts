import {
  ArrowIcon,
  CircleIcon,
  ImageIcon,
  PolygonIcon,
  RectangleIcon,
  TextIcon,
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
];
