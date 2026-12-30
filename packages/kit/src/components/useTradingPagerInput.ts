import { type RefObject, useCallback, useEffect, useRef } from 'react';

import { usePagerWheel } from '@onekeyhq/components/src/composite/ControlledPager/usePagerWheel';

// The web SDK handles touch swipes. Keep mouse drags and touchpad gestures
// available on narrow desktop windows without handling touch a second time.
export function useTradingPagerInput(
  bodyRef: RefObject<unknown>,
  index: number,
  count: number,
  enabled: boolean,
  setIndex: (index: number) => void,
) {
  usePagerWheel(bodyRef, index, count, enabled, setIndex);
  const dragged = useRef(false);
  const shouldSuppressPress = useCallback(() => dragged.current, []);
  useEffect(() => {
    const node = bodyRef.current as HTMLElement | null;
    if (!node || !enabled) return undefined;
    let start: PointerEvent | undefined;
    const reset = () => {
      dragged.current = false;
      start = undefined;
    };
    const down = (event: PointerEvent) => {
      reset();
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      if (
        event.target instanceof Element &&
        event.target.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
        )
      )
        return;
      start = event;
    };
    const up = (event: PointerEvent) => {
      if (!start || start.pointerId !== event.pointerId) return;
      const dx = event.clientX - start.clientX;
      const dy = event.clientY - start.clientY;
      start = undefined;
      if (Math.abs(dx) <= Math.max(8, Math.abs(dy))) return;
      if (node.ownerDocument.getSelection()?.isCollapsed === false) return;
      dragged.current = true;
      if (Math.abs(dx) >= 40) setIndex(index - Math.sign(dx));
    };
    const click = (event: MouseEvent) => {
      // Assistive technology can activate a row without a new pointerdown.
      if (event.detail === 0) {
        reset();
        return;
      }
      if (!dragged.current) return;
      event.preventDefault();
      event.stopPropagation();
    };
    node.addEventListener('pointerdown', down, true);
    node.addEventListener('pointerup', up, true);
    node.addEventListener('keydown', reset, true);
    node.addEventListener('click', click, true);
    return () => {
      node.removeEventListener('pointerdown', down, true);
      node.removeEventListener('pointerup', up, true);
      node.removeEventListener('keydown', reset, true);
      node.removeEventListener('click', click, true);
    };
  }, [bodyRef, enabled, index, setIndex]);
  return { dragged, shouldSuppressPress };
}
