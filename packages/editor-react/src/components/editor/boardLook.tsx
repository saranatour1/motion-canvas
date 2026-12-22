import type {
  BoardEvent,
  BoardIssue,
  BoardMember,
  IssueStatus,
} from '../../project/board';
import { cn } from '../../lib/utils';

export const STATUSES: IssueStatus[] = [
  'todo',
  'in_progress',
  'done',
  'failed',
  'cancelled',
];

export const STATUS: Record<
  IssueStatus,
  { label: string; icon: string; tone: string }
> = {
  todo: {
    label: 'To do',
    icon: 'M12 3a9 9 0 110 18 9 9 0 010-18z',
    tone: 'text-muted-foreground',
  },
  in_progress: {
    label: 'In progress',
    icon: 'M12 3a9 9 0 110 18 9 9 0 010-18zM12 7a5 5 0 010 10z',
    tone: 'text-amber-600 dark:text-amber-400',
  },
  done: {
    label: 'Done',
    icon: 'M12 3a9 9 0 110 18 9 9 0 010-18zM8 12l3 3 5-6',
    tone: 'text-violet-600 dark:text-violet-400',
  },
  failed: {
    label: 'Failed',
    icon: 'M12 3a9 9 0 110 18 9 9 0 010-18zM12 8v5M12 16v.5',
    tone: 'text-destructive-foreground',
  },
  cancelled: {
    label: 'Cancelled',
    icon: 'M12 3a9 9 0 110 18 9 9 0 010-18zM9 9l6 6M15 9l-6 6',
    tone: 'text-muted-foreground/70',
  },
};

export function StatusIcon({
  status,
  className,
}: {
  status: IssueStatus;
  className?: string;
}) {
  const look = STATUS[status];
  return (
    <svg
      aria-label={look.label}
      className={cn('size-4 shrink-0', look.tone, className)}
      fill="none"
      role="img"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      <path d={look.icon} />
    </svg>
  );
}

/** The issue's review in a few words, or `null` without one. */
export function reviewOf(issue: Pick<BoardIssue, 'review' | 'rounds'>) {
  switch (issue.review) {
    case 'needed':
      return {
        label: (issue.rounds ?? 1) > 1 ? 'Needs re-review' : 'Needs review',
        tone: 'bg-amber-500/12 text-amber-700 dark:text-amber-300',
      };
    case 'reviewing':
      return {
        label: 'In review',
        tone: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
      };
    case 'approved':
      return {
        label: 'Approved',
        tone: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
      };
    case 'changes':
      return {
        label: 'Changes asked',
        tone: 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
      };
    default:
      return null;
  }
}

export function ReviewBadge({ issue }: { issue: BoardIssue }) {
  const review = reviewOf(issue);
  if (!review) return null;
  return (
    <span
      className={cn(
        'shrink-0 rounded px-1.5 py-0.5 font-medium text-[0.6875rem]',
        review.tone,
      )}
    >
      {review.label}
    </span>
  );
}

/** A person's initial, or a square for an agent. */
export function MemberMark({
  member,
  className,
}: {
  member?: BoardMember;
  className?: string;
}) {
  if (!member) {
    return (
      <span
        aria-label="Nobody"
        className={cn(
          'size-5 shrink-0 rounded-full border border-muted-foreground/40 border-dashed',
          className,
        )}
        role="img"
      />
    );
  }
  return (
    <span
      aria-label={member.name}
      className={cn(
        'flex size-5 shrink-0 items-center justify-center font-semibold text-[0.625rem] text-white',
        member.kind === 'agent'
          ? 'rounded-md bg-linear-135 from-violet-500 to-indigo-600'
          : 'rounded-full bg-linear-135 from-sky-500 to-cyan-600',
        className,
      )}
      role="img"
      title={member.name}
    >
      {member.kind === 'agent' && !member.id
        ? '*'
        : member.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const ago = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

export function timeAgo(at: number, now = Date.now()) {
  const minutes = Math.round((at - now) / 60_000);
  if (minutes > -1) return 'just now';
  if (minutes > -60) return ago.format(minutes, 'minute');
  if (minutes > -60 * 24) return ago.format(Math.round(minutes / 60), 'hour');
  return ago.format(Math.round(minutes / 60 / 24), 'day');
}

const statusName = (value?: string) =>
  value && value in STATUS ? STATUS[value as IssueStatus].label : value;

const REVIEW_WORDS: Record<string, string> = {
  needed: 'asked for review',
  reviewing: 'started reviewing',
  approved: 'approved it',
  changes: 'asked for changes',
};

/** What happened, in words after the name of who did it. */
export function eventWords(event: BoardEvent) {
  switch (event.kind) {
    case 'created':
      return 'created the issue';
    case 'status':
      return `moved it from ${statusName(event.from)} to ${statusName(event.to)}`;
    case 'review':
      return event.to
        ? `${REVIEW_WORDS[event.to]}${event.note ? ` (${event.note.toLowerCase()})` : ''}`
        : 'took the review off';
    case 'assignee':
      return event.to
        ? `assigned it to ${event.to}`
        : `unassigned ${event.from}`;
    case 'title':
      return `renamed it to “${event.to}”`;
    case 'notes':
      return 'edited the notes';
    case 'project':
      return event.to ? `put it on ${event.to}` : 'took it off its video';
    case 'parent':
      return 'moved it under another issue';
    case 'draft':
      return event.to
        ? `put its changes in the draft ${event.to}`
        : 'closed its draft';
    case 'result':
      return 'reported back';
    case 'comment':
      return 'commented';
  }
}
