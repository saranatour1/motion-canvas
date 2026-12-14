import type { EditorItem, ItemType } from '../items/types';

/** What an action may need beyond the items and its arguments. */
export interface ActionContext {
  /** A new unique id, for an item the action adds. */
  newId(): string;
  /**
   * The name the editor shows for a kind of item, such as "Rectangle" for
   * `rect`. Where the item types aren't known, as in a database function,
   * the type itself is used.
   */
  label?(type: string): string | undefined;
  /** The project's frame rate, to turn seconds into frames. */
  fps: number;
  sceneLength?(scene: string): number | undefined;
  /**
   * The editor's definition of a kind of item, such as how cutting off the
   * start of a video skips ahead in it. Actions that need it do less without.
   */
  itemType?(type: string): ItemType | undefined;
}

/**
 * A change anyone can make to a project: a person with a button or the
 * command palette, or an agent through a database function or MCP.
 *
 * @remarks
 * `apply` only reads and returns items, with no DOM, React or network, so the
 * same action runs in the browser and on the server. `Args` is a plain type:
 * a backend that takes actions from outside, such as a database function or
 * an MCP tool, checks them with its own validators, kept in step with it.
 */
export interface EditorAction<Args extends object = any> {
  /** A stable id, written `area.verb`, such as `video.trim`. */
  name: string;
  /** A short label for people, such as in the command palette. */
  title: string;
  /** What it does and what its arguments mean, for agents. */
  description: string;
  /**
   * The items after the change. Returning the same array means nothing
   * changed. Throw an `Error` with a message a person or agent can act on.
   */
  apply(
    items: readonly EditorItem[],
    args: Args,
    context: ActionContext,
  ): EditorItem[];
}

/** Defines an action, checking it against `EditorAction`. */
export function defineAction<Args extends object>(
  action: EditorAction<Args>,
): EditorAction<Args> {
  return action;
}
