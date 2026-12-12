import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';

import {
  convertCoinGeckoChartToKLineResponse,
  getCoinGeckoChartDaysForInterval,
  getCoinGeckoHistoryRequestCandleCount,
} from './coinGeckoKLineUtils';

import type {
  ITradingViewNativeHistoryDataProvider,
  ITradingViewNativeHistoryResponse,
} from '../types';

const COINGECKO_ID_CACHE_MAX_SIZE = 100;

const coinGeckoIdCache = new Map<string, string>();
const coinGeckoIdRequests = new Map<string, Promise<string | undefined>>();

function cacheCoinGeckoId(tokenKey: string, coinGeckoId: string) {
  coinGeckoIdCache.delete(tokenKey);
  coinGeckoIdCache.set(tokenKey, coinGeckoId);
  if (coinGeckoIdCache.size <= COINGECKO_ID_CACHE_MAX_SIZE) {
    return;
  }

  const oldestTokenKey = coinGeckoIdCache.keys().next().value;
  if (oldestTokenKey) {
    coinGeckoIdCache.delete(oldestTokenKey);
  }
}

// Callers share a request in flight only with callers of the same toast
// setting: one that joined a silent request would lose its error toast.
function getRequestKey(key: string, autoHandleError?: boolean) {
  return autoHandleError === false ? `${key}:silent` : key;
}

async function resolveCoinGeckoId({
  autoHandleError,
  networkId,
  tokenAddress,
  tokenKey,
}: {
  autoHandleError?: boolean;
  networkId: string;
  tokenAddress: string;
  tokenKey: string;
}) {
  const cachedCoinGeckoId = coinGeckoIdCache.get(tokenKey);
  if (cachedCoinGeckoId) {
    return cachedCoinGeckoId;
  }

  const requestKey = getRequestKey(tokenKey, autoHandleError);
  let tokenInfoRequest = coinGeckoIdRequests.get(requestKey);
  if (!tokenInfoRequest) {
    tokenInfoRequest = backgroundApiProxy.serviceToken
      .fetchTokenInfoOnly({
        autoHandleError,
        networkId,
        tokenAddress,
      })
      .then((tokenInfo) => {
        const coinGeckoId = tokenInfo?.info?.coingeckoId?.trim();
        if (coinGeckoId) {
          cacheCoinGeckoId(tokenKey, coinGeckoId);
        }
        return coinGeckoId;
      });
    coinGeckoIdRequests.set(requestKey, tokenInfoRequest);
  }

  try {
    return await tokenInfoRequest;
  } finally {
    if (coinGeckoIdRequests.get(requestKey) === tokenInfoRequest) {
      coinGeckoIdRequests.delete(requestKey);
    }
  }
}

export function clearTradingViewNativeCoinGeckoDataProviderCache() {
  coinGeckoIdCache.clear();
  coinGeckoIdRequests.clear();
}

export function createTradingViewNativeCoinGeckoDataProvider({
  ...source
}:
  | {
      coinGeckoId: string;
    }
  | {
      networkId: string;
      tokenAddress: string;
      tokenKey: string;
    }): ITradingViewNativeHistoryDataProvider {
  const chartDataRequests = new Map<string, Promise<IMarketTokenChart>>();

  return {
    getCandleTimeMode: () => 'fixed',
    getHistoryRequestCandleCount: getCoinGeckoHistoryRequestCandleCount,
    hasMoreHistory: () => false,
    fetchHistory: async ({
      autoHandleError,
      interval,
      signal,
      timeFrom,
      timeTo,
    }): Promise<ITradingViewNativeHistoryResponse | null> => {
      if (signal.aborted) {
        return null;
      }

      const coinGeckoId =
        'coinGeckoId' in source
          ? source.coinGeckoId.trim()
          : await resolveCoinGeckoId({ ...source, autoHandleError });
      if (signal.aborted || !coinGeckoId) {
        return null;
      }

      const days = getCoinGeckoChartDaysForInterval(interval);
      const chartDataRequestKey = getRequestKey(
        `${coinGeckoId}:${days}`,
        autoHandleError,
      );
      let chartDataPromise = chartDataRequests.get(chartDataRequestKey);
      if (!chartDataPromise) {
        chartDataPromise = backgroundApiProxy.serviceMarket.fetchTokenChart(
          coinGeckoId,
          days,
          { autoHandleError, requestCurrency: 'usd' },
        );
        chartDataRequests.set(chartDataRequestKey, chartDataPromise);
      }

      const chartData = await chartDataPromise.finally(() => {
        if (chartDataRequests.get(chartDataRequestKey) === chartDataPromise) {
          chartDataRequests.delete(chartDataRequestKey);
        }
      });
      if (signal.aborted) {
        return null;
      }

      return convertCoinGeckoChartToKLineResponse({
        chartData,
        intervalSeconds: interval.seconds,
        timeFrom,
        timeTo,
      });
    },
  };
}
