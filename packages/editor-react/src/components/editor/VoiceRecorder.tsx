import type {Player, Scene} from '@saranatour1/core';
import {useEffect, useRef, useState} from 'react';
import {sceneFrameOf} from '../../hooks/useSceneFrame';
import type {UploadMedia} from '../../project/store';
import {Button} from '../ui/button';
import {Switch} from '../ui/switch';
import {MicIcon, StopIcon} from './icons';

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

/**
 * Records a voiceover from the microphone while the preview plays, from the
 * playhead, then uploads it to be added as an audio item where it started.
 *
 * @remarks
 * The preview plays muted while recording, so its sound isn't recorded too.
 */
export function VoiceRecorder({
  player,
  scene,
  upload,
  canTranscribe,
  onDone,
}: {
  player: Player;
  scene: Scene | null;
  upload: UploadMedia;
  canTranscribe: boolean;
  /** Adds the voiceover, and resolves once its captions are made. */
  onDone: (voiceover: Voiceover) => Promise<void>;
}) {
  const [state, setState] = useState<
    'idle' | 'starting' | 'recording' | 'uploading' | 'transcribing'
  >('idle');
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [transcribe, setTranscribe] = useState(true);
  const recording = useRef<{
    recorder: MediaRecorder;
    stream: MediaStream;
    frame: number;
    started: number;
    wasMuted: boolean;
  } | null>(null);

  // Stops the microphone if the panel closes mid-recording.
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
      if (current) setElapsed((performance.now() - current.started) / 1000);
    }, 250);
    return () => clearInterval(timer);
  }, [state]);

  const start = async () => {
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices) {
      setError('This browser can’t record sound.');
      return;
    }
    setError(null);
    setState('starting');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio: true});
    } catch {
      setState('idle');
      setError(
        'The microphone wasn’t allowed. Allow it in the browser to record.',
      );
      return;
    }
    const type = recordingType();
    const recorder = new MediaRecorder(stream, type ? {mimeType: type} : {});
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
      wasMuted: playerState.muted,
    };
    recording.current = current;
    recorder.onstop = () => {
      for (const track of stream.getTracks()) track.stop();
      const seconds = (performance.now() - current.started) / 1000;
      recording.current = null;
      void finish(
        new Blob(chunks, {type: recorder.mimeType}),
        seconds,
        current.frame,
      );
    };
    recorder.start(250);
    // The preview plays along, quietly, so the voice can follow it.
    player.toggleAudio(false);
    if (player.onStateChanged.current.paused) player.togglePlayback(true);
    setElapsed(0);
    setState('recording');
  };

  const stop = () => {
    const current = recording.current;
    if (!current) return;
    if (!player.onStateChanged.current.paused) player.togglePlayback(false);
    player.toggleAudio(!current.wasMuted);
    current.recorder.stop();
  };

  const finish = async (blob: Blob, seconds: number, frame: number) => {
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
      const url = await upload(new File([blob], name, {type: blob.type}));
      const making = canTranscribe && transcribe;
      setState(making ? 'transcribing' : 'idle');
      try {
        await onDone({url, name, frame, seconds, transcribe: making});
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

  const minutes = Math.floor(elapsed / 60);
  return (
    <section
      aria-label="Record a voiceover"
      className="flex flex-col gap-2 rounded-lg border px-3 py-3"
    >
      <div className="flex items-center gap-2">
        {state === 'recording' ? (
          <Button onClick={stop} size="sm" variant="destructive-outline">
            <StopIcon />
            Stop
          </Button>
        ) : (
          <Button
            disabled={state !== 'idle' || !scene}
            onClick={() => void start()}
            size="sm"
            variant="outline"
          >
            <MicIcon />
            Record voiceover
          </Button>
        )}
        <span
          aria-live="polite"
          className="text-muted-foreground text-xs tabular-nums"
        >
          {state === 'recording'
            ? `Recording ${clock.format(minutes)}:${clock.format(Math.floor(elapsed % 60))}`
            : state === 'uploading'
              ? 'Uploading…'
              : state === 'transcribing'
                ? 'Making captions…'
                : state === 'starting'
                  ? 'Waiting for the microphone…'
                  : ''}
        </span>
      </div>
      {canTranscribe && (
        <label className="flex items-center justify-between gap-2 text-xs">
          Make captions from it
          <Switch checked={transcribe} onCheckedChange={setTranscribe} />
        </label>
      )}
      <p className="text-muted-foreground text-xs">
        Records from the playhead while the preview plays along, without its
        sound, so only your voice is recorded. Stop to add it to the scene.
      </p>
      {error && <p className="text-destructive-foreground text-xs">{error}</p>}
    </section>
  );
}
