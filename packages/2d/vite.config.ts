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
  pack: [
    {
      // The published library: one module per source file.
      name: 'lib',
      entry: [
        'src/lib/**/*.{ts,tsx}',
        '!src/lib/**/*.test.*',
        '!src/lib/**/__tests__/**',
        '!src/lib/**/*.d.ts',
      ],
      root: 'src/lib',
      unbundle: true,
      report: false,
      outDir: 'lib',
      platform: 'neutral',
      target: 'es2020',
      tsconfig: 'src/lib/tsconfig.build.json',
      // JSX compiles to imports of this package's own jsx-runtime.
      deps: {neverBundle: [/^@motion-canvas\//]},
      sourcemap: true,
      // TypeScript 5.4 drops declaration maps when emitting declarations
      // this way. 5.5 and later keep them.
      dts: {sourcemap: false},
      plugins: [markdownLiterals()],
    },
    {
      // The editor plugin, in one file. It imports `./index.css`, which is
      // empty in the sources and holds the compiled styles once built.
      name: 'editor',
      entry: {index: 'src/editor/index.ts'},
      outDir: 'editor',
      platform: 'browser',
      target: 'es2020',
      tsconfig: 'src/editor/tsconfig.build.json',
      sourcemap: true,
      dts: false,
      deps: {
        neverBundle: [/^@motion-canvas\//, /^@?preact/, './index.css'],
        onlyBundle: ['clsx'],
      },
      css: {fileName: 'index.css'},
    },
    {
      // One minified file, which the docs load in the browser for their live
      // examples. Core is loaded separately.
      name: 'bundle',
      entry: {index: 'src/lib/index.ts'},
      outDir: 'dist',
      platform: 'browser',
      target: 'es2020',
      tsconfig: 'src/lib/tsconfig.json',
      // Bundle the JSX runtime from the sources rather than this package.
      alias: {
        // eslint-disable-next-line @typescript-eslint/naming-convention
        '@motion-canvas/2d/lib': fileURLToPath(
          new URL('./src/lib', import.meta.url),
        ),
        // MathJax's SVG output imports its default font as a fallback. The Latex
        // node uses the TeX font, so the TeX font stands in for the default and
        // the default font's data stays out of the bundle.
        // eslint-disable-next-line @typescript-eslint/naming-convention
        '#default-font/svg/default.js':
          '@mathjax/mathjax-tex-font/js/svg/default.js',
      },
      deps: {
        neverBundle: ['@motion-canvas/core'],
        alwaysBundle: [/^(?!@motion-canvas\/core$)/],
        onlyBundle: false,
      },
      minify: true,
      sourcemap: true,
      dts: false,
      plugins: [markdownLiterals()],
    },
  ],
});
