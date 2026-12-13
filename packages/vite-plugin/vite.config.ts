import { defineConfig } from 'vite-plus';

export default defineConfig({
  pack: {
    entry: ['src/**/*.ts', '!src/**/*.d.ts'],
    // Keep one output file per source file, as tsc wrote them.
    unbundle: true,
    report: false,
    outDir: 'lib',
    platform: 'node',
    target: 'es2021',
    fixedExtension: false,
    sourcemap: true,
    dts: true,
  },
});
