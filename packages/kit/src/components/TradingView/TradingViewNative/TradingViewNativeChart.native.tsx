import { useContext, useEffect } from 'react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ChartUnavailable, useSkiaChartFailure } from '../../ChartUnavailable';
import { ErrorBoundarySimple } from '../../ErrorBoundary';

import { TradingViewNativeChartReadyContext } from './TradingViewNativeChartReadyContext';

import type { ITradingViewNativeChartProps } from './TradingViewNativeChart.types';

function TradingViewChartFallback({
  onChartUnavailable,
  testID,
}: Pick<ITradingViewNativeChartProps, 'onChartUnavailable' | 'testID'>) {
  const onChartReady = useContext(TradingViewNativeChartReadyContext);
  useEffect(() => {
    onChartUnavailable?.();
    // Fullscreen presentation can reveal the text once it is mounted.
    onChartReady?.();
  }, [onChartReady, onChartUnavailable]);

  return <ChartUnavailable testID={testID} />;
}

function SkiaTradingViewChart(
  props: ITradingViewNativeChartProps & { onSkiaError: () => void },
) {
  const { loadResult } =
    require('./loadSkiaChart.native') as typeof import('./loadSkiaChart.native');
  if ('error' in loadResult) throw loadResult.error;
  const { chart: Chart } = loadResult;
  return <Chart {...props} />;
}

export function TradingViewNativeChart(props: ITradingViewNativeChartProps) {
  const { isFailed, handleSkiaError, handleChartDrawn } = useSkiaChartFailure(
    props.onChartDrawn,
  );
  const fallback = (
    <TradingViewChartFallback
      testID={props.testID}
      onChartUnavailable={props.onChartUnavailable}
    />
  );

  if (platformEnv.isNativeIOSMacCatalyst || isFailed) {
    return fallback;
  }
  return (
    <ErrorBoundarySimple fallback={fallback}>
      <SkiaTradingViewChart
        {...props}
        onChartDrawn={handleChartDrawn}
        onSkiaError={handleSkiaError}
      />
    </ErrorBoundarySimple>
  );
}
