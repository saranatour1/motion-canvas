import {cloudflare} from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import {tanstackStart} from '@tanstack/react-start/plugin/vite';
import {defineConfig} from 'vite-plus';

// The editor runs in the browser only. TanStack Start renders the page shell
// on the Worker, and the editor route opts out of server rendering.
//
// The Worker is configured here instead of in `cloudflare.config.ts`, which
// would need the `cf` package.
export default defineConfig({
  server: {
    port: 9100,
  },
  plugins: [
    cloudflare({
      viteEnvironment: {name: 'ssr'},
      config: loaded => ({
        ...loaded,
        worker: {
          ...loaded.worker,
          name: 'motion-canvas-editor',
          compatibilityDate: '2026-12-01',
          compatibilityFlags: ['nodejs_compat'],
          entrypoint: '@tanstack/react-start/server-entry',
          // Uploaded media. Create the bucket once with
          // `wrangler r2 bucket create motion-canvas-media`; `vp dev` keeps a
          // local one in `.wrangler`. Keep it in step with `wrangler.jsonc`.
          env: {MEDIA: {type: 'r2', name: 'motion-canvas-media'}},
        },
      }),
    }),
    tanstackStart(),
    tailwindcss(),
  ],
});
