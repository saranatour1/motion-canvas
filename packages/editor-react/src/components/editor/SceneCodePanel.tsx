import type { Player, Scene } from '@saranatour1/core';
import { sceneFrameOf, useSceneFrameView } from '../../hooks/useSceneFrame';
import { clipStart } from '../../items/clips';
import {
  codeElementAt,
  codeRangesOf,
  hoverCodeElement,
  knownCodeElements,
  freshCodeScenes,
  knownCodeScenes,
  pickedCodeElement,
  useCodeElements,
} from '../../items/codeShapes';
import { useCodeError } from '../../items/itemCode';
import type { EditorItem } from '../../items/types';
import type { ItemsStore } from '../../items/useItems';
import {
  TRANSITION_SECONDS,
  transitionChoice,
  transitionOptions,
  transitionSeconds,
  withTransition,
} from '../../items/codeTransitions';
import { cn, timecode } from '../../lib/utils';
import { Button } from '../ui/button';
import { NumberInput, Select } from './fields';
import { revealInCode } from './codeReveal';
import { CodeEditor } from './LazyCodeEditor';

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
  const codes = useCodeElements();
  const scenes = knownCodeScenes(codes, item.id);
  const source = String(item.values.source ?? '');
  const elements = knownCodeElements(codes, item.id, source);
  const picked = pickedCodeElement(codes, item.id);
  const element = picked === null ? undefined : elements?.[picked];
  const start = clipStart(item);
  const at = useSceneFrameView(player, scene, frame => frame - start);
  const playing = scenes.findIndex(code => at >= code.start && at < code.end);
  const fps = player.status.fps;
  const total = scenes.at(-1)?.end ?? 0;
  const sceneLength = scene ? scene.lastFrame - scene.firstFrame : 0;
  const cut = start + total - sceneLength;
  const fresh = freshCodeScenes(codes, item.id, source);
  const write = (next: string) =>
    store.setValues(item.id, { source: next }, sceneFrameOf(player, scene));
  const setTransition = (index: number, choice: string, seconds: number) => {
    const spot = fresh?.[index];
    if (spot) write(withTransition(source, spot, choice, seconds));
  };
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 px-2 pb-2">
      {scenes.length > 1 && (
        <div aria-label="Scenes" className="flex flex-col gap-1" role="group">
          {scenes.map((code, index) => {
            const choice = transitionChoice(code.transition);
            const seconds = transitionSeconds(code.transition);
            return (
              <div className="flex min-w-0 items-center gap-1.5" key={code.at}>
                <Button
                  aria-pressed={index === playing}
                  className={cn(
                    'min-w-0 flex-1 justify-start truncate',
                    index === playing && 'border-primary/40 bg-primary/12',
                  )}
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
                {index > 0 &&
                  (choice === 'code' ? (
                    <Button
                      onClick={() =>
                        code.transition && revealInCode(code.transition.start)
                      }
                      size="xs"
                      variant="ghost"
                    >
                      Transition set in code
                    </Button>
                  ) : (
                    <>
                      <div className="w-28 shrink-0">
                        <Select
                          aria-label={`Transition into ${code.name}`}
                          onChange={next =>
                            setTransition(
                              index,
                              next,
                              seconds || TRANSITION_SECONDS,
                            )
                          }
                          options={transitionOptions}
                          value={choice}
                        />
                      </div>
                      {choice && (
                        <div className="w-16 shrink-0">
                          <NumberInput
                            aria-label={`Seconds of the transition into ${code.name}`}
                            min={0.05}
                            onChange={next =>
                              setTransition(index, choice, next)
                            }
                            step={0.1}
                            value={seconds}
                          />
                        </div>
                      )}
                    </>
                  ))}
              </div>
            );
          })}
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
        highlight={element ? codeRangesOf(element) : []}
        label="Scene code"
        onChange={write}
        onCursor={position => {
          const index =
            position === null || !elements
              ? null
              : codeElementAt(elements, position);
          hoverCodeElement(
            index === null ? null : { id: item.id, element: index },
          );
        }}
        value={source}
      />
      {error && (
        <p className="text-destructive-foreground text-xs" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
