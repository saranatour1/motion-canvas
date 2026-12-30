export const MAX_PROJECT_LENGTH = 8 * 1024 * 1024;

export const MAX_ITEM_LENGTH = 800_000;

export const SNAPSHOT_PART_LENGTH = 800_000;

export const MAX_SNAPSHOT_PARTS = 64;

export const SNAPSHOT_EVERY = 100;

export const SNAPSHOT_CHANGES_LENGTH = 256 * 1024;

export const SNAPSHOT_DROP_BATCH = 4;

export const SYNC_READ_BUDGET = 4 * 1024 * 1024;

export const MAX_UPLOAD_SIZE = 5 * 1024 * 1024 * 1024;

export const MAX_UPLOADED_BYTES = 20 * 1024 * 1024 * 1024;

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

export const UPLOAD_EXPIRY = 7 * 24 * 60 * 60 * 1000;

export const UPLOAD_LINK_LIFETIME = 15 * 60;

export const MAX_PART_LINKS = 50;

export const RESERVATION_EXPIRY = 24 * 60 * 60 * 1000;

export const UPLOAD_TYPES = ['image/', 'video/', 'audio/', 'font/'];

export const MAX_TRANSCRIBE_SIZE = 12 * 1024 * 1024;

export const PIECE_SIZE = 8 * 1024 * 1024;

export const PIECE_CONCURRENCY = 6;

export const MAX_TRANSCRIBE_SECONDS = 3 * 60 * 60;

export const MAX_RUNNING_JOBS = 2;

export const JOB_TIMEOUT = 31 * 60 * 1000;

export const TRANSCRIBE_TIMEOUT = 8 * 60 * 1000;

export const MAX_CHANGE_LENGTH = 800_000;

export const MAX_KEPT_CHANGES = 500;

export const MAX_BATCH_ACTIONS = 200;

export const MAX_SHARDS = 50;

export const SHARD_CLAIM_TIMEOUT = 15 * 60 * 1000;

export const MAX_SOUND_BYTES = 900_000;

export const MAX_TRANSCRIPT_BYTES = 900_000;

export const MAX_IMPORT_SIZE = 20 * 1024 * 1024;

export const IMPORT_TIMEOUT = 60 * 1000;

export const MAX_FRAME_WIDTH = 1920;

export const MAX_VIDEO_FRAMES = 12;

export const FRAME_CUT_LIFETIME = 24 * 60 * 60 * 1000;

export const MAX_FRAME_IMAGE_SIZE = 600_000;

export const FRAME_REQUEST_AGE = 60 * 1000;

export const MAX_HANDBACK_NOTES = 8;

export const MAX_HANDBACK_NAME = 40;

export const MAX_HANDBACK_NOTE = 80;
export const MAX_MEDIA_CHECKED = 2000;

export const MAX_CLIPS = 100;

export const MAX_VERSIONS = 30;

export const MAX_POSTER_LENGTH = 2048;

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

export const MAX_SKILLS = 50;

export const MAX_SKILL_NAME = 60;

export const MAX_SKILL_NOTE = 300;

export const MAX_SKILL_BODY = 20_000;

export const MAX_SKILL_VERSIONS = 10;

export const MAX_MEMBERS = 50;

export const MAX_ORG_MEMBERS = 100;

export const MAX_ORGS = 20;

export const MAX_ORG_PROJECTS = 200;

export const INVITE_EMAILS_PER_HOUR = 30;

export const AGENT_STEPS_SHOWN = 300;

export const MAX_STEP_ITEMS = 12;

export const MAX_LOOK_LENGTH = 120;

export const EXPORT_AGE = 30 * 60 * 1000;

export const EXPORT_LEASE = 60 * 1000;

export const EXPORT_HANDOFF = 10 * 1000;
