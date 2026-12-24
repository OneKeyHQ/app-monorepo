import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { fetchMarketAssetKLineData } from '@onekeyhq/kit/src/components/TradingView/utils/fetchMarketAssetKLineData';
import {
  fetchMarketTokenKLine,
  sendMarketKLineRequestEarly,
} from '@onekeyhq/kit/src/components/TradingView/utils/marketKLineRequest';
import {
  fillMarketKLineGaps,
  getMarketApiKLineIntervalSeconds,
} from '@onekeyhq/shared/src/utils/marketKLineUtils';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type {
  IMarketStockPublicChartPeriod,
  IMarketStockPublicChartSession,
  IMarketStockTradingHours,
} from '@onekeyhq/shared/types/marketV2';

import { getMarketStockPreviousClose } from '../../utils/marketStockPreviousClose';

import {
  buildStockSimpleChartSeriesCacheKey,
  getFreshStockSimpleChartSeries,
  stockSimpleChartSeriesCache,
} from './stockSimpleChartSeriesCache';
import { attachStockSimpleChartSessionPoints } from './stockSimpleChartSessions';

export type IStockSimpleChartRange =
  | '1H'
  | '1D'
  | '1W'
  | '1M'
  | '1Y'
  | '5Y'
  | 'All';

// A slice of the latest trading day. Only the share quote has sessions; a
// tokenized share trades around the clock.
export type IStockSimpleChartSession = IMarketStockPublicChartSession;

export const STOCK_SIMPLE_CHART_SESSIONS = [
  'overnight',
  'preMarket',
  'regular',
  'postMarket',
  'fullHours',
] as const satisfies readonly IStockSimpleChartSession[];

type IStockSimpleChartSessionWindow = {
  start: number;
  end: number;
  spansPreviousDay: boolean;
};

export function getStockSimpleChartSessionWindow(
  tradingHours: IMarketStockTradingHours | undefined,
  session: IStockSimpleChartSession,
): IStockSimpleChartSessionWindow | undefined {
  const sessions = tradingHours?.sessions.filter(
    ({ start, end }) => start > 0 && end > start,
  );
  const overnight = sessions?.find(({ key }) => key === 'overnight');
  const allSessions = session === 'fullHours';
  const endWindow = sessions?.find(
    ({ key }) => key === (allSessions ? 'postMarket' : session),
  );
  const startWindow = allSessions
    ? (overnight ?? sessions?.find(({ key }) => key === 'preMarket'))
    : endWindow;
  if (!startWindow || !endWindow) {
    return undefined;
  }
  // The config can already show the next occurrence of an ended session.
  // These instants always provide the display hours, but can fall on
  // different trading days even when the menu row describes one.
  return {
    start: startWindow.start,
    end: endWindow.end,
    spansPreviousDay: allSessions && Boolean(overnight),
  };
}

type IStockSimpleChartActiveSessionWindow = { start?: number; end: number };

export function getStockSimpleChartActiveSessionWindow({
  nowSeconds,
  session,
  tradingHours,
}: {
  nowSeconds: number;
  session?: IStockSimpleChartSession;
  tradingHours?: IMarketStockTradingHours;
}): IStockSimpleChartActiveSessionWindow | undefined {
  if (!session || !tradingHours || tradingHours.validUntil <= nowSeconds) {
    return undefined;
  }
  const window = getStockSimpleChartSessionWindow(tradingHours, session);
  if (!window || nowSeconds >= window.end) return undefined;
  if (window.start <= nowSeconds) return window;
  if (
    session !== 'fullHours' ||
    !window.spansPreviousDay ||
    window.start < window.end
  ) {
    return undefined;
  }

  // Once overnight ends, the schedule advances that row to the next day.
  // Link the remaining daytime windows to this close without borrowing that
  // next opening as a freshness bound for the current chart.
  const postMarket = getStockSimpleChartSessionWindow(
    tradingHours,
    'postMarket',
  );
  if (!postMarket) return undefined;
  let daytimeStart = postMarket.start;
  for (const key of ['regular', 'preMarket'] as const) {
    const previous = getStockSimpleChartSessionWindow(tradingHours, key);
    if (previous?.end === daytimeStart) {
      daytimeStart = previous.start;
    }
  }
  return daytimeStart <= nowSeconds ? { end: window.end } : undefined;
}

/**
 * What the range toolbar has picked. A session and a range are one exclusive
 * choice: picking a range clears the session. While a session is picked the
 * range stays at `1D`, the window a session is a slice of, which is also what
 * the token price mode falls back to since it has no sessions.
 */
export type IStockSimpleChartSelection = {
  range: IStockSimpleChartRange;
  session?: IStockSimpleChartSession;
  // The session last drawn. It outlives a range pick so the capsule keeps
  // naming it and can return to it.
  lastSession: IStockSimpleChartSession;
  // Optional token identity + provenance so switching token variants or DEX
  // tokens never leaks a prior token's auto-fallback selection.
  tokenScopeKey?: string;
  isAutoFallback?: boolean;
};

export const STOCK_SIMPLE_CHART_DEFAULT_SELECTION: IStockSimpleChartSelection =
  { range: '1D', session: 'fullHours', lastSession: 'fullHours' };

// A token, or a listing without sessions, opens on its trading-day 1D, as
// before sessions.
export const STOCK_SIMPLE_CHART_TRADING_DAY_SELECTION: IStockSimpleChartSelection =
  { range: '1D', lastSession: 'fullHours' };

const STOCK_SIMPLE_CHART_OVERNIGHT_SELECTION: IStockSimpleChartSelection = {
  range: '1D',
  session: 'overnight',
  lastSession: 'overnight',
};

export function resolveStockSimpleChartDefaultSelection({
  marketSession,
}: {
  marketSession?: string;
}): IStockSimpleChartSelection {
  return marketSession === 'OVERNIGHT'
    ? STOCK_SIMPLE_CHART_OVERNIGHT_SELECTION
    : STOCK_SIMPLE_CHART_DEFAULT_SELECTION;
}

export const TOKEN_SIMPLE_CHART_RANGES = [
  '1H',
  '1D',
  '1W',
  '1M',
  '1Y',
  'All',
] as const satisfies readonly IStockSimpleChartRange[];

// The share chart's longest period (`all`) serves five years, so it is
// labelled for what it draws rather than as the full history. It has no 1H:
// the sessions cover the close-up view, and outside trading hours the last
// hour is only the quiet end of post-market.
export const STOCK_SHARE_SIMPLE_CHART_RANGES = [
  '1D',
  '1W',
  '1M',
  '1Y',
  '5Y',
] as const satisfies readonly IStockSimpleChartRange[];

// A listing without session data (any non-US market so far) keeps the share
// chart as it was before sessions: its own 1H and the latest trading day as
// 1D, measured from the previous close.
export const STOCK_SHARE_TRADING_DAY_SIMPLE_CHART_RANGES = [
  '1H',
  '1D',
  '1W',
  '1M',
  '1Y',
  '5Y',
] as const satisfies readonly IStockSimpleChartRange[];

/**
 * Whether the listing's share chart offers trading sessions. Only US listings
 * have session data; the quote's market status follows the US market for every
 * listing, so a Hong Kong share would otherwise switch with US sessions. A
 * listing whose market is unknown gets none rather than the wrong hours.
 */
export function hasStockSimpleChartSessions(
  stockDetail?: { tags?: string[] } | null,
): boolean {
  return stockDetail?.tags?.includes('US') ?? false;
}

/**
 * Keeps a range picked in one price mode valid in the other. Each mode ends on
 * its own longest window (share 5Y, token All), so switching from one carries
 * over to the other instead of leaving no button selected.
 */
export function resolveStockSimpleChartRangeForPriceMode({
  priceMode,
  range,
}: {
  priceMode: 'share' | 'token';
  range: IStockSimpleChartRange;
}): IStockSimpleChartRange {
  if (priceMode === 'share' && range === 'All') {
    return '5Y';
  }
  if (priceMode === 'token' && range === '5Y') {
    return 'All';
  }
  return range;
}

const STOCK_SIMPLE_CHART_ONE_MONTH_SECONDS = 30 * 24 * 60 * 60;
const STOCK_SIMPLE_CHART_ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

// When a DEX token has no CoinGecko `max` chart history, probe `/token/kline`
// from coarse to fine so older tokens load in one request while brand-new
// tokens still get a curve instead of a single weekly bucket or empty chart.
const TOKEN_ALL_KLINE_FALLBACK_CANDIDATES: readonly {
  interval: string;
  spanSeconds: number;
}[] = [
  { interval: '1W', spanSeconds: 5 * STOCK_SIMPLE_CHART_ONE_YEAR_SECONDS },
  { interval: '1D', spanSeconds: STOCK_SIMPLE_CHART_ONE_YEAR_SECONDS },
  { interval: '4H', spanSeconds: STOCK_SIMPLE_CHART_ONE_MONTH_SECONDS },
  { interval: '1H', spanSeconds: 7 * 24 * 60 * 60 },
  { interval: '5m', spanSeconds: 24 * 60 * 60 },
  { interval: '1m', spanSeconds: 60 * 60 },
];

const stockSimpleChartFallbackBucketSeconds = new WeakMap<
  IMarketTokenChart,
  number
>();

export function getStockSimpleChartFallbackBucketSeconds(
  points: IMarketTokenChart,
): number | undefined {
  return stockSimpleChartFallbackBucketSeconds.get(points);
}

function attachStockSimpleChartFallbackBucketSeconds(
  points: IMarketTokenChart,
  interval: string,
) {
  const bucketSeconds = getMarketApiKLineIntervalSeconds(interval);
  if (bucketSeconds !== undefined) {
    stockSimpleChartFallbackBucketSeconds.set(points, bucketSeconds);
  }
}

export function canAutoFallbackStockSimpleChartRange({
  coinGeckoId,
  marketAssetId,
  networkId,
  priceMode,
  tokenAddress,
}: {
  coinGeckoId?: string;
  marketAssetId?: string;
  networkId?: string;
  priceMode: 'share' | 'token';
  tokenAddress?: string;
}): boolean {
  return (
    priceMode === 'token' &&
    !marketAssetId &&
    (!coinGeckoId || Boolean(networkId && tokenAddress))
  );
}

/**
 * Candidate ranges to try when a DEX token's initial Simple range has no data.
 * Expands rightward first so a quiet short window reaches earlier trades.
 * Leftward probes are only needed from `All` (rightmost edge) or `1Y` (when a
 * brand-new token has no daily buckets yet); shorter windows are strict subsets
 * of the already-empty start range.
 */
export function getTokenSimpleChartFallbackRanges(
  startRange: IStockSimpleChartRange,
  availableRanges: readonly IStockSimpleChartRange[] = TOKEN_SIMPLE_CHART_RANGES,
): IStockSimpleChartRange[] {
  const startIndex = availableRanges.indexOf(startRange);
  if (startIndex < 0) {
    return [];
  }
  const rightward = availableRanges.slice(startIndex + 1);
  if (startRange === 'All' || startRange === '1Y') {
    const leftward = availableRanges.slice(0, startIndex).toReversed();
    return [...rightward, ...leftward];
  }
  return rightward;
}

const STOCK_SIMPLE_CHART_LIVE_MARKET_SESSIONS: Record<
  IStockSimpleChartSession,
  string | undefined
> = {
  overnight: 'OVERNIGHT',
  preMarket: 'PRE_MARKET',
  regular: 'REGULAR',
  postMarket: 'POST_MARKET',
  // Full hours spans the whole day, so the quote's own timestamp decides.
  fullHours: undefined,
};

// The trading day's sessions in the order they run, as the quote's market
// status names them.
const STOCK_SIMPLE_CHART_MARKET_SESSION_ORDER = [
  'OVERNIGHT',
  'PRE_MARKET',
  'REGULAR',
  'POST_MARKET',
] as const;

/**
 * Whether a session's series is the previous trading day's. The chart endpoint
 * answers a session that has not begun yet with its last completed run, so
 * while the market is in an earlier session of the day, a later one draws
 * yesterday. Outside trading hours every session and the quote belong to the
 * same last trading day, so nothing is behind.
 */
export function isStockSimpleChartSessionFromPreviousDay({
  marketSession,
  session,
}: {
  // The raw backend enum on the quote's market status, e.g. `PRE_MARKET`.
  marketSession?: string;
  session?: IStockSimpleChartSession;
}): boolean {
  const order: readonly string[] = STOCK_SIMPLE_CHART_MARKET_SESSION_ORDER;
  // Full hours starts with the trading day itself, so it never waits on a
  // later session.
  const sessionOrder = order.indexOf(
    (session && STOCK_SIMPLE_CHART_LIVE_MARKET_SESSIONS[session]) ?? '',
  );
  const marketOrder = order.indexOf(marketSession ?? '');
  return sessionOrder >= 0 && marketOrder >= 0 && sessionOrder > marketOrder;
}

// How long each session runs on a regular trading day.
const STOCK_SIMPLE_CHART_SESSION_SECONDS: Record<
  IStockSimpleChartSession,
  number
> = {
  overnight: 7 * 60 * 60,
  preMarket: 5.5 * 60 * 60,
  regular: 6.5 * 60 * 60,
  postMarket: 4 * 60 * 60,
  fullHours: 23 * 60 * 60,
};

/**
 * Whether the market is in the session right now, so its series is still
 * gaining buckets. All sessions runs during any trading session.
 */
export function isStockSimpleChartSessionRunning({
  marketSession,
  session,
}: {
  // The raw backend enum on the quote's market status, e.g. `PRE_MARKET`.
  marketSession?: string;
  session?: IStockSimpleChartSession;
}): boolean {
  if (!session) {
    return false;
  }
  const liveMarketSession = STOCK_SIMPLE_CHART_LIVE_MARKET_SESSIONS[session];
  return liveMarketSession
    ? marketSession === liveMarketSession
    : (STOCK_SIMPLE_CHART_MARKET_SESSION_ORDER as readonly string[]).includes(
        marketSession ?? '',
      );
}

// Room for a late first bucket and a stale device clock when telling today's
// run of a session from an earlier one.
const STOCK_SIMPLE_CHART_SESSION_START_SLACK_SECONDS = 30 * 60;

/**
 * Whether a session's series is the run in progress, rather than the last
 * completed one the endpoint answered with before today's run began. The quote
 * and the chart refresh apart, so right after an open the quote can already be
 * in the session while the series is still yesterday's. The exchange date of
 * each point is not kept, so this reads the series' own first point: today's
 * run started at most one session length ago.
 */
export function isStockSimpleChartSessionSeriesCurrent({
  nowSeconds,
  points,
  session,
  sessionWindow,
}: {
  nowSeconds: number;
  points: IMarketTokenChart;
  session?: IStockSimpleChartSession;
  sessionWindow?: IStockSimpleChartActiveSessionWindow;
}): boolean {
  const first = points[0]?.[0];
  if (!session || first === undefined || !Number.isFinite(nowSeconds)) {
    return false;
  }
  if (sessionWindow?.start !== undefined) {
    return first >= sessionWindow.start && first <= nowSeconds;
  }
  return (
    nowSeconds - first <=
    STOCK_SIMPLE_CHART_SESSION_SECONDS[session] +
      STOCK_SIMPLE_CHART_SESSION_START_SLACK_SECONDS
  );
}

/**
 * When the session a series belongs to ends (unix seconds), or undefined when
 * the series is complete and should span the chart. Only today's run of a
 * session the market is in right now is still filling in. If the schedule is
 * unavailable, estimate the end from the first point and session length.
 */
export function resolveStockSimpleChartSessionEnd({
  isSessionLive,
  points,
  session,
  sessionWindow,
}: {
  // The market is in the session and the series is today's run of it.
  isSessionLive: boolean;
  points: IMarketTokenChart;
  session?: IStockSimpleChartSession;
  sessionWindow?: IStockSimpleChartActiveSessionWindow;
}): number | undefined {
  if (!isSessionLive || !session || points.length === 0) {
    return undefined;
  }
  const sessionEnd =
    sessionWindow?.end ??
    points[0][0] + STOCK_SIMPLE_CHART_SESSION_SECONDS[session];
  return sessionEnd > points[points.length - 1][0] ? sessionEnd : undefined;
}

/**
 * The session the chart is in, as the quote's market status names it. A US
 * share follows its title, which reads the schedule: the quote refreshes on its
 * own clock and can still name the session before.
 */
export function resolveStockSimpleChartMarketSession({
  quoteSession,
  titleQuote,
}: {
  quoteSession?: string;
  titleQuote?: {
    currentSession?: Exclude<IStockSimpleChartSession, 'fullHours'>;
  };
}): string | undefined {
  if (!titleQuote) {
    return quoteSession;
  }
  return titleQuote.currentSession
    ? STOCK_SIMPLE_CHART_LIVE_MARKET_SESSIONS[titleQuote.currentSession]
    : 'CLOSED';
}

/**
 * The quote whose previous close frames the chart. A new trading day opens
 * overnight, before the quote moves its previous close on, so the day is
 * measured from the close the title shows. An unconfirmed close draws no line:
 * overnight the quote's own previous close is still the day before's, and so
 * is that of a quote left from the day before in pre-market.
 */
export function resolveStockSimpleChartCloseReference({
  marketSession,
  stockDetail,
  titleQuote,
}: {
  marketSession?: string;
  stockDetail: Parameters<typeof getMarketStockPreviousClose>[0];
  titleQuote?: { main: { price: string }; isCloseConfirmed: boolean };
}): Parameters<typeof getMarketStockPreviousClose>[0] {
  const isOvernight = marketSession === 'OVERNIGHT';
  if (!titleQuote || (!isOvernight && marketSession !== 'PRE_MARKET')) {
    return stockDetail;
  }
  return titleQuote.isCloseConfirmed
    ? { previousClose: titleQuote.main.price }
    : undefined;
}

/**
 * The previous session close is drawn only where the move is measured from it:
 * a session of the trading day. Every range is a rolling window measured from
 * its own first point, so the line would disagree with the figure beside it.
 * A session drawn from the previous trading day has no line either: the quote's
 * previous close is that very day's close, the end of the series rather than
 * its reference.
 */
export function resolveStockSimpleChartPreviousClose({
  isPreviousDaySession = false,
  marketSession,
  priceMode,
  range,
  session,
  sessionsSupported = true,
  stockDetail,
}: {
  range?: IStockSimpleChartRange;
  // False for a listing without sessions, which keeps the pre-session rule:
  // the close frames 1H and 1D.
  sessionsSupported?: boolean;
  // The series turned out to be an earlier run of a session the market is in.
  isPreviousDaySession?: boolean;
  marketSession?: string;
  priceMode: 'share' | 'token';
  session?: IStockSimpleChartSession;
  stockDetail: Parameters<typeof getMarketStockPreviousClose>[0];
}): number | undefined {
  // Only the share quote reports the figure; a tokenized share trades on its
  // own price and has no session close to compare against.
  if (priceMode === 'share' && !sessionsSupported) {
    return range === '1H' || range === '1D'
      ? getMarketStockPreviousClose(stockDetail)
      : undefined;
  }
  if (
    isPreviousDaySession ||
    isStockSimpleChartSessionFromPreviousDay({ marketSession, session })
  ) {
    return undefined;
  }
  return resolveStockSimpleChartHeadlinePreviousClose({
    priceMode,
    session,
    stockDetail,
  });
}

/**
 * The previous close today's move is measured from. A session's headline
 * always reports today, so this holds even while the chart draws an earlier
 * run of the session without the reference line.
 */
export function resolveStockSimpleChartHeadlinePreviousClose({
  isTradingDay = false,
  priceMode,
  session,
  stockDetail,
}: {
  // 1D of a listing without sessions, which reports the trading day.
  isTradingDay?: boolean;
  priceMode: 'share' | 'token';
  session?: IStockSimpleChartSession;
  stockDetail: Parameters<typeof getMarketStockPreviousClose>[0];
}): number | undefined {
  if (priceMode !== 'share' || (!session && !isTradingDay)) {
    return undefined;
  }
  return getMarketStockPreviousClose(stockDetail);
}

// How old a share range's last point can get while its line is still running.
// The feed only returns closed buckets stamped with their start, so the tail is
// up to two buckets old, plus room for feed lag and the paced refresh. Daily
// buckets carry their session's close instead: today's is ahead of the clock
// until the market closes, and never trails it while running.
const STOCK_SHARE_CHART_TAIL_SLACK_SECONDS = 10 * 60;
const STOCK_SHARE_CHART_LIVE_TAIL_SECONDS: Record<
  IStockSimpleChartRange,
  number
> = {
  '1H': 2 * 60 + STOCK_SHARE_CHART_TAIL_SLACK_SECONDS,
  '1D': 2 * 60 + STOCK_SHARE_CHART_TAIL_SLACK_SECONDS,
  '1W': 2 * 15 * 60 + STOCK_SHARE_CHART_TAIL_SLACK_SECONDS,
  '1M': 2 * 60 * 60 + STOCK_SHARE_CHART_TAIL_SLACK_SECONDS,
  '1Y': 0,
  '5Y': 0,
  All: 0,
};

const STOCK_SHARE_CHART_DAILY_RANGES: ReadonlySet<IStockSimpleChartRange> =
  new Set(['1Y', '5Y', 'All']);

/**
 * Whether a share range without a session is still gaining points. The quote's
 * timestamp cannot tell: it moves in steps of minutes during the day and stays
 * at the regular close overnight, so it trails a line that is running.
 */
export function isStockSimpleChartRangeLive({
  loadedAt,
  marketSession,
  nowSeconds,
  points,
  priceMode,
  range,
  session,
  sessionsSupported,
}: {
  // When the series last loaded, in milliseconds.
  loadedAt?: number;
  // The raw backend enum on the quote's market status, e.g. `PRE_MARKET`.
  marketSession?: string;
  nowSeconds: number;
  points: IMarketTokenChart;
  priceMode: 'share' | 'token';
  range: IStockSimpleChartRange;
  session?: IStockSimpleChartSession;
  // Listings elsewhere still report the US session, which says nothing about
  // their own market.
  sessionsSupported: boolean;
}): boolean {
  if (priceMode !== 'share' || session) {
    return false;
  }
  // Only 1D carries overnight buckets; the other ranges stop at post-market.
  if (sessionsSupported && marketSession === 'OVERNIGHT' && range !== '1D') {
    return false;
  }
  // Today's daily bucket stays ahead of the clock however old the series is, so
  // only a series that keeps reloading counts.
  if (
    STOCK_SHARE_CHART_DAILY_RANGES.has(range) &&
    (loadedAt === undefined ||
      nowSeconds - loadedAt / 1000 >
        resolveStockSimpleChartMinRefreshMs({ range }) / 1000 +
          STOCK_SHARE_CHART_TAIL_SLACK_SECONDS)
  ) {
    return false;
  }
  const lastTimestamp = points.at(-1)?.[0];
  return (
    lastTimestamp !== undefined &&
    nowSeconds - lastTimestamp <= STOCK_SHARE_CHART_LIVE_TAIL_SECONDS[range]
  );
}

// The share quote moves every five minutes while its market trades, so one that
// missed a step belongs to a market that has stopped.
const STOCK_SHARE_QUOTE_LIVE_SECONDS = 10 * 60;

/**
 * Whether a share listing's own market looks paused or closed. The backend
 * reports the US status for every listing, so elsewhere a lunch break or the
 * close only shows as a quote that stopped moving. US listings follow their
 * status instead: their quote rests at the regular close in extended hours.
 */
export function isStockSimpleChartListingPaused({
  nowSeconds,
  priceMode,
  priceUpdatedAt,
  sessionsSupported,
}: {
  nowSeconds: number;
  priceMode: 'share' | 'token';
  priceUpdatedAt?: string;
  sessionsSupported: boolean;
}): boolean {
  if (priceMode !== 'share' || sessionsSupported) {
    return false;
  }
  const quotedAt = Date.parse(priceUpdatedAt ?? '') / 1000;
  return !(nowSeconds - quotedAt <= STOCK_SHARE_QUOTE_LIVE_SECONDS);
}

// The line ends on a live pulse while the asset is trading. Crypto trades
// around the clock, so it always pulses; a stock only pulses while its market
// is open.
export function resolveStockSimpleChartPulseLastPoint({
  stockDetail,
  stockId,
  tokenStock,
}: {
  stockDetail?: { marketStatus?: { isOpen?: boolean } } | null;
  stockId?: string;
  tokenStock?: { isOpen?: boolean } | null;
}): boolean {
  const isStock = Boolean(stockId) || Boolean(tokenStock);
  if (!isStock) {
    return true;
  }
  return (
    stockDetail?.marketStatus?.isOpen === true || tokenStock?.isOpen === true
  );
}

export type IStockSimpleChartRangeChange = {
  priceMode: 'share' | 'token';
  range: IStockSimpleChartRange;
  session?: IStockSimpleChartSession;
  // 1D of a listing without sessions: the latest trading day, read as today.
  isTradingDay?: boolean;
  baseline: number;
  latest: number;
};

/**
 * The range move shown beside the title quote. A share uses that quote even
 * when newer extended-hours candles keep it off the line's tail.
 * A share's session starts at the previous session close, as broker quotes do:
 * the feed opens in pre-market, so a session's first point is not "today's"
 * reference. That holds for a single session too, which reads as today's move
 * rather than the move inside that slice.
 * Every range, including the rolling 1D, and every tokenized price starts at
 * its first point.
 */
export function resolveStockSimpleChartRangeChange({
  isTradingDay = false,
  points,
  previousClose,
  priceMode,
  range,
  session,
  sharePrice,
}: {
  isTradingDay?: boolean;
  points: IMarketTokenChart;
  previousClose?: number;
  priceMode: 'share' | 'token';
  range: IStockSimpleChartRange;
  session?: IStockSimpleChartSession;
  sharePrice?: string;
}): IStockSimpleChartRangeChange | undefined {
  const shareSession = priceMode === 'share' ? session : undefined;
  const shareTradingDay =
    priceMode === 'share' && !shareSession && isTradingDay;
  const latest =
    priceMode === 'share' ? Number(sharePrice) : points.at(-1)?.[1];
  const baseline =
    (shareSession || shareTradingDay) && previousClose !== undefined
      ? previousClose
      : points[0]?.[1];
  if (
    latest === undefined ||
    baseline === undefined ||
    !Number.isFinite(latest) ||
    (priceMode === 'share' && latest <= 0) ||
    !Number.isFinite(baseline) ||
    baseline <= 0
  ) {
    return undefined;
  }
  return {
    priceMode,
    range,
    ...(shareSession ? { session: shareSession } : undefined),
    ...(shareTradingDay ? { isTradingDay: true } : undefined),
    baseline,
    latest,
  };
}

/**
 * The line color follows the reference the chart shows, read from the line's
 * own last point so it always agrees with where the line ends:
 * - previous-close line drawn: last point against it. A finished session of
 *   today ends on its own close, not on the live quote the header reports.
 * - a session drawn from an earlier day has no reference on screen, so it
 *   reads from its own first point while the header keeps reporting today.
 * - ranges have no line either and follow the range move.
 */
export function resolveStockSimpleChartTrend({
  isPreviousDaySession,
  points,
  previousClose,
  rangeChange,
}: {
  isPreviousDaySession: boolean;
  points: IMarketTokenChart;
  // The previous-close line drawn on the chart, if any.
  previousClose?: number;
  rangeChange?: IStockSimpleChartRangeChange;
}): 'up' | 'down' {
  const last = points.at(-1)?.[1];
  if (isPreviousDaySession) {
    const first = points[0]?.[1];
    return first !== undefined && last !== undefined && last < first
      ? 'down'
      : 'up';
  }
  if (previousClose !== undefined && last !== undefined) {
    return last < previousClose ? 'down' : 'up';
  }
  return rangeChange && !isStockSimpleChartRangeUp(rangeChange) ? 'down' : 'up';
}

// Ties read as up, so a flat range keeps the chart's default green.
export function isStockSimpleChartRangeUp(
  change: IStockSimpleChartRangeChange,
): boolean {
  return change.latest >= change.baseline;
}

/**
 * One interval for every range, on purpose. `usePromiseResult` treats a changed
 * `pollingInterval` as a timer retune: it withholds the dependency-triggered run
 * for the full new duration, so a range switch would sit on the previous
 * range's line for minutes. Per-range pacing is applied inside the request
 * instead, via `resolveStockSimpleChartMinRefreshMs`.
 */
export const STOCK_SIMPLE_CHART_POLLING_MS = 30_000;

// The line only gains a point when a bucket closes, so each range reloads at
// roughly its own bucket rate: reloading a year of daily buckets every 30s would
// redraw the same line. The quote pinned to the tail is kept live separately, so
// these floors only pace how the drawn history catches up.
const STOCK_SIMPLE_CHART_MIN_REFRESH_MS: Record<
  IStockSimpleChartRange,
  number
> = {
  '1H': 30_000,
  '1D': 60_000,
  '1W': 300_000,
  '1M': 300_000,
  '1Y': 600_000,
  '5Y': 600_000,
  All: 600_000,
};

/**
 * Whether a finished request may publish its series as the fallback that the
 * paced polls and the failure path read back. Refreshes of one scope can overlap
 * and answer out of order, so an older response must not restore an older line
 * over a newer one; a response whose scope the user has already left must not
 * write at all.
 */
export function shouldStoreStockSimpleChartSeries({
  currentScopeKey,
  requestScopeKey,
  requestSeq,
  storedSeq,
}: {
  currentScopeKey: string;
  requestScopeKey: string;
  requestSeq: number;
  storedSeq: number | undefined;
}): boolean {
  return currentScopeKey === requestScopeKey && requestSeq > (storedSeq ?? 0);
}

export function resolveStockSimpleChartMinRefreshMs({
  range,
}: {
  range: IStockSimpleChartRange;
}): number {
  return STOCK_SIMPLE_CHART_MIN_REFRESH_MS[range];
}

/**
 * Identifies which asset and window a fetched series belongs to, so a refresh
 * that fails can be told apart from one whose scope changed underneath it.
 */
export function buildStockSimpleChartScopeKey({
  coinGeckoId,
  marketAssetId,
  networkId,
  priceMode,
  range,
  session,
  sessionsSupported = true,
  stockId,
  tokenAddress,
}: {
  coinGeckoId?: string;
  marketAssetId?: string;
  networkId: string;
  priceMode: 'share' | 'token';
  range: IStockSimpleChartRange;
  session?: IStockSimpleChartSession;
  sessionsSupported?: boolean;
  stockId?: string;
  tokenAddress: string;
}): string {
  let rangeKey: string = range;
  if (session) {
    rangeKey = `${range}:${session}`;
  } else if (priceMode === 'share' && !sessionsSupported) {
    rangeKey = `${range}:day`;
  }
  return [
    priceMode,
    // A session shares its range with the rolling window, and a listing
    // without sessions asks for a different 1D, so both key the series too or
    // one would be drawn from another's cache.
    rangeKey,
    networkId,
    tokenAddress,
    stockId ?? '',
    marketAssetId ?? '',
    coinGeckoId ?? '',
  ].join('|');
}

export function buildStockSimpleChartAssetKey({
  coinGeckoId,
  marketAssetId,
  networkId,
  priceMode,
  stockId,
  tokenAddress,
}: Omit<
  Parameters<typeof buildStockSimpleChartScopeKey>[0],
  'range' | 'session' | 'sessionsSupported'
>): string {
  return [
    priceMode,
    networkId,
    tokenAddress,
    stockId ?? '',
    marketAssetId ?? '',
    coinGeckoId ?? '',
  ].join('|');
}

export function resolveStockSimpleChartLivePrice({
  priceMode,
  stockDetail,
  tokenDetail,
}: {
  priceMode: 'share' | 'token';
  stockDetail?: { price?: string } | null;
  tokenDetail?: { price?: string } | null;
}): string | undefined {
  const rawPrice =
    priceMode === 'share' ? stockDetail?.price : tokenDetail?.price;
  return rawPrice?.trim() || undefined;
}

type IStockSimpleChartRequestParams = {
  coinGeckoId?: string;
  isNative: boolean;
  marketAssetId?: string;
  networkId: string;
  priceMode: 'share' | 'token';
  range: IStockSimpleChartRange;
  session?: IStockSimpleChartSession;
  // False for a share listing without session data.
  sessionsSupported?: boolean;
  stockId?: string;
  tokenAddress: string;
};

export function resolveStockSimpleChartRequestScope({
  coinGeckoId,
  isNative,
  marketAssetId,
  networkId,
  priceMode,
  range,
  session: requestedSession,
  sessionsSupported = true,
  stockId,
  tokenAddress,
}: IStockSimpleChartRequestParams): IStockSimpleChartRequestParams {
  if (priceMode === 'share') {
    const session = sessionsSupported ? requestedSession : undefined;
    return {
      coinGeckoId: undefined,
      isNative: false,
      marketAssetId: undefined,
      networkId: '',
      priceMode,
      // A session is a slice of the trading day, so it always sits on 1D
      // whatever range the caller still carries.
      range: session ? '1D' : range,
      session,
      sessionsSupported,
      stockId,
      tokenAddress: '',
    };
  }

  return {
    coinGeckoId,
    isNative,
    marketAssetId,
    networkId,
    priceMode,
    range,
    session: undefined,
    sessionsSupported: true,
    stockId: undefined,
    tokenAddress,
  };
}

const STOCK_SIMPLE_CHART_RANGE_SECONDS: Record<
  IStockSimpleChartRange,
  number | undefined
> = {
  '1H': 60 * 60,
  '1D': 24 * 60 * 60,
  '1W': 7 * 24 * 60 * 60,
  '1M': STOCK_SIMPLE_CHART_ONE_MONTH_SECONDS,
  '1Y': STOCK_SIMPLE_CHART_ONE_YEAR_SECONDS,
  '5Y': 5 * STOCK_SIMPLE_CHART_ONE_YEAR_SECONDS,
  All: undefined,
};

// The token K-line endpoint honours whatever interval it is given (unlike the
// Asset one below), but only returns buckets that actually traded, so the
// series is sparse wherever the market is thin.
const STOCK_TOKEN_CHART_INTERVALS: Record<IStockSimpleChartRange, string> = {
  '1H': '1m',
  '1D': '5m',
  '1W': '1H',
  '1M': '4H',
  '1Y': '1D',
  '5Y': '1W',
  All: '1W',
};

export function getTokenSimpleChartExcludedAllFallbackIntervals(
  probedRanges: readonly IStockSimpleChartRange[],
): string[] {
  const intervals = new Set<string>();
  for (const range of probedRanges) {
    const interval = STOCK_TOKEN_CHART_INTERVALS[range];
    if (interval) {
      intervals.add(interval);
    }
  }
  return Array.from(intervals);
}

// The Asset K-line endpoint derives its own granularity from the requested
// window and only honours `interval` below a full day: measured against
// `/utility/v1/market/asset/kline`, a 23h55m window answers `5m` with 300s
// spacing, while a 86400s window returns 24 hourly points whatever `interval`
// says. It also never serves finer than 300s, so `1m` was only ever an
// unfulfilled request. Both entries below say what the endpoint actually
// serves; drop this map and the clamp once it honours `interval` at a full day.
const MARKET_ASSET_CHART_INTERVALS: Record<IStockSimpleChartRange, string> = {
  ...STOCK_TOKEN_CHART_INTERVALS,
  '1H': '5m',
  '1D': '5m',
};

export function resolveStockSimpleChartBucketSeconds({
  coinGeckoId,
  marketAssetId,
  priceMode,
  range,
}: {
  coinGeckoId?: string;
  marketAssetId?: string;
  priceMode: 'share' | 'token';
  range: IStockSimpleChartRange;
}): number | undefined {
  if (priceMode === 'share') {
    return undefined;
  }
  if (marketAssetId) {
    return getMarketApiKLineIntervalSeconds(
      MARKET_ASSET_CHART_INTERVALS[range],
    );
  }
  if (coinGeckoId || range === 'All') {
    return undefined;
  }
  return getMarketApiKLineIntervalSeconds(STOCK_TOKEN_CHART_INTERVALS[range]);
}

/**
 * A single session is a closed slice unless the market is in it right now:
 * pinning a price to it otherwise drags the line from that session's last
 * bucket to the present. All sessions stays open to the last trades of its day
 * after the close, but not to those of a new day it has not loaded yet.
 */
function isStockSimpleChartSessionSettled({
  isSessionSeriesCurrent,
  marketSession,
  session,
}: {
  isSessionSeriesCurrent: boolean;
  marketSession?: string;
  session?: IStockSimpleChartSession;
}): boolean {
  if (!session) {
    return false;
  }
  const isRunning = isStockSimpleChartSessionRunning({
    marketSession,
    session,
  });
  return session === 'fullHours'
    ? isRunning && !isSessionSeriesCurrent
    : !isRunning || !isSessionSeriesCurrent;
}

/**
 * Whether the line ends on the title's newest extended-hours trade. The week
 * and month have no overnight buckets, and the daily ranges end at the regular
 * close, so without it their line stops at an older price than the title. The
 * two load on their own clocks: a line already holding a newer bucket keeps it.
 */
export function shouldEndStockSimpleChartOnLatestTrade({
  isSessionSeriesCurrent = true,
  marketSession,
  nowSeconds,
  points,
  range,
  session,
  tradedAt,
  tradeSession,
}: {
  isSessionSeriesCurrent?: boolean;
  marketSession?: string;
  nowSeconds: number;
  points: IMarketTokenChart;
  range: IStockSimpleChartRange;
  session?: IStockSimpleChartSession;
  // Unix seconds.
  tradedAt?: number;
  tradeSession?: string;
}): boolean {
  const lastTimestamp = points.at(-1)?.[0];
  if (
    // A single session only takes its own trades.
    (session && session !== 'fullHours' && tradeSession !== session) ||
    tradedAt === undefined ||
    lastTimestamp === undefined ||
    isStockSimpleChartSessionSettled({
      isSessionSeriesCurrent,
      marketSession,
      session,
    })
  ) {
    return false;
  }
  // Today's daily bucket is stamped with a close that is still ahead, so a
  // daily range compares the trade with the newest bucket that has closed. The
  // title loads on its own clock: a trade older than that close would take the
  // bucket off the line.
  const lastClosedTimestamp = STOCK_SHARE_CHART_DAILY_RANGES.has(range)
    ? points.findLast(([timestamp]) => timestamp <= nowSeconds)?.[0]
    : lastTimestamp;
  return lastClosedTimestamp === undefined || tradedAt > lastClosedTimestamp;
}

/**
 * A regular-session quote may be older than extended-hours candles. Compare
 * against the raw last bucket's start before any live-tail clipping.
 */
export function shouldMergeStockSimpleChartLivePrice({
  isSessionSeriesCurrent = true,
  marketSession,
  points,
  priceMode,
  priceUpdatedAt,
  range,
  session,
}: {
  // Whether the series is today's run of the session rather than an earlier
  // one still on screen until the chart refreshes.
  isSessionSeriesCurrent?: boolean;
  // The raw backend enum on the quote's market status, e.g. `PRE_MARKET`.
  marketSession?: string;
  points: IMarketTokenChart;
  priceMode: 'share' | 'token';
  priceUpdatedAt?: string;
  range: IStockSimpleChartRange;
  session?: IStockSimpleChartSession;
}): boolean {
  if (priceMode === 'token') {
    return true;
  }
  if (
    isStockSimpleChartSessionSettled({
      isSessionSeriesCurrent,
      marketSession,
      session,
    })
  ) {
    return false;
  }
  const lastTimestamp = points.at(-1)?.[0];
  if (lastTimestamp === undefined) {
    return false;
  }
  const quotedAt = Date.parse(priceUpdatedAt ?? '') / 1000;
  // A daily bucket is stamped with its close, so a quote from that moment is
  // the bucket's own price: pinning it would draw the close as a live one.
  return STOCK_SHARE_CHART_DAILY_RANGES.has(range)
    ? Math.floor(quotedAt) > lastTimestamp
    : quotedAt >= lastTimestamp;
}

/**
 * Settles a daily share line on the closing quote. Its last bucket can be loaded
 * minutes before the close and still carry that earlier price, so a quote from
 * the bucket's own close replaces the price in place, without adding a point.
 */
export function applyStockSimpleChartClosingPrice({
  livePrice,
  points,
  priceMode,
  priceUpdatedAt,
  range,
}: {
  livePrice?: string | number;
  points: IMarketTokenChart;
  priceMode: 'share' | 'token';
  priceUpdatedAt?: string;
  range: IStockSimpleChartRange;
}): IMarketTokenChart {
  const last = points.at(-1);
  const price = Number(livePrice);
  if (
    priceMode !== 'share' ||
    !STOCK_SHARE_CHART_DAILY_RANGES.has(range) ||
    !last ||
    !Number.isFinite(price) ||
    price <= 0 ||
    price === last[1] ||
    Math.floor(Date.parse(priceUpdatedAt ?? '') / 1000) !== last[0]
  ) {
    return points;
  }
  return [...points.slice(0, -1), [last[0], price]];
}

function shouldDropLiveMergeTailPoint({
  intervalSeconds,
  nowSeconds,
  timestamp,
}: {
  intervalSeconds?: number;
  nowSeconds: number;
  timestamp: number;
}): boolean {
  if (timestamp > nowSeconds) {
    return true;
  }
  return Boolean(
    intervalSeconds &&
    intervalSeconds > 0 &&
    timestamp + intervalSeconds > nowSeconds,
  );
}

/**
 * Pins the line's last displayed price to the title quote without rewriting a
 * closed bucket's cutoff. K-line `t` is the bucket start, so a still-open (or
 * clock-ahead) bucket is dropped and replaced by a single `[now, livePrice]`
 * point. The live tail is always appended so the last label matches the title,
 * including pre-market / stale 1H windows.
 */
export function mergeStockSimpleChartLivePrice({
  intervalSeconds,
  livePrice,
  nowSeconds,
  points,
}: {
  intervalSeconds?: number;
  livePrice?: string | number;
  nowSeconds: number;
  points: IMarketTokenChart;
}): IMarketTokenChart {
  const price = Number(livePrice);
  if (
    points.length === 0 ||
    !Number.isFinite(price) ||
    price <= 0 ||
    !Number.isFinite(nowSeconds)
  ) {
    return points;
  }

  let keptLength = points.length;
  while (
    keptLength > 0 &&
    shouldDropLiveMergeTailPoint({
      intervalSeconds,
      nowSeconds,
      timestamp: points[keptLength - 1][0],
    })
  ) {
    keptLength -= 1;
  }
  if (keptLength === 0) {
    return [[nowSeconds, price]];
  }
  const historical =
    keptLength === points.length ? points : points.slice(0, keptLength);

  const lastClosedTimestamp = historical[historical.length - 1][0];
  if (nowSeconds === lastClosedTimestamp) {
    return [...historical.slice(0, -1), [nowSeconds, price]];
  }

  return [...historical, [nowSeconds, price]];
}

/**
 * The backend owns the share chart's period and last-session fallback. Do not
 * clip it against the client clock: overnight isOpen can be true without new
 * share prices, so a second time filter would discard valid history.
 */
export function resolveStockSimpleChartDisplayPoints({
  intervalSeconds,
  livePrice,
  nowSeconds,
  points,
}: {
  intervalSeconds?: number;
  livePrice?: string | number;
  nowSeconds: number;
  points: IMarketTokenChart;
}): IMarketTokenChart {
  return mergeStockSimpleChartLivePrice({
    intervalSeconds,
    livePrice,
    nowSeconds,
    points,
  });
}

// Five minutes short of a day, to stay on the 5m series. The chart loses its
// oldest bucket, which reads the same at this scale as a full day.
const MARKET_ASSET_SUB_DAY_WINDOW_SECONDS = 24 * 60 * 60 - 5 * 60;

const COINGECKO_CHART_DAYS: Record<IStockSimpleChartRange, string> = {
  '1H': '1',
  '1D': '1',
  '1W': '7',
  '1M': '30',
  '1Y': '365',
  '5Y': '1825',
  All: 'max',
};

const STOCK_SHARE_CHART_PERIODS: Record<
  IStockSimpleChartRange,
  IMarketStockPublicChartPeriod
> = {
  '1H': '1h',
  // The rolling day. The trading-day window (`1d`) is what sessions slice.
  '1D': '24h',
  '1W': '1w',
  '1M': '1m',
  '1Y': '1y',
  '5Y': 'all',
  All: 'all',
};

function resolveStockShareChartRequest({
  range,
  session,
  sessionsSupported,
}: {
  range: IStockSimpleChartRange;
  session?: IStockSimpleChartSession;
  sessionsSupported: boolean;
}): {
  period: IMarketStockPublicChartPeriod;
  session?: IStockSimpleChartSession;
} {
  if (!session) {
    // Without sessions 1D stays the latest trading day, as before sessions.
    return {
      period:
        !sessionsSupported && range === '1D'
          ? '1d'
          : STOCK_SHARE_CHART_PERIODS[range],
    };
  }
  // Explicit fullHours excludes overnight. The unfiltered trading day includes it.
  return session === 'fullHours' ? { period: '1d' } : { period: '1d', session };
}

async function resolveTokenChartCoinGeckoId({
  silentTokenErrors,
  coinGeckoId,
  networkId,
  tokenAddress,
}: {
  coinGeckoId?: string;
  networkId: string;
  tokenAddress: string;
  silentTokenErrors?: boolean;
}) {
  const normalizedCoinGeckoId = coinGeckoId?.trim();
  if (normalizedCoinGeckoId) {
    return normalizedCoinGeckoId;
  }

  try {
    const tokenInfo = await backgroundApiProxy.serviceToken.fetchTokenInfoOnly({
      ...(silentTokenErrors && { autoHandleError: false }),
      networkId,
      tokenAddress,
    });
    return tokenInfo?.info?.coingeckoId?.trim() || undefined;
  } catch (_error) {
    return undefined;
  }
}

async function fetchDexTokenKLineSeries({
  interval,
  networkId,
  silentTokenErrors,
  timeFrom,
  timeTo,
  tokenAddress,
}: {
  interval: string;
  networkId: string;
  silentTokenErrors?: boolean;
  timeFrom: number;
  timeTo: number;
  tokenAddress: string;
}): Promise<IMarketTokenChart> {
  const response = await fetchMarketTokenKLine({
    interval,
    ...(silentTokenErrors && { autoToast: false }),
    networkId,
    tokenAddress,
    timeFrom,
    timeTo,
    autoHandleError: false,
  });

  const points = response.points
    .map((point) => [Number(point.t), Number(point.c)] as [number, number])
    .filter(([timestamp, price]) => {
      const isValidPoint = Number.isFinite(timestamp) && Number.isFinite(price);
      return isValidPoint;
    })
    .toSorted((a, b) => a[0] - b[0]);

  // This feed skips buckets that never traded, and the chart spaces points
  // evenly whatever their timestamps say — so an untouched sparse series draws
  // a thin market's quiet hours as if they were single steps, squashing the
  // shape and pulling the time axis out of true.
  return fillMarketKLineGaps(
    points,
    getMarketApiKLineIntervalSeconds(interval),
  );
}

async function fetchDexTokenAllKLineFallback({
  excludeIntervals,
  networkId,
  silentTokenErrors,
  timeTo,
  tokenAddress,
}: {
  excludeIntervals?: readonly string[];
  networkId: string;
  silentTokenErrors?: boolean;
  timeTo: number;
  tokenAddress: string;
}): Promise<IMarketTokenChart> {
  const excludedIntervalSet = excludeIntervals?.length
    ? new Set(excludeIntervals)
    : undefined;
  const candidates = excludedIntervalSet
    ? TOKEN_ALL_KLINE_FALLBACK_CANDIDATES.filter(
        (candidate) => !excludedIntervalSet.has(candidate.interval),
      )
    : TOKEN_ALL_KLINE_FALLBACK_CANDIDATES;
  let singlePointFallback: IMarketTokenChart = [];
  let singlePointFallbackInterval: string | undefined;
  let lastError: unknown;

  for (const candidate of candidates) {
    try {
      const points = await fetchDexTokenKLineSeries({
        interval: candidate.interval,
        networkId,
        silentTokenErrors,
        timeFrom: Math.max(0, timeTo - candidate.spanSeconds),
        timeTo,
        tokenAddress,
      });
      if (points.length >= 2) {
        attachStockSimpleChartFallbackBucketSeconds(points, candidate.interval);
        return points;
      }
      if (points.length === 1 && singlePointFallback.length === 0) {
        singlePointFallback = points;
        singlePointFallbackInterval = candidate.interval;
      }
    } catch (error) {
      lastError = error;
    }
  }

  if (singlePointFallback.length > 0) {
    if (singlePointFallbackInterval) {
      attachStockSimpleChartFallbackBucketSeconds(
        singlePointFallback,
        singlePointFallbackInterval,
      );
    }
    return singlePointFallback;
  }
  if (lastError !== undefined) {
    throw lastError;
  }
  return [];
}

export async function fetchStockSimpleChartPoints(
  params: IStockSimpleChartRequestParams & {
    excludeAllFallbackIntervals?: readonly string[];
    silentTokenErrors?: boolean;
  },
): Promise<IMarketTokenChart> {
  const {
    coinGeckoId,
    isNative,
    marketAssetId,
    networkId,
    priceMode,
    range,
    session,
    sessionsSupported = true,
    stockId,
    tokenAddress,
  } = resolveStockSimpleChartRequestScope(params);

  const isSharePrice = priceMode === 'share';
  if (isSharePrice && !stockId) {
    return [];
  }
  if (
    !isSharePrice &&
    !marketAssetId &&
    !coinGeckoId &&
    (!networkId || (!tokenAddress && !isNative))
  ) {
    return [];
  }

  if (isSharePrice) {
    if (!stockId) {
      return [];
    }
    const response =
      await backgroundApiProxy.serviceMarketV2.fetchMarketStockChart({
        stockId,
        ...resolveStockShareChartRequest({ range, session, sessionsSupported }),
      });
    const points = response.points
      .map((point) => [Number(point.t), Number(point.c)] as [number, number])
      .filter(
        ([timestamp, price]) =>
          Number.isFinite(timestamp) && Number.isFinite(price),
      )
      .toSorted((a, b) => a[0] - b[0]);
    attachStockSimpleChartSessionPoints(points, response.points);

    return points;
  }

  const rangeSeconds = STOCK_SIMPLE_CHART_RANGE_SECONDS[range];
  const timeTo = Math.floor(Date.now() / 1000);
  const timeFrom = rangeSeconds ? timeTo - rangeSeconds : undefined;

  if (marketAssetId) {
    const assetTimeFrom =
      range === '1D' && timeFrom !== undefined
        ? timeTo - MARKET_ASSET_SUB_DAY_WINDOW_SECONDS
        : timeFrom;
    const response = await fetchMarketAssetKLineData({
      assetId: marketAssetId,
      interval: MARKET_ASSET_CHART_INTERVALS[range],
      ...(assetTimeFrom !== undefined
        ? { timeFrom: assetTimeFrom, timeTo }
        : undefined),
    });
    return response.points
      .map((point) => [Number(point.t), Number(point.c)] as [number, number])
      .filter(([timestamp, price]) => {
        const isValidPoint =
          Number.isFinite(timestamp) && Number.isFinite(price);
        return (
          isValidPoint &&
          (!assetTimeFrom || timestamp >= assetTimeFrom) &&
          timestamp <= timeTo
        );
      })
      .toSorted((a, b) => a[0] - b[0]);
  }

  if (coinGeckoId || range === 'All') {
    const canFallbackToDexKLine =
      range === 'All' && Boolean(networkId && (tokenAddress || isNative));
    const resolvedCoinGeckoId =
      range === 'All'
        ? await resolveTokenChartCoinGeckoId({
            silentTokenErrors: params.silentTokenErrors,
            coinGeckoId,
            networkId,
            tokenAddress,
          })
        : coinGeckoId;
    let coinGeckoError: unknown;
    let coinGeckoPoints: IMarketTokenChart = [];
    try {
      const response = await backgroundApiProxy.serviceMarket.fetchTokenChart(
        resolvedCoinGeckoId,
        COINGECKO_CHART_DAYS[range],
        {
          ...(params.silentTokenErrors && { autoHandleError: false }),
          requestCurrency: 'usd',
          ...(!resolvedCoinGeckoId ? { networkId, tokenAddress } : undefined),
        },
      );
      coinGeckoPoints = response
        .map(
          ([timestamp, price]) =>
            [
              timestamp > 10_000_000_000
                ? Math.floor(timestamp / 1000)
                : timestamp,
              Number(price),
            ] as [number, number],
        )
        .filter(
          ([timestamp, price]) =>
            Number.isFinite(timestamp) &&
            Number.isFinite(price) &&
            (!timeFrom || timestamp >= timeFrom) &&
            timestamp <= timeTo,
        )
        .toSorted((a, b) => a[0] - b[0]);
    } catch (error) {
      if (!canFallbackToDexKLine) {
        throw error;
      }
      coinGeckoError = error;
    }

    if (coinGeckoPoints.length > 0 || !canFallbackToDexKLine) {
      return coinGeckoPoints;
    }

    try {
      const kLinePoints = await fetchDexTokenAllKLineFallback({
        excludeIntervals: params.excludeAllFallbackIntervals,
        networkId,
        silentTokenErrors: params.silentTokenErrors,
        timeTo,
        tokenAddress,
      });
      if (kLinePoints.length > 0) {
        return kLinePoints;
      }
      if (coinGeckoError !== undefined) {
        throw coinGeckoError;
      }
      return [];
    } catch (kLineError) {
      throw coinGeckoError ?? kLineError;
    }
  }

  if (timeFrom === undefined) {
    return [];
  }

  return fetchDexTokenKLineSeries({
    interval: STOCK_TOKEN_CHART_INTERVALS[range],
    networkId,
    silentTokenErrors: params.silentTokenErrors,
    timeFrom,
    timeTo,
    tokenAddress,
  });
}

/**
 * Sends the request a token's line chart opens with before the chart mounts,
 * unless the chart still has a line recent enough to open without one.
 */
export function sendTokenSimpleChartRequestEarly({
  isNative,
  networkId,
  tokenAddress,
}: {
  isNative: boolean;
  networkId: string;
  tokenAddress: string;
}): boolean {
  const { range } = STOCK_SIMPLE_CHART_TRADING_DAY_SELECTION;
  const rangeSeconds = STOCK_SIMPLE_CHART_RANGE_SECONDS[range];
  if (!rangeSeconds || !networkId || (!tokenAddress && !isNative)) {
    return false;
  }
  const series = getFreshStockSimpleChartSeries(
    stockSimpleChartSeriesCache.get(
      buildStockSimpleChartSeriesCacheKey({
        isNative,
        scopeKey: buildStockSimpleChartScopeKey({
          networkId,
          priceMode: 'token',
          range,
          tokenAddress,
        }),
      }),
    )?.series,
  );
  if (
    series?.data.length &&
    Date.now() - series.loadedAt <
      resolveStockSimpleChartMinRefreshMs({ range })
  ) {
    return false;
  }
  const timeTo = Math.floor(Date.now() / 1000);
  sendMarketKLineRequestEarly({
    interval: STOCK_TOKEN_CHART_INTERVALS[range],
    networkId,
    timeFrom: timeTo - rangeSeconds,
    timeTo,
    tokenAddress,
  });
  return true;
}
