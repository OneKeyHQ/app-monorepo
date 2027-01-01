/**
 * HyperLiquid perps price precision utilities
 * Based on: https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size
 */

import BigNumber from 'bignumber.js';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  EPerpsSizeInputMode,
  IPerpsFormattedAssetCtx,
  ISpotFormattedAssetCtx,
} from '@onekeyhq/shared/types/hyperliquid';
import {
  MAX_DECIMALS_PERP,
  MAX_DECIMALS_SPOT,
  MAX_PRICE_INTEGER_DIGITS,
  MAX_SIGNIFICANT_FIGURES,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type {
  IPerpsAssetCtx,
  IPerpsUniverse,
  ISpotAssetCtx,
  ISpotUniverse,
  IWsActiveAssetCtx,
} from '@onekeyhq/shared/types/hyperliquid/sdk';
import {
  EHyperLiquidAbstractionMode,
  ETriggerOrderType,
} from '@onekeyhq/shared/types/hyperliquid/types';
import type {
  IPerpTokenSortDirection,
  IPerpTokenSortField,
  IPerpsDexCrossMargin,
} from '@onekeyhq/shared/types/hyperliquid/types';

import { numberFormat } from './numberUtils';

// Types for liquidation price estimation
interface IMarginTier {
  lowerBound: string;
  maxLeverage: number;
}

interface IResolvedMarginTier {
  lowerBound: BigNumber;
  upperBound: BigNumber | undefined;
  maxLeverage: number;
  maintenanceDeduction: BigNumber;
}

export type IPerpsLiquidationPriceMode = 'market' | 'limit';

export interface IEstimateLiquidationPriceParams {
  side: 'long' | 'short';
  orderSize: BigNumber;
  priceMode: IPerpsLiquidationPriceMode;
  // Limit price used as the liquidation reference.
  orderPrice?: BigNumber;
  // Optional execution boundary for resulting-position notional only.
  estimatedClearingPrice?: BigNumber;
  markPrice: BigNumber;
  reduceOnly?: boolean;
  marginMode: 'cross' | 'isolated';
  leverage: number;
  marginTiers: IMarginTier[] | undefined;
  maxLeverage: number;
  // Signed size of the existing position in the same coin.
  existingPositionSize?: BigNumber;
  // `leverage.rawUsd` of the existing isolated position.
  isolatedRawUsd?: BigNumber;
  // Free collateral net of all cross maintenance margin, before this order.
  crossAvailableAfterMaintenance?: BigNumber;
}

interface IProfitLossParams {
  entryPrice: string | number | BigNumber;
  exitPrice: string | number | BigNumber;
  amount: string | number | BigNumber;
  side: 'long' | 'short';
  formatOptions?: {
    currency?: string;
    decimals?: number;
    showSign?: boolean;
  };
}

/**
 * Count significant figures in a BigNumber
 */
function _countSignificantFigures(price: BigNumber): number {
  if (price.isZero()) return 1;

  const priceStr = price.toFixed(); // Get fixed decimal representation
  const scientificMatch = priceStr.match(/^(\d+(?:\.\d+)?)e([+-]?\d+)$/i);

  if (scientificMatch) {
    // Handle scientific notation
    const [, mantissa] = scientificMatch;
    return mantissa.replace('.', '').replace(/^0+/, '').length;
  }

  // Remove decimal point and leading zeros
  const digits = priceStr.replace('.', '').replace(/^0+/, '');
  return digits.length;
}

/**
 * Calculate valid decimal places for HyperLiquid perp prices
 *
 * HyperLiquid rules:
 * 1. Integer prices are always allowed (regardless of significant figures)
 * 2. Non-integer prices: max 5 significant figures
 * 3. Max decimal places = MAX_DECIMALS_PERP (6 for perps, assuming szDecimals=0)
 *
 * @param marketPrice - The market price to analyze
 * @returns Valid decimal places for the price
 */
function getValidPriceDecimals(marketPrice: string | number): number {
  const price = new BigNumber(marketPrice);

  if (!price.isFinite() || price.isLessThanOrEqualTo(0)) {
    return 2; // Default fallback
  }

  // Rule 1: Integer prices are always allowed
  if (price.isInteger()) {
    return 0;
  }

  // Rule 2: Non-integer prices - apply 5 significant figures limit
  const priceStr = price.toFixed();
  const decimalIndex = priceStr.indexOf('.');

  if (decimalIndex === -1) {
    return 0; // No decimal point
  }

  const actualDecimals = priceStr.length - decimalIndex - 1;
  const significantFigures = _countSignificantFigures(price);

  // For non-integer prices, respect both significant figures and MAX_DECIMALS limits
  let maxAllowedDecimals = Math.min(actualDecimals, MAX_DECIMALS_PERP);

  // Apply 5 significant figures limit
  if (significantFigures > MAX_SIGNIFICANT_FIGURES) {
    const integerPart = price.integerValue(BigNumber.ROUND_DOWN);
    const integerDigits = integerPart.isZero()
      ? 0
      : integerPart.toFixed().length;

    if (integerDigits >= MAX_SIGNIFICANT_FIGURES) {
      maxAllowedDecimals = 0;
    } else {
      const remainingSignificantFigures =
        MAX_SIGNIFICANT_FIGURES - integerDigits;
      maxAllowedDecimals = Math.min(
        maxAllowedDecimals,
        remainingSignificantFigures,
      );
    }
  }

  return Math.max(0, maxAllowedDecimals);
}

/**
 * Calculate maximum decimal places for TradingView price scale
 *
 * This determines the precision that should be supported for trading,
 * allowing users to input prices with appropriate decimal precision.
 *
 * @param marketPrice - The market price to analyze
 * @returns Maximum decimal places for price scale
 */
function getPriceScaleDecimals(marketPrice: string | number): number {
  const price = new BigNumber(marketPrice);

  if (!price.isFinite() || price.isLessThanOrEqualTo(0)) {
    return 2; // Default fallback
  }

  // Calculate integer digits
  const integerPart = price.integerValue(BigNumber.ROUND_DOWN);
  const integerDigits = integerPart.isZero() ? 0 : integerPart.toFixed().length;

  // For TradingView price scale: determine max decimals that would still be valid
  // under HyperLiquid's rules for non-integer prices (5 significant figures max)

  if (integerDigits >= MAX_SIGNIFICANT_FIGURES) {
    // If integer part already uses all 5 significant figures, no decimals allowed
    return 0;
  }

  // Calculate max decimals that keep within 5 sig figs rule for non-integers
  const maxAllowedDecimals = Math.min(
    MAX_SIGNIFICANT_FIGURES - integerDigits,
    MAX_DECIMALS_PERP,
  );

  return Math.max(0, maxAllowedDecimals);
}

/**
 * Determine decimal precision for UI display.
 *
 * Keeps the strict HyperLiquid baseline but, when prices are below 1, preserves
 * the natural decimal length (capped by MAX_DECIMALS_PERP) so that tiny price
 * increments are visible in the UI even if they exceed the trading constraint.
 */
function getDisplayPriceScaleDecimals(marketPrice: string | number): number {
  const baseline = getPriceScaleDecimals(marketPrice);
  const price = new BigNumber(marketPrice);

  if (!price.isFinite() || price.isLessThanOrEqualTo(0)) {
    return baseline;
  }

  if (price.isGreaterThanOrEqualTo(1)) {
    return baseline;
  }

  const priceStr = price.toFixed();
  const decimalIndex = priceStr.indexOf('.');
  if (decimalIndex === -1) {
    return baseline;
  }

  const actualDecimals = priceStr.length - decimalIndex - 1;
  const clampedActual = Math.min(actualDecimals, MAX_DECIMALS_PERP);

  return Math.max(baseline, clampedActual);
}

function calculateDisplayPriceScale(marketPrice: string | number): number {
  const validDecimals = getDisplayPriceScaleDecimals(marketPrice);
  return new BigNumber(10).pow(validDecimals).toNumber();
}

/**
 * Calculate price scale (10^decimals) for TradingView based on valid decimals
 *
 * @param marketPrice - The market price to analyze
 * @returns Price scale for TradingView (e.g., 100 for 2 decimals)
 */
function calculatePriceScale(marketPrice: string | number): number {
  const validDecimals = getPriceScaleDecimals(marketPrice);
  return new BigNumber(10).pow(validDecimals).toNumber();
}

/**
 * Format price according to HyperLiquid precision rules
 *
 * @param marketPrice - The market price to format
 * @returns Formatted price string
 */
function formatPriceToValid(marketPrice: string | number): string {
  const price = new BigNumber(marketPrice);

  if (!price.isFinite() || price.isLessThanOrEqualTo(0)) {
    return '0';
  }

  const validDecimals = getValidPriceDecimals(marketPrice);

  // Format with valid decimals and remove trailing zeros as per HyperLiquid signing requirements
  return price.toFixed(validDecimals).replace(/\.?0+$/, '');
}

/**
 * Count decimal places in a string number
 */
function countDecimalPlaces(value: string): number {
  const decimalIndex = value.indexOf('.');
  if (decimalIndex === -1) return 0;
  return value.length - decimalIndex - 1;
}

/**
 * Get the most frequent decimal place count from an array of values
 */
function getMostFrequentDecimalPlaces(values: string[]): number {
  if (values.length === 0) return 2; // Default fallback

  const decimalCounts = values.map(countDecimalPlaces);
  const frequency: { [key: number]: number } = {};
  // Count frequency of each decimal place count
  decimalCounts.forEach((count) => {
    frequency[count] = (frequency[count] || 0) + 1;
  });

  // Find the decimal place count with highest frequency
  let maxFrequency = 0;
  let mostFrequentDecimals = 2; // Default

  Object.entries(frequency).forEach(([decimals, freq]) => {
    if (freq > maxFrequency) {
      maxFrequency = freq;
      mostFrequentDecimals = parseInt(decimals, 10);
    }
  });

  // If no clear winner (all have same frequency), use the first decimal count encountered
  if (maxFrequency === 1 && Object.keys(frequency).length > 1) {
    mostFrequentDecimals = decimalCounts[0];
  }

  return mostFrequentDecimals;
}

/**
 * Analyze decimal places requirements from order book data
 *
 * Takes the first 2 levels from bids and asks (up to 4 total levels) and analyzes:
 * - Price decimal places from px values
 * - Size decimal places from sz values (applies to both size and cumSize)
 *
 * @param bids - Array of bid levels
 * @param asks - Array of ask levels
 * @returns Object containing price and size decimal places
 */
function analyzeOrderBookPrecision(
  bids: Array<{ px: string; sz: string }>,
  asks: Array<{ px: string; sz: string }>,
): {
  priceDecimals: number;
  sizeDecimals: number;
} {
  // Take first 2 levels from each side (up to 4 total)
  const bidSample = bids.slice(0, 2);
  const askSample = asks.slice(0, 2);
  const allSamples = [...bidSample, ...askSample];

  if (allSamples.length === 0) {
    return { priceDecimals: 2, sizeDecimals: 4 }; // Default fallback
  }

  // Extract px and sz values
  const priceValues = allSamples.map((level) => level.px);
  const sizeValues = allSamples.map((level) => level.sz);

  // Analyze decimal places for each type
  const priceDecimals = getMostFrequentDecimalPlaces(priceValues);
  const sizeDecimals = getMostFrequentDecimalPlaces(sizeValues);

  return {
    priceDecimals,
    sizeDecimals,
  };
}

function resolveOrderBookSizeDecimals({
  bids,
  asks,
  szDecimals,
}: {
  bids: Array<{ px: string; sz: string }>;
  asks: Array<{ px: string; sz: string }>;
  szDecimals?: number;
}): number {
  if (
    szDecimals !== undefined &&
    Number.isInteger(szDecimals) &&
    szDecimals >= 0
  ) {
    return szDecimals;
  }

  return analyzeOrderBookPrecision(bids, asks).sizeDecimals;
}

/**
 * Calculate bid-ask spread percentage
 *
 * Formula: ((bestAsk - bestBid) / midPrice) * 100
 *
 * @param bestBid - Best bid price
 * @param bestAsk - Best ask price
 * @returns Formatted spread percentage string (e.g., "0.025%")
 */
function calculateSpreadPercentage(
  bestBid: string | number,
  bestAsk: string | number,
): string {
  const bestBidBN = new BigNumber(bestBid);
  const bestAskBN = new BigNumber(bestAsk);

  if (
    bestBidBN.isZero() ||
    bestAskBN.isZero() ||
    !bestBidBN.isFinite() ||
    !bestAskBN.isFinite()
  ) {
    return '0.000%';
  }

  // Ensure ask >= bid to avoid negative spreads
  if (bestAskBN.isLessThan(bestBidBN)) {
    return '0.000%';
  }

  const spread = bestAskBN.minus(bestBidBN);
  const midPrice = bestBidBN.plus(bestAskBN).dividedBy(2);

  if (midPrice.isZero()) {
    return '0.000%';
  }

  const spreadPercentage = spread.dividedBy(midPrice).multipliedBy(100);

  return `${spreadPercentage.toFixed(3)}%`;
}

/**
 * Format value to specified decimal places using BigNumber precision
 *
 * @param roundingMode Optional rounding mode (default: BigNumber.ROUND_HALF_UP).
 *   For HyperLiquid wire-safe size/price formatting, prefer BigNumber.ROUND_DOWN
 *   (or use {@link formatHlSize} / {@link formatHlPrice}).
 */
function formatWithPrecision(
  value: string | number | BigNumber,
  decimals: number,
  removeTrailingZeros = false,
  roundingMode: BigNumber.RoundingMode = BigNumber.ROUND_HALF_UP,
): string {
  const bn = value instanceof BigNumber ? value : new BigNumber(value);
  if (!bn.isFinite()) return '0';
  if (removeTrailingZeros) {
    return bn.isInteger()
      ? bn.toFixed(0)
      : bn
          .toFixed(decimals, roundingMode)
          .replace(/(\.\d*?)0+$/, '$1')
          .replace(/\.$/, '');
  }
  return bn.toFixed(decimals, roundingMode);
}

/**
 * Strip a decimal-style string to canonical form.
 * Mirrors the helper used by @nktkas/hyperliquid SDK so we stay 1:1 with HL rules
 * without taking a runtime dependency on the SDK.
 */
function _stripDecimalString(value: string): string {
  return value
    .trim()
    .replace(/^(-?)0+(?=\d)/, '$1') // "00123" → "123"
    .replace(/\.0*$|(\.\d+?)0+$/, '$1') // "1.2000" → "1.2"
    .replace(/^(-?)\./, '$10.') // ".5" → "0.5"
    .replace(/^-?$/, '0') // "" → "0"
    .replace(/^-0$/, '0'); // "-0" → "0"
}

/**
 * Truncate a numeric string to N decimal places (regex-based, no float drift).
 * Equivalent to floor() for non-negative values.
 */
function _truncateToDecimals(value: string, decimals: number): string {
  if (decimals < 0) return '0';
  const re = new RegExp(`^-?(?:\\d+)?(?:\\.\\d{0,${decimals}})?`);
  const matched = value.match(re)?.[0];
  if (!matched) return '0';
  return _stripDecimalString(matched);
}

/**
 * Floor-truncate a numeric string to N significant figures.
 * Used to enforce HyperLiquid's "max 5 significant figures" price rule.
 */
function _truncateToSigFigs(value: string, sig: number): string {
  if (sig < 1) return '0';
  if (/^-?0+(\.0*)?$/.test(value)) return '0';

  const neg = value.startsWith('-');
  const abs = neg ? value.slice(1) : value;
  const [intRaw, decRaw = ''] = abs.split('.');
  const int = intRaw || '0';

  // Compute floor(log10(abs)) without Number conversion (preserves precision).
  let magnitude: number;
  if (int !== '0') {
    magnitude = int.replace(/^0+/, '').length - 1;
  } else {
    const leadingZeros = decRaw.match(/^0*/)?.[0].length ?? 0;
    magnitude = -(leadingZeros + 1);
  }

  // Total available significant digits in the input
  const allSigDigits = (int.replace(/^0+/, '') + decRaw).replace(/^0+/, '');
  if (allSigDigits.length <= sig) return _stripDecimalString(value);

  // Take first `sig` significant digits, pad with zeros up to magnitude+1 length on int side.
  const truncatedSig = allSigDigits.slice(0, sig);
  // Reconstruct number: place decimal point so MSD is at 10^magnitude
  let resultStr: string;
  if (magnitude >= sig - 1) {
    // Pure integer with trailing zeros
    resultStr = truncatedSig + '0'.repeat(magnitude - sig + 1);
  } else if (magnitude >= 0) {
    // Has both integer and decimal parts
    const intLen = magnitude + 1;
    resultStr = `${truncatedSig.slice(0, intLen)}.${truncatedSig.slice(intLen)}`;
  } else {
    // < 1, need leading zeros
    const leadingZeros = -magnitude - 1;
    resultStr = `0.${'0'.repeat(leadingZeros)}${truncatedSig}`;
  }
  return _stripDecimalString((neg ? '-' : '') + resultStr);
}

/**
 * Format a size value into a HyperLiquid wire-safe string.
 *
 * Per {@link https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size HL tick & lot size}:
 * - Size is truncated (floor) to `szDecimals` decimal places.
 * - Trailing zeros stripped.
 *
 * Returns '' if the size truncates to 0 (caller should treat as "size too small").
 */
function formatHlSize(size: BigNumber.Value, szDecimals: number): string {
  const bn = size instanceof BigNumber ? size : new BigNumber(size);
  if (!bn.isFinite() || bn.lte(0)) return '';
  const out = _truncateToDecimals(bn.toFixed(), Math.max(0, szDecimals));
  return out === '0' ? '' : out;
}

function getMinimumOrderSize({
  price,
  szDecimals,
  minimumNotional,
}: {
  price: BigNumber.Value;
  szDecimals: number;
  minimumNotional: number;
}): BigNumber | undefined {
  const priceBN = new BigNumber(price);
  if (!priceBN.isFinite() || priceBN.lte(0)) return undefined;
  return new BigNumber(minimumNotional)
    .dividedBy(priceBN)
    .decimalPlaces(szDecimals, BigNumber.ROUND_CEIL);
}

function getValidPerpsPrice(price?: string | null): string | undefined {
  if (!price) {
    return undefined;
  }

  const priceBN = new BigNumber(price);
  return priceBN.isFinite() && priceBN.gt(0) ? price : undefined;
}

/**
 * Format a price value into a HyperLiquid wire-safe string.
 *
 * Per {@link https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size HL tick & lot size}:
 * - Max 5 significant figures (integer prices are always allowed regardless).
 * - Max decimals = (perp ? 6 : 8) - szDecimals.
 *
 * Returns '' if the price truncates to 0.
 */
function formatHlPrice(
  price: BigNumber.Value,
  szDecimals: number,
  type: 'perp' | 'spot' = 'perp',
): string {
  const bn = price instanceof BigNumber ? price : new BigNumber(price);
  if (!bn.isFinite() || bn.lte(0)) return '';
  const s = bn.toFixed();
  // Integer prices are always valid regardless of significant figures
  if (/^-?\d+$/.test(s)) return _stripDecimalString(s);
  const maxDecimals = Math.max((type === 'perp' ? 6 : 8) - szDecimals, 0);
  let r = _truncateToDecimals(s, maxDecimals);
  if (!r.includes('.')) return r === '0' ? '' : r;
  const [integerPart] = r.split('.');
  const integerDigits = integerPart.replace(/^-?0+/, '').length;
  if (integerDigits >= MAX_SIGNIFICANT_FIGURES) {
    return _stripDecimalString(integerPart);
  }
  r = _truncateToSigFigs(r, MAX_SIGNIFICANT_FIGURES);
  return r === '0' ? '' : r;
}

function getHlPriceTick(
  price: BigNumber.Value,
  szDecimals: number,
  type: 'perp' | 'spot' = 'perp',
): BigNumber | null {
  const priceBN = price instanceof BigNumber ? price : new BigNumber(price);
  if (
    !priceBN.isFinite() ||
    priceBN.lte(0) ||
    !Number.isInteger(szDecimals) ||
    szDecimals < 0
  ) {
    return null;
  }

  const exponent = Number(priceBN.toExponential().split('e')[1]);
  const significantFigureStep = BigNumber.minimum(
    new BigNumber(10).pow(exponent - MAX_SIGNIFICANT_FIGURES + 1),
    1,
  );
  const maxDecimals = Math.max(
    (type === 'perp' ? MAX_DECIMALS_PERP : MAX_DECIMALS_SPOT) - szDecimals,
    0,
  );
  const decimalStep = new BigNumber(10).pow(-maxDecimals);

  return BigNumber.maximum(significantFigureStep, decimalStep);
}

function snapHlPriceToGrid(
  price: BigNumber.Value,
  direction: 'up' | 'down' | 'nearest',
  szDecimals: number,
  type: 'perp' | 'spot' = 'perp',
): BigNumber | null {
  const priceBN = price instanceof BigNumber ? price : new BigNumber(price);
  const tick = getHlPriceTick(priceBN, szDecimals, type);
  if (!tick) {
    return null;
  }

  let roundingMode: BigNumber.RoundingMode = BigNumber.ROUND_HALF_UP;
  if (direction === 'up') {
    roundingMode = BigNumber.ROUND_CEIL;
  } else if (direction === 'down') {
    roundingMode = BigNumber.ROUND_FLOOR;
  }
  const snappedPrice = priceBN
    .dividedBy(tick)
    .integerValue(roundingMode)
    .multipliedBy(tick);

  return snappedPrice.gt(0) ? snappedPrice : null;
}

function getNextHlPrice(
  price: BigNumber.Value,
  direction: 'up' | 'down',
  szDecimals: number,
  type: 'perp' | 'spot' = 'perp',
): BigNumber | null {
  const priceBN = price instanceof BigNumber ? price : new BigNumber(price);
  if (
    !priceBN.isFinite() ||
    priceBN.lte(0) ||
    !Number.isInteger(szDecimals) ||
    szDecimals < 0
  ) {
    return null;
  }

  const maxDecimals = Math.max(
    (type === 'perp' ? MAX_DECIMALS_PERP : MAX_DECIMALS_SPOT) - szDecimals,
    0,
  );
  const minimumStep = new BigNumber(10).pow(-maxDecimals);
  const probe =
    direction === 'up' ? priceBN.plus(minimumStep) : priceBN.minus(minimumStep);
  if (probe.lte(0)) {
    return null;
  }

  const tick = getHlPriceTick(probe, szDecimals, type);
  if (!tick) {
    return null;
  }

  const roundingMode =
    direction === 'up' ? BigNumber.ROUND_CEIL : BigNumber.ROUND_FLOOR;
  let nextPrice = priceBN
    .dividedBy(tick)
    .integerValue(roundingMode)
    .multipliedBy(tick);
  if (direction === 'up' && nextPrice.lte(priceBN)) {
    nextPrice = nextPrice.plus(tick);
  } else if (direction === 'down' && nextPrice.gte(priceBN)) {
    nextPrice = nextPrice.minus(tick);
  }

  return nextPrice.gt(0) ? nextPrice : null;
}

function resolveBboOrderPrice({
  bid,
  ask,
  side,
  type,
  offsetTicks,
  szDecimals,
  assetType = 'perp',
}: {
  bid: BigNumber.Value;
  ask: BigNumber.Value;
  side: 'long' | 'short';
  type: 'counterparty' | 'queue';
  offsetTicks: 0 | 5;
  szDecimals: number;
  assetType?: 'perp' | 'spot';
}): BigNumber | null {
  const useAsk =
    (side === 'long' && type === 'counterparty') ||
    (side === 'short' && type === 'queue');
  const direction: 'up' | 'down' = useAsk ? 'up' : 'down';
  let price = new BigNumber(useAsk ? ask : bid);

  if (!price.isFinite() || price.lte(0)) {
    return null;
  }
  if (offsetTicks === 0) {
    return price;
  }

  for (let index = 0; index < offsetTicks; index += 1) {
    // Spot ticks resolve against MAX_DECIMALS_SPOT (8); reusing the perp rule
    // (6) makes low-priced spot ticks 100x too coarse.
    const nextPrice = getNextHlPrice(price, direction, szDecimals, assetType);
    if (!nextPrice) {
      return null;
    }
    price = nextPrice;
  }

  return price;
}

/**
 * Validate size input based on szDecimals constraint
 *
 * Validates that the input string represents a valid number with appropriate
 * decimal precision based on the szDecimals parameter.
 *
 * @param input - The input string to validate
 * @param szDecimals - Maximum decimal places allowed for this asset
 * @returns True if input is valid, false otherwise
 */
function validateSizeInput(input: string, szDecimals: number): boolean {
  if (!input) return true;
  if (input === '00') return false;

  // Prevent leading zeros like "01", "001" but allow "0", "0.", "0.1"
  if (input.length > 1 && input[0] === '0' && input[1] !== '.') {
    return false;
  }

  if (szDecimals === 0) return /^[0-9]*$/.test(input);
  if (!/^[0-9]*\.?[0-9]*$/.test(input)) return false;

  const [integerPart, dec = ''] = input.split('.');
  if (integerPart.length > 12) return false;
  return dec.length <= szDecimals;
}

/**
 * Format percentage value with appropriate precision
 *
 * Rounds percentage to 2 decimal places and removes trailing zeros
 * to provide clean percentage display.
 *
 * @param percent - The percentage value to format
 * @returns Formatted percentage string without trailing zeros
 */
function formatPercentage(percent: number): string {
  if (!percent || Number.isNaN(percent)) return '0';

  const roundedBN = new BigNumber(percent)
    .multipliedBy(100)
    .integerValue(BigNumber.ROUND_HALF_UP)
    .dividedBy(100);
  if (roundedBN.isInteger()) {
    return roundedBN.toFixed();
  }
  return roundedBN.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Validate price input with significant digits and precision constraints
 *
 * Validates price input according to HyperLiquid rules:
 * 1. Maximum 5 significant digits
 * 2. Decimal places limited by (MAX_DECIMALS_PERP - szDecimals)
 * 3. If integer part >= 5 digits, no decimals allowed
 *
 * @param input - The price input string to validate
 * @param szDecimals - Asset's szDecimals value (default: 2)
 * @returns True if input is valid according to trading rules
 */
function validatePriceInput(input: string, szDecimals = 2): boolean {
  if (!input) return true;

  const text = input.replace(/。/g, '.');
  if (text === '00') return false;

  // Prevent leading zeros like "01", "001" but allow "0", "0.", "0.1"
  if (text.length > 1 && text[0] === '0' && text[1] !== '.') {
    return false;
  }

  const maxDecimals = MAX_DECIMALS_PERP - szDecimals;

  if (!/^[0-9]*\.?[0-9]*$/.test(text) || text.split('.').length > 2)
    return false;
  if (maxDecimals === 0) return !/\./.test(text);

  const [int = '0', dec = ''] = text.split('.');
  if (int.length > MAX_PRICE_INTEGER_DIGITS) return false;
  const hasDecimal = text.includes('.');

  if (dec.length > Math.min(maxDecimals, 6)) return false;

  const intLen = int.replace(/^0+/, '').length;
  const isZeroInt = intLen === 0;

  if (intLen >= MAX_SIGNIFICANT_FIGURES) return !hasDecimal;

  if (isZeroInt) {
    const leadingZeros = dec.match(/^0*/)?.[0].length || 0;
    return dec.length - leadingZeros <= MAX_SIGNIFICANT_FIGURES;
  }

  return intLen + dec.length <= MAX_SIGNIFICANT_FIGURES;
}

// Spot variant: max decimals = MAX_DECIMALS_SPOT - szDecimals (vs PERP's 6).
function validateSpotPriceInput(input: string, szDecimals = 0): boolean {
  if (!input) return true;

  const text = input.replace(/。/g, '.');
  if (text === '00') return false;

  if (text.length > 1 && text[0] === '0' && text[1] !== '.') {
    return false;
  }

  const maxDecimals = Math.max(0, MAX_DECIMALS_SPOT - szDecimals);

  if (!/^[0-9]*\.?[0-9]*$/.test(text) || text.split('.').length > 2)
    return false;
  if (maxDecimals <= 0) return !/\./.test(text);

  const [int = '0', dec = ''] = text.split('.');
  if (int.length > MAX_PRICE_INTEGER_DIGITS) return false;
  const hasDecimal = text.includes('.');

  if (dec.length > maxDecimals) return false;

  const intLen = int.replace(/^0+/, '').length;
  const isZeroInt = intLen === 0;

  if (intLen >= MAX_SIGNIFICANT_FIGURES) return !hasDecimal;

  if (isZeroInt) {
    const leadingZeros = dec.match(/^0*/)?.[0].length || 0;
    return dec.length - leadingZeros <= MAX_SIGNIFICANT_FIGURES;
  }

  return intLen + dec.length <= MAX_SIGNIFICANT_FIGURES;
}

/**
 * Format price to display with significant digits and precision constraints
 *
 * Formats price according to HyperLiquid display rules:
 * 1. Apply 5 significant digits first
 * 2. Apply precision limit based on szDecimals if provided
 * 3. Remove trailing zeros for clean display
 *
 * @param price - The numeric price to format
 * @param szDecimals - Optional asset's szDecimals for precision limiting
 * @returns Formatted price string suitable for display
 */
/**
 * Get valid decimal places for a spot price
 *
 * HyperLiquid spot prices follow: maxDecimals = MAX_DECIMALS_SPOT - szDecimals
 * with up to MAX_SIGNIFICANT_FIGURES significant figures.
 */
function getValidSpotPriceDecimals(
  marketPrice: string | number,
  szDecimals: number,
): number {
  const validPrice = formatHlPrice(marketPrice, szDecimals, 'spot');
  if (!validPrice) {
    return 2;
  }

  const decimalIndex = validPrice.indexOf('.');
  if (decimalIndex === -1) {
    return 0;
  }

  return validPrice.length - decimalIndex - 1;
}

/**
 * Format a spot price to a valid string according to HyperLiquid rules
 */
function formatSpotPriceToValid(
  marketPrice: string | number,
  szDecimals: number,
): string {
  const price = new BigNumber(marketPrice);

  if (!price.isFinite() || price.isLessThanOrEqualTo(0)) {
    return '0';
  }

  return formatHlPrice(price, szDecimals, 'spot') || '0';
}

function formatPriceToSignificantDigits(
  price: number | string | BigNumber | undefined,
  szDecimals?: number,
): string {
  if (!price) return '0';

  const priceBN = price instanceof BigNumber ? price : new BigNumber(price);

  if (!priceBN.isFinite()) return '0';

  if (priceBN.isInteger()) {
    return priceBN.toFixed();
  }

  // Get string representation for precise digit handling
  const priceStr = priceBN.toFixed(); // Full precision without scientific notation
  const [integerPart, decimalPart = ''] = priceStr.split('.');

  // Calculate integer digits (0 doesn't count as significant)
  const integerDigits = integerPart === '0' ? 0 : integerPart.length;

  let result = priceStr;

  // Apply significant figures rule if there are decimal digits
  if (decimalPart) {
    if (integerDigits >= MAX_SIGNIFICANT_FIGURES) {
      // If integer part already uses all significant figures, remove decimals
      result = integerPart;
    } else {
      // Calculate how many decimal digits we can have for significant figures
      const allowedSigFigDecimals = MAX_SIGNIFICANT_FIGURES - integerDigits;

      // For numbers starting with 0 (like 0.0012345), count leading zeros separately
      // But for numbers with integer part > 0, all decimal digits are significant
      if (integerDigits === 0) {
        // Case: 0.xxxx - leading zeros in decimal part don't count as significant
        const leadingZeroMatch = decimalPart.match(/^(0*)/);
        const leadingZeros = leadingZeroMatch ? leadingZeroMatch[1].length : 0;
        const significantDecimalDigits = decimalPart.substring(leadingZeros);

        if (significantDecimalDigits.length > allowedSigFigDecimals) {
          const truncatedSignificant = significantDecimalDigits.substring(
            0,
            allowedSigFigDecimals,
          );
          result = `${integerPart}.${
            leadingZeros > 0 ? '0'.repeat(leadingZeros) : ''
          }${truncatedSignificant}`;
        }
      } else if (decimalPart.length > allowedSigFigDecimals) {
        // Case: X.decimal where X > 0 - all decimal digits are significant
        const truncatedDecimal = decimalPart.substring(
          0,
          allowedSigFigDecimals,
        );
        result = `${integerPart}.${truncatedDecimal}`;
      }
    }
  }

  // Apply szDecimals limit
  const maxAllowedDecimals =
    szDecimals !== undefined && szDecimals >= 0
      ? MAX_DECIMALS_PERP - szDecimals
      : MAX_DECIMALS_PERP;

  const dotIndex = result.indexOf('.');
  if (dotIndex !== -1) {
    const currentDecimalLength = result.length - dotIndex - 1;
    if (currentDecimalLength > maxAllowedDecimals) {
      result =
        maxAllowedDecimals === 0
          ? result.substring(0, dotIndex)
          : result.substring(0, dotIndex + 1 + maxAllowedDecimals);
    }
  }

  // Always remove trailing zeros (this preserves middle zeros but removes end zeros)
  if (result.includes('.')) {
    result = result.replace(/\.?0+$/, '');
  }

  return result;
}

// Hyperliquid's order ticket drops liquidation candidates above this bound.
const MAX_LIQUIDATION_PRICE = new BigNumber('1e15');

function getMaintenanceRate(maxLeverage: number): BigNumber {
  return new BigNumber(1).dividedBy(maxLeverage * 2);
}

// The cumulative deduction keeps maintenance margin continuous across tiers.
function resolveMarginTiers(
  marginTiers: IMarginTier[] | undefined,
  maxLeverage: number,
): IResolvedMarginTier[] {
  const tiers = marginTiers?.length
    ? marginTiers
    : [{ lowerBound: '0', maxLeverage }];
  let deduction = new BigNumber(0);
  return tiers.map((tier, index) => {
    const nextTier = tiers[index + 1];
    const resolved: IResolvedMarginTier = {
      lowerBound: new BigNumber(tier.lowerBound),
      upperBound: nextTier ? new BigNumber(nextTier.lowerBound) : undefined,
      maxLeverage: tier.maxLeverage,
      maintenanceDeduction: deduction,
    };
    if (nextTier) {
      deduction = deduction.plus(
        new BigNumber(nextTier.lowerBound).multipliedBy(
          getMaintenanceRate(nextTier.maxLeverage).minus(
            getMaintenanceRate(tier.maxLeverage),
          ),
        ),
      );
    }
    return resolved;
  });
}

function isNotionalInTier(
  tier: IResolvedMarginTier,
  notional: BigNumber,
): boolean {
  return (
    notional.gte(tier.lowerBound) &&
    (!tier.upperBound || notional.lt(tier.upperBound))
  );
}

function findResolvedMarginTier(
  tiers: IResolvedMarginTier[],
  notional: BigNumber,
): IResolvedMarginTier {
  return tiers.find((tier) => isNotionalInTier(tier, notional)) ?? tiers[0];
}

function getMaintenanceMargin(
  tier: IResolvedMarginTier,
  notional: BigNumber,
): BigNumber {
  return notional
    .multipliedBy(getMaintenanceRate(tier.maxLeverage))
    .minus(tier.maintenanceDeduction);
}

function resolveLiquidationReferencePrice({
  priceMode,
  orderPrice,
  markPrice,
  side,
}: {
  priceMode: IPerpsLiquidationPriceMode;
  orderPrice: BigNumber | undefined;
  markPrice: BigNumber;
  side: 'long' | 'short';
}): BigNumber | null {
  if (priceMode === 'market') {
    return markPrice;
  }
  if (!orderPrice?.isFinite() || orderPrice.lte(0)) {
    return null;
  }
  // A limit that would cross the book fills near mark, so only a resting
  // limit keeps its own price.
  const isResting =
    side === 'long' ? orderPrice.lte(markPrice) : orderPrice.gt(markPrice);
  return isResting ? orderPrice : markPrice;
}

// Mirrors how Hyperliquid re-margins an isolated position: a reduce releases
// its share of the current equity, an add posts notional / leverage.
function resolveIsolatedAccountValue({
  price,
  orderDelta,
  existingPositionSize,
  rawUsd,
  leverage,
}: {
  price: BigNumber;
  orderDelta: BigNumber;
  existingPositionSize: BigNumber;
  rawUsd: BigNumber;
  leverage: number;
}): BigNumber {
  let delta = orderDelta;
  let size = existingPositionSize;
  let raw = rawUsd;
  if (!size.isZero() && delta.gt(0) !== size.gt(0)) {
    const closedSize = BigNumber.min(delta.abs(), size.abs());
    const closedDelta = delta.lt(0) ? closedSize.negated() : closedSize;
    const releasedEquity = raw
      .plus(price.multipliedBy(size))
      .multipliedBy(closedSize.dividedBy(size.abs()));
    raw = raw.minus(releasedEquity).minus(price.multipliedBy(closedDelta));
    delta = delta.minus(closedDelta);
    size = size.plus(closedDelta);
  }
  if (size.isZero() || delta.gt(0) === size.gt(0)) {
    raw = raw
      .plus(price.multipliedBy(delta).abs().dividedBy(leverage))
      .minus(price.multipliedBy(delta));
    size = size.plus(delta);
  }
  if (size.isZero()) {
    return new BigNumber(0);
  }
  return size.multipliedBy(price).plus(raw);
}

function solveLiquidationPrice({
  price,
  positionSize,
  accountValue,
  notional,
  leverage,
  tiers,
}: {
  price: BigNumber;
  positionSize: BigNumber;
  accountValue: BigNumber;
  notional: BigNumber;
  leverage: number;
  tiers: IResolvedMarginTier[];
}): BigNumber | null {
  const absSize = positionSize.abs();
  if (absSize.isZero()) {
    return null;
  }
  const side = positionSize.gt(0) ? 1 : -1;
  const entryTier = findResolvedMarginTier(tiers, notional);
  // Hyperliquid assumes an underfunded order is topped up to initial margin.
  const initialMargin = notional.dividedBy(
    Math.min(leverage, entryTier.maxLeverage),
  );
  const equity = BigNumber.max(accountValue, initialMargin);
  for (const tier of tiers) {
    const candidate = price.minus(
      equity
        .minus(getMaintenanceMargin(tier, notional))
        .multipliedBy(side)
        .dividedBy(absSize)
        .dividedBy(
          new BigNumber(1).minus(
            getMaintenanceRate(tier.maxLeverage).multipliedBy(side),
          ),
        ),
    );
    if (
      candidate.isFinite() &&
      candidate.gt(0) &&
      candidate.lte(MAX_LIQUIDATION_PRICE) &&
      isNotionalInTier(tier, candidate.multipliedBy(absSize))
    ) {
      return candidate;
    }
  }
  return null;
}

/**
 * Pre-trade liquidation price, following Hyperliquid's order ticket estimate:
 * equity uses the reference price, while an optional execution boundary prices
 * the resulting-position notional. Existing callers keep reference-price notional.
 */
function estimateLiquidationPrice(
  params: IEstimateLiquidationPriceParams,
): BigNumber | null {
  const {
    side,
    orderSize,
    priceMode,
    orderPrice,
    estimatedClearingPrice,
    markPrice,
    reduceOnly = false,
    marginMode,
    leverage,
    marginTiers,
    maxLeverage,
    existingPositionSize = new BigNumber(0),
    isolatedRawUsd,
    crossAvailableAfterMaintenance,
  } = params;
  if (
    !markPrice.isFinite() ||
    markPrice.lte(0) ||
    !orderSize.isFinite() ||
    orderSize.lt(0) ||
    !existingPositionSize.isFinite()
  ) {
    return null;
  }
  const direction = side === 'long' ? 1 : -1;
  let fillSize = orderSize;
  if (reduceOnly) {
    // Reduce-only fills stop at the opposite position and never flip it.
    fillSize = existingPositionSize.multipliedBy(direction).gte(0)
      ? new BigNumber(0)
      : BigNumber.min(existingPositionSize.abs(), orderSize);
  }
  const orderDelta = fillSize.multipliedBy(direction);
  const resultingSize = existingPositionSize.plus(orderDelta);
  if (resultingSize.isZero()) {
    return null;
  }
  const price = resolveLiquidationReferencePrice({
    priceMode,
    orderPrice,
    markPrice,
    side,
  });
  if (!price) {
    return null;
  }
  const safeLeverage = leverage > 0 ? leverage : maxLeverage;
  const tiers = resolveMarginTiers(marginTiers, maxLeverage);
  const notionalPrice = estimatedClearingPrice ?? price;
  if (!notionalPrice.isFinite() || notionalPrice.lte(0)) return null;
  const notional = notionalPrice.multipliedBy(resultingSize.abs());

  if (marginMode === 'isolated') {
    const hasExistingPosition = !existingPositionSize.isZero();
    if (hasExistingPosition && !isolatedRawUsd?.isFinite()) {
      return null;
    }
    return solveLiquidationPrice({
      price,
      positionSize: resultingSize,
      accountValue: resolveIsolatedAccountValue({
        price,
        orderDelta,
        existingPositionSize,
        rawUsd:
          hasExistingPosition && isolatedRawUsd
            ? isolatedRawUsd
            : new BigNumber(0),
        leverage: safeLeverage,
      }),
      notional,
      leverage: safeLeverage,
      tiers,
    });
  }

  if (!crossAvailableAfterMaintenance?.isFinite()) {
    return null;
  }
  // The same-coin position is margined again at its new size, so release the
  // maintenance margin it currently holds.
  const existingNotional = existingPositionSize.abs().multipliedBy(markPrice);
  // Equity stays at mark even for a resting limit, as in Hyperliquid's ticket.
  return solveLiquidationPrice({
    price,
    positionSize: resultingSize,
    accountValue: crossAvailableAfterMaintenance.plus(
      getMaintenanceMargin(
        findResolvedMarginTier(tiers, existingNotional),
        existingNotional,
      ),
    ),
    notional,
    leverage: safeLeverage,
    tiers,
  });
}

// Every supported perp dex is collateralized by USDC (spot token 0).
const PERPS_USDC_COLLATERAL_TOKEN = 0;

function buildPerpsCrossMarginByDex(
  clearinghouseStates: Array<
    [
      string,
      (
        | {
            crossMarginSummary?: { accountValue?: string };
            crossMaintenanceMarginUsed?: string;
          }
        | null
        | undefined
      ),
    ]
  >,
): Record<string, IPerpsDexCrossMargin> {
  const crossMarginByDex: Record<string, IPerpsDexCrossMargin> = {};
  clearinghouseStates.forEach(([dex, state]) => {
    if (!state) {
      return;
    }
    crossMarginByDex[dex] = {
      accountValue: state.crossMarginSummary?.accountValue ?? '0',
      maintenanceMarginUsed: state.crossMaintenanceMarginUsed ?? '0',
    };
  });
  return crossMarginByDex;
}

function buildTokenAvailableAfterMaintenanceMap(
  entries: Array<[number, string]> | undefined,
): Record<number, string> | undefined {
  if (!entries) {
    return undefined;
  }
  return Object.fromEntries(entries);
}

// Unified and portfolio margin accounts share collateral across dexes, so
// only spotState reports it; standard accounts margin each dex on its own.
function resolveCrossAvailableAfterMaintenance({
  mode,
  dex,
  tokenToAvailableAfterMaintenance,
  crossMarginByDex,
}: {
  mode: EHyperLiquidAbstractionMode | undefined;
  dex: string;
  tokenToAvailableAfterMaintenance: Record<number, string> | undefined;
  crossMarginByDex: Record<string, IPerpsDexCrossMargin> | undefined;
}): BigNumber | undefined {
  if (!mode) {
    return undefined;
  }
  if (isHyperLiquidAbstractionModeEnabled(mode)) {
    if (!tokenToAvailableAfterMaintenance) {
      return undefined;
    }
    return new BigNumber(
      tokenToAvailableAfterMaintenance[PERPS_USDC_COLLATERAL_TOKEN] ?? 0,
    );
  }
  const dexMargin = crossMarginByDex?.[dex];
  if (!dexMargin) {
    return undefined;
  }
  return new BigNumber(dexMargin.accountValue).minus(
    dexMargin.maintenanceMarginUsed,
  );
}

/**
 * Calculate profit/loss for a position
 *
 * Formula: (exitPrice - entryPrice) * side * amount
 * - For long positions: profit when exitPrice > entryPrice
 * - For short positions: profit when exitPrice < entryPrice
 *
 * @param params - Profit/loss calculation parameters
 * @returns Formatted profit/loss string with currency symbol
 */
function calculateProfitLoss(params: IProfitLossParams): string {
  const { entryPrice, exitPrice, amount, side, formatOptions = {} } = params;

  const { currency = '', decimals = 2, showSign = true } = formatOptions;

  // Convert all inputs to BigNumber for precision
  const entryPriceBN = new BigNumber(entryPrice);
  const exitPriceBN = new BigNumber(exitPrice);
  const amountBN = new BigNumber(amount);

  // Validate inputs
  if (
    !entryPriceBN.isFinite() ||
    !exitPriceBN.isFinite() ||
    !amountBN.isFinite() ||
    entryPriceBN.isZero() ||
    amountBN.isZero()
  ) {
    return `${currency}0.${'0'.repeat(decimals)}`;
  }

  // Calculate profit: (exitPrice - entryPrice) * sideMultiplier * amount
  const sideMultiplier = side === 'long' ? 1 : -1;
  const profit = exitPriceBN
    .minus(entryPriceBN)
    .multipliedBy(sideMultiplier)
    .multipliedBy(amountBN);

  // Format result
  const isNegative = profit.lt(0);
  const absProfit = profit.abs();
  const formattedAmount = absProfit.toFixed(decimals);

  if (showSign) {
    const sign = isNegative ? '-' : '';
    return `${sign}${currency}${formattedAmount}`;
  }

  return isNegative
    ? `-${currency}${formattedAmount}`
    : `${currency}${formattedAmount}`;
}

export function getPerpPriceChangePercent(
  change: BigNumber,
  previousPrice: BigNumber,
): number {
  return previousPrice.isZero()
    ? 0
    : change.dividedBy(previousPrice).multipliedBy(100).toNumber();
}

function formatAssetCtx(
  assetCtx: IWsActiveAssetCtx['ctx'] | null,
): IPerpsFormattedAssetCtx {
  const midPrice = assetCtx?.midPx || '0';
  const ctx: IPerpsFormattedAssetCtx = {
    midPrice,
    lastPrice: midPrice,
    markPrice: assetCtx?.markPx || '0', // indexPrice
    oraclePrice: assetCtx?.oraclePx || '0',
    prevDayPrice: assetCtx?.prevDayPx || '0', // ctx.prevDayPx || markPrice;
    fundingRate: assetCtx?.funding || '0', // funding8h
    openInterest: assetCtx?.openInterest || '0',
    volume24h: assetCtx?.dayNtlVlm || '0',
    change24h: '0',
    change24hPercent: 0,
  };
  const priceDecimals = getValidPriceDecimals(ctx.markPrice);

  const markPriceBN = new BigNumber(ctx.markPrice);
  const prevDayPriceBN = new BigNumber(ctx.prevDayPrice);
  const change24hBN = markPriceBN.minus(prevDayPriceBN);

  const change24h = change24hBN.toFixed(priceDecimals);
  const change24hPercent = getPerpPriceChangePercent(
    change24hBN,
    prevDayPriceBN,
  );

  ctx.change24h = change24h;
  ctx.change24hPercent = change24hPercent;

  return ctx;
}

function formatLargeNumber(
  value: string | number | undefined | null,
  decimals = 2,
): string {
  if (value === null || value === undefined) return '0';
  const num = typeof value === 'string' ? parseFloat(value) : value;
  if (Number.isNaN(num) || num === null || num === undefined) return '0';

  if (num >= 1e12) {
    return `${(num / 1e12).toFixed(decimals)}T`;
  }
  if (num >= 1e9) {
    return `${(num / 1e9).toFixed(decimals)}B`;
  }
  if (num >= 1e6) {
    return `${(num / 1e6).toFixed(decimals)}M`;
  }
  if (num >= 1e3) {
    return `${(num / 1e3).toFixed(decimals)}K`;
  }

  // For smaller numbers, show more precision
  if (num >= 1) {
    return num.toFixed(decimals);
  }
  if (num >= 0.01) {
    return num.toFixed(decimals);
  }
  // For very small numbers, use more decimal places
  return num.toFixed(6);
}

interface ITradingSizeContext {
  side: 'long' | 'short';
  price?: string;
  markPrice?: string;
  maxSize?: BigNumber.Value | null;
  // Standalone triggers use the side's quote balance instead of a size at mark.
  availableToTrade?: Array<number | string>;
  maxTradeSzs?: Array<number | string>;
  leverageValue?: number | string | null;
  fallbackLeverage?: number | string | null;
  szDecimals?: number;
}

interface ITradingSizeParams extends ITradingSizeContext {
  sizeInputMode: EPerpsSizeInputMode;
  manualSize?: string;
  sizePercent?: number;
}

type ISpotBalanceValueItem = {
  coin: string;
  token?: number;
  total: string;
  entryNtl?: string;
};

const HYPERLIQUID_SPOT_STABLE_COINS = new Set(['USDC', 'USDT', 'USDB', 'USDH']);

const isHyperliquidSpotStableCoin = (coin: string) => {
  const normalizedCoin = getSpotTokenDisplayName(coin.toUpperCase());
  return HYPERLIQUID_SPOT_STABLE_COINS.has(normalizedCoin.toUpperCase());
};

function calculateHyperliquidSpotHoldingPnl({
  total,
  entryNtl,
  priceUsd,
  isStable,
}: {
  total: string;
  entryNtl?: string;
  priceUsd?: string;
  isStable: boolean;
}): string | undefined {
  const totalBN = new BigNumber(total);
  const entryNtlBN = new BigNumber(entryNtl || '0');
  const priceUsdBN = new BigNumber(priceUsd || '0');

  if (
    isStable ||
    !priceUsd ||
    !totalBN.isFinite() ||
    !entryNtlBN.isFinite() ||
    !priceUsdBN.isFinite()
  ) {
    return undefined;
  }

  return totalBN.multipliedBy(priceUsdBN).minus(entryNtlBN).toFixed();
}

type ISpotValuationParams = {
  balances: ISpotBalanceValueItem[];
  getMarkPrice: (coin: string) => string | undefined;
  fallbackOutcomes?: ReadonlySet<number>;
};

function sumMarkedBalances(
  balances: ISpotBalanceValueItem[],
  getPrice: ISpotValuationParams['getMarkPrice'],
) {
  let totalUsd = new BigNumber(0);
  const missingPriceCoins: string[] = [];
  balances.forEach(({ coin, total }) => {
    const amount = new BigNumber(total);
    if (!amount.isFinite() || amount.isZero()) return;
    const mark = new BigNumber(getPrice(coin) ?? NaN);
    if (mark.isFinite() && mark.gte(0)) {
      totalUsd = totalUsd.plus(amount.times(mark));
    } else {
      missingPriceCoins.push(coin);
    }
  });
  return { totalUsd: totalUsd.toFixed(), missingPriceCoins };
}

function calculateOutcomeBalancesTotalUsd({
  balances,
  getMarkPrice,
  fallbackOutcomes,
}: ISpotValuationParams) {
  return sumMarkedBalances(
    balances.filter(({ coin }) => coin.startsWith('+')),
    (coin) => {
      const side = coin.slice(1);
      return fallbackOutcomes?.has(Math.floor(Number(side) / 10))
        ? '0'
        : getMarkPrice(`#${side}`);
    },
  );
}

function calculateSpotBalancesTotalUsd(params: ISpotValuationParams) {
  const spot = sumMarkedBalances(
    params.balances.filter(({ coin }) => !coin.startsWith('+')),
    (coin) => (coin === 'USDC' ? '1' : params.getMarkPrice(coin)),
  );
  const outcomes = calculateOutcomeBalancesTotalUsd(params);
  return {
    totalUsd: new BigNumber(spot.totalUsd).plus(outcomes.totalUsd).toFixed(),
    spotTokenTotalUsd: spot.totalUsd,
    missingPriceCoins: [
      ...spot.missingPriceCoins,
      ...outcomes.missingPriceCoins,
    ],
  };
}

const computeEffectivePrice = (
  price?: string,
  markPrice?: string,
): BigNumber | null => {
  if (price) {
    const priceBN = new BigNumber(price);
    if (priceBN.isFinite() && priceBN.gt(0)) {
      return priceBN;
    }
  }

  if (markPrice) {
    const markPriceBN = new BigNumber(markPrice);
    if (markPriceBN.isFinite() && markPriceBN.gt(0)) {
      return markPriceBN;
    }
  }

  return null;
};

const sanitizeManualSize = (size?: string): string => {
  const trimmed = size?.trim();
  if (!trimmed || trimmed === '.' || trimmed === '-') {
    return '0';
  }
  return trimmed;
};

const computeMaxTradeSize = ({
  side,
  price,
  markPrice,
  maxSize,
  availableToTrade,
  maxTradeSzs,
  leverageValue,
  fallbackLeverage,
  szDecimals,
}: ITradingSizeContext): BigNumber => {
  if (maxSize !== undefined && maxSize !== null) {
    const maxSizeBN = new BigNumber(maxSize);
    if (!maxSizeBN.isFinite() || maxSizeBN.lte(0)) {
      return new BigNumber(0);
    }

    const decimals = szDecimals ?? 2;
    return maxSizeBN.decimalPlaces(decimals, BigNumber.ROUND_FLOOR);
  }

  const effectivePrice = computeEffectivePrice(price, markPrice);
  if (!effectivePrice) {
    return new BigNumber(0);
  }

  const index = side === 'long' ? 0 : 1;
  // Convert to quote value once. A round trip through leverage or mark can
  // lose a lot just before the final floor, even at exactly full capacity.
  let notional: BigNumber;
  if (availableToTrade) {
    const balance = new BigNumber(availableToTrade[index] ?? 0);
    const leverage = new BigNumber(leverageValue ?? fallbackLeverage ?? 1);
    if (!balance.gt(0) || !leverage.gt(0)) return new BigNumber(0);
    notional = balance.multipliedBy(leverage);
  } else {
    const maxTradeSz = new BigNumber(maxTradeSzs?.[index] ?? 0);
    const markPriceBN = new BigNumber(markPrice ?? 0);
    if (!maxTradeSz.gt(0) || !markPriceBN.gt(0)) return new BigNumber(0);
    notional = maxTradeSz.multipliedBy(markPriceBN);
  }
  const maxTokens = notional.dividedBy(effectivePrice);

  if (!maxTokens.isFinite() || maxTokens.lte(0)) {
    return new BigNumber(0);
  }

  const decimals = szDecimals ?? 2;
  return maxTokens.decimalPlaces(decimals, BigNumber.ROUND_FLOOR);
};

const resolveTradingSizeBN = ({
  sizeInputMode,
  manualSize,
  sizePercent,
  side,
  price,
  markPrice,
  maxSize,
  availableToTrade,
  maxTradeSzs,
  leverageValue,
  fallbackLeverage,
  szDecimals,
}: ITradingSizeParams): BigNumber => {
  if (sizeInputMode !== 'slider') {
    const sanitized = sanitizeManualSize(manualSize);
    const manualBN = new BigNumber(sanitized);
    return manualBN.isFinite() && manualBN.gte(0) ? manualBN : new BigNumber(0);
  }

  const percentValue = Number.isFinite(sizePercent)
    ? Math.max(0, Math.min(100, sizePercent ?? 0))
    : 0;

  if (percentValue <= 0) {
    return new BigNumber(0);
  }

  const resolvedMaxSize = computeMaxTradeSize({
    side,
    price,
    markPrice,
    maxSize,
    availableToTrade,
    maxTradeSzs,
    leverageValue,
    fallbackLeverage,
    szDecimals,
  });

  if (!resolvedMaxSize.isFinite() || resolvedMaxSize.lte(0)) {
    return new BigNumber(0);
  }

  const percentBN = new BigNumber(percentValue);
  const decimals = szDecimals ?? 2;
  return resolvedMaxSize
    .multipliedBy(percentBN)
    .dividedBy(100)
    .decimalPlaces(decimals, BigNumber.ROUND_FLOOR);
};

const resolveTradingSize = (params: ITradingSizeParams): string => {
  const sizeBN = resolveTradingSizeBN(params);
  if (!sizeBN.isFinite() || sizeBN.lte(0)) {
    return '0';
  }
  return sizeBN.toFixed();
};

/**
 * Sort perps assets by various fields
 * Pre-converts numeric values to avoid repeated conversions during sorting
 * If sortField is empty, returns original order (no sorting)
 */
export function sortPerpsAssetIndices({
  assets,
  assetCtxs,
  sortField,
  sortDirection,
}: {
  assets: IPerpsUniverse[];
  assetCtxs: Record<number, IPerpsAssetCtx>;
  sortField: IPerpTokenSortField | '';
  sortDirection: IPerpTokenSortDirection;
}): number[] {
  if (!assets.length) {
    return [];
  }

  // No sorting - preserve original order
  if (!sortField) {
    return assets.map((_, index) => index);
  }

  const indicesWithData = assets.map((asset, index) => {
    const rawCtx = assetCtxs[asset.assetId];

    const markPrice = Number(rawCtx?.markPx || 0);
    const fundingRate = Number(rawCtx?.funding || 0);
    const volume24h = Number(rawCtx?.dayNtlVlm || 0);
    const openInterest = Number(rawCtx?.openInterest || 0);
    const prevDayPx = Number(rawCtx?.prevDayPx || 0);
    const change24hPercent =
      prevDayPx > 0 ? ((markPrice - prevDayPx) / prevDayPx) * 100 : 0;
    const openInterestValue = openInterest * markPrice;

    return {
      index,
      asset,
      markPrice,
      fundingRate,
      volume24h,
      openInterest,
      openInterestValue,
      change24hPercent,
    };
  });

  indicesWithData.sort((a, b) => {
    let compareResult = 0;

    switch (sortField) {
      case 'name':
        compareResult = a.asset.name.localeCompare(b.asset.name, undefined, {
          sensitivity: 'base',
        });
        break;

      case 'markPrice':
        compareResult = a.markPrice - b.markPrice;
        break;

      case 'change24hPercent':
        compareResult = a.change24hPercent - b.change24hPercent;
        break;

      case 'fundingRate':
        compareResult = a.fundingRate - b.fundingRate;
        break;

      case 'volume24h':
        compareResult = a.volume24h - b.volume24h;
        break;

      case 'openInterest':
        compareResult = a.openInterestValue - b.openInterestValue;
        break;

      case 'marketCap':
        compareResult = 0;
        break;

      default:
        break;
    }

    return sortDirection === 'asc' ? compareResult : -compareResult;
  });

  return indicesWithData.map((item) => item.index);
}

// ── Standalone Trigger Order Utilities ──

/**
 * Map trigger order type to HyperLiquid `isMarket` field.
 *
 * - `isMarket: true` for market triggers, `false` for limit triggers
 */
function mapTriggerOrderType(triggerOrderType: ETriggerOrderType): {
  isMarket: boolean;
} {
  switch (triggerOrderType) {
    case ETriggerOrderType.TRIGGER_MARKET:
      return { isMarket: true };
    case ETriggerOrderType.TRIGGER_LIMIT:
      return { isMarket: false };
    default: {
      const _exhaustive: never = triggerOrderType;
      throw new OneKeyLocalError(
        `Unknown trigger order type: ${String(_exhaustive)}`,
      );
    }
  }
}

/**
 * Infer TP/SL direction from side, triggerPrice, and currentPrice.
 *
 * HL API tpsl semantics (standalone trigger orders):
 * - tpsl='sl': buy triggers when price rises above triggerPx; sell triggers when price drops below
 * - tpsl='tp': buy triggers when price drops below triggerPx; sell triggers when price rises above
 *
 * So for order side:
 * - Long (buy) + trigger > current → 'sl' (buy stop: triggers on price rise)
 * - Long (buy) + trigger < current → 'tp' (buy TP: triggers on price drop)
 * - Short (sell) + trigger > current → 'tp' (sell TP: triggers on price rise)
 * - Short (sell) + trigger < current → 'sl' (sell stop: triggers on price drop)
 */
function inferTpsl(params: {
  side: 'long' | 'short';
  triggerPrice: BigNumber;
  currentPrice: BigNumber;
}): 'tp' | 'sl' {
  const { side, triggerPrice, currentPrice } = params;
  const isAbove = triggerPrice.gt(currentPrice);
  if (side === 'long') {
    return isAbove ? 'sl' : 'tp';
  }
  return isAbove ? 'tp' : 'sl';
}

/**
 * Get the reference price used for trigger order panel calculations.
 *
 * - Market trigger: uses current mid/mark price; triggerPrice is only the activation condition
 * - Limit trigger: uses executionPrice (the limit price for the resulting order)
 * - Fallback: uses triggerPrice, then midPrice
 */
function getTriggerEffectivePrice(params: {
  triggerOrderType: ETriggerOrderType;
  triggerPrice?: string;
  executionPrice?: string;
  midPrice?: string;
}): BigNumber {
  const { triggerOrderType, triggerPrice, executionPrice, midPrice } = params;

  const isLimitTrigger = triggerOrderType === ETriggerOrderType.TRIGGER_LIMIT;

  if (isLimitTrigger && executionPrice) {
    const execBN = new BigNumber(executionPrice);
    if (execBN.isFinite() && execBN.gt(0)) {
      return execBN;
    }
  }

  if (!isLimitTrigger && midPrice) {
    const midBN = new BigNumber(midPrice);
    if (midBN.isFinite() && midBN.gt(0)) {
      return midBN;
    }
  }

  if (triggerPrice) {
    const trigBN = new BigNumber(triggerPrice);
    if (trigBN.isFinite() && trigBN.gt(0)) {
      return trigBN;
    }
  }

  if (midPrice) {
    const midBN = new BigNumber(midPrice);
    if (midBN.isFinite() && midBN.gt(0)) {
      return midBN;
    }
  }

  return new BigNumber(0);
}

export function parseSignatureToRSV(signatureHex: string): {
  r: string;
  s: string;
  v: number;
} {
  const cleanSig = signatureHex.replace(/^0x/, '');
  return {
    r: `0x${cleanSig.slice(0, 64)}`,
    s: `0x${cleanSig.slice(64, 128)}`,
    v: parseInt(cleanSig.slice(128, 130), 16),
  };
}

export function normalizePerpsAccountAddress(address?: string | null) {
  return address?.toLowerCase() ?? null;
}

export function getUsdcWithdrawalBalance(
  balance:
    | {
        availableUsdc?: string;
        mainDexWithdrawable?: string;
        partialUsdcWithdrawable?: string;
      }
    | undefined,
  mode: string | undefined,
  needsReserve: boolean,
) {
  // HyperEVM and CCTP debit the main DEX when abstraction is disabled.
  const mainDexOnly =
    needsReserve && mode === EHyperLiquidAbstractionMode.DISABLED;
  const amount = mainDexOnly
    ? balance?.mainDexWithdrawable
    : (balance?.availableUsdc ?? balance?.partialUsdcWithdrawable);
  return { amount, waitingForMainDex: mainDexOnly && amount === undefined };
}

// Accepted modes — enable-trading force-switches only accounts outside this set.
// PORTFOLIO_MARGIN must stay, or PM accounts get force-reverted to unified.
export function isHyperLiquidAbstractionModeEnabled(
  mode: EHyperLiquidAbstractionMode | string | undefined,
): boolean {
  return (
    mode === EHyperLiquidAbstractionMode.UNIFIED_ACCOUNT ||
    mode === EHyperLiquidAbstractionMode.PORTFOLIO_MARGIN
  );
}

// Parse coin with dex prefix, e.g., "xyz:NVDA" -> { displayName: "NVDA", dexLabel: "xyz" }
export function parseDexCoin(coin: string): {
  displayName: string;
  dexLabel?: string;
} {
  if (coin.includes(':')) {
    const [dexLabel, name] = coin.split(':', 2);
    const displayName = name || coin;
    return {
      displayName,
      dexLabel: dexLabel || undefined,
    };
  }
  return {
    displayName: coin,
    dexLabel: undefined,
  };
}

export interface ITokenSearchAliasItem {
  subtitle?: string;
  aliases: string[];
}

export type ITokenSearchAliases = Record<string, ITokenSearchAliasItem>;

// Every market also carries its pair notations (`btc-usdc`, `btc/usd`) as
// aliases, so matching those would let a quote currency query pull in every
// market that settles in it.
const TOKEN_SEARCH_PAIR_ALIAS_REGEX = /[-/]usdc?$/;

// Mirrors findTokensByAlias for a single market, minus the pair notations.
export function matchesTokenSearchAlias({
  query,
  aliases,
}: {
  query: string;
  aliases: string[] | undefined;
}): boolean {
  if (!query || !aliases?.length) {
    return false;
  }
  const shouldMatchAliasPrefix = /^[a-z0-9]{1,2}$/.test(query);
  return aliases.some((alias) => {
    const normalizedAlias = alias.toLowerCase();
    if (TOKEN_SEARCH_PAIR_ALIAS_REGEX.test(normalizedAlias)) {
      return false;
    }
    return shouldMatchAliasPrefix
      ? normalizedAlias.startsWith(query)
      : normalizedAlias.includes(query);
  });
}

/**
 * Find token symbols by search alias
 * @param query - Search query (already lowercased)
 * @param serverAliases - Server-provided aliases
 * @returns Matched symbol list
 */
export function findTokensByAlias(
  query: string,
  serverAliases?: ITokenSearchAliases,
): string[] {
  if (!serverAliases || Object.keys(serverAliases).length === 0) {
    return [];
  }

  const shouldMatchAliasPrefix = /^[a-z0-9]{1,2}$/.test(query);

  return Object.entries(serverAliases)
    .filter(([, item]) =>
      item.aliases?.some((alias) => {
        const normalizedAlias = alias.toLowerCase();
        return shouldMatchAliasPrefix
          ? normalizedAlias.startsWith(query)
          : normalizedAlias.includes(query);
      }),
    )
    .map(([symbol]) => symbol);
}

export function getTokenSubtitle(
  tokenName: string,
  serverAliases?: ITokenSearchAliases,
): string | undefined {
  return serverAliases?.[tokenName]?.subtitle;
}

// ─── Shared formatting utilities for Perps UI ──────────────────────────────

/**
 * Format a number as USD string using numberFormat 'value' formatter.
 * Optionally shows +/- sign for non-zero values.
 */
export function formatPerpsUsd(
  value: number | null | undefined,
  showSign = false,
): string {
  if (value === null || value === undefined) return '--';
  const bn = new BigNumber(value);
  const abs = bn.abs().toFixed();
  const formatted = numberFormat(abs, {
    formatter: 'value',
    formatterOptions: { currency: '$' },
  });
  if (showSign && !bn.isZero()) {
    return bn.lt(0) ? `-${formatted}` : `+${formatted}`;
  }
  if (bn.lt(0)) {
    return `-${formatted}`;
  }
  return formatted;
}

/**
 * Format a number as compact USD (K/M/B suffixes) using numberFormat 'marketCap' formatter.
 */
export function formatPerpsCompactUsd(value: number): string {
  if (value === 0) return '$0';
  const bn = new BigNumber(value);
  const abs = bn.abs().toFixed();
  const formatted = numberFormat(abs, {
    formatter: 'marketCap',
    formatterOptions: { currency: '$' },
  });
  if (bn.lt(0)) {
    return `-${formatted}`;
  }
  return formatted;
}

const SPOT_MARKET_CAP_SUPPRESSED_TOKENS = new Set([
  'AAVE0',
  'AVAX0',
  'AXL',
  'AZTEC',
  'BASED',
  'BNB0',
  'BZEC',
  'DIME',
  'EX',
  'FEUSD',
  'HMT',
  'HPL',
  'KHYPE',
  'LINK0',
  'LMTS',
  'LTHREE',
  'MNT',
  'MON',
  'MOVE',
  'PEG',
  'PENGU',
  'QONE',
  'REI',
  'SEDA',
  'SEI',
  'SLAY',
  'SOLV',
  'SOON',
  'SPX',
  'STABLE',
  'THBILL',
  'USDE',
  'USDH',
  'USDHL',
  'USDT',
  'USDT0',
  'USDXL',
  'USH',
  'USR',
  'XAUT',
]);

function isSpotMarketCapSuppressedToken(tokenName?: string): boolean {
  if (!tokenName) {
    return false;
  }

  const baseName = tokenName.split('/')[0]?.toUpperCase();
  const displayName = baseName ? getSpotTokenDisplayName(baseName) : undefined;
  return (
    Boolean(baseName && SPOT_MARKET_CAP_SUPPRESSED_TOKENS.has(baseName)) ||
    Boolean(displayName && SPOT_MARKET_CAP_SUPPRESSED_TOKENS.has(displayName))
  );
}

type ISpotMarketCapOverrides = Record<
  string,
  string | number | null | undefined
>;

function getSpotMarketCapOverrideValue(
  tokenName?: string,
  marketCapOverrides?: ISpotMarketCapOverrides,
): string | undefined {
  if (!tokenName || !marketCapOverrides) {
    return undefined;
  }

  const baseName = tokenName.split('/')[0]?.toUpperCase();
  if (!baseName) {
    return undefined;
  }

  const displayKey = getSpotTokenDisplayName(baseName).toLowerCase();
  const value = marketCapOverrides[displayKey];
  const marketCap = new BigNumber(value ?? '0');
  if (!marketCap.isFinite() || marketCap.lte(0)) {
    return undefined;
  }
  return marketCap.toFixed();
}

function getSpotMarketCapValue(
  spotCtx:
    | {
        markPx?: string;
        markPrice?: string;
        totalSupply?: string;
        circulatingSupply?: string;
      }
    | null
    | undefined,
  tokenName?: string,
  marketCapOverrides?: ISpotMarketCapOverrides,
): string | undefined {
  const overrideValue = getSpotMarketCapOverrideValue(
    tokenName,
    marketCapOverrides,
  );
  if (overrideValue) {
    return overrideValue;
  }

  if (isSpotMarketCapSuppressedToken(tokenName)) {
    return undefined;
  }

  const markPrice = new BigNumber(spotCtx?.markPx ?? spotCtx?.markPrice ?? '0');
  const circulatingSupply = new BigNumber(spotCtx?.circulatingSupply ?? '0');

  if (
    !markPrice.isFinite() ||
    !circulatingSupply.isFinite() ||
    markPrice.lte(0) ||
    circulatingSupply.lte(0)
  ) {
    return undefined;
  }

  return circulatingSupply.multipliedBy(markPrice).toFixed();
}

function compareSpotMarketCapValues(
  a: number | undefined,
  b: number | undefined,
  direction: IPerpTokenSortDirection,
): number {
  const aValid = typeof a === 'number' && Number.isFinite(a);
  const bValid = typeof b === 'number' && Number.isFinite(b);

  if (!aValid || !bValid) {
    if (!aValid && !bValid) {
      return 0;
    }
    return aValid ? -1 : 1;
  }

  const cmp = a - b;
  return direction === 'asc' ? cmp : -cmp;
}

/**
 * Return a theme color token based on PnL sign.
 * Positive → '$green11', Negative → '$red11', Zero/null → '$text'.
 */
type IPerpsValueColor = '$text' | '$green11' | '$red11';

export function getPerpsValueColor(
  value: number | null | undefined,
): IPerpsValueColor {
  if (value === null || value === undefined || value === 0) return '$text';
  return value > 0 ? '$green11' : '$red11';
}

/**
 * Compact USD formatter for chart Y-axis labels (lightweight-charts priceFormatter).
 * Output: "$1.2M", "$45K", "$120", "$3.14" etc.
 *
 * NOTE: Keep in sync with `usdPriceFormatter` in LightweightChart/utils/htmlTemplate.ts
 * (native WebView cannot use TS functions, so the logic is duplicated as inline JS).
 */
export function formatChartUsdPrice(price: number): string {
  const abs = Math.abs(price);
  const sign = price < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  }
  if (abs >= 1000) {
    return `${sign}$${(abs / 1000).toFixed(abs >= 10_000 ? 0 : 1)}K`;
  }
  if (Number.isInteger(abs)) {
    return `${sign}$${abs.toFixed(0)}`;
  }
  return `${sign}$${abs.toFixed(2)}`;
}

// ── Spot Asset Context Formatter ──

function formatSpotAssetCtx(
  spotCtx: ISpotAssetCtx | null,
): ISpotFormattedAssetCtx {
  const midPrice = spotCtx?.midPx || '0';
  const markPrice = spotCtx?.markPx || '0';
  const prevDayPrice = spotCtx?.prevDayPx || '0';
  const priceDecimals = getValidPriceDecimals(markPrice);

  const markPriceBN = new BigNumber(markPrice);
  const prevDayPriceBN = new BigNumber(prevDayPrice);
  const change24hBN = markPriceBN.minus(prevDayPriceBN);

  const change24h = change24hBN.toFixed(priceDecimals);
  const change24hPercent = prevDayPriceBN.isZero()
    ? 0
    : change24hBN.dividedBy(prevDayPriceBN).multipliedBy(100).toNumber();

  return {
    midPrice,
    markPrice,
    prevDayPrice,
    volume24h: spotCtx?.dayNtlVlm || '0',
    change24h,
    change24hPercent,
    circulatingSupply: spotCtx?.circulatingSupply || '0',
    totalSupply: spotCtx?.totalSupply || '0',
    dayBaseVlm: spotCtx?.dayBaseVlm || '0',
  };
}

/** Lightweight price entry formatter for spot price map entries (markPx + prevDayPx). */
function formatSpotPriceEntry(spotEntry?: {
  markPx?: string;
  prevDayPx?: string;
}): { change24hPercent: number; markPrice: string } {
  const markPrice = spotEntry?.markPx ?? '0';
  const markPriceNumber = Number(markPrice);
  const prevDayPriceNumber = Number(spotEntry?.prevDayPx ?? '0');
  const change24hPercent =
    Number.isFinite(prevDayPriceNumber) && prevDayPriceNumber > 0
      ? ((markPriceNumber - prevDayPriceNumber) / prevDayPriceNumber) * 100
      : 0;

  return {
    change24hPercent: Number.isFinite(change24hPercent) ? change24hPercent : 0,
    markPrice,
  };
}

// ── Spot Token Utils ──

/* cspell:disable -- HL spot token internal names (UBTC, HPENGU, FXRP, etc.) */
const SPOT_TOKEN_DISPLAY_MAP: Record<string, string> = {
  UBTC: 'BTC',
  UETH: 'ETH',
  USOL: 'SOL',
  UFART: 'FARTCOIN',
  UBONK: 'BONK',
  UPUMP: 'PUMP',
  UENA: 'ENA',
  UXPL: 'XPL',
  UZEC: 'ZEC',
  UMON: 'MON',
  UUUSPX: 'SPX',
  UDOGE: 'DOGE',
  UMOG: 'MOG',
  UWLD: 'WLD',
  UMEGA: 'MEGA',
  UVIRT: 'VIRTUAL',
  USPYX: 'SPYX',
  UDZ: 'DZ',
  LINK0: 'LINK',
  AAVE0: 'AAVE',
  AVAX0: 'AVAX',
  BNB0: 'BNB',
  CFX0: 'CFX',
  PEPE0: 'PEPE',
  TRX0: 'TRX',
  USDT0: 'USDT',
  XAUT0: 'XAUT',
  HPENGU: 'PENGU',
  HPEPE: 'PEPE',
  FXRP: 'XRP',
  XMR1: 'XMR',
  HBNB: 'BNB',
  HSEI: 'SEI',
};

const SPOT_EXTERNAL_MARKET_CAP_COINGECKO_ID_SYMBOL_MAP: Record<string, string> =
  {
    bitcoin: 'btc',
    ethereum: 'eth',
    solana: 'sol',
    fartcoin: 'fartcoin',
    'pump-fun': 'pump',
    bonk: 'bonk',
    plasma: 'xpl',
    doublezero: '2z',
    monad: 'mon',
    ethena: 'ena',
    zcash: 'zec',
    'avalanche-2': 'avax',
  };
/* cspell:enable */

function getSpotTokenDisplayName(rawName: string): string {
  return SPOT_TOKEN_DISPLAY_MAP[rawName] ?? rawName;
}

function getHyperliquidTokenImageUrl(tokenSymbol: string): string {
  const normalizedSymbol = getSpotTokenDisplayName(tokenSymbol);
  return `https://uni.onekey-asset.com/static/hyperliquid/${normalizedSymbol}.png`;
}

// Images are keyed by bare symbol, so `para:STX` (Seagate) would render the
// Stacks icon. Sub-DEX assets prefer `<prefix><SYMBOL>.png` (no separator keeps
// the filename URL-safe) and fall back to the bare file.
function getHyperliquidTokenImageUris(coin: string): string[] {
  const { displayName, dexLabel } = parseDexCoin(coin);
  if (!dexLabel) {
    return [getHyperliquidTokenImageUrl(displayName)];
  }
  // No bare fallback: the bare path belongs to the main dex namespace, so for a
  // symbol listed on both it resolves to a different asset (`STX` is Stacks on
  // the main dex and Seagate on para). A generic icon beats another asset's.
  return [
    `https://uni.onekey-asset.com/static/hyperliquid/${dexLabel}${displayName}.png`,
  ];
}

function formatSpotPairDisplayName(
  baseName: string,
  quoteName: string,
): string {
  return `${getSpotTokenDisplayName(baseName)}/${quoteName}`;
}

function buildPreferredSpotUniverseByBaseNameMap<
  T extends Pick<ISpotUniverse, 'baseName' | 'quoteName'>,
>(spotUniverses: T[]): Record<string, T> {
  const map: Record<string, T> = {};

  // Hyperliquid can list the same spot base token against multiple quotes.
  // Account USD values should use the USDC-quoted universe first so background
  // totals match the holdings list.
  for (const universe of spotUniverses) {
    if (universe.quoteName === 'USDC') {
      map[universe.baseName] = universe;
    }
  }

  for (const universe of spotUniverses) {
    if (!map[universe.baseName]) {
      map[universe.baseName] = universe;
    }
  }

  return map;
}

function getOrderBookSizeDisplaySymbol({
  coin,
  isSpot,
  spotUniverse,
}: {
  coin?: string | null;
  isSpot: boolean;
  spotUniverse?: Pick<ISpotUniverse, 'baseName'> | null;
}): string {
  if (isSpot) {
    const spotBaseName =
      spotUniverse?.baseName ||
      (coin?.includes('/') ? coin.split('/')[0] : coin);
    return spotBaseName ? getSpotTokenDisplayName(spotBaseName) : '';
  }

  return coin ? parseDexCoin(coin).displayName : '';
}

function isSpotInstrument(coin?: string | null): boolean {
  if (!coin) return false;
  return coin.startsWith('@') || coin.includes('/');
}

/**
 * Hyperliquid denominates spot-buy fees in the BASE token (`feeToken` e.g.
 * "MAX"), not USDC. Such a fee amount must never be rendered with a `$` or
 * netted against the USDC-denominated `closedPnl` — a low-priced token fee of
 * 12,319 base units is worth cents, not $12,319. A missing `feeToken` is
 * treated as USDC to keep older cached fills behaving as before.
 */
function isUsdcDenominatedFee(feeToken: string | undefined): boolean {
  return !feeToken || feeToken === 'USDC';
}

function isPredictionMarketInstrument(coin?: string | null): boolean {
  if (!coin) return false;
  return coin.startsWith('#');
}

const SPOT_MIN_VOLUME_STRICT = 10;
const SPOT_SELECTOR_MIN_VOLUME = 1000;

function filterSpotTokensStrict(
  tokens: Array<{ dayNtlVlm: number; midPx: boolean }>,
): Array<{ dayNtlVlm: number; midPx: boolean }> {
  return tokens.filter((t) => t.dayNtlVlm >= SPOT_MIN_VOLUME_STRICT && t.midPx);
}

export {
  formatAssetCtx,
  formatLargeNumber,
  MAX_DECIMALS_PERP,
  getValidPriceDecimals,
  getPriceScaleDecimals,
  getDisplayPriceScaleDecimals,
  calculatePriceScale,
  calculateDisplayPriceScale,
  formatPriceToValid,
  analyzeOrderBookPrecision,
  resolveOrderBookSizeDecimals,
  formatWithPrecision,
  countDecimalPlaces,
  getMostFrequentDecimalPlaces,
  calculateSpreadPercentage,
  validateSizeInput,
  formatPercentage,
  validatePriceInput,
  validateSpotPriceInput,
  formatPriceToSignificantDigits,
  calculateProfitLoss,
  estimateLiquidationPrice,
  buildPerpsCrossMarginByDex,
  buildTokenAvailableAfterMaintenanceMap,
  resolveCrossAvailableAfterMaintenance,
  sanitizeManualSize,
  computeMaxTradeSize,
  resolveTradingSize,
  resolveTradingSizeBN,
  getHyperliquidTokenImageUrl,
  getHyperliquidTokenImageUris,
  mapTriggerOrderType,
  inferTpsl,
  getTriggerEffectivePrice,
  getSpotMarketCapValue,
  compareSpotMarketCapValues,
  isHyperliquidSpotStableCoin,
  calculateHyperliquidSpotHoldingPnl,
  calculateOutcomeBalancesTotalUsd,
  calculateSpotBalancesTotalUsd,
  getValidSpotPriceDecimals,
  formatSpotPriceToValid,
  formatSpotAssetCtx,
  formatSpotPriceEntry,
  isSpotInstrument,
  isUsdcDenominatedFee,
  isPredictionMarketInstrument,
  getSpotTokenDisplayName,
  formatSpotPairDisplayName,
  buildPreferredSpotUniverseByBaseNameMap,
  getOrderBookSizeDisplaySymbol,
  filterSpotTokensStrict,
  SPOT_TOKEN_DISPLAY_MAP,
  SPOT_EXTERNAL_MARKET_CAP_COINGECKO_ID_SYMBOL_MAP,
  SPOT_MIN_VOLUME_STRICT,
  SPOT_SELECTOR_MIN_VOLUME,
  formatHlSize,
  getMinimumOrderSize,
  formatHlPrice,
  getHlPriceTick,
  snapHlPriceToGrid,
  resolveBboOrderPrice,
  getValidPerpsPrice,
};
export default {
  formatAssetCtx,
  formatLargeNumber,
  MAX_DECIMALS_PERP,
  getValidPriceDecimals,
  getPriceScaleDecimals,
  getDisplayPriceScaleDecimals,
  calculatePriceScale,
  calculateDisplayPriceScale,
  formatPriceToValid,
  analyzeOrderBookPrecision,
  resolveOrderBookSizeDecimals,
  formatWithPrecision,
  countDecimalPlaces,
  getMostFrequentDecimalPlaces,
  calculateSpreadPercentage,
  validateSizeInput,
  formatPercentage,
  validatePriceInput,
  validateSpotPriceInput,
  formatPriceToSignificantDigits,
  calculateProfitLoss,
  estimateLiquidationPrice,
  buildPerpsCrossMarginByDex,
  buildTokenAvailableAfterMaintenanceMap,
  resolveCrossAvailableAfterMaintenance,
  sanitizeManualSize,
  computeMaxTradeSize,
  resolveTradingSize,
  resolveTradingSizeBN,
  parseSignatureToRSV,
  getHyperliquidTokenImageUrl,
  getHyperliquidTokenImageUris,
  findTokensByAlias,
  matchesTokenSearchAlias,
  getTokenSubtitle,
  mapTriggerOrderType,
  inferTpsl,
  getTriggerEffectivePrice,
  formatPerpsUsd,
  formatPerpsCompactUsd,
  getPerpsValueColor,
  formatChartUsdPrice,
  getSpotMarketCapValue,
  compareSpotMarketCapValues,
  isHyperliquidSpotStableCoin,
  calculateHyperliquidSpotHoldingPnl,
  calculateOutcomeBalancesTotalUsd,
  calculateSpotBalancesTotalUsd,
  formatSpotAssetCtx,
  formatSpotPriceEntry,
  isSpotInstrument,
  isUsdcDenominatedFee,
  isPredictionMarketInstrument,
  getSpotTokenDisplayName,
  formatSpotPairDisplayName,
  buildPreferredSpotUniverseByBaseNameMap,
  getOrderBookSizeDisplaySymbol,
  filterSpotTokensStrict,
  SPOT_TOKEN_DISPLAY_MAP,
  SPOT_EXTERNAL_MARKET_CAP_COINGECKO_ID_SYMBOL_MAP,
  SPOT_MIN_VOLUME_STRICT,
  SPOT_SELECTOR_MIN_VOLUME,
  getValidSpotPriceDecimals,
  formatSpotPriceToValid,
  formatHlSize,
  getMinimumOrderSize,
  formatHlPrice,
  getHlPriceTick,
  snapHlPriceToGrid,
  resolveBboOrderPrice,
  getValidPerpsPrice,
};
