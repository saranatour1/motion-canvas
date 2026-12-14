import type { Player, Scene } from '@saranatour1/core';
import type React from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { useEditorActions } from '../../actions/context';
import { useSceneFrameView } from '../../hooks/useSceneFrame';
import { clipOf, showsAt } from '../../items/clips';
import { fileTime, speedOf } from '../../items/sound';
import { takeItems } from '../../items/takes';
import type { EditorItem } from '../../items/types';
import { cn } from '../../lib/utils';
import { videoFrames } from '../../recording/frames';
import { Button } from '../ui/button';
import { FieldRow, NumberInput } from './fields';

const THUMBNAILS = 10;
const DRAG_PIXELS = 3;

interface Range {
  from: number;
  to: number;
}

const seconds = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

const playsFile = (item: EditorItem) =>
  item.type === 'video' || item.type === 'audio';

function speedLabel(item: EditorItem) {
  const speed = speedOf(item.values);
  return speed === 0
    ? 'Still'
    : speed === 1
      ? null
      : `${seconds.format(speed)}×`;
}

export function FramesSection({
  item,
  items,
  player,
  scene,
  onSelect,
  onSceneGrow,
}: {
  item: EditorItem;
  items: EditorItem[];
  player: Player;
  scene: Scene | null;
  onSelect: (id: string | null) => void;
  onSceneGrow?: (frames: number) => void;
}) {
  const actions = useEditorActions();
  const speedId = useId();
  const freezeId = useId();
  const fps = player.status.fps;
  const sceneLength = scene
    ? Math.max(scene.lastFrame - scene.firstFrame, 1)
    : 1;
  const parts = takeItems(items, item.id).map(part => ({
    part,
    clip: clipOf(part, sceneLength),
  }));
  const start = parts[0]?.clip.start ?? 0;
  const end = parts.at(-1)?.clip.end ?? start + 1;
  const span = Math.max(end - start, 1);
  const own = clipOf(item, sceneLength);

  const [range, setRange] = useState<Range | null>(null);
  const [speed, setSpeed] = useState(2);
  const [hold, setHold] = useState(1);
  const pendingSelect = useRef<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; frame: number; moved: boolean } | null>(
    null,
  );
  const playhead = useSceneFrameView(player, scene, frame => frame);

  useEffect(() => {
    const frame = pendingSelect.current;
    if (frame === null) return;
    pendingSelect.current = null;
    const part = parts.find(({ clip }) => clip.start === frame);
    if (part) onSelect(part.part.id);
  });

  const times = Array.from({ length: THUMBNAILS }, (_, index) => {
    const frame = start + ((index + 0.5) * span) / THUMBNAILS;
    const showing = parts.find(({ part }) => showsAt(part, frame)) ?? parts[0];
    return showing
      ? fileTime(showing.part.values, (frame - showing.clip.start) / fps)
      : 0;
  });
  const src = typeof item.values.src === 'string' ? item.values.src : '';
  const frames = useVideoFrames(src, times);

  const frameAt = (clientX: number) => {
    const box = strip.current!.getBoundingClientRect();
    const share = Math.min(Math.max((clientX - box.left) / box.width, 0), 1);
    return Math.round(start + share * span);
  };
  const percent = (frame: number) => `${((frame - start) / span) * 100}%`;

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      x: event.clientX,
      frame: frameAt(event.clientX),
      moved: false,
    };
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) return;
    if (Math.abs(event.clientX - current.x) > DRAG_PIXELS) current.moved = true;
    if (!current.moved) return;
    const frame = frameAt(event.clientX);
    setRange({
      from: Math.min(frame, current.frame),
      to: Math.max(frame, current.frame),
    });
  };
  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    drag.current = null;
    if (!current || current.moved) return;
    const frame = Math.min(frameAt(event.clientX), end - 1);
    setRange(null);
    if (scene) player.requestSeek(scene.firstFrame + frame);
    const part = parts.find(({ part }) => showsAt(part, frame));
    if (part && part.part.id !== item.id) onSelect(part.part.id);
  };

  const picked = range && range.to > range.from ? range : null;
  const target = picked ?? { from: own.start, to: own.end };
  const takeIds = new Set(parts.map(({ part }) => part.id));
  const along = (from: number) =>
    items
      .filter(
        other =>
          other.scene === item.scene &&
          (takeIds.has(other.id) ||
            (!!other.clip && (!playsFile(other) || other.clip.start >= from))),
      )
      .map(other => other.id);
  const run = (name: string, args: Record<string, unknown>, grows = 0) => {
    actions?.run(name, args);
    setRange(null);
    const last = Math.max(
      ...items
        .filter(other => other.scene === item.scene)
        .map(other => other.clip?.end ?? 0),
    );
    if (grows > 0 && last + grows > sceneLength) onSceneGrow?.(last + grows);
  };
  const freezeAt = Math.min(Math.max(playhead, start), end - 1);

  return (
    <>
      <div
        className="relative h-12 cursor-crosshair touch-none select-none overflow-hidden rounded-md bg-muted"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        ref={strip}
      >
        <div className="absolute inset-0 flex">
          {times.map((_, index) => (
            <Thumbnail frame={frames[index] ?? null} key={index} />
          ))}
        </div>
        {parts.map(({ part, clip }) => (
          <div
            className={cn(
              'pointer-events-none absolute inset-y-0 border-white/70 border-l',
              part.id === item.id &&
                'bg-primary/15 ring-2 ring-primary ring-inset',
            )}
            key={part.id}
            style={{
              left: percent(clip.start),
              width: `calc(${percent(clip.end)} - ${percent(clip.start)})`,
            }}
          >
            {speedLabel(part) && (
              <span className="absolute top-0.5 left-0.5 rounded bg-black/70 px-1 text-[10px] text-white">
                {speedLabel(part)}
              </span>
            )}
          </div>
        ))}
        {picked && (
          <div
            className="pointer-events-none absolute inset-y-0 border-amber-400 border-x-2 bg-amber-400/30"
            style={{
              left: percent(picked.from),
              width: `calc(${percent(picked.to)} - ${percent(picked.from)})`,
            }}
          />
        )}
        {playhead >= start && playhead <= end && (
          <div
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-red-500"
            style={{ left: percent(playhead) }}
          />
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        {picked
          ? `Picked ${seconds.format(picked.from / fps)} s to ${seconds.format(picked.to / fps)} s. `
          : 'Drag across the frames to pick a range, or click to jump there. Without a range, speed and cut apply to the selected part. '}
        Freeze holds the frame at the playhead. Titles and later clips move
        along.
      </p>
      <FieldRow htmlFor={speedId} label="Speed ×">
        <div className="flex gap-1">
          <NumberInput
            id={speedId}
            max={16}
            min={0.05}
            onChange={setSpeed}
            step={0.25}
            value={speed}
          />
          <Button
            onClick={() =>
              run(
                'clip.retime',
                {
                  items: along(target.from),
                  from: target.from,
                  to: target.to,
                  speed,
                },
                Math.round((target.to - target.from) / speed) -
                  (target.to - target.from),
              )
            }
            size="sm"
            title="Play the range this many times as fast as it plays now: 2 is twice as fast, 0.5 is slow motion"
            variant="outline"
          >
            Apply
          </Button>
        </div>
      </FieldRow>
      <FieldRow htmlFor={freezeId} label="Pause (s)">
        <div className="flex gap-1">
          <NumberInput
            id={freezeId}
            min={0.05}
            onChange={setHold}
            step={0.5}
            value={hold}
          />
          <Button
            onClick={() =>
              run(
                'clip.freeze',
                { items: along(freezeAt), frame: freezeAt, seconds: hold },
                Math.round(hold * fps),
              )
            }
            size="sm"
            title="Hold the frame at the playhead, silent, then play on"
            variant="outline"
          >
            Freeze
          </Button>
        </div>
      </FieldRow>
      <div className="flex flex-wrap gap-1">
        <Button
          onClick={() =>
            run('clip.cut', {
              items: along(target.from),
              from: target.from,
              to: target.to,
              ripple: true,
            })
          }
          size="sm"
          title="Cut the range out and close the gap"
          variant="outline"
        >
          Cut out
        </Button>
        {picked && (
          <Button
            onClick={() => {
              pendingSelect.current = picked.from;
              run('clip.retime', {
                items: [...takeIds],
                from: picked.from,
                to: picked.to,
                speed: 1,
              });
            }}
            size="sm"
            title="Make the range a part of its own, to crop, zoom or add effects to just that part"
            variant="outline"
          >
            Edit this part
          </Button>
        )}
      </div>
    </>
  );
}

function useVideoFrames(src: string, times: number[]) {
  const key = `${src}\n${times.map(time => time.toFixed(1)).join(',')}`;
  const [frames, setFrames] = useState<{
    key: string;
    list: (ImageBitmap | null)[];
  }>();
  useEffect(() => {
    const [file, list] = key.split('\n');
    if (!file) return;
    let current = true;
    void videoFrames(file, list.split(',').map(Number)).then(found => {
      if (current) setFrames({ key, list: found });
    });
    return () => {
      current = false;
    };
  }, [key]);
  return frames?.key === key ? frames.list : [];
}

function Thumbnail({ frame }: { frame: ImageBitmap | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    element.width = element.clientWidth * devicePixelRatio;
    element.height = element.clientHeight * devicePixelRatio;
    context.clearRect(0, 0, element.width, element.height);
    if (!frame) return;
    const scale = Math.max(
      element.width / frame.width,
      element.height / frame.height,
    );
    const width = frame.width * scale;
    const height = frame.height * scale;
    context.drawImage(
      frame,
      (element.width - width) / 2,
      (element.height - height) / 2,
      width,
      height,
    );
  }, [frame]);
  return <canvas className="h-full min-w-0 flex-1" ref={canvas} />;
}
