// The 2D node classes the editor adds items with. This is a second entry of
// the project bundle, so the classes come from the same copy of the 2D library
// as the project's scenes, and their nodes can join those scenes.
export {
  Circle,
  Code,
  CubicBezier,
  Grid,
  Html,
  Img,
  Line,
  Path,
  Polygon,
  Rect,
  Txt,
  Video,
} from '@saranatour1/2d';
export { Backdrop } from './Backdrop';
export { SceneCode } from './SceneCode';
export { CaptionText } from './CaptionText';
export { DiagramShape } from './DiagramShape';
export { TextBox } from './TextBox';
export * as motion from './motion';

// Latex brings MathJax and its fonts, about 1.9 MB, so it is a separate chunk
// that loads the first time a LaTeX item is added or opened.
export const Latex = {
  load: () =>
    import('@saranatour1/2d/lib/components/Latex').then(module => module.Latex),
};
