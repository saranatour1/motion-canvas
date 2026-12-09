import type {Project} from '@saranatour1/core';
import {Player, Stage} from '@saranatour1/core';
import {useEffect, useRef, useState} from 'react';

type Status = 'loading' | 'ready' | 'error';

/**
 * Loads a built Motion Canvas project from `src` and plays it on a canvas.
 *
 * @remarks
 * The project is a separate bundle with its own copy of core, so it is loaded
 * with a dynamic import at runtime instead of being part of the app's build.
 */
export function ProjectPlayer({src}: {src: string}) {
  const container = useRef<HTMLDivElement>(null);
  const playerRef = useRef<Player | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      let project: Project;
      try {
        project = (await import(/* @vite-ignore */ src)).default;
      } catch (e) {
        console.error(e);
        if (!disposed) setStatus('error');
        return;
      }
      if (disposed) return;

      const settings = project.meta.getFullRenderingSettings();
      const stage = new Stage();
      const player = new Player(project);
      stage.configure(settings);
      player.configure(settings);

      const canvas = stage.finalBuffer;
      canvas.style.width = '100%';
      canvas.style.height = 'auto';
      canvas.style.display = 'block';
      container.current?.append(canvas);

      const render = async () => {
        await stage.render(
          player.playback.currentScene,
          player.playback.previousScene,
        );
      };
      player.onRender.subscribe(render);
      player.activate();
      playerRef.current = player;
      setStatus('ready');

      cleanup = () => {
        player.togglePlayback(false);
        player.onRender.unsubscribe(render);
        player.deactivate();
        canvas.remove();
        playerRef.current = null;
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [src]);

  const toggle = () => {
    const next = !playing;
    playerRef.current?.togglePlayback(next);
    setPlaying(next);
  };

  return (
    <div style={{maxWidth: 960}}>
      <div
        ref={container}
        style={{background: '#000', aspectRatio: '16 / 9', overflow: 'hidden'}}
      />
      <div style={{marginTop: 12, display: 'flex', gap: 12}}>
        <button type="button" onClick={toggle}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <span>
          {status === 'loading' && 'Loading the project'}
          {status === 'error' && 'The project could not be loaded'}
        </span>
      </div>
    </div>
  );
}
