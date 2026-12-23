import { EUSMarketSessionKey } from '@onekeyhq/shared/src/utils/tradingHoursUtils';
import type { IMarketStockPublicChartPoint } from '@onekeyhq/shared/types/marketV2';

import {
  resolveStockShareTitleQuote,
  resolveStockShareTitleSession,
} from './stockShareTitleQuote';

const seconds = (iso: string) => Date.parse(iso) / 1000;
const point = (
  iso: string,
  c: number,
  session?: string,
): IMarketStockPublicChartPoint =>
  ({
    t: seconds(iso),
    c,
    ...(session ? { session } : undefined),
  }) as unknown as IMarketStockPublicChartPoint;

// NVDA, 2026-12-18 to 2026-12-22. The regular close is 21:00Z.
const DAILY = [
  point('2026-12-18T21:00:00Z', 141.22),
  point('2026-12-21T21:00:00Z', 141.44),
];
const RESTING = {
  price: '141.44',
  previousClose: '141.22',
  priceChange24hValue: '0.22',
  priceChange24hPercent: '0.1558',
  priceUpdatedAt: '2026-12-21T21:00:00.009Z',
};
const POST = point('2026-12-22T00:59:00Z', 141);
const NIGHT = point('2026-12-22T06:51:00Z', 136.64, 'overnight');
const base = { isHalted: false, dailyPoints: DAILY };

describe('resolveStockShareTitleQuote', () => {
  it('keeps one live price in regular trading', () => {
    const quote = resolveStockShareTitleQuote({
      ...base,
      stockDetail: { ...RESTING, price: '141.45' },
      currentSession: 'regular',
      nowSeconds: seconds('2026-12-21T15:08:00Z'),
      tradePoints: [NIGHT],
    });
    expect(quote?.main.price).toBe('141.45');
    expect(quote?.latest).toBeUndefined();
  });

  it('pairs the close with the overnight trade, measured from that close', () => {
    const quote = resolveStockShareTitleQuote({
      ...base,
      stockDetail: RESTING,
      currentSession: 'overnight',
      nowSeconds: seconds('2026-12-22T06:52:00Z'),
      tradePoints: [POST, NIGHT],
    });
    expect(quote?.main).toMatchObject({
      price: '141.44',
      priceChangeValue: '0.22',
      time: seconds('2026-12-21T21:00:00Z'),
    });
    expect(quote?.latest).toMatchObject({
      price: '136.64',
      session: 'overnight',
      time: seconds('2026-12-22T06:52:00Z'),
      isCurrent: true,
      priceChangeValue: '-4.8',
    });
    expect(Number(quote?.latest?.priceChangePercent)).toBeCloseTo(-3.39, 2);
  });

  it('takes the last close from the daily buckets while pre-market moves the quote', () => {
    const quote = resolveStockShareTitleQuote({
      ...base,
      stockDetail: {
        price: '134.4368',
        previousClose: '141.44',
        priceChange24hValue: '-7.0032',
        priceChange24hPercent: '-4.95',
        priceUpdatedAt: '2026-12-22T12:53:01.000Z',
      },
      currentSession: 'preMarket',
      nowSeconds: seconds('2026-12-22T12:53:30Z'),
      tradePoints: [point('2026-12-22T12:50:00Z', 134.6, 'preMarket')],
    });
    expect(quote?.main).toMatchObject({
      price: '141.44',
      priceChangeValue: '0.22',
      time: seconds('2026-12-21T21:00:00Z'),
    });
    expect(quote?.latest).toMatchObject({
      price: '134.4368',
      session: 'preMarket',
      isCurrent: true,
    });
  });

  it('shows no close move in pre-market until the daily buckets load', () => {
    const quote = resolveStockShareTitleQuote({
      isHalted: false,
      stockDetail: {
        price: '134.44',
        previousClose: '141.44',
        priceChange24hPercent: '-4.95',
        priceUpdatedAt: '2026-12-22T12:53:01.000Z',
      },
      currentSession: 'preMarket',
      nowSeconds: seconds('2026-12-22T12:53:30Z'),
    });
    expect(quote?.main.price).toBe('141.44');
    expect(quote?.main.priceChangePercent).toBeUndefined();
    expect(quote?.latest?.price).toBe('134.44');
  });

  it("uses today's close when the quote itself follows post-market", () => {
    const quote = resolveStockShareTitleQuote({
      ...base,
      stockDetail: {
        price: '141.4',
        previousClose: '141.22',
        priceUpdatedAt: '2026-12-21T22:30:00Z',
      },
      currentSession: 'postMarket',
      nowSeconds: seconds('2026-12-21T22:30:30Z'),
      tradePoints: [],
    });
    expect(quote?.main).toMatchObject({
      price: '141.44',
      priceChangeValue: '0.22',
    });
    expect(quote?.latest).toMatchObject({
      price: '141.4',
      session: 'postMarket',
    });
  });

  it.each([
    ['closed', undefined, '2026-12-22T01:30:00Z', true],
    [
      'overnight without a trade yet',
      'overnight',
      '2026-12-22T02:01:00Z',
      false,
    ],
  ] as const)(
    'rests on the last post-market trade when %s',
    (_name, currentSession, now, isClosed) => {
      const quote = resolveStockShareTitleQuote({
        ...base,
        stockDetail: RESTING,
        currentSession,
        nowSeconds: seconds(now),
        tradePoints: [POST],
      });
      expect(quote?.isClosed).toBe(isClosed);
      expect(quote?.latest).toMatchObject({
        price: '141',
        session: 'postMarket',
        time: seconds('2026-12-22T01:00:00Z'),
        isCurrent: false,
      });
    },
  );

  it('marks the newest trade as settled while halted', () => {
    const quote = resolveStockShareTitleQuote({
      ...base,
      isHalted: true,
      stockDetail: RESTING,
      currentSession: 'overnight',
      nowSeconds: seconds('2026-12-22T07:30:00Z'),
      tradePoints: [NIGHT],
    });
    expect(quote?.latest?.isCurrent).toBe(false);
  });

  it('ignores trades from before the close and tells loading from none', () => {
    const args = {
      ...base,
      stockDetail: RESTING,
      currentSession: 'postMarket' as const,
      nowSeconds: seconds('2026-12-21T21:05:00Z'),
    };
    const early = point('2026-12-21T20:59:00Z', 141.4, 'regular');
    expect(
      resolveStockShareTitleQuote({ ...args, tradePoints: [early] }),
    ).toMatchObject({ latest: undefined, isLatestPending: false });
    expect(resolveStockShareTitleQuote(args)?.isLatestPending).toBe(true);
  });

  it('returns nothing without a usable price', () => {
    expect(
      resolveStockShareTitleQuote({
        ...base,
        stockDetail: { price: '0' },
        nowSeconds: 1,
      }),
    ).toBeUndefined();
  });
});

describe('resolveStockShareTitleSession', () => {
  it('prefers the schedule and falls back to the quote status', () => {
    const marketStatus = { isOpen: true, session: 'REGULAR' };
    expect(
      resolveStockShareTitleSession({
        marketStatus,
        tradingHours: { currentSessionKey: EUSMarketSessionKey.PostMarket },
      }).currentSession,
    ).toBe('postMarket');
    expect(resolveStockShareTitleSession({ marketStatus })).toEqual({
      isKnown: true,
      currentSession: 'regular',
    });
    expect(
      resolveStockShareTitleSession({ marketStatus: { isOpen: false } }),
    ).toEqual({ isKnown: true });
    expect(resolveStockShareTitleSession({}).isKnown).toBe(false);
  });
});
