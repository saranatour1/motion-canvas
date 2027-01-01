# convex/

The hosted editor's backend: saved projects, who uploaded which media file, and
sign-in. Start here, then open the file the map points to.
`tests/layout.test.ts` checks the rules below and fails if the map misses a
file.

## The layout

```
convex/
  api/        the API the app calls. Thin files that only re-export.
  model/      where functions are written, one file per feature.
  lib/        plain helpers. No Convex functions here.
  tests/      convex-test suites, one per feature.
  schema.ts  convex.config.ts  auth.ts  auth.config.ts  http.ts  crons.ts
```

The split follows
[ianmacartney/code-organization-pattern](https://github.com/ianmacartney/code-organization-pattern):
code is organized by feature in `model/`, and the public API is organized for
callers in `api/`, without losing jump-to-definition.

- `model/<feature>.ts` writes the queries and mutations. Public ones leave the
  file only inside one object, `export const projectsApi = {load, apply}`.
  Convex doesn't register functions inside an object, so they exist once, where
  `api/` re-exports them. Internal functions are exported directly and stay at
  `internal.model.<feature>.<name>`.
- Write the work once, for a user id, then wrap it: a public function for the
  editor that finds the user with `requireUser`, and an internal `…ForUser`
  function for agents, which come with a verified user id and no session
  (`model/projects.ts`).
- `api/<feature>.ts` is one line, `export const {load, apply} = projectsApi;`.
  That is what registers them. When the `model/` file is `"use node"`, the
  `api/` file starts with `'use node';` too: otherwise Convex bundles the
  functions it re-exports into its own runtime instead of Node.
- The root keeps only the files Convex reads from there. `auth.ts` stays at the
  root too: Convex Auth sets sign-in up from it, and the app reaches it as
  `authApi`.

## Calling things

| From                   | Public function                                        | Internal function                       |
| ---------------------- | ------------------------------------------------------ | --------------------------------------- |
| The app (`src/`)       | `api.projects.load`, with `api` from `src/lib/api.ts`  | not reachable                           |
| Sign-in (`src/`)       | `authApi.startSignInWithGithub`, from `src/lib/api.ts` |                                         |
| Backend code and tests | `api.api.projects.load` (from `_generated/api`)        | `internal.model.users.createGithubUser` |

## Adding a function

1. Write it in the feature's file in `model/`, or a new `model/<feature>.ts`.
2. Public: add its name to the file's `…Api` object, and to the matching
   `export const {…}` line in `api/<feature>.ts`. Internal: export it directly.
3. Check who is calling first, with `requireUser(ctx)` from `lib/access.ts`.
4. New file? Add it to the map below. Then run `pnpm exec convex codegen`,
   `pnpm typecheck` and `pnpm test`.

## The map

`migrations.ts` holds the data moves, run with the Migrations component:
`npx convex run migrations:runAll` (add `--prod` for production).

`api/` re-exports only: `api/actions.ts`, `api/board.ts`, `api/captions.ts`,
`api/clips.ts`, `api/cursors.ts`, `api/exports.ts`, `api/frames.ts`,
`api/history.ts`, `api/mcp.ts`, `api/media.ts`, `api/orgs.ts`,
`api/passkeys.ts`, `api/projects.ts`, `api/sessions.ts`, `api/shards.ts`,
`api/skills.ts`, `api/steps.ts`, `api/transcripts.ts`, `api/uploadParts.ts`,
`api/uploads.ts`, `api/users.ts`, `api/versions.ts`, each the `…Api` object of
the `model/` file with the same name.

### model/

| File                   | What it owns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model/actions.ts`     | The editor's actions (`item.add`, `video.trim`, …) as one mutation each, and `runForUser` to run one by name for agents.                                                                                                                                                                                                                                                                                                                                                                                         |
| `model/batches.ts`     | Batches of agents' edits: queued as `jobs` rows and applied one after another by the batch worker component, each as one change. `enqueueForUser` and `batchForUser` are for agents.                                                                                                                                                                                                                                                                                                                             |
| `model/history.ts`     | A project's history: the change feed for agents, checkpoints and restoring them, drafts (copies merged back or discarded), and for the editor `activity` (who changed what, through which AI app and tool), `diff` (what one change did) and `restore` (go back to right after a change). Operations live in `changeDetails`.                                                                                                                                                                                    |
| `model/shards.ts`      | Splitting a job among agents, in the `shards` table: a coordinator creates shards in a group, agents claim them, edit inside them and finish them with a report. The editor shows them as checkpoints and can retry a failed one.                                                                                                                                                                                                                                                                                |
| `model/board.ts`       | The board: issues for the person's videos, kept in the `board` component (`components/board/`, one board per owner, with each issue's history in `events`). Sub-issues, people and agents as assignees, reviews that go round again, and batches of changes. Approving an issue with a `draft` merges the draft into its video. Shared videos show and change only their own issues on the owner's board. `saveForUser`, `listForUser` and `asksForUser` (the `asks` in tool results) are for agents.            |
| `model/steps.ts`       | Every tool call an agent makes on a project, as a `logs` row with a `step`: `start` writes it while the call runs and `finish` adds its evlog wide event. The editor's `forProject` lists the latest, which the Activity tab shows live.                                                                                                                                                                                                                                                                         |
| `model/captions.ts`    | Transcribing a video item into captions: a job per transcription, run in a scheduled action through the Convex AI Gateway. Long videos go in pieces of sound cut from the file (`piece`), a few at once. `transcribeForUser` and `jobForUser` are for agents.                                                                                                                                                                                                                                                    |
| `model/transcripts.ts` | One transcript per uploaded file, word by word in seconds of the file: `setForUser` keeps what an agent sends with set_transcript and writes caption lines for every part of the file in a scene, `getForUser` pages the words with where each plays, and `keepHeard` keeps the editor's transcription unless an agent sent one.                                                                                                                                                                                 |
| `model/checkpoints.ts` | Checkpoints saved as files: `save` stores the items at a checkpoint in Convex file storage, which restoring reads when the changes since are not all kept.                                                                                                                                                                                                                                                                                                                                                       |
| `model/clips.ts`       | Clips agents suggest from a project (a hook, a highlight, a vertical teaser): each a copy of it, cut by the agent's edits, kept as a project under it (`projects.clipOf`). The editor's `forProject`, `review` (approve, reject with feedback) and `remove`; `suggestForUser` and `listForUser` for agents.                                                                                                                                                                                                      |
| `model/exports.ts`     | Videos agents export: an `exports` row with a token that an open editor (`pending`) or the `/render` page claims, renders with the editor's export, reserves in the person's media and finishes. When Browser Run is set up and no editor claims it within 10 s, `launch` opens `/render` in a Browser Run browser, which is closed when the export ends or an editor takes it. `watch` hands a stalled one to the next renderer and fails it after 30 minutes. `requestForUser` is for the `export_video` tool. |
| `model/frames.ts`      | Frames agents ask to see: a `frames` row that an open editor picks up (`pending`), draws with the named project's stored items and answers with a picture in Convex file storage (`uploadUrl`, `finish`). The picture is deleted once the agent has read it. `requestForUser`, `resultForUser` and `closeForUser` are for the `get_frame` tool.                                                                                                                                                                  |
| `model/inlineFiles.ts` | Files written into items as `data:` URLs, moved to the person's media by the `inlineFiles` migration (`convert`), so the item keeps only the `src`.                                                                                                                                                                                                                                                                                                                                                              |
| `model/jobs.ts`        | Deleting finished `jobs`, `shards` and `exports` rows a week after they ended: `sweep`, which `crons.ts` runs daily.                                                                                                                                                                                                                                                                                                                                                                                             |
| `model/logs.ts`        | The editor's log lines, with who sent them: `/log` (in `http.ts`) takes a batch from the browser, records the signed-in user, IP and user agent with each line in `logs`, and writes it to the Convex logs. `sweep`, run daily by `crons.ts`, deletes lines after 30 days.                                                                                                                                                                                                                                       |
| `model/reviews.ts`     | Comments and hand-backs, both items that are never drawn: `comment` items the person leaves on the timeline, and `review` items an agent hands back for them to watch first. `checkForUser` runs the check, and `handBackForUser` replaces a hand-back as one change once the check passes.                                                                                                                                                                                                                      |
| `model/projects.ts`    | Saved projects: loading a person's project by name, its revision alone (`head`, which the editor watches), and applying item operations to it. Items are `items` rows, one per item; `since` gives an open editor the changes after its copy. `loadForUser` loads one for agents.                                                                                                                                                                                                                                |
| `model/mcp.ts`         | The MCP server agents connect to: one tool per editor action, plus `list_projects`, `get_project`, `get_frame`, `get_comments`, `get_diff`, `check_project`, `hand_back`, captions tools (transcribe, import and export subtitles) and `get_job`, with read and edit scopes. `mcpApi` is for the consent page and the connected-agents settings.                                                                                                                                                                 |
| `model/media.ts`       | Uploads: the browser reserves each one, puts it to R2 with a signed link from the R2 component, then confirms it. Limits per person. `importForUser` stores a file an agent sends by link or as data. Sound analyses live in `sounds`, packed as bytes.                                                                                                                                                                                                                                                          |
| `model/uploads.ts`     | Large uploads, sent in parts straight from the browser (or an agent, through `upload_media`) to R2: `finish` hands it to the `finishUpload` workflow (workflow component), which puts the parts together, checks the file and marks it stored, retrying each step. `state` is what the editor watches. Unfinished uploads expire.                                                                                                                                                                                |
| `model/uploadParts.ts` | The steps of a large upload that call R2's S3 API, in Node (`"use node"`), because the S3 SDK parses XML with `DOMParser`, which Convex's runtime lacks: `begin` starts or resumes an upload, `parts` signs links per part, and the workflow's `complete` and `abort` steps.                                                                                                                                                                                                                                     |
| `model/passkeys.ts`    | Passkeys a signed-in person adds (`startAdd`, `finishAdd`), lists and removes. Once a GitHub account has one, every GitHub sign-in waits for it: `startConfirm` and `finishConfirm` mark the session in `confirmedSessions`. `reset` (internal, `npx convex run model/passkeys:reset '{"githubLogin":"…"}' --prod`) clears a lost passkey.                                                                                                                                                                       |
| `model/users.ts`       | The signed-in person (`me`, with `needsPasskey`), picking a username (`setUsername`), and the users GitHub sign-in creates. Passkey sign-in is only for older accounts without GitHub (`passkeySignIn`).                                                                                                                                                                                                                                                                                                         |
| `model/versions.ts`    | Versions of a video the person keeps in one project: each a copy kept under the original (`projects.clipOf` with `projects.version`). `forProject` (the original and its versions, for the tabs and media library), `create`, `rename`, `remove` and `setPoster`.                                                                                                                                                                                                                                                |
| `model/videoFrames.ts` | Frames of a video item's own file, or of a file in the media by its `src`, with no editor open, for the `get_video_frames` tool: cuts the keyframes or the few seconds around each time into a small MP4 in R2 (kept a day), and has Cloudflare Media Transformations draw each frame from it.                                                                                                                                                                                                                   |
| `model/skills.ts`      | A person's playbooks for kinds of video, which agents read before a video and rewrite after it, keeping the last versions. The editor's `list`, `write`, `restore` and `remove`; `listForUser`, `getForUser` and `saveForUser` for agents, which refuse a rewrite of a version that is no longer the newest.                                                                                                                                                                                                     |
| `model/sessions.ts`    | Sessions that open a project to other people: the owner starts one and copies its edit or view link, people `join` with it (`members`), and the owner changes their role, takes them out, makes new links or ends it. `here` keeps who has it open and what they look at (`presence`). `forProject` and `joined` for the editor; `accessForUser`, `jobOwnerForUser` and `joinedForUser` for agents.                                                                                                              |
| `model/orgs.ts`        | Organizations: people join by an invite link for a role (owner, admin, member, viewer), admins change roles and take people out, owners share their projects into one (`setProject`). `inviteByEmail` (an action) checks with `prepareInvite`, rate limited per person, then emails the link for a role and throws the reason when Cloudflare refuses. Every call checks an ability with `authorize` from `@motion-canvas/shared/permissions`. `get` and `mine` for the organization page.                       |
| `model/cursors.ts`     | Live cursors on a project in a session or an organization: `move` keeps each person's cursor and selected item, `forProject` gives everyone else's. Apart from `presence` so cursor moves don't re-run its queries.                                                                                                                                                                                                                                                                                              |

### components/board/

A local Convex component with its own `issues` and `events` tables. The app
reaches it as `components.board.issues.*` and passes the board (the owner's user
id) and who acts, as components can't read `ctx.auth`. `validators.ts` holds the
validators both sides share.

### lib/ (helpers, no functions)

| File                 | What it is                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/access.ts`      | `requireUser`: the signed-in person who has confirmed their passkey if their account has one, or an error. `accessTo` and `requireProject`: what a person may do with a project, their own by name or a shared one by `~<owner>/<name>` while they are in its session or organization. `asRef` gives a name back the way the caller wrote it. |
| `lib/orgs.ts`        | An organization's members and projects, and the organizations a person is in.                                                                                                                                                                                                                                                                 |
| `lib/email.ts`       | Invite emails through Cloudflare Email Sending's REST API (`EMAIL_ACCOUNT_ID`, `EMAIL_TOKEN`), from `EMAIL_FROM` or `invites@email-bro.428.lol`, with a readable reason for each Cloudflare error code.                                                                                                                                       |
| `lib/sharedTools.ts` | Opens every MCP tool to projects shared with the agent’s person: checks their access, runs the tool as the owner, and gives names in results back shared. `actorOf` is the person, for what their agents change.                                                                                                                              |
| `lib/agentGuide.ts`  | What agents read first: the MCP instructions, and how to use each item type and item code, for get_item_types.                                                                                                                                                                                                                                |
| `lib/appUrl.ts`      | The web origins the editor is served from, from `APP_URLS`, and the passkey domain.                                                                                                                                                                                                                                                           |
| `lib/browserRun.ts`  | Cloudflare Browser Run's session API, with `BROWSER_RUN_ACCOUNT_ID` and `BROWSER_RUN_TOKEN`: open a browser, open a page in it, keep it alive and close it.                                                                                                                                                                                   |
| `lib/limits.ts`      | Every cap in one place.                                                                                                                                                                                                                                                                                                                       |
| `lib/actions.ts`     | Every action the backend runs, with its validators (`served`), and running one on a stored project.                                                                                                                                                                                                                                           |
| `lib/check.ts`       | The check before a hand-back: items off the canvas, clips under a frame, missing media, empty text, keyframes outside a clip, broken connectors and open comments, found from the items alone.                                                                                                                                                |
| `lib/changes.ts`     | Writing each change into `changes`, reading the feed, working out a project's items at an earlier revision, and what one change did to each item (`diffOf`).                                                                                                                                                                                  |
| `lib/clips.ts`       | What a suggested clip stores (`vSuggestion`): the agent's title and pitch, and the person's decision and feedback; the canvas sizes a clip can ask for; and a version's title (`vVersion`) and tile picture (`vPoster`).                                                                                                                      |
| `lib/shards.ts`      | What a shard lets an agent change, and finding a shard that is still open.                                                                                                                                                                                                                                                                    |
| `lib/steps.ts`       | `withSteps`: wraps every MCP tool so each call emits one evlog wide event and, on a project, is kept as a step; `appName`, the AI app a call comes through.                                                                                                                                                                                   |
| `lib/skills.ts`      | What one version of a skill stores (`vSkillVersion`), and the form names are stored in.                                                                                                                                                                                                                                                       |
| `lib/transcribe.ts`  | Transcribes a video through the AI Gateway, whole or one piece of its sound at a time, and times the lines to where the video plays.                                                                                                                                                                                                          |
| `lib/media.ts`       | The R2 component client, and where uploads are stored: `<user>/<hash>` keys and their `/api/media/<key>` paths.                                                                                                                                                                                                                               |
| `lib/multipart.ts`   | R2 multipart uploads through the S3 SDK: starting one, signing part links, listing the parts in R2, completing and aborting. `PART_SIZE`.                                                                                                                                                                                                     |
| `lib/importMedia.ts` | Reading a file an agent adds, from a web link or base64 data, before it is checked and stored.                                                                                                                                                                                                                                                |
| `lib/sound.ts`       | `soundInScene`: what the editor heard in a file, with its times moved to the part a video item plays.                                                                                                                                                                                                                                         |
| `lib/transcript.ts`  | A file's transcript: cleaning words, breaking lines, packing it as bytes, and where a moment of the file plays in its scene.                                                                                                                                                                                                                  |
| `lib/projects.ts`    | The project document, built from its latest snapshot and the changes since, and applying the editor's item operations to it.                                                                                                                                                                                                                  |
| `lib/items.ts`       | A project's items, one `items` row each, ordered by `order`: reading them and writing only the rows that changed.                                                                                                                                                                                                                             |
| `lib/snapshots.ts`   | Reading projects still saved the old way, as snapshots, until they move to `items` rows.                                                                                                                                                                                                                                                      |
| `lib/hash.ts`        | `sha256`: a text's SHA-256 as hex, for MCP token checks and cut video frame keys.                                                                                                                                                                                                                                                             |
| `lib/log.ts`         | `logFailure`: one JSON line in the Convex logs, found by its `event`, for an error that is caught and not thrown on; refusals are warnings. The `logs` row validators, reading a batch of log lines from the browser, and the caller's IP.                                                                                                    |

### Environment variables

| Name                                                                   | What it is                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_GITHUB_CLIENT_ID`, `AUTH_GITHUB_CLIENT_SECRET`                   | The GitHub OAuth app. Its callback URL is `<CONVEX_SITE_URL>/oauth/github/callback`.                                                                                                                                                                                                                                                                             |
| `APP_URLS`                                                             | Comma-separated origins of the editor, for example `http://localhost:4173`. Sign-in returns only to these, and passkeys work only on the first one's domain. A public host is always taken as `https`, since that is how browsers reach it.                                                                                                                      |
| `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Uploaded media, through the R2 component: an R2 API token with Object Read & Write on the bucket. Dev uses `motion-canvas-media-dev`, production `motion-canvas-media`. The bucket needs a CORS rule allowing GET and PUT with `Content-Type` from the editor origins. Large uploads PUT parts to the same bucket with signed links, so no other rule is needed. |

## Agents (MCP)

`model/mcp.ts` makes the deployment an MCP server at `<CONVEX_SITE_URL>/mcp`,
with the [`@convex-dev/mcp`](https://www.npmjs.com/package/@convex-dev/mcp)
component. `http.ts` registers its routes.

- A person pastes that URL into Claude, ChatGPT or Cursor, then approves the
  agent on the editor's `/connect` page, the first of `APP_URLS`. CLI agents use
  an API key made on `/agents` instead.
- Each editor action is one tool, made by `actionTool`. A new action becomes a
  tool with its validators in `served` (`lib/actions.ts`) and one line there.
- `transcribe_captions` calls the
  [Convex AI Gateway](https://docs.convex.dev/ai-gateway/voice), which needs a
  paid Convex plan and no keys. Files over 12 MB are refused for now.
- Tools run as the user who approved the agent, through the internal `…ForUser`
  functions. `projects:read` connections only see the read tools.
- To try it on the dev deployment:
  `npx convex run model/mcp:createApiKeyForUser '{"userId":"<users id>"}'`, then
  `claude mcp add --transport http motion-canvas <url> --header "Authorization: Bearer <key>"`.
