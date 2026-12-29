import { useCallback } from 'react';

import { sendTradingViewNativeMarketHistoryRequestEarly } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/market/marketDataProvider';
import { getTradingViewNativeKLineInterval } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervals';
import {
  getTradingViewNativeIntervalStorageNamespace,
  readTradingViewNativeActiveInterval,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage';
import { clearMarketKLineEarlyRequest } from '@onekeyhq/kit/src/components/TradingView/utils/marketKLineRequest';
import {
  getDevSettingsMarketChartEarlyRequestEnabled,
  useDevSettingsPersistAtom,
  useMarketDetailChartDisplayModePersistAtom,
  useMarketDetailChartModePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { sendTokenSimpleChartRequestEarly } from '../components/StockSimpleChart/stockSimpleChartData';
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
  const isEarlyRequestEnabled =
    getDevSettingsMarketChartEarlyRequestEnabled(devSettings);

  return useCallback(
    (token: IOpenMarketDetailChartToken) => {
      const isLineChart = mode === 'simple';
      // TradingView loads its own data in its WebView.
      if (!isLineChart && chartMode === 'tradingView') {
        return;
      }
      let isRequestedEarly = false;
      // The page looks up the asset of a native token opened without a list
      // category, and then charts the asset (see `useLegacyMarketAsset`). It
      // does the same for favorites without an asset ID, but the lookup only
      // starts with the page, so their chart normally asks for data first and
      // uses the early request.
      const canChartAsset = token.isNative && !token.marketTokenCategory;
      if (!isEarlyRequestEnabled) {
        // Nor may the chart use a request sent before the switch.
        clearMarketKLineEarlyRequest();
      } else if (!canChartAsset && !token.isPageReused) {
        // A reused page can show another range than the one a new page opens
        // with, and its mounted chart asks for data almost at once.
        isRequestedEarly = isLineChart
          ? sendTokenSimpleChartRequestEarly(token)
          : sendCandlesRequestEarly(token);
      }
      startMarketDetailChartOpen({
        isRequestedEarly,
        networkId: token.networkId,
        openedAt: token.openedAt,
        tokenAddress: token.tokenAddress,
      });
    },
    [chartMode, isEarlyRequestEnabled, mode],
  );
}
