import type { Player, Scene } from '@saranatour1/core';
import { sceneFrameOf, useSceneFrameView } from '../../hooks/useSceneFrame';
import { clipStart } from '../../items/clips';
import { knownCodeScenes, useCodeElements } from '../../items/codeShapes';
import { useCodeError } from '../../items/itemCode';
import type { EditorItem } from '../../items/types';
import type { ItemsStore } from '../../items/useItems';
import { cn, timecode } from '../../lib/utils';
import { Button } from '../ui/button';
import { CodeEditor, revealInCode } from './CodeEditor';

/**
 * The Script tab of a scene code item: its code at the panel's full height,
 * with the scenes it plays listed above to jump to.
 */
export function SceneCodePanel({
  item,
  store,
  player,
  scene,
  onSceneGrow,
}: {
  item: EditorItem;
  store: ItemsStore;
  player: Player;
  scene: Scene | null;
  onSceneGrow?: (frames: number) => void;
}) {
  const error = useCodeError(item.id);
  const scenes = knownCodeScenes(useCodeElements(), item.id);
  const start = clipStart(item);
  const at = useSceneFrameView(player, scene, frame => frame - start);
  const playing = scenes.findIndex(code => at >= code.start && at < code.end);
  const fps = player.status.fps;
  const total = scenes.at(-1)?.end ?? 0;
  const sceneLength = scene ? scene.lastFrame - scene.firstFrame : 0;
  const cut = start + total - sceneLength;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 px-2 pb-2">
      {scenes.length > 1 && (
        <div aria-label="Scenes" className="flex flex-wrap gap-1" role="group">
          {scenes.map((code, index) => (
            <Button
              aria-pressed={index === playing}
              className={cn(
                index === playing && 'border-primary/40 bg-primary/12',
              )}
              key={code.at}
              onClick={() => {
                revealInCode(code.at);
                player.requestSeek(
                  (scene?.firstFrame ?? 0) + start + code.start,
                );
              }}
              size="xs"
              title={`Line ${code.line}, ${timecode(code.start / fps)} to ${timecode(code.end / fps)}`}
              variant="outline"
            >
              {code.name}
            </Button>
          ))}
        </div>
      )}
      {scenes.length > 1 && cut > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
          <span>
            {`The scenes run ${timecode((start + total) / fps)}, longer than the video.`}
          </span>
          {onSceneGrow && (
            <Button
              onClick={() => onSceneGrow(start + total)}
              size="xs"
              variant="outline"
            >
              Make the video longer
            </Button>
          )}
        </div>
      )}
      <CodeEditor
        className="h-auto min-h-60 flex-1 resize-none"
        label="Scene code"
        onChange={source =>
          store.setValues(item.id, { source }, sceneFrameOf(player, scene))
        }
        value={String(item.values.source ?? '')}
      />
      {error && (
        <p className="text-destructive-foreground text-xs" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
