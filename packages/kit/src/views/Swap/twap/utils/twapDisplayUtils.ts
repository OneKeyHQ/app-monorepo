import BigNumber from 'bignumber.js';
import { isToday } from 'date-fns';

import type { IBadgeType } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import {
  countLeadingZeroDecimals,
  formatLocalizedNumberString,
} from '@onekeyhq/shared/src/utils/numberUtils';
import {
  getSwapTwapDuration,
  getSwapTwapOrderProgress,
  getSwapTwapTopUpAmount,
  isValidTokenDecimals,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapDurationUnit } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  SWAP_TWAP_MAX_PARTS,
  SWAP_TWAP_MAX_PROTECTION_PERCENT,
  SWAP_TWAP_MIN_PARTS,
  SWAP_TWAP_MIN_PROTECTION_PERCENT,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapOrderPart,
  ISwapTwapOrderState,
  ISwapTwapQuoteResult,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { isSwapUsdStableSymbol } from '../../utils/swapStableSymbolUtils';

import type { IntlShape } from 'react-intl';

export const COW_SWAP_PROVIDER_NAME = 'Cow Swap';
export const COW_SWAP_DEFAULT_LOGO_URI =
  'https://uni.onekey-asset.com/static/logo/CowSwapLogo.png';

export function formatTwapNumber(
  value: BigNumber.Value | undefined,
  decimals = 6,
): string {
  const bn = new BigNumber(value ?? '');
  if (!bn.isFinite() || bn.isZero()) return '0';
  // Keep the balance display's four digits without its separate unit suffix.
  const digits = countLeadingZeroDecimals(bn) + Math.min(decimals, 4);
  return formatLocalizedNumberString(
    bn.decimalPlaces(digits, BigNumber.ROUND_HALF_UP).toFixed(),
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

// Keep rates as ratios until the display direction and precision are known.
function resolveTwapRateRatio({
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
}) {
  const directRate = new BigNumber(instantRate ?? '');
  if (directRate.isFinite() && directRate.gt(0)) {
    return { numerator: directRate, denominator: new BigNumber(1) };
  }
  const fromBN = new BigNumber(fromAmount ?? '');
  const toBN = new BigNumber(toAmount ?? '');
  if (fromBN.isFinite() && fromBN.gt(0) && toBN.isFinite() && toBN.gt(0)) {
    return { numerator: toBN, denominator: fromBN };
  }
  const fromPrice = new BigNumber(fromToken?.price ?? '');
  const toPrice = new BigNumber(toToken?.price ?? '');
  if (
    fromPrice.isFinite() &&
    fromPrice.gt(0) &&
    toPrice.isFinite() &&
    toPrice.gt(0)
  ) {
    return { numerator: fromPrice, denominator: toPrice };
  }
  return undefined;
}

function getTwapRatioText(
  numerator: BigNumber,
  denominator: BigNumber,
  rounding: 'nearest' | 'floor' | 'cap' = 'nearest',
  minDecimals = 4,
): string {
  // Keep four digits past leading zeros without first dividing. At equal
  // exponents the numerator may already reach the denominator (1/100 vs 1/101).
  const gap = Math.max(0, (denominator.e ?? 0) - (numerator.e ?? 0));
  const leadingZeros =
    gap > 0 && numerator.shiftedBy(gap).gte(denominator) ? gap - 1 : gap;
  const decimals = Math.max(minDecimals, leadingZeros + 4);
  const scaled = numerator.shiftedBy(decimals);
  const units = scaled.dividedToIntegerBy(denominator);
  const remainder = scaled.minus(units.times(denominator));
  // A signed bound must never round inward. Ordinary rates round half up.
  const roundUp =
    rounding === 'cap'
      ? remainder.gt(0)
      : rounding === 'nearest' && remainder.times(2).gte(denominator);
  const rounded = roundUp ? units.plus(1) : units;
  return rounded.shiftedBy(-decimals).toFixed();
}

function formatTwapRatio(...args: Parameters<typeof getTwapRatioText>) {
  return formatLocalizedNumberString(getTwapRatioText(...args));
}

/**
 * Whether the TWAP rate reads `1 to = N from` instead of `1 from = N to`. A
 * stablecoin is written on the right as the unit, so selling one for another
 * token flips the default; the user's flip turns either way around.
 */
export function isTwapRateToBase({
  fromToken,
  toToken,
  inverted,
}: {
  fromToken: Pick<ISwapToken, 'symbol'>;
  toToken: Pick<ISwapToken, 'symbol'>;
  inverted?: boolean;
}): boolean {
  const defaultBaseIsTo =
    isSwapUsdStableSymbol(fromToken.symbol) &&
    !isSwapUsdStableSymbol(toToken.symbol);
  return inverted ? !defaultBaseIsTo : defaultBaseIsTo;
}

export function resolveTwapMarketRate({
  fromToken,
  toToken,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
}) {
  const ratio = resolveTwapRateRatio({ fromToken, toToken });
  if (!ratio) return undefined;
  const rate = ratio.numerator.toNumber() / ratio.denominator.toNumber();
  return Number.isFinite(rate) && rate > 0 ? rate : undefined;
}

export type ITwapProtectionRate = { rate: string; toIsBase: boolean };

export function getTwapProtectionRateText(
  target: ITwapProtectionRate,
  toIsBase: boolean,
) {
  if (target.toIsBase === toIsBase) return target.rate;
  const rate = new BigNumber(target.rate);
  return getTwapRatioText(
    new BigNumber(1),
    rate,
    'nearest',
    // Keep eight significant digits for small reciprocal rates.
    Math.max(0, (rate.e ?? 0) + 8),
  );
}

export function getTwapPairKey(fromToken?: ISwapToken, toToken?: ISwapToken) {
  return [
    fromToken?.networkId ?? '',
    fromToken?.contractAddress?.toLowerCase() ?? '',
    Boolean(fromToken?.isNative),
    toToken?.networkId ?? '',
    toToken?.contractAddress?.toLowerCase() ?? '',
    Boolean(toToken?.isNative),
  ].join('|');
}

type ITwapProtectionContext = {
  fromToken: ISwapToken;
  toToken: ISwapToken;
  fromAmount?: string;
  quote?: ISwapTwapQuoteResult;
  toIsBase: boolean;
};

function getTwapProtectionQuote({
  fromToken,
  toToken,
  quote,
}: ITwapProtectionContext) {
  const cowTwap = quote?.quoteResultCtx?.cowTwap;
  if (!quote?.toAmount || quote.errorMessage || !cowTwap) return undefined;
  const fromDecimals = (quote.shouldWrappedToken ?? fromToken).decimals;
  const toDecimals = toToken.decimals;
  if (
    !isValidTokenDecimals(fromDecimals) ||
    !isValidTokenDecimals(toDecimals)
  ) {
    return undefined;
  }
  const sell = getTwapPriceAmount(cowTwap.partSellAmount, fromDecimals);
  const buy = getTwapPriceAmount(cowTwap.minPartLimit, toDecimals);
  if (!sell || !buy) return undefined;
  return {
    sell,
    buy,
    toAmount: quote.toAmount,
    numberOfParts: cowTwap.numberOfParts,
  };
}

function getTwapProtectionReference(
  context: ITwapProtectionContext,
):
  | { numerator: BigNumber; denominator: BigNumber; partSell?: BigNumber }
  | undefined {
  const amount = new BigNumber(context.fromAmount?.trim() || '0');
  if (!amount.isFinite() || amount.lt(0)) return undefined;
  if (amount.isZero()) {
    return resolveTwapRateRatio({
      fromToken: context.fromToken,
      toToken: context.toToken,
    });
  }

  const part = getTwapProtectionQuote(context);
  if (!part) return undefined;
  const { numberOfParts, sell, toAmount } = part;
  const buy = new BigNumber(toAmount);
  if (
    !buy.isFinite() ||
    buy.lte(0) ||
    !Number.isInteger(numberOfParts) ||
    numberOfParts < SWAP_TWAP_MIN_PARTS ||
    numberOfParts > SWAP_TWAP_MAX_PARTS
  ) {
    return undefined;
  }
  // Invert getSwapTwapMinPartLimit before its per-part rounding to atoms.
  return {
    numerator: buy,
    denominator: sell.times(numberOfParts),
    partSell: sell,
  };
}

// Division to a fixed number of decimals could drop a fractional buy atom
// before rounding up, especially when a cap is entered in the reverse pair.
function ceilRatio(numerator: BigNumber, denominator: BigNumber | number) {
  const whole = numerator.dividedToIntegerBy(denominator);
  return whole.times(denominator).lt(numerator) ? whole.plus(1) : whole;
}

type ITwapRateInput = ITwapProtectionContext & { rate: string };
type ITwapRateValidation =
  | { error: 'minProtection' | 'range'; target?: undefined }
  | {
      error?: undefined;
      target: { priceProtectionPercent: number; minPartLimit?: string };
    };

export function validateTwapRateTarget({
  rate,
  ...context
}: ITwapRateInput): ITwapRateValidation {
  if (!/^\d*\.?\d*$/.test(rate)) return { error: 'range' };
  const input = new BigNumber(rate);
  if (!input.isFinite() || input.lte(0)) return { error: 'range' };
  const reference = getTwapProtectionReference(context);
  if (!reference) return { error: 'range' };
  const { numerator: buy, denominator: sell, partSell } = reference;
  const rateNumerator = context.toIsBase ? 1 : input;
  const rateDenominator = context.toIsBase ? input : 1;
  const required = sell.times(rateNumerator);
  const available = buy.times(rateDenominator);
  const loss = available.minus(required).times(100);
  if (loss.lt(available.times(SWAP_TWAP_MIN_PROTECTION_PERCENT))) {
    return { error: 'minProtection' };
  }
  if (loss.gt(available.times(SWAP_TWAP_MAX_PROTECTION_PERCENT))) {
    return { error: 'range' };
  }
  // The percentage must cover the rate for the build-time range check.
  // The minimum itself comes directly from the rate and rounds up to atoms.
  const priceProtectionPercent = ceilRatio(loss.shiftedBy(2), available)
    .shiftedBy(-2)
    .toNumber();
  if (!partSell) return { target: { priceProtectionPercent } };
  const minPartLimit = ceilRatio(
    partSell.times(rateNumerator).shiftedBy(context.toToken.decimals),
    rateDenominator,
  ).toFixed();
  return { target: { priceProtectionPercent, minPartLimit } };
}

export function resolveTwapRateTarget(input: ITwapRateInput) {
  return validateTwapRateTarget(input).target;
}

export function resolveTwapChartProtection({
  priceProtectionPercent,
  ...context
}: ITwapProtectionContext & { priceProtectionPercent: number }):
  | { price: number; estimated: boolean; priceText?: string }
  | undefined {
  const { fromToken, toToken, fromAmount, toIsBase } = context;
  const amount = new BigNumber(fromAmount?.trim() || '0');
  if (
    !amount.isFinite() ||
    amount.lt(0) ||
    !Number.isFinite(priceProtectionPercent) ||
    priceProtectionPercent < SWAP_TWAP_MIN_PROTECTION_PERCENT ||
    priceProtectionPercent > SWAP_TWAP_MAX_PROTECTION_PERCENT
  ) {
    return undefined;
  }

  const estimated = amount.isZero();
  let price: number;
  let priceText: string | undefined;
  if (estimated) {
    const rate = resolveTwapMarketRate({ fromToken, toToken });
    if (!rate) return undefined;
    const floor = new BigNumber(rate)
      .times(new BigNumber(100).minus(priceProtectionPercent))
      .shiftedBy(-2)
      .toNumber();
    price = toIsBase ? 1 / floor : floor;
  } else {
    const part = getTwapProtectionQuote(context);
    if (!part) return undefined;
    const { sell, buy } = part;
    // Preserve Review's outward rounding even when the chart is inverted.
    const [numerator, denominator] = toIsBase ? [sell, buy] : [buy, sell];
    price = numerator.toNumber() / denominator.toNumber();
    priceText = getTwapRatioText(
      numerator,
      denominator,
      toIsBase ? 'cap' : 'floor',
      6,
    );
  }
  return Number.isFinite(price) && price > 0
    ? { price, estimated, priceText }
    : undefined;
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
  const rate = resolveTwapRateRatio({
    fromToken,
    toToken,
    instantRate,
    fromAmount,
    toAmount,
  });
  if (!rate) return undefined;
  const showToAsBase = isTwapRateToBase({ fromToken, toToken, inverted });
  const { numerator, denominator } = rate;
  return showToAsBase
    ? `1 ${toToken.symbol} = ${formatTwapRatio(denominator, numerator)} ${fromToken.symbol}`
    : `1 ${fromToken.symbol} = ${formatTwapRatio(numerator, denominator)} ${toToken.symbol}`;
}

type ITwapPriceToken = Pick<ISwapToken, 'symbol' | 'decimals'>;

function getTwapPriceAmount(atoms: string, decimals: number) {
  const amount = new BigNumber(atoms);
  return amount.isInteger() && amount.gt(0)
    ? amount.shiftedBy(-decimals)
    : undefined;
}

// Order prices are fromToken per toToken. When only the bought token is
// a stablecoin, flip the pair to put it on the right and show a floor.
function getTwapPricePair(
  fromToken: ITwapPriceToken,
  toToken: ITwapPriceToken,
  sellAtoms: string,
  buyAtoms: string,
) {
  const sell = getTwapPriceAmount(sellAtoms, fromToken.decimals);
  const buy = getTwapPriceAmount(buyAtoms, toToken.decimals);
  if (!sell || !buy) return undefined;

  const fromSymbol = fromToken.symbol;
  const toSymbol = toToken.symbol;
  const flipped =
    isSwapUsdStableSymbol(toSymbol) && !isSwapUsdStableSymbol(fromSymbol);
  return {
    flipped,
    base: flipped ? fromSymbol : toSymbol,
    quote: flipped ? toSymbol : fromSymbol,
    numerator: flipped ? buy : sell,
    denominator: flipped ? sell : buy,
  };
}

export function formatTwapPriceBound({
  part,
  fromToken,
  toToken,
  compact = false,
}: {
  part?: Pick<ISwapTwapOrderState, 'partSellAmount' | 'minPartLimit'>;
  fromToken: ITwapPriceToken;
  toToken: ITwapPriceToken;
  compact?: boolean;
}): string | undefined {
  if (!part) return undefined;
  const pair = getTwapPricePair(
    fromToken,
    toToken,
    part.partSellAmount,
    part.minPartLimit,
  );
  if (!pair) return undefined;
  const { numerator, denominator, flipped, base, quote } = pair;
  const price = formatTwapRatio(
    numerator,
    denominator,
    flipped ? 'floor' : 'cap',
    compact ? 4 : 6,
  );
  const bound = `${flipped ? '≥' : '≤'} ${price}`;
  return compact ? bound : `1 ${base} ${bound} ${quote}`;
}

export function formatTwapAveragePrice({
  state,
  fromToken,
  toToken,
}: {
  state: Pick<ISwapTwapOrderState, 'executedSellAmount' | 'executedBuyAmount'>;
  fromToken: ITwapPriceToken;
  toToken: ITwapPriceToken;
}): string | undefined {
  const pair = getTwapPricePair(
    fromToken,
    toToken,
    state.executedSellAmount,
    state.executedBuyAmount,
  );
  if (!pair) return undefined;
  return `${formatTwapRatio(pair.numerator, pair.denominator)} ${pair.quote}`;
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

    const totalBuyAtoms = new BigNumber(
      quote?.quoteResultCtx?.cowSwapQuoteToAmount ?? '',
    );
    const totalBuyDecimal = new BigNumber(quote?.toAmount ?? toAmount ?? '');
    const totalBuy =
      totalBuyAtoms.isFinite() && totalBuyAtoms.gt(0)
        ? totalBuyAtoms.shiftedBy(-toDecimals)
        : totalBuyDecimal;
    const partBuyText =
      buySymbol && totalBuy.isFinite() && totalBuy.gt(0)
        ? `${formatTwapRatio(totalBuy, new BigNumber(serverParts))} ${buySymbol}`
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
  const rate = resolveTwapRateRatio({
    fromToken,
    toToken,
    instantRate: resolvedInstantRate,
    fromAmount: quote?.fromAmount ?? fromAmount,
    toAmount: resolvedToAmount,
  });
  const parts = new BigNumber(safeParts);
  const totalBuy = new BigNumber(resolvedToAmount ?? '');
  let partBuy: string | undefined;
  if (totalBuy.isFinite() && totalBuy.gt(0)) {
    partBuy = formatTwapRatio(totalBuy, parts);
  } else if (validSell && rate) {
    partBuy = formatTwapRatio(
      validSell.times(rate.numerator),
      rate.denominator.times(parts),
    );
  }

  const partSellText =
    validSell && sellSymbol
      ? `${formatTwapRatio(validSell, parts)} ${sellSymbol}`
      : `0 ${sellSymbol}`.trim();
  const partBuyText =
    partBuy && buySymbol ? `${partBuy} ${buySymbol}` : undefined;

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

// The running part and its countdown share a label, distinct from an open order.
const TWAP_PART_IN_PROGRESS_LABEL =
  ETranslations.device_auth_verifying_component_label;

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
    return intl.formatMessage({ id: TWAP_PART_IN_PROGRESS_LABEL });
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
  return part.validFrom > 0 &&
    part.validFrom * 1000 <= nowMs &&
    !isTwapPartWindowClosed(part, nowMs)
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
    nextPartTime: part?.validFrom || undefined,
  };
}

export function getNextTwapWindowTime(
  orders: ISwapTwapLocalOrder[],
  nowMs: number,
) {
  let nextMs = Infinity;
  for (const { lastState } of orders) {
    const part = lastState && getTwapDisplayPart(lastState, nowMs);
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
        labelKey: TWAP_PART_IN_PROGRESS_LABEL,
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
  // Progress can show a placeholder, but a funding deadline needs a real window.
  const part = getTwapDisplayPart(state, nowMs);
  if (
    !part ||
    !Number.isFinite(part.validFrom) ||
    !Number.isFinite(part.validTo) ||
    part.validFrom <= 0 ||
    part.validTo <= part.validFrom
  ) {
    return undefined;
  }
  const deadline =
    getTwapPartDisplayStatus(part, nowMs) === ESwapTwapPartStatus.OPEN
      ? part.validTo
      : part.validFrom;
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
        partNumber: part.index,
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
        partNumber: part.index,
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
  // createdAt predates approval and broadcast. Only the indexed order tells
  // us when a part can execute. Zero times render as unknown until then.
  const parts: ISwapTwapOrderPart[] = Array.from(
    { length: order.numberOfParts },
    (_, idx) => ({
      index: idx + 1,
      validFrom: 0,
      validTo: 0,
      orderUid: '',
      status: ESwapTwapPartStatus.PENDING,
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
    t0: 0,
    endTime: 0,
    sellToken: order.fromToken.contractAddress,
    buyToken: order.toToken.contractAddress,
    receiver: order.userAddress,
    parts,
  };
}
