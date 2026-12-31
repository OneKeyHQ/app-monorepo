// A row that is made when it is about to be seen. Its place is there from the start, so the list is as tall as it will be,
// and once made it stays: a list of hundreds opens as fast as a short one.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

// This many are there at once: more than fit in the list.
export const AT_ONCE = 20;
// About a list and a half ahead, so scrolling does not get there first.
const AHEAD = '600px 0px';

export function Later({
  scroller,
  tall,
  now,
  children,
}: {
  scroller: RefObject<HTMLDivElement | null>;
  tall: number;
  now: boolean;
  children: () => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(now);
  useEffect(() => {
    if (now) setNear(true);
  }, [now]);
  useEffect(() => {
    if (near || !ref.current) return undefined;
    const observer = new IntersectionObserver(
      (seen) => {
        if (seen.some(({ isIntersecting }) => isIntersecting)) setNear(true);
      },
      { root: scroller.current, rootMargin: AHEAD },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near, scroller]);
  return near ? children() : <div ref={ref} style={{ height: tall }} />;
}
