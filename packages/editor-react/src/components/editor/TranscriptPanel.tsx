import type { Player, Scene } from '@saranatour1/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type EditorActions, useEditorActions } from '../../actions/context';
import { useSceneFrameView } from '../../hooks/useSceneFrame';
import {
  type TranscriptWord,
  cutSpan,
  fileOf,
  takeParts,
  wordFrames,
} from '../../items/transcript';
import type { EditorItem } from '../../items/types';
import { useTranscribe, useTranscript } from '../../project/store';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';

const PAUSE = 1;

interface Selection {
  anchor: number;
  focus: number;
}

export function TranscriptPanel({
  player,
  scene,
  items,
  selectedId,
  onSelect,
}: {
  player: Player | null;
  scene: Scene | null;
  items: EditorItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const editor = useEditorActions();
  const sources = useMemo(
    () =>
      scene
        ? items.filter(item => item.scene === scene.name && fileOf(item))
        : [],
    [items, scene],
  );
  const selected = sources.find(item => item.id === selectedId);
  const [picked, setPicked] = useState<string | null>(null);
  const source =
    selected ?? sources.find(item => fileOf(item) === picked) ?? sources[0];
  const src = source ? fileOf(source) : null;
  const transcript = useTranscript(src);

  if (!editor || !scene || !player) {
    return <p className={note}>The transcript shows once the scene loads.</p>;
  }
  if (!source || !src) {
    return (
      <p className={note}>
        Add a video or sound with speech to this scene to edit it by its words.
      </p>
    );
  }
  const files = [...new Set(sources.map(fileOf))].flatMap(file =>
    file ? [sources.find(item => fileOf(item) === file)!] : [],
  );

  return (
    <div className="flex min-h-0 flex-col gap-2 px-2 py-2">
      {files.length > 1 && (
        <select
          aria-label="Video or sound"
          className="h-8 rounded-md border bg-background px-2 text-xs"
          onChange={event => {
            setPicked(event.currentTarget.value);
            onSelect(null);
          }}
          value={src}
        >
          {files.map(item => (
            <option key={item.id} value={fileOf(item)!}>
              {item.name}
            </option>
          ))}
        </select>
      )}
      {transcript === undefined ? (
        <p className={note}>Loading the transcript…</p>
      ) : transcript === null || transcript.words.length === 0 ? (
        <NoTranscript item={source} player={player} />
      ) : (
        <Words
          editor={editor}
          item={source}
          items={items}
          lines={transcript.lines}
          player={player}
          scene={scene}
          src={src}
          words={transcript.words}
        />
      )}
    </div>
  );
}

const note = 'px-2 py-1 text-muted-foreground text-xs';

function NoTranscript({ item, player }: { item: EditorItem; player: Player }) {
  const transcribe = useTranscribe();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    if (!transcribe || working) return;
    setWorking(true);
    setError(null);
    try {
      await transcribe(item.id, player.status.fps);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : String(thrown));
    }
    setWorking(false);
  };
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-3 py-4 text-center">
      <p className="text-muted-foreground text-xs">
        {item.name} has no transcript yet. Ask an agent to transcribe it with
        set_transcript, which keeps the ums
        {transcribe ? ', or transcribe it here.' : '.'}
      </p>
      {transcribe && (
        <Button onClick={() => void run()} size="sm" variant="outline">
          {working ? 'Transcribing…' : 'Transcribe'}
        </Button>
      )}
      {error && <p className="text-destructive-foreground text-xs">{error}</p>}
    </div>
  );
}

function Words({
  editor,
  player,
  scene,
  items,
  item,
  src,
  words,
  lines,
}: {
  editor: EditorActions;
  player: Player;
  scene: Scene;
  items: EditorItem[];
  item: EditorItem;
  src: string;
  words: TranscriptWord[];
  lines: number[];
}) {
  const fps = player.status.fps;
  const sceneLength = Math.max(scene.lastFrame - scene.firstFrame, 1);
  const parts = useMemo(
    () => takeParts(items, scene.name, src, sceneLength, fps),
    [items, scene.name, src, sceneLength, fps],
  );
  const placed = useMemo(
    () => words.map(word => wordFrames(parts, word, fps)),
    [words, parts, fps],
  );
  const [selection, setSelection] = useState<Selection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dragging = useRef(false);
  const view = useRef<HTMLDivElement>(null);

  const playing = useSceneFrameView(player, scene, frame =>
    speaking(placed, frame),
  );

  useEffect(() => {
    if (playing < 0 || player.onStateChanged.current.paused) return;
    view.current
      ?.querySelector(`[data-word="${playing}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [playing, player]);

  useEffect(() => {
    const stop = () => {
      dragging.current = false;
    };
    window.addEventListener('pointerup', stop);
    return () => window.removeEventListener('pointerup', stop);
  }, []);

  const range = selection && {
    first: Math.min(selection.anchor, selection.focus),
    last: Math.max(selection.anchor, selection.focus),
  };
  const chosen = range ? placed.slice(range.first, range.last + 1) : [];
  const allCut = chosen.length > 0 && chosen.every(at => at === null);
  const anyKept = chosen.some(at => at !== null);

  const run = (name: string, args: Record<string, unknown>) => {
    try {
      editor.run(name, args);
      setError(null);
      setSelection(null);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : String(thrown));
    }
  };

  const cut = () => {
    if (!range || !anyKept) return;
    run('transcript.cut', {
      item: item.id,
      ranges: keptRuns(placed, range.first, range.last).map(([first, last]) =>
        cutSpan(words, first, last),
      ),
    });
  };

  const restore = () => {
    if (!range) return;
    const span = cutSpan(words, range.first, range.last);
    run('transcript.restore', {
      item: item.id,
      ...span,
      words: words.slice(range.first, range.last + 1),
    });
  };

  const seek = (index: number) => {
    const at = placed[index];
    if (at) player.requestSeek(scene.firstFrame + Math.ceil(at.start));
  };

  const cutSeconds = parts.length
    ? words.reduce(
        (sum, word, index) =>
          placed[index] ? sum : sum + (word.end - word.start),
        0,
      )
    : 0;

  return (
    <>
      <div className="flex h-8 items-center gap-1.5">
        {range ? (
          <>
            {anyKept && (
              <Button onClick={cut} size="sm" variant="outline">
                Cut
              </Button>
            )}
            {allCut && (
              <Button onClick={restore} size="sm" variant="outline">
                Restore
              </Button>
            )}
            <span className="text-muted-foreground text-xs">
              {range.last - range.first + 1} words
            </span>
          </>
        ) : (
          <span className="text-muted-foreground text-xs">
            {words.length} words
            {cutSeconds > 0 && `, ${cutSeconds.toFixed(1)} s of speech cut`}
          </span>
        )}
      </div>
      {error && <p className="text-destructive-foreground text-xs">{error}</p>}
      <div
        aria-label="Transcript"
        className="flex flex-col gap-2 rounded-md px-1 text-sm leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onKeyDown={event => {
          if (event.key === 'Backspace' || event.key === 'Delete') {
            event.preventDefault();
            if (allCut) restore();
            else cut();
          } else if (event.key === 'Escape') {
            setSelection(null);
          }
        }}
        ref={view}
        role="textbox"
        tabIndex={0}
      >
        {lineRanges(lines, words.length).map(([first, last]) => (
          <p key={first}>
            {words.slice(first, last).map((word, offset) => {
              const index = first + offset;
              const pause = index > 0 ? word.start - words[index - 1].end : 0;
              const inside =
                range !== null && index >= range.first && index <= range.last;
              return (
                <span key={index}>
                  {pause >= PAUSE && offset > 0 && (
                    <span className="mx-0.5 rounded bg-muted px-1 text-muted-foreground text-xs">
                      {pause.toFixed(1)} s
                    </span>
                  )}
                  <span
                    className={cn(
                      'cursor-text rounded-sm px-px',
                      placed[index] === null &&
                        'text-muted-foreground line-through',
                      word.filler &&
                        placed[index] !== null &&
                        'underline decoration-dotted underline-offset-4',
                      index === playing && 'bg-primary/20',
                      inside && 'bg-primary text-primary-foreground',
                    )}
                    data-word={index}
                    onPointerDown={event => {
                      dragging.current = true;
                      setSelection(
                        event.shiftKey && selection
                          ? { anchor: selection.anchor, focus: index }
                          : { anchor: index, focus: index },
                      );
                      if (!event.shiftKey) seek(index);
                    }}
                    onPointerEnter={() => {
                      if (dragging.current && selection) {
                        setSelection({
                          anchor: selection.anchor,
                          focus: index,
                        });
                      }
                    }}
                  >
                    {word.text}
                  </span>{' '}
                </span>
              );
            })}
          </p>
        ))}
      </div>
    </>
  );
}

function speaking(
  placed: readonly ({ start: number; end: number } | null)[],
  frame: number,
) {
  let found = -1;
  for (const [index, at] of placed.entries()) {
    if (!at) continue;
    if (at.start > frame) break;
    found = index;
  }
  return found;
}

function lineRanges(lines: readonly number[], count: number) {
  const starts = lines.length ? lines : [0];
  return starts.map(
    (first, index) => [first, starts[index + 1] ?? count] as const,
  );
}

function keptRuns(
  placed: readonly ({ start: number; end: number } | null)[],
  first: number,
  last: number,
) {
  const runs: [number, number][] = [];
  for (let index = first; index <= last; index++) {
    if (!placed[index]) continue;
    const run = runs.at(-1);
    if (run && run[1] === index - 1) run[1] = index;
    else runs.push([index, index]);
  }
  return runs;
}
