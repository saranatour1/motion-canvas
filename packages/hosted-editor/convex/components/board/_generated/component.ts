/* eslint-disable */
/**
 * Generated `ComponentApi` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type { FunctionReference } from "convex/server";

/**
 * A utility for referencing a Convex component's exposed API.
 *
 * Useful when expecting a parameter like `components.myComponent`.
 * Usage:
 * ```ts
 * async function myFunction(ctx: QueryCtx, component: ComponentApi) {
 *   return ctx.runQuery(component.someFile.someQuery, { ...args });
 * }
 * ```
 */
export type ComponentApi<Name extends string | undefined = string | undefined> =
  {
    issues: {
      create: FunctionReference<
        "mutation",
        "internal",
        {
          board: string;
          by: { id?: string; kind: "person" | "agent"; name: string };
          issues: Array<{
            assignee?: { id?: string; kind: "person" | "agent"; name: string };
            draft?: string;
            notes?: string;
            parent?: string;
            project?: string;
            review?: "needed" | "reviewing" | "approved" | "changes";
            status?: "todo" | "in_progress" | "done" | "cancelled" | "failed";
            title: string;
          }>;
        },
        Array<{ id: string; number: number }>,
        Name
      >;
      forAgent: FunctionReference<
        "query",
        "internal",
        { agent: string; board: string; project?: string },
        Array<{
          _creationTime: number;
          _id: string;
          assignee?: { id?: string; kind: "person" | "agent"; name: string };
          board: string;
          by: { id?: string; kind: "person" | "agent"; name: string };
          draft?: string;
          notes?: string;
          number: number;
          parent?: string;
          project?: string;
          result?: string;
          review?: "needed" | "reviewing" | "approved" | "changes";
          reviewer?: { id?: string; kind: "person" | "agent"; name: string };
          rounds?: number;
          status: "todo" | "in_progress" | "done" | "cancelled" | "failed";
          title: string;
          updatedAt: number;
        }>,
        Name
      >;
      get: FunctionReference<
        "query",
        "internal",
        { board: string; id: string; project?: string },
        {
          children: Array<{
            _creationTime: number;
            _id: string;
            assignee?: { id?: string; kind: "person" | "agent"; name: string };
            board: string;
            by: { id?: string; kind: "person" | "agent"; name: string };
            draft?: string;
            notes?: string;
            number: number;
            parent?: string;
            project?: string;
            result?: string;
            review?: "needed" | "reviewing" | "approved" | "changes";
            reviewer?: { id?: string; kind: "person" | "agent"; name: string };
            rounds?: number;
            status: "todo" | "in_progress" | "done" | "cancelled" | "failed";
            title: string;
            updatedAt: number;
          }>;
          events: Array<{
            _creationTime: number;
            _id: string;
            at: number;
            board: string;
            by: { id?: string; kind: "person" | "agent"; name: string };
            from?: string;
            issue: string;
            kind:
              | "created"
              | "title"
              | "notes"
              | "status"
              | "review"
              | "assignee"
              | "project"
              | "parent"
              | "draft"
              | "result"
              | "comment";
            note?: string;
            to?: string;
          }>;
          issue: {
            _creationTime: number;
            _id: string;
            assignee?: { id?: string; kind: "person" | "agent"; name: string };
            board: string;
            by: { id?: string; kind: "person" | "agent"; name: string };
            draft?: string;
            notes?: string;
            number: number;
            parent?: string;
            project?: string;
            result?: string;
            review?: "needed" | "reviewing" | "approved" | "changes";
            reviewer?: { id?: string; kind: "person" | "agent"; name: string };
            rounds?: number;
            status: "todo" | "in_progress" | "done" | "cancelled" | "failed";
            title: string;
            updatedAt: number;
          };
        },
        Name
      >;
      list: FunctionReference<
        "query",
        "internal",
        { board: string; project?: string },
        Array<{
          _creationTime: number;
          _id: string;
          assignee?: { id?: string; kind: "person" | "agent"; name: string };
          board: string;
          by: { id?: string; kind: "person" | "agent"; name: string };
          draft?: string;
          notes?: string;
          number: number;
          parent?: string;
          project?: string;
          result?: string;
          review?: "needed" | "reviewing" | "approved" | "changes";
          reviewer?: { id?: string; kind: "person" | "agent"; name: string };
          rounds?: number;
          status: "todo" | "in_progress" | "done" | "cancelled" | "failed";
          title: string;
          updatedAt: number;
        }>,
        Name
      >;
      remove: FunctionReference<
        "mutation",
        "internal",
        { board: string; ids: Array<string>; project?: string },
        null,
        Name
      >;
      renameProject: FunctionReference<
        "mutation",
        "internal",
        { board: string; from: string; to: string },
        null,
        Name
      >;
      update: FunctionReference<
        "mutation",
        "internal",
        {
          board: string;
          by: { id?: string; kind: "person" | "agent"; name: string };
          changes: Array<{
            assignee?: {
              id?: string;
              kind: "person" | "agent";
              name: string;
            } | null;
            draft?: string | null;
            id: string;
            note?: string;
            notes?: string | null;
            parent?: string | null;
            project?: string | null;
            result?: string;
            review?: "needed" | "reviewing" | "approved" | "changes" | null;
            status?: "todo" | "in_progress" | "done" | "cancelled" | "failed";
            title?: string;
          }>;
          project?: string;
        },
        Array<{
          _creationTime: number;
          _id: string;
          assignee?: { id?: string; kind: "person" | "agent"; name: string };
          board: string;
          by: { id?: string; kind: "person" | "agent"; name: string };
          draft?: string;
          notes?: string;
          number: number;
          parent?: string;
          project?: string;
          result?: string;
          review?: "needed" | "reviewing" | "approved" | "changes";
          reviewer?: { id?: string; kind: "person" | "agent"; name: string };
          rounds?: number;
          status: "todo" | "in_progress" | "done" | "cancelled" | "failed";
          title: string;
          updatedAt: number;
        }>,
        Name
      >;
    };
  };
