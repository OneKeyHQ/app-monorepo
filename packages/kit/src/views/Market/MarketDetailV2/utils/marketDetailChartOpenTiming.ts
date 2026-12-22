import { getTradingViewNativeMarketTokenKey } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/getTradingViewNativeSource';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { LRUCache } from '@onekeyhq/shared/src/utils/cacheUtils';

type IMarketDetailChartToken = { networkId: string; tokenAddress: string };

// The last token the user tapped, until its chart is on screen.
let pendingOpen:
  | { isRequestedEarly: boolean; openedAt: number; tokenKey: string }
  | undefined;
const shownCharts = new LRUCache<string, true>({ max: 200 });

export function startMarketDetailChartOpen({
  isRequestedEarly,
  openedAt,
  ...token
}: IMarketDetailChartToken & { isRequestedEarly: boolean; openedAt: number }) {
  pendingOpen = {
    isRequestedEarly,
    openedAt,
    tokenKey: getTradingViewNativeMarketTokenKey(token),
  };
}

export function finishMarketDetailChartOpen({
  chart,
  isKeptData,
  ...token
}: IMarketDetailChartToken & {
  chart: 'candles' | 'line';
  isKeptData: boolean;
}) {
  const tokenKey = getTradingViewNativeMarketTokenKey(token);
  if (pendingOpen?.tokenKey !== tokenKey) {
    return;
  }
  const { isRequestedEarly, openedAt } = pendingOpen;
  pendingOpen = undefined;
  const chartKey = `${chart}:${tokenKey}`;
  const isFirstOpen = !shownCharts.has(chartKey);
  shownCharts.set(chartKey, true);
  defaultLogger.market.chart.detailChartShown({
    chart,
    durationMs: Date.now() - openedAt,
    isFirstOpen,
    isKeptData,
    isRequestedEarly,
  });
}

export function clearMarketDetailChartOpenTiming() {
  pendingOpen = undefined;
  shownCharts.clear();
}
