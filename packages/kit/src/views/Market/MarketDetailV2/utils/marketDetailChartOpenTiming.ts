import { useEffect, useRef } from 'react';

import { getTradingViewNativeMarketTokenKey } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/getTradingViewNativeSource';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { LRUCache } from '@onekeyhq/shared/src/utils/cacheUtils';

type IMarketDetailChartToken = { networkId: string; tokenAddress: string };

// The last token the user tapped, until its chart is on screen or the user
// leaves it or picks another chart.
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
  shownAt,
  ...token
}: IMarketDetailChartToken & {
  chart: 'candles' | 'line';
  isKeptData: boolean;
  shownAt: number;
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
    durationMs: shownAt - openedAt,
    isFirstOpen,
    isKeptData,
    isRequestedEarly,
  });
}

/** The chart this open was timed for will not be the next one on screen. */
export function abandonMarketDetailChartOpen() {
  pendingOpen = undefined;
}

/** For the detail page: leaving it before its chart shows ends the timing. */
export function useMarketDetailChartOpenVisit({
  isFocused,
  networkId,
  tokenAddress,
}: IMarketDetailChartToken & { isFocused: boolean }) {
  const tokenKeyRef = useRef('');
  tokenKeyRef.current = getTradingViewNativeMarketTokenKey({
    networkId,
    tokenAddress,
  });
  useEffect(() => {
    if (!isFocused) {
      return undefined;
    }
    return () => {
      // A page that another token's page replaces leaves after that tap.
      if (pendingOpen?.tokenKey === tokenKeyRef.current) {
        abandonMarketDetailChartOpen();
      }
    };
  }, [isFocused]);
}

export function clearMarketDetailChartOpenTiming() {
  pendingOpen = undefined;
  shownCharts.clear();
}
