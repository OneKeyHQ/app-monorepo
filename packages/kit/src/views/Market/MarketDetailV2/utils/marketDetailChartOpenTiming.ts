import { useCallback, useEffect, useState } from 'react';

import { getTradingViewNativeMarketRequestTokenKey } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/getTradingViewNativeSource';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { LRUCache } from '@onekeyhq/shared/src/utils/cacheUtils';

type IMarketDetailChartToken = { networkId: string; tokenAddress: string };

export type IMarketDetailShownChart = {
  chart: 'candles' | 'line';
  isKeptData: boolean;
  shownAt: number;
};

// The last token the user tapped, until its chart is on screen or the user
// leaves it or picks another chart.
let pendingOpen:
  | {
      isRequestedEarly: boolean;
      openedAt: number;
      // The page the tap opened, once it has the focus.
      page?: object;
      tokenKey: string;
    }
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
    tokenKey: getTradingViewNativeMarketRequestTokenKey(token),
  };
}

/** The chart this open was timed for will not be the next one on screen. */
export function abandonMarketDetailChartOpen() {
  pendingOpen = undefined;
}

/**
 * For the detail page: takes over the timing of the tap that opened it, until
 * the user leaves. Returns the handler for the page's chart, which by then can
 * be that of the token's asset. A page reused for a token whose line is already
 * loaded draws no new first frame, so that open is not timed.
 */
export function useMarketDetailChartOpenVisit({
  isFocused,
  networkId,
  tokenAddress,
}: IMarketDetailChartToken & { isFocused: boolean }) {
  const tokenKey = getTradingViewNativeMarketRequestTokenKey({
    networkId,
    tokenAddress,
  });
  const [page] = useState(() => ({}));
  useEffect(() => {
    const open = pendingOpen;
    if (!isFocused || !open || open.page) {
      return undefined;
    }
    if (open.tokenKey !== tokenKey) {
      abandonMarketDetailChartOpen();
      return undefined;
    }
    open.page = page;
    return () => {
      // A newer tap can already have replaced it, on the same token too.
      if (pendingOpen === open) {
        abandonMarketDetailChartOpen();
      }
    };
  }, [isFocused, page, tokenKey]);

  return useCallback(
    ({ chart, isKeptData, shownAt }: IMarketDetailShownChart) => {
      // A late report of the page's previous token does not end the new timing.
      const open =
        pendingOpen?.page === page && pendingOpen.tokenKey === tokenKey
          ? pendingOpen
          : undefined;
      // Without a tap to time, it still makes the next open a repeated one.
      const chartKey = `${chart}:${tokenKey}`;
      const isFirstOpen = !shownCharts.has(chartKey);
      shownCharts.set(chartKey, true);
      if (!open) {
        return;
      }
      const { isRequestedEarly, openedAt } = open;
      pendingOpen = undefined;
      defaultLogger.market.chart.detailChartShown({
        chart,
        durationMs: shownAt - openedAt,
        isFirstOpen,
        isKeptData,
        isRequestedEarly,
      });
    },
    [page, tokenKey],
  );
}

export function clearMarketDetailChartOpenTiming() {
  pendingOpen = undefined;
  shownCharts.clear();
}
