import { findVideoElement, videoElement } from '@saranatour1/core';
import { useEffect, useRef } from 'react';

const REDRAWN_ON = ['loadeddata', 'seeked', 'timeupdate'] as const;

function sharedVideo(media: string, src: string, time: number) {
  const found = findVideoElement(media, src);
  if (found) return found;
  const made = videoElement(media, src, time);
  made.volume = 0;
  return made;
}

export function VideoFrame({
  media,
  src,
  time,
  className,
  onAspect,
}: {
  media: string;
  src: string;
  time: number;
  className?: string;
  onAspect?: (aspect: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const video = sharedVideo(media, src, time);
    const draw = () => {
      const target = canvas.current;
      const { videoWidth: width, videoHeight: height } = video;
      if (!target || !width || !height) return;
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      if (target.width !== width) target.width = width;
      if (target.height !== height) target.height = height;
      target.getContext('2d')?.drawImage(video, 0, 0);
      onAspect?.(width / height);
    };
    draw();
    for (const event of REDRAWN_ON) video.addEventListener(event, draw);
    return () => {
      for (const event of REDRAWN_ON) video.removeEventListener(event, draw);
    };
  }, [media, src, time, onAspect]);
  return <canvas className={className} ref={canvas} />;
}
