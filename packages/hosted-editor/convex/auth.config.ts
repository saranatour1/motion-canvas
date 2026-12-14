import { convexAuthProvider } from '@convex-dev/auth/server';
import type { AuthConfig } from 'convex/server';

// Accepts the access tokens Convex Auth signs with the deployment's key.
export default {
  providers: [convexAuthProvider()],
} satisfies AuthConfig;
