import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

// The editor runs in the browser only. TanStack Start renders the page shell
// on the Worker, and the editor route opts out of server rendering.
//
// The Worker is configured here instead of in `cloudflare.config.ts`, which
// would need the `cf` package.
export default defineConfig({
  server: {
    port: 4173,
  },
  define: {
    'import.meta.env.PREVIEW_BUILD': JSON.stringify(
      Boolean(process.env.WORKERS_CI_BRANCH) &&
        process.env.WORKERS_CI_BRANCH !== 'main',
    ),
  },
  plugins: [
    cloudflare({
      viteEnvironment: { name: 'ssr' },
      config: loaded => ({
        ...loaded,
        worker: {
          ...loaded.worker,
          name: 'motion-canvas',
          compatibilityDate: '2026-12-01',
          compatibilityFlags: ['nodejs_compat'],
          entrypoint: '@tanstack/react-start/server-entry',
          env: {
            ...loaded.worker?.env,
            MEDIA: { type: 'r2', name: 'motion-canvas-media' },
          },
        },
      }),
    }),
    tanstackStart(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
  ],
});
