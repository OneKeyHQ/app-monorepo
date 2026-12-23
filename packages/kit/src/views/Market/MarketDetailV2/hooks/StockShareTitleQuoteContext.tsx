import { createContext, useContext, useMemo } from 'react';
import type { PropsWithChildren } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import { useUSMarketTradingHours } from '@onekeyhq/kit/src/hooks/useUSMarketTradingHours';
import type { IMarketStockPublicChartPeriod } from '@onekeyhq/shared/types/marketV2';

import { hasStockSimpleChartSessions } from '../components/StockSimpleChart/stockSimpleChartData';
import {
  resolveStockShareTitleQuote,
  resolveStockShareTitleSession,
} from '../utils/stockShareTitleQuote';

import { useStockDetail } from './StockDetailContext';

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
  const { result } = usePromiseResult(
    async () => {
      if (!stockId) return undefined;
      const { points } =
        await backgroundApiProxy.serviceMarketV2.fetchMarketStockChart({
          stockId,
          period,
        });
      return { stockId, points };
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
  return stockId && result?.stockId === stockId ? result.points : undefined;
}

/**
 * A US share's title prices, read by the price header and the simple chart so
 * the newest trade is the same figure in both. Undefined for any other price.
 */
export function StockShareTitleQuoteProvider({ children }: PropsWithChildren) {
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
  const isHalted =
    Boolean(selectedTokenVariant?.tradingHours?.isPaused) ||
    tradingHours?.activeRow === 'halts';
  // Also loaded, once, under the token price: switching to the share price then
  // shows both prices at once instead of adding the second one a moment later.
  const isExtended = isUSStock && isKnown && currentSession !== 'regular';
  const requestStockId = isExtended ? stockId : undefined;
  const session = currentSession ?? 'closed';
  const tradePoints = useStockChartPoints({
    stockId: requestStockId,
    // The only window that always ends on the latest trade, overnight included.
    period: '24h',
    session,
    pollingInterval: isUSShare ? TRADE_POLLING_MS : undefined,
  });
  const dailyPoints = useStockChartPoints({
    stockId: requestStockId,
    period: '1y',
    session,
    pollingInterval: isUSShare ? DAILY_POLLING_MS : undefined,
  });
  const quote = useMemo(
    () =>
      isUSShare && isKnown
        ? resolveStockShareTitleQuote({
            stockDetail,
            currentSession,
            isHalted,
            // `now` ticks each minute; a fresher response must not look like
            // the future to it.
            nowSeconds: Math.floor(Math.max(now.getTime(), Date.now()) / 1000),
            tradePoints,
            dailyPoints,
          })
        : undefined,
    [
      currentSession,
      dailyPoints,
      isHalted,
      isKnown,
      isUSShare,
      now,
      stockDetail,
      tradePoints,
    ],
  );
  return (
    <StockShareTitleQuoteContext.Provider value={quote}>
      {children}
    </StockShareTitleQuoteContext.Provider>
  );
}

export function useStockShareTitleQuote() {
  return useContext(StockShareTitleQuoteContext);
}
