import {
  getSafeMarketDetailRouteParams,
  hasValidMarketDetailTarget,
} from './marketDetailRouteParams';

describe('marketDetailRouteParams', () => {
  describe('getSafeMarketDetailRouteParams', () => {
    it('returns undefined for missing or non-object params', () => {
      expect(getSafeMarketDetailRouteParams(undefined)).toBeUndefined();
      expect(getSafeMarketDetailRouteParams(null)).toBeUndefined();
      expect(
        getSafeMarketDetailRouteParams(
          'invalid' as unknown as Record<string, unknown>,
        ),
      ).toBeUndefined();
      expect(
        getSafeMarketDetailRouteParams(
          42 as unknown as Record<string, unknown>,
        ),
      ).toBeUndefined();
      expect(
        getSafeMarketDetailRouteParams(
          [] as unknown as Record<string, unknown>,
        ),
      ).toBeUndefined();
    });

    it('returns the original object reference for valid objects', () => {
      const params = { network: 'eth', tokenAddress: '0x123' };
      expect(getSafeMarketDetailRouteParams(params)).toBe(params);
    });
  });

  describe('hasValidMarketDetailTarget', () => {
    it.each([
      undefined,
      null,
      'eth',
      123,
      true,
      [],
      {},
      { network: '', tokenAddress: '' },
      { network: '   ', tokenAddress: '   ', stockId: '' },
      { from: 'marketList' },
    ])('returns false when no valid asset target is present (%p)', (input) => {
      expect(hasValidMarketDetailTarget(input)).toBe(false);
    });

    it.each([
      { stockId: 'AAPL' },
      { network: 'eth', tokenAddress: '0x123' },
      { network: 'btc', isNative: true },
      { network: '', tokenAddress: '', marketTokenId: 'shib' },
      { network: '', tokenAddress: '', swapTokenSymbol: 'ETH' },
      { tokenAddress: '0x123' },
    ])('returns true for valid route params (%p)', (input) => {
      expect(hasValidMarketDetailTarget(input)).toBe(true);
    });
  });
});
