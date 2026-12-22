import { useEffect, useState } from 'react';
import type { AgentStep } from '../../project/store';
import { cn } from '../../lib/utils';

const COLORS = [
  'bg-sky-500',
  'bg-violet-500',
  'bg-amber-500',
  'bg-emerald-500',
  'bg-rose-500',
  'bg-cyan-500',
  'bg-fuchsia-500',
  'bg-lime-500',
];

export const YOU = 'You';

const WINDOW = 10 * 60 * 1000;
const STALE = 10 * 60 * 1000;
const ACTIVE = 2 * 60 * 1000;

const WORDS: Record<string, (step: AgentStep) => string> = {
  get_project: () => 'Reading the project',
  get_item_types: () => 'Reading the item types',
  get_frame: step =>
    step.frame === undefined
      ? 'Looking at a frame'
      : `Looking at frame ${step.frame}`,
  get_sound: () => 'Listening to the sound',
  get_changes: () => 'Catching up on changes',
  get_diff: () => 'Reading a change',
  get_keyframes: () => 'Reading keyframes',
  get_comments: () => 'Reading your comments',
  get_job: () => 'Checking on a job',
  check_project: () => 'Checking the video',
  apply_batch: step =>
    step.steps === undefined
      ? 'Applying a batch'
      : `Applying ${step.steps} step${step.steps === 1 ? '' : 's'} at once`,
  create_shards: () => 'Splitting the job into checkpoints',
  claim_shard: () => 'Taking a checkpoint',
  finish_shard: () => 'Finishing a checkpoint',
  list_shards: () => 'Checking on the checkpoints',
  create_checkpoint: () => 'Marking a checkpoint',
  restore_checkpoint: () => 'Going back to a checkpoint',
  transcribe_captions: () => 'Transcribing',
  hand_back: () => 'Handing the video back',
  write_script: () => 'Writing the script',
  list_skills: () => 'Reading your playbooks',
  get_skill: () => 'Reading a playbook',
  save_skill: () => 'Updating a playbook',
};

/** A tool call in plain words, such as "Looking at frame 90". */
export function stepWords(step: AgentStep) {
  const words = WORDS[step.tool];
  if (words) return words(step);
  const plain = step.tool.replaceAll('_', ' ');
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}

/** Whether a step is still waiting on its call, which may never answer. */
export const isRunning = (step: AgentStep, now: number) =>
  step.status === 'running' && now - step.at < STALE;

export const endOf = (step: AgentStep, now: number) =>
  isRunning(step, now) ? now : step.at + (step.durationMs ?? 0);

/** A color for each agent, in the order they first showed up. */
export function laneColors(steps: AgentStep[]) {
  const colors = new Map<string, string>();
  for (const step of [...steps].sort((a, b) => a.at - b.at)) {
    if (!colors.has(step.agent)) {
      colors.set(step.agent, COLORS[colors.size % COLORS.length]);
    }
  }
  colors.set(YOU, 'bg-foreground/60');
  return colors;
}

/** The time now, ticking every second while `live`. */
export function useNow(live: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  return now;
}

const ago = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

function sinceLabel(ms: number) {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return ago.format(-seconds, 'second');
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return ago.format(-minutes, 'minute');
  return ago.format(-Math.round(minutes / 60), 'hour');
}

const BAR: Record<AgentStep['kind'], string> = {
  read: 'opacity-40',
  edit: '',
  coordinate: 'ring-1 ring-foreground/40',
};

/**
 * One lane per agent on a shared clock of the last ten minutes, so agents
 * working at once show side by side: each tool call is a bar as long as it
 * took, faint for reading, solid for edits and outlined for coordinating.
 */
export function AgentLanes({
  steps,
  colors,
  now,
  focus,
  onFocus,
}: {
  /** Newest first. */
  steps: AgentStep[];
  colors: Map<string, string>;
  now: number;
  focus: string | null;
  onFocus: (agent: string | null) => void;
}) {
  const latest = steps.reduce(
    (end, step) => Math.max(end, endOf(step, now)),
    0,
  );
  const live = steps.some(step => isRunning(step, now));
  const end = live || now - latest < WINDOW ? now : latest;
  const start = end - WINDOW;
  const recent = steps.filter(step => endOf(step, now) >= start);
  const lanes = [...new Set(recent.map(step => step.agent))].map(agent => {
    const own = recent.filter(step => step.agent === agent);
    return { agent, own, last: own[0] };
  });
  const working = lanes.filter(
    lane => isRunning(lane.last, now) || now - endOf(lane.last, now) < ACTIVE,
  ).length;

  if (lanes.length === 0) return null;

  return (
    <section aria-label="Agents" className="flex flex-col gap-1.5">
      <h3 className="flex items-center gap-2 px-1 font-medium text-xs">
        <span className="relative flex size-2">
          {working > 0 && (
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60" />
          )}
          <span
            className={cn(
              'relative inline-flex size-2 rounded-full',
              working > 0 ? 'bg-emerald-500' : 'bg-muted-foreground/40',
            )}
          />
        </span>
        {working > 0
          ? `${working} agent${working === 1 ? '' : 's'} working`
          : 'Agents, last 10 minutes'}
      </h3>
      <ol className="flex flex-col gap-1">
        {lanes.map(({ agent, own, last }) => {
          const running = isRunning(last, now);
          const pressed = focus === agent;
          return (
            <li key={agent}>
              <button
                aria-pressed={pressed}
                className={cn(
                  'flex w-full cursor-pointer flex-col gap-1 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent',
                  pressed && 'bg-accent',
                )}
                onClick={() => onFocus(pressed ? null : agent)}
                type="button"
              >
                <span className="flex items-center gap-2">
                  <span
                    className={cn(
                      'size-2 shrink-0 rounded-full',
                      colors.get(agent),
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {agent}
                  </span>
                  <span className="shrink-0 text-muted-foreground">
                    {running ? 'Working' : sinceLabel(now - endOf(last, now))}
                  </span>
                </span>
                <span
                  className={cn(
                    'truncate',
                    last.status === 'failed'
                      ? 'text-destructive-foreground'
                      : 'text-muted-foreground',
                  )}
                >
                  {stepWords(last)}
                  {running && '…'}
                </span>
                <span
                  aria-hidden
                  className="relative h-2.5 w-full overflow-hidden rounded-sm bg-muted"
                >
                  {own.map(step => {
                    const from = Math.max(step.at, start);
                    const left = ((from - start) / WINDOW) * 100;
                    const width = ((endOf(step, now) - from) / WINDOW) * 100;
                    return (
                      <span
                        className={cn(
                          'absolute inset-y-0 min-w-0.5 rounded-[1px]',
                          step.status === 'failed'
                            ? 'bg-destructive'
                            : colors.get(agent),
                          step.status !== 'failed' && BAR[step.kind],
                          isRunning(step, now) && 'animate-pulse',
                        )}
                        key={step.id}
                        style={{ left: `${left}%`, width: `${width}%` }}
                      />
                    );
                  })}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
