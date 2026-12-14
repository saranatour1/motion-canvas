import browserTargets from '@motion-canvas/internal/vite/browser-targets';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: browserTargets,
    lib: {
      entry: 'src/main.tsx',
      formats: ['es'],
      fileName: 'main',
      // Vite 6+ names library CSS after the package; the docs load style.css.
      cssFileName: 'style',
    },
    outDir: '../docs/static/editor',
  },
  plugins: [preact()],
});
