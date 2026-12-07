/// <reference types="vite-plus/test" />

import motionCanvas from '@motion-canvas/vite-plugin';
import {defineConfig, lazyPlugins} from 'vite-plus';

export default defineConfig({
  plugins: lazyPlugins(() => [
    motionCanvas({
      project: ['./tests/project.ts'],
    }),
  ]),
  test: {
    testTimeout: 60000,
    // Each test file starts a dev server for the same project, and the servers
    // share Vite's dependency cache. Run at the same time, one server can
    // replace dependencies that the other's page is still loading, which
    // leaves that page broken.
    fileParallelism: false,
  },
});
