import markdownLiterals from '@motion-canvas/internal/vite/markdown-literals';
import {defineConfig} from 'vite-plus';

export default defineConfig({
  plugins: [markdownLiterals()],
  test: {
    include: ['./src/lib/**/*.test.*'],
    environment: 'jsdom',
  },
});
