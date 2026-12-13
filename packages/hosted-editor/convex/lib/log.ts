import {ConvexError} from 'convex/values';

type Context = Record<string, string | number | boolean | null | undefined>;

export function logFailure(event: string, context: Context, error?: unknown) {
  const line = JSON.stringify({event, ...context, ...describe(error)});
  if (error instanceof ConvexError) console.warn(line);
  else console.error(line);
}

function describe(error: unknown) {
  if (error === undefined) return {};
  if (error instanceof ConvexError) return {error: String(error.data)};
  if (error instanceof Error) {
    return {error: error.message, name: error.name, stack: error.stack};
  }
  return {error: String(error)};
}
