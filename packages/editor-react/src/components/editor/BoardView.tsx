import { useEffect, useState } from 'react';
import type {
  BoardEvent,
  BoardIssue,
  BoardMember,
  IssueChange,
  IssueStatus,
  TaskBoard,
} from '../../project/board';
import { cn, focusOnMount } from '../../lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu';
import {
  MemberMark,
  ReviewBadge,
  STATUS,
  STATUSES,
  StatusIcon,
  eventWords,
  timeAgo,
} from './boardLook';
import { TrashIcon } from './icons';

const ALL = '';

const message = (reason: unknown) =>
  reason instanceof Error ? reason.message : String(reason);

const keyOf = (member?: BoardMember) =>
  member ? `${member.kind}:${member.id ?? ''}:${member.name}` : '';

const textareaClass =
  'w-full resize-none rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24';

function StatusMenu({
  status,
  onPick,
  label,
}: {
  status?: IssueStatus;
  onPick: (status: IssueStatus) => void;
  label?: string;
}) {
  return (
    <Menu>
      <MenuTrigger render={<Button size="sm" variant="outline" />}>
        {status && <StatusIcon status={status} />}
        {label ?? (status ? STATUS[status].label : 'Status')}
      </MenuTrigger>
      <MenuPopup>
        <MenuRadioGroup
          onValueChange={value => onPick(value as IssueStatus)}
          value={status ?? null}
        >
          {STATUSES.map(value => (
            <MenuRadioItem key={value} value={value}>
              <StatusIcon status={value} />
              {STATUS[value].label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

function AssigneeMenu({
  team,
  assignee,
  onPick,
  label,
}: {
  team: BoardMember[];
  assignee?: BoardMember;
  onPick: (member: BoardMember | null) => void;
  label?: string;
}) {
  const people = team.filter(member => member.kind === 'person');
  const agents = team.filter(member => member.kind === 'agent');
  return (
    <Menu>
      <MenuTrigger render={<Button size="sm" variant="outline" />}>
        <MemberMark className="size-4" member={assignee} />
        {label ?? assignee?.name ?? 'Assign'}
      </MenuTrigger>
      <MenuPopup>
        <MenuRadioGroup
          onValueChange={value =>
            onPick(team.find(member => keyOf(member) === value) ?? null)
          }
          value={keyOf(assignee)}
        >
          <MenuRadioItem value="">Nobody</MenuRadioItem>
          <MenuSeparator />
          {people.map(member => (
            <MenuRadioItem key={keyOf(member)} value={keyOf(member)}>
              <MemberMark className="size-4" member={member} />
              {member.name}
            </MenuRadioItem>
          ))}
          <MenuSeparator />
          {agents.map(member => (
            <MenuRadioItem key={keyOf(member)} value={keyOf(member)}>
              <MemberMark className="size-4" member={member} />
              {member.name}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

function VideoMenu({
  videos,
  video,
  onPick,
  none,
}: {
  videos: string[];
  video?: string;
  onPick: (video: string) => void;
  none: string;
}) {
  return (
    <Menu>
      <MenuTrigger render={<Button size="sm" variant="outline" />}>
        {video || none}
      </MenuTrigger>
      <MenuPopup className="max-h-80 overflow-auto">
        <MenuRadioGroup
          onValueChange={value => onPick(String(value))}
          value={video ?? ALL}
        >
          <MenuRadioItem value={ALL}>{none}</MenuRadioItem>
          <MenuSeparator />
          {videos.map(name => (
            <MenuRadioItem key={name} value={name}>
              {name}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

function IssueCard({
  issue,
  parent,
  subs,
  selected,
  onOpen,
  onSelect,
  onDrag,
}: {
  issue: BoardIssue;
  parent?: BoardIssue;
  subs: BoardIssue[];
  selected: boolean;
  onOpen: () => void;
  onSelect: () => void;
  onDrag: () => void;
}) {
  const done = subs.filter(sub => sub.status === 'done').length;
  return (
    <li
      className={cn(
        'group relative flex flex-col gap-1.5 rounded-lg border bg-card p-2.5 text-sm shadow-xs/5',
        selected && 'border-ring ring-2 ring-ring/24',
      )}
      draggable
      onDragStart={event => {
        event.dataTransfer.effectAllowed = 'move';
        onDrag();
      }}
    >
      <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <input
          aria-label={`Select #${issue.number}`}
          checked={selected}
          className={cn(
            'relative z-10 size-3.5 cursor-pointer accent-current',
            !selected && 'opacity-0 group-hover:opacity-100 focus:opacity-100',
          )}
          onChange={onSelect}
          type="checkbox"
        />
        <span className="tabular-nums">#{issue.number}</span>
        {parent && (
          <span className="truncate" title={parent.title}>
            in #{parent.number}
          </span>
        )}
        <span className="ms-auto">
          <MemberMark member={issue.assignee} />
        </span>
      </div>
      <button
        className="cursor-pointer text-left font-medium leading-snug after:absolute after:inset-0 after:content-['']"
        onClick={onOpen}
        type="button"
      >
        {issue.title}
      </button>
      {(issue.project || issue.review || subs.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
          <ReviewBadge issue={issue} />
          {issue.project && (
            <span className="truncate rounded bg-muted px-1.5 py-0.5">
              {issue.project}
            </span>
          )}
          {subs.length > 0 && (
            <span className="tabular-nums">
              {done}/{subs.length} sub-issues
            </span>
          )}
        </div>
      )}
    </li>
  );
}

function ReviewActions({
  issue,
  onChange,
}: {
  issue: BoardIssue;
  onChange: (change: Omit<IssueChange, 'id'>) => void;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const open = issue.review === 'needed' || issue.review === 'reviewing';
  if (asking !== null) {
    return (
      <form
        className="flex flex-col gap-1.5"
        onSubmit={event => {
          event.preventDefault();
          onChange({ review: 'changes', note: asking });
          setAsking(null);
        }}
      >
        <textarea
          aria-label="What to change"
          autoFocus
          className={cn(textareaClass, 'min-h-16')}
          onChange={event => setAsking(event.currentTarget.value)}
          placeholder="What should change?"
          value={asking}
        />
        <div className="flex justify-end gap-1.5">
          <Button onClick={() => setAsking(null)} size="sm" variant="ghost">
            Cancel
          </Button>
          <Button size="sm" type="submit">
            Ask for changes
          </Button>
        </div>
      </form>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {!open && (
        <Button
          onClick={() => onChange({ review: 'needed' })}
          size="sm"
          variant="outline"
        >
          {issue.rounds ? 'Ask for re-review' : 'Ask for review'}
        </Button>
      )}
      {issue.review === 'needed' && (
        <Button
          onClick={() => onChange({ review: 'reviewing' })}
          size="sm"
          variant="outline"
        >
          Start review
        </Button>
      )}
      {open && (
        <>
          <Button onClick={() => onChange({ review: 'approved' })} size="sm">
            {issue.draft ? 'Approve and merge' : 'Approve'}
          </Button>
          <Button onClick={() => setAsking('')} size="sm" variant="outline">
            Ask for changes
          </Button>
        </>
      )}
      {issue.review && (
        <Button
          onClick={() => onChange({ review: null })}
          size="sm"
          variant="ghost"
        >
          No review
        </Button>
      )}
    </div>
  );
}

function History({ board, issue }: { board: TaskBoard; issue: BoardIssue }) {
  const [events, setEvents] = useState<BoardEvent[] | null>(null);
  const { history } = board;
  const { id, updatedAt } = issue;
  useEffect(() => {
    let live = true;
    history(id).then(
      found => live && setEvents(found),
      () => live && setEvents([]),
    );
    return () => {
      live = false;
    };
  }, [history, id, updatedAt]);
  if (events === null) {
    return <p className="text-muted-foreground text-xs">Loading…</p>;
  }
  return (
    <ol aria-label="History" className="flex flex-col gap-2">
      {events.map(event => (
        <li className="flex gap-2 text-xs" key={event.id}>
          <MemberMark className="size-4" member={event.by} />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">
                {event.by.name}
              </span>{' '}
              {eventWords(event)} · {timeAgo(event.at)}
            </p>
            {event.note && event.kind !== 'review' && (
              <p className="whitespace-pre-wrap rounded-md bg-muted px-2 py-1.5 text-foreground">
                {event.note}
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function IssueDetails({
  board,
  issue,
  subs,
  parent,
  onOpen,
  onClose,
  run,
}: {
  board: TaskBoard;
  issue: BoardIssue;
  subs: BoardIssue[];
  parent?: BoardIssue;
  onOpen: (id: string) => void;
  onClose: () => void;
  run: (action: () => Promise<unknown>) => void;
}) {
  const [sub, setSub] = useState('');
  const change = (fields: Omit<IssueChange, 'id'>) =>
    run(() => board.change([{ id: issue.id, ...fields }]));

  return (
    <aside
      aria-label={`Issue #${issue.number}`}
      className="scroll-fade flex w-[26rem] shrink-0 flex-col gap-4 overflow-auto border-l bg-sidebar p-5"
    >
      <div className="flex items-center gap-2 text-muted-foreground text-sm">
        <span className="tabular-nums">#{issue.number}</span>
        {parent && (
          <button
            className="cursor-pointer truncate hover:text-foreground"
            onClick={() => onOpen(parent.id)}
            type="button"
          >
            in #{parent.number} {parent.title}
          </button>
        )}
        <Button className="ms-auto" onClick={onClose} size="sm" variant="ghost">
          Close
        </Button>
      </div>
      <input
        aria-label="Title"
        className="w-full bg-transparent font-semibold text-lg outline-none"
        defaultValue={issue.title}
        key={`title-${issue.id}-${issue.title}`}
        onBlur={event => {
          const title = event.currentTarget.value.trim();
          if (title && title !== issue.title) change({ title });
        }}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      <textarea
        aria-label="Notes"
        className={cn(textareaClass, 'min-h-20')}
        defaultValue={issue.notes ?? ''}
        key={`notes-${issue.id}-${issue.notes ?? ''}`}
        onBlur={event => {
          const notes = event.currentTarget.value;
          if (notes !== (issue.notes ?? '')) change({ notes: notes || null });
        }}
        placeholder="Add notes"
      />
      <div className="flex flex-wrap gap-1.5">
        <StatusMenu
          onPick={status => change({ status })}
          status={issue.status}
        />
        <AssigneeMenu
          assignee={issue.assignee}
          onPick={assignee => change({ assignee })}
          team={board.team ?? []}
        />
        <VideoMenu
          none="No video"
          onPick={video => change({ project: video || null })}
          video={issue.project}
          videos={board.videos}
        />
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="flex items-center gap-2 font-semibold text-sm">
          Review
          <ReviewBadge issue={issue} />
          {issue.reviewer && issue.review !== 'needed' && (
            <span className="font-normal text-muted-foreground text-xs">
              by {issue.reviewer.name}
            </span>
          )}
        </h3>
        {issue.draft && (
          <p className="text-muted-foreground text-xs">
            Its changes wait in the draft {issue.draft}. Approving merges them
            into {issue.project ?? 'the video'}.
          </p>
        )}
        <ReviewActions issue={issue} key={issue.id} onChange={change} />
      </section>

      {issue.result && (
        <section className="flex flex-col gap-1">
          <h3 className="font-semibold text-sm">Report</h3>
          <p className="whitespace-pre-wrap text-sm">{issue.result}</p>
        </section>
      )}

      <section className="flex flex-col gap-1.5">
        <h3 className="font-semibold text-sm">Sub-issues</h3>
        <ul className="flex flex-col">
          {subs.map(child => (
            <li key={child.id}>
              <button
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-accent"
                onClick={() => onOpen(child.id)}
                type="button"
              >
                <StatusIcon status={child.status} />
                <span className="min-w-0 flex-1 truncate">{child.title}</span>
                <MemberMark className="size-4" member={child.assignee} />
              </button>
            </li>
          ))}
        </ul>
        <form
          onSubmit={event => {
            event.preventDefault();
            const title = sub.trim();
            if (!title) return;
            setSub('');
            run(() =>
              board.add([
                {
                  title,
                  parent: issue.id,
                  ...(issue.project ? { project: issue.project } : {}),
                },
              ]),
            );
          }}
        >
          <Input
            aria-label="Add a sub-issue"
            onChange={event => setSub(event.currentTarget.value)}
            placeholder="Add a sub-issue"
            size="sm"
            value={sub}
          />
        </form>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="font-semibold text-sm">History</h3>
        <History board={board} issue={issue} />
      </section>

      <Button
        className="self-start"
        onClick={() => {
          run(() => board.remove([issue.id]));
          onClose();
        }}
        size="sm"
        variant="destructive-outline"
      >
        <TrashIcon />
        Delete issue
      </Button>
    </aside>
  );
}

/**
 * The person's board, in place of the canvas and the timeline: issues for
 * their videos in columns by status, moved by dragging or many at once, each
 * with its sub-issues, review and history.
 */
export function BoardView({
  board,
  focus,
  onClose,
}: {
  board: TaskBoard;
  /** An issue to open first. */
  focus?: string;
  onClose: () => void;
}) {
  const [video, setVideo] = useState<string>(ALL);
  const [reviewOnly, setReviewOnly] = useState(false);
  const [open, setOpen] = useState<string | null>(focus ?? null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState<string[]>([]);
  const [over, setOver] = useState<IssueStatus | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);

  const issues = board.issues ?? [];
  const byId = new Map(issues.map(issue => [issue.id, issue]));
  const subsOf = (id: string) =>
    issues.filter(issue => issue.parent === id).reverse();
  const shown = issues
    .filter(issue => video === ALL || issue.project === video)
    .filter(
      issue =>
        !reviewOnly ||
        issue.review === 'needed' ||
        issue.review === 'reviewing',
    )
    .reverse();
  const opened = open ? byId.get(open) : undefined;
  const waiting = issues.filter(
    issue => issue.review === 'needed' || issue.review === 'reviewing',
  ).length;

  const run = (action: () => Promise<unknown>) => {
    setError(null);
    action().catch((reason: unknown) => setError(message(reason)));
  };
  const changeAll = (ids: string[], fields: Omit<IssueChange, 'id'>) =>
    run(() => board.change(ids.map(id => ({ id, ...fields }))));
  const toggle = (id: string) =>
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const picked = [...selected].filter(id => byId.has(id));

  return (
    <div
      className="absolute inset-0 z-30 flex bg-background outline-none"
      onKeyDown={event => {
        const target = event.target as HTMLElement;
        if (
          event.key === 'Escape' &&
          !['INPUT', 'TEXTAREA'].includes(target.tagName)
        ) {
          if (open) setOpen(null);
          else onClose();
        } else event.stopPropagation();
      }}
      ref={focusOnMount}
      tabIndex={-1}
    >
      <main className="flex min-w-0 flex-1 flex-col gap-4 px-8 py-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto font-semibold text-xl">Board</h1>
          <VideoMenu
            none="All videos"
            onPick={setVideo}
            video={video}
            videos={board.videos}
          />
          <Button
            aria-pressed={reviewOnly}
            data-pressed={reviewOnly ? '' : undefined}
            onClick={() => setReviewOnly(!reviewOnly)}
            size="sm"
            variant="outline"
          >
            Needs review{waiting > 0 ? ` · ${waiting}` : ''}
          </Button>
          <form
            onSubmit={event => {
              event.preventDefault();
              const text = title.trim();
              if (!text) return;
              setTitle('');
              run(() =>
                board.add([
                  { title: text, ...(video === ALL ? {} : { project: video }) },
                ]),
              );
            }}
          >
            <Input
              aria-label="New issue"
              className="w-64!"
              onChange={event => setTitle(event.currentTarget.value)}
              placeholder={
                video === ALL ? 'New issue' : `New issue for ${video}`
              }
              size="sm"
              value={title}
            />
          </form>
          <Button onClick={onClose} size="sm">
            Back to editor
          </Button>
        </div>

        {picked.length > 0 && (
          <div
            aria-label="Selected issues"
            className="flex flex-wrap items-center gap-1.5 rounded-lg bg-muted px-3 py-2 text-sm"
            role="toolbar"
          >
            <span className="mr-1 font-medium">{picked.length} selected</span>
            <StatusMenu
              label="Move to"
              onPick={status => changeAll(picked, { status })}
            />
            <AssigneeMenu
              label="Assign to"
              onPick={assignee => changeAll(picked, { assignee })}
              team={board.team ?? []}
            />
            <Button
              onClick={() => changeAll(picked, { review: 'needed' })}
              size="sm"
              variant="outline"
            >
              Ask for review
            </Button>
            <Button
              onClick={() => {
                run(() => board.remove(picked));
                setSelected(new Set());
              }}
              size="sm"
              variant="destructive-outline"
            >
              Delete
            </Button>
            <Button
              className="ms-auto"
              onClick={() => setSelected(new Set())}
              size="sm"
              variant="ghost"
            >
              Clear
            </Button>
          </div>
        )}

        {error && (
          <p className="text-destructive-foreground text-sm" role="alert">
            {error}
          </p>
        )}

        <div className="grid min-h-0 flex-1 auto-cols-[minmax(15rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-2">
          {STATUSES.map(status => {
            const column = shown.filter(issue => issue.status === status);
            return (
              <section
                aria-label={STATUS[status].label}
                className={cn(
                  'flex min-h-0 flex-col gap-2 rounded-xl bg-muted/48 p-2 transition-colors',
                  over === status && 'bg-accent ring-2 ring-ring/24',
                )}
                key={status}
                onDragLeave={() => setOver(null)}
                onDragOver={event => {
                  if (dragging.length === 0) return;
                  event.preventDefault();
                  setOver(status);
                }}
                onDrop={event => {
                  event.preventDefault();
                  setOver(null);
                  const moved = dragging.filter(
                    id => byId.get(id)?.status !== status,
                  );
                  setDragging([]);
                  if (moved.length) changeAll(moved, { status });
                }}
              >
                <h2 className="flex items-center gap-2 px-1.5 pt-1 font-medium text-sm">
                  <StatusIcon status={status} />
                  {STATUS[status].label}
                  <span className="text-muted-foreground tabular-nums">
                    {column.length}
                  </span>
                </h2>
                <ol className="scroll-fade flex min-h-0 flex-col gap-2 overflow-auto">
                  {board.issues === undefined && status === 'todo' && (
                    <li className="h-20 animate-pulse rounded-lg bg-muted" />
                  )}
                  {column.map(issue => (
                    <IssueCard
                      issue={issue}
                      key={issue.id}
                      onDrag={() =>
                        setDragging(
                          selected.has(issue.id) ? picked : [issue.id],
                        )
                      }
                      onOpen={() => setOpen(issue.id)}
                      onSelect={() => toggle(issue.id)}
                      parent={issue.parent ? byId.get(issue.parent) : undefined}
                      selected={selected.has(issue.id)}
                      subs={subsOf(issue.id)}
                    />
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
      </main>
      {opened && (
        <IssueDetails
          board={board}
          issue={opened}
          key={opened.id}
          onClose={() => setOpen(null)}
          onOpen={setOpen}
          parent={opened.parent ? byId.get(opened.parent) : undefined}
          run={run}
          subs={subsOf(opened.id)}
        />
      )}
    </div>
  );
}
