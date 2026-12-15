import { useEffect, useEffectEvent } from 'react';
import { scriptParts } from '../../items/script';
import { cn, isTyping } from '../../lib/utils';
import { Button } from '../ui/button';
import { ArrowDownIcon, ArrowUpIcon } from './icons';

const NEXT = new Set(['ArrowRight', 'ArrowDown', 'PageDown']);
const PREVIOUS = new Set(['ArrowLeft', 'ArrowUp', 'PageUp']);

export function Teleprompter({
  text,
  paused,
  part,
  onPartChange,
}: {
  text: string;
  paused: boolean;
  part: number;
  onPartChange: (part: number) => void;
}) {
  const parts = scriptParts(text);
  const at = Math.min(part, Math.max(parts.length - 1, 0));
  const go = (step: number) => {
    const next = Math.min(Math.max(at + step, 0), parts.length - 1);
    if (next !== at) onPartChange(next);
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isTyping(event.target)) return;
    const step = NEXT.has(event.key) ? 1 : PREVIOUS.has(event.key) ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    event.stopPropagation();
    go(step);
  });
  useEffect(() => {
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  if (parts.length === 0) return null;
  const next = parts[at + 1];
  return (
    <section
      aria-label="Teleprompter"
      aria-live="polite"
      className="absolute inset-x-4 top-14 z-20 mx-auto flex max-w-3xl flex-col gap-3 rounded-2xl bg-black/80 p-5 text-white shadow-lg backdrop-blur-sm"
    >
      <div className="flex items-center gap-2 text-white/60 text-xs">
        <span className="tabular-nums">
          Part {at + 1} of {parts.length}
        </span>
        {paused && (
          <span className="rounded-full bg-white/15 px-2 py-0.5 font-medium text-white">
            Paused, press Space to go on
          </span>
        )}
        <span className="flex-1" />
        <Button
          aria-label="Previous part"
          className="text-white hover:bg-white/10"
          onClick={() => go(-1)}
          size="icon-xs"
          title="Previous part (Up arrow)"
          variant="ghost"
        >
          <ArrowUpIcon />
        </Button>
        <Button
          aria-label="Next part"
          className="text-white hover:bg-white/10"
          onClick={() => go(1)}
          size="icon-xs"
          title="Next part (Down arrow)"
          variant="ghost"
        >
          <ArrowDownIcon />
        </Button>
      </div>
      <p
        className={cn(
          'whitespace-pre-line font-medium text-2xl leading-snug',
          paused && 'text-white/70',
        )}
      >
        {parts[at]}
      </p>
      {next && (
        <p className="line-clamp-2 whitespace-pre-line text-base text-white/45 leading-snug">
          {next}
        </p>
      )}
    </section>
  );
}
