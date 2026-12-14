// Diagrams written as text, read and laid out without any DOM, so the same
// code runs in the editor and on the server. The text is a small part of
// Mermaid's flowchart syntax, which people and agents already know:
//
//   flowchart LR
//   A[Idea] --> B{Worth it?}
//   B -->|yes| C(Build it)
//   B -. no .-> D((Drop it))
//
// Plain words work too: `Idea -> Plan -> Build`.

/** The outline of a diagram node. */
type DiagramFigure = 'rectangle' | 'ellipse' | 'diamond';

/** Which way a diagram flows: down or to the right, or the other way. */
export type DiagramDirection = 'down' | 'right' | 'up' | 'left';

interface DiagramNode {
  id: string;
  label: string;
  figure: DiagramFigure;
  /** Rounded corners, for `(text)` and `([text])`. */
  rounded: boolean;
}

export interface DiagramEdge {
  from: string;
  to: string;
  label: string;
  line: 'solid' | 'dotted' | 'thick';
  startArrow: boolean;
  endArrow: boolean;
}

interface Diagram {
  /** The direction the text asks for, if it names one. */
  direction?: DiagramDirection;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

/** The most nodes one diagram can have. */
const MAX_DIAGRAM_NODES = 100;

const DIRECTIONS: Record<string, DiagramDirection> = {
  TB: 'down',
  TD: 'down',
  BT: 'up',
  LR: 'right',
  RL: 'left',
};

/** Lines that only style a Mermaid chart, which a diagram here leaves out. */
const IGNORED =
  /^(end|subgraph|classDef|class|style|linkStyle|click|direction)\b/i;

/** The shapes a node can be written with, longest opening first. */
const SHAPES: {
  open: string;
  close: string;
  figure: DiagramFigure;
  rounded: boolean;
}[] = [
  { open: '(((', close: ')))', figure: 'ellipse', rounded: false },
  { open: '((', close: '))', figure: 'ellipse', rounded: false },
  { open: '([', close: '])', figure: 'rectangle', rounded: true },
  { open: '[[', close: ']]', figure: 'rectangle', rounded: false },
  { open: '[(', close: ')]', figure: 'rectangle', rounded: true },
  { open: '{{', close: '}}', figure: 'diamond', rounded: false },
  { open: '[/', close: '/]', figure: 'rectangle', rounded: false },
  { open: '[\\', close: '\\]', figure: 'rectangle', rounded: false },
  { open: '[', close: ']', figure: 'rectangle', rounded: false },
  { open: '(', close: ')', figure: 'rectangle', rounded: true },
  { open: '{', close: '}', figure: 'diamond', rounded: false },
  { open: '>', close: ']', figure: 'rectangle', rounded: false },
];

/**
 * A link between nodes: `-->`, `---`, `-.->`, `==>`, `<-->`, `->` and the
 * like, then an optional `|label|`.
 */
const LINK =
  /^\s*(<)?(-\.+-|-\.(?=\s)|={2,}|-{2,}|-(?=>))(>|[xo](?=\s))?\s*(?:\|([^|]*)\|)?\s*/;

/** The label of a link written in its middle: `-- yes -->`, `-. no .->`. */
const MIDDLE_LABEL = /^([^\n]*?)\s*(-{2,}|\.-|={2,})(>|[xo](?=\s))?\s*/;

function cleanLabel(text: string) {
  let label = text.trim();
  if (label.length >= 2 && label.startsWith('"') && label.endsWith('"')) {
    label = label.slice(1, -1);
  }
  return label
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\\n/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .join('\n')
    .trim();
}

/** Splits a statement into node texts and the links between them. */
function tokenize(line: string) {
  const parts: (
    | { kind: 'nodes'; text: string }
    | { kind: 'link'; edge: Omit<DiagramEdge, 'from' | 'to'> }
  )[] = [];
  let depth = 0;
  let quoted = false;
  let current = '';
  let index = 0;
  while (index < line.length) {
    const char = line[index];
    if (char === '"') quoted = !quoted;
    if (!quoted) {
      if ('[({'.includes(char)) depth++;
      if (')]}'.includes(char)) depth = Math.max(0, depth - 1);
    }
    if (depth === 0 && !quoted && current.trim() !== '') {
      const rest = line.slice(index);
      const match = LINK.exec(rest);
      if (match) {
        let label = match[4] ?? '';
        let endArrow = match[3] === '>';
        let consumed = match[0].length;
        const open = match[2];
        // `-- text -->` puts the label between two halves of the link.
        if (!match[3] && match[4] === undefined) {
          const middle = MIDDLE_LABEL.exec(rest.slice(consumed));
          if (middle && middle[1].trim() && middle[3]) {
            label = middle[1];
            endArrow = middle[3] === '>';
            consumed += middle[0].length;
          }
        }
        parts.push({ kind: 'nodes', text: current });
        parts.push({
          kind: 'link',
          edge: {
            label: cleanLabel(label),
            line: open.includes('.')
              ? 'dotted'
              : open.startsWith('=')
                ? 'thick'
                : 'solid',
            startArrow: match[1] === '<',
            endArrow,
          },
        });
        current = '';
        index += consumed;
        continue;
      }
    }
    current += char;
    index++;
  }
  if (current.trim() !== '') parts.push({ kind: 'nodes', text: current });
  return parts;
}

/** Splits `A & B` into its nodes, outside of any brackets. */
function splitGroup(text: string) {
  const names: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = '';
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    if (!quoted && '[({'.includes(char)) depth++;
    if (!quoted && ')]}'.includes(char)) depth = Math.max(0, depth - 1);
    if (char === '&' && depth === 0 && !quoted) {
      names.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  names.push(current);
  return names.map(name => name.trim()).filter(Boolean);
}

/** A node as written: its id, and its label and shape if it gives them. */
function readNode(text: string): {
  id: string;
  node?: Omit<DiagramNode, 'id'>;
} {
  // Mermaid's `:::className` styles a node, which is left out here.
  const source = text.replace(/:::[\w-]+\s*$/, '').trim();
  for (const shape of SHAPES) {
    const start = source.indexOf(shape.open);
    if (start < 0 || !source.endsWith(shape.close)) continue;
    const inner = source.slice(
      start + shape.open.length,
      source.length - shape.close.length,
    );
    // `[Start]` without an id is its own id.
    const id = start === 0 ? cleanLabel(inner) : source.slice(0, start).trim();
    if (start > 0 && !/^[\w.-]+$/.test(id)) continue;
    return {
      id,
      node: {
        label: cleanLabel(inner) || id,
        figure: shape.figure,
        rounded: shape.rounded,
      },
    };
  }
  return { id: cleanLabel(source) };
}

/**
 * Reads a diagram written as text. Throws an error that says what is wrong
 * when the text has no nodes or too many.
 */
export function parseDiagram(text: string): Diagram {
  const nodes = new Map<string, DiagramNode>();
  const edges: DiagramEdge[] = [];
  let direction: DiagramDirection | undefined;

  const use = (written: string) => {
    const { id, node } = readNode(written);
    if (!id) return null;
    const existing = nodes.get(id);
    if (!existing) {
      nodes.set(id, {
        id,
        label: id,
        figure: 'rectangle',
        rounded: false,
        ...node,
      });
    } else if (node) {
      Object.assign(existing, node);
    }
    return id;
  };

  const statements = text
    .split(/\r?\n|;/)
    .map(line => line.replace(/%%.*$/, '').trim())
    .filter(Boolean);
  for (const statement of statements) {
    const header = /^(?:flowchart|graph)\b\s*(\w+)?/i.exec(statement);
    if (header) {
      const named = header[1]?.toUpperCase();
      if (named && DIRECTIONS[named]) direction = DIRECTIONS[named];
      continue;
    }
    if (IGNORED.test(statement)) continue;

    let previous: string[] = [];
    let link: Omit<DiagramEdge, 'from' | 'to'> | null = null;
    for (const part of tokenize(statement)) {
      if (part.kind === 'link') {
        link = part.edge;
        continue;
      }
      const ids = splitGroup(part.text)
        .map(use)
        .filter((id): id is string => id !== null);
      if (link) {
        for (const from of previous) {
          for (const to of ids) edges.push({ from, to, ...link });
        }
      }
      previous = ids;
      link = null;
    }
  }

  if (nodes.size === 0) {
    throw new Error(
      'The diagram has no nodes. Write one step per line, such as `Idea --> Plan --> Build`, or Mermaid flowchart text.',
    );
  }
  if (nodes.size > MAX_DIAGRAM_NODES) {
    throw new Error(
      `The diagram has ${nodes.size} nodes; it can have up to ${MAX_DIAGRAM_NODES}.`,
    );
  }
  return { direction, nodes: [...nodes.values()], edges };
}

/** Sizes a layout is made with, before it's scaled to fit. */
interface DiagramStyle {
  fontSize: number;
  /** The space between nodes that follow each other. */
  rankGap: number;
  /** The space between nodes side by side. */
  nodeGap: number;
}

interface PlacedNode extends DiagramNode {
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  /** How many steps from the start the node is: 0 for the first ones. */
  rank: number;
}

interface DiagramLayout {
  nodes: PlacedNode[];
  /** The edges that go back against the flow, as in a loop. */
  backEdges: Set<DiagramEdge>;
  /** How much the sizes were scaled to fit the area. */
  scale: number;
}

/** A rough size for a node's text, since fonts can't be measured here. */
function nodeSize(node: DiagramNode, fontSize: number) {
  const lines = node.label.split('\n');
  const longest = Math.max(...lines.map(line => line.length));
  let width = Math.max(220, longest * fontSize * 0.58 + fontSize * 2);
  let height = Math.max(120, lines.length * fontSize * 1.3 + fontSize * 1.6);
  if (node.figure === 'diamond') {
    // The text sits in the middle half of a diamond.
    width *= 1.5;
    height *= 1.5;
  } else if (node.figure === 'ellipse') {
    width *= 1.2;
    height *= 1.15;
  }
  return { width: Math.round(width), height: Math.round(height) };
}

/**
 * Places the nodes in ranks along the flow: each node a step after the
 * nodes that lead to it, and nodes of the same rank side by side, ordered
 * so that lines cross less. The whole diagram is centered on `center` and
 * scaled down to fit in `area` when it's bigger.
 */
export function layoutDiagram(
  diagram: Diagram,
  direction: DiagramDirection,
  style: DiagramStyle,
  center: { x: number; y: number },
  area: { width: number; height: number },
): DiagramLayout {
  const ids = diagram.nodes.map(node => node.id);
  const outgoing = new Map(ids.map(id => [id, [] as DiagramEdge[]]));
  const incoming = new Map(ids.map(id => [id, 0]));
  for (const edge of diagram.edges) {
    outgoing.get(edge.from)?.push(edge);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }

  // Edges into a node that is still being visited close a loop. They are
  // left out of the ranking, and drawn as back edges.
  const backEdges = new Set<DiagramEdge>();
  const state = new Map<string, 'visiting' | 'done'>();
  const order: string[] = [];
  const visit = (id: string) => {
    state.set(id, 'visiting');
    for (const edge of outgoing.get(id) ?? []) {
      const next = state.get(edge.to);
      if (next === 'visiting') backEdges.add(edge);
      else if (!next) visit(edge.to);
    }
    state.set(id, 'done');
    order.push(id);
  };
  // Start from the nodes nothing leads to, then any left in a loop.
  for (const id of ids) if (!incoming.get(id)) visit(id);
  for (const id of ids) if (!state.has(id)) visit(id);
  order.reverse();

  const rank = new Map(ids.map(id => [id, 0]));
  for (const id of order) {
    for (const edge of outgoing.get(id) ?? []) {
      if (backEdges.has(edge) || edge.from === edge.to) continue;
      rank.set(edge.to, Math.max(rank.get(edge.to)!, rank.get(id)! + 1));
    }
  }

  const rankCount = Math.max(...rank.values()) + 1;
  const ranks: string[][] = Array.from({ length: rankCount }, () => []);
  for (const id of ids) ranks[rank.get(id)!].push(id);

  // Order each rank by where the nodes leading to it are, so lines cross
  // less. Nodes keep the order they were written in on a tie.
  const position = new Map<string, number>();
  ranks[0].forEach((id, index) => position.set(id, index));
  for (let index = 1; index < rankCount; index++) {
    const parents = new Map<string, number[]>();
    for (const edge of diagram.edges) {
      if (backEdges.has(edge) || !position.has(edge.from)) continue;
      if (rank.get(edge.to) !== index) continue;
      const list = parents.get(edge.to) ?? [];
      list.push(position.get(edge.from)!);
      parents.set(edge.to, list);
    }
    const weight = (id: string, fallback: number) => {
      const list = parents.get(id);
      return list ? list.reduce((a, b) => a + b, 0) / list.length : fallback;
    };
    ranks[index] = ranks[index]
      .map((id, written) => ({ id, key: weight(id, written), written }))
      .sort((a, b) => a.key - b.key || a.written - b.written)
      .map(({ id }) => id);
    ranks[index].forEach((id, at) => position.set(id, at));
  }

  const byId = new Map(diagram.nodes.map(node => [node.id, node]));
  const sizes = new Map(
    diagram.nodes.map(node => [node.id, nodeSize(node, style.fontSize)]),
  );
  const vertical = direction === 'down' || direction === 'up';
  // Along the flow is the main axis; side by side is the cross axis.
  const along = (id: string) =>
    vertical ? sizes.get(id)!.height : sizes.get(id)!.width;
  const across = (id: string) =>
    vertical ? sizes.get(id)!.width : sizes.get(id)!.height;

  const rankDepth = ranks.map(list => Math.max(...list.map(along)));
  const rankBreadth = ranks.map(
    list =>
      list.reduce((total, id) => total + across(id), 0) +
      style.nodeGap * (list.length - 1),
  );
  const totalAlong =
    rankDepth.reduce((a, b) => a + b, 0) + style.rankGap * (rankCount - 1);
  const totalAcross = Math.max(...rankBreadth);

  const areaAlong = vertical ? area.height : area.width;
  const areaAcross = vertical ? area.width : area.height;
  const scale = Math.min(1, areaAlong / totalAlong, areaAcross / totalAcross);
  const sign = direction === 'up' || direction === 'left' ? -1 : 1;

  const placed: PlacedNode[] = [];
  let cursor = -totalAlong / 2;
  ranks.forEach((list, index) => {
    const middle = cursor + rankDepth[index] / 2;
    let side = -rankBreadth[index] / 2;
    for (const id of list) {
      const size = sizes.get(id)!;
      const crossMiddle = side + across(id) / 2;
      const main = sign * middle * scale;
      const cross = crossMiddle * scale;
      placed.push({
        ...byId.get(id)!,
        x: Math.round(center.x + (vertical ? cross : main)),
        y: Math.round(center.y + (vertical ? main : cross)),
        width: Math.round(size.width * scale),
        height: Math.round(size.height * scale),
        fontSize: Math.max(8, Math.round(style.fontSize * scale)),
        rank: index,
      });
      side += across(id) + style.nodeGap;
    }
    cursor += rankDepth[index] + style.rankGap;
  });

  return { nodes: placed, backEdges, scale };
}
