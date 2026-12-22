import { useEffect, useRef } from 'react';

/**
 * Calls back on the frame after a chart has data on screen, once for each
 * chart key. Without a key the chart shows no data yet.
 */
export function useOnChartShown(
  chartKey: string | undefined,
  onShown: (() => void) | undefined,
) {
  const onShownRef = useRef(onShown);
  onShownRef.current = onShown;
  useEffect(() => {
    if (chartKey === undefined) {
      return undefined;
    }
    const frame = requestAnimationFrame(() => onShownRef.current?.());
    return () => cancelAnimationFrame(frame);
  }, [chartKey]);
}
