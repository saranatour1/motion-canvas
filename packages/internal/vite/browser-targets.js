// The browsers Motion Canvas supports: Vite 8's default build target,
// 'baseline-widely-available', written out so a Vite upgrade can't change it
// unnoticed. The vite-plugin keeps its own copy in src/partials/projects.ts,
// because it's published and this package isn't.
module.exports = [
  'chrome111',
  'edge111',
  'firefox114',
  'safari16.4',
  'ios16.4',
];
