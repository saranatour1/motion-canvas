import browserTargets from '@motion-canvas/internal/vite/browser-targets';
import preact from '@preact/preset-vite';
import * as fs from 'fs';
import {fileURLToPath} from 'url';
import {defineConfig, lazyPlugins} from 'vite-plus';
import dts from 'vite-plugin-dts';

export default defineConfig({
  resolve: {
    alias: {
      // eslint-disable-next-line @typescript-eslint/naming-convention
      '@motion-canvas/ui': '/src/main.tsx',
      // eslint-disable-next-line @typescript-eslint/naming-convention
      '@motion-canvas/2d/editor': fileURLToPath(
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
      external: [/^@motion-canvas\/core/, /^@?preact/],
    },
  },
  plugins: lazyPlugins(async () => [
    preact(),
    dts({
      // NOTE: consider enabling it always once api-extractor can generate
      // declaration maps: https://github.com/microsoft/rushstack/issues/1886
      rollupTypes: process.env.CI === 'true',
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
