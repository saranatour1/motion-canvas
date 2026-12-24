// The actions people and agents can run on a project. Pure, like
// `project/operations.ts`: exported at `@motion-canvas/editor-react/actions`
// for the server.
export {
  type ActionValue,
  type AddItemArgs,
  addItem,
  builtinActions,
  type CutRangeArgs,
  cutRangeAction,
  type FreezeFrameArgs,
  freezeFrameAction,
  type RetimeRangeArgs,
  retimeRangeAction,
  type RippleDeleteArgs,
  rippleDeleteAction,
  type RemoveItemArgs,
  removeItem,
  type SetCaptionsArgs,
  setCaptions,
  type SetClipArgs,
  type SplitClipArgs,
  splitClipAction,
  type StyleCaptionsArgs,
  styleCaptions,
  setClip,
  type TrimVideoArgs,
  trimVideo,
  type UpdateItemArgs,
  updateItem,
} from './builtin';
export {
  type AnimateArgs,
  animate,
  animationPresets,
  easingNames,
  type KeyframeArgs,
  type RemoveKeyframesArgs,
  removeKeyframes,
  type SetKeyframesArgs,
  setKeyframes,
} from './animation';
export {
  type ArrangeItemsArgs,
  type GroupItemsArgs,
  type UngroupItemsArgs,
  arrangeItems,
  groupItems,
  ungroupItems,
} from './arrange';
export { arrangeTargets } from '../items/groups';
export { type SetEffectArgs, effectCatalog, setEffect } from './effects';
export {
  ORIGINAL_SRC_KEY,
  type RemoveBackgroundArgs,
  removeBackground,
} from './background';
export {
  type AddDiagramArgs,
  type AddDiagramShapeArgs,
  addDiagram,
  addDiagramShape,
  diagramDirections,
  diagramLines,
} from './diagram';
export {
  type MakeVerticalArgs,
  makeVertical,
  type StyleRecordingArgs,
  backdropLooks,
  styleRecording,
  type SetZoomsArgs,
  setZooms,
  type ZoomRecordingArgs,
  zoomRecording,
} from './recording';
export {
  type AddSketchArgs,
  type DrawSketchArgs,
  type FollowPathArgs,
  type PointWithSketchArgs,
  type ScribbleWipeArgs,
  addSketch,
  drawSketch,
  followPath,
  pointWithSketch,
  pointerLooks,
  scribbleWipe,
  sketchDrawModes,
  sketchPaces,
  sketchShapes,
} from './sketch';
export {
  type CloseScriptGapsArgs,
  type LineUpScriptArgs,
  type WriteScriptArgs,
  closeScriptGapsAction,
  lineUpScriptAction,
  writeScriptAction,
} from './script';
export {
  type CutWordsArgs,
  type KeepCutsArgs,
  type RestoreWordsArgs,
  type SuggestCutsArgs,
  cutWordsAction,
  keepCutsAction,
  restoreWordsAction,
  suggestCutsAction,
} from './transcript';
export { choicesOf, cutKinds, suggestCuts } from '../items/cuts';
export { cutSpan, takeParts } from '../items/transcript';
export { type ActionContext, type EditorAction, defineAction } from './types';
export { findItem } from '../items/find';
export { verticalLayouts } from '../items/vertical';
