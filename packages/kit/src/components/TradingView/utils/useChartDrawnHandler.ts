import { useCallback, useRef } from 'react';

/**
 * A handler that keeps its identity, for a chart that reports its first drawn
 * frame from the UI thread: a new identity would make it report again.
 */
export function useChartDrawnHandler(onDrawn: (drawnAt: number) => void) {
  const onDrawnRef = useRef(onDrawn);
  onDrawnRef.current = onDrawn;
  return useCallback((drawnAt: number) => onDrawnRef.current(drawnAt), []);
}
