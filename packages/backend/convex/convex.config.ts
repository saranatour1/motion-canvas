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
    AUTH_GITHUB_CLIENT_ID: v.string(),
    AUTH_GITHUB_CLIENT_SECRET: v.string(),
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

app.use(auth);
app.use(authGithub, {
  httpPrefix: '/oauth/github',
  env: {
    CLIENT_ID: app.env.AUTH_GITHUB_CLIENT_ID,
    CLIENT_SECRET: app.env.AUTH_GITHUB_CLIENT_SECRET,
  },
});
app.use(authPasskey);
app.use(authUsername);
app.use(mcp);
app.use(r2, {
  env: {
    R2_BUCKET: app.env.R2_BUCKET,
    R2_ENDPOINT: app.env.R2_ENDPOINT,
    R2_ACCESS_KEY_ID: app.env.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: app.env.R2_SECRET_ACCESS_KEY,
  },
});
app.use(batchWorker);
app.use(workflow);
app.use(rateLimiter);
app.use(board);
app.use(migrations);

export default app;
