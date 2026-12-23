import BigNumber from 'bignumber.js';

import { usMarketSessionKeyFromBackendSession } from '@onekeyhq/shared/src/utils/tradingHoursUtils';
import type {
  EUSMarketSessionKey,
  IUSMarketTradingHours,
} from '@onekeyhq/shared/src/utils/tradingHoursUtils';
import type {
  IMarketStockPublicChartPoint,
  IMarketStockPublicDetail,
} from '@onekeyhq/shared/types/marketV2';
import type { IFetchUSMarketStatusResult } from '@onekeyhq/shared/types/swap/types';

import { getMarketStockPreviousClose } from './marketStockPreviousClose';

export type IStockShareTradeSession = `${EUSMarketSessionKey}`;

export type IStockShareTitlePrice = {
  price: string;
  priceChangeValue?: string;
  priceChangePercent?: string;
};

export type IStockShareTitleQuote = {
  /**
   * The regular session's price: live while it trades, its last close at any
   * other time.
   */
  main: IStockShareTitlePrice & {
    /** Unix seconds: the close, or the quote's own time in regular trading. */
    time?: number;
  };
  /** The newest trade outside regular hours, measured from `main`. */
  latest?: IStockShareTitlePrice & {
    session: IStockShareTradeSession;
    /** Unix seconds. */
    time: number;
    /** The market is trading this session now, so the price is still moving. */
    isCurrent: boolean;
  };
  isRegular: boolean;
  isClosed: boolean;
  isHalted: boolean;
  /** The newest trade has not been read yet, as opposed to not existing. */
  isLatestPending: boolean;
};

// The trade feed's buckets are one minute wide and stamped with their start.
const TRADE_BUCKET_SECONDS = 60;
// A quote resting at the close can carry a stray fraction of a second.
const CLOSE_TIME_SLACK_SECONDS = 60;

function parseSeconds(value?: string): number | undefined {
  const time = Date.parse(value ?? '');
  return Number.isNaN(time) ? undefined : Math.floor(time / 1000);
}

// Post-market buckets are the only ones the feed leaves untagged.
function toTradeSession(session?: string): IStockShareTradeSession {
  return session === 'overnight' ||
    session === 'preMarket' ||
    session === 'regular'
    ? session
    : 'postMarket';
}

function isPositive(value: unknown): boolean {
  const number = Number(value);
  return Number.isFinite(number) && number > 0;
}

function measureFrom(
  price: string,
  base: string | number | undefined,
): Omit<IStockShareTitlePrice, 'price'> | undefined {
  if (!isPositive(base)) {
    return undefined;
  }
  const difference = new BigNumber(price).minus(String(base));
  return {
    priceChangeValue: difference.toFixed(),
    priceChangePercent: difference
      .dividedBy(String(base))
      .multipliedBy(100)
      .toFixed(),
  };
}

function lastValidPoint(
  points: IMarketStockPublicChartPoint[] | undefined,
  isWanted: (time: number) => boolean,
  skip = 0,
) {
  const valid = (points ?? [])
    .map((point) => ({ point, time: Number(point.t) }))
    .filter(
      ({ point, time }) =>
        Number.isFinite(time) && isPositive(point.c) && isWanted(time),
    )
    .toSorted((a, b) => a.time - b.time);
  return valid.at(-1 - skip);
}

/**
 * Splits a US share's price into the last regular close and the newest trade.
 *
 * The quote endpoint reports one price whose meaning depends on the hour: live
 * in regular and pre-market trading, resting at the close overnight. Its
 * timestamp says which one it is, so nothing here assumes a session implies
 * one or the other. Overnight and post-market trades come from the chart feed.
 */
export function resolveStockShareTitleQuote({
  stockDetail,
  currentSession,
  isHalted,
  nowSeconds,
  tradePoints,
  dailyPoints,
}: {
  stockDetail:
    | Pick<
        IMarketStockPublicDetail,
        | 'price'
        | 'priceUpdatedAt'
        | 'previousClose'
        | 'priceChange24hValue'
        | 'priceChange24hPercent'
      >
    | null
    | undefined;
  /** Undefined while the market is closed. */
  currentSession?: IStockShareTradeSession;
  isHalted: boolean;
  nowSeconds: number;
  /** The rolling day's buckets; undefined until they load. */
  tradePoints?: IMarketStockPublicChartPoint[];
  /** Daily buckets, stamped with each session's close. */
  dailyPoints?: IMarketStockPublicChartPoint[];
}): IStockShareTitleQuote | undefined {
  if (!stockDetail?.price || !isPositive(stockDetail.price)) {
    return undefined;
  }
  const quote = {
    price: stockDetail.price,
    priceChangeValue: stockDetail.priceChange24hValue,
    priceChangePercent: stockDetail.priceChange24hPercent,
    time: parseSeconds(stockDetail.priceUpdatedAt),
  };
  const state = { isClosed: !currentSession, isHalted };
  if (currentSession === 'regular') {
    return {
      main: quote,
      isRegular: true,
      ...state,
      isLatestPending: false,
    };
  }

  const isPastClose = (time: number) => time <= nowSeconds;
  const lastClose = lastValidPoint(dailyPoints, isPastClose);
  const closeBefore = lastValidPoint(dailyPoints, isPastClose, 1);
  // Without the daily closes only pre-market is known to move the quote.
  const isQuoteLive =
    lastClose && quote.time !== undefined
      ? quote.time > lastClose.time + CLOSE_TIME_SLACK_SECONDS
      : currentSession === 'preMarket';

  let main: IStockShareTitleQuote['main'] = {
    ...quote,
    time: lastClose?.time ?? quote.time,
  };
  if (isQuoteLive) {
    // The previous close is the last one until a new session closes, so it
    // cannot stand for today's close once post-market has begun.
    const previousClose =
      currentSession === 'preMarket' || currentSession === 'overnight'
        ? getMarketStockPreviousClose(stockDetail)
        : undefined;
    const price = previousClose ?? lastClose?.point.c;
    if (price !== undefined) {
      const closePrice = String(price);
      main = {
        price: closePrice,
        time: lastClose?.time,
        ...measureFrom(closePrice, closeBefore?.point.c),
      };
    }
  }

  const closeTime = main.time;
  const lastTrade = lastValidPoint(
    tradePoints,
    (time) =>
      time <= nowSeconds && (closeTime === undefined || time >= closeTime),
  );
  const tradeSession = lastTrade
    ? toTradeSession(lastTrade.point.session)
    : undefined;
  const candidates: {
    price: string;
    time: number;
    session: IStockShareTradeSession;
  }[] = [];
  if (lastTrade && tradeSession && tradeSession !== 'regular') {
    candidates.push({
      price: String(lastTrade.point.c),
      time: Math.min(lastTrade.time + TRADE_BUCKET_SECONDS, nowSeconds),
      session: tradeSession,
    });
  }
  if (isQuoteLive && quote.time !== undefined && main.price !== quote.price) {
    candidates.push({
      price: quote.price,
      time: quote.time,
      session: currentSession ?? 'postMarket',
    });
  }
  const newest = candidates.toSorted((a, b) => a.time - b.time).at(-1);
  return {
    main,
    latest: newest
      ? {
          ...newest,
          ...measureFrom(newest.price, main.price),
          isCurrent: !isHalted && newest.session === currentSession,
        }
      : undefined,
    isRegular: false,
    ...state,
    isLatestPending: !newest && tradePoints === undefined,
  };
}

/**
 * The session the US market is in, undefined while it is closed. The status
 * chip reads the same schedule first, so the title cannot name another one.
 */
export function resolveStockShareTitleSession({
  marketStatus,
  tradingHours,
}: {
  marketStatus?: IMarketStockPublicDetail['marketStatus'];
  tradingHours?: Pick<IUSMarketTradingHours, 'currentSessionKey'>;
}): { isKnown: boolean; currentSession?: IStockShareTradeSession } {
  if (!marketStatus) {
    return { isKnown: false };
  }
  if (!marketStatus.isOpen) {
    return { isKnown: true };
  }
  if (tradingHours) {
    return { isKnown: true, currentSession: tradingHours.currentSessionKey };
  }
  const currentSession = usMarketSessionKeyFromBackendSession(
    marketStatus.session as IFetchUSMarketStatusResult['session'],
  );
  return {
    isKnown: Boolean(currentSession) || marketStatus.session === 'CLOSED',
    currentSession,
  };
}
