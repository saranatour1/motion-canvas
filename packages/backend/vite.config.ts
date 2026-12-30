import { defineConfig } from 'vite-plus';

export default defineConfig({
  test: {
    include: ['convex/tests/**/*.test.ts'],
    env: {
      CONVEX_CLOUD_URL: 'https://test.convex.cloud',
      CONVEX_SITE_URL: 'https://test.convex.site',
    },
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
