// Every cap in one place.

/** The largest project, in characters, so loading or copying one fits in a function's 16 MiB. */
export const MAX_PROJECT_LENGTH = 8 * 1024 * 1024;

/** The largest item, so it fits in a snapshot part under Convex's 1 MiB a row. */
export const MAX_ITEM_LENGTH = 800_000;

/** The most characters of items in one snapshot row. */
export const SNAPSHOT_PART_LENGTH = 800_000;

export const MAX_SNAPSHOT_PARTS = 64;

/** A new snapshot is taken after this many changes since the last one. */
export const SNAPSHOT_EVERY = 100;

/** Or once the changes since the last snapshot hold this many characters. */
export const SNAPSHOT_CHANGES_LENGTH = 256 * 1024;

export const SNAPSHOT_DROP_BATCH = 4;

/** The most an editor catching up on changes reads before it loads the project again instead. */
export const SYNC_READ_BUDGET = 4 * 1024 * 1024;

/**
 * The largest file a person can upload. Files go straight to R2, large ones in
 * parts (`lib/multipart.ts`), and are read back through the Worker as a
 * stream, so no request body holds a whole file.
 */
export const MAX_UPLOAD_SIZE = 5 * 1024 * 1024 * 1024;

/** How much a person can upload in all. */
export const MAX_UPLOADED_BYTES = 20 * 1024 * 1024 * 1024;

/** A size in bytes as the limits are told, such as "5 GB". */
export const formatBytes = (bytes: number) =>
  bytes >= 1024 ** 3
    ? new Intl.NumberFormat('en', {
        style: 'unit',
        unit: 'gigabyte',
        maximumFractionDigits: 1,
      }).format(bytes / 1024 ** 3)
    : new Intl.NumberFormat('en', {
        style: 'unit',
        unit: 'megabyte',
        maximumFractionDigits: 0,
      }).format(bytes / 1024 ** 2);

/**
 * How long an upload in parts may take before it is dropped. R2 drops the
 * parts of an upload that isn't finished within 7 days anyway.
 */
export const UPLOAD_EXPIRY = 7 * 24 * 60 * 60 * 1000;

export const UPLOAD_LINK_LIFETIME = 15 * 60;

/** The most links to put parts of a large file to that one call gives. */
export const MAX_PART_LINKS = 50;

export const RESERVATION_EXPIRY = 24 * 60 * 60 * 1000;

/** The kinds of files that can be uploaded, by the start of their type. */
export const UPLOAD_TYPES = ['image/', 'video/', 'audio/', 'font/'];

/**
 * The largest file a transcription takes. The AI Gateway takes requests of
 * up to 16 MiB, and base64 makes the file a third larger.
 */
export const MAX_TRANSCRIBE_SIZE = 12 * 1024 * 1024;

export const PIECE_SIZE = 8 * 1024 * 1024;

export const PIECE_CONCURRENCY = 6;

export const MAX_TRANSCRIBE_SECONDS = 3 * 60 * 60;

/** How many jobs, such as transcriptions, a person can have running at once. */
export const MAX_RUNNING_JOBS = 2;

/**
 * How long a job may run before it's marked failed. Longer than an action may
 * run (30 minutes), so a job whose action died still ends.
 */
export const JOB_TIMEOUT = 31 * 60 * 1000;

/** How long a transcription may wait on the AI Gateway. */
export const TRANSCRIBE_TIMEOUT = 8 * 60 * 1000;

/** The largest change kept whole in a project's history, in characters. */
export const MAX_CHANGE_LENGTH = 800_000;

/** How many of a project's latest changes are kept, for the feed and checkpoints. */
export const MAX_KEPT_CHANGES = 500;

/** The most actions one batch of edits takes. */
export const MAX_BATCH_ACTIONS = 200;

/** The most shards one call splits a job into. */
export const MAX_SHARDS = 50;

/** How long a claimed shard stays with its agent without an edit, before another can claim it. */
export const SHARD_CLAIM_TIMEOUT = 15 * 60 * 1000;

/** The most bytes of beats, onsets and loudness kept for one file, under Convex's 1 MiB a row. */
export const MAX_SOUND_BYTES = 900_000;

export const MAX_TRANSCRIPT_BYTES = 900_000;

/**
 * The largest file an agent can add from a link or as data. The whole file is
 * held in an action's memory, which is at most 64 MiB, while it is stored.
 */
export const MAX_IMPORT_SIZE = 20 * 1024 * 1024;

/** How long adding a file from a link may wait on the other site. */
export const IMPORT_TIMEOUT = 60 * 1000;

/** The widest frame an agent can ask to see, in pixels. */
export const MAX_FRAME_WIDTH = 1920;

export const MAX_VIDEO_FRAMES = 12;

export const FRAME_CUT_LIFETIME = 24 * 60 * 60 * 1000;

/** The longest picture of a frame kept for an agent, as a data URL. */
export const MAX_FRAME_IMAGE_LENGTH = 800_000;

/** How long a frame request waits for an editor before it's left out. */
export const FRAME_REQUEST_AGE = 60 * 1000;

/** The most places an agent hands back for the person to watch first. */
export const MAX_HANDBACK_NOTES = 8;

/** The longest name of a place handed back, read while it plays. */
export const MAX_HANDBACK_NAME = 40;

/** The longest note on a place handed back: one short line. */
export const MAX_HANDBACK_NOTE = 80;
/** How many of a project's media links the check looks up. */
export const MAX_MEDIA_CHECKED = 2000;

/** The most clips one project can have, so a busy agent can't fill the list. */
export const MAX_CLIPS = 100;

/** The most versions a project can have besides itself. */
export const MAX_VERSIONS = 30;

/** The longest link a project's poster can have. */
export const MAX_POSTER_LENGTH = 2048;

/** The longest a clip's pitch or the person's feedback on it can be. */
export const MAX_PITCH_LENGTH = 2_000;

export const JOB_RETENTION = 7 * 24 * 60 * 60 * 1000;

export const JOB_SWEEP_SIZE = 500;

export const LOG_RETENTION = 30 * 24 * 60 * 60 * 1000;

export const LOG_SWEEP_SIZE = 1000;

export const MAX_LOG_ENTRIES = 20;

export const MAX_LOG_BODY = 64 * 1024;

export const USER_LOG_LINES_PER_MINUTE = 120;

export const GUEST_LOG_LINES_PER_MINUTE = 600;

export const DELETED_RETENTION = 30 * 24 * 60 * 60 * 1000;

export const DELETED_SWEEP_SIZE = 20;

export const PURGE_BATCH = 100;

export const PROJECT_LIST_LIMIT = 500;

export const MAX_PROJECT_ITEMS = 8192;
export const HISTORY_READ_BUDGET = 12 * 1024 * 1024;

/** The most skills one person can have. */
export const MAX_SKILLS = 50;

/** The longest a skill's name can be. */
export const MAX_SKILL_NAME = 60;

/** The longest a skill's description, or the note on a version, can be. */
export const MAX_SKILL_NOTE = 300;

/** The longest a skill's playbook can be. */
export const MAX_SKILL_BODY = 20_000;

/** How many versions of a skill are kept, the current one included. */
export const MAX_SKILL_VERSIONS = 10;

/** The most people a project's session holds, besides its owner. */
export const MAX_MEMBERS = 50;

/** The most people in an organization. */
export const MAX_ORG_MEMBERS = 100;

/** The most organizations a person can be in. */
export const MAX_ORGS = 20;

/** The most projects shared with one organization. */
export const MAX_ORG_PROJECTS = 200;

/** How many invite emails one person can send in an hour. */
export const INVITE_EMAILS_PER_HOUR = 30;

export const AGENT_STEPS_SHOWN = 300;

export const MAX_STEP_ITEMS = 12;

/** The longest scene or item name kept for where someone is looking. */
export const MAX_LOOK_LENGTH = 120;

export const EXPORT_AGE = 30 * 60 * 1000;

export const EXPORT_LEASE = 60 * 1000;

export const EXPORT_HANDOFF = 10 * 1000;
