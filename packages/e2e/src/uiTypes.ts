import type { EditorPlugin, makeEditorPlugin } from '@saranatour1/ui';

/**
 * Fails the type check when the built types of `@saranatour1/ui` lose their
 * exports. In CI the package ships one rolled-up declaration file, and a
 * broken roll-up still builds.
 */
export type UiTypes = [EditorPlugin, typeof makeEditorPlugin];
