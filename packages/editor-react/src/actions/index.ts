// The actions people and agents can run on a project. Pure, like
// `project/operations.ts`: exported at `@motion-canvas/editor-react/actions`
// for the server.
export {
  addItem,
  builtinActions,
  removeItem,
  setCaptions,
  setClip,
  trimVideo,
  updateItem,
} from './builtin';
export {type ActionContext, type EditorAction, defineAction} from './types';
