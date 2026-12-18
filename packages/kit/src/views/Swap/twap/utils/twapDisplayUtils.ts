import BigNumber from 'bignumber.js';
import { differenceInCalendarDays, isSameDay } from 'date-fns';

import type { IBadgeType } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import {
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
    return `1 ${toToken.symbol} = ${formatTwapNumber(inverse, 6)} ${fromToken.symbol}`;
  }
  return `1 ${fromToken.symbol} = ${formatTwapNumber(fromToRate, 6)} ${toToken.symbol}`;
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

export function formatTwapScheduleSummary(
  intl: IntlShape,
  {
    numberOfParts,
    intervalSeconds,
  }: { numberOfParts: number; intervalSeconds: number },
): string {
  // The first part starts immediately. Only the order expiry includes the last window.
  const lastPartOffset = (numberOfParts - 1) * intervalSeconds;
  return intl.formatMessage(
    { id: ETranslations.swap_twap_schedule_summary__desc },
    {
      count: numberOfParts,
      interval: formatTwapDuration(intl, intervalSeconds),
      duration: formatTwapDuration(intl, lastPartOffset),
    },
  );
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

// A time without a date reads as today's. Once any part is on another day, every
// part gets its date so that the rows stay comparable.
export function formatTwapPartTimes(
  unixSeconds: number[],
  nowMs = Date.now(),
): string[] {
  const isAllToday = unixSeconds.every((seconds) =>
    isSameDay(seconds * 1000, nowMs),
  );
  return unixSeconds.map(isAllToday ? formatTwapTimeHHmm : formatTwapDateTime);
}

// Only the largest unit: the clock time shown next to it carries the rest, and
// two units overflow the cell on phones in most languages. That time has no
// date, so days are calendar days.
function formatTwapCountdownDuration(
  intl: IntlShape,
  seconds: number,
  days: number,
): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const hours = Math.round(seconds / 3600);
  let unit: ISwapTwapDurationUnit = 'minute';
  let count = minutes;
  if (hours >= 24 && days > 0) {
    unit = 'day';
    count = days;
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
  const secondsLeft = Math.max(0, Math.floor(validFromSeconds - nowMs / 1000));
  const calendarDays = differenceInCalendarDays(validFromSeconds * 1000, nowMs);
  const countdown = intl.formatMessage(
    { id: ETranslations.swap_twap_next_part_in__desc },
    { duration: formatTwapCountdownDuration(intl, secondsLeft, calendarDays) },
  );
  return `${formatTwapTimeHHmm(validFromSeconds)} · ${countdown}`;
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

export function getTwapPartStatusBadgeConfig(
  status: ESwapTwapPartStatus | 'confirming',
  hasWarning = false,
): {
  badgeType: IBadgeType;
  labelKey: ETranslations;
} {
  switch (status) {
    case 'confirming':
      return {
        badgeType: 'default',
        labelKey: ETranslations.global_confirming,
      };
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
        badgeType: 'info',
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
  validFrom?: number;
  deficitDisplayAmount: string;
  unsoldAmount: string;
}

function getTwapPendingWindows(parts: ISwapTwapOrderPart[], nowMs: number) {
  const nowSeconds = Math.floor(nowMs / 1000);
  let upcoming: ISwapTwapOrderPart | undefined;
  let current: ISwapTwapOrderPart | undefined;
  let previous: ISwapTwapOrderPart | undefined;
  for (const part of parts) {
    // The API uses pending for both windows. Older snapshots can retain open.
    // validTo is inclusive. At a shared second the newer window takes over.
    const pending = part.status === ESwapTwapPartStatus.PENDING;
    if (pending && part.validFrom > nowSeconds) {
      if (!upcoming || part.validFrom < upcoming.validFrom) upcoming = part;
    } else if (
      (pending || part.status === ESwapTwapPartStatus.OPEN) &&
      part.validFrom <= nowSeconds
    ) {
      if (nowSeconds > part.validTo) {
        if (!previous || part.validFrom > previous.validFrom) previous = part;
      } else if (!current || part.validFrom > current.validFrom) {
        current = part;
      }
    }
  }
  return { upcoming, current, previous };
}

export function formatTwapWarningDescription(
  intl: IntlShape,
  warning: ITwapNextPartWarning,
  nowMs: number,
) {
  if (warning.validFrom === undefined) {
    const label = intl.formatMessage({
      id:
        warning.kind === 'balance'
          ? ETranslations.global_top_up
          : ETranslations.swap_twap_allowance_requested__title,
    });
    return `${label} · ${warning.deficitDisplayAmount}`;
  }
  return intl.formatMessage(
    {
      id:
        warning.kind === 'balance'
          ? ETranslations.swap_twap_insufficient_balance_for_part__desc
          : ETranslations.swap_twap_insufficient_allowance_for_part__desc,
    },
    {
      amount: warning.deficitDisplayAmount,
      time: formatTwapPartTimes([warning.validFrom], nowMs)[0],
    },
  );
}

export function evaluateTwapNextPartWarning({
  order,
  nowMs = Date.now(),
  walletBalance,
  allowance,
  retainedAllowance,
}: {
  order: ISwapTwapLocalOrder;
  nowMs?: number;
  walletBalance?: string;
  allowance?: string;
  // What other open orders still need from the same allowance.
  retainedAllowance: string;
}): ITwapNextPartWarning | undefined {
  const state = order.lastState;
  const unsoldAmount = getSwapTwapTopUpAmount(order);
  if (!state || unsoldAmount === undefined) {
    return undefined;
  }
  const { upcoming, current } = getTwapPendingWindows(state.parts, nowMs);
  // Keep the funding action during the last window without a past deadline.
  const target = upcoming ?? current;
  if (target?.status !== ESwapTwapPartStatus.PENDING) return undefined;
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
        partNumber: target.index,
        validFrom: upcoming?.validFrom,
        // Even a one-atom shortfall needs a nonzero top-up label.
        deficitDisplayAmount: `${formatLocalizedNumberString(deficit.toFixed())} ${order.fromToken.symbol}`,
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
        partNumber: target.index,
        validFrom: upcoming?.validFrom,
        // An approval replaces the allowance, so it has to cover every order.
        // It is granted as shown: no rounding, no abbreviation.
        deficitDisplayAmount: `${formatLocalizedNumberString(new BigNumber(unsoldAmount).plus(retainedAllowance).toFixed())} ${order.fromToken.symbol}`,
        unsoldAmount,
      };
    }
  }

  return undefined;
}

interface ITwapDisplayPart extends ISwapTwapOrderPart {
  status: ESwapTwapPartStatus;
}

interface ITwapDisplayState extends ISwapTwapOrderState {
  parts: ITwapDisplayPart[];
}

// This label belongs only to the row. Keep unresolved parts in the order's
// remaining count until the server reports the actual result.
export function getTwapPartRowStatus(part: ITwapDisplayPart, nowMs: number) {
  const nowSeconds = Math.floor(nowMs / 1000);
  if (
    (part.status === ESwapTwapPartStatus.PENDING &&
      part.validFrom <= nowSeconds) ||
    (part.status === ESwapTwapPartStatus.OPEN && part.validTo < nowSeconds)
  ) {
    return 'confirming';
  }
  return part.status;
}

function getTwapDisplayPartStatus(
  part: ISwapTwapOrderPart,
  current: ISwapTwapOrderPart | undefined,
): ESwapTwapPartStatus {
  switch (part.status) {
    case 'success':
      return ESwapTwapPartStatus.FILLED;
    case 'expired':
      return ESwapTwapPartStatus.SKIPPED;
    case 'canceled':
      return ESwapTwapPartStatus.CANCELLED;
    case ESwapTwapPartStatus.OPEN:
    case ESwapTwapPartStatus.PENDING:
      // Never reinterpret a settled snapshot or infer a fill from the clock.
      if (!current) return part.status;
      return part === current
        ? ESwapTwapPartStatus.OPEN
        : ESwapTwapPartStatus.PENDING;
    default:
      return part.status;
  }
}

export function resolveTwapEffectiveOrderState(
  order: ISwapTwapLocalOrder,
  nowMs = Date.now(),
): ITwapDisplayState {
  const state = order.lastState;
  if (state) {
    // The raw snapshot also drives funding and approval checks. Only project
    // its parts for the order list, detail and cancellation summary.
    const current =
      state.status === ESwapTwapOrderStatus.OPEN
        ? getTwapPendingWindows(state.parts, nowMs).current
        : undefined;
    return {
      ...state,
      parts: state.parts.map((part) => ({
        ...part,
        status: getTwapDisplayPartStatus(part, current),
      })),
    };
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
  const parts: ITwapDisplayPart[] = Array.from(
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

export function getTwapOrderDisplay(order: ISwapTwapLocalOrder, nowMs: number) {
  const state = resolveTwapEffectiveOrderState(order, nowMs);
  const progress = getSwapTwapOrderProgress(state);
  // The local plan is an estimate until the first indexed schedule arrives.
  if (
    !order.lastState?.parts.length ||
    state.status !== ESwapTwapOrderStatus.OPEN
  ) {
    return { state, progress };
  }
  const { current, upcoming, previous } = getTwapPendingWindows(
    order.lastState.parts,
    nowMs,
  );
  // Keep the last known part number while offline without inferring a fill.
  return {
    state,
    progress: {
      ...progress,
      currentPartIndex:
        (current ?? upcoming ?? previous)?.index ?? progress.currentPartIndex,
      nextPartTime: upcoming?.validFrom,
    },
  };
}
