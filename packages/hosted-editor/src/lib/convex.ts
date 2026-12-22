import { ConvexReactClient } from 'convex/react';
import { ConvexError } from 'convex/values';

/**
 * The Convex deployment, when the app is built with its URL. `convex dev`
 * writes `VITE_CONVEX_URL` to `.env.local`. Without it the editor keeps
 * projects in the browser only, and nobody signs in.
 */
const convexUrl = import.meta.env.VITE_CONVEX_URL;

export const convex = convexUrl
  ? new ConvexReactClient(convexUrl, { initialAuthTokenReuse: true })
  : null;

const siteUrl = convexUrl?.replace(/\.convex\.cloud\/?$/, '.convex.site');

/** The MCP server URL: the deployment's HTTP actions origin, plus `/mcp`. */
export const mcpUrl = siteUrl ? `${siteUrl}/mcp` : null;

export const logUrl = siteUrl ? `${siteUrl}/log` : null;

/** What went wrong, in the words the backend used for the person. */
export const messageOf = (error: unknown) =>
  error instanceof ConvexError
    ? String(error.data)
    : error instanceof Error
      ? error.message
      : String(error);
