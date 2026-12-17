import { type RefObject, useEffect, useRef } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { clampPageIndex, resolveWheelStep } from './controlledPagerUtils';

export function usePagerWheel(
  viewportRef: RefObject<unknown>,
  index: number,
  count: number,
  swipeEnabled: boolean,
  onIndexChange: (index: number) => void,
) {
  const wheelRef = useRef({ distance: 0, lockedDirection: 0, lastEventAt: 0 });
  useEffect(() => {
    const node = viewportRef.current as unknown as HTMLElement | null;
    if (!swipeEnabled || platformEnv.isNative || !node?.addEventListener) {
      return undefined;
    }
    const handleDragStart = (event: Event) => event.preventDefault();
    const handleWheel = (event: WheelEvent) => {
      const scale = event.deltaMode === 0 ? 1 : 100;
      const step = resolveWheelStep(wheelRef.current, {
        deltaX: event.deltaX * scale,
        deltaY: event.deltaY * scale,
        ctrlKey: event.ctrlKey,
        now: event.timeStamp,
      });
      if (step === null || count <= 1) {
        return;
      }
      event.preventDefault(); // no page scroll or history swipe
      const next = clampPageIndex(index + step, count);
      if (next !== index) {
        onIndexChange(next);
      }
    };
    node.addEventListener('dragstart', handleDragStart);
    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      node.removeEventListener('dragstart', handleDragStart);
      node.removeEventListener('wheel', handleWheel);
    };
  }, [count, index, onIndexChange, swipeEnabled, viewportRef]);
}
