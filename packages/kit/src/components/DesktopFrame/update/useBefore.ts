// What a press on the card does may change right under it. For a while after, it can only have meant what the card was
// before.
import { useLayoutEffect, useRef } from 'react';

import type { IPhase } from './updateState';

export const TURNED_MS = 500;

// Whether it acted before it last changed; undefined once a press is about what it is now.
export function useBefore(phase: IPhase, acts: boolean) {
  const last = useRef({ phase, acts, before: acts, at: -Infinity });
  useLayoutEffect(() => {
    if (last.current.phase === phase) return;
    last.current = {
      phase,
      acts,
      before: last.current.acts,
      at: performance.now(),
    };
  }, [phase, acts]);
  return () =>
    performance.now() - last.current.at < TURNED_MS
      ? last.current.before
      : undefined;
}
