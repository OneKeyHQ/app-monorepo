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
    /**
     * Unix seconds: the close, or the quote's own time in regular trading.
     * Missing outside regular hours while the close is not confirmed.
     */
    time?: number;
  };
  /**
   * The newest trade outside regular hours, measured from `main` when that is a
   * confirmed close. Without one it has no move to show.
   */
  latest?: IStockShareTitlePrice & {
    session: IStockShareTradeSession;
    /** Unix seconds. */
    time: number;
    /** The market is trading this session now, so the price is still moving. */
    isCurrent: boolean;
  };
  /** The session the title is in, undefined while the market is closed. */
  currentSession?: IStockShareTradeSession;
  isRegular: boolean;
  isClosed: boolean;
  isHalted: boolean;
  /**
   * `main` is the regular session's own price or last close. False while it is
   * only the quote's last price, which nothing can be measured from.
   */
  isCloseConfirmed: boolean;
  /** The daily closes may still add the move or the time `main` is missing. */
  isMainPending: boolean;
  /** The newest trade has not been read yet, as opposed to not existing. */
  isLatestPending: boolean;
};

// The trade feed's buckets are one minute wide and stamped with their start.
const TRADE_BUCKET_SECONDS = 60;
// The closing print itself can be stamped a moment after the bell.
const CLOSE_TIME_SLACK_SECONDS = 60;

const DAY_SECONDS = 86_400;
const REGULAR_CLOSE_HOUR = 16;
const SHORT_DAY_CLOSE_HOUR = 13;

/** The market's current and upcoming windows, without the past ones. */
export type IStockShareSessionWindows = Pick<
  IUSMarketTradingHours['segments'][number],
  'key' | 'startInstant' | 'endInstant'
>[];

function parseSeconds(value?: string): number | undefined {
  const time = Date.parse(value ?? '');
  return Number.isNaN(time) ? undefined : Math.floor(time / 1000);
}

/** Unix seconds of a month's nth Sunday, at the given UTC hour. */
function nthSunday(year: number, month: number, nth: number, hour: number) {
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const day = 1 + ((7 - firstWeekday) % 7) + 7 * (nth - 1);
  return Date.UTC(year, month, day, hour) / 1000;
}

/** New York's calendar day and hour, daylight saving time included. */
function getNewYorkClock(time: number): { day: number; hour: number } {
  const year = new Date(time * 1000).getUTCFullYear();
  const isDaylightSaving =
    time >= nthSunday(year, 2, 2, 7) && time < nthSunday(year, 10, 1, 6);
  const local = time - (isDaylightSaving ? 4 : 5) * 3600;
  return {
    day: Math.floor(local / DAY_SECONDS),
    hour: (local % DAY_SECONDS) / 3600,
  };
}

/**
 * The latest regular close the schedule still lists. It drops past windows, so
 * this is often unknown once post-market is over.
 */
function getScheduledClose(
  windows: IStockShareSessionWindows | undefined,
  nowSeconds: number,
): number | undefined {
  const closes = (windows ?? [])
    .map(({ key, startInstant, endInstant }) => {
      if (key === 'regular') return endInstant / 1000;
      return key === 'postMarket' ? startInstant / 1000 : undefined;
    })
    .filter((time): time is number => time !== undefined && time <= nowSeconds);
  return closes.length ? Math.max(...closes) : undefined;
}

/** Whether a quote is stamped on the closing bell, or a moment after it. */
function isClosingBell(time: number, scheduledClose?: number): boolean {
  if (scheduledClose !== undefined) {
    return (
      time >= scheduledClose &&
      time <= scheduledClose + CLOSE_TIME_SLACK_SECONDS
    );
  }
  const { hour } = getNewYorkClock(time);
  const slackHours = CLOSE_TIME_SLACK_SECONDS / 3600;
  return [REGULAR_CLOSE_HOUR, SHORT_DAY_CLOSE_HOUR].some(
    (closeHour) => hour >= closeHour && hour <= closeHour + slackHours,
  );
}

/**
 * Whether the daily feed still ends before the session that closed last. The
 * feed can take a while to add it, and the schedule may no longer list it, but
 * a quote from the bell or from post-market proves its day has closed too. So
 * does a regular trade made after that close, at any hour since.
 */
function isDailyCloseStale({
  closeTime,
  lastRegularTradeTime,
  quoteTime,
  scheduledClose,
}: {
  closeTime: number;
  lastRegularTradeTime?: number;
  quoteTime?: number;
  scheduledClose?: number;
}): boolean {
  if (
    scheduledClose !== undefined &&
    closeTime < scheduledClose - CLOSE_TIME_SLACK_SECONDS
  ) {
    return true;
  }
  if (
    lastRegularTradeTime !== undefined &&
    lastRegularTradeTime > closeTime + CLOSE_TIME_SLACK_SECONDS
  ) {
    return true;
  }
  if (quoteTime === undefined) {
    return false;
  }
  const { day, hour } = getNewYorkClock(quoteTime);
  return (
    (hour >= REGULAR_CLOSE_HOUR || isClosingBell(quoteTime, scheduledClose)) &&
    hour <= 20 &&
    day > getNewYorkClock(closeTime).day
  );
}

/**
 * Whether a quote traded in pre-market reports a later close than the daily
 * feed. From then on its previous close is the session that closed last, so a
 * feed that still ends a day earlier disagrees with it. The schedule no longer
 * lists that close by pre-market, which leaves the price as the only evidence.
 * Any difference counts: a small one could as well be a small move on the day
 * the feed is missing, and the two cannot be told apart.
 */
function isDailyCloseBehindQuote({
  closePrice,
  previousClose,
}: {
  closePrice: number;
  previousClose?: number;
}): boolean {
  return (
    previousClose !== undefined && !new BigNumber(closePrice).eq(previousClose)
  );
}

/** Whether a quote from outside regular hours is a trade made since the close. */
function isQuoteSinceClose({
  closeTime,
  isAtClosePrice,
  isPreMarket,
  quoteTime,
  scheduledClose,
}: {
  closeTime?: number;
  isAtClosePrice: boolean;
  isPreMarket: boolean;
  quoteTime?: number;
  scheduledClose?: number;
}): boolean {
  if (quoteTime === undefined) {
    // An undated quote is only the close when the daily feed says so.
    return isPreMarket || !isAtClosePrice;
  }
  if (closeTime === undefined) {
    return !isClosingBell(quoteTime, scheduledClose);
  }
  const slack = isAtClosePrice ? CLOSE_TIME_SLACK_SECONDS : 0;
  return quoteTime > closeTime + slack;
}

/** The session a quote from outside regular hours was made in. */
function getQuoteSession(
  time: number,
  windows: IStockShareSessionWindows | undefined,
): IStockShareTradeSession {
  const listed = windows?.find(
    ({ startInstant, endInstant }) =>
      startInstant <= time * 1000 && time * 1000 < endInstant,
  );
  if (listed && listed.key !== 'regular') {
    return listed.key;
  }
  const { hour } = getNewYorkClock(time);
  if (hour < 4 || hour >= 21) return 'overnight';
  return hour < 9.5 ? 'preMarket' : 'postMarket';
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
  isWanted: (time: number, point: IMarketStockPublicChartPoint) => boolean,
  skip = 0,
) {
  const valid = (points ?? [])
    .map((point) => ({ point, time: Number(point.t) }))
    .filter(
      ({ point, time }) =>
        Number.isFinite(time) && isPositive(point.c) && isWanted(time, point),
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
  sessionWindows,
  isHalted,
  nowSeconds,
  tradePoints,
  dailyPoints,
  isTradesFailed = false,
  isDailyFailed = false,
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
  /** Undefined without a schedule. */
  sessionWindows?: IStockShareSessionWindows;
  isHalted: boolean;
  nowSeconds: number;
  /** The rolling day's buckets; undefined until they load. */
  tradePoints?: IMarketStockPublicChartPoint[];
  /** Daily buckets, stamped with each session's close. */
  dailyPoints?: IMarketStockPublicChartPoint[];
  /** The request failed and has no earlier points to fall back on. */
  isTradesFailed?: boolean;
  isDailyFailed?: boolean;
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
  const state = { currentSession, isClosed: !currentSession, isHalted };
  if (currentSession === 'regular') {
    return {
      main: quote,
      isRegular: true,
      isCloseConfirmed: true,
      isMainPending: false,
      ...state,
      isLatestPending: false,
    };
  }

  const isPastClose = (time: number) => time <= nowSeconds;
  const newestClose = lastValidPoint(dailyPoints, isPastClose);
  const scheduledClose = getScheduledClose(sessionWindows, nowSeconds);
  // The start of the newest regular bucket of a session that has ended. A
  // close or a quote from before it was overtaken by that session, so neither
  // is the last close. A session still trading proves nothing yet: its buckets
  // can arrive before the session this title was given catches up.
  const nowClock = getNewYorkClock(nowSeconds);
  const lastTradeAfterRegular = lastValidPoint(
    tradePoints,
    (time, point) => time <= nowSeconds && point.session !== 'regular',
  )?.time;
  const lastRegularTradeTime = lastValidPoint(tradePoints, (time, point) => {
    if (time > nowSeconds || point.session !== 'regular') {
      return false;
    }
    return (
      nowClock.day > getNewYorkClock(time).day ||
      nowClock.hour >= REGULAR_CLOSE_HOUR ||
      // Other sessions only trade again once regular hours are over, which
      // also covers a short day.
      (lastTradeAfterRegular !== undefined && lastTradeAfterRegular > time)
    );
  })?.time;
  const isPreMarket = currentSession === 'preMarket';
  // Traded in this pre-market, after the feed's newest close. An older quote
  // says nothing about the last close: its previous close is from the day
  // before it, whether or not the daily feed is there to show that.
  const isPreMarketQuote =
    isPreMarket &&
    quote.time !== undefined &&
    getNewYorkClock(quote.time).day === getNewYorkClock(nowSeconds).day &&
    (newestClose === undefined || quote.time > newestClose.time) &&
    getQuoteSession(quote.time, sessionWindows) === 'preMarket';
  // From pre-market on, the quote's previous close is the session that closed
  // last, whatever the daily feed has caught up to.
  const quotePreviousClose = isPreMarketQuote
    ? getMarketStockPreviousClose(stockDetail)
    : undefined;
  const lastClose =
    newestClose &&
    !isDailyCloseStale({
      closeTime: newestClose.time,
      lastRegularTradeTime,
      quoteTime: quote.time,
      scheduledClose,
    }) &&
    !isDailyCloseBehindQuote({
      closePrice: Number(newestClose.point.c),
      previousClose: quotePreviousClose,
    })
      ? newestClose
      : undefined;
  const closeBefore = lastClose
    ? lastValidPoint(dailyPoints, isPastClose, 1)
    : undefined;
  const isAtLastClose =
    lastClose !== undefined &&
    new BigNumber(quote.price).eq(String(lastClose.point.c));
  const isQuoteLive = isQuoteSinceClose({
    closeTime: lastClose?.time,
    isAtClosePrice: isAtLastClose,
    isPreMarket,
    quoteTime: quote.time,
    scheduledClose,
  });
  // A delayed quote can still carry a price from before the bell: older than
  // the close, or than regular trading the day's feed still holds.
  const isQuoteOutdated =
    quote.time !== undefined &&
    ((lastClose !== undefined && quote.time < lastClose.time) ||
      (lastRegularTradeTime !== undefined &&
        quote.time + CLOSE_TIME_SLACK_SECONDS < lastRegularTradeTime));

  const isQuoteTheClose = !isQuoteLive && !isQuoteOutdated;
  // Only a pre-market quote is sure to report the last close as its previous
  // one: earlier it can still be the close of the day before.
  const closePrice = isQuoteTheClose
    ? quote.price
    : (quotePreviousClose ?? lastClose?.point.c);
  const isCloseConfirmed = closePrice !== undefined;
  let main: IStockShareTitleQuote['main'];
  if (closePrice === undefined) {
    // Not known to be the close, so it is not dated as one, and no trade can
    // be measured against it.
    main = { ...quote, time: undefined };
  } else if (isQuoteTheClose) {
    main = { ...quote, time: lastClose?.time ?? quote.time };
  } else {
    main = {
      price: String(closePrice),
      time: lastClose?.time,
      ...measureFrom(String(closePrice), closeBefore?.point.c),
    };
  }

  const isDailyPending = dailyPoints === undefined && !isDailyFailed;
  const closeTime = main.time;
  // Without a close, the quote itself is the price shown: only a trade made
  // after it is newer.
  const tradesFrom = isCloseConfirmed ? closeTime : quote.time;
  const lastTrade =
    isCloseConfirmed || tradesFrom !== undefined
      ? lastValidPoint(
          tradePoints,
          (time) =>
            time <= nowSeconds &&
            (tradesFrom === undefined || time >= tradesFrom),
        )
      : undefined;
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
  if (isCloseConfirmed && isQuoteLive && quote.time !== undefined) {
    candidates.push({
      price: quote.price,
      time: quote.time,
      // A new session can open on a quote from any of the ones before it.
      session: getQuoteSession(quote.time, sessionWindows),
    });
  }
  const newest = candidates.toSorted((a, b) => a.time - b.time).at(-1);
  return {
    main,
    latest: newest
      ? {
          ...newest,
          ...(isCloseConfirmed
            ? measureFrom(newest.price, main.price)
            : undefined),
          isCurrent: !isHalted && newest.session === currentSession,
        }
      : undefined,
    isRegular: false,
    isCloseConfirmed,
    isMainPending:
      isDailyPending &&
      (main.time === undefined ||
        (main.priceChangeValue === undefined &&
          main.priceChangePercent === undefined)),
    ...state,
    isLatestPending:
      !newest &&
      ((tradePoints === undefined && !isTradesFailed) ||
        // The daily closes may yet confirm one for a trade to be told from.
        (!isCloseConfirmed && isDailyPending)),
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
