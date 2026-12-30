export { Editor, type EditorProps } from './components/editor/Editor';
export {
  EDITOR_LOG,
  type EditorLog,
  type LogLevel,
  describeError,
  logEvent,
  reportError,
} from './report';
export type { Account } from './components/editor/TopBar';
export type {
  ProjectSummary,
  ProjectsMenu,
  SharedProject,
} from './components/editor/ProjectsView';
export { defaultItemTypes } from './items/defaults';
export { fittedSceneLength } from './hooks/useSceneLength';
export { easingOptions } from './items/easings';
export { valuesAt } from './items/keyframes';
export type {
  EasingName,
  EditorItem,
  ItemField,
  ItemType,
  ItemValue,
  ItemValues,
  Keyframe,
  LazyNodeConstructor,
  NodeConstructor,
  NodeLibrary,
  SceneNode,
} from './items/types';
export type {
  CodeAttribute,
  CodeElement,
  CodeScene,
  CodeSceneSpot,
  CodeShape,
  CodeTransition,
  CodeTween,
  CodeValue,
  SceneRunnerReply,
  SceneRunnerRequest,
} from './items/sceneRunner';
export { type EditorSettings, defaultSettings } from './settings';
export {
  PROJECT_SCHEMA_VERSION,
  type ProjectDocument,
  parseProjectDocument,
} from './project/document';
export type {
  ActivityDiff,
  ActivityEntry,
  ActivityHistory,
  AgentCheckpoint,
  AgentCheckpoints,
  AgentStep,
  ClipStatus,
  ClipSuggestion,
  MediaFile,
  ProjectClips,
  ProjectStore,
  ProjectVersion,
  ProjectVersions,
  StoredProject,
  TranscribeItem,
  UploadMedia,
  WatchTranscript,
  UploadProgress,
  VersionPoster,
} from './project/store';
export { activityKey } from './project/store';
export type { Transcript, TranscriptWord } from './items/transcript';
export type {
  BoardEvent,
  BoardIssue,
  BoardMember,
  IssueChange,
  IssueReview,
  IssueStatus,
  NewIssue,
  TaskBoard,
} from './project/board';
export {
  applyOperations,
  diffItems,
  type IdentifiedItem,
  type ItemOperation,
} from './project/operations';
export type { SyncStatus } from './items/useItems';
export {
  type ActionContext,
  type EditorAction,
  builtinActions,
  defineAction,
} from './actions';
export { type EditorActions, useEditorActions } from './actions/context';
export { canRenderVideo } from './export/support';
export {
  ShareButton,
  agentBrief,
  someoneWithYou,
  useNow,
  type ProjectSession,
  type SessionPerson,
  type SessionRole,
  type SessionState,
  type SharedOrg,
} from './components/editor/ShareButton';
export {
  type LiveCursor,
  type LiveCursors,
} from './components/editor/liveCursors';
