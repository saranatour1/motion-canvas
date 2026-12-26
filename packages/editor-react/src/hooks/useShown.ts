import { type RefObject, useEffect, useState } from 'react';

/**
 * Whether an element is on screen and at least `minWidth` pixels wide, so
 * work for it can wait until it can be seen.
 */
export function useShown(
  ref: RefObject<HTMLElement | null>,
  minWidth: number,
): boolean {
  const [visible, setVisible] = useState(false);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const intersection = new IntersectionObserver(([entry]) =>
      setVisible(!!entry?.isIntersecting),
    );
    const resize = new ResizeObserver(([entry]) =>
      setWide((entry?.contentRect.width ?? 0) >= minWidth),
    );
    intersection.observe(element);
    resize.observe(element);
    return () => {
      intersection.disconnect();
      resize.disconnect();
    };
  }, [ref, minWidth]);

  return visible && wide;
}
