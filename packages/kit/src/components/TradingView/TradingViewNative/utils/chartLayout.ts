import {
  formatDateTimeParts,
  getDateTimeParts,
  omitDateFormatFields,
} from '@onekeyhq/shared/src/utils/dateUtils';
import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import {
  TRADING_VIEW_NATIVE_CHART_BOTTOM_PADDING,
  TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_CHART_TOP_PADDING,
  TRADING_VIEW_NATIVE_CURRENT_PRICE_LABEL_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_MOBILE_WATERMARK_WIDTH_RATIO,
  TRADING_VIEW_NATIVE_PRICE_AXIS_EXTRA_WIDTH,
  TRADING_VIEW_NATIVE_PRICE_AXIS_LABEL_LEFT_PADDING,
  TRADING_VIEW_NATIVE_PRICE_AXIS_LABEL_RIGHT_PADDING,
  TRADING_VIEW_NATIVE_PRICE_AXIS_MIN_TICK_SPACING,
  TRADING_VIEW_NATIVE_PRICE_AXIS_TICK_COUNT,
  TRADING_VIEW_NATIVE_PRICE_CHART_BOTTOM_PADDING,
  TRADING_VIEW_NATIVE_PRICE_EXTREMA_LABEL_GAP,
  TRADING_VIEW_NATIVE_PRICE_EXTREMA_LINE_LENGTH,
  TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT,
  TRADING_VIEW_NATIVE_TIME_AXIS_MIN_TICK_SPACING,
  TRADING_VIEW_NATIVE_TIME_AXIS_TARGET_TICK_SPACING,
  TRADING_VIEW_NATIVE_VOLUME_AXIS_MAX_TICK_COUNT,
  TRADING_VIEW_NATIVE_VOLUME_AXIS_MIN_TICK_SPACING,
  TRADING_VIEW_NATIVE_WATERMARK_ASPECT_RATIO,
  TRADING_VIEW_NATIVE_WATERMARK_MAX_WIDTH,
  TRADING_VIEW_NATIVE_WATERMARK_WIDTH_RATIO,
} from '../chartConstants';

import {
  type ITradingViewNativePriceRange,
  type ITradingViewNativeVisiblePointRange,
  getTradingViewNativePriceRange,
} from './chartViewport';
import {
  getTradingViewNativePriceAtProgress,
  getTradingViewNativePriceProgress,
  mergeTradingViewNativePriceRanges,
  resolveTradingViewNativePriceRange,
} from './priceScale';

import type {
  ITradingViewNativeChartType,
  ITradingViewNativePriceScaleMode,
} from '../types';

export type ITradingViewNativeTimeAxisUnit =
  | 'minute'
  | 'hour'
  | 'day'
  | 'month'
  | 'year';

export interface ITradingViewNativeTimeTick {
  index: number;
  label: string;
  timestamp: number;
}

export interface ITradingViewNativeTimeAxisLayout {
  ticks: ITradingViewNativeTimeTick[];
  unit: ITradingViewNativeTimeAxisUnit | null;
}

export interface ITradingViewNativePriceTick {
  price: number;
  y: number;
}

export interface ITradingViewNativeVolumeTick {
  volume: number;
  y: number;
}

export interface ITradingViewNativeCurrentPriceLayout {
  labelTop: number;
  lineY: number;
}

export interface ITradingViewNativePriceExtremumHorizontalLayout {
  lineEndX: number;
  textX: number;
}

export interface ITradingViewNativeWatermarkLayout {
  height: number;
  width: number;
  x: number;
  y: number;
}

export interface ITradingViewNativeChartLayout {
  priceChartTop?: number;
  dateFormatTemplate?: string;
  autoPriceRange: ITradingViewNativePriceRange;
  mainChartBottom: number;
  maxPrice: number;
  maxVolume: number;
  minPrice: number;
  priceAxisX: number;
  priceChartHeight: number;
  priceRange: number;
  priceScaleMode: ITradingViewNativePriceScaleMode;
  priceTicks: ITradingViewNativePriceTick[];
  timeAxisY: number;
  timeAxisHeight: number;
  timeTicks: ITradingViewNativeTimeTick[];
  volumeBottom: number;
  volumeHeight: number;
  volumeTicks: ITradingViewNativeVolumeTick[];
  volumeTop: number;
}

interface ITimeAxisInterval {
  approximateSeconds: number;
  minimumRealizableSeconds: number;
  step: number;
  unit: ITradingViewNativeTimeAxisUnit;
}

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 60 * SECONDS_PER_MINUTE;
const SECONDS_PER_DAY = 24 * SECONDS_PER_HOUR;
const VOLUME_HEIGHT_RATIO = 0.2;
const PRICE_INTEGER_FRACTION_DIGITS = 2;
const PRICE_SIGNIFICANT_FRACTION_DIGITS = 4;
const PRICE_LEADING_ZERO_SUBSCRIPT_THRESHOLD = 3;
const PRICE_PLAIN_DECIMAL_MIN_ABSOLUTE_VALUE =
  10 ** -(PRICE_LEADING_ZERO_SUBSCRIPT_THRESHOLD + 1);
const PRICE_SUBSCRIPT_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
const MAX_TO_FIXED_FRACTION_DIGITS = 100;

function createTimeAxisInterval(
  unit: ITradingViewNativeTimeAxisUnit,
  step: number,
  approximateSeconds: number,
  minimumRealizableSeconds = approximateSeconds,
): ITimeAxisInterval {
  return {
    approximateSeconds,
    minimumRealizableSeconds,
    step,
    unit,
  };
}

// Calendar buckets can be shorter than their nominal duration around DST
// transitions and short months, so eligibility uses the shortest cadence.
const DENSE_TIME_AXIS_INTERVALS: ITimeAxisInterval[] = [
  createTimeAxisInterval('minute', 1, SECONDS_PER_MINUTE),
  createTimeAxisInterval('minute', 5, 5 * SECONDS_PER_MINUTE),
  createTimeAxisInterval('minute', 15, 15 * SECONDS_PER_MINUTE),
  createTimeAxisInterval('minute', 30, 30 * SECONDS_PER_MINUTE),
  createTimeAxisInterval('hour', 1, SECONDS_PER_HOUR),
  createTimeAxisInterval('hour', 2, 2 * SECONDS_PER_HOUR, SECONDS_PER_HOUR),
  createTimeAxisInterval('hour', 4, 4 * SECONDS_PER_HOUR, 3 * SECONDS_PER_HOUR),
  createTimeAxisInterval('hour', 6, 6 * SECONDS_PER_HOUR, 5 * SECONDS_PER_HOUR),
  createTimeAxisInterval(
    'hour',
    12,
    12 * SECONDS_PER_HOUR,
    11 * SECONDS_PER_HOUR,
  ),
  createTimeAxisInterval('day', 1, SECONDS_PER_DAY, 23 * SECONDS_PER_HOUR),
  createTimeAxisInterval('day', 2, 2 * SECONDS_PER_DAY, 47 * SECONDS_PER_HOUR),
  createTimeAxisInterval('day', 3, 3 * SECONDS_PER_DAY, 71 * SECONDS_PER_HOUR),
  createTimeAxisInterval('day', 5, 5 * SECONDS_PER_DAY, 119 * SECONDS_PER_HOUR),
  createTimeAxisInterval('day', 7, 7 * SECONDS_PER_DAY, 167 * SECONDS_PER_HOUR),
  createTimeAxisInterval(
    'day',
    14,
    14 * SECONDS_PER_DAY,
    335 * SECONDS_PER_HOUR,
  ),
  createTimeAxisInterval(
    'month',
    1,
    30 * SECONDS_PER_DAY,
    28 * SECONDS_PER_DAY - SECONDS_PER_HOUR,
  ),
  createTimeAxisInterval(
    'month',
    2,
    60 * SECONDS_PER_DAY,
    59 * SECONDS_PER_DAY - SECONDS_PER_HOUR,
  ),
  createTimeAxisInterval(
    'month',
    3,
    90 * SECONDS_PER_DAY,
    90 * SECONDS_PER_DAY - SECONDS_PER_HOUR,
  ),
  createTimeAxisInterval('month', 6, 180 * SECONDS_PER_DAY),
  createTimeAxisInterval('year', 1, 365 * SECONDS_PER_DAY),
  createTimeAxisInterval('year', 2, 2 * 365 * SECONDS_PER_DAY),
  createTimeAxisInterval('year', 5, 5 * 365 * SECONDS_PER_DAY),
  createTimeAxisInterval('year', 10, 10 * 365 * SECONDS_PER_DAY),
];

const TIME_AXIS_INTERVALS = DENSE_TIME_AXIS_INTERVALS.filter(
  ({ unit, step }) => unit !== 'day' || (step !== 3 && step !== 5),
);

function formatTradingViewNativeSubscript(value: number) {
  'worklet';

  const valueString = String(value);
  let result = '';
  for (let index = 0; index < valueString.length; index += 1) {
    const digitIndex = valueString.charCodeAt(index) - 48;
    result += PRICE_SUBSCRIPT_DIGITS[digitIndex] ?? valueString[index];
  }
  return result;
}

function compactTradingViewNativePriceLeadingZeros(value: string) {
  'worklet';

  const signLength = value[0] === '-' ? 1 : 0;
  if (value[signLength] !== '0' || value[signLength + 1] !== '.') {
    return value;
  }

  const fractionStartIndex = signLength + 2;
  let firstSignificantDigitIndex = fractionStartIndex;
  while (
    firstSignificantDigitIndex < value.length &&
    value[firstSignificantDigitIndex] === '0'
  ) {
    firstSignificantDigitIndex += 1;
  }
  const leadingZeroCount = firstSignificantDigitIndex - fractionStartIndex;
  if (
    leadingZeroCount <= PRICE_LEADING_ZERO_SUBSCRIPT_THRESHOLD ||
    firstSignificantDigitIndex === value.length
  ) {
    return value;
  }

  return `${signLength ? '-' : ''}0.0${formatTradingViewNativeSubscript(
    leadingZeroCount,
  )}${value.slice(firstSignificantDigitIndex)}`;
}

function roundTradingViewNativeSubOnePrice(
  price: number,
  significantDigits: number,
  roundingMode: 'round' | 'truncate' = 'round',
) {
  'worklet';

  // `toFixed` rounds the binary double, so 0.0012345 — stored as 0.00123449… —
  // rounds down, while the page header rounds the decimal string half-up
  // through BigNumber and reaches 0.001235. `toExponential()` returns the
  // shortest round-trip decimal, so rounding its digit string keeps the chart
  // and the header on the same number.
  const exponentialParts = Math.abs(price).toExponential().split('e');
  let digits = exponentialParts[0].replace('.', '');
  let exponent = Number(exponentialParts[1]);
  if (digits.length > significantDigits) {
    const kept = digits.slice(0, significantDigits);
    if (roundingMode === 'round' && digits.charAt(significantDigits) >= '5') {
      const bumped = String(Number(kept) + 1);
      if (bumped.length > kept.length) {
        // 9999 -> 10000: one more integer digit, so the decimal point moves.
        digits = bumped.slice(0, significantDigits);
        exponent += 1;
      } else {
        digits = bumped;
      }
    } else {
      digits = kept;
    }
  }
  let digitsEndIndex = digits.length;
  while (digitsEndIndex > 1 && digits[digitsEndIndex - 1] === '0') {
    digitsEndIndex -= 1;
  }
  digits = digits.slice(0, digitsEndIndex);

  const sign = price < 0 ? '-' : '';
  if (exponent >= 0) {
    // Rounding carried the value up to at least 1.
    const integerLength = exponent + 1;
    return digits.length > integerLength
      ? `${sign}${digits.slice(0, integerLength)}.${digits.slice(
          integerLength,
        )}`
      : `${sign}${digits}${'0'.repeat(integerLength - digits.length)}`;
  }
  return `${sign}0.${'0'.repeat(-exponent - 1)}${digits}`;
}

// Decimals the axis uses for a price when the source provides no precision.
export function getTradingViewNativeDefaultPriceDecimalPlaces(
  price: number | undefined,
) {
  return price !== undefined && Number.isFinite(price) && Math.abs(price) >= 1
    ? PRICE_INTEGER_FRACTION_DIGITS
    : undefined;
}

export function formatTradingViewNativePriceTick(
  price: number,
  // Worklet default parameters cannot read captured constants before __closure is initialized.
  // Keep this literal in sync manually with PRICE_SIGNIFICANT_FRACTION_DIGITS.
  significantFractionDigits: 4 | 6 = 4,
  priceDecimalPlaces?: number,
  roundingMode: 'round' | 'truncate' = 'round',
) {
  'worklet';

  if (!Number.isFinite(price)) {
    return '--';
  }

  if (priceDecimalPlaces !== undefined && Number.isFinite(priceDecimalPlaces)) {
    const decimals = Math.max(0, Math.min(12, Math.floor(priceDecimalPlaces)));
    if (price === 0) return '0';
    const magnitude = Math.abs(price);
    const exponent = Number(magnitude.toExponential().split('e')[1]);
    const significantDigits = exponent + 1 + decimals;
    if (roundingMode === 'truncate') {
      // Slice decimal digits directly to avoid binary multiplication at tick boundaries.
      return significantDigits > 0
        ? roundTradingViewNativeSubOnePrice(
            price,
            significantDigits,
            'truncate',
          )
        : '0';
    }
    // Round the decimal representation before limiting the display precision.
    let rounded = 0;
    if (significantDigits > 0) {
      rounded = Number(
        roundTradingViewNativeSubOnePrice(price, significantDigits),
      );
    } else if (magnitude >= 5 * 10 ** (-decimals - 1)) {
      rounded = Math.sign(price) * 10 ** -decimals;
    }
    const fixedPrice = rounded.toFixed(decimals);
    return fixedPrice.replace(/(\.\d*[1-9])0+$|\.0+$/, '$1');
  }

  const absolutePrice = Math.abs(price);
  if (absolutePrice === 0) {
    return '0.00';
  }
  if (absolutePrice >= 1) {
    return price.toFixed(PRICE_INTEGER_FRACTION_DIGITS);
  }

  const leadingZeroCount = Math.max(
    -Math.floor(Math.log10(absolutePrice)) - 1,
    0,
  );
  const fractionDigits = leadingZeroCount + significantFractionDigits;
  if (fractionDigits > MAX_TO_FIXED_FRACTION_DIGITS) {
    return Number(price.toPrecision(significantFractionDigits)).toString();
  }

  const fixedPrice = roundTradingViewNativeSubOnePrice(
    price,
    significantFractionDigits,
  );
  const roundedPrice = Number(fixedPrice);
  if (Math.abs(roundedPrice) >= 1) {
    return roundedPrice.toFixed(PRICE_INTEGER_FRACTION_DIGITS);
  }
  const decimalIndex = fixedPrice.indexOf('.');
  let endIndex = fixedPrice.length;
  while (endIndex > decimalIndex + 1 && fixedPrice[endIndex - 1] === '0') {
    endIndex -= 1;
  }
  return compactTradingViewNativePriceLeadingZeros(
    fixedPrice.slice(
      0,
      endIndex === decimalIndex + 1 ? decimalIndex : endIndex,
    ),
  );
}

function getTradingViewNativeWidestDigitLabel(label: string) {
  'worklet';

  let widestLabel = '';
  for (let index = 0; index < label.length; index += 1) {
    const character = label[index];
    const characterCode = label.charCodeAt(index);
    widestLabel += characterCode >= 48 && characterCode <= 57 ? '8' : character;
  }
  return widestLabel;
}

function getTradingViewNativePriceAxisCandidateLabel(
  price: number,
  priceDecimalPlaces?: number,
) {
  'worklet';

  if (priceDecimalPlaces !== undefined && Number.isFinite(priceDecimalPlaces)) {
    const decimals = Math.max(0, Math.min(12, Math.floor(priceDecimalPlaces)));
    const roundedPrice = Number(
      formatTradingViewNativePriceTick(price, 4, decimals),
    );
    // Interpolated ticks need every fractional slot even when endpoint zeros are trimmed.
    return getTradingViewNativeWidestDigitLabel(roundedPrice.toFixed(decimals));
  }

  const absolutePrice = Math.abs(price);
  let label = getTradingViewNativeWidestDigitLabel(
    formatTradingViewNativePriceTick(price),
  );
  if (absolutePrice > 0 && absolutePrice < 1) {
    const leadingZeroCount = Math.max(
      -Math.floor(Math.log10(absolutePrice)) - 1,
      0,
    );
    if (
      leadingZeroCount + PRICE_SIGNIFICANT_FRACTION_DIGITS <=
      MAX_TO_FIXED_FRACTION_DIGITS
    ) {
      label = compactTradingViewNativePriceLeadingZeros(
        `${price < 0 ? '-' : ''}0.${'0'.repeat(leadingZeroCount)}${'8'.repeat(
          PRICE_SIGNIFICANT_FRACTION_DIGITS,
        )}`,
      );
    }
  }
  return label;
}

function getTradingViewNativeLongerPriceAxisLabel(
  currentLabel: string,
  candidatePrice: number,
) {
  'worklet';

  const candidateLabel =
    getTradingViewNativePriceAxisCandidateLabel(candidatePrice);
  return candidateLabel.length > currentLabel.length
    ? candidateLabel
    : currentLabel;
}

function getTradingViewNativePlainDecimalPriceAxisLabel(isNegative: boolean) {
  'worklet';

  return `${isNegative ? '-' : ''}0.${'0'.repeat(
    PRICE_LEADING_ZERO_SUBSCRIPT_THRESHOLD,
  )}${'8'.repeat(PRICE_SIGNIFICANT_FRACTION_DIGITS)}`;
}

export function getTradingViewNativePriceAxisLabel(
  points: IMarketTokenKLineDataPoint[],
  priceDecimalPlaces?: number,
) {
  'worklet';

  let largestNonNegativePrice = 0;
  let largestNegativePrice = 0;
  let smallestPositiveSubOnePrice = Number.POSITIVE_INFINITY;
  let smallestNegativeSubOnePrice = Number.NEGATIVE_INFINITY;
  let hasFinitePrice = false;
  // Collect numeric boundaries here and format only constant-count candidates.
  for (const point of points) {
    for (let priceIndex = 0; priceIndex < 4; priceIndex += 1) {
      let price = point.o;
      if (priceIndex === 1) {
        price = point.h;
      } else if (priceIndex === 2) {
        price = point.l;
      } else if (priceIndex === 3) {
        price = point.c;
      }
      if (Number.isFinite(price)) {
        hasFinitePrice = true;
        if (price >= 0) {
          largestNonNegativePrice = Math.max(largestNonNegativePrice, price);
          if (price > 0 && price < 1) {
            smallestPositiveSubOnePrice = Math.min(
              smallestPositiveSubOnePrice,
              price,
            );
          }
        } else {
          largestNegativePrice = Math.min(largestNegativePrice, price);
          if (price > -1) {
            smallestNegativeSubOnePrice = Math.max(
              smallestNegativeSubOnePrice,
              price,
            );
          }
        }
      }
    }
  }

  if (priceDecimalPlaces !== undefined) {
    const positive = getTradingViewNativePriceAxisCandidateLabel(
      largestNonNegativePrice,
      priceDecimalPlaces,
    );
    const negative = getTradingViewNativePriceAxisCandidateLabel(
      largestNegativePrice,
      priceDecimalPlaces,
    );
    return positive.length >= negative.length ? positive : negative;
  }

  if (!hasFinitePrice) {
    return formatTradingViewNativePriceTick(0);
  }

  let longestLabel = getTradingViewNativePriceAxisCandidateLabel(
    largestNonNegativePrice,
  );
  if (largestNegativePrice < 0) {
    longestLabel = getTradingViewNativeLongerPriceAxisLabel(
      longestLabel,
      largestNegativePrice,
    );
  }
  if (Number.isFinite(smallestPositiveSubOnePrice)) {
    longestLabel = getTradingViewNativeLongerPriceAxisLabel(
      longestLabel,
      smallestPositiveSubOnePrice,
    );
  }
  if (Number.isFinite(smallestNegativeSubOnePrice)) {
    longestLabel = getTradingViewNativeLongerPriceAxisLabel(
      longestLabel,
      smallestNegativeSubOnePrice,
    );
  }

  // Ticks and crosshair prices interpolate between extrema. Include the
  // longest plain-decimal regime only when the continuous range can reach it.
  if (
    smallestPositiveSubOnePrice < PRICE_PLAIN_DECIMAL_MIN_ABSOLUTE_VALUE &&
    largestNonNegativePrice >= PRICE_PLAIN_DECIMAL_MIN_ABSOLUTE_VALUE
  ) {
    const candidateLabel =
      getTradingViewNativePlainDecimalPriceAxisLabel(false);
    if (candidateLabel.length > longestLabel.length) {
      longestLabel = candidateLabel;
    }
  }
  if (
    smallestNegativeSubOnePrice > -PRICE_PLAIN_DECIMAL_MIN_ABSOLUTE_VALUE &&
    largestNegativePrice <= -PRICE_PLAIN_DECIMAL_MIN_ABSOLUTE_VALUE
  ) {
    const candidateLabel = getTradingViewNativePlainDecimalPriceAxisLabel(true);
    if (candidateLabel.length > longestLabel.length) {
      longestLabel = candidateLabel;
    }
  }
  return longestLabel;
}

export function getTradingViewNativeScaledPriceAxisLabel({
  autoPriceRange,
  baseLabel = '',
  priceDecimalPlaces,
  priceRangeScale,
  priceScaleMode,
}: {
  autoPriceRange: ITradingViewNativePriceRange;
  baseLabel?: string;
  priceDecimalPlaces?: number;
  priceRangeScale: number;
  priceScaleMode: ITradingViewNativePriceScaleMode;
}) {
  'worklet';

  const { maxPrice, minPrice } = resolveTradingViewNativePriceRange({
    autoPriceRange,
    rangeScale: priceRangeScale,
    requestedMode: priceScaleMode,
  });
  if (priceDecimalPlaces !== undefined) {
    const candidates = [
      baseLabel,
      getTradingViewNativePriceAxisCandidateLabel(minPrice, priceDecimalPlaces),
      getTradingViewNativePriceAxisCandidateLabel(maxPrice, priceDecimalPlaces),
    ];
    return getTradingViewNativeWidestDigitLabel(
      candidates.reduce(
        (longest, label) => (label.length > longest.length ? label : longest),
        baseLabel,
      ),
    );
  }
  let longestLabel = getTradingViewNativeLongerPriceAxisLabel(
    baseLabel,
    minPrice,
  );
  longestLabel = getTradingViewNativeLongerPriceAxisLabel(
    longestLabel,
    maxPrice,
  );

  if (
    minPrice < PRICE_PLAIN_DECIMAL_MIN_ABSOLUTE_VALUE &&
    maxPrice >= PRICE_PLAIN_DECIMAL_MIN_ABSOLUTE_VALUE
  ) {
    const candidateLabel =
      getTradingViewNativePlainDecimalPriceAxisLabel(false);
    if (candidateLabel.length > longestLabel.length) {
      longestLabel = candidateLabel;
    }
  }
  if (
    minPrice <= -PRICE_PLAIN_DECIMAL_MIN_ABSOLUTE_VALUE &&
    maxPrice > -PRICE_PLAIN_DECIMAL_MIN_ABSOLUTE_VALUE
  ) {
    const candidateLabel = getTradingViewNativePlainDecimalPriceAxisLabel(true);
    if (candidateLabel.length > longestLabel.length) {
      longestLabel = candidateLabel;
    }
  }
  return longestLabel;
}

export function getTradingViewNativeCurrentPriceLabel(
  points: IMarketTokenKLineDataPoint[],
  priceDecimalPlaces?: number,
) {
  'worklet';

  const currentPrice = points[points.length - 1]?.c;
  return typeof currentPrice === 'number' && Number.isFinite(currentPrice)
    ? formatTradingViewNativePriceTick(currentPrice, 4, priceDecimalPlaces)
    : '';
}

export function getTradingViewNativeCurrentPriceAxisLabel(
  label: string,
  priceDecimalPlaces?: number,
) {
  'worklet';

  // Measure every decimal slot even when the displayed current price trims zeros.
  const price = Number(label);
  return label !== '' && Number.isFinite(price)
    ? getTradingViewNativePriceAxisCandidateLabel(price, priceDecimalPlaces)
    : getTradingViewNativeWidestDigitLabel(label);
}

export function getTradingViewNativePriceAxisWidth({
  currentPriceLabelWidth,
  minimumWidth = 0,
  widestPriceLabelWidth,
  widestVolumeLabelWidth = 0,
}: {
  currentPriceLabelWidth: number;
  minimumWidth?: number;
  widestPriceLabelWidth: number;
  widestVolumeLabelWidth?: number;
}) {
  'worklet';

  const normalizedCurrentPriceLabelWidth = Number.isFinite(
    currentPriceLabelWidth,
  )
    ? Math.max(Math.ceil(currentPriceLabelWidth), 0)
    : 0;
  const normalizedWidestPriceLabelWidth = Number.isFinite(widestPriceLabelWidth)
    ? Math.max(Math.ceil(widestPriceLabelWidth), 0)
    : 0;
  const normalizedWidestVolumeLabelWidth = Number.isFinite(
    widestVolumeLabelWidth,
  )
    ? Math.max(Math.ceil(widestVolumeLabelWidth), 0)
    : 0;
  const normalizedMinimumWidth = Number.isFinite(minimumWidth)
    ? Math.max(Math.ceil(minimumWidth), 0)
    : 0;
  return (
    Math.max(
      normalizedMinimumWidth,
      Math.max(
        normalizedWidestPriceLabelWidth,
        normalizedWidestVolumeLabelWidth,
      ) +
        TRADING_VIEW_NATIVE_PRICE_AXIS_LABEL_LEFT_PADDING +
        TRADING_VIEW_NATIVE_PRICE_AXIS_LABEL_RIGHT_PADDING,
      normalizedCurrentPriceLabelWidth +
        TRADING_VIEW_NATIVE_PRICE_AXIS_LABEL_LEFT_PADDING +
        TRADING_VIEW_NATIVE_CURRENT_PRICE_LABEL_HORIZONTAL_PADDING,
    ) + TRADING_VIEW_NATIVE_PRICE_AXIS_EXTRA_WIDTH
  );
}

export function getTradingViewNativeChartWidth(
  width: number,
  priceAxisWidth: number,
) {
  'worklet';

  const normalizedPriceAxisWidth = Number.isFinite(priceAxisWidth)
    ? Math.max(priceAxisWidth, 0)
    : 0;
  return Math.max(
    width -
      normalizedPriceAxisWidth -
      TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING,
    0,
  );
}

export function getTradingViewNativePriceExtremumHorizontalLayout({
  anchorX,
  canvasWidth,
  clearFromX = 0,
  textWidth,
}: {
  anchorX: number;
  canvasWidth: number;
  /** Where the plot is in sight from, e.g. beside a rail over its start. */
  clearFromX?: number;
  textWidth: number;
}): ITradingViewNativePriceExtremumHorizontalLayout {
  'worklet';

  const shouldPlaceLabelOnLeft = anchorX > canvasWidth / 2;
  // The label of a candle that is covered starts where the plot is in sight,
  // a whole line after it, so it reads in full and leads to its candle.
  const lineEndX =
    (shouldPlaceLabelOnLeft ? anchorX : Math.max(anchorX, clearFromX)) +
    (shouldPlaceLabelOnLeft
      ? -TRADING_VIEW_NATIVE_PRICE_EXTREMA_LINE_LENGTH
      : TRADING_VIEW_NATIVE_PRICE_EXTREMA_LINE_LENGTH);
  const textX = shouldPlaceLabelOnLeft
    ? lineEndX - TRADING_VIEW_NATIVE_PRICE_EXTREMA_LABEL_GAP - textWidth
    : lineEndX + TRADING_VIEW_NATIVE_PRICE_EXTREMA_LABEL_GAP;

  return { lineEndX, textX };
}

export function getTradingViewNativeWatermarkLayout({
  canvasWidth,
  isMobileLayout = false,
  mainChartBottom,
}: {
  canvasWidth: number;
  isMobileLayout?: boolean;
  mainChartBottom: number;
}): ITradingViewNativeWatermarkLayout | null {
  'worklet';

  if (
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(mainChartBottom) ||
    canvasWidth <= 0 ||
    mainChartBottom <= 0
  ) {
    return null;
  }

  const watermarkWidthRatio = isMobileLayout
    ? TRADING_VIEW_NATIVE_MOBILE_WATERMARK_WIDTH_RATIO
    : TRADING_VIEW_NATIVE_WATERMARK_WIDTH_RATIO;
  const watermarkWidth = Math.min(
    canvasWidth * watermarkWidthRatio,
    TRADING_VIEW_NATIVE_WATERMARK_MAX_WIDTH,
    mainChartBottom * TRADING_VIEW_NATIVE_WATERMARK_ASPECT_RATIO,
  );
  const watermarkHeight =
    watermarkWidth / TRADING_VIEW_NATIVE_WATERMARK_ASPECT_RATIO;
  return {
    height: watermarkHeight,
    width: watermarkWidth,
    x: (canvasWidth - watermarkWidth) / 2,
    y: (mainChartBottom - watermarkHeight) / 2,
  };
}

export function hasTradingViewNativeVolume(
  points: IMarketTokenKLineDataPoint[],
) {
  return points.some((point) => Number.isFinite(point.v) && point.v > 0);
}

export function getTradingViewNativeMaxVolume({
  endIndex,
  points,
  startIndex,
}: ITradingViewNativeVisiblePointRange & {
  points: IMarketTokenKLineDataPoint[];
}) {
  'worklet';

  const normalizedStartIndex = Math.max(Math.floor(startIndex), 0);
  const normalizedEndIndex = Math.min(Math.ceil(endIndex), points.length);
  let maxVolume = 0;
  for (
    let index = normalizedStartIndex;
    index < normalizedEndIndex;
    index += 1
  ) {
    const volume = points[index]?.v;
    if (Number.isFinite(volume)) {
      maxVolume = Math.max(maxVolume, volume ?? 0);
    }
  }
  return maxVolume;
}

export function getTradingViewNativeVolumeBarHeight({
  maxVolume,
  volume,
  volumeHeight,
}: {
  maxVolume: number;
  volume: number;
  volumeHeight: number;
}) {
  'worklet';

  return Number.isFinite(maxVolume) &&
    Number.isFinite(volume) &&
    Number.isFinite(volumeHeight) &&
    maxVolume > 0 &&
    volume > 0 &&
    volumeHeight > 0
    ? (volume / maxVolume) * volumeHeight
    : 0;
}

function padTimeAxisValue(value: number) {
  'worklet';

  return value.toString().padStart(2, '0');
}

export function formatTradingViewNativeCrosshairTime(
  timestamp: number,
  candleIntervalSeconds: number,
  dateFormatTemplate?: string,
) {
  'worklet';

  const date = new Date(timestamp * 1000);
  const year = date.getFullYear();
  const month = padTimeAxisValue(date.getMonth() + 1);
  const day = padTimeAxisValue(date.getDate());
  const dateLabel = dateFormatTemplate
    ? formatDateTimeParts(getDateTimeParts(date), dateFormatTemplate)
    : `${year}-${month}-${day}`;

  if (candleIntervalSeconds >= SECONDS_PER_DAY) {
    return dateLabel;
  }

  const hour = padTimeAxisValue(date.getHours());
  const minute = padTimeAxisValue(date.getMinutes());
  return `${dateLabel} ${hour}:${minute}`;
}

/**
 * The candle's time in the crosshair data panel: the full date of a candle of
 * a day or longer, the day without its year and the time of a shorter one.
 */
export function formatTradingViewNativeDataPanelTime(
  timestamp: number,
  candleIntervalSeconds: number,
  dateFormatTemplate?: string,
) {
  'worklet';

  if (candleIntervalSeconds >= SECONDS_PER_DAY) {
    return formatTradingViewNativeCrosshairTime(
      timestamp,
      candleIntervalSeconds,
      dateFormatTemplate,
    );
  }

  const date = new Date(timestamp * 1000);
  const month = padTimeAxisValue(date.getMonth() + 1);
  const day = padTimeAxisValue(date.getDate());
  const monthDay = dateFormatTemplate
    ? formatDateTimeParts(
        getDateTimeParts(date),
        omitDateFormatFields(dateFormatTemplate, { hideYear: true }),
      )
    : `${month}-${day}`;
  const hour = padTimeAxisValue(date.getHours());
  const minute = padTimeAxisValue(date.getMinutes());
  return `${monthDay} ${hour}:${minute}`;
}

function formatTradingViewNativeTimeTick(
  timestamp: number,
  unit: ITradingViewNativeTimeAxisUnit,
  previousTimestamp?: number,
  dateFormatTemplate?: string,
) {
  'worklet';

  const date = new Date(timestamp * 1000);
  const year = date.getFullYear();
  const month = padTimeAxisValue(date.getMonth() + 1);
  const day = padTimeAxisValue(date.getDate());
  const hour = padTimeAxisValue(date.getHours());
  const minute = padTimeAxisValue(date.getMinutes());
  const monthDay = dateFormatTemplate
    ? formatDateTimeParts(
        getDateTimeParts(date),
        omitDateFormatFields(dateFormatTemplate, { hideYear: true }),
      )
    : `${month}/${day}`;

  if (unit === 'minute' || unit === 'hour') {
    const previousDate =
      previousTimestamp === undefined
        ? null
        : new Date(previousTimestamp * 1000);
    const startsNewLocalDay = Boolean(
      previousDate &&
      (date.getFullYear() !== previousDate.getFullYear() ||
        date.getMonth() !== previousDate.getMonth() ||
        date.getDate() !== previousDate.getDate()),
    );
    return startsNewLocalDay || (hour === '00' && minute === '00')
      ? monthDay
      : `${hour}:${minute}`;
  }
  if (unit === 'day') {
    return month === '01' && day === '01' ? year.toString() : monthDay;
  }
  if (unit === 'month') {
    return dateFormatTemplate
      ? formatDateTimeParts(
          getDateTimeParts(date),
          omitDateFormatFields(dateFormatTemplate, { hideDay: true }),
        )
      : `${year}-${month}`;
  }
  return year.toString();
}

function getTimeAxisBucket(
  timestamp: number,
  { step, unit }: ITimeAxisInterval,
) {
  'worklet';

  const date = new Date(timestamp * 1000);
  const localTimestamp =
    timestamp - date.getTimezoneOffset() * SECONDS_PER_MINUTE;
  if (unit === 'minute') {
    return Math.floor(localTimestamp / (step * SECONDS_PER_MINUTE));
  }
  if (unit === 'hour') {
    return Math.floor(localTimestamp / (step * SECONDS_PER_HOUR));
  }

  const year = date.getFullYear();
  if (unit === 'day') {
    const localDay = Math.floor(
      Date.UTC(year, date.getMonth(), date.getDate()) /
        (SECONDS_PER_DAY * 1000),
    );
    return Math.floor(localDay / step);
  }
  if (unit === 'month') {
    return Math.floor((year * 12 + date.getMonth()) / step);
  }
  return Math.floor(year / step);
}

function getClosestTimeAxisInterval({
  intervals,
  minimumSeconds,
  targetSeconds,
}: {
  intervals: ITimeAxisInterval[];
  minimumSeconds: number;
  targetSeconds: number;
}) {
  'worklet';

  const firstEligibleInterval =
    intervals.find(
      ({ minimumRealizableSeconds }) =>
        minimumRealizableSeconds >= minimumSeconds,
    ) ?? intervals[intervals.length - 1];

  return intervals.reduce((closestInterval, currentInterval) => {
    if (currentInterval.minimumRealizableSeconds < minimumSeconds) {
      return closestInterval;
    }

    return Math.abs(currentInterval.approximateSeconds - targetSeconds) <=
      Math.abs(closestInterval.approximateSeconds - targetSeconds)
      ? currentInterval
      : closestInterval;
  }, firstEligibleInterval);
}

export function getTradingViewNativeTimeTickMinimumIndexSpacing(
  pointSpacing: number,
  minimumSpacing?: number,
) {
  'worklet';

  return pointSpacing > 0 && Number.isFinite(pointSpacing)
    ? Math.max(
        Math.ceil(
          (minimumSpacing ?? TRADING_VIEW_NATIVE_TIME_AXIS_MIN_TICK_SPACING) /
            pointSpacing,
        ),
        1,
      )
    : Number.MAX_SAFE_INTEGER;
}

export function getTradingViewNativeTimeAxisLayout({
  denseTimeTicks,
  dateFormatTemplate,
  candleIntervalSeconds,
  chartWidth,
  endIndex,
  minimumIndexSpacing,
  points,
  startIndex,
}: {
  candleIntervalSeconds: number;
  chartWidth: number;
  endIndex: number;
  minimumIndexSpacing: number;
  denseTimeTicks?: boolean;
  points: IMarketTokenKLineDataPoint[];
  startIndex: number;
  dateFormatTemplate?: string;
}): ITradingViewNativeTimeAxisLayout {
  'worklet';

  const clampedStartIndex = Math.min(
    Math.max(Math.floor(startIndex), 0),
    points.length,
  );
  const clampedEndIndex = Math.min(
    Math.max(Math.floor(endIndex), clampedStartIndex),
    points.length,
  );
  const visiblePoints: Array<{ index: number; timestamp: number }> = [];

  for (let index = clampedStartIndex; index < clampedEndIndex; index += 1) {
    const timestamp = points[index]?.t;
    if (Number.isFinite(timestamp)) {
      visiblePoints.push({ index, timestamp });
    }
  }

  if (chartWidth <= 0 || !visiblePoints.length) {
    return { ticks: [], unit: null };
  }

  const firstVisiblePoint = visiblePoints[0];
  const lastVisiblePoint = visiblePoints[visiblePoints.length - 1];
  const visibleDuration = Math.max(
    lastVisiblePoint.timestamp - firstVisiblePoint.timestamp,
    0,
  );
  const maxTickCount = Math.max(
    Math.floor(chartWidth / TRADING_VIEW_NATIVE_TIME_AXIS_TARGET_TICK_SPACING),
    2,
  );
  const targetInterval = visibleDuration / maxTickCount;
  const normalizedMinimumIndexSpacing = Math.max(
    Math.ceil(minimumIndexSpacing),
    1,
  );
  // Select a drawable interval first so viewport changes cannot shift the
  // phase of a finer tick set during collision filtering.
  const minimumInterval =
    candleIntervalSeconds > 0 && Number.isFinite(candleIntervalSeconds)
      ? candleIntervalSeconds * normalizedMinimumIndexSpacing
      : 0;
  const interval = getClosestTimeAxisInterval({
    intervals: denseTimeTicks ? DENSE_TIME_AXIS_INTERVALS : TIME_AXIS_INTERVALS,
    minimumSeconds: minimumInterval,
    targetSeconds: targetInterval,
  });
  // Align an expanded window so nearby viewport updates keep the same
  // tick anchors without rebuilding candidates for the full history.
  const tickWindowPadding = normalizedMinimumIndexSpacing * 2;
  const tickWindowStart = Math.max(
    Math.floor(
      (clampedStartIndex - tickWindowPadding) / normalizedMinimumIndexSpacing,
    ) * normalizedMinimumIndexSpacing,
    0,
  );
  const tickWindowEnd = Math.min(
    Math.ceil(
      (clampedEndIndex + tickWindowPadding) / normalizedMinimumIndexSpacing,
    ) * normalizedMinimumIndexSpacing,
    points.length,
  );
  const ticks: ITradingViewNativeTimeTick[] = [];
  let previousTick: ITradingViewNativeTimeTick | undefined;
  const previousTimestamp =
    tickWindowStart > 0 ? points[tickWindowStart - 1]?.t : undefined;
  let previousBucket =
    typeof previousTimestamp === 'number' && Number.isFinite(previousTimestamp)
      ? getTimeAxisBucket(previousTimestamp, interval)
      : null;

  for (let index = tickWindowStart; index < tickWindowEnd; index += 1) {
    const timestamp = points[index]?.t;
    if (Number.isFinite(timestamp)) {
      const bucket = getTimeAxisBucket(timestamp, interval);
      if (bucket !== previousBucket) {
        previousBucket = bucket;
        if (
          !previousTick ||
          index - previousTick.index >= normalizedMinimumIndexSpacing
        ) {
          const tick = {
            index,
            label: formatTradingViewNativeTimeTick(
              timestamp,
              interval.unit,
              previousTick?.timestamp,
              dateFormatTemplate,
            ),
            timestamp,
          };
          ticks.push(tick);
          previousTick = tick;
        }
      }
    }
  }

  return { ticks, unit: interval.unit };
}

export function getTradingViewNativeChartLayout({
  dateFormatTemplate,
  additionalPriceRange,
  autoScalePointRange,
  candleIntervalSeconds,
  chartType = 'candlestick',
  timeAxisAboveIndicators,
  contentBottomInset = 0,
  priceChartBottomPadding,
  priceChartTop,
  hasVolume,
  height,
  denseTimeTicks,
  minimumTimeTickIndexSpacing,
  points,
  pinnedPriceRange,
  priceAxisWidth,
  priceAxisTickCount,
  timeAxisHeight,
  priceRangeScale = 1,
  priceScaleMode = 'linear',
  visiblePointRange,
  width,
}: {
  additionalPriceRange?: {
    maxPrice: number;
    minPrice: number;
  } | null;
  autoScalePointRange?: ITradingViewNativeVisiblePointRange;
  candleIntervalSeconds: number;
  chartType?: ITradingViewNativeChartType;
  timeAxisAboveIndicators?: boolean;
  contentBottomInset?: number;
  priceChartBottomPadding?: number;
  priceChartTop?: number;
  hasVolume: boolean;
  height: number;
  denseTimeTicks?: boolean;
  minimumTimeTickIndexSpacing: number;
  points: IMarketTokenKLineDataPoint[];
  pinnedPriceRange?: ITradingViewNativePriceRange | null;
  priceAxisWidth: number;
  priceAxisTickCount?: number;
  timeAxisHeight?: number;
  priceRangeScale?: number;
  priceScaleMode?: ITradingViewNativePriceScaleMode;
  visiblePointRange: ITradingViewNativeVisiblePointRange;
  width: number;
  dateFormatTemplate?: string;
}): ITradingViewNativeChartLayout | null {
  'worklet';

  // Imported constants used in default parameters are not captured by the
  // Native worklet serializer. Resolve them inside the worklet body instead.
  const resolvedPriceAxisTickCount =
    priceAxisTickCount ?? TRADING_VIEW_NATIVE_PRICE_AXIS_TICK_COUNT;
  const resolvedTimeAxisHeight =
    timeAxisHeight ?? TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT;
  const chartWidth = getTradingViewNativeChartWidth(width, priceAxisWidth);
  const priceAxisX = TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING + chartWidth;
  const normalizedContentBottomInset = Number.isFinite(contentBottomInset)
    ? Math.max(contentBottomInset, 0)
    : 0;
  const chartTop = priceChartTop ?? TRADING_VIEW_NATIVE_CHART_TOP_PADDING;
  const mainChartBottom = Math.max(
    height - resolvedTimeAxisHeight - normalizedContentBottomInset,
    chartTop,
  );
  const contentHeight =
    mainChartBottom - chartTop - TRADING_VIEW_NATIVE_CHART_BOTTOM_PADDING;
  if (!points.length || chartWidth <= 0 || contentHeight <= 0) {
    return null;
  }

  const scalePointRange = autoScalePointRange ?? visiblePointRange;
  const visiblePointPriceRange = getTradingViewNativePriceRange({
    ...scalePointRange,
    chartType,
    points,
  });
  if (!visiblePointPriceRange) {
    return null;
  }

  const autoPriceRange =
    mergeTradingViewNativePriceRanges({
      additionalPriceRange,
      priceRange: visiblePointPriceRange,
    }) ?? visiblePointPriceRange;
  const {
    maxPrice,
    minPrice,
    mode: resolvedPriceScaleMode,
  } = resolveTradingViewNativePriceRange({
    autoPriceRange: pinnedPriceRange ?? autoPriceRange,
    rangeScale: priceRangeScale,
    requestedMode: priceScaleMode,
  });

  const volumeHeight = hasVolume ? contentHeight * VOLUME_HEIGHT_RATIO : 0;
  const bottomPadding =
    priceChartBottomPadding === undefined
      ? TRADING_VIEW_NATIVE_PRICE_CHART_BOTTOM_PADDING
      : Math.min(priceChartBottomPadding, contentHeight / 4);
  const priceChartHeight = Math.max(
    contentHeight - volumeHeight - bottomPadding,
    0,
  );
  if (priceChartHeight <= 0) {
    return null;
  }
  const volumeBottom =
    mainChartBottom - TRADING_VIEW_NATIVE_CHART_BOTTOM_PADDING;
  const volumeTop = volumeBottom - volumeHeight;
  const priceRange = maxPrice - minPrice;
  const normalizedPriceAxisTickCount = Math.max(
    Math.floor(resolvedPriceAxisTickCount),
    1,
  );
  const priceTickCount =
    priceRange === 0
      ? 1
      : Math.min(
          Math.max(
            Math.floor(
              priceChartHeight /
                TRADING_VIEW_NATIVE_PRICE_AXIS_MIN_TICK_SPACING,
            ) + 1,
            1,
          ),
          normalizedPriceAxisTickCount,
        );
  const priceTicks = Array.from(
    { length: priceTickCount },
    (_, index): ITradingViewNativePriceTick => {
      const progress =
        priceTickCount === 1 ? 0.5 : index / (priceTickCount - 1);
      return {
        price: getTradingViewNativePriceAtProgress({
          maxPrice,
          minPrice,
          mode: resolvedPriceScaleMode,
          progress,
        }),
        y: chartTop + priceChartHeight * progress,
      };
    },
  );
  const maxVolume = getTradingViewNativeMaxVolume({
    ...scalePointRange,
    points,
  });
  const volumeTickCount =
    maxVolume > 0 && volumeHeight > 0
      ? Math.min(
          Math.max(
            Math.floor(
              volumeHeight / TRADING_VIEW_NATIVE_VOLUME_AXIS_MIN_TICK_SPACING,
            ) - 1,
            1,
          ),
          TRADING_VIEW_NATIVE_VOLUME_AXIS_MAX_TICK_COUNT,
        )
      : 0;
  const volumeTicks = Array.from(
    { length: volumeTickCount },
    (_, index): ITradingViewNativeVolumeTick => {
      const progress = (index + 1) / (volumeTickCount + 1);
      return {
        volume: maxVolume * (1 - progress),
        y: volumeTop + volumeHeight * progress,
      };
    },
  );

  const timeTicks = getTradingViewNativeTimeAxisLayout({
    denseTimeTicks,
    dateFormatTemplate,
    candleIntervalSeconds,
    chartWidth,
    ...visiblePointRange,
    minimumIndexSpacing: minimumTimeTickIndexSpacing,
    points,
  }).ticks;

  return {
    autoPriceRange,
    ...(dateFormatTemplate ? { dateFormatTemplate } : {}),
    mainChartBottom,
    priceChartTop: chartTop,
    maxPrice,
    maxVolume,
    minPrice,
    priceAxisX,
    priceChartHeight,
    priceRange,
    priceScaleMode: resolvedPriceScaleMode,
    priceTicks,
    timeAxisY: timeAxisAboveIndicators
      ? mainChartBottom
      : height - resolvedTimeAxisHeight,
    timeAxisHeight: resolvedTimeAxisHeight,
    timeTicks,
    volumeBottom,
    volumeHeight,
    volumeTicks,
    volumeTop,
  };
}

export function getTradingViewNativePriceY(
  price: number,
  {
    maxPrice,
    minPrice,
    priceChartHeight,
    priceChartTop,
    priceScaleMode = 'linear',
  }: Pick<
    ITradingViewNativeChartLayout,
    'maxPrice' | 'minPrice' | 'priceChartHeight'
  > &
    Partial<
      Pick<ITradingViewNativeChartLayout, 'priceScaleMode' | 'priceChartTop'>
    >,
) {
  'worklet';

  const chartTop = priceChartTop ?? TRADING_VIEW_NATIVE_CHART_TOP_PADDING;
  const progress = getTradingViewNativePriceProgress({
    maxPrice,
    minPrice,
    mode: priceScaleMode,
    price,
  });
  return progress === null
    ? chartTop + priceChartHeight + 1
    : chartTop + progress * priceChartHeight;
}

export function getTradingViewNativePriceAtY({
  allowOutsideChart = false,
  maxPrice,
  minPrice,
  priceChartHeight,
  priceScaleMode = 'linear',
  priceChartTop,
  y,
}: {
  priceChartTop?: number;
  allowOutsideChart?: boolean;
  maxPrice: number;
  minPrice: number;
  priceChartHeight: number;
  priceScaleMode?: ITradingViewNativePriceScaleMode;
  y: number;
}) {
  'worklet';

  const chartTop = priceChartTop ?? TRADING_VIEW_NATIVE_CHART_TOP_PADDING;
  const chartBottom = chartTop + priceChartHeight;
  if (
    !Number.isFinite(maxPrice) ||
    !Number.isFinite(minPrice) ||
    !Number.isFinite(y) ||
    priceChartHeight <= 0 ||
    (!allowOutsideChart && (y < chartTop || y > chartBottom))
  ) {
    return null;
  }

  const progress = (y - chartTop) / priceChartHeight;
  return getTradingViewNativePriceAtProgress({
    maxPrice,
    minPrice,
    mode: priceScaleMode,
    progress,
  });
}

export function getTradingViewNativeVolumeAtY({
  maxVolume,
  volumeBottom,
  volumeHeight,
  volumeTop,
  y,
}: {
  maxVolume: number;
  volumeBottom: number;
  volumeHeight: number;
  volumeTop: number;
  y: number;
}) {
  'worklet';

  if (
    !Number.isFinite(maxVolume) ||
    !Number.isFinite(volumeBottom) ||
    !Number.isFinite(volumeHeight) ||
    !Number.isFinite(volumeTop) ||
    !Number.isFinite(y) ||
    maxVolume <= 0 ||
    volumeHeight <= 0 ||
    y < volumeTop ||
    y > volumeBottom
  ) {
    return null;
  }

  const progress = (volumeBottom - y) / volumeHeight;
  return maxVolume * Math.min(Math.max(progress, 0), 1);
}

export function getTradingViewNativeCurrentPriceLayout({
  labelHeight,
  priceChartTop,
  maxPrice,
  minPrice,
  price,
  priceChartHeight,
  priceScaleMode = 'linear',
}: {
  labelHeight: number;
  priceChartTop?: number;
  maxPrice: number;
  minPrice: number;
  price: number;
  priceChartHeight: number;
  priceScaleMode?: ITradingViewNativePriceScaleMode;
}): ITradingViewNativeCurrentPriceLayout | null {
  'worklet';

  if (
    !Number.isFinite(labelHeight) ||
    !Number.isFinite(maxPrice) ||
    !Number.isFinite(minPrice) ||
    !Number.isFinite(price) ||
    !Number.isFinite(priceChartHeight) ||
    labelHeight <= 0 ||
    maxPrice < minPrice ||
    priceChartHeight <= 0
  ) {
    return null;
  }

  const chartTop = priceChartTop ?? TRADING_VIEW_NATIVE_CHART_TOP_PADDING;
  const chartBottom = chartTop + priceChartHeight;
  const lineY = getTradingViewNativePriceY(price, {
    priceChartTop,
    maxPrice,
    minPrice,
    priceChartHeight,
    priceScaleMode,
  });
  if (lineY < chartTop || lineY > chartBottom) {
    return null;
  }

  const maximumLabelTop = Math.max(chartBottom - labelHeight, chartTop);
  return {
    labelTop: Math.min(
      Math.max(lineY - labelHeight / 2, chartTop),
      maximumLabelTop,
    ),
    lineY,
  };
}

export function getTradingViewNativePriceLabelPositions({
  labels,
  anchorId,
  labelHeight,
  minTop,
  maxBottom,
}: {
  labels: readonly { id: string; price: number; top: number }[];
  anchorId?: string;
  labelHeight: number;
  minTop: number;
  maxBottom: number;
}): Record<string, number> {
  'worklet';

  const positions: Record<string, number> = {};
  if (
    !Number.isFinite(labelHeight) ||
    !Number.isFinite(minTop) ||
    !Number.isFinite(maxBottom) ||
    labelHeight <= 0 ||
    maxBottom < minTop
  ) {
    return positions;
  }
  const orderedLabels = labels.filter(
    ({ price, top }) => Number.isFinite(price) && Number.isFinite(top),
  );
  orderedLabels.sort((left, right) => {
    if (left.price !== right.price) return right.price - left.price;
    if (left.id === right.id) return 0;
    // Keep the anchor below equal-price references, as with Prev close.
    if (left.id === anchorId) return 1;
    if (right.id === anchorId) return -1;
    return left.id < right.id ? -1 : 1;
  });
  if (orderedLabels.length === 0) return positions;

  const maxTop = Math.max(minTop, maxBottom - labelHeight);
  const spacing =
    orderedLabels.length > 1
      ? Math.min(labelHeight, (maxTop - minTop) / (orderedLabels.length - 1))
      : 0;
  const maxOffset = Math.max(
    minTop,
    maxTop - (orderedLabels.length - 1) * spacing,
  );
  const blocks: {
    startIndex: number;
    endIndex: number;
    totalOffset: number;
    anchorOffset?: number;
    offset: number;
  }[] = [];

  orderedLabels.forEach((label, index) => {
    // Removing each slot's spacing reduces collision avoidance to ordered offsets.
    const targetOffset = label.top - index * spacing;
    blocks.push({
      startIndex: index,
      endIndex: index,
      totalOffset: targetOffset,
      anchorOffset: label.id === anchorId ? targetOffset : undefined,
      offset: Math.min(Math.max(targetOffset, minTop), maxOffset),
    });
    while (blocks.length > 1) {
      const previous = blocks[blocks.length - 2];
      const current = blocks[blocks.length - 1];
      if (previous.offset <= current.offset) break;
      previous.endIndex = current.endIndex;
      previous.totalOffset += current.totalOffset;
      previous.anchorOffset ??= current.anchorOffset;
      // Colliding neighbors move together; the current-price anchor takes priority.
      const preferredOffset =
        previous.anchorOffset ??
        previous.totalOffset / (previous.endIndex - previous.startIndex + 1);
      previous.offset = Math.min(Math.max(preferredOffset, minTop), maxOffset);
      blocks.pop();
    }
  });
  blocks.forEach(({ startIndex, endIndex, offset }) => {
    for (let index = startIndex; index <= endIndex; index += 1) {
      positions[orderedLabels[index].id] = offset + index * spacing;
    }
  });
  return positions;
}
