import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ChartUnavailable, useSkiaChartFailure } from '../ChartUnavailable';
import { ErrorBoundarySimple } from '../ErrorBoundary';

import type { ILightweightChartProps } from './types';

function SkiaChart(
  props: ILightweightChartProps & { onSkiaError: () => void },
) {
  const { loadResult } =
    require('./loadSkiaChart.native') as typeof import('./loadSkiaChart.native');
  if ('error' in loadResult) throw loadResult.error;
  const { chart: Chart } = loadResult;
  return <Chart {...props} />;
}

export function LightweightChart(props: ILightweightChartProps) {
  const { isFailed, handleSkiaError, handleChartDrawn } = useSkiaChartFailure(
    props.onChartDrawn,
  );
  const fallback = <ChartUnavailable height={props.height} />;

  // Catalyst cannot load the native Skia module.
  if (platformEnv.isNativeIOSMacCatalyst || isFailed) {
    return fallback;
  }

  return (
    <ErrorBoundarySimple fallback={fallback}>
      <SkiaChart
        {...props}
        onChartDrawn={handleChartDrawn}
        onSkiaError={handleSkiaError}
      />
    </ErrorBoundarySimple>
  );
}
