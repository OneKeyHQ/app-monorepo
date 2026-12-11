import { useMemo } from 'react';

import { TRADING_VIEW_NATIVE_INLINE_MOBILE_PLOT_PROPS } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartConstants';
import { getTradingViewNativeVisibleSubIndicatorCount } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/indicatorSettingsAdapter';
import { useMobileChartAxes } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useMobileChartAxes';
import { useMarketTradingViewIndicatorSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

const inlineChartProps = {
  ...TRADING_VIEW_NATIVE_INLINE_MOBILE_PLOT_PROPS,
  mobileControlsAppearance: { denseIndicators: true },
} as const;

export function useMarketNativeChartLayout(isFullscreen: boolean) {
  const mobileAxes = useMobileChartAxes();
  const [indicatorSettings] =
    useMarketTradingViewIndicatorSettingsPersistAtom();

  // Read indicator settings during render; chart callbacks arrive after paint.
  const subIndicatorCount = useMemo(
    () => getTradingViewNativeVisibleSubIndicatorCount(indicatorSettings),
    [indicatorSettings],
  );
  return {
    subIndicatorCount,
    plotProps: mobileAxes && !isFullscreen ? inlineChartProps : undefined,
  };
}
