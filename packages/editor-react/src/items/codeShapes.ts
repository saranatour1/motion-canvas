import { useSyncExternalStore } from 'react';
import type { ItemBox } from './resize';
import type {
  CodeElement,
  CodeFrame,
  CodeScene,
  CodeShape,
} from './sceneRunner';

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
  scenes: CodeScene[];
  scenesSource: string | null;
}

export interface CodeElements {
  picked: Picked | null;
  hovered: Picked | null;
  known: ReadonlyMap<string, Known>;
}

let state: CodeElements = { picked: null, hovered: null, known: new Map() };

const same = (a: Picked | null, b: Picked | null) =>
  a?.id === b?.id && a?.element === b?.element;
const listeners = new Set<() => void>();

function update(next: CodeElements) {
  state = next;
  for (const listener of listeners) listener();
}

export function pickCodeElement(picked: Picked | null) {
  if (same(state.picked, picked)) return;
  update({ ...state, picked });
}

export function hoverCodeElement(hovered: Picked | null) {
  if (same(state.hovered, hovered)) return;
  update({ ...state, hovered });
}

export function codeElementAt(elements: CodeElement[], position: number) {
  const index = elements.findIndex(
    element =>
      (position >= element.start && position <= element.at) ||
      element.tweens.some(
        tween =>
          position >= tween.value.start &&
          position <= (tween.seconds ?? tween.value).end,
      ),
  );
  return index < 0 ? null : index;
}

export function codeRangesOf(element: CodeElement) {
  return [
    { from: element.start, to: element.at + 1 },
    ...element.tweens.map(tween => ({
      from: tween.value.start,
      to: (tween.seconds ?? tween.value).end,
    })),
  ];
}

function sameScenes(before: CodeScene[], after: CodeScene[]) {
  return (
    before.length === after.length &&
    before.every(
      (scene, index) =>
        scene.name === after[index].name &&
        scene.at === after[index].at &&
        scene.start === after[index].start &&
        scene.end === after[index].end &&
        JSON.stringify(scene.transition) ===
          JSON.stringify(after[index].transition),
    )
  );
}

export function knowCodeElements(
  id: string,
  source: string,
  elements: CodeElement[],
  scenes?: CodeScene[],
) {
  const known = state.known.get(id);
  if (
    known?.source === source &&
    (!scenes || sameScenes(known.scenes, scenes))
  ) {
    return;
  }
  update({
    ...state,
    known: new Map(state.known).set(id, {
      source,
      elements,
      scenes: scenes ?? known?.scenes ?? [],
      scenesSource: scenes ? source : (known?.scenesSource ?? null),
    }),
  });
}

export function freshCodeScenes(
  codes: CodeElements,
  id: string,
  source: string,
) {
  const known = codes.known.get(id);
  return known?.scenesSource === source ? known.scenes : null;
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

export function knownCodeScenes(codes: CodeElements, id: string) {
  return codes.known.get(id)?.scenes ?? [];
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
