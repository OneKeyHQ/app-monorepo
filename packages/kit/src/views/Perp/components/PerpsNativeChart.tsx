import { useMemo } from 'react';

import { TradingViewMobileChartSettingsHostContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewMobileChartSettingsHostContext';
import { TradingViewNative } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type { ITradingViewNativeProps } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';

import { usePerpsNativeChartLines } from '../hooks/usePerpsNativeChartLines';
import { usePerpsNativeChartMarks } from '../hooks/usePerpsNativeChartMarks';
import { usePerpsNativeChartMetadata } from '../hooks/usePerpsNativeChartMetadata';

import { PERP_MOBILE_CHART_TRADE_SETTINGS } from './PerpMobileChartTradeSettings';

export function usePerpsNativeChartLayers({
  enableTradingUi,
  active,
  compactLabels = false,
  flushLeft = compactLabels,
}: {
  enableTradingUi: boolean;
  active?: boolean;
  compactLabels?: boolean;
  flushLeft?: boolean;
}) {
  const { chartComponents: lines, onReferenceLineAction } =
    usePerpsNativeChartLines(enableTradingUi, undefined, {
      compactLabels,
      flushLeft,
    });
  const marks = usePerpsNativeChartMarks(active);
  const metadata = usePerpsNativeChartMetadata();
  return { lines, marks, metadata, onReferenceLineAction };
}

export function PerpsNativeChart(props: ITradingViewNativeProps) {
  const { lines, marks, metadata } = usePerpsNativeChartLayers({
    enableTradingUi: false,
    active: props.active,
    compactLabels:
      props.compactPriceLabels ??
      props.nativeChartDisplayMode === 'marketDetail',
    flushLeft: props.nativeChartDisplayMode === 'marketDetail',
  });
  const chartComponents = useMemo(() => [...lines, ...marks], [lines, marks]);

  return (
    <TradingViewMobileChartSettingsHostContext.Provider
      value={PERP_MOBILE_CHART_TRADE_SETTINGS}
    >
      <TradingViewNative
        {...props}
        {...metadata}
        chartComponents={chartComponents}
        onReferenceLineAction={undefined}
        isPricePrecisionLoading={metadata.priceDecimalPlaces === undefined}
      />
    </TradingViewMobileChartSettingsHostContext.Provider>
  );
}
