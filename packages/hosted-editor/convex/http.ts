import {httpRouter} from 'convex/server';
import {mcp} from './model/mcp';

// The MCP endpoint (`/mcp`), its OAuth routes and `/.well-known` discovery.
// Sign-in's own routes come from its components.
const http = httpRouter();
mcp.registerRoutes(http);
export default http;
