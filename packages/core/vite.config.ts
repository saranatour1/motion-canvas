import markdownLiterals from '@motion-canvas/internal/vite/markdown-literals';
import { defineConfig } from 'vite-plus';
import { playwright } from 'vite-plus/test/browser-playwright';

export default defineConfig({
  plugins: [markdownLiterals()],
  test: {
    // Run in headless Chromium, so the tests get the real DOM, canvas and
    // WebGL APIs.
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [{ browser: 'chromium' }],
    },
  },
  pack: [
    {
      // The published library: one module per source file.
      name: 'lib',
      entry: ['src/**/*.ts', '!src/**/*.test.ts', '!src/**/*.d.ts'],
      unbundle: true,
      report: false,
      outDir: 'lib',
      platform: 'neutral',
      target: 'es2020',
      tsconfig: 'tsconfig.build.json',
      sourcemap: true,
      // TypeScript 5.4 drops declaration maps when emitting declarations
      // this way. 5.5 and later keep them.
      dts: { sourcemap: false },
      plugins: [markdownLiterals()],
    },
    {
      // One minified file with its dependencies, which the docs load in the
      // browser for their live examples.
      name: 'bundle',
      entry: { index: 'src/index.ts' },
      outDir: 'dist',
      platform: 'browser',
      target: 'es2020',
      minify: true,
      sourcemap: true,
      dts: false,
      deps: { alwaysBundle: ['chroma-js'], onlyBundle: ['chroma-js'] },
      plugins: [markdownLiterals()],
    },
  ],
});
