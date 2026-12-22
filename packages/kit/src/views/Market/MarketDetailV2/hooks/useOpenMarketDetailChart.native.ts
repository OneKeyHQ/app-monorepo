import { useCallback } from 'react';

import { sendTradingViewNativeMarketHistoryRequestEarly } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/market/marketDataProvider';
import { getTradingViewNativeKLineInterval } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervals';
import {
  getTradingViewNativeIntervalStorageNamespace,
  readTradingViewNativeActiveInterval,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage';
import {
  basicMarketWatchListV2Atom,
  useMarketV2ContextData,
} from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import {
  getDevSettingsMarketChartEarlyRequestEnabled,
  useDevSettingsPersistAtom,
  useMarketDetailChartDisplayModePersistAtom,
  useMarketDetailChartModePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { sendTokenSimpleChartRequestEarly } from '../components/StockSimpleChart/stockSimpleChartData';
import { canResolveLegacyMarketAsset } from '../utils/canResolveLegacyMarketAsset';
import { getMarketDetailTradingViewNativeSource } from '../utils/getMarketDetailTradingViewNativeSource';
import { startMarketDetailChartOpen } from '../utils/marketDetailChartOpenTiming';

import type { IOpenMarketDetailChartToken } from './useOpenMarketDetailChart';

function sendCandlesRequestEarly(token: IOpenMarketDetailChartToken) {
  const source = getMarketDetailTradingViewNativeSource({
    ...token,
    hyperliquidCoin: '',
    marketDataSource: undefined,
  });
  // BTC, ETH, SOL and BNB draw Hyperliquid candles.
  if (source.kind !== 'market') {
    return false;
  }
  const interval = getTradingViewNativeKLineInterval(
    readTradingViewNativeActiveInterval(
      getTradingViewNativeIntervalStorageNamespace(source),
    ),
  );
  return interval
    ? sendTradingViewNativeMarketHistoryRequestEarly({ interval, source })
    : false;
}

/**
 * For the tap that opens a token's Market detail: sends the first request of
 * the chart the page will show, so that it does not wait for the page to
 * mount, and starts the timing of that chart.
 *
 * Call it right before the navigation and do not wait for the response. It has
 * to run in the same task as the tap: the page can mount before the next one.
 */
export function useOpenMarketDetailChart() {
  const [{ mode }] = useMarketDetailChartDisplayModePersistAtom();
  const [{ chartMode }] = useMarketDetailChartModePersistAtom();
  const [devSettings] = useDevSettingsPersistAtom();
  const { store } = useMarketV2ContextData();
  const isEarlyRequestEnabled =
    getDevSettingsMarketChartEarlyRequestEnabled(devSettings);

  return useCallback(
    (token: IOpenMarketDetailChartToken) => {
      const isLineChart = mode === 'simple';
      // TradingView loads its own data in its WebView.
      if (!isLineChart && chartMode === 'tradingView') {
        return;
      }
      const openedAt = Date.now();
      let isRequestedEarly = false;
      // The page can find the asset of such a token before its chart asks for
      // data, and then charts the asset: the early request would be wasted.
      const canChartAsset = canResolveLegacyMarketAsset({
        ...token,
        watchlistItems: store?.get(basicMarketWatchListV2Atom()).data ?? [],
      });
      if (isEarlyRequestEnabled && !canChartAsset) {
        isRequestedEarly = isLineChart
          ? sendTokenSimpleChartRequestEarly(token)
          : sendCandlesRequestEarly(token);
      }
      startMarketDetailChartOpen({
        isRequestedEarly,
        networkId: token.networkId,
        openedAt,
        tokenAddress: token.tokenAddress,
      });
    },
    [chartMode, isEarlyRequestEnabled, mode, store],
  );
}
