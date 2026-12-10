import type { IMarketStockLatestMultiplierChange } from '@onekeyhq/shared/types/marketV2';

import {
  getVerifiedStockDividend,
  getVerifiedStockMultiplierChange,
  isNonDividendMultiplierChange,
} from './multiplierChange';

const now = Date.parse('2026-12-10T00:00:00Z');

const dividendChange: IMarketStockLatestMultiplierChange = {
  id: 'aapl-x-div',
  kind: 'change',
  timePrecision: 'exact',
  effectiveAt: '2026-11-12T14:30:00.000Z',
  before: '1.0019',
  after: '1.0027',
  display: {
    type: 'dividend',
    adjustment: 'balance',
    stockPayDate: '2026-11-16',
    cashPaid: false,
    sourceUrl: 'https://docs.xstocks.fi/developers/multipliers',
  },
};

const splitChange: IMarketStockLatestMultiplierChange = {
  id: 'nflx-x-split',
  kind: 'change',
  timePrecision: 'exact',
  effectiveAt: '2026-11-25T14:30:00.000Z',
  before: '1.0019',
  after: '10.0190',
  display: {
    type: 'split',
    adjustment: 'balance',
    splitRatio: { numerator: 10, denominator: 1 },
    sourceUrl: 'https://docs.xstocks.fi/developers/multipliers',
  },
};

const reverseSplitChange: IMarketStockLatestMultiplierChange = {
  id: 'sqqq-x-reverse-split',
  kind: 'change',
  timePrecision: 'exact',
  effectiveAt: '2026-11-21T14:30:00.000Z',
  before: '1',
  after: '0.2',
  display: {
    type: 'reverse_split',
    adjustment: 'balance',
    splitRatio: { numerator: 1, denominator: 5 },
    sourceUrl: 'https://docs.xstocks.fi/developers/multipliers',
  },
};

describe('getVerifiedStockMultiplierChange', () => {
  it('parses verified dividend, split, and reverse split entries', () => {
    expect(getVerifiedStockMultiplierChange(dividendChange, now)).toEqual({
      type: 'dividend',
      effectiveAt: '2026-11-12T14:30:00.000Z',
      stockPayDate: '2026-11-16',
      adjustment: 'balance',
      before: '1.0019',
      after: '1.0027',
      sourceUrl: 'https://docs.xstocks.fi/developers/multipliers',
    });

    expect(getVerifiedStockMultiplierChange(splitChange, now)).toEqual({
      type: 'split',
      effectiveAt: '2026-11-25T14:30:00.000Z',
      splitRatio: { numerator: 10, denominator: 1 },
      impactFactor: '10',
      adjustment: 'balance',
      before: '1.0019',
      after: '10.0190',
      sourceUrl: 'https://docs.xstocks.fi/developers/multipliers',
    });

    expect(getVerifiedStockMultiplierChange(reverseSplitChange, now)).toEqual({
      type: 'reverse_split',
      effectiveAt: '2026-11-21T14:30:00.000Z',
      splitRatio: { numerator: 1, denominator: 5 },
      impactFactor: '5',
      adjustment: 'balance',
      before: '1',
      after: '0.2',
      sourceUrl: 'https://docs.xstocks.fi/developers/multipliers',
    });
  });

  it('rejects missing display, non-exact timing, future effective dates, and inconsistent split ratios', () => {
    expect(getVerifiedStockMultiplierChange(undefined, now)).toBeUndefined();
    expect(
      getVerifiedStockMultiplierChange(
        { ...dividendChange, display: undefined },
        now,
      ),
    ).toBeUndefined();
    expect(
      getVerifiedStockMultiplierChange(
        {
          id: 'observed',
          kind: 'change',
          timePrecision: 'observed',
          display: dividendChange.display,
        },
        now,
      ),
    ).toBeUndefined();
    expect(
      getVerifiedStockMultiplierChange(
        { ...dividendChange, effectiveAt: '2026-12-20T00:00:00.000Z' },
        now,
      ),
    ).toBeUndefined();
    expect(
      getVerifiedStockMultiplierChange(
        {
          ...splitChange,
          display: {
            type: 'split',
            adjustment: 'balance',
            splitRatio: { numerator: 1, denominator: 5 },
            sourceUrl: 'https://docs.xstocks.fi/developers/multipliers',
          },
        },
        now,
      ),
    ).toBeUndefined();
  });

  it('drops non-http source URLs while keeping verified corporate action details', () => {
    const result = getVerifiedStockMultiplierChange(
      {
        ...dividendChange,
        display: {
          type: 'dividend',
          adjustment: 'price',
          stockPayDate: '2026-11-16',
          cashPaid: false,
          sourceUrl: 'ftp://docs.xstocks.fi/multipliers',
        },
      },
      now,
    );
    expect(result).toBeDefined();
    expect(result?.adjustment).toBe('price');
    expect(result?.sourceUrl).toBeUndefined();
  });
});

describe('getVerifiedStockDividend', () => {
  it('returns only verified dividend changes and ignores splits', () => {
    expect(getVerifiedStockDividend(dividendChange, now)?.type).toBe(
      'dividend',
    );
    expect(getVerifiedStockDividend(splitChange, now)).toBeUndefined();
    expect(getVerifiedStockDividend(reverseSplitChange, now)).toBeUndefined();
  });
});

describe('isNonDividendMultiplierChange', () => {
  it('flags split and reverse split records while keeping missing and dividend records false', () => {
    expect(isNonDividendMultiplierChange(undefined, now)).toBe(false);
    expect(isNonDividendMultiplierChange(dividendChange, now)).toBe(false);
    expect(isNonDividendMultiplierChange(splitChange, now)).toBe(true);
    expect(isNonDividendMultiplierChange(reverseSplitChange, now)).toBe(true);
    expect(
      isNonDividendMultiplierChange(
        {
          id: 'unverified-split',
          kind: 'change',
          timePrecision: 'observed',
          reason: 'ReverseSplit',
        },
        now,
      ),
    ).toBe(true);
  });
});
