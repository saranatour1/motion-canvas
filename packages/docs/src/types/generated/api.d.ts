// Types of the files that the TypeDoc plugin in typedoc.js writes to
// src/generated when the site builds. tsconfig.json maps the imports of
// `@site/src/generated/*` here, so the type check doesn't need a build first.
import type { ApiLookups, ReflectionReference } from '@site/src/contexts/api';

declare const api: {
  lookups: ApiLookups;
  urlLookups: Record<string, ReflectionReference>;
};

export default api;
