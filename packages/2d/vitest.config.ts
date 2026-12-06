import markdownLiterals from '@motion-canvas/internal/vite/markdown-literals';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite-plus';

export default defineConfig({
  plugins: [markdownLiterals()],
  resolve: {
    alias: [
      {
        // Tests compile JSX against @motion-canvas/2d/lib, the JSX import source.
        // Point it at the sources so tests don't need a build.
        find: /^@motion-canvas\/2d\/lib/,
        replacement: fileURLToPath(new URL('./src/lib', import.meta.url)),
      },
    ],
  },
  test: {
    include: ['./src/lib/**/*.test.*'],
    environment: 'jsdom',
  },
});
