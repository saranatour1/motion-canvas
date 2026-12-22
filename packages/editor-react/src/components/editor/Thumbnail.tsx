import { useEffect, useRef, useState } from 'react';

/** A video's first frame or a picture, filling its box. */
export function Thumbnail({
  kind,
  url,
}: {
  kind: 'video' | 'image';
  url: string;
}) {
  return kind === 'video' ? (
    <LazyVideo url={url} />
  ) : (
    <img
      alt=""
      className="size-full object-cover"
      decoding="async"
      loading="lazy"
      src={url}
    />
  );
}

/**
 * A video tile's first frame, loaded only once the tile scrolls into view,
 * so a long library doesn't fetch every video at once.
 */
function LazyVideo({ url }: { url: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || seen) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setSeen(true);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);
  return (
    <span className="block size-full" ref={ref}>
      {seen && (
        <video
          className="size-full object-cover"
          muted
          playsInline
          preload="metadata"
          src={`${url}#t=0.1`}
        />
      )}
    </span>
  );
}
