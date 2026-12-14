import { createContext, useContext } from 'react';
import type { EditorAction } from './types';

/** The actions an editor offers, and a way to run one on the open project. */
export interface EditorActions {
  actions: readonly EditorAction[];
  /**
   * Runs an action by name, as one undo step. Throws when there is no such
   * action, or when the action refuses its arguments.
   */
  run(name: string, args: Record<string, unknown>): void;
}

export const EditorActionsContext = createContext<EditorActions | null>(null);

/**
 * The open editor's actions, for UI inside it such as a command palette.
 * `null` outside an editor.
 */
export function useEditorActions() {
  return useContext(EditorActionsContext);
}
