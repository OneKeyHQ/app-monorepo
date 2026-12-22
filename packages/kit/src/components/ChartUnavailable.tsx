import { useCallback, useRef, useState } from 'react';

import { SizableText, Stack } from '@onekeyhq/components';

/**
 * For the component that shows `ChartUnavailable` once Skia fails. The failure
 * is reported before the frame it happened in, so `onChartDrawn` is not called
 * for a frame that did not show the chart.
 */
export function useSkiaChartFailure(
  onChartDrawn: ((drawnAt: number) => void) | undefined,
) {
  const [isFailed, setIsFailed] = useState(false);
  const isFailedRef = useRef(false);
  const handleSkiaError = useCallback(() => {
    isFailedRef.current = true;
    setIsFailed(true);
  }, []);
  const handleChartDrawn = useCallback(
    (drawnAt: number) => {
      if (!isFailedRef.current) onChartDrawn?.(drawnAt);
    },
    [onChartDrawn],
  );
  return {
    isFailed,
    handleSkiaError,
    handleChartDrawn: onChartDrawn && handleChartDrawn,
  };
}

export function ChartUnavailable({
  height,
  testID,
}: {
  height?: number;
  testID?: string;
}) {
  return (
    <Stack
      flex={height === undefined ? 1 : undefined}
      h={height}
      w="100%"
      ai="center"
      jc="center"
      px="$4"
      testID={testID}
    >
      <SizableText size="$bodyMd" color="$textSubdued" textAlign="center">
        Charts are not supported on this device.
      </SizableText>
    </Stack>
  );
}
