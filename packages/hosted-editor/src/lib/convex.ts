import {ConvexReactClient} from 'convex/react';

/**
 * The Convex deployment, when the app is built with its URL. `convex dev`
 * writes `VITE_CONVEX_URL` to `.env.local`. Without it the editor keeps
 * projects in the browser only, and nobody signs in.
 */
export const convexUrl = import.meta.env.VITE_CONVEX_URL;

export const convex = convexUrl
  ? new ConvexReactClient(convexUrl, {initialAuthTokenReuse: true})
  : null;

/** The MCP server URL: the deployment's HTTP actions origin, plus `/mcp`. */
export const mcpUrl = convexUrl
  ? `${convexUrl.replace(/\.convex\.cloud\/?$/, '.convex.site')}/mcp`
  : null;
