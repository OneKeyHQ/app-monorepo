import { type SetStateAction, useMemo } from 'react';

import {
  perpsTradingViewIndicatorSettingsPersistAtom,
  useMarketTradingViewChartSettingsPersistAtom,
  useMarketTradingViewIndicatorSettingsPersistAtom,
  usePerpsTradingViewChartSettingsPersistAtom,
  usePerpsTradingViewIndicatorSettingsPersistAtom,
  useSwapTradingViewChartSettingsPersistAtom,
  useSwapTradingViewIndicatorSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { shouldProxyAtomUpdateFromUiToBg } from '@onekeyhq/kit-bg/src/states/jotai/utils/wrapAtomPro';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ITradingViewNativeIndicatorSettings } from '@onekeyhq/shared/types/tradingViewNative';

import { getTradingViewNativeVisibleSubIndicatorCount } from './indicatorSettingsAdapter';

import type { ITradingViewNativeStorageNamespace } from './types';

let pendingPerpsIndicatorSettings:
  | ITradingViewNativeIndicatorSettings
  | undefined;

// Wait for storage before composing taps. Two taps in the same task can
// both read the atom before the first optimistic write applies locally.
function setPerpsIndicatorSettingsOptimistically(
  update: SetStateAction<ITradingViewNativeIndicatorSettings>,
) {
  const write = perpsTradingViewIndicatorSettingsPersistAtom
    .get()
    .then(async (stored) => {
      const current = pendingPerpsIndicatorSettings ?? stored;
      const next = typeof update === 'function' ? update(current) : update;
      if (next === current) return;

      pendingPerpsIndicatorSettings = next;
      try {
        await perpsTradingViewIndicatorSettingsPersistAtom.setOptimistic(next);
      } finally {
        if (pendingPerpsIndicatorSettings === next) {
          pendingPerpsIndicatorSettings = undefined;
        }
      }
    });

  // Observe fire-and-forget failures while preserving rejection for awaiters.
  void write.catch((error: unknown) => {
    defaultLogger.app.error.log(
      `Perps chart indicator persistence failed (${error instanceof Error ? error.name : 'unknown'})`,
    );
  });
  return write;
}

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
): ReturnType<typeof usePerpsTradingViewIndicatorSettingsPersistAtom> {
  const useSettingsAtom = {
    market: useMarketTradingViewIndicatorSettingsPersistAtom,
    perps: usePerpsTradingViewIndicatorSettingsPersistAtom,
    swap: useSwapTradingViewIndicatorSettingsPersistAtom,
  }[namespace];
  const settings = useSettingsAtom();
  if (
    namespace === 'perps' &&
    platformEnv.isNative &&
    shouldProxyAtomUpdateFromUiToBg()
  ) {
    return [settings[0], setPerpsIndicatorSettingsOptimistically];
  }
  return settings;
}

// Read during render so a parent can size the chart in the same commit.
export function useTradingViewNativeSubIndicatorCount(
  namespace: ITradingViewNativeStorageNamespace = 'market',
) {
  const [indicatorSettings] = useTradingViewNativeIndicatorSettings(namespace);
  return useMemo(
    () => getTradingViewNativeVisibleSubIndicatorCount(indicatorSettings),
    [indicatorSettings],
  );
}
