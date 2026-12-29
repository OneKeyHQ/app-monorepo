import { useCallback, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

import { getOwnerWindow } from './ownerWindow';

export function useTradingViewNativeCanvasRender(
  draw: () => void,
  /** Draws in the frames of the window that shows the canvas. */
  canvasRef?: RefObject<HTMLCanvasElement | null>,
) {
  const drawRef = useRef(draw);
  // With the window that gave it, should the canvas move to another.
  const frameRef = useRef<{ id: number; owner: Window } | undefined>(undefined);
  const cancelFrame = useCallback(() => {
    const frame = frameRef.current;
    if (frame) {
      frame.owner.cancelAnimationFrame(frame.id);
      frameRef.current = undefined;
    }
  }, []);
  const requestRender = useCallback(
    (options?: { immediate?: boolean }) => {
      if (options?.immediate) {
        cancelFrame();
        drawRef.current();
        return;
      }
      if (frameRef.current !== undefined) {
        return;
      }
      const owner = getOwnerWindow(canvasRef?.current);
      frameRef.current = {
        owner,
        id: owner.requestAnimationFrame(() => {
          frameRef.current = undefined;
          drawRef.current();
        }),
      };
    },
    [cancelFrame, canvasRef],
  );

  useLayoutEffect(() => {
    drawRef.current = draw;
    requestRender();
  }, [draw, requestRender]);

  useLayoutEffect(() => cancelFrame, [cancelFrame]);

  return requestRender;
}
