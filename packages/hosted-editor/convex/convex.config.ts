import auth from '@convex-dev/auth/convex.config.js';
import authGithub from '@convex-dev/auth/components/github/convex.config.js';
import authPasskey from '@convex-dev/auth/components/passkey/convex.config.js';
import authUsername from '@convex-dev/auth/components/username/convex.config.js';
import batchWorker from '@convex-dev/batch-worker/convex.config.js';
import mcp from '@convex-dev/mcp/convex.config.js';
import migrations from '@convex-dev/migrations/convex.config.js';
import r2 from '@convex-dev/r2/convex.config.js';
import rateLimiter from '@convex-dev/rate-limiter/convex.config.js';
import workflow from '@convex-dev/workflow/convex.config.js';
import board from './components/board/convex.config.js';
import { defineApp } from 'convex/server';
import { v } from 'convex/values';

const app = defineApp({
  env: {
    APP_URLS: v.optional(v.string()),
    // The GitHub OAuth app. Its callback URL is
    // `<CONVEX_SITE_URL>/oauth/github/callback`.
    AUTH_GITHUB_CLIENT_ID: v.string(),
    AUTH_GITHUB_CLIENT_SECRET: v.string(),
    // Uploaded media (`model/media.ts`). An R2 API token with Object Read &
    // Write on the bucket; dev deployments use their own bucket.
    R2_BUCKET: v.string(),
    R2_ENDPOINT: v.string(),
    R2_ACCESS_KEY_ID: v.string(),
    R2_SECRET_ACCESS_KEY: v.string(),
    BROWSER_RUN_ACCOUNT_ID: v.optional(v.string()),
    BROWSER_RUN_TOKEN: v.optional(v.string()),
    EMAIL_ACCOUNT_ID: v.optional(v.string()),
    EMAIL_TOKEN: v.optional(v.string()),
    EMAIL_FROM: v.optional(v.string()),
  },
});

// Sessions. Convex Auth needs it mounted as `auth`.
app.use(auth);
app.use(authGithub, {
  httpPrefix: '/oauth/github',
  env: {
    CLIENT_ID: app.env.AUTH_GITHUB_CLIENT_ID,
    CLIENT_SECRET: app.env.AUTH_GITHUB_CLIENT_SECRET,
  },
});
app.use(authPasskey);
// The usernames passkey accounts sign in with.
app.use(authUsername);
// The MCP server agents connect to (`model/mcp.ts`). Its routes sit at the
// root of the HTTP router, so the app itself has no `httpPrefix`.
app.use(mcp);
// Uploaded media in R2: signed upload and download links, and each object's
// size and type.
app.use(r2, {
  env: {
    R2_BUCKET: app.env.R2_BUCKET,
    R2_ENDPOINT: app.env.R2_ENDPOINT,
    R2_ACCESS_KEY_ID: app.env.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: app.env.R2_SECRET_ACCESS_KEY,
  },
});
// Applies queued batches of edits one after another (`model/batches.ts`),
// so many agents can send edits to one project without conflicting.
app.use(batchWorker);
// Finishes large uploads sent in parts (`model/uploads.ts`): waits for the
// browser, puts the parts together and checks the file, retrying each step.
app.use(workflow);
app.use(rateLimiter);
app.use(board);
app.use(migrations);

export default app;
