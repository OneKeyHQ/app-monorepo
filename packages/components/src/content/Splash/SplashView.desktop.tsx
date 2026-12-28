// The desktop app draws no logo of its own over itself: its window already shows something from the first frame on, the lock's
// door, the app's frame (desktop/startFrame.ts), or on a first start the logo of the page's html. That one goes in the same
// frame the app is there.
import { useLayoutEffect } from 'react';

import type { ISplashViewProps } from './type';

export function SplashView({ onExit, canDismissSplash }: ISplashViewProps) {
  useLayoutEffect(() => {
    if (!canDismissSplash) return;
    document.documentElement.style.removeProperty('background-color');
    document.querySelector('.onekey-index-html-preload-image')?.remove();
    onExit?.();
  }, [canDismissSplash, onExit]);
  return null;
}
