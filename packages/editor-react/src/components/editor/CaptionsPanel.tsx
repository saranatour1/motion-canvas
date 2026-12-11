import type {Player, Project, Scene} from '@saranatour1/core';
import {useMemo, useRef, useState} from 'react';
import {type EditorActions, useEditorActions} from '../../actions/context';
import {sceneFrameOf, useSceneFrameView} from '../../hooks/useSceneFrame';
import {defaultItemTypes} from '../../items/defaults';
import {
  type Cue,
  cueAt,
  parseCues,
  parseSubtitles,
  toSrt,
} from '../../items/captions';
import type {EditorItem, ItemValues} from '../../items/types';
import {useTranscribe} from '../../project/store';
import {cn} from '../../lib/utils';
import {Button} from '../ui/button';
import {Input} from '../ui/input';
import {SegmentedControl, SegmentedControlItem} from '../ui/segmented-control';
import {Switch} from '../ui/switch';
import {NumberInput} from './fields';
import {ExportIcon, PlusIcon, TrashIcon} from './icons';

/** Where captions sit when nobody has moved them. */
const CAPTIONS_DEFAULT_Y = Number(
  defaultItemTypes.find(type => type.type === 'captions')?.defaults.y ?? 0,
);

/** How long a line added by hand shows, in seconds. */
const NEW_LINE_LENGTH = 2;

/** Looks for the captions styles, applied all at once. */
const STYLES: {label: string; title: string; values: ItemValues}[] = [
  {
    label: 'Aa',
    title: 'Clean',
    values: {
      fontWeight: '500',
      fill: '#ffffff',
      stroke: '#000000',
      lineWidth: 4,
    },
  },
  {
    label: 'Aa',
    title: 'Bold',
    values: {
      fontWeight: '900',
      fill: '#ffffff',
      stroke: '#000000',
      lineWidth: 12,
    },
  },
  {
    label: 'Aa',
    title: 'Yellow',
    values: {
      fontWeight: '900',
      fill: '#ffe14d',
      stroke: '#000000',
      lineWidth: 12,
    },
  },
  {
    label: 'Aa',
    title: 'Plain',
    values: {
      fontWeight: '400',
      fill: '#ffffff',
      stroke: '#000000',
      lineWidth: 0,
    },
  },
];

type Position = 'top' | 'middle' | 'bottom';

/** The ways the panel offers to show the words of each line. */
const WORD_MODES: {
  label: string;
  title: string;
  display: 'line' | 'words';
  count?: number;
}[] = [
  {label: 'Line', title: 'Show each whole line', display: 'line'},
  {label: '1', title: 'One word at a time', display: 'words', count: 1},
  {label: '2', title: 'Two words at a time', display: 'words', count: 2},
  {label: '3', title: 'Three words at a time', display: 'words', count: 3},
];

/** A time in seconds as m:ss.cc, the way the caption list shows it. */
function timecode(seconds: number) {
  const hundredths = Math.round(seconds * 100);
  const minutes = Math.floor(hundredths / 6000);
  const rest = (hundredths % 6000) / 100;
  return `${minutes}:${rest.toFixed(2).padStart(5, '0')}`;
}

/**
 * The captions of the current scene: a list of their lines with their times,
 * to read, find, edit and jump to, plus importing and downloading subtitle
 * files and setting how the captions look and where they sit.
 */
export function CaptionsPanel({
  player,
  project,
  scene,
  items,
  selectedId,
  onSelect,
}: {
  player: Player | null;
  project: Project;
  scene: Scene | null;
  items: EditorItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const editor = useEditorActions();
  if (!editor || !scene || !player) {
    return (
      <p className="px-2 py-1 text-muted-foreground text-xs">
        Captions can be added once the scene has loaded.
      </p>
    );
  }
  return (
    <CaptionsEditor
      editor={editor}
      items={items}
      onSelect={onSelect}
      player={player}
      project={project}
      scene={scene}
      selectedId={selectedId}
    />
  );
}

function CaptionsEditor({
  editor,
  player,
  project,
  scene,
  items,
  selectedId,
  onSelect,
}: {
  editor: EditorActions;
  player: Player;
  project: Project;
  scene: Scene;
  items: EditorItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const here = items.filter(
    item => item.type === 'captions' && item.scene === scene.name,
  );
  // The selected captions item, or else the scene's first one.
  const captions = here.find(item => item.id === selectedId) ?? here[0];
  const cues = useMemo(() => parseCues(captions?.values.cues), [captions]);
  const fps = player.status.fps;
  // Re-renders only when another line starts showing, not on every frame.
  const active = useSceneFrameView(player, scene, frame => {
    const cue = cueAt(cues, frame / fps);
    return cue ? cues.indexOf(cue) : -1;
  });

  const run = (name: string, args: Record<string, unknown>) => {
    try {
      editor.run(name, args);
      setError(null);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : String(thrown));
    }
  };

  const setCues = (next: Cue[]) =>
    run(
      'captions.set',
      captions
        ? {id: captions.id, cues: next}
        : {scene: scene.name, cues: next},
    );

  const seek = (cue: Cue) => {
    // A little into the line, past its entrance, so it shows in full.
    const into = Math.min(0.25, (cue.end - cue.start) / 2);
    player.requestSeek(scene.firstFrame + Math.round((cue.start + into) * fps));
    if (captions) onSelect(captions.id);
  };

  const importFile = async (file: File) => {
    const imported = parseSubtitles(await file.text());
    if (imported.length === 0) {
      setError(`No captions were found in ${file.name}.`);
      return;
    }
    setCues(imported);
  };

  const download = () => {
    const url = URL.createObjectURL(
      new Blob([toSrt(cues)], {type: 'application/x-subrip'}),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `${scene.name}.srt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const addLine = () => {
    const seconds = sceneFrameOf(player, scene) / fps;
    const start = Math.round(seconds * 100) / 100;
    setCues([...cues, {start, end: start + NEW_LINE_LENGTH, text: 'New line'}]);
    // The new line sorts by its start; it is the last one starting by now.
    setEditing(cues.filter(cue => cue.start <= start).length);
  };

  const change = (index: number, update: Partial<Cue>) => {
    const next = cues.map((cue, at) =>
      at === index ? {...cue, ...update} : cue,
    );
    setCues(next);
  };

  const position = (where: Position) => {
    if (!captions) return;
    const {size} = project.meta.getFullPreviewSettings();
    const offset = size.height / 2 - size.height * 0.15;
    const y = where === 'top' ? -offset : where === 'bottom' ? offset : 0;
    run('item.update', {id: captions.id, values: {x: 0, y}});
  };

  const currentPosition = (): Position | null => {
    // An item stores only the values that were set; the rest are defaults.
    const y = Number(captions?.values.y ?? CAPTIONS_DEFAULT_Y);
    if (Math.abs(y) < 1) return 'middle';
    return y < 0 ? 'top' : 'bottom';
  };

  const shown = cues
    .map((cue, index) => ({cue, index}))
    .filter(({cue}) =>
      cue.text.toLowerCase().includes(query.trim().toLowerCase()),
    );

  return (
    <div className="flex flex-col gap-3 px-2 py-2">
      <input
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        className="hidden"
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void importFile(file);
        }}
        ref={fileInput}
        type="file"
      />

      <TranscribeSection fps={fps} items={items} scene={scene} />

      {!captions ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-3 py-4 text-center">
          <p className="text-muted-foreground text-xs">
            This scene has no captions yet. Start one by hand, or import an .srt
            or .vtt file.
          </p>
          <div className="flex gap-2">
            <Button onClick={addLine} size="sm" variant="outline">
              <PlusIcon />
              Add a line
            </Button>
            <Button
              onClick={() => fileInput.current?.click()}
              size="sm"
              variant="outline"
            >
              <ExportIcon />
              Import
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-1.5">
            <Input
              aria-label="Find in captions"
              className="min-w-0 flex-1"
              onChange={event => setQuery(event.currentTarget.value)}
              placeholder="Find in captions"
              size="sm"
              type="search"
              value={query}
            />
            <Button
              aria-label="Add a line at the playhead"
              onClick={addLine}
              size="icon-sm"
              title="Add a line at the playhead"
              variant="ghost"
            >
              <PlusIcon />
            </Button>
          </div>

          <section aria-label="Style" className="flex flex-col gap-1.5">
            <h3 className="font-medium text-muted-foreground text-xs">Style</h3>
            <div className="grid grid-cols-4 gap-1.5">
              {STYLES.map(style => (
                <button
                  aria-label={style.title}
                  className="flex h-10 items-center justify-center rounded-md border bg-neutral-800 text-lg outline-none hover:border-ring focus-visible:ring-2 focus-visible:ring-ring"
                  key={style.title}
                  onClick={() =>
                    run('item.update', {id: captions.id, values: style.values})
                  }
                  style={{
                    color: String(style.values.fill),
                    fontWeight: Number(style.values.fontWeight),
                    WebkitTextStroke:
                      Number(style.values.lineWidth) > 0
                        ? `1px ${String(style.values.stroke)}`
                        : undefined,
                  }}
                  title={style.title}
                  type="button"
                >
                  {style.label}
                </button>
              ))}
            </div>
          </section>

          <section aria-label="Position" className="flex flex-col gap-1.5">
            <h3 className="font-medium text-muted-foreground text-xs">
              Position
            </h3>
            <SegmentedControl aria-label="Position" role="group" size="sm">
              {(['top', 'middle', 'bottom'] as const).map(where => {
                const pressed = currentPosition() === where;
                return (
                  <SegmentedControlItem
                    aria-pressed={pressed}
                    data-pressed={pressed ? '' : undefined}
                    key={where}
                    onClick={() => position(where)}
                  >
                    {where[0].toUpperCase() + where.slice(1)}
                  </SegmentedControlItem>
                );
              })}
            </SegmentedControl>
          </section>

          <section aria-label="Words" className="flex flex-col gap-1.5">
            <h3 className="font-medium text-muted-foreground text-xs">Words</h3>
            <SegmentedControl aria-label="Words" role="group" size="sm">
              {WORD_MODES.map(mode => {
                const pressed =
                  mode.display === 'line'
                    ? captions.values.display !== 'words'
                    : captions.values.display === 'words' &&
                      Number(captions.values.wordsAtOnce) === mode.count;
                return (
                  <SegmentedControlItem
                    aria-pressed={pressed}
                    data-pressed={pressed ? '' : undefined}
                    key={mode.label}
                    onClick={() =>
                      run('item.update', {
                        id: captions.id,
                        values:
                          mode.display === 'line'
                            ? {display: 'line'}
                            : {display: 'words', wordsAtOnce: mode.count},
                      })
                    }
                    title={mode.title}
                  >
                    {mode.label}
                  </SegmentedControlItem>
                );
              })}
            </SegmentedControl>
            <label className="flex items-center justify-between gap-2 text-xs">
              Highlight the word being spoken
              <Switch
                checked={captions.values.highlightWord === true}
                onCheckedChange={checked =>
                  run('item.update', {
                    id: captions.id,
                    values: {highlightWord: checked},
                  })
                }
              />
            </label>
          </section>

          <section aria-label="Lines" className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <h3 className="flex-1 font-medium text-muted-foreground text-xs">
                Lines ({cues.length})
              </h3>
              <button
                className="text-muted-foreground text-xs underline-offset-2 hover:underline"
                onClick={() => fileInput.current?.click()}
                type="button"
              >
                Import
              </button>
              {cues.length > 0 && (
                <button
                  className="text-muted-foreground text-xs underline-offset-2 hover:underline"
                  onClick={download}
                  type="button"
                >
                  Download .srt
                </button>
              )}
            </div>
            {shown.length === 0 && (
              <p className="py-1 text-muted-foreground text-xs">
                {cues.length === 0
                  ? 'No lines yet. Add one at the playhead with the plus.'
                  : 'No lines match.'}
              </p>
            )}
            <ol className="flex flex-col gap-1">
              {shown.map(({cue, index}) => (
                <CueRow
                  active={index === active}
                  cue={cue}
                  editing={editing === index}
                  key={`${index}-${cue.start}`}
                  onChange={update => change(index, update)}
                  onEdit={() => {
                    setEditing(index);
                    seek(cue);
                  }}
                  onRemove={() => {
                    setEditing(null);
                    setCues(cues.filter((_, at) => at !== index));
                  }}
                />
              ))}
            </ol>
          </section>
        </>
      )}

      {error && (
        <p className="text-destructive-foreground text-xs" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function CueRow({
  cue,
  active,
  editing,
  onEdit,
  onChange,
  onRemove,
}: {
  cue: Cue;
  active: boolean;
  editing: boolean;
  onEdit: () => void;
  onChange: (update: Partial<Cue>) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState(cue.text);
  const [last, setLast] = useState(cue.text);
  // Starts again from the line's text when it changes elsewhere.
  if (last !== cue.text) {
    setLast(cue.text);
    setDraft(cue.text);
  }

  return (
    <li
      className={cn(
        'group/cue flex flex-col gap-1 rounded-lg border px-2 py-1.5',
        active ? 'border-primary/60 bg-primary/8' : 'border-transparent',
        editing && 'border-ring',
      )}
    >
      <div className="flex items-center gap-2">
        <button
          className="font-mono text-muted-foreground text-xs tabular-nums hover:text-foreground"
          onClick={onEdit}
          title="Go to this line"
          type="button"
        >
          {timecode(cue.start)}
        </button>
        <span className="flex-1" />
        <button
          aria-label="Delete this line"
          className="text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover/cue:opacity-100 [&_svg]:size-3.5"
          onClick={onRemove}
          title="Delete this line"
          type="button"
        >
          <TrashIcon />
        </button>
      </div>
      <textarea
        aria-label={`Line at ${timecode(cue.start)}`}
        className="w-full resize-none bg-transparent text-sm outline-none"
        onBlur={() => {
          const text = draft.trim();
          if (text && text !== cue.text) onChange({text});
          else setDraft(cue.text);
        }}
        onChange={event => setDraft(event.currentTarget.value)}
        onFocus={onEdit}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        rows={Math.max(1, draft.split('\n').length)}
        value={draft}
      />
      {editing && (
        <div className="grid grid-cols-2 gap-2 text-muted-foreground text-xs">
          <label className="flex flex-col gap-1">
            Start (s)
            <NumberInput
              min={0}
              onChange={start =>
                start < cue.end && onChange({start, words: undefined})
              }
              step={0.1}
              value={cue.start}
            />
          </label>
          <label className="flex flex-col gap-1">
            End (s)
            <NumberInput
              min={0}
              onChange={end =>
                end > cue.start && onChange({end, words: undefined})
              }
              step={0.1}
              value={cue.end}
            />
          </label>
        </div>
      )}
    </li>
  );
}

/**
 * Makes captions from the sound of a video or audio item in the scene, when
 * the editor can transcribe.
 */
function TranscribeSection({
  scene,
  items,
  fps,
}: {
  scene: Scene;
  items: EditorItem[];
  fps: number;
}) {
  const transcribe = useTranscribe();
  const sources = items.filter(
    item =>
      item.scene === scene.name &&
      (item.type === 'video' || item.type === 'audio') &&
      typeof item.values.src === 'string' &&
      item.values.src !== '',
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!transcribe || sources.length === 0) return null;
  const source = sources.find(item => item.id === picked) ?? sources[0];

  const run = async () => {
    setWorking(true);
    setError(null);
    try {
      await transcribe(source.id, fps);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : String(thrown));
    }
    setWorking(false);
  };

  return (
    <section aria-label="Make captions" className="flex flex-col gap-1.5">
      <h3 className="font-medium text-muted-foreground text-xs">
        Make captions from speech
      </h3>
      <div className="flex items-center gap-1.5">
        <select
          aria-label="Video or sound to transcribe"
          className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs"
          onChange={event => setPicked(event.currentTarget.value)}
          value={source.id}
        >
          {sources.map(item => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <Button
          disabled={working}
          onClick={() => void run()}
          size="sm"
          variant="outline"
        >
          {working ? 'Transcribing…' : 'Transcribe'}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        Replaces this scene's captions with what is said, timed word by word.
      </p>
      {error && <p className="text-destructive-foreground text-xs">{error}</p>}
    </section>
  );
}
