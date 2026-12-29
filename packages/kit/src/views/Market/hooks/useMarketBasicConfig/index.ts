import { useEffect, useMemo, useRef, useState } from 'react';

import { useLocaleVariant } from '@onekeyhq/kit/src/hooks/useLocaleVariant';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { swrKeys } from '@onekeyhq/shared/src/utils/swrCacheUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { getDeviceTimeZone } from '@onekeyhq/shared/src/utils/timeZoneUtils';
import type {
  IMarketAssetCategory,
  IMarketBasicConfigHomeTab,
  IMarketBasicConfigNetwork,
  IMarketBasicConfigToken,
  IMarketPerpsCategory,
  IMarketSpotCategory,
  IMarketStockCategory,
} from '@onekeyhq/shared/types/marketV2';

import { fetchMarketBasicConfigForPlatform } from './fetchMarketBasicConfigForPlatform';
import {
  formatLiquidityValue,
  getDefaultNetworkId,
  getMinLiquidity,
  getNetworkList,
  getRefreshInterval,
} from './utils';

const EMPTY_TOKENS: IMarketBasicConfigToken[] = [];
const EMPTY_NETWORKS: IMarketBasicConfigNetwork[] = [];
const EMPTY_PERPS_CATEGORIES: IMarketPerpsCategory[] = [];
const EMPTY_SPOT_CATEGORIES: IMarketSpotCategory[] = [];
const EMPTY_STOCK_CATEGORIES: IMarketStockCategory[] = [];
const EMPTY_ASSET_CATEGORIES: IMarketAssetCategory[] = [];
const EMPTY_HOME_TABS: IMarketBasicConfigHomeTab[] = [];

/**
 * Hook to fetch and manage market basic configuration
 * Provides default network, recommended tokens, and other market settings
 */
export function useMarketBasicConfig({
  enabled = true,
}: { enabled?: boolean } = {}) {
  const locale = useLocaleVariant();
  const timeZone = getDeviceTimeZone();
  const requestScope = useMemo(
    () => ({ locale, timeZone }),
    [locale, timeZone],
  );
  const currentScopeRef = useRef(requestScope);
  currentScopeRef.current = requestScope;
  const [settledScope, setSettledScope] = useState<typeof requestScope>();
  const { result, isLoading, run } = usePromiseResult(
    async () => {
      if (!enabled) return null;
      try {
        const response = await fetchMarketBasicConfigForPlatform();
        const configData = response?.data;

        if (!configData) {
          return null;
        }

        // Process all data in one place
        const defaultNetworkId = getDefaultNetworkId(configData);
        const recommendedTokens = configData.recommendTokens;
        const minLiquidity = getMinLiquidity(configData);
        const refreshInterval = getRefreshInterval(configData);
        const formattedMinLiquidity = formatLiquidityValue(minLiquidity);
        const networkList = getNetworkList(configData);

        const homeTab = configData.homeTab ?? [];
        const perpsCategories = configData.perpsCategories ?? [];
        const spotCategories = configData.spotCategories ?? [];
        const stockCategories = configData.stockCategories ?? [];
        const assetCategories = configData.assetCategories ?? [];
        return {
          // Raw config data
          basicConfig: configData,
          // Processed data
          defaultNetworkId,
          recommendedTokens,
          minLiquidity,
          refreshInterval,
          formattedMinLiquidity,
          networkList,
          homeTab,
          perpsCategories,
          spotCategories,
          stockCategories,
          assetCategories,
        };
      } finally {
        if (currentScopeRef.current === requestScope)
          setSettledScope(requestScope);
      }
    },
    // Locale changes invalidate both the cached display data and the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale, timeZone, requestScope, enabled],
    {
      checkIsFocused: !platformEnv.isWeb,
      swrKey: enabled
        ? `${swrKeys.marketHomeConfig(locale)}:${timeZone}`
        : undefined,
      swrShouldPersist: (data) => Boolean(data),
      watchLoading: true,
      revalidateOnReconnect: true,
      revalidateOnFocus: true,
      focusRevalidateMinIntervalMs: timerUtils.getTimeDurationMs({
        seconds: 15,
      }),
      // Keep the last configuration (or defaults) while the server recovers.
      keepResultIfError: true,
    },
  );

  const validUntil = result?.basicConfig.stockTradingHours?.US.validUntil;
  useEffect(() => {
    if (!enabled) return undefined;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const remaining =
        validUntil === undefined ? 0 : validUntil * 1000 - Date.now();
      const delay =
        remaining > 0
          ? Math.min(remaining, timerUtils.getTimeDurationMs({ hour: 1 }))
          : timerUtils.getTimeDurationMs({ minute: 1 });
      timer = setTimeout(async () => {
        await run();
        // Retry missing or expired hours even when the initial request failed.
        if (!disposed) schedule();
      }, delay);
    };
    schedule();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [run, validUntil, enabled]);

  return {
    // Loading states
    isLoading:
      enabled &&
      platformEnv.isNative &&
      result === undefined &&
      settledScope !== requestScope
        ? true
        : isLoading,

    // Provide default values when data is not loaded yet
    basicConfig: result?.basicConfig,
    defaultNetworkId: result?.defaultNetworkId,
    recommendedTokens: result?.recommendedTokens ?? EMPTY_TOKENS,
    minLiquidity: result?.minLiquidity ?? 5000,
    refreshInterval: result?.refreshInterval ?? 5,
    formattedMinLiquidity: result?.formattedMinLiquidity ?? '5K',
    networkList: result?.networkList ?? EMPTY_NETWORKS,
    homeTab: result?.homeTab ?? EMPTY_HOME_TABS,
    perpsCategories: result?.perpsCategories ?? EMPTY_PERPS_CATEGORIES,
    spotCategories: result?.spotCategories ?? EMPTY_SPOT_CATEGORIES,
    stockCategories: result?.stockCategories ?? EMPTY_STOCK_CATEGORIES,
    assetCategories: result?.assetCategories ?? EMPTY_ASSET_CATEGORIES,
  };
}
