import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

// Web: the content unfolds from nothing as it mounts (height and opacity
// together), then lets go of its height, so later changes inside it lay out
// as usual. With reduced motion, when not enabled, and on native it just
// shows.
export function UnfoldOnMount({
  children,
  enabled,
  durationMs,
  easing,
}: {
  children: ReactNode;
  enabled: boolean;
  durationMs: number;
  // A CSS timing function
  easing: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (
      !enabled ||
      !element ||
      globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return undefined;
    }
    // Folded before the first paint
    element.style.overflow = 'hidden';
    element.style.height = '0px';
    element.style.opacity = '0';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      element.style.transition = '';
      element.style.height = '';
      element.style.overflow = '';
      element.style.opacity = '';
    };
    // The unfold starts a frame after the folded state is on screen: the
    // render that mounts it can take a while, and a transition started
    // during it would be mostly over by the first painted frame
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        element.style.transition = `height ${durationMs}ms ${easing}, opacity ${durationMs}ms ${easing}`;
        element.style.height = `${element.scrollHeight}px`;
        element.style.opacity = '1';
        timer = setTimeout(release, durationMs + 50);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
    // Runs once, as the content mounts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (platformEnv.isNative) return <>{children}</>;
  return (
    // A flex column, so the children's margins stay inside its height
    <div ref={ref} style={{ display: 'flex', flexDirection: 'column' }}>
      {children}
    </div>
  );
}
