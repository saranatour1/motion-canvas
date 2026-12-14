import {
  type DiagramDirection,
  type DiagramEdge,
  layoutDiagram,
  parseDiagram,
} from '../items/diagram';
import type { EditorItem, ItemValues, Keyframe } from '../items/types';
import { defineAction } from './types';

// Builds a whole diagram from text: a labeled shape for every node and a
// connector for every link, which follows the shapes when they move. It
// only adds items, so it runs on the server as it does in the browser.

export const diagramDirections = ['down', 'right', 'up', 'left'] as const;
export const diagramLines = ['straight', 'curved', 'elbow'] as const;

export interface AddDiagramArgs {
  scene: string;
  /**
   * The diagram as Mermaid flowchart text, or one link per line such as
   * `Idea -> Plan -> Build`.
   */
  text: string;
  /** Which way it flows. Defaults to what the text says, or down. */
  direction?: (typeof diagramDirections)[number];
  /** How the connectors are drawn. Straight by default. */
  lines?: (typeof diagramLines)[number];
  /** Where its center is, from the center of the canvas. */
  x?: number;
  y?: number;
  /** The area it's scaled down to fit in. 1600 by 900 by default. */
  width?: number;
  height?: number;
  /** The text size before any scaling. 40 by default. */
  fontSize?: number;
  /** Colors: shape fill, text, and lines. */
  fill?: string;
  textColor?: string;
  lineColor?: string;
  /**
   * Seconds for each step of the diagram to come in, one rank after
   * another, with its connectors drawn first. Left out or 0, it all shows
   * at once.
   */
  reveal?: number;
  /** When the reveal starts, in seconds from the start of the scene. */
  start?: number;
  /** The project frame rate, when it isn't the context's. */
  fps?: number;
}

/** Fills that tell the kinds of node apart when no fill is given. */
const FIGURE_FILLS = {
  rectangle: '#2f6fb0',
  ellipse: '#2f8f6f',
  diamond: '#b0702f',
} as const;

const firstLine = (text: string) => {
  const line = text.split('\n')[0];
  return line.length > 40 ? `${line.slice(0, 39)}…` : line;
};

export const addDiagram = defineAction<AddDiagramArgs>({
  name: 'diagram.add',
  title: 'Add a diagram',
  description:
    "Adds a flowchart to a scene from text, laid out automatically: a labeled shape (type `shape`) for every node and a connector for every link, which follows the shapes when they move. Write Mermaid flowchart syntax (`flowchart LR`, `A[Box] --> B{Diamond}`, `B -->|yes| C((Ellipse))`, `-.->` dotted, `==>` thick, `---` no arrowhead) or plain lines like `Idea -> Plan -> Build`. `direction` (down, right, up, left) overrides the text's; `lines` is straight, curved or elbow. It is centered on `x`, `y` and scaled to fit `width` by `height` (1600 by 900). `reveal` gives each step that many seconds to come in, starting at `start` seconds, so the diagram builds up step by step. Shapes are named after their text, so they can be changed later like any item.",
  apply(items, args, context) {
    const fps = args.fps ?? context.fps;
    const diagram = parseDiagram(args.text);
    const direction: DiagramDirection =
      args.direction ?? diagram.direction ?? 'down';
    const fontSize = args.fontSize ?? 40;
    const layout = layoutDiagram(
      diagram,
      direction,
      { fontSize, rankGap: fontSize * 3, nodeGap: fontSize * 1.6 },
      { x: args.x ?? 0, y: args.y ?? 0 },
      { width: args.width ?? 1600, height: args.height ?? 900 },
    );
    const scale = layout.scale;
    const reveal = Math.max(0, args.reveal ?? 0);
    const startFrame = Math.max(0, Math.round((args.start ?? 0) * fps));
    const step = Math.round(reveal * fps);

    /** Keyframes that move one field from one value to another. */
    const comeIn = (
      key: string,
      from: number,
      to: number,
      at: number,
      length: number,
    ): Keyframe[] => [
      {
        id: context.newId(),
        frame: at,
        values: { [key]: from },
        easing: 'hold',
      },
      {
        id: context.newId(),
        frame: at + Math.max(1, length),
        values: { [key]: to },
        easing: 'easeOutCubic',
      },
    ];

    const added: EditorItem[] = [];
    const ids = new Map<string, string>();
    const ranks = new Map<string, number>();
    const centers = new Map<string, { x: number; y: number }>();
    for (const node of layout.nodes) {
      const id = context.newId();
      ids.set(node.id, id);
      ranks.set(node.id, node.rank);
      centers.set(node.id, { x: node.x, y: node.y });
      const values: ItemValues = {
        x: node.x,
        y: node.y,
        label: node.label,
        figure: node.figure,
        width: node.width,
        height: node.height,
        radius: node.rounded
          ? Math.round(node.height / 2)
          : Math.round(16 * scale),
        fontSize: node.fontSize,
        fill: args.fill ?? FIGURE_FILLS[node.figure],
        ...(args.textColor ? { labelFill: args.textColor } : {}),
      };
      added.push({
        id,
        type: 'shape',
        name: firstLine(node.label),
        scene: args.scene,
        hidden: false,
        layer: 'front',
        values,
        ...(step > 0
          ? {
              keyframes: comeIn(
                'opacity',
                0,
                1,
                // Its connectors are drawn in the first half of its step.
                startFrame +
                  node.rank * step +
                  (node.rank > 0 ? Math.round(step / 2) : 0),
                Math.round(step / 2),
              ),
            }
          : {}),
      });
    }

    const lineWidth = Math.max(2, Math.round(6 * scale));
    const connectors: EditorItem[] = [];
    const labels: EditorItem[] = [];
    const nameOf = (id: string) =>
      firstLine(diagram.nodes.find(node => node.id === id)?.label ?? id);
    diagram.edges.forEach((edge: DiagramEdge) => {
      const from = ids.get(edge.from);
      const to = ids.get(edge.to);
      if (!from || !to || from === to) return;
      const back = layout.backEdges.has(edge);
      const rank = Math.max(ranks.get(edge.from)!, ranks.get(edge.to)!);
      const at = startFrame + rank * step;
      const values: ItemValues = {
        from,
        to,
        // A loop back curves around the nodes in between.
        path: back ? 'curved' : (args.lines ?? 'straight'),
        bend: Math.round(140 * scale),
        stroke: args.lineColor ?? '#ffffff',
        lineWidth: edge.line === 'thick' ? lineWidth * 2 : lineWidth,
        lineStyle: edge.line === 'dotted' ? 'dashed' : 'solid',
        startArrow: edge.startArrow,
        endArrow: edge.endArrow,
        arrowSize: Math.max(8, Math.round(18 * scale)),
        startGap: Math.round(10 * scale),
        endGap: Math.round(10 * scale),
      };
      connectors.push({
        id: context.newId(),
        type: 'connector',
        name: `${nameOf(edge.from)} → ${nameOf(edge.to)}`,
        scene: args.scene,
        hidden: false,
        layer: 'front',
        values,
        ...(step > 0
          ? { keyframes: comeIn('end', 0, 1, at, Math.round(step / 2)) }
          : {}),
      });
      if (!edge.label) return;
      // A link's text sits by the middle of the link, where it starts out.
      const a = centers.get(edge.from)!;
      const b = centers.get(edge.to)!;
      const vertical = direction === 'down' || direction === 'up';
      const size = Math.max(8, Math.round(fontSize * 0.7 * scale));
      const longest = Math.max(
        ...edge.label.split('\n').map(line => line.length),
      );
      // Beside the link, on the side it leans to, so the text stays clear
      // of the line.
      const lean = vertical
        ? Math.sign(b.x - a.x) || 1
        : Math.sign(b.y - a.y) || -1;
      const clear = vertical
        ? (longest * size * 0.55) / 2 + size * 0.6
        : size * 1.1;
      labels.push({
        id: context.newId(),
        type: 'text',
        name: edge.label,
        scene: args.scene,
        hidden: false,
        layer: 'front',
        values: {
          x: Math.round((a.x + b.x) / 2 + (vertical ? lean * clear : 0)),
          y: Math.round((a.y + b.y) / 2 + (vertical ? 0 : lean * clear)),
          text: edge.label,
          fontSize: size,
          fontWeight: '500',
          fill: args.lineColor ?? '#ffffff',
        },
        ...(step > 0
          ? {
              keyframes: comeIn(
                'opacity',
                0,
                1,
                at + Math.round(step / 4),
                Math.round(step / 2),
              ),
            }
          : {}),
      });
    });

    // Connectors go under the shapes, so their ends tuck in neatly.
    return [...items, ...connectors, ...added, ...labels];
  },
});

export interface AddDiagramShapeArgs {
  scene: string;
  /** The new shape's id. */
  id: string;
  /** The shape's values, including where it goes. */
  values: ItemValues;
  /** An item to join the new shape to with an arrow, from it to the shape. */
  from?: string;
  layer?: 'front' | 'back';
}

/**
 * Adds a labeled shape and, when it follows another item, the arrow from
 * that item to it, as one change.
 */
export const addDiagramShape = defineAction<AddDiagramShapeArgs>({
  name: 'diagram.addShape',
  title: 'Add a diagram shape',
  description:
    'Adds a labeled shape (type `shape`) and, when `from` names an item, a connector from that item to the new shape.',
  apply(items, { scene, id, values, from, layer = 'front' }, context) {
    const label = context.label?.('shape') ?? 'Shape';
    const count = items.filter(item => item.type === 'shape').length;
    const shape: EditorItem = {
      id,
      type: 'shape',
      name: String(values.label ?? '') || `${label} ${count + 1}`,
      scene,
      hidden: false,
      layer,
      values,
    };
    if (!from) return [...items, shape];
    const source = items.find(item => item.id === from);
    if (!source) throw new Error(`There is no item with the id ${from}.`);
    const connector: EditorItem = {
      id: context.newId(),
      type: 'connector',
      name: `${source.name} → ${shape.name}`,
      scene,
      hidden: false,
      layer,
      values: { from, to: id },
    };
    // The arrow goes under the shapes, so its ends tuck in neatly.
    return [...items, connector, shape];
  },
});
