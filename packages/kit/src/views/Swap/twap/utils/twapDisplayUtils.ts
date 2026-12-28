import BigNumber from 'bignumber.js';
import { isToday } from 'date-fns';

import type { IBadgeType } from '@onekeyhq/components';
import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatDate } from '@onekeyhq/shared/src/utils/dateUtils';
import {
  ENumberUnitValue,
  countLeadingZeroDecimals,
  formatLocalizedNumberString,
  numberFormatUncached,
} from '@onekeyhq/shared/src/utils/numberUtils';
import {
  getSwapTwapDuration,
  getSwapTwapFundingWindows,
  getSwapTwapOrderProgress,
  getSwapTwapProgressPercent,
  getSwapTwapTopUpAmount,
  isSwapTwapCancelling,
  isSwapTwapProtectionPercentInRange,
  isTwapOrderAtomAmount,
  isValidTokenDecimals,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapDurationUnit } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  COW_SWAP_PROVIDER_NAME,
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
  SWAP_TWAP_MAX_PARTS,
  SWAP_TWAP_MAX_PROTECTION_PERCENT,
  SWAP_TWAP_MIN_PARTS,
  SWAP_TWAP_MIN_PROTECTION_PERCENT,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type {
  ISwapTwapFundingWindow,
  ISwapTwapLocalOrder,
  ISwapTwapOrderPart,
  ISwapTwapOrderState,
  ISwapTwapQuoteResult,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { isSwapUsdStableSymbol } from '../../utils/swapStableSymbolUtils';

import { getTwapTokenKey } from './twapTokenKey';

import type { IntlShape } from 'react-intl';

export { COW_SWAP_PROVIDER_NAME };
export const COW_SWAP_DEFAULT_LOGO_URI =
  'https://uni.onekey-asset.com/static/logo/CowSwapLogo.png';

// TwapCow only sends a localized provider_min_amount_required message. Match
// the full message against the quoted sell token before reusing its display
// amount. It already applies to one part and must never feed order math.
export function getTwapMinSellPerPart(
  intl: IntlShape,
  quote?: ISwapTwapQuoteResult,
) {
  const message = quote?.errorMessage?.trim();
  const symbol = quote?.fromTokenInfo.symbol;
  if (!message || !symbol) return undefined;
  const amount = message.match(/\d+(?:\.\d+)?/)?.[0];
  if (!amount || !/[1-9]/.test(amount)) return undefined;

  const localized = intl.formatMessage(
    { id: ETranslations.provider_min_amount_required },
    { amount, token: symbol },
  );
  // The server can fall back to English. Its zh-HK/TW, ja and ko templates
  // differ from the app's generic Swap notice.
  const value = `${amount} ${symbol}`;
  if (
    message === localized ||
    message === `Min amount requires ${value}` ||
    message === `最低金额要求 ${value}` ||
    message === `最低金額要求 ${value}` ||
    message === `最小金額は${value}が必要です` ||
    message === `최소 금액은 ${value}이 필요합니다`
  ) {
    return { amount, symbol };
  }
  return undefined;
}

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
  // The picker and the balance refresh can briefly price the two legs
  // in different fiat currencies. Only an actual quote is usable then.
  if (
    (fromToken?.currency ?? USD_CURRENCY_ID) !==
    (toToken?.currency ?? USD_CURRENCY_ID)
  )
    return undefined;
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

type ITwapRounding = 'nearest' | 'floor' | 'cap';

function getTwapRatioText(
  numerator: BigNumber,
  denominator: BigNumber,
  rounding: ITwapRounding = 'nearest',
  minDecimals = 4,
): string {
  const decimals = Math.max(
    minDecimals,
    getTwapRatioDecimals(numerator, denominator),
  );
  return roundTwapRatio(numerator, denominator, decimals, rounding).toFixed();
}

function getTwapRatioDecimals(numerator: BigNumber, denominator: BigNumber) {
  // Keep four digits past leading zeros without first dividing. At equal
  // exponents the numerator may already reach the denominator (1/100 vs 1/101).
  const gap = Math.max(0, (denominator.e ?? 0) - (numerator.e ?? 0));
  const leadingZeros =
    gap > 0 && numerator.shiftedBy(gap).gte(denominator) ? gap - 1 : gap;
  return leadingZeros + 4;
}

function roundTwapRatio(
  numerator: BigNumber,
  denominator: BigNumber,
  decimals: number,
  rounding: ITwapRounding,
) {
  const scaled = numerator.shiftedBy(decimals);
  const units = scaled.dividedToIntegerBy(denominator);
  const remainder = scaled.minus(units.times(denominator));
  // A signed bound must never round inward. Ordinary rates round half up.
  const roundUp =
    rounding === 'cap'
      ? remainder.gt(0)
      : rounding === 'nearest' && remainder.times(2).gte(denominator);
  const rounded = roundUp ? units.plus(1) : units;
  return rounded.shiftedBy(-decimals);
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
  minPrecision = 8,
) {
  if (target.toIsBase === toIsBase) return target.rate;
  const rate = new BigNumber(target.rate);
  // Negative drafts remain editable in either direction. Only invert the
  // magnitude since the rounding helper works with positive denominators.
  if (rate.isZero()) return target.rate;
  const inverse = getTwapRatioText(
    new BigNumber(1),
    rate.abs(),
    'nearest',
    // An invalid draft just beyond a boundary must not round back onto it.
    Math.max(0, (rate.e ?? 0) + Math.max(8, minPrecision)),
  );
  return rate.isNegative() ? `-${inverse}` : inverse;
}

export function getTwapPairKey(fromToken?: ISwapToken, toToken?: ISwapToken) {
  return [getTwapTokenKey(fromToken), getTwapTokenKey(toToken)].join('|');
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

export function getTwapProtectionReference(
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
  | { error: 'range'; target?: undefined; previewPercent?: undefined }
  | {
      error: 'minProtection' | 'maxProtection';
      previewPercent: string;
      target?: undefined;
    }
  | {
      error?: undefined;
      previewPercent?: undefined;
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
  // An invalid rate has a display-only percentage, never an order target.
  // Keep extra precision at the edges so it cannot round into the valid range.
  const minimum = available.times(SWAP_TWAP_MIN_PROTECTION_PERCENT);
  if (loss.lt(minimum)) {
    const magnitude = loss.abs();
    const text = magnitude.lt(minimum)
      ? getTwapRatioText(magnitude, available, 'floor')
      : magnitude.dividedBy(available).decimalPlaces(2).toFixed();
    return {
      error: 'minProtection',
      previewPercent: loss.lt(0) ? `-${text}` : text,
    };
  }
  if (loss.gt(available.times(SWAP_TWAP_MAX_PROTECTION_PERCENT))) {
    return {
      error: 'maxProtection',
      previewPercent: getTwapRatioText(loss, available, 'cap'),
    };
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
    !isSwapTwapProtectionPercentInRange(priceProtectionPercent)
  ) {
    return undefined;
  }

  const estimated = amount.isZero();
  let price: number;
  let priceText: string | undefined;
  if (estimated) {
    const ratio = resolveTwapRateRatio({ fromToken, toToken });
    if (!ratio) return undefined;
    const buy = ratio.numerator
      .times(new BigNumber(100).minus(priceProtectionPercent))
      .shiftedBy(-2);
    const sell = ratio.denominator;
    const [numerator, denominator] = toIsBase ? [sell, buy] : [buy, sell];
    price = numerator.toNumber() / denominator.toNumber();
    const atMinimum =
      priceProtectionPercent === SWAP_TWAP_MIN_PROTECTION_PERCENT;
    if (
      atMinimum ||
      priceProtectionPercent === SWAP_TWAP_MAX_PROTECTION_PERCENT
    ) {
      priceText = getTwapRatioText(
        numerator,
        denominator,
        toIsBase === atMinimum ? 'cap' : 'floor',
        Math.max(0, 7 - (new BigNumber(price).e ?? 0)),
      );
    }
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

export { isTwapOrderAtomAmount };

function hasPositiveTwapAtomAmount(atoms: unknown) {
  return isTwapOrderAtomAmount(atoms) && /[1-9]/.test(atoms);
}

export function formatTwapOrderAmount(
  atoms: string,
  decimals: number,
  compact = false,
) {
  if (!isTwapOrderAtomAmount(atoms)) return undefined;
  const amount = new BigNumber(atoms).shiftedBy(-decimals);
  if (compact && amount.gte(ENumberUnitValue.K)) {
    return numberFormatUncached(amount.toFixed(), { formatter: 'marketCap' });
  }
  return formatTwapNumber(amount);
}

export function getTwapKnownFillAmounts(
  order: Pick<ISwapTwapLocalOrder, 'fromToken' | 'toToken'>,
  state: Pick<
    ISwapTwapOrderState,
    'filledParts' | 'executedSellAmount' | 'executedBuyAmount'
  > & {
    parts?: Pick<
      ISwapTwapOrderPart,
      'status' | 'executedSellAmount' | 'executedBuyAmount'
    >[];
  },
  compact = false,
) {
  const sold = formatTwapOrderAmount(
    state.executedSellAmount,
    order.fromToken.decimals,
    compact,
  );
  const received = formatTwapOrderAmount(
    state.executedBuyAmount,
    order.toToken.decimals,
    compact,
  );
  const knownSold = sold === '0' ? undefined : sold;
  const knownReceived = received === '0' ? undefined : received;
  const hasFilledPart =
    state.parts?.some(
      (part) =>
        part.status === ESwapTwapPartStatus.FILLED ||
        hasPositiveTwapAtomAmount(part.executedSellAmount) ||
        hasPositiveTwapAtomAmount(part.executedBuyAmount),
    ) ?? false;
  return {
    sold,
    received,
    knownSold,
    knownReceived,
    hasFill:
      state.filledParts > 0 || !!knownSold || !!knownReceived || hasFilledPart,
  };
}

// Only derive prices from amounts the order summary can display.
function getOrderPriceAmount(atoms: string, decimals = 0) {
  return isTwapOrderAtomAmount(atoms)
    ? getTwapPriceAmount(atoms, decimals)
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
  const sell = getOrderPriceAmount(sellAtoms, fromToken.decimals);
  const buy = getOrderPriceAmount(buyAtoms, toToken.decimals);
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

function formatTwapDetailRate(
  numerator: BigNumber,
  denominator: BigNumber,
  decimals = getTwapRatioDecimals(numerator, denominator),
  rounding: ITwapRounding = 'nearest',
) {
  const value = roundTwapRatio(numerator, denominator, decimals, rounding);
  return formatLocalizedNumberString(value.toFixed(decimals));
}

function formatTwapBound(
  pair: NonNullable<ReturnType<typeof getTwapPricePair>>,
  decimals?: number,
) {
  const { numerator, denominator, flipped, base, quote } = pair;
  const rounding = flipped ? 'floor' : 'cap';
  const price =
    decimals === undefined
      ? formatTwapRatio(numerator, denominator, rounding, 6)
      : formatTwapDetailRate(numerator, denominator, decimals, rounding);
  return `1 ${base} ${flipped ? '≥' : '≤'} ${price} ${quote}`;
}

export function formatTwapPriceBound({
  part,
  fromToken,
  toToken,
}: {
  part?: Pick<ISwapTwapOrderState, 'partSellAmount' | 'minPartLimit'>;
  fromToken: ITwapPriceToken;
  toToken: ITwapPriceToken;
}): string | undefined {
  if (!part) return undefined;
  const pair = getTwapPricePair(
    fromToken,
    toToken,
    part.partSellAmount,
    part.minPartLimit,
  );
  if (!pair) return undefined;
  return formatTwapBound(pair);
}

type ITwapOrderPriceState = Pick<
  ISwapTwapOrderState,
  'executedSellAmount' | 'executedBuyAmount' | 'partSellAmount' | 'minPartLimit'
>;

export function formatTwapSurplusPercent({
  executedSellAmount,
  executedBuyAmount,
  partSellAmount,
  minPartLimit,
}: ITwapOrderPriceState): string | undefined {
  const sold = getOrderPriceAmount(executedSellAmount);
  const received = getOrderPriceAmount(executedBuyAmount);
  const partSell = getOrderPriceAmount(partSellAmount);
  const partMinBuy = getOrderPriceAmount(minPartLimit);
  if (!sold || !received || !partSell || !partMinBuy) return undefined;

  // CoW sell surplus is the extra share of the actual proceeds. Scale both
  // sides by partSell to keep the proportional minimum exact for partial fills.
  const actual = received.times(partSell);
  const extra = actual.minus(sold.times(partMinBuy));
  if (extra.lte(0)) return '0%';
  if (extra.shiftedBy(4).lt(actual)) {
    return `<${formatLocalizedNumberString('0.01')}%`;
  }
  const percent = roundTwapRatio(
    extra.shiftedBy(2),
    actual,
    2,
    'nearest',
  ).toFixed();
  return `+${formatLocalizedNumberString(percent)}%`;
}

export function formatTwapOrderPrices({
  state,
  fromToken,
  toToken,
  inverted = false,
}: {
  inverted?: boolean;
  state: ITwapOrderPriceState;
  fromToken: ITwapPriceToken;
  toToken: ITwapPriceToken;
}) {
  const fill = getTwapPricePair(
    fromToken,
    toToken,
    state.executedSellAmount,
    state.executedBuyAmount,
  );
  const limit = getTwapPricePair(
    fromToken,
    toToken,
    state.partSellAmount,
    state.minPartLimit,
  );
  // Compare like units at one precision, keeping four digits after leading zeros.
  // Inverting only the average must leave the protection price unchanged.
  const decimals = Math.max(
    fill ? getTwapRatioDecimals(fill.numerator, fill.denominator) : 0,
    limit ? getTwapRatioDecimals(limit.numerator, limit.denominator) : 0,
  );
  const bound = limit ? formatTwapBound(limit, decimals) : undefined;
  if (!fill) return { average: undefined, bound };
  const { base, quote, numerator, denominator } = fill;
  const average = inverted
    ? `1 ${quote} = ${formatTwapDetailRate(denominator, numerator)} ${base}`
    : `1 ${base} = ${formatTwapDetailRate(numerator, denominator, decimals)} ${quote}`;
  return { average, bound };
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

function formatTwapTimeHHmm(unixSeconds: number): string {
  return formatDate(new Date(unixSeconds * 1000), {
    onlyTime: true,
    hideSeconds: true,
  });
}

function formatTwapDateTime(unixSeconds: number): string {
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

type ITwapStatusBadgeConfig = {
  badgeType: IBadgeType;
  labelKey: ETranslations;
};

export function getTwapOrderStatusBadgeConfig(
  status: ESwapTwapOrderStatus,
  order?: ISwapTwapLocalOrder,
): ITwapStatusBadgeConfig {
  if (order && isSwapTwapCancelling(order))
    return {
      badgeType: 'default',
      labelKey: ETranslations.swap_history_status_cancelling,
    };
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
        badgeType: 'default',
        labelKey: ETranslations.Limit_order_status_expired,
      };
    case ESwapTwapOrderStatus.CANCELLED:
      return {
        badgeType: 'default',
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
  return getSwapTwapFundingWindows(state).find(
    (part) => !isTwapPartWindowClosed(part, nowMs),
  );
}

export function getTwapDisplayProgress(
  state: ISwapTwapOrderState,
  nowMs = Date.now(),
) {
  const progress = getSwapTwapOrderProgress(state);
  const progressPercent = getSwapTwapProgressPercent(
    state,
    progress.skippedParts,
  );
  if (!state.fundingWindows && !state.parts.length)
    return { ...progress, progressPercent };
  const part = getTwapDisplayPart(state, nowMs);
  return {
    ...progress,
    progressPercent,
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
  cancelling = false,
): ITwapStatusBadgeConfig {
  if (
    cancelling &&
    (status === ESwapTwapPartStatus.PENDING ||
      status === ESwapTwapPartStatus.OPEN)
  )
    return {
      badgeType: 'default',
      labelKey: ETranslations.swap_history_status_cancelling,
    };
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
        labelKey: ETranslations.device_auth_verifying_component_label,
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

interface ITwapNextPartWarningBase {
  partNumber: number;
  // Funds must arrive by then or the part is skipped.
  deadline: number;
  deficitDisplayAmount: string;
}

export type ITwapNextPartWarning =
  // `deficit` is what the wallet is short of, in the sold token.
  | (ITwapNextPartWarningBase & {
      kind: 'balance';
      plannedDisplayAmount: string;
      deficit: string;
    })
  | (ITwapNextPartWarningBase & { kind: 'allowance'; unsoldAmount: string });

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
  if (warning.kind === 'balance') {
    return {
      title: intl.formatMessage(
        { id: ETranslations.swap_page_toast_insufficient_balance_title },
        { token: tokenSymbol },
      ),
      description: intl.formatMessage(
        { id: ETranslations.swap_twap_insufficient_balance__desc },
        {
          plannedAmount: warning.plannedDisplayAmount,
          amount: warning.deficitDisplayAmount,
        },
      ),
    };
  }
  return {
    title: intl.formatMessage(
      { id: ETranslations.swap_twap_insufficient_allowance_for_part__title },
      { token: tokenSymbol, number: warning.partNumber },
    ),
    description: intl.formatMessage(
      { id: ETranslations.swap_twap_insufficient_allowance_for_part__desc },
      {
        amount: warning.deficitDisplayAmount,
        time: formatTwapPartTimes([warning.deadline])[0],
      },
    ),
  };
}

function getTwapUnfilledAtoms(sellAmount: string, executedSellAmount: string) {
  const sell = new BigNumber(sellAmount);
  const executed = new BigNumber(executedSellAmount);
  if (
    !sell.isInteger() ||
    sell.lte(0) ||
    !executed.isInteger() ||
    executed.lt(0) ||
    executed.gt(sell)
  ) {
    return undefined;
  }
  return sell.minus(executed);
}

function getTwapFundingWindow(part: ISwapTwapFundingWindow, nowMs: number) {
  return {
    partNumber: part.index,
    deadline: part.validFrom * 1000 <= nowMs ? part.validTo : part.validFrom,
  };
}

export function getTwapBalanceAtoms(
  balance: string | undefined,
  decimals: number,
) {
  if (!balance || !isValidTokenDecimals(decimals)) return undefined;
  const atoms = new BigNumber(balance).shiftedBy(decimals);
  return atoms.isInteger() && atoms.gte(0) ? atoms : undefined;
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
  const { decimals, symbol, isNative } = order.fromToken;
  if (!state || !isValidTokenDecimals(decimals)) return undefined;

  const remaining = getTwapUnfilledAtoms(
    state.totalSellAmount,
    state.executedSellAmount,
  );
  const partSellDecimal = getTwapPriceAmount(state.partSellAmount, decimals);
  if (!remaining?.gt(0) || !partSellDecimal) return undefined;

  const unsoldAmount = getSwapTwapTopUpAmount(order);
  if (unsoldAmount === undefined) return undefined;

  // Progress can show a placeholder, but funding requires a real window.
  const parts = getSwapTwapFundingWindows(state)
    .filter(
      (part) =>
        !isTwapPartWindowClosed(part, nowMs) &&
        Number.isFinite(part.validFrom) &&
        Number.isFinite(part.validTo) &&
        part.validFrom > 0 &&
        part.validTo > part.validFrom,
    )
    .toSorted((a, b) => a.validFrom - b.validFrom);
  const balance = getTwapBalanceAtoms(walletBalance, decimals);
  const allowanceBN = new BigNumber(allowance ?? '');
  const allowanceAtoms =
    !isNative && allowanceBN.isFinite()
      ? allowanceBN.shiftedBy(decimals)
      : undefined;
  let required = new BigNumber(0);
  let firstUncovered: ISwapTwapFundingWindow | undefined;
  for (const part of parts) {
    const unfilled = getTwapUnfilledAtoms(
      part.sellAmount,
      part.executedSellAmount,
    );
    if (!unfilled) return undefined;
    const isNextPart = required.isZero() && unfilled.gt(0);
    required = BigNumber.min(required.plus(unfilled), remaining);
    if (!firstUncovered && balance?.lt(required)) {
      firstUncovered = part;
    }

    // A later shortfall must not hide an approval needed for the next part.
    if (isNextPart && !firstUncovered && allowanceAtoms?.lt(required)) {
      const approval = new BigNumber(unsoldAmount)
        .plus(retainedAllowance)
        .toFixed();
      return {
        kind: 'allowance',
        ...getTwapFundingWindow(part, nowMs),
        deficitDisplayAmount: `${formatLocalizedNumberString(approval)} ${symbol}`,
        unsoldAmount,
      };
    }
    if (required.eq(remaining)) break;
  }
  if (!firstUncovered || !balance) return undefined;

  const planned = new BigNumber(state.totalSellAmount)
    .shiftedBy(-decimals)
    .toFixed();
  const deficit = required.minus(balance).shiftedBy(-decimals).toFixed();
  return {
    kind: 'balance',
    ...getTwapFundingWindow(firstUncovered, nowMs),
    plannedDisplayAmount: `${formatLocalizedNumberString(planned)} ${symbol}`,
    deficitDisplayAmount: `${formatLocalizedNumberString(deficit)} ${symbol}`,
    deficit,
  };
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

// OverlayDialogPresentation caps centered cards at 90% of the window height
// (sheets at 92%). Reserve headroom for up to two-line localized Dialog.Header
// titles, Dialog.Content bottom padding, and the optional pinned footer button
// + gap so the body scrolls inside the card in short windows while keeping its
// natural height in tall ones (OK-69994).
const TWAP_DIALOG_MAX_WINDOW_RATIO = 0.9;
const TWAP_DIALOG_HEADER_AND_PADDING_HEIGHT_WEB = 120;
const TWAP_DIALOG_HEADER_AND_PADDING_HEIGHT_NATIVE = 132;
const TWAP_DIALOG_FOOTER_ACTION_HEIGHT_WEB = 60;
const TWAP_DIALOG_FOOTER_ACTION_HEIGHT_NATIVE = 72;
const TWAP_DIALOG_MIN_SCROLL_HEIGHT = 64;

export function getTwapDialogScrollMaxHeight({
  windowHeight,
  safeAreaBottom = 0,
  hasFooterButton = true,
  isNative = false,
}: {
  windowHeight: number;
  safeAreaBottom?: number;
  hasFooterButton?: boolean;
  isNative?: boolean;
}): number | undefined {
  if (!(windowHeight > 0)) {
    return undefined;
  }
  const headerAndPadding = isNative
    ? TWAP_DIALOG_HEADER_AND_PADDING_HEIGHT_NATIVE
    : TWAP_DIALOG_HEADER_AND_PADDING_HEIGHT_WEB;
  const footerAction = isNative
    ? TWAP_DIALOG_FOOTER_ACTION_HEIGHT_NATIVE
    : TWAP_DIALOG_FOOTER_ACTION_HEIGHT_WEB;
  return Math.max(
    TWAP_DIALOG_MIN_SCROLL_HEIGHT,
    Math.floor(windowHeight * TWAP_DIALOG_MAX_WINDOW_RATIO) -
      headerAndPadding -
      (hasFooterButton ? footerAction : 0) -
      safeAreaBottom,
  );
}
