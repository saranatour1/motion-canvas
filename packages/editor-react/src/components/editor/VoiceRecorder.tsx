import type { Player, Scene } from '@saranatour1/core';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { sceneFrameOf } from '../../hooks/useSceneFrame';
import type { PartMark } from '../../items/scriptAlign';
import type { UploadMedia } from '../../project/store';
import { cn, isTyping } from '../../lib/utils';
import { Button } from '../ui/button';
import { Popover, PopoverPopup } from '../ui/popover';
import { MicIcon, PauseIcon, StopIcon } from './icons';

/** A recording, uploaded, and where in its scene it was started. */
export interface Voiceover {
  url: string;
  name: string;
  /** The frame of the scene the recording started at. */
  frame: number;
  /** How long it lasts, in seconds. */
  seconds: number;
  /** Whether to transcribe it into captions. */
  transcribe: boolean;
  marks: PartMark[];
}

const clock = new Intl.NumberFormat(undefined, {
  minimumIntegerDigits: 2,
  maximumFractionDigits: 0,
});

const stamp = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const messageOf = (thrown: unknown) =>
  thrown instanceof Error ? thrown.message : String(thrown);

/** The first recording format the browser has, or its default. */
function recordingType() {
  return [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg',
  ].find(type => MediaRecorder.isTypeSupported(type));
}

interface Recording {
  recorder: MediaRecorder;
  stream: MediaStream;
  frame: number;
  started: number;
  before: number;
  wasMuted: boolean;
  marks: PartMark[];
}

const secondsOf = (current: Recording) =>
  current.recorder.state === 'paused'
    ? current.before
    : current.before + (performance.now() - current.started) / 1000;

export type RecordingState =
  | 'idle'
  | 'starting'
  | 'recording'
  | 'paused'
  | 'uploading'
  | 'transcribing';

/**
 * Records a voiceover from the microphone while the preview plays, from the
 * playhead, then uploads it to be added as an audio item where it started.
 *
 * @remarks
 * The preview plays muted while recording, so its sound isn't recorded too.
 */
export function useVoiceRecording({
  player,
  scene,
  upload,
  canTranscribe,
  onDone,
}: {
  player: Player | null;
  scene: Scene | null;
  upload: UploadMedia | undefined;
  canTranscribe: boolean;
  /** Adds the voiceover, and resolves once its captions are made. */
  onDone: (voiceover: Voiceover) => Promise<void>;
}) {
  const [state, setState] = useState<RecordingState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [part, setPart] = useState(0);
  const recording = useRef<Recording | null>(null);

  // Stops the microphone if the editor closes mid-recording.
  useEffect(
    () => () => {
      const current = recording.current;
      if (!current) return;
      current.recorder.ondataavailable = null;
      current.recorder.onstop = null;
      if (current.recorder.state !== 'inactive') current.recorder.stop();
      for (const track of current.stream.getTracks()) track.stop();
    },
    [],
  );

  useEffect(() => {
    if (state !== 'recording') return;
    const timer = setInterval(() => {
      const current = recording.current;
      if (current) setElapsed(secondsOf(current));
    }, 250);
    return () => clearInterval(timer);
  }, [state]);

  const start = async () => {
    if (!player || !upload) return;
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices) {
      setError('This browser can’t record sound.');
      return;
    }
    setError(null);
    setState('starting');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setState('idle');
      setError(
        'The microphone wasn’t allowed. Allow it in the browser to record.',
      );
      return;
    }
    const type = recordingType();
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : {});
    const chunks: Blob[] = [];
    recorder.ondataavailable = event => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    const playerState = player.onStateChanged.current;
    const current = {
      recorder,
      stream,
      frame: sceneFrameOf(player, scene),
      started: performance.now(),
      before: 0,
      wasMuted: playerState.muted,
      marks: [{ part: 0, at: 0 }],
    };
    recording.current = current;
    recorder.onstop = () => {
      for (const track of stream.getTracks()) track.stop();
      const seconds = current.before;
      recording.current = null;
      void finish(
        new Blob(chunks, { type: recorder.mimeType }),
        seconds,
        current.frame,
        current.marks,
      );
    };
    recorder.start(250);
    // The preview plays along, quietly, so the voice can follow it.
    player.toggleAudio(false);
    if (player.onStateChanged.current.paused) player.togglePlayback(true);
    setElapsed(0);
    setPart(0);
    setState('recording');
  };

  const showPart = (next: number) => {
    const current = recording.current;
    if (current) current.marks.push({ part: next, at: secondsOf(current) });
    setPart(next);
  };

  const stop = () => {
    const current = recording.current;
    if (!current || !player) return;
    current.before = secondsOf(current);
    if (!player.onStateChanged.current.paused) player.togglePlayback(false);
    player.toggleAudio(!current.wasMuted);
    current.recorder.stop();
  };

  const togglePause = () => {
    const current = recording.current;
    if (!current || !player) return;
    if (current.recorder.state === 'recording') {
      current.before = secondsOf(current);
      current.recorder.pause();
      if (!player.onStateChanged.current.paused) player.togglePlayback(false);
      setElapsed(current.before);
      setState('paused');
    } else if (current.recorder.state === 'paused') {
      current.started = performance.now();
      current.recorder.resume();
      if (player.onStateChanged.current.paused) player.togglePlayback(true);
      setState('recording');
    }
  };

  const live = state === 'recording' || state === 'paused';
  const onSpace = useEffectEvent(togglePause);
  useEffect(() => {
    if (!live) return;
    const handle = (event: KeyboardEvent) => {
      if (event.key !== ' ' || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (isTyping(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type === 'keydown' && !event.repeat) onSpace();
    };
    window.addEventListener('keydown', handle, true);
    window.addEventListener('keyup', handle, true);
    return () => {
      window.removeEventListener('keydown', handle, true);
      window.removeEventListener('keyup', handle, true);
    };
  }, [live]);

  const finish = async (
    blob: Blob,
    seconds: number,
    frame: number,
    marks: PartMark[],
  ) => {
    if (!upload) return;
    if (blob.size === 0 || seconds < 0.2) {
      setState('idle');
      setError('Nothing was recorded.');
      return;
    }
    setState('uploading');
    const extension = blob.type.includes('mp4')
      ? 'm4a'
      : blob.type.includes('ogg')
        ? 'ogg'
        : 'webm';
    const name = `Voiceover ${stamp.format(new Date())}.${extension}`;
    try {
      const url = await upload(new File([blob], name, { type: blob.type }));
      const making = canTranscribe;
      setState(making ? 'transcribing' : 'idle');
      try {
        await onDone({
          url,
          name,
          frame,
          seconds,
          transcribe: making,
          marks,
        });
      } catch (thrown) {
        setError(
          `The voiceover was added, but its captions weren’t made: ${messageOf(thrown)}`,
        );
      }
      setState('idle');
    } catch (thrown) {
      setState('idle');
      setError(`The recording wasn’t uploaded: ${messageOf(thrown)}`);
    }
  };

  return {
    state,
    live,
    elapsed,
    error,
    clearError: () => setError(null),
    part,
    showPart,
    start,
    stop,
    togglePause,
  };
}

export type VoiceRecording = ReturnType<typeof useVoiceRecording>;

const timeOf = (seconds: number) =>
  `${clock.format(Math.floor(seconds / 60))}:${clock.format(Math.floor(seconds % 60))}`;

export function VoiceRecorder({
  recording,
  scene,
}: {
  recording: VoiceRecording;
  scene: Scene | null;
}) {
  const { state, live, elapsed, error } = recording;
  const button = useRef<HTMLButtonElement>(null);
  const time = timeOf(elapsed);
  const label = live
    ? `Stop recording, ${time} so far`
    : state === 'uploading'
      ? 'Uploading the voiceover…'
      : state === 'transcribing'
        ? 'Making captions…'
        : state === 'starting'
          ? 'Starting the microphone…'
          : 'Record a voiceover';
  return (
    <Popover
      onOpenChange={open => {
        if (!open) recording.clearError();
      }}
      open={error !== null}
    >
      <div className="flex items-center gap-1">
        {live && (
          <Button
            aria-label={
              state === 'paused' ? 'Resume recording' : 'Pause recording'
            }
            onClick={recording.togglePause}
            size="icon-sm"
            title={
              state === 'paused'
                ? 'Resume recording (Space)'
                : 'Pause recording (Space)'
            }
            variant="ghost"
          >
            {state === 'paused' ? <MicIcon /> : <PauseIcon />}
          </Button>
        )}
        <Button
          aria-label={label}
          className="tabular-nums"
          disabled={(state !== 'idle' && !live) || !scene}
          onClick={live ? recording.stop : () => void recording.start()}
          ref={button}
          size={live ? 'sm' : 'icon-sm'}
          title={
            live
              ? 'Stop recording'
              : 'Record a voiceover from the playhead. The preview plays without its sound.'
          }
          variant={live ? 'destructive' : 'ghost'}
        >
          {live ? (
            <>
              <StopIcon
                className={cn(state === 'recording' && 'animate-pulse')}
              />
              <span aria-hidden="true" className="text-xs">
                {time}
              </span>
            </>
          ) : (
            <MicIcon className={cn(state !== 'idle' && 'animate-pulse')} />
          )}
        </Button>
      </div>
      <PopoverPopup
        align="end"
        anchor={button}
        className="w-64 flex-row items-start justify-between gap-2 p-3 text-xs"
      >
        <p className="text-destructive-foreground">{error}</p>
        <Button onClick={recording.clearError} size="xs" variant="ghost">
          OK
        </Button>
      </PopoverPopup>
    </Popover>
  );
}
