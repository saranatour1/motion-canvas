import { usePersistentState } from '../../hooks/usePersistentState';
import type { ItemValues } from '../../items/types';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '../ui/segmented-control';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '../ui/sidebar';
import {
  DiagramBoxIcon,
  DiagramDecisionIcon,
  DiagramIcon,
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

const SHAPES: {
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

/**
 * Shapes to build a diagram with by hand. With a shape selected, a new one
 * goes after it and an arrow joins them, so steps can be added one after
 * another.
 */
export function DiagramPanel({
  onAdd,
}: {
  onAdd: (shape: DiagramShapeKind, next: NextStep) => void;
}) {
  const [next, setNext] = usePersistentState<NextStep>(
    'motion-canvas-editor:diagram-next',
    'down',
    stored => (isNextStep(stored) ? stored : null),
  );

  return (
    <section
      aria-label="Diagram"
      className="mt-3 flex flex-col gap-2 group-data-[collapsible=icon]/sidebar:hidden"
    >
      <h3 className="flex items-center gap-1.5 px-2 font-medium text-muted-foreground text-xs">
        <DiagramIcon className="size-3.5" />
        Diagram
      </h3>
      <SidebarMenu className="grid grid-cols-2 gap-1.5">
        {SHAPES.map(shape => (
          <SidebarMenuItem key={shape.kind}>
            <SidebarMenuButton
              className="h-9 justify-start gap-2 px-2 text-xs [&>svg]:size-4"
              onClick={() => onAdd(shape.kind, next)}
              tooltip={`Add a ${shape.label.toLowerCase()} shape`}
              variant="outline"
            >
              <shape.icon />
              <span>{shape.label}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
      <div className="flex items-center gap-2 px-2">
        <span className="flex-1 text-muted-foreground text-xs">
          Next step goes
        </span>
        <SegmentedControl aria-label="Next step goes" role="group" size="sm">
          {(['down', 'right'] as const).map(where => {
            const pressed = next === where;
            return (
              <SegmentedControlItem
                aria-pressed={pressed}
                data-pressed={pressed ? '' : undefined}
                key={where}
                onClick={() => setNext(where)}
              >
                {where === 'down' ? 'Below' : 'Right'}
              </SegmentedControlItem>
            );
          })}
        </SegmentedControl>
      </div>
      <p className="px-2 text-muted-foreground text-xs">
        With a shape selected, the next one joins it with an arrow.
      </p>
    </section>
  );
}
