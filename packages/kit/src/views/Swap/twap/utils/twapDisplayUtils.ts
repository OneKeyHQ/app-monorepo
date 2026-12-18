import BigNumber from 'bignumber.js';
import { isToday } from 'date-fns';

import type { IBadgeType } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import {
  countLeadingZeroDecimals,
  formatBalance,
  formatLocalizedNumberString,
} from '@onekeyhq/shared/src/utils/numberUtils';
import {
  getSwapTwapDuration,
  getSwapTwapOrderProgress,
  getSwapTwapTopUpAmount,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapDurationUnit } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  SWAP_TWAP_MAX_PARTS,
  SWAP_TWAP_MIN_PARTS,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderPart,
  ISwapTwapOrderState,
  ISwapTwapQuoteResult,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import type { IntlShape } from 'react-intl';

export const COW_SWAP_PROVIDER_NAME = 'Cow Swap';
export const COW_SWAP_DEFAULT_LOGO_URI =
  'https://uni.onekey-asset.com/static/logo/CowSwapLogo.png';

const USD_STABLE_SYMBOLS = new Set([
  'USDC',
  'USDT',
  'DAI',
  'USDS',
  'USDE',
  'PYUSD',
  'FDUSD',
  'USDC.E',
  'USDBC',
]);

export function isTwapUsdStableToken(symbol?: string): boolean {
  if (!symbol) return false;
  return USD_STABLE_SYMBOLS.has(symbol.trim().toUpperCase());
}

export function formatTwapNumber(
  value: BigNumber.Value | undefined,
  decimals = 6,
): string {
  const bn = new BigNumber(value ?? '');
  if (!bn.isFinite()) return '0';
  if (bn.isZero()) return '0';
  const rounded = bn.decimalPlaces(decimals, BigNumber.ROUND_HALF_UP);
  const formatted = formatBalance(rounded.toFixed());
  return formatted.formattedValue || rounded.toFixed();
}

// A price below one keeps four digits past its leading zeros, so a cheap
// token's price never rounds to 0.
export function formatTwapPrice(value: BigNumber, decimals: number): string {
  return formatTwapNumber(
    value,
    Math.max(decimals, countLeadingZeroDecimals(value) + 4),
  );
}

export function formatTwapAtomAmount(
  atomAmount: string | undefined,
  decimals: number,
  displayDecimals = 6,
): string {
  const bn = new BigNumber(atomAmount ?? '0').shiftedBy(-decimals);
  return formatTwapNumber(bn, displayDecimals);
}

export function resolveTwapFromToRate({
  fromToken,
  toToken,
  instantRate,
  fromAmount,
  toAmount,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  instantRate?: string;
  fromAmount?: string;
  toAmount?: string;
}): BigNumber | undefined {
  const directRate = new BigNumber(instantRate ?? '');
  if (directRate.isFinite() && directRate.gt(0)) {
    return directRate;
  }
  const fromBN = new BigNumber(fromAmount ?? '');
  const toBN = new BigNumber(toAmount ?? '');
  if (fromBN.isFinite() && fromBN.gt(0) && toBN.isFinite() && toBN.gt(0)) {
    return toBN.dividedBy(fromBN);
  }
  const fromPrice = new BigNumber(fromToken?.price ?? '');
  const toPrice = new BigNumber(toToken?.price ?? '');
  if (
    fromPrice.isFinite() &&
    fromPrice.gt(0) &&
    toPrice.isFinite() &&
    toPrice.gt(0)
  ) {
    return fromPrice.dividedBy(toPrice);
  }
  return undefined;
}

export function formatTwapCurrentRate({
  fromToken,
  toToken,
  instantRate,
  fromAmount,
  toAmount,
  inverted,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  instantRate?: string;
  fromAmount?: string;
  toAmount?: string;
  inverted?: boolean;
}): string | undefined {
  if (!fromToken || !toToken) return undefined;
  const fromToRate = resolveTwapFromToRate({
    fromToken,
    toToken,
    instantRate,
    fromAmount,
    toAmount,
  });
  if (!fromToRate || !fromToRate.isFinite() || fromToRate.lte(0)) {
    return undefined;
  }
  const defaultBaseIsTo =
    isTwapUsdStableToken(fromToken.symbol) &&
    !isTwapUsdStableToken(toToken.symbol);
  const showToAsBase = inverted ? !defaultBaseIsTo : defaultBaseIsTo;
  if (showToAsBase) {
    const inverse = new BigNumber(1).dividedBy(fromToRate);
    return `1 ${toToken.symbol} = ${formatTwapPrice(inverse, 6)} ${fromToken.symbol}`;
  }
  return `1 ${fromToken.symbol} = ${formatTwapPrice(fromToRate, 6)} ${toToken.symbol}`;
}

// Order prices are fromToken per toToken. When only the bought token is
// a stablecoin, flip the pair to put it on the right and show a floor.
function getTwapPricePair(fromSymbol: string, toSymbol: string) {
  const flipped =
    isTwapUsdStableToken(toSymbol) && !isTwapUsdStableToken(fromSymbol);
  return {
    flipped,
    base: flipped ? fromSymbol : toSymbol,
    quote: flipped ? toSymbol : fromSymbol,
  };
}

function getTwapPartAmount(atoms: string, decimals: number) {
  const amount = new BigNumber(atoms);
  return amount.isInteger() && amount.gt(0)
    ? amount.shiftedBy(-decimals)
    : undefined;
}

export function formatTwapPriceBound({
  part,
  fromToken,
  toToken,
  compact = false,
}: {
  part?: Pick<ISwapTwapOrderState, 'partSellAmount' | 'minPartLimit'>;
  fromToken: Pick<ISwapToken, 'symbol' | 'decimals'>;
  toToken: Pick<ISwapToken, 'symbol' | 'decimals'>;
  compact?: boolean;
}): string | undefined {
  if (!part) return undefined;
  const sell = getTwapPartAmount(part.partSellAmount, fromToken.decimals);
  const minBuy = getTwapPartAmount(part.minPartLimit, toToken.decimals);
  if (!sell || !minBuy) return undefined;

  const { flipped, base, quote } = getTwapPricePair(
    fromToken.symbol,
    toToken.symbol,
  );
  const numerator = flipped ? minBuy : sell;
  const denominator = flipped ? sell : minBuy;

  // Keep four digits past leading zeros without first dividing. At equal
  // exponents the numerator may already reach the denominator (1/100 vs 1/101).
  const gap = Math.max(0, (denominator.e ?? 0) - (numerator.e ?? 0));
  const leadingZeros =
    gap > 0 && numerator.shiftedBy(gap).gte(denominator) ? gap - 1 : gap;
  const decimals = Math.max(compact ? 4 : 6, leadingZeros + 4);

  // Truncate a floor. Raise a cap by one display unit only for a remainder.
  const scaled = numerator.shiftedBy(decimals);
  const units = scaled.dividedToIntegerBy(denominator);
  const rounded =
    !flipped && units.times(denominator).lt(scaled) ? units.plus(1) : units;
  const price = formatLocalizedNumberString(
    rounded.shiftedBy(-decimals).toFixed(),
  );
  const bound = `${flipped ? '≥' : '≤'} ${price}`;
  return compact ? bound : `1 ${base} ${bound} ${quote}`;
}

export function getTwapDisplayPrice({
  fromPerTo,
  fromSymbol,
  toSymbol,
}: {
  fromPerTo: BigNumber.Value | undefined;
  fromSymbol: string;
  toSymbol: string;
}):
  | { price: BigNumber; base: string; quote: string; flipped: boolean }
  | undefined {
  const value = new BigNumber(fromPerTo ?? '');
  if (!value.isFinite() || value.lte(0)) return undefined;
  const pair = getTwapPricePair(fromSymbol, toSymbol);
  return {
    ...pair,
    price: pair.flipped ? new BigNumber(1).dividedBy(value) : value,
  };
}

const TWAP_DURATION_UNIT_MESSAGE_IDS: Record<
  ISwapTwapDurationUnit,
  ETranslations
> = {
  minute: ETranslations.swap_twap_duration_minutes__title,
  hour: ETranslations.swap_twap_duration_hours__title,
  day: ETranslations.swap_twap_duration_days__title,
  week: ETranslations.swap_twap_duration_weeks__title,
};

// Localized duration split around the number, so the number can be styled on
// its own while the spacing stays whatever the language's copy uses
// ("1h" in English, "1 小时" in Chinese).
export function getTwapDurationLabelParts(
  intl: IntlShape,
  seconds: number,
): { prefix: string; count: string; suffix: string } {
  const duration = getSwapTwapDuration(seconds);
  const { unit } = duration;
  // The decimal mark follows the language too ("4,2 j" in French).
  const count = intl.formatNumber(Number(duration.count), {
    maximumFractionDigits: 1,
  });
  const label = intl.formatMessage(
    { id: TWAP_DURATION_UNIT_MESSAGE_IDS[unit] },
    { count },
  );
  const index = label.indexOf(count);
  if (index < 0) {
    return { prefix: '', count: label, suffix: '' };
  }
  return {
    prefix: label.slice(0, index),
    count,
    suffix: label.slice(index + count.length),
  };
}

export function formatTwapDuration(intl: IntlShape, seconds: number): string {
  const { prefix, count, suffix } = getTwapDurationLabelParts(intl, seconds);
  return `${prefix}${count}${suffix}`;
}

export interface ITwapSchedulePreviewRow {
  partNumber: number;
  // Time after the first part; undefined for the first part itself.
  offsetSeconds?: number;
  sellAmountText: string;
  buyEstimateText?: string;
}

export function buildTwapSchedulePreviewRows({
  fromToken,
  toToken,
  fromAmount,
  toAmount,
  instantRate,
  quote,
  numberOfParts,
  intervalSeconds,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromAmount?: string;
  toAmount?: string;
  instantRate?: string;
  quote?: ISwapTwapQuoteResult;
  numberOfParts: number;
  intervalSeconds: number;
}): ITwapSchedulePreviewRow[] {
  const safeParts = Math.max(
    SWAP_TWAP_MIN_PARTS,
    Math.min(
      SWAP_TWAP_MAX_PARTS,
      Number.isInteger(numberOfParts) ? numberOfParts : SWAP_TWAP_MIN_PARTS,
    ),
  );
  const cowTwap = quote?.quoteResultCtx?.cowTwap;
  const hasMatchingServerSchedule = Boolean(
    cowTwap &&
    cowTwap.numberOfParts === safeParts &&
    cowTwap.timeBetweenParts === intervalSeconds,
  );

  const sellSymbol = fromToken?.symbol ?? quote?.fromTokenInfo?.symbol ?? '';
  const buySymbol = toToken?.symbol ?? quote?.toTokenInfo?.symbol ?? '';

  if (hasMatchingServerSchedule && cowTwap) {
    const serverParts = cowTwap.numberOfParts;
    const serverIntervalSeconds = cowTwap.timeBetweenParts;
    const fromDecimals =
      quote?.fromTokenInfo?.decimals ?? fromToken?.decimals ?? 0;
    const toDecimals = quote?.toTokenInfo?.decimals ?? toToken?.decimals ?? 0;

    const partSellText = `${formatTwapAtomAmount(
      cowTwap.partSellAmount,
      fromDecimals,
      6,
    )} ${sellSymbol}`.trim();

    let serverPartBuy: BigNumber | null = null;
    const totalBuyAtoms = new BigNumber(
      quote?.quoteResultCtx?.cowSwapQuoteToAmount ?? '',
    );
    const totalBuyDecimal = new BigNumber(quote?.toAmount ?? toAmount ?? '');
    if (totalBuyAtoms.isFinite() && totalBuyAtoms.gt(0)) {
      serverPartBuy = totalBuyAtoms
        .dividedBy(serverParts)
        .shiftedBy(-toDecimals);
    } else if (totalBuyDecimal.isFinite() && totalBuyDecimal.gt(0)) {
      serverPartBuy = totalBuyDecimal.dividedBy(serverParts);
    }
    const partBuyText =
      serverPartBuy && buySymbol
        ? `${formatTwapNumber(serverPartBuy, 6)} ${buySymbol}`
        : undefined;

    return Array.from({ length: serverParts }, (_, index) => ({
      partNumber: index + 1,
      offsetSeconds: index === 0 ? undefined : index * serverIntervalSeconds,
      sellAmountText: partSellText,
      buyEstimateText: partBuyText,
    }));
  }

  // Fallback only when the server quote did not generate `cowTwap` (e.g. while
  // loading or when `/swap/v1/quote` returned an error without schedule data).
  const totalSell = new BigNumber(quote?.fromAmount ?? fromAmount ?? '0');
  const validSell = totalSell.isFinite() && totalSell.gt(0) ? totalSell : null;
  const resolvedToAmount = quote?.toAmount ?? toAmount;
  const resolvedInstantRate = quote?.instantRate ?? instantRate;
  const rate = resolveTwapFromToRate({
    fromToken,
    toToken,
    instantRate: resolvedInstantRate,
    fromAmount: quote?.fromAmount ?? fromAmount,
    toAmount: resolvedToAmount,
  });
  const totalBuy = new BigNumber(resolvedToAmount ?? '');
  let resolvedTotalBuy: BigNumber | null = null;
  if (totalBuy.isFinite() && totalBuy.gt(0)) {
    resolvedTotalBuy = totalBuy;
  } else if (validSell && rate) {
    resolvedTotalBuy = validSell.multipliedBy(rate);
  }

  const partSellText =
    validSell && sellSymbol
      ? `${formatTwapNumber(validSell.dividedBy(safeParts), 6)} ${sellSymbol}`
      : `0 ${sellSymbol}`.trim();
  const partBuyText =
    resolvedTotalBuy && buySymbol
      ? `${formatTwapNumber(resolvedTotalBuy.dividedBy(safeParts), 6)} ${buySymbol}`
      : undefined;

  return Array.from({ length: safeParts }, (_, index) => ({
    partNumber: index + 1,
    offsetSeconds: index === 0 ? undefined : index * intervalSeconds,
    sellAmountText: partSellText,
    buyEstimateText: partBuyText,
  }));
}

function formatTwapTimeHHmm(unixSeconds: number): string {
  return formatDate(new Date(unixSeconds * 1000), {
    onlyTime: true,
    hideSeconds: true,
  });
}

export function formatTwapDateTime(unixSeconds: number): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return '--';
  return formatDate(new Date(unixSeconds * 1000), {
    hideYear: true,
    hideSeconds: true,
  });
}

// Groups by the day an order was placed, as Swap & Bridge history does.
export function groupTwapOrdersByDay<
  T extends Pick<ISwapTwapLocalOrder, 'createdAt'>,
>(orders: T[]): { title: string; orders: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const order of orders) {
    // Without a placed time, not the 1970 the zero would read as.
    const title =
      order.createdAt > 0
        ? formatDate(new Date(order.createdAt), { hideTimeForever: true })
        : '--';
    const group = groups.get(title);
    if (group) {
      group.push(order);
    } else {
      groups.set(title, [order]);
    }
  }
  return Array.from(groups, ([title, items]) => ({ title, orders: items }));
}

// A time without a date reads as today's. Once any part is on another day, every
// part gets its date so that the rows stay comparable.
export function formatTwapPartTimes(unixSeconds: number[]): string[] {
  const isAllToday = unixSeconds.every((seconds) => isToday(seconds * 1000));
  return unixSeconds.map(isAllToday ? formatTwapTimeHHmm : formatTwapDateTime);
}

// Only the largest unit: two units overflow the cell on phones in most
// languages.
function formatTwapCountdownDuration(intl: IntlShape, seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const hours = Math.round(seconds / 3600);
  let unit: ISwapTwapDurationUnit = 'minute';
  let count = minutes;
  if (hours >= 24) {
    unit = 'day';
    count = Math.round(seconds / 86_400);
  } else if (minutes >= 60) {
    unit = 'hour';
    count = hours;
  }
  const label = intl.formatMessage(
    { id: TWAP_DURATION_UNIT_MESSAGE_IDS[unit] },
    { count: intl.formatNumber(count) },
  );
  return seconds < 60 ? `<${label}` : label;
}

export function formatTwapNextPartCountdown({
  intl,
  validFromSeconds,
  nowMs = Date.now(),
}: {
  intl: IntlShape;
  validFromSeconds?: number;
  nowMs?: number;
}): string {
  if (!validFromSeconds || !Number.isFinite(validFromSeconds)) {
    return '--';
  }
  // A pending part whose window has opened is in progress, not upcoming.
  if (validFromSeconds * 1000 <= nowMs) {
    return intl.formatMessage({ id: ETranslations.Limit_order_status_open });
  }
  // Only the time left: each part's row already shows its time.
  const secondsLeft = Math.floor(validFromSeconds - nowMs / 1000);
  return intl.formatMessage(
    { id: ETranslations.swap_twap_next_part_in__desc },
    { duration: formatTwapCountdownDuration(intl, secondsLeft) },
  );
}

export function getTwapOrderStatusBadgeConfig(status: ESwapTwapOrderStatus): {
  badgeType: IBadgeType;
  labelKey: ETranslations;
} {
  switch (status) {
    case ESwapTwapOrderStatus.FILLED:
      return {
        badgeType: 'success',
        labelKey: ETranslations.Limit_order_status_filled,
      };
    case ESwapTwapOrderStatus.PARTIALLY_FILLED:
      return {
        badgeType: 'warning',
        labelKey: ETranslations.Limit_order_history_status_partially_filled,
      };
    case ESwapTwapOrderStatus.EXPIRED:
      return {
        badgeType: 'warning',
        labelKey: ETranslations.Limit_order_status_expired,
      };
    case ESwapTwapOrderStatus.CANCELLED:
      return {
        badgeType: 'critical',
        labelKey: ETranslations.Limit_order_status_cancelled,
      };
    case ESwapTwapOrderStatus.OPEN:
    default:
      return {
        badgeType: 'info',
        labelKey: ETranslations.Limit_order_status_open,
      };
  }
}

// The endpoint keeps a part pending until it fills, also once its window
// opens. Past its window the outcome is the endpoint's to report, so the part
// stays pending until it does.
export function getTwapPartDisplayStatus(
  part: Pick<ISwapTwapOrderPart, 'status' | 'validFrom' | 'validTo'>,
  nowMs: number,
): ESwapTwapPartStatus {
  if (
    part.status !== ESwapTwapPartStatus.PENDING &&
    part.status !== ESwapTwapPartStatus.OPEN
  ) {
    return part.status;
  }
  return part.validFrom * 1000 <= nowMs && !isTwapPartWindowClosed(part, nowMs)
    ? ESwapTwapPartStatus.OPEN
    : ESwapTwapPartStatus.PENDING;
}

function isTwapPartWindowClosed(
  part: Pick<ISwapTwapOrderPart, 'validTo'>,
  nowMs: number,
): boolean {
  return part.validTo > 0 && part.validTo * 1000 <= nowMs;
}

// The window determines which part to show, never how many have settled.
function getTwapDisplayPart(state: ISwapTwapOrderState, nowMs: number) {
  return state.parts.find(
    (part) =>
      (part.status === ESwapTwapPartStatus.PENDING ||
        part.status === ESwapTwapPartStatus.OPEN) &&
      !isTwapPartWindowClosed(part, nowMs),
  );
}

export function getTwapDisplayProgress(
  state: ISwapTwapOrderState,
  nowMs = Date.now(),
) {
  const progress = getSwapTwapOrderProgress(state);
  if (!state.parts.length) return progress;
  const part = getTwapDisplayPart(state, nowMs);
  return {
    ...progress,
    currentPartIndex: part?.index ?? state.numberOfParts,
    nextPartTime: part?.validFrom,
  };
}

export function getNextTwapWindowTime(
  orders: ISwapTwapLocalOrder[],
  nowMs: number,
) {
  let nextMs = Infinity;
  for (const order of orders) {
    const part = getTwapDisplayPart(
      resolveTwapEffectiveOrderState(order),
      nowMs,
    );
    if (part) {
      const start = part.validFrom * 1000;
      const boundary = start > nowMs ? start : part.validTo * 1000;
      if (boundary > nowMs) nextMs = Math.min(nextMs, boundary);
    }
  }
  return nextMs;
}

export function getTwapPartStatusBadgeConfig(
  status: ESwapTwapPartStatus,
  hasWarning = false,
): {
  badgeType: IBadgeType;
  labelKey: ETranslations;
} {
  switch (status) {
    case ESwapTwapPartStatus.FILLED:
      return {
        badgeType: 'success',
        labelKey: ETranslations.Limit_order_status_filled,
      };
    case ESwapTwapPartStatus.SKIPPED:
      return {
        badgeType: 'warning',
        labelKey: ETranslations.label_skipped,
      };
    case ESwapTwapPartStatus.OPEN:
      return {
        badgeType: hasWarning ? 'warning' : 'info',
        labelKey: ETranslations.Limit_order_status_open,
      };
    case ESwapTwapPartStatus.CANCELLED:
      return {
        badgeType: 'default',
        labelKey: ETranslations.Limit_order_status_cancelled,
      };
    case ESwapTwapPartStatus.PENDING:
    default:
      return {
        badgeType: hasWarning ? 'warning' : 'default',
        labelKey: ETranslations.global_pending,
      };
  }
}

export interface ITwapNextPartWarning {
  kind: 'balance' | 'allowance';
  partNumber: number;
  // Funds must arrive by then or the part is skipped.
  deadline: number;
  deficitDisplayAmount: string;
  unsoldAmount: string;
}

// The order list and the order details word a warning the same way.
export function formatTwapNextPartWarning({
  intl,
  warning,
  tokenSymbol,
}: {
  intl: IntlShape;
  warning: ITwapNextPartWarning;
  tokenSymbol: string;
}): { title: string; description: string } {
  const isBalance = warning.kind === 'balance';
  return {
    title: intl.formatMessage(
      {
        id: isBalance
          ? ETranslations.swap_twap_insufficient_balance_for_part__title
          : ETranslations.swap_twap_insufficient_allowance_for_part__title,
      },
      { token: tokenSymbol, number: warning.partNumber },
    ),
    description: intl.formatMessage(
      {
        id: isBalance
          ? ETranslations.swap_twap_insufficient_balance_for_part__desc
          : ETranslations.swap_twap_insufficient_allowance_for_part__desc,
      },
      {
        amount: warning.deficitDisplayAmount,
        time: formatTwapPartTimes([warning.deadline])[0],
      },
    ),
  };
}

export function evaluateTwapNextPartWarning({
  order,
  walletBalance,
  allowance,
  retainedAllowance,
  nowMs = Date.now(),
}: {
  order: ISwapTwapLocalOrder;
  walletBalance?: string;
  allowance?: string;
  // What other open orders still need from the same allowance.
  retainedAllowance: string;
  nowMs?: number;
}): ITwapNextPartWarning | undefined {
  const state = order.lastState;
  const unsoldAmount = getSwapTwapTopUpAmount(order);
  if (!state || unsoldAmount === undefined) {
    return undefined;
  }
  // A part whose window has closed can no longer be funded.
  const nextPendingPart: ISwapTwapOrderPart | undefined = state.parts.find(
    (part) =>
      part.status === ESwapTwapPartStatus.PENDING &&
      !isTwapPartWindowClosed(part, nowMs),
  );
  if (!nextPendingPart) {
    return undefined;
  }
  // A part that has started can still fill until its window closes.
  const deadline =
    getTwapPartDisplayStatus(nextPendingPart, nowMs) ===
    ESwapTwapPartStatus.OPEN
      ? nextPendingPart.validTo
      : nextPendingPart.validFrom;
  const decimals = order.fromToken.decimals;
  const partSellDecimal = new BigNumber(state.partSellAmount).shiftedBy(
    -decimals,
  );
  if (!partSellDecimal.isFinite() || partSellDecimal.lte(0)) {
    return undefined;
  }

  if (walletBalance !== undefined && walletBalance !== '') {
    const balanceBN = new BigNumber(walletBalance);
    if (balanceBN.isFinite() && balanceBN.lt(partSellDecimal)) {
      const deficit = partSellDecimal.minus(BigNumber.max(balanceBN, 0));
      return {
        kind: 'balance',
        partNumber: nextPendingPart.index,
        deadline,
        deficitDisplayAmount: `${formatTwapNumber(deficit, 6)} ${order.fromToken.symbol}`,
        unsoldAmount,
      };
    }
  }

  if (
    !order.fromToken.isNative &&
    allowance !== undefined &&
    allowance !== ''
  ) {
    const allowanceBN = new BigNumber(allowance);
    if (allowanceBN.isFinite() && allowanceBN.lt(partSellDecimal)) {
      return {
        kind: 'allowance',
        partNumber: nextPendingPart.index,
        deadline,
        // An approval replaces the allowance, so it has to cover every order.
        // It is granted as shown: no rounding, no abbreviation.
        deficitDisplayAmount: `${formatLocalizedNumberString(new BigNumber(unsoldAmount).plus(retainedAllowance).toFixed())} ${order.fromToken.symbol}`,
        unsoldAmount,
      };
    }
  }

  return undefined;
}

export function resolveTwapEffectiveOrderState(
  order: ISwapTwapLocalOrder,
): ISwapTwapOrderState {
  if (order.lastState) {
    return order.lastState;
  }
  const totalAtoms = new BigNumber(order.fromTokenAmount || '0')
    .shiftedBy(order.fromToken.decimals)
    .integerValue(BigNumber.ROUND_FLOOR);
  const safeTotal =
    totalAtoms.isFinite() && totalAtoms.gt(0) ? totalAtoms : new BigNumber(0);
  const partAtoms = safeTotal.dividedToIntegerBy(
    Math.max(1, order.numberOfParts),
  );
  const t0 = Math.floor(order.createdAt / 1000);
  const parts: ISwapTwapOrderPart[] = Array.from(
    { length: order.numberOfParts },
    (_, idx) => ({
      index: idx + 1,
      validFrom: t0 + idx * order.timeBetweenParts,
      validTo: t0 + (idx + 1) * order.timeBetweenParts,
      orderUid: '',
      status:
        idx === 0 ? ESwapTwapPartStatus.OPEN : ESwapTwapPartStatus.PENDING,
      sellAmount: partAtoms.toFixed(0),
      buyAmount: '0',
      executedSellAmount: '0',
      executedBuyAmount: '0',
    }),
  );
  return {
    singleOrderHash: order.id,
    // A broadcast cancel is pending until the indexed order confirms it.
    active: null,
    status: ESwapTwapOrderStatus.OPEN,
    numberOfParts: order.numberOfParts,
    timeBetweenParts: order.timeBetweenParts,
    filledParts: 0,
    totalSellAmount: safeTotal.toFixed(0),
    executedSellAmount: '0',
    executedBuyAmount: '0',
    partSellAmount: partAtoms.toFixed(0),
    minPartLimit: '0',
    t0,
    endTime: t0 + order.numberOfParts * order.timeBetweenParts,
    sellToken: order.fromToken.contractAddress,
    buyToken: order.toToken.contractAddress,
    receiver: order.userAddress,
    parts,
  };
}
