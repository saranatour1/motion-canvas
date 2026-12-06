import browserTargets from '@motion-canvas/internal/vite/browser-targets';
import * as fs from 'fs';
import {defineConfig, lazyPlugins} from 'vite-plus';

export default defineConfig({
  build: {
    target: browserTargets,
    lib: {
      entry: 'src/main.ts',
      formats: ['es'],
      fileName: 'main',
    },
    rolldownOptions: {
      external: ['@motion-canvas/core'],
    },
  },
  plugins: lazyPlugins(() => [
    {
      name: 'template',
      load(id) {
        if (id === '\0virtual:template') {
          return fs.readFileSync('../template/dist/project.js').toString();
        }
      },
    },
  ]),
});
