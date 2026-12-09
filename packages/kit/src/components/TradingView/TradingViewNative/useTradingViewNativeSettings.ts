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
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import { shouldProxyAtomUpdateFromUiToBg } from '@onekeyhq/kit-bg/src/states/jotai/utils/wrapAtomPro';
import type { ITradingViewNativeIndicatorSettings } from '@onekeyhq/shared/types/tradingViewNative';

import { getTradingViewNativeVisibleSubIndicatorCount } from './indicatorSettingsAdapter';

import type { ITradingViewNativeStorageNamespace } from './types';

let pendingPerpsIndicatorSettings:
  | ITradingViewNativeIndicatorSettings
  | undefined;

// A split-runtime UI waits for the bg echo, and a pending optimistic write
// can drop echoes from plain writes. Make every Perps UI write optimistic and
// chain from the pending value so two taps in one task compose before local apply.
function setPerpsIndicatorSettingsOptimistically(
  update: SetStateAction<ITradingViewNativeIndicatorSettings>,
) {
  const current =
    pendingPerpsIndicatorSettings ??
    jotaiDefaultStore.get(perpsTradingViewIndicatorSettingsPersistAtom.atom());
  const next = typeof update === 'function' ? update(current) : update;
  if (next === current) {
    return Promise.resolve();
  }

  pendingPerpsIndicatorSettings = next;
  const write =
    perpsTradingViewIndicatorSettingsPersistAtom.setOptimistic(next);
  const clearPending = () => {
    if (pendingPerpsIndicatorSettings === next) {
      pendingPerpsIndicatorSettings = undefined;
    }
  };
  void write.then(clearPending, clearPending);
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
  if (namespace === 'perps' && shouldProxyAtomUpdateFromUiToBg()) {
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
