import { useSyncExternalStore } from 'react';
import type { ItemBox } from './resize';
import type { CodeElement, CodeFrame, CodeShape } from './sceneRunner';

export function shapeBox(shape: CodeShape, toCanvas: DOMMatrix): ItemBox {
  const { x, y, width, height } = shape.box;
  const center = { x: x + width / 2, y: y + height / 2 };
  return {
    width,
    height,
    toCanvas: toCanvas
      .multiply(new DOMMatrix(shape.matrix))
      .translate(center.x, center.y),
    toScene: new DOMMatrix(shape.toParent).translate(center.x, center.y),
  };
}

export function shapeCorners(box: ItemBox) {
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, y]) =>
    box.toCanvas.transformPoint(
      new DOMPoint((x * box.width) / 2, (y * box.height) / 2),
    ),
  );
}

export function shapeAt(
  frame: CodeFrame,
  toCanvas: DOMMatrix,
  point: { x: number; y: number },
) {
  for (const shape of [...frame.shapes].reverse()) {
    const box = shapeBox(shape, toCanvas);
    const local = box.toCanvas
      .inverse()
      .transformPoint(new DOMPoint(point.x, point.y));
    if (
      Math.abs(local.x) <= box.width / 2 &&
      Math.abs(local.y) <= box.height / 2
    ) {
      return shape;
    }
  }
  return null;
}

interface Picked {
  id: string;
  element: number;
}

interface Known {
  source: string;
  elements: CodeElement[];
}

export interface CodeElements {
  picked: Picked | null;
  known: ReadonlyMap<string, Known>;
}

let state: CodeElements = { picked: null, known: new Map() };
const listeners = new Set<() => void>();

function update(next: CodeElements) {
  state = next;
  for (const listener of listeners) listener();
}

export function pickCodeElement(picked: Picked | null) {
  const current = state.picked;
  if (current?.id === picked?.id && current?.element === picked?.element) {
    return;
  }
  update({ ...state, picked });
}

export function knowCodeElements(
  id: string,
  source: string,
  elements: CodeElement[],
) {
  if (state.known.get(id)?.source === source) return;
  update({
    ...state,
    known: new Map(state.known).set(id, { source, elements }),
  });
}

export function codeElementsNow() {
  return state;
}

export function pickedCodeElement(codes: CodeElements, id: string) {
  return codes.picked?.id === id ? codes.picked.element : null;
}

export function knownCodeElements(
  codes: CodeElements,
  id: string,
  source: string,
) {
  const entry = codes.known.get(id);
  return entry?.source === source ? entry.elements : null;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCodeElements() {
  return useSyncExternalStore(subscribe, codeElementsNow, codeElementsNow);
}
