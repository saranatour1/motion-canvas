import browserTargets from '@motion-canvas/internal/vite/browser-targets';
import * as fs from 'fs';
import { defineConfig, lazyPlugins } from 'vite-plus';

// `vp build` makes `dist/main.js`, which imports core and is meant for
// bundlers. `vp build --mode standalone` makes `dist/standalone.js`, which
// includes core, so a plain HTML page can load it with no bundler or import
// map.
export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone';
  return {
    build: {
      target: browserTargets,
      // The standalone build runs second and must keep `dist/main.js`.
      emptyOutDir: !standalone,
      lib: {
        entry: 'src/main.ts',
        formats: ['es'],
        fileName: standalone ? 'standalone' : 'main',
      },
      rolldownOptions: {
        external: standalone ? [] : ['@saranatour1/core'],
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
  };
});
