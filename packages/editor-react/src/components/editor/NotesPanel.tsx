import type { Scene } from '@saranatour1/core';
import { useId } from 'react';
import { SCRIPT_TYPE, sceneScript, scriptParts } from '../../items/script';
import type { ItemType } from '../../items/types';
import type { ItemsStore } from '../../items/useItems';

const parts = new Intl.PluralRules(undefined);

export function NotesPanel({
  scene,
  store,
  itemTypes,
  canEdit,
}: {
  scene: Scene | null;
  store: ItemsStore;
  itemTypes: ItemType[];
  canEdit: boolean;
}) {
  const id = useId();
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
  const count = scriptParts(text).length;

  const write = (next: string) => {
    if (script) store.setValues(script.id, { text: next }, 0);
    else store.add(type, scene.name, 'back', { text: next });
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
      <p className="px-1 text-muted-foreground text-xs">
        {count === 0
          ? 'Shown as a teleprompter while you record.'
          : `${count} ${parts.select(count) === 'one' ? 'part' : 'parts'}, shown as a teleprompter while you record.`}
      </p>
    </div>
  );
}
