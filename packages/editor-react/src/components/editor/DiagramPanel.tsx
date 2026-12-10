import {useState} from 'react';
import {useEditorActions} from '../../actions/context';
import type {AddDiagramArgs} from '../../actions/diagram';
import {Button} from '../ui/button';
import {Input} from '../ui/input';
import {SegmentedControl, SegmentedControlItem} from '../ui/segmented-control';
import {DiagramIcon} from './icons';

const EXAMPLE = `Idea --> Plan
Plan --> Check{Worth it?}
Check -->|yes| Build(Build it)
Check -->|no| Drop((Drop it))`;

const DIRECTIONS = [
  {value: 'down', label: 'Down'},
  {value: 'right', label: 'Right'},
] as const;

const LINES = [
  {value: 'straight', label: 'Straight'},
  {value: 'elbow', label: 'Elbow'},
  {value: 'curved', label: 'Curved'},
] as const;

/**
 * Builds a diagram from text in one go: a labeled shape for every step and a
 * connector for every link, laid out in the current scene.
 */
export function DiagramPanel({scene}: {scene: string | undefined}) {
  const editor = useEditorActions();
  const [text, setText] = useState(EXAMPLE);
  const [direction, setDirection] =
    useState<NonNullable<AddDiagramArgs['direction']>>('down');
  const [lines, setLines] =
    useState<NonNullable<AddDiagramArgs['lines']>>('straight');
  const [reveal, setReveal] = useState('0.6');
  const [error, setError] = useState<string | null>(null);

  if (!editor || !scene) return null;

  const add = () => {
    const seconds = Number(reveal);
    try {
      editor.run('diagram.add', {
        scene,
        text,
        direction,
        lines,
        reveal: Number.isFinite(seconds) && seconds > 0 ? seconds : 0,
      } satisfies AddDiagramArgs);
      setError(null);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : String(thrown));
    }
  };

  return (
    <section
      aria-label="Diagram"
      className="flex flex-col gap-2 px-2 py-2 group-data-[collapsible=icon]/sidebar:hidden"
    >
      <h3 className="flex items-center gap-1.5 font-medium text-muted-foreground text-xs">
        <DiagramIcon className="size-3.5" />
        Diagram from text
      </h3>
      <p className="text-muted-foreground text-xs">
        One link per line, like <code>Idea --&gt; Plan</code>. Write{' '}
        <code>{'{Question?}'}</code> for a diamond, <code>(Step)</code> for
        rounded, <code>((Step))</code> for an ellipse, <code>|yes|</code> to
        label a link. Mermaid flowcharts work too.
      </p>
      <textarea
        aria-label="Diagram text"
        className="min-h-32 w-full resize-y rounded-md border bg-transparent px-2 py-1.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onChange={event => setText(event.currentTarget.value)}
        spellCheck={false}
        value={text}
      />
      <div className="flex flex-col gap-1">
        <span className="text-muted-foreground text-xs">Flows</span>
        <SegmentedControl aria-label="Flows" role="group" size="sm">
          {DIRECTIONS.map(option => {
            const pressed = direction === option.value;
            return (
              <SegmentedControlItem
                aria-pressed={pressed}
                data-pressed={pressed ? '' : undefined}
                key={option.value}
                onClick={() => setDirection(option.value)}
              >
                {option.label}
              </SegmentedControlItem>
            );
          })}
        </SegmentedControl>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-muted-foreground text-xs">Lines</span>
        <SegmentedControl aria-label="Lines" role="group" size="sm">
          {LINES.map(option => {
            const pressed = lines === option.value;
            return (
              <SegmentedControlItem
                aria-pressed={pressed}
                data-pressed={pressed ? '' : undefined}
                key={option.value}
                onClick={() => setLines(option.value)}
              >
                {option.label}
              </SegmentedControlItem>
            );
          })}
        </SegmentedControl>
      </div>
      <label className="flex flex-col gap-1 text-muted-foreground text-xs">
        <span>Build up, seconds per step (0 shows it all at once)</span>
        <Input
          min={0}
          onChange={event => setReveal(event.currentTarget.value)}
          size="sm"
          step={0.1}
          type="number"
          value={reveal}
        />
      </label>
      <Button onClick={add} size="sm">
        Add diagram
      </Button>
      {error && (
        <p className="text-destructive-foreground text-xs" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
