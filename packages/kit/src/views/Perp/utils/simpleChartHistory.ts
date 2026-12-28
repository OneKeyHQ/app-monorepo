import { tradingViewNativeHyperliquidGateway } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/hyperliquid/tradingViewNativeHyperliquidGateway';
import { resolveStockSimpleChartMinRefreshMs } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/stockSimpleChartData';
import type { IMobileSimpleChartRange } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/MobileSimpleChart';
import { LRUCache } from '@onekeyhq/shared/src/utils/cacheUtils';

import * as chart from './simpleChart';

export type ISimpleMarketChartHistory = {
  coin: string;
  range: IMobileSimpleChartRange;
  data: ReturnType<typeof chart.getSimpleChartPoints>;
  intervalSeconds: number;
  fetchedAt: number;
  error: boolean;
};
const historyCache = new LRUCache<string, ISimpleMarketChartHistory>({
  max: 20,
});
const pendingHistory = new Map<string, Promise<ISimpleMarketChartHistory>>();

export function getRecentHistory(coin: string, range: IMobileSimpleChartRange) {
  return getFreshHistory(coin, range, undefined, chart.getDisplayTtlMs(range));
}

export function getFreshHistory(
  coin: string,
  range: IMobileSimpleChartRange,
  local?: ISimpleMarketChartHistory,
  maxAgeMs = resolveStockSimpleChartMinRefreshMs({ range }),
) {
  const history = historyCache.get(`${coin}:${range}`) ?? local;
  if (history?.coin !== coin || history.range !== range) return undefined;
  const age = Date.now() - history.fetchedAt;
  return age >= 0 && age < maxAgeMs ? history : undefined;
}

export function fetchHistory(coin: string, range: IMobileSimpleChartRange) {
  const key = `${coin}:${range}`;
  const pending = pendingHistory.get(key);
  if (pending) return pending;

  const now = Math.floor(Date.now() / 1000);
  const { intervalSeconds, ...query } = chart.getSimpleChartRequest(range, now);
  const promise = tradingViewNativeHyperliquidGateway
    .fetchCandles({ coin, environment: 'mainnet', ...query })
    .then(({ points }) => {
      const history = {
        coin,
        range,
        data: chart.getSimpleChartPoints({ points, ...query }),
        intervalSeconds,
        fetchedAt: Date.now(),
        error: false,
      };
      if (history.data.length) historyCache.set(key, history);
      else historyCache.delete(key);
      return history;
    })
    .finally(() => pendingHistory.delete(key));
  pendingHistory.set(key, promise);
  return promise;
}
