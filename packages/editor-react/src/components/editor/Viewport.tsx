import type {Stage} from '@saranatour1/core';
import {useEffect, useRef} from 'react';

/**
 * Shows the stage's canvas, scaled to fit the panel while keeping the
 * project's aspect ratio.
 */
export function Viewport({stage}: {stage: Stage}) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;

    const canvas = stage.finalBuffer;
    canvas.className = 'block max-h-full max-w-full object-contain shadow-lg';
    element.append(canvas);
    return () => canvas.remove();
  }, [stage]);

  return (
    <div
      className="flex h-full w-full items-center justify-center overflow-hidden bg-neutral-950 p-4"
      data-slot="viewport"
      ref={container}
    />
  );
}
