/// <reference types="vite-plus/test" />

import motionCanvas from '@motion-canvas/vite-plugin';
import {defineConfig, lazyPlugins} from 'vite-plus';

export default defineConfig({
  plugins: lazyPlugins(() => [
    motionCanvas.default({
      project: ['./tests/project.ts'],
    }),
  ]),
  test: {
    testTimeout: 60000,
  },
});
