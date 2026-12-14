import type { SidebarOpenState } from './components/ui/sidebar';
import { usePersistentState } from './hooks/usePersistentState';
import {
  defaultTimelineTracks,
  parseTimelineTracks,
  type TimelineTracks,
} from './timelineTracks';

/** Choices about how the editor looks and works, saved in the browser. */
export interface EditorSettings {
  /** `system` follows the light or dark setting of the system. */
  theme: 'system' | 'dark' | 'light';
  sidebars: SidebarOpenState;
  /** Puts the inspector on the left and the scenes and items on the right. */
  swapSidebars: boolean;
  /** What a closed sidebar leaves: a rail of icons, or nothing. */
  collapseTo: 'icon' | 'offcanvas';
  /** `system` follows the light or dark setting of the system. */
  viewportBackground: 'system' | 'dark' | 'light' | 'checker';
  showSelection: boolean;
  /** The layer new items go on. */
  newItemLayer: 'front' | 'back';
  /** Rounds dragged positions to this step, in pixels. 0 turns it off. */
  snap: number;
  showTimeline: boolean;
  /** Folds the timeline down to its header, leaving more room above. */
  timelineCollapsed: boolean;
  /** Which timeline tracks show, in what order, and which are collapsed. */
  timelineTracks: TimelineTracks;
}

export const defaultSettings: EditorSettings = {
  theme: 'system',
  sidebars: { left: true, right: true },
  swapSidebars: false,
  collapseTo: 'icon',
  viewportBackground: 'system',
  showSelection: true,
  newItemLayer: 'front',
  snap: 0,
  showTimeline: true,
  timelineCollapsed: false,
  timelineTracks: defaultTimelineTracks,
};

const SETTINGS_KEY = 'motion-canvas-editor:settings';

function parseSettings(stored: unknown): EditorSettings | null {
  if (!stored || typeof stored !== 'object') return null;
  const settings = { ...defaultSettings } as Record<string, unknown>;
  // Keeping only stored values of the right type, so an old or edited entry
  // can't break the editor.
  for (const [key, value] of Object.entries(stored)) {
    const fallback = settings[key];
    if (fallback === undefined) continue;
    if (key === 'sidebars') {
      const sidebars = value as Partial<SidebarOpenState> | null;
      settings.sidebars = {
        left: sidebars?.left !== false,
        right: sidebars?.right !== false,
      };
    } else if (key === 'timelineTracks') {
      settings.timelineTracks = parseTimelineTracks(value);
    } else if (typeof value === typeof fallback) {
      settings[key] = value;
    }
  }
  return settings as unknown as EditorSettings;
}

export function useEditorSettings() {
  return usePersistentState<EditorSettings>(
    SETTINGS_KEY,
    defaultSettings,
    parseSettings,
  );
}
