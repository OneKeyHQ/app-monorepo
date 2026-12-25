/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import {
  RECENT_MARKET_TOKEN_QUOTE_TTL_MS,
  applyRecentMarketTokenQuotes,
  clearRecentMarketTokenQuotes,
  getRecentMarketTokenQuoteKey,
  recordRecentMarketTokenQuote,
  useApplyRecentMarketTokenQuotes,
} from './marketRecentTokenQuotes';

import type { IMarketToken } from '../MarketTokenData';

function buildToken(overrides: Partial<IMarketToken> = {}): IMarketToken {
  return {
    id: 'token-1',
    name: 'Test Token',
    symbol: 'TEST',
    address: '0xabc',
    decimals: 18,
    price: 0.7866,
    change24h: 10,
    priceChangeBasePrice: 0.715,
    priceChangeRaw: '10',
    marketCap: 100,
    liquidity: 50,
    transactions: 20,
    uniqueTraders: 15,
    holders: 1000,
    turnover: 200,
    tokenImageUri: '',
    networkLogoUri: '',
    networkId: 'evm--1',
    ...overrides,
  };
}

describe('marketRecentTokenQuotes (OK-62112)', () => {
  beforeEach(() => {
    clearRecentMarketTokenQuotes();
    jest.restoreAllMocks();
  });

  afterEach(() => {
    act(() => {
      clearRecentMarketTokenQuotes();
    });
  });

  it('writes detail live quote back to mounted list, preserves it over unchanged cached REST, and yields to newer REST price', () => {
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);

    const initialToken = buildToken({
      price: 0.7866,
      priceChangeBasePrice: 0.8,
      change24h: -1.675,
    });

    const { result, rerender } = renderHook(
      ({ tokens }: { tokens: IMarketToken[] }) =>
        useApplyRecentMarketTokenQuotes(tokens),
      { initialProps: { tokens: [initialToken] } },
    );

    expect(result.current[0].price).toBe(0.7866);

    // User opens MarketDetailV2 and receives a newer price (0.8164), then navigates back.
    now += 2000;
    act(() => {
      recordRecentMarketTokenQuote(
        {
          networkId: 'evm--1',
          address: '0xAbC',
          price: 0.8164,
        },
        now,
      );
    });

    expect(result.current[0].price).toBe(0.8164);
    expect(result.current[0].change24h).toBeCloseTo(2.05, 2);
    expect(Number(result.current[0].priceChangeRaw)).toBeCloseTo(2.05, 2);

    // Focus refresh returns the same stale cached price from backend: do not snap back.
    now += 1000;
    rerender({
      tokens: [
        buildToken({
          price: 0.7866,
          priceChangeBasePrice: 0.8,
          change24h: -1.675,
        }),
      ],
    });
    expect(result.current[0].price).toBe(0.8164);

    // A later REST refresh returns an actually updated price: newer REST price wins.
    now += 1000;
    rerender({
      tokens: [
        buildToken({
          price: 0.821,
          priceChangeBasePrice: 0.8,
          change24h: 2.625,
        }),
      ],
    });
    expect(result.current[0].price).toBe(0.821);
    expect(result.current[0].change24h).toBe(2.625);
  });

  it('applies recent detail quote when a cached tab remounts, but does not overwrite a fresh post-mount fetch', () => {
    let now = 2_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);

    recordRecentMarketTokenQuote(
      { networkId: 'evm--1', address: '0xabc', price: 0.8164 },
      now,
    );

    // Scenario A: tab remounts with synchronous SWR cache containing stale 0.7866.
    now += 1500;
    const cachedTab = renderHook(() =>
      useApplyRecentMarketTokenQuotes([buildToken({ price: 0.7866 })]),
    );
    expect(cachedTab.result.current[0].price).toBe(0.8164);

    // Scenario B: uncached tab mounts empty, then resolves a fresh remote fetch later.
    const uncachedTab = renderHook(
      ({ tokens }: { tokens: IMarketToken[] }) =>
        useApplyRecentMarketTokenQuotes(tokens),
      { initialProps: { tokens: [] as IMarketToken[] } },
    );
    now += 1000;
    uncachedTab.rerender({
      tokens: [buildToken({ price: 0.85 })],
    });
    expect(uncachedTab.result.current[0].price).toBe(0.85);
  });

  it('matches native tokens via quoteAddress alias and ignores invalid or expired quotes', () => {
    const baseTime = 3_000_000;
    const quotesByKey = new Map([
      [
        getRecentMarketTokenQuoteKey({ networkId: 'evm--1', address: '' }),
        {
          networkId: 'evm--1',
          address: '',
          price: 2500,
          updatedAt: baseTime,
        },
      ],
    ]);
    const nativeToken = buildToken({
      networkId: 'evm--1',
      address: '0x0000000000000000000000000000000000000000',
      quoteAddress: '',
      price: 2400,
      priceChangeBasePrice: undefined,
      change24h: 4.2,
    });
    const seen = new Map([
      [
        getRecentMarketTokenQuoteKey({ networkId: 'evm--1', address: '' }),
        { price: 2400, seenAt: baseTime - 500 },
      ],
    ]);

    const updated = applyRecentMarketTokenQuotes({
      tokens: [nativeToken],
      quotesByKey,
      seenTokenPrices: seen,
      now: baseTime + 5000,
    });
    expect(updated[0].price).toBe(2500);
    expect(updated[0].change24h).toBe(4.2);

    const expired = applyRecentMarketTokenQuotes({
      tokens: [nativeToken],
      quotesByKey,
      seenTokenPrices: seen,
      now: baseTime + RECENT_MARKET_TOKEN_QUOTE_TTL_MS + 1,
    });
    expect(expired).toEqual([nativeToken]);

    // Invalid prices should be ignored.
    jest.spyOn(Date, 'now').mockReturnValue(baseTime);
    recordRecentMarketTokenQuote(
      { networkId: 'evm--1', address: '0xbad', price: 0 },
      baseTime,
    );
    recordRecentMarketTokenQuote(
      { networkId: 'evm--1', address: '0xbad', price: Number.NaN },
      baseTime,
    );
    const badResult = renderHook(() =>
      useApplyRecentMarketTokenQuotes([
        buildToken({ address: '0xbad', price: 1.5 }),
      ]),
    );
    expect(badResult.result.current[0].price).toBe(1.5);
  });

  it('evicts oldest quotes beyond the LRU cap', () => {
    const now = 4_000_000;
    jest.spyOn(Date, 'now').mockReturnValue(now);

    for (let i = 0; i < 35; i += 1) {
      recordRecentMarketTokenQuote(
        {
          networkId: 'evm--1',
          address: `0x${i.toString(16).padStart(4, '0')}`,
          price: 100 + i,
        },
        now + i,
      );
    }

    const oldest = buildToken({ address: '0x0000', price: 1 });
    const newest = buildToken({ address: '0x0022', price: 1 });
    const { result } = renderHook(() =>
      useApplyRecentMarketTokenQuotes([oldest, newest]),
    );

    // 0x0000 was evicted; 0x0022 (index 34) remains cached.
    expect(result.current[0].price).toBe(1);
    expect(result.current[1].price).toBe(134);
  });

  it('automatically expires applied quote overlays after TTL elapses even with unchanged token references', () => {
    jest.useFakeTimers();
    try {
      const stableTokens = [buildToken({ price: 0.7866 })];
      const { result, unmount } = renderHook(() =>
        useApplyRecentMarketTokenQuotes(stableTokens),
      );

      expect(result.current[0].price).toBe(0.7866);

      act(() => {
        recordRecentMarketTokenQuote({
          networkId: 'evm--1',
          address: '0xabc',
          price: 0.8164,
        });
      });
      expect(result.current[0].price).toBe(0.8164);

      act(() => {
        jest.advanceTimersByTime(RECENT_MARKET_TOKEN_QUOTE_TTL_MS - 1);
      });
      expect(result.current[0].price).toBe(0.8164);

      act(() => {
        jest.advanceTimersByTime(2);
      });
      expect(result.current[0].price).toBe(0.7866);

      unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('ignores expired cached timestamps and does not let older quotes overwrite fresher list or recorded quotes', () => {
    let now = 5_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);

    // List mounts empty then receives a fresh REST quote at t = 5_000_000.
    const { result, rerender } = renderHook(
      ({ tokens }: { tokens: IMarketToken[] }) =>
        useApplyRecentMarketTokenQuotes(tokens),
      { initialProps: { tokens: [] as IMarketToken[] } },
    );
    rerender({ tokens: [buildToken({ price: 0.9 })] });
    expect(result.current[0].price).toBe(0.9);

    // Reopening detail seeds a cached detail price from 20s earlier: must NOT overwrite fresher 0.9.
    act(() => {
      recordRecentMarketTokenQuote(
        { networkId: 'evm--1', address: '0xabc', price: 0.75 },
        now - 20_000,
      );
    });
    expect(result.current[0].price).toBe(0.9);

    // A fresh detail response arrives at now + 1000: updates list to 0.95.
    now += 1000;
    act(() => {
      recordRecentMarketTokenQuote(
        { networkId: 'evm--1', address: '0xabc', price: 0.95 },
        now,
      );
    });
    expect(result.current[0].price).toBe(0.95);

    // An older cached snapshot replayed later cannot downgrade the newer 0.95 quote.
    act(() => {
      recordRecentMarketTokenQuote(
        { networkId: 'evm--1', address: '0xabc', price: 0.8 },
        now - 5000,
      );
    });
    expect(result.current[0].price).toBe(0.95);

    // An already-expired cached timestamp is rejected outright.
    act(() => {
      recordRecentMarketTokenQuote(
        { networkId: 'evm--1', address: '0xold', price: 1.23 },
        now - RECENT_MARKET_TOKEN_QUOTE_TTL_MS - 1,
      );
    });
    const oldCheck = renderHook(() =>
      useApplyRecentMarketTokenQuotes([
        buildToken({ address: '0xold', price: 1.0 }),
      ]),
    );
    expect(oldCheck.result.current[0].price).toBe(1.0);
  });
});
