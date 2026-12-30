import type { McpServer } from '@convex-dev/mcp';
import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from 'convex/server';
import type { GenericId } from 'convex/values';
import { api as generated } from './convexApi';

type McpApi = FilterApi<
  ApiFromModules<{ mcp: ReturnType<McpServer['api']> }>,
  FunctionReference<'query' | 'mutation' | 'action', 'public'>
>;

export const api = generated.api as Omit<typeof generated.api, 'mcp'> & McpApi;

export const authApi = generated.auth;

export type Id<Table extends string> = GenericId<Table>;
