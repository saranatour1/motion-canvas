import { defineConfig } from 'vite-plus';

// The Convex functions' tests, run with convex-test. Kept apart from
// `vite.config.ts`, whose Cloudflare and TanStack plugins are for the app.
export default defineConfig({
  test: {
    include: ['convex/tests/**/*.test.ts', 'runner/**/*.test.ts'],
    // Convex Auth names the issuer of its tokens after the deployment.
    env: {
      CONVEX_CLOUD_URL: 'https://test.convex.cloud',
      CONVEX_SITE_URL: 'https://test.convex.site',
    },
    // Convex Auth, the MCP component and the workflow component ship test helpers as TypeScript, so
    // they are inlined.
    server: {
      deps: {
        inline: [
          'convex-test',
          '@convex-dev/auth',
          '@convex-dev/mcp',
          '@convex-dev/workflow',
          '@convex-dev/workpool',
        ],
      },
    },
  },
});
