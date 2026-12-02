import { useMemo } from 'react';

import {
  useMarketTradingViewChartSettingsPersistAtom,
  useMarketTradingViewIndicatorSettingsPersistAtom,
  useMarketTradingViewLayoutsPersistAtom,
  usePerpsTradingViewChartSettingsPersistAtom,
  usePerpsTradingViewIndicatorSettingsPersistAtom,
  usePerpsTradingViewLayoutsPersistAtom,
  useSwapTradingViewChartSettingsPersistAtom,
  useSwapTradingViewIndicatorSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ITradingViewNativeLayoutNamespace } from '@onekeyhq/shared/types/tradingViewNative';

import {
  getTradingViewNativeSubIndicatorInstances,
  normalizeTradingViewNativeIndicatorSettings,
} from './indicatorSettingsAdapter';

import type { ITradingViewNativeStorageNamespace } from './types';

export function useTradingViewNativeChartSettings(
  namespace: ITradingViewNativeStorageNamespace = 'market',
) {
  const useSettingsAtom = {
    market: useMarketTradingViewChartSettingsPersistAtom,
    perps: usePerpsTradingViewChartSettingsPersistAtom,
    swap: useSwapTradingViewChartSettingsPersistAtom,
  }[namespace];
  return useSettingsAtom();
}

export function useTradingViewNativeIndicatorSettings(
  namespace: ITradingViewNativeStorageNamespace = 'market',
) {
  const useSettingsAtom = {
    market: useMarketTradingViewIndicatorSettingsPersistAtom,
    perps: usePerpsTradingViewIndicatorSettingsPersistAtom,
    swap: useSwapTradingViewIndicatorSettingsPersistAtom,
  }[namespace];
  return useSettingsAtom();
}

/** The saved chart layouts of a namespace and which one is open. */
export function useTradingViewNativeLayouts(
  namespace: ITradingViewNativeLayoutNamespace,
) {
  const useLayoutsAtom = {
    market: useMarketTradingViewLayoutsPersistAtom,
    perps: usePerpsTradingViewLayoutsPersistAtom,
  }[namespace];
  return useLayoutsAtom();
}

// Read during render so a parent can size the chart in the same commit.
export function useTradingViewNativeSubIndicatorCount(
  namespace: ITradingViewNativeStorageNamespace = 'market',
) {
  const [indicatorSettings] = useTradingViewNativeIndicatorSettings(namespace);
  return useMemo(
    () =>
      getTradingViewNativeSubIndicatorInstances(
        normalizeTradingViewNativeIndicatorSettings(indicatorSettings),
      ).length,
    [indicatorSettings],
  );
}
