import browserTargets from '@motion-canvas/internal/vite/browser-targets';
import preact from '@preact/preset-vite';
import * as fs from 'fs';
import { fileURLToPath } from 'url';
import { defineConfig, lazyPlugins } from 'vite-plus';
import dts from 'vite-plugin-dts';

export default defineConfig({
  resolve: {
    alias: {
      '@saranatour1/ui': '/src/main.tsx',
      '@saranatour1/2d/editor': fileURLToPath(
        // 2d only exports its build, so point at its sources by path.
        new URL('../2d/src/editor', import.meta.url),
      ),
    },
  },
  build: {
    target: browserTargets,
    lib: {
      entry: 'src/main.tsx',
      formats: ['es'],
      fileName: 'main',
      // Vite 6+ names library CSS after the package; the editor loads style.css.
      cssFileName: 'style',
    },
    rolldownOptions: {
      external: [/^@saranatour1\/core/, /^@?preact/],
    },
  },
  plugins: lazyPlugins(async () => [
    preact(),
    dts({
      // NOTE: consider enabling it always once api-extractor can generate
      // declaration maps: https://github.com/microsoft/rushstack/issues/1886
      rollupTypes: process.env.CI === 'true',
      // The plugin gives API Extractor the folder of the workspace's
      // `typescript`, the @typescript/typescript6 wrapper, which has no lib
      // files. Without them the roll-up fails on DOM types like Keyframe. Let
      // API Extractor use the lib files of the TypeScript it ships with.
      rollupOptions: { typescriptCompilerFolder: undefined },
    }),
    {
      name: 'copy-files',
      async buildStart() {
        this.emitFile({
          type: 'asset',
          fileName: 'editor.html',
          source: await fs.promises.readFile('./editor.html'),
        });
      },
    },
  ]),
});
