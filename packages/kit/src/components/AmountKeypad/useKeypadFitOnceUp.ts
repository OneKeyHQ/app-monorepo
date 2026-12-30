import { useEffect, useRef, useState } from 'react';

import { useWindowDimensions } from 'react-native';

/**
 * Settles a keypad's height as it comes up and keeps it: `fit` is followed for
 * `settleMs`, while the page lays out around the keypad, and then held. What
 * shows up on the page later (a notice, a hint) takes the page's room, never
 * the keys': they don't move or shrink under the finger. The height is kept on
 * the way down too, and worked out again the next time the keypad comes up or
 * when the window changes size.
 */
export function useKeypadFitOnceUp<T>({
  fit,
  isUp,
  settleMs,
}: {
  fit: T;
  isUp: boolean;
  settleMs: number;
}): T {
  const { width, height } = useWindowDimensions();
  const windowSize = `${width}x${height}`;
  const [state, setState] = useState<{
    isUp: boolean;
    windowSize: string;
    held?: { fit: T };
  }>({ isUp, windowSize });
  let current = state;
  if (state.isUp !== isUp || state.windowSize !== windowSize) {
    current = {
      isUp,
      windowSize,
      held: isUp ? undefined : (state.held ?? { fit }),
    };
    setState(current);
  }

  const latestFit = useRef(fit);
  latestFit.current = fit;
  useEffect(() => {
    if (!isUp) return undefined;
    const timer = setTimeout(
      () =>
        setState((previous) => ({
          ...previous,
          held: { fit: latestFit.current },
        })),
      settleMs,
    );
    return () => clearTimeout(timer);
  }, [isUp, settleMs, windowSize]);

  return current.held ? current.held.fit : fit;
}
