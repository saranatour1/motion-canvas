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
    const settings = {
      ...project.meta.getFullRenderingSettings(),
      ...project.meta.getFullPreviewSettings(),
    };
    const stage = new Stage();
    // The core player starts muted. The editor starts with sound on, since
    // browsers let it play once someone has pressed Play.
    const player = new Player(project, {}, { muted: false });
    stage.configure(settings);
    player.configure(settings);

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
      player.togglePlayback(false);
      player.onRender.unsubscribe(render);
      player.deactivate();
      setHandle(null);
    };
  }, [project]);

  return handle;
}
