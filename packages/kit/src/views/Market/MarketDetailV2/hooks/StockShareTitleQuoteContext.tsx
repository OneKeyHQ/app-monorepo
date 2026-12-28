import { createContext, useContext, useMemo, useRef, useState } from 'react';
import type { PropsWithChildren } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useUSMarketTradingHours } from '@onekeyhq/kit/src/hooks/useUSMarketTradingHours';
import type {
  IMarketStockInfo,
  IMarketStockPublicChartPeriod,
} from '@onekeyhq/shared/types/marketV2';

import { hasStockSimpleChartSessions } from '../components/StockSimpleChart/stockSimpleChartData';
import {
  resolveStockShareTitleQuote,
  resolveStockShareTitleSession,
} from '../utils/stockShareTitleQuote';

import { useStockDetail } from './StockDetailContext';
import { useTokenDetail } from './useTokenDetail';

import type { IStockShareTitleQuote } from '../utils/stockShareTitleQuote';

// The feed closes a bucket a minute.
const TRADE_POLLING_MS = 60 * 1000;
const DAILY_POLLING_MS = 10 * 60 * 1000;

const StockShareTitleQuoteContext = createContext<
  IStockShareTitleQuote | undefined
>(undefined);

function useStockChartPoints({
  stockId,
  period,
  session,
  pollingInterval,
}: {
  // Undefined stops the requests.
  stockId?: string;
  period: IMarketStockPublicChartPeriod;
  // Reloads when the market moves to another session.
  session?: string;
  // Undefined loads the points once.
  pollingInterval?: number;
}) {
  const [failedStockId, setFailedStockId] = useState<string>();
  const latestRequestRef = useRef(0);
  const { result } = usePromiseResult(
    async () => {
      latestRequestRef.current += 1;
      const request = latestRequestRef.current;
      // `usePromiseResult` drops a superseded answer, so its outcome must not
      // stand for the stock on screen either.
      const reportFailure = (failed?: string) => {
        if (request === latestRequestRef.current) setFailedStockId(failed);
      };
      if (!stockId) return undefined;
      try {
        const { points } =
          await backgroundApiProxy.serviceMarketV2.fetchMarketStockChart({
            stockId,
            period,
          });
        reportFailure(undefined);
        return { stockId, points };
      } catch (error) {
        reportFailure(stockId);
        throw error;
      }
    },
    // `session` only triggers a reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [period, session, stockId],
    {
      pollingInterval: stockId ? pollingInterval : undefined,
      runImmediatelyOnPollingIntervalChange: true,
      revalidateOnReconnect: true,
      keepResultIfError: true,
    },
  );
  const points =
    stockId && result?.stockId === stockId ? result.points : undefined;
  return {
    points,
    // Stays set while a retry runs, so the title does not flash its skeleton.
    isFailed: Boolean(stockId) && !points && failedStockId === stockId,
  };
}

/**
 * A US share's title prices. Undefined for any other price. The page passes in
 * its selected token, so the stock detail page and the Trade stock panel show
 * the same figures without reading each other's token.
 */
export function useResolvedStockShareTitleQuote({
  tokenStock,
}: {
  tokenStock?: IMarketStockInfo;
}): IStockShareTitleQuote | undefined {
  const { stockDetail, stockId, priceSource, selectedTokenVariant } =
    useStockDetail();
  const isUSStock =
    Boolean(stockId) && hasStockSimpleChartSessions(stockDetail);
  const isUSShare = isUSStock && priceSource.priceMode === 'share';
  const { tradingHours, now } = useUSMarketTradingHours({ enabled: isUSStock });
  const { isKnown, currentSession } = resolveStockShareTitleSession({
    marketStatus: stockDetail?.marketStatus,
    tradingHours,
  });
  // The status chip's own sources, in its order.
  const isHalted =
    Boolean(
      tokenStock?.isPaused ?? selectedTokenVariant?.tradingHours?.isPaused,
    ) || tradingHours?.activeRow === 'halts';
  // Also loaded, once, under the token price: switching to the share price then
  // shows both prices at once instead of adding the second one a moment later.
  const isExtended = isUSStock && isKnown && currentSession !== 'regular';
  const requestStockId = isExtended ? stockId : undefined;
  const session = currentSession ?? 'closed';
  // The day's own close is added to the daily points soon after the bell.
  const dailyPollingInterval =
    session === 'postMarket' ? TRADE_POLLING_MS : DAILY_POLLING_MS;
  const { points: tradePoints, isFailed: isTradesFailed } = useStockChartPoints(
    {
      stockId: requestStockId,
      // The only window that always ends on the latest trade, overnight included.
      period: '24h',
      session,
      pollingInterval: isUSShare ? TRADE_POLLING_MS : undefined,
    },
  );
  const { points: dailyPoints, isFailed: isDailyFailed } = useStockChartPoints({
    stockId: requestStockId,
    period: '1y',
    session,
    pollingInterval: isUSShare ? dailyPollingInterval : undefined,
  });
  return useMemo(
    () =>
      isUSShare && isKnown
        ? resolveStockShareTitleQuote({
            stockDetail,
            currentSession,
            sessionWindows: tradingHours?.segments,
            isHalted,
            // `now` ticks each minute; a fresher response must not look like
            // the future to it.
            nowSeconds: Math.floor(Math.max(now.getTime(), Date.now()) / 1000),
            tradePoints,
            dailyPoints,
            isTradesFailed,
            isDailyFailed,
          })
        : undefined,
    [
      currentSession,
      dailyPoints,
      isDailyFailed,
      isHalted,
      isKnown,
      isTradesFailed,
      isUSShare,
      now,
      stockDetail,
      tradePoints,
      tradingHours?.segments,
    ],
  );
}

/**
 * Shares one title quote between the price header and the simple chart, so the
 * newest trade is the same figure in both.
 */
export function StockShareTitleQuoteProvider({ children }: PropsWithChildren) {
  const { tokenDetail } = useTokenDetail();
  const quote = useResolvedStockShareTitleQuote({
    tokenStock: tokenDetail?.stock,
  });
  return (
    <StockShareTitleQuoteContext.Provider value={quote}>
      {children}
    </StockShareTitleQuoteContext.Provider>
  );
}

export function useStockShareTitleQuote() {
  return useContext(StockShareTitleQuoteContext);
}
