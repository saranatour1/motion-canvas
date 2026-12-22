import type { Project } from '@saranatour1/core';
import { Player, Stage } from '@saranatour1/core';
import { useEffect, useState } from 'react';

export interface PlayerHandle {
  player: Player;
  stage: Stage;
}

/**
 * Creates a player and a stage for the project, renders each frame onto the
 * stage, and tears both down when the project changes.
 */
export function usePlayer(project: Project): PlayerHandle | null {
  const [handle, setHandle] = useState<PlayerHandle | null>(null);

  useEffect(() => {
    const stage = new Stage();
    // The core player starts muted. The editor starts with sound on, since
    // browsers let it play once someone has pressed Play.
    const player = new Player(project, {}, { muted: false });
    const configure = () => {
      const settings = {
        ...project.meta.getFullRenderingSettings(),
        ...project.meta.getFullPreviewSettings(),
      };
      stage.configure(settings);
      void player.configure(settings);
    };
    configure();
    const stopWatching = project.meta.preview.onChanged.subscribe(
      configure,
      false,
    );

    const render = async () => {
      await stage.render(
        player.playback.currentScene,
        player.playback.previousScene,
      );
    };
    player.onRender.subscribe(render);
    player.activate();
    setHandle({ player, stage });

    return () => {
      stopWatching();
      player.togglePlayback(false);
      player.onRender.unsubscribe(render);
      player.deactivate();
      setHandle(null);
    };
  }, [project]);

  return handle;
}

export function fitPreview(project: Project, shown: number) {
  if (shown <= 0) return;
  const needed = shown / project.meta.shared.size.get().x;
  const scale = PREVIEW_SCALES.find(option => option >= needed) ?? 1;
  project.meta.preview.resolutionScale.set(scale);
}

const PREVIEW_SCALES = [0.25, 0.5, 1];
