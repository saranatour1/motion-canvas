import { fileURLToPath } from 'url';
import { defineConfig } from 'vite-plus';

const path = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));

const withoutLatex = {
  name: 'scene-runner-without-latex',
  load(id: string) {
    if (!/[\\/]2d[\\/]lib[\\/]components[\\/]Latex\.js$/.test(id)) return null;
    return 'export class Latex { constructor() { throw new Error("LaTeX is not available in scene code."); } }';
  },
};

export default defineConfig({
  plugins: [withoutLatex],
  root: path('./runner'),
  publicDir: path('./runner/public'),
  build: {
    outDir: path('./public/scene-runner'),
    emptyOutDir: true,
    minify: true,
    lib: {
      entry: path('./runner/runner.ts'),
      formats: ['iife'],
      name: 'sceneRunner',
      fileName: () => 'runner.js',
    },
  },
});
