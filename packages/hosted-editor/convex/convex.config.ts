import auth from '@convex-dev/auth/convex.config.js';
import authGithub from '@convex-dev/auth/components/github/convex.config.js';
import authPasskey from '@convex-dev/auth/components/passkey/convex.config.js';
import authUsername from '@convex-dev/auth/components/username/convex.config.js';
import mcp from '@convex-dev/mcp/convex.config.js';
import {defineApp} from 'convex/server';
import {v} from 'convex/values';

const app = defineApp({
  env: {
    // The GitHub OAuth app. Its callback URL is
    // `<CONVEX_SITE_URL>/oauth/github/callback`.
    AUTH_GITHUB_CLIENT_ID: v.string(),
    AUTH_GITHUB_CLIENT_SECRET: v.string(),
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

export default app;
