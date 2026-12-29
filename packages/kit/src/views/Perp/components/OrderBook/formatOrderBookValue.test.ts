import BigNumber from 'bignumber.js';

import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';

import { formatOrderBookValue } from './useAggregatedBook';

import type { IOrderBookVariant } from './types';

// The formatter before it skipped numberFormat's argument cache.
function formatWithCachedNumberFormat(
  value: string,
  variant: IOrderBookVariant,
): string {
  if (!value) {
    return '0';
  }
  if (variant === 'mobileVertical') {
    const valueBN = new BigNumber(value);
    if (valueBN.isNaN()) {
      return value;
    }
    if (valueBN.isZero()) {
      return '0';
    }
    if (valueBN.abs().lt(0.01)) {
      return value;
    }
  }
  const formatted = numberFormat(value, { formatter: 'marketCap' });
  if (
    typeof formatted === 'string' &&
    (variant === 'mobileVertical' || /(K|M|B|T)$/.test(formatted))
  ) {
    return formatted;
  }
  return value;
}

const VALUES = [
  '',
  '0',
  '0.0',
  '0.00049',
  '0.00999999',
  '0.01',
  '0.0123',
  '1',
  '1.2',
  '12.345678',
  '999.99',
  '999.995',
  '1000',
  '1234.5',
  '99999',
  '999999.99',
  '1000000',
  '12345678',
  '1234567890',
  '-0.5',
  '-1234.5',
  'abc',
];

describe('formatOrderBookValue', () => {
  it.each(['mobileVertical', 'mobileHorizontal', 'web'] as IOrderBookVariant[])(
    'matches the cached formatter for %s',
    (variant) => {
      VALUES.forEach((value) => {
        expect(formatOrderBookValue(value, variant)).toBe(
          formatWithCachedNumberFormat(value, variant),
        );
      });
    },
  );
});
