import type { IMarketStockTokenCorporateAction } from '@onekeyhq/shared/types/marketV2';

import { getLatestStockTokenDividend } from './useStockTokenDividend';

jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({}));

const dividend: IMarketStockTokenCorporateAction = {
  id: 'dividend',
  type: 'cash_dividend',
  verificationStatus: 'verified',
  effectiveAt: '2026-11-23T14:30:00.000Z',
  treatment: 'balance_multiplier',
  underlyingEvent: { paymentDate: '2026-11-20' },
};

describe('getLatestStockTokenDividend', () => {
  const now = Date.parse('2026-12-08T00:00:00.000Z');

  it('keeps the newest eligible dividend even if other company actions are newer', () => {
    const excluded: IMarketStockTokenCorporateAction[] = [
      { ...dividend, type: 'stock_split', effectiveAt: '2026-12-01T00:00:00Z' },
      {
        ...dividend,
        verificationStatus: 'pending',
        effectiveAt: '2026-12-02T00:00:00Z',
      },
      { ...dividend, effectiveAt: '2026-12-10T00:00:00Z' },
    ];
    expect(getLatestStockTokenDividend(excluded, now)).toBeUndefined();
    expect(
      getLatestStockTokenDividend(
        [
          { ...dividend, effectiveAt: '2026-10-23T00:00:00Z' },
          ...excluded,
          dividend,
        ],
        now,
      ),
    ).toBe(dividend);
  });
});
