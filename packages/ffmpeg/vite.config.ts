import {defineConfig} from 'vite-plus';

// One output file per source file, as tsc wrote them: the editor plugin in
// `lib/client` and the Vite plugin in `lib/server`.
export default defineConfig({
  pack: [
    {
      name: 'client',
      entry: ['client/**/*.ts', '!client/**/*.d.ts'],
      root: 'client',
      unbundle: true,
      report: false,
      outDir: 'lib/client',
      platform: 'browser',
      target: 'es2020',
      tsconfig: 'client/tsconfig.json',
      fixedExtension: false,
      sourcemap: true,
      dts: true,
    },
    {
      name: 'server',
      entry: ['server/**/*.ts', '!server/**/*.d.ts'],
      root: 'server',
      unbundle: true,
      report: false,
      outDir: 'lib/server',
      platform: 'node',
      target: 'es2020',
      tsconfig: 'server/tsconfig.json',
      fixedExtension: false,
      sourcemap: true,
      dts: true,
    },
  ],
});
