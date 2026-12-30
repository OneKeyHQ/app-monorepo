import { normalizeStockIssuer } from './stockTokenVariant';

import type {
  IMarketStockTradingHours,
  IMarketStockTradingSession,
} from '../../types/marketV2';
import type { IFetchUSMarketStatusResult } from '../../types/swap/types';

const MINUTE_MS = 60 * 1000;
const MINUTES_PER_DAY = 24 * 60;
const DAILY_CLOSURE_SECONDS = 60 * 60;

export enum EUSMarketSessionKey {
  PreMarket = 'preMarket',
  Regular = 'regular',
  PostMarket = 'postMarket',
  Overnight = 'overnight',
}

export type IUSTradingHoursRow = EUSMarketSessionKey | 'closed' | 'halts';

export interface IUSMarketSessionSegment {
  key: EUSMarketSessionKey;
  description: string;
  /** UTC milliseconds, inclusive. */
  startInstant: number;
  /** UTC milliseconds, exclusive. */
  endInstant: number;
  ratio: number;
}

export interface IUSMarketTradingHours {
  /** Actual current/next windows, in the server display order. */
  segments: IUSMarketSessionSegment[];
  /** The server controls the schedule's display order, including closed/halts. */
  rows: Array<{ key: IUSTradingHoursRow; description: string }>;
  activeRow: IUSTradingHoursRow;
  currentSessionKey?: EUSMarketSessionKey;
  closedStartInstant?: number;
  closedEndInstant?: number;
  dailyClosure?: Omit<IUSMarketSessionSegment, 'key' | 'description'>;
}

function sessionKeyFromConfig(
  key: IMarketStockTradingSession['key'],
): IUSTradingHoursRow {
  switch (key) {
    case 'legacyOvernight':
    case 'overnight':
      return EUSMarketSessionKey.Overnight;
    case 'preMarket':
      return EUSMarketSessionKey.PreMarket;
    case 'regular':
      return EUSMarketSessionKey.Regular;
    case 'postMarket':
      return EUSMarketSessionKey.PostMarket;
    case 'halted':
      return 'halts';
    case 'closed':
      return 'closed';
  }
}

/** Server windows already include holidays, early closes, and DST. */
export function getUSMarketTradingHours(
  now: Date,
  config: IMarketStockTradingHours | undefined,
): IUSMarketTradingHours | undefined {
  const nowMs = now.getTime();
  if (!config || !(config.validUntil * 1000 > nowMs)) {
    return undefined;
  }
  const windows = config.sessions.filter(
    (session) => session.start > 0 && session.end > session.start,
  );
  const containsNow = (session: IMarketStockTradingSession) =>
    session.start * 1000 <= nowMs && nowMs < session.end * 1000;
  const active =
    windows.find(
      (session) => session.key === 'halted' && containsNow(session),
    ) ?? windows.find(containsNow);
  if (!active) {
    return undefined;
  }
  const openWindows = windows.filter(
    (session) => session.key !== 'closed' && session.key !== 'halted',
  );
  const duration = openWindows.reduce(
    (total, session) => total + session.end - session.start,
    0,
  );
  const segments: IUSMarketSessionSegment[] = openWindows.flatMap((session) => {
    const key = sessionKeyFromConfig(session.key);
    if (key === 'closed' || key === 'halts') return [];
    return [
      {
        key,
        description: session.description,
        startInstant: session.start * 1000,
        endInstant: session.end * 1000,
        ratio: (session.end - session.start) / duration,
      },
    ];
  });
  const activeRow = sessionKeyFromConfig(active.key);
  const closed = windows.find((session) => session.key === 'closed');
  // The new rules use `overnight`; the old rules use `legacyOvernight`.
  const dailyClosure =
    closed &&
    closed.end - closed.start === DAILY_CLOSURE_SECONDS &&
    openWindows.some((session) => session.key === 'overnight')
      ? {
          startInstant: closed.start * 1000,
          endInstant: closed.end * 1000,
          ratio: (closed.end - closed.start) / duration,
        }
      : undefined;
  return {
    segments,
    rows: config.sessions.map((session) => ({
      key: sessionKeyFromConfig(session.key),
      description: session.description,
    })),
    activeRow,
    currentSessionKey: segments.find(
      (segment) => segment.startInstant <= nowMs && nowMs < segment.endInstant,
    )?.key,
    closedStartInstant: closed ? closed.start * 1000 : undefined,
    closedEndInstant: closed ? closed.end * 1000 : undefined,
    dailyClosure,
  };
}

/**
 * Device time-zone label like "UTC+8" / "UTC-5:30" / "UTC+0", derived from the
 * runtime's own offset so it always matches how instants render locally.
 */
export function getDeviceUtcOffsetLabel(now: Date = new Date()): string {
  const offsetMinutes = -now.getTimezoneOffset();
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `UTC${sign}${hours}${
    minutes ? `:${String(minutes).padStart(2, '0')}` : ''
  }`;
}

/** Device-local "HH:mm" (24h, matching the design) for a UTC instant. */
export function formatInstantAsLocalHHmm(instantMs: number): string {
  const d = new Date(instantMs);
  return `${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}

export function usMarketSessionKeyFromBackendSession(
  session: IFetchUSMarketStatusResult['session'] | undefined,
): EUSMarketSessionKey | undefined {
  switch (session) {
    case 'PRE_MARKET':
      return EUSMarketSessionKey.PreMarket;
    case 'REGULAR':
      return EUSMarketSessionKey.Regular;
    case 'POST_MARKET':
      return EUSMarketSessionKey.PostMarket;
    case 'OVERNIGHT':
      return EUSMarketSessionKey.Overnight;
    default:
      return undefined;
  }
}

/**
 * Display status of a tokenized stock: the four US sessions plus
 * closed/halted, and "24/7" for tokens that keep trading through a
 * market-wide closure. The badge describes the UNDERLYING market state —
 * trading availability is decided by the quote path (providers may still
 * fill orders while the market is closed or halted, OK-58986); Open247 is
 * the one exception, surfacing that a 7×24 instrument stays tradable on
 * weekends/holidays instead of a discouraging "Closed".
 */
export enum EUSMarketStatusVariant {
  PreMarket = 'preMarket',
  Open = 'open',
  PostMarket = 'postMarket',
  Overnight = 'overnight',
  Closed = 'closed',
  Open247 = 'open247',
  /** Inter-session gap: the venue is switching session state (1–5 min). */
  AwaitingOpen = 'awaitingOpen',
  Halted = 'halted',
  /** The selected token can trade now (token price mode only). */
  TokenTradable = 'tokenTradable',
}

/**
 * Identifies Ondo sources for issuer-specific token behavior. Some Ondo
 * stocks report a legacy 'coingecko' source; the alias list lives in
 * `normalizeStockIssuer` (kit's `isOndoStockSource` delegates here).
 */
export function isOndoUSMarketStock(
  source: string | undefined | null,
): boolean {
  return normalizeStockIssuer(source ?? undefined) === 'ondo';
}

/** The schedule describes the market; stock/token flags retain their own meaning. */
export function resolveUSMarketStatusVariant({
  isUSListing,
  isOpen,
  isPaused,
  status,
  marketTradingHours,
  session,
}: {
  isUSListing?: boolean;
  isOpen?: boolean;
  isPaused?: boolean;
  status?: IFetchUSMarketStatusResult;
  marketTradingHours?: IUSMarketTradingHours;
  /**
   * The session a caller already resolved for the price beside the chip. It
   * stands in for the live status, which is polled apart and can name another
   * session or be missing.
   */
  session?: `${EUSMarketSessionKey}`;
}): EUSMarketStatusVariant | undefined {
  if (isUSListing === false) return undefined;
  if (isPaused || marketTradingHours?.activeRow === 'halts') {
    return EUSMarketStatusVariant.Halted;
  }
  if (isOpen === undefined) return undefined;
  if (!isOpen) return EUSMarketStatusVariant.Closed;
  const closureVariant = isUSListing
    ? EUSMarketStatusVariant.Closed
    : EUSMarketStatusVariant.Open247;
  let key: IUSTradingHoursRow | undefined = marketTradingHours?.activeRow;
  // A live status remains useful while configuration is loading or expired.
  if (!key && session) {
    key = session as EUSMarketSessionKey;
  } else if (!key && status && !status.unavailable) {
    key =
      !status.open || status.session === 'CLOSED'
        ? 'closed'
        : usMarketSessionKeyFromBackendSession(status.session);
  }
  switch (key) {
    case 'closed':
      return closureVariant;
    case EUSMarketSessionKey.PreMarket:
      return EUSMarketStatusVariant.PreMarket;
    case EUSMarketSessionKey.Regular:
      return EUSMarketStatusVariant.Open;
    case EUSMarketSessionKey.PostMarket:
      return EUSMarketStatusVariant.PostMarket;
    case EUSMarketSessionKey.Overnight:
      return EUSMarketStatusVariant.Overnight;
    default:
      return undefined;
  }
}

const ALWAYS_OPEN_TRADING_DAYS_PATTERN = /^7\s*[x×]\s*24$/i;

/** Backend sends the always-open window as "7 × 24". */
export function isAlwaysOpenTradingDays(days: string | undefined): boolean {
  return ALWAYS_OPEN_TRADING_DAYS_PATTERN.test(days?.trim() ?? '');
}

export type IStockTokenTradingHours = {
  days?: string;
  isMarketOpen?: boolean;
  isPaused?: boolean;
};

/**
 * Status of the selected token itself, used when the detail page shows the
 * token price. A single selected token follows a single rule, so unlike the
 * market chip this states whether that token trades now:
 *   - paused or otherwise not tradable (disabled, inactive) → Halted;
 *   - an explicit `isMarketOpen: false` → Closed, whatever the schedule says;
 *   - 7×24 → TokenTradable;
 *   - otherwise (Ondo 24/5) the token's own `isMarketOpen` decides, since it
 *     describes this token rather than the listing;
 *   - only without that flag does the token fall back to the US sessions: a
 *     market-wide closure → Closed, otherwise TokenTradable.
 * Returns undefined without token trading hours, so the caller can fall back
 * to the underlying market status.
 */
export function resolveStockTokenStatusVariant({
  tradingHours,
  isPaused,
  isTradingDisabled,
  status,
  marketTradingHours,
}: {
  tradingHours?: IStockTokenTradingHours;
  isPaused?: boolean;
  /** The token is disabled or inactive, so it cannot trade on any schedule. */
  isTradingDisabled?: boolean;
  status?: IFetchUSMarketStatusResult;
  marketTradingHours?: IUSMarketTradingHours;
}): EUSMarketStatusVariant | undefined {
  if (!tradingHours) {
    return undefined;
  }
  if (isPaused || isTradingDisabled || tradingHours.isPaused) {
    return EUSMarketStatusVariant.Halted;
  }
  if (tradingHours.isMarketOpen === false) {
    return EUSMarketStatusVariant.Closed;
  }
  if (isAlwaysOpenTradingDays(tradingHours.days)) {
    return EUSMarketStatusVariant.TokenTradable;
  }
  if (tradingHours.isMarketOpen === true) {
    return EUSMarketStatusVariant.TokenTradable;
  }
  const marketVariant = resolveUSMarketStatusVariant({
    // A 24/5 token is closed whenever the US market is, so it reads like a
    // US listing: a market-wide closure is Closed, never Open247.
    isUSListing: true,
    isOpen: true,
    status,
    marketTradingHours,
  });
  switch (marketVariant) {
    case EUSMarketStatusVariant.Closed:
    case EUSMarketStatusVariant.Halted:
    case undefined:
      return marketVariant;
    default:
      return EUSMarketStatusVariant.TokenTradable;
  }
}

/** Per-stock halts overlay the market schedule without changing its windows. */
export function resolveUSTradingHoursActiveRow({
  isPaused,
  tradingHours,
}: {
  isPaused?: boolean;
  tradingHours: IUSMarketTradingHours;
}): IUSTradingHoursRow {
  return isPaused ? 'halts' : tradingHours.activeRow;
}

export interface IUSMarketNextOpenCountdown {
  days: number;
  hours: number;
  minutes: number;
  totalMinutes: number;
}

/**
 * Time left until the market reopens, for the "closed" status label.
 *
 * `nextOpenTime` wins over `nextOpenMinutes`: the minute count is a snapshot
 * taken when the response was built, so it drifts as the payload ages between
 * polls, while the timestamp stays correct however stale the response is. The
 * minute count is only the fallback for a payload that omits the timestamp,
 * and it is anchored to `nextOpenMinutesObservedAt` so it still ticks down
 * between polls instead of repeating the snapshot forever.
 *
 * Rounds up, so the final partial minute reads "1m" rather than counting down
 * to a "0m" that would claim the market is already open. Returns undefined
 * once the moment has passed (or with nothing usable to measure) so callers
 * render no countdown instead of a negative one.
 */
export function getUSMarketNextOpenCountdown({
  nextOpenTime,
  nextOpenMinutes,
  nextOpenMinutesObservedAt,
  now = Date.now(),
}: {
  nextOpenTime?: string;
  nextOpenMinutes?: number;
  /** When the `nextOpenMinutes` snapshot was taken. */
  nextOpenMinutesObservedAt?: number;
  now?: number;
}): IUSMarketNextOpenCountdown | undefined {
  let totalMinutes: number | undefined;

  if (nextOpenTime) {
    const openAt = new Date(nextOpenTime).getTime();
    if (Number.isFinite(openAt)) {
      totalMinutes = Math.ceil((openAt - now) / MINUTE_MS);
    }
  }

  if (
    totalMinutes === undefined &&
    typeof nextOpenMinutes === 'number' &&
    Number.isFinite(nextOpenMinutes)
  ) {
    const elapsedMinutes =
      typeof nextOpenMinutesObservedAt === 'number' &&
      Number.isFinite(nextOpenMinutesObservedAt)
        ? Math.max(0, now - nextOpenMinutesObservedAt) / MINUTE_MS
        : 0;
    totalMinutes = Math.ceil(nextOpenMinutes - elapsedMinutes);
  }

  if (totalMinutes === undefined || totalMinutes <= 0) {
    return undefined;
  }

  return {
    days: Math.floor(totalMinutes / MINUTES_PER_DAY),
    hours: Math.floor((totalMinutes % MINUTES_PER_DAY) / 60),
    minutes: totalMinutes % 60,
    totalMinutes,
  };
}

export type IUSTradingHoursCountdownKind =
  | 'sessionStarts'
  | 'sessionEnds'
  | 'marketCloses'
  | 'marketOpens';

export interface IUSTradingHoursCountdown {
  kind: IUSTradingHoursCountdownKind;
  /** UTC ms the countdown runs to. */
  targetInstant: number;
  /**
   * The session that starts (`sessionStarts`) or ends (`sessionEnds`) at the
   * target. Absent for `marketCloses`, which ends the trading week.
   */
  segment?: IUSMarketSessionSegment;
}

/** Count down only to boundaries explicitly supplied by the server. */
export function getUSTradingHoursCountdown({
  activeRow,
  tradingHours,
  now = new Date(),
}: {
  activeRow: IUSTradingHoursRow;
  tradingHours: IUSMarketTradingHours;
  now?: Date;
}): IUSTradingHoursCountdown | undefined {
  const nowMs = now.getTime();
  if (activeRow === 'halts') return undefined;
  const next = tradingHours.segments
    .filter((segment) => segment.startInstant > nowMs)
    .toSorted((a, b) => a.startInstant - b.startInstant)[0];
  if (activeRow === 'closed') {
    const targetInstant = tradingHours.closedEndInstant;
    if (targetInstant === undefined || targetInstant <= nowMs) return undefined;
    return next?.startInstant === targetInstant
      ? { kind: 'sessionStarts', targetInstant, segment: next }
      : { kind: 'marketOpens', targetInstant };
  }
  const current = tradingHours.segments.find(
    (segment) => segment.key === activeRow,
  );
  if (!current || nowMs < current.startInstant || nowMs >= current.endInstant)
    return undefined;
  if (activeRow === EUSMarketSessionKey.Regular) {
    return {
      kind: 'sessionEnds',
      targetInstant: current.endInstant,
      segment: current,
    };
  }
  if (tradingHours.closedStartInstant === current.endInstant) {
    return { kind: 'marketCloses', targetInstant: current.endInstant };
  }
  return next
    ? {
        kind: 'sessionStarts',
        targetInstant: next.startInstant,
        segment: next,
      }
    : undefined;
}
