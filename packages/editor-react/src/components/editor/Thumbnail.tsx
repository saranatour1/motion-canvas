import { useEffect, useRef, useState } from 'react';
import { posterOf } from '../../lib/posters';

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
 * so a long library doesn't fetch every video at once. It shows a small
 * still kept by the browser, and the video itself only when no still can be
 * made.
 */
function LazyVideo({ url }: { url: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  const [poster, setPoster] = useState<{ url: string; still: string | null }>();
  useEffect(() => {
    const element = ref.current;
    if (!element || seen) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setSeen(true);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!seen) return;
    let current = true;
    void posterOf(url).then(still => {
      if (current) setPoster({ url, still });
    });
    return () => {
      current = false;
    };
  }, [seen, url]);
  const still = poster?.url === url ? poster.still : undefined;
  return (
    <span className="block size-full" ref={ref}>
      {still && (
        <img
          alt=""
          className="size-full object-cover"
          decoding="async"
          src={still}
        />
      )}
      {still === null && (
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
