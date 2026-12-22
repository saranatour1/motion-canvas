import { useEffect, useMemo, useState } from 'react';
import type { EditorItem } from '../../items/types';
import type { AgentCheckpoint, AgentStep } from '../../project/store';

export interface AgentColor {
  dot: string;
  hex: string;
}

const COLORS: AgentColor[] = [
  { dot: 'bg-sky-500', hex: '#0ea5e9' },
  { dot: 'bg-violet-500', hex: '#8b5cf6' },
  { dot: 'bg-amber-500', hex: '#f59e0b' },
  { dot: 'bg-emerald-500', hex: '#10b981' },
  { dot: 'bg-rose-500', hex: '#f43f5e' },
  { dot: 'bg-cyan-500', hex: '#06b6d4' },
  { dot: 'bg-fuchsia-500', hex: '#d946ef' },
  { dot: 'bg-lime-500', hex: '#84cc16' },
];

export const YOU = 'You';

const YOU_COLOR: AgentColor = { dot: 'bg-foreground/60', hex: '#737373' };

export const WINDOW = 10 * 60 * 1000;
const STALE = 10 * 60 * 1000;
export const ACTIVE = 2 * 60 * 1000;
const MARK_FOR = 8000;

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`;

const WORDS: Record<string, (step: AgentStep) => [string, string]> = {
  get_project: () => ['Reading the project', 'Read the project'],
  get_item_types: () => ['Reading the item types', 'Read the item types'],
  get_frame: ({ frame }) =>
    frame === undefined
      ? ['Looking at a frame', 'Looked at a frame']
      : [`Looking at frame ${frame}`, `Looked at frame ${frame}`],
  get_sound: () => ['Listening to the sound', 'Listened to the sound'],
  export_video: () => ['Exporting the video', 'Exported the video'],
  get_changes: () => ['Catching up on changes', 'Caught up on changes'],
  get_diff: () => ['Reading a change', 'Read a change'],
  get_keyframes: () => ['Reading keyframes', 'Read keyframes'],
  get_comments: () => ['Reading your comments', 'Read your comments'],
  get_job: () => ['Checking on a job', 'Checked on a job'],
  check_project: () => ['Checking the video', 'Checked the video'],
  apply_batch: ({ steps }) =>
    steps === undefined
      ? ['Applying a batch', 'Applied a batch']
      : [
          `Making ${plural(steps, 'change')} at once`,
          `Made ${plural(steps, 'change')} at once`,
        ],
  add_item: () => ['Adding', 'Added'],
  update_item: () => ['Changing', 'Changed'],
  remove_item: () => ['Removing', 'Removed'],
  animate: () => ['Animating', 'Animated'],
  set_keyframes: () => ['Setting keyframes on', 'Set keyframes on'],
  set_effect: () => ['Adding an effect to', 'Added an effect to'],
  set_captions: () => ['Writing captions', 'Wrote captions'],
  style_captions: () => ['Styling the captions', 'Styled the captions'],
  transcribe_captions: () => ['Transcribing', 'Transcribed'],
  create_shards: () => [
    'Splitting the job into checkpoints',
    'Split the job into checkpoints',
  ],
  claim_shard: () => ['Taking a checkpoint', 'Took a checkpoint'],
  finish_shard: () => ['Finishing a checkpoint', 'Finished a checkpoint'],
  list_shards: () => [
    'Checking on the checkpoints',
    'Checked on the checkpoints',
  ],
  create_checkpoint: () => ['Marking a checkpoint', 'Marked a checkpoint'],
  restore_checkpoint: () => [
    'Going back to a checkpoint',
    'Went back to a checkpoint',
  ],
  hand_back: () => ['Handing the video back', 'Handed the video back'],
  write_script: () => ['Writing the script', 'Wrote the script'],
  list_skills: () => ['Reading your playbooks', 'Read your playbooks'],
  get_skill: () => ['Reading a playbook', 'Read a playbook'],
  save_skill: () => ['Updating a playbook', 'Updated a playbook'],
};

/** A tool call in plain words, as it happens or once it's done. */
export function stepWords(step: AgentStep, done = false) {
  const words = WORDS[step.tool];
  if (words) return words(step)[done ? 1 : 0];
  const plain = step.tool.replaceAll('_', ' ');
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}

/** Whether a step is still waiting on its call, which may never answer. */
export const isRunning = (step: AgentStep, now: number) =>
  step.status === 'running' && now - step.at < STALE;

export const endOf = (step: AgentStep, now: number) =>
  isRunning(step, now) ? now : step.at + (step.durationMs ?? 0);

/** A color for each agent, in the order they first showed up. */
export function agentColors(steps: AgentStep[]) {
  const colors = new Map<string, AgentColor>();
  for (const step of [...steps].sort((a, b) => a.at - b.at)) {
    if (!colors.has(step.agent)) {
      colors.set(step.agent, COLORS[colors.size % COLORS.length]);
    }
  }
  colors.set(YOU, YOU_COLOR);
  return colors;
}

/** The checkpoint each agent is on, or last finished, by agent. */
export function jobsOf(checkpoints: AgentCheckpoint[] | undefined) {
  const jobs = new Map<string, AgentCheckpoint>();
  const order = { claimed: 2, done: 1, failed: 1, open: 0 };
  for (const checkpoint of checkpoints ?? []) {
    const agent = checkpoint.claimedBy;
    if (!agent || checkpoint.ask) continue;
    const known = jobs.get(agent);
    if (
      !known ||
      order[checkpoint.status] > order[known.status] ||
      (order[checkpoint.status] === order[known.status] &&
        (checkpoint.claimedAt ?? 0) > (known.claimedAt ?? 0))
    ) {
      jobs.set(agent, checkpoint);
    }
  }
  return jobs;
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

export function sinceLabel(ms: number) {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return ago.format(-seconds, 'second');
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return ago.format(-minutes, 'minute');
  return ago.format(-Math.round(minutes / 60), 'hour');
}

/** Finds an item by its id or its name, as agents name them. */
export function itemFinder(items: EditorItem[]) {
  const map = new Map<string, EditorItem>();
  for (const item of items) map.set(item.name, item);
  for (const item of items) map.set(item.id, item);
  return (ref: string) => map.get(ref);
}

/** An item an agent is working on now, drawn in its color. */
export interface AgentMark {
  id: string;
  color: string;
  label: string;
}

function marksAt(
  steps: AgentStep[],
  items: EditorItem[],
  names: Map<string, string>,
  colors: Map<string, AgentColor>,
  now: number,
) {
  const find = itemFinder(items);
  const marks = new Map<string, AgentMark>();
  for (const step of steps) {
    if (!isRunning(step, now) && now - endOf(step, now) > MARK_FOR) continue;
    if (step.status === 'failed' || step.kind === 'coordinate') continue;
    for (const ref of step.items ?? []) {
      const item = find(ref);
      if (!item || marks.has(item.id)) continue;
      marks.set(item.id, {
        id: item.id,
        color: colors.get(step.agent)?.hex ?? YOU_COLOR.hex,
        label: names.get(step.agent) ?? step.agent,
      });
    }
  }
  return [...marks.values()];
}

const sameMarks = (a: AgentMark[], b: AgentMark[]) =>
  a.length === b.length &&
  a.every(
    (mark, index) =>
      mark.id === b[index].id &&
      mark.color === b[index].color &&
      mark.label === b[index].label,
  );

/**
 * The items agents are touching right now, each in its agent's color and
 * named after its agent's job. It changes only when the set does: a mark
 * stays a few seconds after its call ends.
 */
export function useAgentMarks(
  steps: AgentStep[] | undefined,
  items: EditorItem[],
  checkpoints: AgentCheckpoint[] | undefined,
) {
  const [marks, setMarks] = useState<AgentMark[]>([]);
  const colors = useMemo(() => agentColors(steps ?? []), [steps]);
  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const [agent, job] of jobsOf(checkpoints)) map.set(agent, job.name);
    return map;
  }, [checkpoints]);
  useEffect(() => {
    if (!steps?.length) {
      setMarks(previous => (previous.length ? [] : previous));
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const now = Date.now();
      const next = marksAt(steps, items, names, colors, now);
      setMarks(previous => (sameMarks(previous, next) ? previous : next));
      const running = steps.some(step => isRunning(step, now));
      const ends = steps
        .map(step => endOf(step, now) + MARK_FOR - now)
        .filter(wait => wait > 0);
      if (running || ends.length) {
        timer = setTimeout(
          update,
          running ? 1000 : Math.min(...ends, 1000) + 50,
        );
      }
    };
    update();
    return () => clearTimeout(timer);
  }, [steps, items, names, colors]);
  return marks;
}
