import { useId, useState } from 'react';
import type { BoardIssue, TaskBoard } from '../../project/board';
import { Button } from '../ui/button';
import { MemberMark, ReviewBadge, StatusIcon } from './boardLook';

const ANY_AGENT = { kind: 'agent' as const, name: 'Any agent' };

const message = (reason: unknown) =>
  reason instanceof Error ? reason.message : String(reason);

const isOpen = (issue: BoardIssue) =>
  issue.status === 'todo' ||
  issue.status === 'in_progress' ||
  issue.status === 'failed' ||
  issue.review === 'needed' ||
  issue.review === 'reviewing';

/**
 * This video's open issues on the board, and a box to ask agents for more,
 * which adds an issue any agent picks up at its next step.
 */
export function VideoIssues({
  board,
  video,
  onOpenBoard,
}: {
  board: TaskBoard;
  video: string;
  onOpenBoard: (issue?: string) => void;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const open = (board.issues ?? [])
    .filter(issue => issue.project === video && isOpen(issue))
    .reverse();

  const send = () => {
    const title = text.trim();
    if (!title) return;
    board.add([{ title, project: video, assignee: ANY_AGENT }]).then(
      () => {
        setText('');
        setError(null);
      },
      (reason: unknown) => setError(message(reason)),
    );
  };

  return (
    <section aria-label="Board" className="flex flex-col gap-1.5">
      <form
        className="flex flex-col gap-1.5"
        onSubmit={event => {
          event.preventDefault();
          send();
        }}
      >
        <label className="font-semibold text-sm" htmlFor={id}>
          Ask your agents
        </label>
        <textarea
          className="min-h-16 resize-none rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24"
          id={id}
          onChange={event => setText(event.currentTarget.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
          placeholder="Also make the title red"
          value={text}
        />
        <div className="flex items-center gap-2">
          <p className="flex-1 text-muted-foreground text-xs">
            Goes on the board for any agent to pick up at its next step.
          </p>
          <Button size="xs" type="submit">
            Ask
          </Button>
        </div>
        {error && (
          <p className="text-destructive-foreground text-xs">{error}</p>
        )}
      </form>
      <h3 className="mt-1 flex items-center gap-2 px-1 font-semibold text-sm">
        <span className="flex-1">On the board</span>
        <Button onClick={() => onOpenBoard()} size="xs" variant="ghost">
          Open board
        </Button>
      </h3>
      {open.length === 0 ? (
        <p className="px-1 text-muted-foreground text-xs">
          Nothing open for this video.
        </p>
      ) : (
        <ol aria-label="Open issues" className="flex flex-col gap-0.5">
          {open.map(issue => (
            <li key={issue.id}>
              <button
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
                onClick={() => onOpenBoard(issue.id)}
                type="button"
              >
                <StatusIcon status={issue.status} />
                <span className="min-w-0 flex-1 truncate">{issue.title}</span>
                <ReviewBadge issue={issue} />
                <MemberMark className="size-4" member={issue.assignee} />
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
