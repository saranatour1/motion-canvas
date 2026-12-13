import type { Player } from '@saranatour1/core';
import { useEffect, useRef } from 'react';
import {
  ITEM_COMMANDS,
  type ItemCommands,
} from '../components/editor/ItemMenu';
import type { EditorItem } from '../items/types';
import type { ItemsStore } from '../items/useItems';
import { isTyping } from '../lib/utils';

const ITEMS_TYPE = 'application/x-motion-canvas-items';

const pressesControl = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest('[role="slider"], [role="switch"], [role="menuitem"]') !==
    null;

export function usePlaybackShortcut(player: Player | null) {
  useEffect(() => {
    if (!player) return;
    const handle = (event: KeyboardEvent) => {
      if (event.key !== ' ' || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (isTyping(event.target) || pressesControl(event.target)) return;
      event.preventDefault();
      if (event.type === 'keydown' && !event.repeat) player.togglePlayback();
    };
    window.addEventListener('keydown', handle);
    window.addEventListener('keyup', handle);
    return () => {
      window.removeEventListener('keydown', handle);
      window.removeEventListener('keyup', handle);
    };
  }, [player]);
}

export function useClipboardShortcuts({
  store,
  selectedIds,
  scene,
  selectMany,
}: {
  store: ItemsStore;
  selectedIds: string[];
  scene: string | null;
  selectMany: (ids: string[]) => void;
}) {
  const latest = useRef({ store, selectedIds, scene, selectMany });
  latest.current = { store, selectedIds, scene, selectMany };

  useEffect(() => {
    const selectedItems = () => {
      const { store, selectedIds } = latest.current;
      return store.items.filter(item => selectedIds.includes(item.id));
    };
    const ownsEvent = (event: Event) =>
      !isTyping(event.target) && !window.getSelection()?.toString();

    const copy = (event: ClipboardEvent) => {
      const items = selectedItems();
      if (!ownsEvent(event) || items.length === 0 || !event.clipboardData) {
        return;
      }
      event.preventDefault();
      event.clipboardData.setData(ITEMS_TYPE, JSON.stringify(items));
      event.clipboardData.setData(
        'text/plain',
        items.map(item => item.name).join('\n'),
      );
      if (event.type === 'cut') {
        latest.current.store.removeMany(items.map(item => item.id));
        latest.current.selectMany([]);
      }
    };

    const paste = (event: ClipboardEvent) => {
      const { store, scene, selectMany } = latest.current;
      const data = event.clipboardData?.getData(ITEMS_TYPE);
      if (!ownsEvent(event) || !data || !scene) return;
      event.preventDefault();
      selectMany(store.paste(JSON.parse(data) as EditorItem[], scene));
    };

    const duplicate = (event: KeyboardEvent) => {
      const { store, selectedIds, selectMany } = latest.current;
      if (
        event.key.toLowerCase() !== 'd' ||
        !(event.metaKey || event.ctrlKey) ||
        event.shiftKey ||
        event.altKey ||
        isTyping(event.target) ||
        selectedIds.length === 0
      ) {
        return;
      }
      event.preventDefault();
      selectMany(store.duplicateMany(selectedIds));
    };

    window.addEventListener('copy', copy);
    window.addEventListener('cut', copy);
    window.addEventListener('paste', paste);
    window.addEventListener('keydown', duplicate);
    return () => {
      window.removeEventListener('copy', copy);
      window.removeEventListener('cut', copy);
      window.removeEventListener('paste', paste);
      window.removeEventListener('keydown', duplicate);
    };
  }, []);
}

export function usePaletteKey(open: () => void) {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'k' ||
        !(event.metaKey || event.ctrlKey)
      ) {
        return;
      }
      event.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);
}

export function useSettingsKeys(open: (shortcuts: boolean) => void) {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      const settings =
        event.key === ',' && (event.metaKey || event.ctrlKey) && !event.altKey;
      if (!settings && (event.key !== '?' || isTyping(event.target))) return;
      event.preventDefault();
      latest.current(!settings);
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);
}

export function useItemCommandShortcuts(commands: ItemCommands) {
  const latest = useRef(commands);
  latest.current = commands;
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (isTyping(event.target)) return;
      const command = ITEM_COMMANDS.find(
        ({ code, shift }) => code === event.code && shift === event.shiftKey,
      );
      if (!command || !latest.current.available(command.id)) return;
      event.preventDefault();
      latest.current.run(command.id);
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);
}
