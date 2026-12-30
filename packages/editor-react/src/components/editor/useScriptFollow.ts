import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  partDone,
  readingSeconds,
  wordsReached,
} from '../../items/scriptFollow';

interface RecognitionResults {
  length: number;
  [index: number]: { 0: { transcript: string } };
}

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: RecognitionResults }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

type RecognitionConstructor = new () => Recognition;

const recognitionOf = () => {
  if (typeof window === 'undefined') return undefined;
  const scope = window as unknown as Record<string, unknown>;
  return (scope.SpeechRecognition ?? scope.webkitSpeechRecognition) as
    | RecognitionConstructor
    | undefined;
};

const TICK = 100;

export type FollowMode = 'voice' | 'pace';

export function useScriptFollow({
  part,
  words,
  running,
  listen,
  onDone,
}: {
  part: number;
  words: readonly string[];
  running: boolean;
  listen: boolean;
  onDone: () => void;
}) {
  const [voiceFailed, setVoiceFailed] = useState(false);
  const [reach, setReach] = useState({ part, words: 0 });
  const [read, setRead] = useState({ part, seconds: 0 });
  const heard = useRef({ part, from: 0, total: 0 });
  const finished = useRef(-1);
  const spent = useRef({ part, seconds: 0 });
  const mode: FollowMode =
    listen && !voiceFailed && recognitionOf() ? 'voice' : 'pace';

  useEffect(() => {
    finished.current = -1;
    setReach({ part, words: 0 });
    spent.current = { part, seconds: 0 };
    setRead(spent.current);
  }, [part]);

  const finish = useEffectEvent(() => {
    if (finished.current === part) return;
    finished.current = part;
    onDone();
  });

  const onWords = useEffectEvent((spoken: string[]) => {
    const state = heard.current;
    if (state.part !== part) {
      state.part = part;
      state.from = Math.min(state.total, spoken.length);
    }
    state.total = spoken.length;
    const count = wordsReached(words, spoken.slice(state.from).join(' '));
    setReach(current =>
      current.part === part && current.words >= count
        ? current
        : { part, words: count },
    );
    if (partDone(words.length, count)) finish();
  });

  const onRestart = useEffectEvent(() => {
    heard.current = { part, from: 0, total: 0 };
  });

  useEffect(() => {
    const Speech = recognitionOf();
    if (mode !== 'voice' || !running || !Speech) return;
    let stopped = false;
    const recognition = new Speech();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language;
    recognition.onresult = event => {
      const spoken: string[] = [];
      for (let index = 0; index < event.results.length; index++) {
        spoken.push(...event.results[index][0].transcript.split(/\s+/));
      }
      onWords(spoken.filter(word => word !== ''));
    };
    recognition.onerror = event => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      stopped = true;
      setVoiceFailed(true);
    };
    recognition.onend = () => {
      if (stopped) return;
      onRestart();
      recognition.start();
    };
    recognition.start();
    return () => {
      stopped = true;
      recognition.abort();
    };
  }, [mode, running]);

  const onTick = useEffectEvent(() => {
    const before = spent.current;
    const seconds = (before.part === part ? before.seconds : 0) + TICK / 1000;
    spent.current = { part, seconds };
    setRead(spent.current);
    if (seconds >= readingSeconds(words.length)) finish();
  });

  useEffect(() => {
    if (mode !== 'pace' || !running) return;
    const timer = setInterval(onTick, TICK);
    return () => clearInterval(timer);
  }, [mode, running]);

  const reached = reach.part === part ? reach.words : 0;
  const seconds = read.part === part ? read.seconds : 0;
  return {
    mode,
    reached: mode === 'voice' ? reached : 0,
    progress:
      mode === 'voice'
        ? words.length === 0
          ? 0
          : reached / words.length
        : Math.min(seconds / readingSeconds(words.length), 1),
  };
}
