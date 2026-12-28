import type { IMarketTokenDetail } from '@onekeyhq/shared/types/marketV2';

import {
  createTimeRangeOption,
  createTimeRangeOptions,
} from './createTimeRangeOption';

function detail(priceChange1hPercent?: string) {
  return { priceChange1hPercent } as unknown as IMarketTokenDetail;
}

function option(priceChange1hPercent?: string) {
  return createTimeRangeOption(
    detail(priceChange1hPercent),
    'priceChange1hPercent',
    '1h',
    '1h',
  );
}

describe('createTimeRangeOption', () => {
  it('signs and separates the way the other percentages do', () => {
    expect(option('1.05')?.percentageChange).toBe('+1.05%');
    expect(option('-6.72')?.percentageChange).toBe('-6.72%');
  });

  it('drops the decimals from 1,000% so four cells fit one row', () => {
    expect(option('999.99')?.percentageChange).toBe('+999.99%');
    expect(option('1234.5')?.percentageChange).toBe('+1,235%');
    expect(option('17146.27')?.percentageChange).toBe('+17,146%');
    expect(option('-1000')?.percentageChange).toBe('-1,000%');
  });

  it('shares the 99,999% ceiling instead of clamping at 999.99%', () => {
    expect(option('162649.12')?.percentageChange).toBe('>+99,999%');
    expect(option('-162649.12')?.percentageChange).toBe('>-99,999%');
  });

  it('reads a value that rounds away as flat, with no sign', () => {
    const rounded = option('0.001');
    expect(rounded?.percentageChange).toBe('0.00%');
    expect(rounded?.isZero).toBe(true);
    expect(rounded?.isPositive).toBe(false);
  });

  it('treats an unparseable payload as flat', () => {
    expect(option('--')?.percentageChange).toBe('0.00%');
  });

  it('returns nothing without a value to show', () => {
    expect(option(undefined)).toBeNull();
  });
});

describe('createTimeRangeOptions', () => {
  it('shows a dash in the neutral color in all four cells without any change figure', () => {
    const placeholders = [
      { label: '1H', value: '1h' },
      { label: '4H', value: '4h' },
      { label: '8H', value: '8h' },
      { label: '24H', value: '24h' },
    ].map((cell) => ({
      ...cell,
      percentageChange: '--',
      isPositive: false,
      isZero: true,
    }));

    // No detail: before the request, or after it failed.
    expect(createTimeRangeOptions(undefined)).toEqual(placeholders);
    // A detail that carries no change figure.
    expect(createTimeRangeOptions({} as IMarketTokenDetail)).toEqual(
      placeholders,
    );
  });

  it('keeps a real flat price as 0.00%', () => {
    expect(
      createTimeRangeOptions({
        priceChange1hPercent: '0',
      } as unknown as IMarketTokenDetail),
    ).toEqual([
      {
        label: '1H',
        value: '1h',
        percentageChange: '0.00%',
        isPositive: false,
        isZero: true,
      },
    ]);
  });

  it('lists the cells the detail has a figure for, in order', () => {
    const options = createTimeRangeOptions({
      priceChange24hPercent: '-6.72',
      priceChange4hPercent: '1.05',
    } as unknown as IMarketTokenDetail);

    expect(options.map(({ value }) => value)).toEqual(['4h', '24h']);
    expect(options.map(({ percentageChange }) => percentageChange)).toEqual([
      '+1.05%',
      '-6.72%',
    ]);
  });
});
