/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as api_actions from "../api/actions.js";
import type * as api_board from "../api/board.js";
import type * as api_captions from "../api/captions.js";
import type * as api_clips from "../api/clips.js";
import type * as api_cursors from "../api/cursors.js";
import type * as api_exports from "../api/exports.js";
import type * as api_frames from "../api/frames.js";
import type * as api_history from "../api/history.js";
import type * as api_mcp from "../api/mcp.js";
import type * as api_media from "../api/media.js";
import type * as api_orgs from "../api/orgs.js";
import type * as api_projects from "../api/projects.js";
import type * as api_sessions from "../api/sessions.js";
import type * as api_shards from "../api/shards.js";
import type * as api_skills from "../api/skills.js";
import type * as api_steps from "../api/steps.js";
import type * as api_transcripts from "../api/transcripts.js";
import type * as api_uploadParts from "../api/uploadParts.js";
import type * as api_uploads from "../api/uploads.js";
import type * as api_users from "../api/users.js";
import type * as api_versions from "../api/versions.js";
import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as http from "../http.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_actions from "../lib/actions.js";
import type * as lib_agentGuide from "../lib/agentGuide.js";
import type * as lib_appUrl from "../lib/appUrl.js";
import type * as lib_browserRun from "../lib/browserRun.js";
import type * as lib_changes from "../lib/changes.js";
import type * as lib_check from "../lib/check.js";
import type * as lib_clips from "../lib/clips.js";
import type * as lib_email from "../lib/email.js";
import type * as lib_hash from "../lib/hash.js";
import type * as lib_importMedia from "../lib/importMedia.js";
import type * as lib_items from "../lib/items.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_log from "../lib/log.js";
import type * as lib_media from "../lib/media.js";
import type * as lib_mediaKey from "../lib/mediaKey.js";
import type * as lib_multipart from "../lib/multipart.js";
import type * as lib_orgs from "../lib/orgs.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as lib_projects from "../lib/projects.js";
import type * as lib_shards from "../lib/shards.js";
import type * as lib_sharedTools from "../lib/sharedTools.js";
import type * as lib_skills from "../lib/skills.js";
import type * as lib_snapshots from "../lib/snapshots.js";
import type * as lib_sound from "../lib/sound.js";
import type * as lib_steps from "../lib/steps.js";
import type * as lib_transcribe from "../lib/transcribe.js";
import type * as lib_transcript from "../lib/transcript.js";
import type * as lib_usernames from "../lib/usernames.js";
import type * as migrations from "../migrations.js";
import type * as model_actions from "../model/actions.js";
import type * as model_batches from "../model/batches.js";
import type * as model_board from "../model/board.js";
import type * as model_captions from "../model/captions.js";
import type * as model_checkpoints from "../model/checkpoints.js";
import type * as model_clips from "../model/clips.js";
import type * as model_cursors from "../model/cursors.js";
import type * as model_exports from "../model/exports.js";
import type * as model_frames from "../model/frames.js";
import type * as model_history from "../model/history.js";
import type * as model_inlineFiles from "../model/inlineFiles.js";
import type * as model_jobs from "../model/jobs.js";
import type * as model_logs from "../model/logs.js";
import type * as model_mcp from "../model/mcp.js";
import type * as model_media from "../model/media.js";
import type * as model_orgs from "../model/orgs.js";
import type * as model_projects from "../model/projects.js";
import type * as model_reviews from "../model/reviews.js";
import type * as model_sessions from "../model/sessions.js";
import type * as model_shards from "../model/shards.js";
import type * as model_skills from "../model/skills.js";
import type * as model_steps from "../model/steps.js";
import type * as model_transcripts from "../model/transcripts.js";
import type * as model_uploadParts from "../model/uploadParts.js";
import type * as model_uploads from "../model/uploads.js";
import type * as model_users from "../model/users.js";
import type * as model_versions from "../model/versions.js";
import type * as model_videoFrames from "../model/videoFrames.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "api/actions": typeof api_actions;
  "api/board": typeof api_board;
  "api/captions": typeof api_captions;
  "api/clips": typeof api_clips;
  "api/cursors": typeof api_cursors;
  "api/exports": typeof api_exports;
  "api/frames": typeof api_frames;
  "api/history": typeof api_history;
  "api/mcp": typeof api_mcp;
  "api/media": typeof api_media;
  "api/orgs": typeof api_orgs;
  "api/projects": typeof api_projects;
  "api/sessions": typeof api_sessions;
  "api/shards": typeof api_shards;
  "api/skills": typeof api_skills;
  "api/steps": typeof api_steps;
  "api/transcripts": typeof api_transcripts;
  "api/uploadParts": typeof api_uploadParts;
  "api/uploads": typeof api_uploads;
  "api/users": typeof api_users;
  "api/versions": typeof api_versions;
  auth: typeof auth;
  crons: typeof crons;
  http: typeof http;
  "lib/access": typeof lib_access;
  "lib/actions": typeof lib_actions;
  "lib/agentGuide": typeof lib_agentGuide;
  "lib/appUrl": typeof lib_appUrl;
  "lib/browserRun": typeof lib_browserRun;
  "lib/changes": typeof lib_changes;
  "lib/check": typeof lib_check;
  "lib/clips": typeof lib_clips;
  "lib/email": typeof lib_email;
  "lib/hash": typeof lib_hash;
  "lib/importMedia": typeof lib_importMedia;
  "lib/items": typeof lib_items;
  "lib/limits": typeof lib_limits;
  "lib/log": typeof lib_log;
  "lib/media": typeof lib_media;
  "lib/mediaKey": typeof lib_mediaKey;
  "lib/multipart": typeof lib_multipart;
  "lib/orgs": typeof lib_orgs;
  "lib/permissions": typeof lib_permissions;
  "lib/projects": typeof lib_projects;
  "lib/shards": typeof lib_shards;
  "lib/sharedTools": typeof lib_sharedTools;
  "lib/skills": typeof lib_skills;
  "lib/snapshots": typeof lib_snapshots;
  "lib/sound": typeof lib_sound;
  "lib/steps": typeof lib_steps;
  "lib/transcribe": typeof lib_transcribe;
  "lib/transcript": typeof lib_transcript;
  "lib/usernames": typeof lib_usernames;
  migrations: typeof migrations;
  "model/actions": typeof model_actions;
  "model/batches": typeof model_batches;
  "model/board": typeof model_board;
  "model/captions": typeof model_captions;
  "model/checkpoints": typeof model_checkpoints;
  "model/clips": typeof model_clips;
  "model/cursors": typeof model_cursors;
  "model/exports": typeof model_exports;
  "model/frames": typeof model_frames;
  "model/history": typeof model_history;
  "model/inlineFiles": typeof model_inlineFiles;
  "model/jobs": typeof model_jobs;
  "model/logs": typeof model_logs;
  "model/mcp": typeof model_mcp;
  "model/media": typeof model_media;
  "model/orgs": typeof model_orgs;
  "model/projects": typeof model_projects;
  "model/reviews": typeof model_reviews;
  "model/sessions": typeof model_sessions;
  "model/shards": typeof model_shards;
  "model/skills": typeof model_skills;
  "model/steps": typeof model_steps;
  "model/transcripts": typeof model_transcripts;
  "model/uploadParts": typeof model_uploadParts;
  "model/uploads": typeof model_uploads;
  "model/users": typeof model_users;
  "model/versions": typeof model_versions;
  "model/videoFrames": typeof model_videoFrames;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authGithub: import("@convex-dev/auth/components/github/_generated/component.js").ComponentApi<"authGithub">;
  authPasskey: import("@convex-dev/auth/components/passkey/_generated/component.js").ComponentApi<"authPasskey">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
  mcp: import("@convex-dev/mcp/_generated/component.js").ComponentApi<"mcp">;
  r2: import("@convex-dev/r2/_generated/component.js").ComponentApi<"r2">;
  batchWorker: import("@convex-dev/batch-worker/_generated/component.js").ComponentApi<"batchWorker">;
  workflow: import("@convex-dev/workflow/_generated/component.js").ComponentApi<"workflow">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  board: import("../components/board/_generated/component.js").ComponentApi<"board">;
  migrations: import("@convex-dev/migrations/_generated/component.js").ComponentApi<"migrations">;
};
