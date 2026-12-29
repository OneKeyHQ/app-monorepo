import BigNumber from 'bignumber.js';

import { parseUrl } from '@onekeyhq/shared/src/utils/uriUtils';
import type {
  IMarketStockLatestMultiplierChange,
  IMarketStockMultiplierAdjustment,
  IMarketStockMultiplierSplitRatio,
} from '@onekeyhq/shared/types/marketV2';

export interface IStockCorporateActionToken {
  stockId: string;
  issuer: string;
  symbol?: string;
  latestMultiplierChange?: IMarketStockLatestMultiplierChange;
}

interface IVerifiedStockMultiplierChangeBase {
  effectiveAt: string;
  adjustment: IMarketStockMultiplierAdjustment;
  before?: string;
  after?: string;
  sourceUrl?: string;
}

export interface IVerifiedStockDividendChange extends IVerifiedStockMultiplierChangeBase {
  type: 'dividend';
  stockPayDate: string;
}

export interface IVerifiedStockSplitChange extends IVerifiedStockMultiplierChangeBase {
  type: 'split' | 'reverse_split';
  splitRatio: IMarketStockMultiplierSplitRatio;
  impactFactor: string;
}

export type IVerifiedStockMultiplierChange =
  | IVerifiedStockDividendChange
  | IVerifiedStockSplitChange;

function getSafeHttpUrl(url?: string) {
  const trimmed = url?.trim();
  if (!trimmed) return undefined;
  const schema = parseUrl(trimmed)?.urlSchema;
  return schema === 'https' || schema === 'http' ? trimmed : undefined;
}

function formatSplitFactor(larger: number, smaller: number) {
  return new BigNumber(larger).div(smaller).decimalPlaces(4).toFixed();
}

export function getVerifiedStockMultiplierChange(
  change?: IMarketStockLatestMultiplierChange,
  now = Date.now(),
): IVerifiedStockMultiplierChange | undefined {
  if (
    !change ||
    change.kind !== 'change' ||
    change.timePrecision !== 'exact' ||
    !change.display
  ) {
    return undefined;
  }

  const effectiveAt = change.effectiveAt?.trim();
  const effectiveTime = effectiveAt ? Date.parse(effectiveAt) : Number.NaN;
  if (!effectiveAt || !Number.isFinite(effectiveTime) || effectiveTime > now) {
    return undefined;
  }

  const { display } = change;
  if (display.adjustment !== 'balance' && display.adjustment !== 'price') {
    return undefined;
  }

  const before = change.before?.trim();
  const after = change.after?.trim();
  const hasMultiplierPair = Boolean(before && after && before !== after);
  const base: IVerifiedStockMultiplierChangeBase = {
    effectiveAt,
    adjustment: display.adjustment,
    before: hasMultiplierPair ? before : undefined,
    after: hasMultiplierPair ? after : undefined,
    sourceUrl: getSafeHttpUrl(display.sourceUrl),
  };

  if (display.type === 'dividend') {
    const stockPayDate = display.stockPayDate?.trim();
    if (!stockPayDate || !Number.isFinite(Date.parse(stockPayDate))) {
      return undefined;
    }
    return {
      ...base,
      type: 'dividend',
      stockPayDate,
    };
  }

  if (display.type === 'split' || display.type === 'reverse_split') {
    const numerator = display.splitRatio?.numerator;
    const denominator = display.splitRatio?.denominator;
    if (
      !Number.isFinite(numerator) ||
      !Number.isFinite(denominator) ||
      numerator <= 0 ||
      denominator <= 0 ||
      numerator === denominator
    ) {
      return undefined;
    }
    const isForward = numerator > denominator;
    if (
      (display.type === 'split' && !isForward) ||
      (display.type === 'reverse_split' && isForward)
    ) {
      return undefined;
    }
    return {
      ...base,
      type: display.type,
      splitRatio: { numerator, denominator },
      impactFactor: isForward
        ? formatSplitFactor(numerator, denominator)
        : formatSplitFactor(denominator, numerator),
    };
  }

  return undefined;
}

export function getVerifiedStockDividend(
  change?: IMarketStockLatestMultiplierChange,
  now = Date.now(),
): IVerifiedStockDividendChange | undefined {
  const verified = getVerifiedStockMultiplierChange(change, now);
  return verified?.type === 'dividend' ? verified : undefined;
}

// /tokens returns only the single most recent multiplier change, so a newer
// split or reverse split cannot tell whether an earlier dividend existed.
export function isNonDividendMultiplierChange(
  change?: IMarketStockLatestMultiplierChange,
  now = Date.now(),
) {
  const verified = getVerifiedStockMultiplierChange(change, now);
  if (verified) {
    return verified.type !== 'dividend';
  }
  if (change?.kind !== 'change') {
    return false;
  }
  if (change.display && change.display.type !== 'dividend') {
    return true;
  }
  const reason = change.reason?.trim().toLowerCase();
  return (
    reason === 'split' ||
    reason === 'reversesplit' ||
    reason === 'stock_split' ||
    reason === 'reverse_split'
  );
}

const SHARE_RATIO_DECIMALS = 6;
const SHARE_RATIO_STEP = new BigNumber(1)
  .shiftedBy(-SHARE_RATIO_DECIMALS)
  .toFixed();

/**
 * A shares-per-token ratio or multiplier, which arrive with up to 18
 * decimals, at most six decimals. A positive one too small for them reads as
 * below the smallest step rather than as zero.
 */
export function formatStockShareRatio(value: BigNumber.Value) {
  const ratio = new BigNumber(value);
  if (!ratio.isFinite()) {
    return undefined;
  }
  const rounded = ratio.decimalPlaces(SHARE_RATIO_DECIMALS);
  return ratio.gt(0) && rounded.isZero()
    ? `<${SHARE_RATIO_STEP}`
    : rounded.toFixed();
}
