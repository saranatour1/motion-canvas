import { usePersistentState } from '../../hooks/usePersistentState';
import type { ItemValues } from '../../items/types';
import {
  DiagramBoxIcon,
  DiagramDecisionIcon,
  DiagramStartIcon,
  DiagramStepIcon,
} from './icons';

/** The diagram shapes offered, from a box to a decision. */
export type DiagramShapeKind = 'box' | 'step' | 'decision' | 'start';

/** Where the next step goes from the selected shape. */
export type NextStep = 'down' | 'right';

/** The values each diagram shape starts with, over the labeled shape's. */
export const SHAPE_PRESETS: Record<DiagramShapeKind, ItemValues> = {
  box: { figure: 'rectangle', label: 'Step', radius: 8 },
  step: { figure: 'rectangle', label: 'Step', radius: 70 },
  decision: {
    figure: 'diamond',
    label: 'Question?',
    width: 340,
    height: 190,
    fill: '#b0702f',
  },
  start: {
    figure: 'ellipse',
    label: 'Start',
    width: 260,
    height: 140,
    fill: '#2f8f6f',
  },
};

export const DIAGRAM_SHAPES: {
  kind: DiagramShapeKind;
  label: string;
  icon: typeof DiagramBoxIcon;
}[] = [
  { kind: 'box', label: 'Box', icon: DiagramBoxIcon },
  { kind: 'step', label: 'Rounded', icon: DiagramStepIcon },
  { kind: 'decision', label: 'Decision', icon: DiagramDecisionIcon },
  { kind: 'start', label: 'Start / end', icon: DiagramStartIcon },
];

const isNextStep = (value: unknown): value is NextStep =>
  value === 'down' || value === 'right';

export function useNextStep() {
  return usePersistentState<NextStep>(
    'motion-canvas-editor:diagram-next',
    'down',
    stored => (isNextStep(stored) ? stored : null),
  );
}
