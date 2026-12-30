import { useEffect, useEffectEvent, useState } from 'react';
import { scriptParts } from '../../items/script';
import { tokenOf } from '../../items/scriptAlign';
import { partWords } from '../../items/scriptFollow';
import { cn, isTyping } from '../../lib/utils';
import { Button } from '../ui/button';
import { ArrowDownIcon, ArrowUpIcon } from './icons';
import { useScriptFollow } from './useScriptFollow';

const NEXT = new Set(['ArrowRight', 'ArrowDown', 'PageDown']);
const PREVIOUS = new Set(['ArrowLeft', 'ArrowUp', 'PageUp']);

function ReadWords({ text, reached }: { text: string; reached: number }) {
  let count = 0;
  return text.split(/(\s+)/).map((piece, index) => {
    const word = tokenOf(piece) !== '';
    const read = word && count < reached;
    if (word) count++;
    return (
      <span className={cn(read && 'text-white/40')} key={index}>
        {piece}
      </span>
    );
  });
}

export function Teleprompter({
  text,
  paused,
  part,
  listen,
  onPartChange,
  onTogglePause,
  onClose,
}: {
  text: string;
  paused: boolean;
  part: number;
  listen: boolean;
  onPartChange: (part: number) => void;
  onTogglePause?: () => void;
  onClose?: () => void;
}) {
  const [follow, setFollow] = useState(true);
  const parts = scriptParts(text);
  const at = Math.min(part, Math.max(parts.length - 1, 0));
  const go = (step: number) => {
    const next = Math.min(Math.max(at + step, 0), parts.length - 1);
    if (next !== at) onPartChange(next);
  };
  const auto = useScriptFollow({
    part: at,
    words: partWords(parts[at] ?? ''),
    running: follow && !paused && at < parts.length - 1,
    listen,
    onDone: () => go(1),
  });

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isTyping(event.target)) return;
    if (event.key === 'Escape' && onClose && event.type === 'keydown') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === ' ' && onTogglePause) {
      event.preventDefault();
      event.stopPropagation();
      if (event.type === 'keydown' && !event.repeat) onTogglePause();
      return;
    }
    if (event.type !== 'keydown') return;
    const step = NEXT.has(event.key) ? 1 : PREVIOUS.has(event.key) ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    event.stopPropagation();
    go(step);
  });
  useEffect(() => {
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    };
  }, []);

  if (parts.length === 0) return null;
  const next = parts[at + 1];
  const moving = follow && next !== undefined;
  return (
    <section
      aria-label="Teleprompter"
      aria-live="polite"
      className="absolute inset-x-4 top-14 z-20 mx-auto flex max-w-3xl flex-col gap-3 overflow-hidden rounded-2xl bg-black/80 p-5 text-white shadow-lg backdrop-blur-sm"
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
          aria-pressed={follow}
          className={cn(
            'text-white hover:bg-white/10 hover:text-white',
            !follow && 'text-white/60',
          )}
          onClick={() => setFollow(!follow)}
          size="xs"
          title={
            auto.mode === 'voice'
              ? 'Moves on once you’ve said the part'
              : 'Moves on at reading pace'
          }
          variant="ghost"
        >
          {follow
            ? auto.mode === 'voice'
              ? 'Following your voice'
              : 'Moving on by itself'
            : 'Moving on by hand'}
        </Button>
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
        {onClose && (
          <Button
            className="text-white hover:bg-white/10 hover:text-white"
            onClick={onClose}
            size="xs"
            title="Close (Escape)"
            variant="ghost"
          >
            Close
          </Button>
        )}
      </div>
      <p
        className={cn(
          'whitespace-pre-line font-medium text-2xl leading-snug',
          paused && 'text-white/70',
        )}
      >
        <ReadWords reached={auto.reached} text={parts[at]} />
      </p>
      {next && (
        <p className="line-clamp-2 whitespace-pre-line text-base text-white/45 leading-snug">
          {next}
        </p>
      )}
      {moving && (
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-white/50 transition-transform duration-100 ease-linear"
          style={{ transform: `scaleX(${auto.progress})` }}
        />
      )}
    </section>
  );
}
