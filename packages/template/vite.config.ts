import markdown from '@motion-canvas/internal/vite/markdown-literals';
import preact from '@preact/preset-vite';
import {fileURLToPath} from 'url';
import {defineConfig, lazyPlugins} from 'vite-plus';
import ffmpeg from '../ffmpeg/server';
import motionCanvas from '../vite-plugin/src/main';

// Core and 2d only export their builds, so point at their sources by path.
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      {
        find: '@motion-canvas/ui',
        replacement: '@motion-canvas/ui/src/main.tsx',
      },
      {
        find: '@motion-canvas/2d/editor',
        replacement: source('../2d/src/editor'),
      },
      {
        find: '@motion-canvas/ffmpeg/lib/client',
        replacement: '@motion-canvas/ffmpeg/client',
      },
      {
        find: /@motion-canvas\/2d(\/lib)?/,
        replacement: source('../2d/src/lib'),
      },
      {find: '@motion-canvas/core', replacement: source('../core/src')},
    ],
  },
  plugins: lazyPlugins(() => [
    markdown(),
    preact({
      include: [
        /packages\/ui\/src\/(.*)\.tsx?$/,
        /packages\/2d\/src\/editor\/(.*)\.tsx?$/,
      ],
      // Since 2.10 `include` only scopes the Preact JSX transform when Babel is
      // on; otherwise the Motion Canvas JSX runtime is used for editor files.
      babel: {},
    }),
    motionCanvas({
      buildForEditor: true,
    }),
    ffmpeg(),
    {
      // @preact/preset-vite 2.10+ pre-bundles `preact`, which the Motion Canvas
      // plugin excludes. Drop it from `include` so the two don't conflict.
      name: 'keep-preact-excluded',
      config(config) {
        if (config.optimizeDeps?.include) {
          config.optimizeDeps.include = config.optimizeDeps.include.filter(
            id => id !== 'preact',
          );
        }
      },
    },
  ]),
  build: {
    minify: false,
    rolldownOptions: {
      output: {
        entryFileNames: '[name].js',
      },
    },
  },
});
