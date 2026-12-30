import type { Player, Scene } from '@saranatour1/core';
import { useId, useState } from 'react';
import { useEditorActions } from '../../actions/context';
import { closeScriptGapsAction, scriptGaps } from '../../actions/script';
import {
  SCRIPT_PART_TYPE,
  SCRIPT_TYPE,
  sceneScript,
  scriptParts,
} from '../../items/script';
import type { ItemType } from '../../items/types';
import type { ItemsStore } from '../../items/useItems';
import { cn, timecode } from '../../lib/utils';
import { Button } from '../ui/button';

const parts = new Intl.PluralRules(undefined);

const WELL_HEARD = 0.6;

export function NotesPanel({
  scene,
  player,
  store,
  itemTypes,
  canEdit,
  onSelect,
  onReadThrough,
}: {
  scene: Scene | null;
  player: Player | null;
  store: ItemsStore;
  itemTypes: ItemType[];
  canEdit: boolean;
  onSelect: (id: string | null) => void;
  onReadThrough?: () => void;
}) {
  const id = useId();
  const editor = useEditorActions();
  const [error, setError] = useState<string | null>(null);
  const type = itemTypes.find(other => other.type === SCRIPT_TYPE);
  if (!scene || !type) {
    return (
      <p className="px-4 py-3 text-muted-foreground text-xs">
        Speaker notes can be written once the scene has loaded.
      </p>
    );
  }
  const script = sceneScript(store.items, scene.name);
  const text = String(script?.values.text ?? '');
  const written = scriptParts(text);
  const count = written.length;
  const marked = store.items.filter(
    item => item.type === SCRIPT_PART_TYPE && item.scene === scene.name,
  );
  const markOf = (part: number) =>
    marked.find(item => Number(item.values.part) === part + 1);
  const gaps = scriptGaps(store.items, scene.name);
  const fps = player?.status.fps ?? 60;

  const write = (next: string) => {
    if (script) store.setValues(script.id, { text: next }, 0);
    else store.add(type, scene.name, 'back', { text: next });
  };

  const closeGaps = () => {
    try {
      editor?.run(closeScriptGapsAction.name, { scene: scene.name });
      setError(null);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : String(thrown));
    }
  };

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <label className="sr-only" htmlFor={id}>
        Speaker notes
      </label>
      <textarea
        className="min-h-48 flex-1 resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24"
        id={id}
        onChange={event => write(event.currentTarget.value)}
        placeholder={
          'What you’ll say while you record. It never shows in the video.\n\nA blank line starts the next part.'
        }
        readOnly={!canEdit}
        value={text}
      />
      {marked.length > 0 ? (
        <section aria-label="Recorded parts" className="flex flex-col gap-1">
          <ol className="flex flex-col">
            {written.map((part, index) => {
              const mark = markOf(index);
              const heard = Number(mark?.values.heard ?? 0);
              return (
                <li key={index}>
                  <button
                    className="flex w-full items-baseline gap-2 rounded-md px-1 py-1 text-left text-xs hover:bg-accent"
                    onClick={() => {
                      if (!mark?.clip || !player) return;
                      player.requestSeek(scene.firstFrame + mark.clip.start);
                      onSelect(mark.id);
                    }}
                    type="button"
                  >
                    <span className="w-4 shrink-0 text-muted-foreground tabular-nums">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{part}</span>
                    <span
                      className={cn(
                        'shrink-0 tabular-nums',
                        !mark
                          ? 'text-destructive-foreground'
                          : heard < WELL_HEARD
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-muted-foreground',
                      )}
                    >
                      {!mark?.clip
                        ? 'Not heard'
                        : heard < WELL_HEARD
                          ? `Said differently, ${timecode(mark.clip.start / fps)}`
                          : timecode(mark.clip.start / fps)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          {canEdit && gaps.length > 0 && (
            <Button onClick={closeGaps} size="xs" variant="outline">
              Close the gaps between parts
            </Button>
          )}
          {error && (
            <p className="px-1 text-destructive-foreground text-xs">{error}</p>
          )}
        </section>
      ) : (
        <p className="px-1 text-muted-foreground text-xs">
          {count === 0
            ? 'Shown as a teleprompter while you record.'
            : `${count} ${parts.select(count) === 'one' ? 'part' : 'parts'}, shown as a teleprompter while you record.`}
        </p>
      )}
      {count > 0 && onReadThrough && (
        <Button
          onClick={onReadThrough}
          size="xs"
          title="Shows the script over the canvas and moves on at reading pace"
          variant="outline"
        >
          Read through
        </Button>
      )}
    </div>
  );
}
