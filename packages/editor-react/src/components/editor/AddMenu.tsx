import type React from 'react';
import type { ItemType } from '../../items/types';
import { Button } from '../ui/button';
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu';
import {
  DIAGRAM_SHAPES,
  type DiagramShapeKind,
  type NextStep,
  useNextStep,
} from './diagramShapes';
import { PlusIcon, ScribbleIcon } from './icons';

const GROUPS: [string, string[]][] = [
  [
    'Basics',
    ['rect', 'circle', 'polygon', 'text', 'image', 'video', 'backdrop', 'grid'],
  ],
  ['Diagram', ['shape', 'connector']],
  ['Point and draw', ['arrow', 'curve', 'sketch', 'pointer']],
  ['Code', ['code', 'latex', 'html', 'sceneCode']],
  ['Sound', ['audio', 'captions', 'visualizer']],
];

const grouped = new Set(GROUPS.flatMap(([, types]) => types));

export function AddMenu({
  itemTypes,
  onAdd,
  onAddDiagramShape,
  onScribbleWipe,
  open,
  onOpenChange,
  side,
}: {
  itemTypes: ItemType[];
  onAdd: (type: ItemType) => void;
  onAddDiagramShape?: (shape: DiagramShapeKind, next: NextStep) => void;
  onScribbleWipe?: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side: React.ComponentProps<typeof MenuPopup>['side'];
}) {
  const [next, setNext] = useNextStep();
  const addable = itemTypes.filter(type => !type.annotation);
  const byType = new Map(addable.map(type => [type.type, type]));
  const groups = [
    ...GROUPS.map(
      ([label, types]) =>
        [
          label,
          types.flatMap(type => {
            const found = byType.get(type);
            return found ? [found] : [];
          }),
        ] as const,
    ),
    ['More', addable.filter(type => !grouped.has(type.type))] as const,
  ].filter(([, types]) => types.length > 0);

  const item = (type: ItemType) => (
    <MenuItem key={type.type} onClick={() => onAdd(type)}>
      <type.icon />
      {type.label}
    </MenuItem>
  );

  return (
    <Menu onOpenChange={onOpenChange} open={open}>
      <MenuTrigger
        aria-label="Add an item"
        render={<Button size="icon-sm" title="Add an item" variant="ghost" />}
      >
        <PlusIcon />
      </MenuTrigger>
      <MenuPopup
        align="start"
        className="max-h-(--available-height) overflow-y-auto"
        side={side}
      >
        {groups.map(([label, types], index) => (
          <MenuGroup key={label}>
            {index > 0 && <MenuSeparator />}
            <MenuGroupLabel>{label}</MenuGroupLabel>
            {types.map(item)}
            {label === 'Diagram' && onAddDiagramShape && (
              <>
                {DIAGRAM_SHAPES.map(shape => (
                  <MenuItem
                    key={shape.kind}
                    onClick={() => onAddDiagramShape(shape.kind, next)}
                  >
                    <shape.icon />
                    {shape.label}
                  </MenuItem>
                ))}
                <MenuRadioGroup
                  onValueChange={value => setNext(value as NextStep)}
                  value={next}
                >
                  <MenuGroupLabel>Next step goes</MenuGroupLabel>
                  <MenuRadioItem value="down">Below</MenuRadioItem>
                  <MenuRadioItem value="right">Right</MenuRadioItem>
                </MenuRadioGroup>
              </>
            )}
            {label === 'Point and draw' && onScribbleWipe && (
              <MenuItem onClick={onScribbleWipe}>
                <ScribbleIcon />
                Scribble wipe at playhead
              </MenuItem>
            )}
          </MenuGroup>
        ))}
      </MenuPopup>
    </Menu>
  );
}
