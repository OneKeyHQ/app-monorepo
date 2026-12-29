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
const window = (key: EUSMarketSessionKey, start: string, end: string) => ({
  key,
  startInstant: Date.parse(start),
  endInstant: Date.parse(end),
});
const POST_WINDOW = window(
  EUSMarketSessionKey.PostMarket,
  '2026-12-21T21:00:00Z',
  '2026-12-22T01:00:00Z',
);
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

  it.each([
    ['loading', undefined, false, true],
    ['failed', undefined, true, false],
    ['empty', [], false, false],
    ['loaded', DAILY, false, false],
  ])(
    "reports the close's move and time as pending only while the daily buckets load (%s)",
    (_name, dailyPoints, isDailyFailed, isMainPending) => {
      const quote = resolveStockShareTitleQuote({
        ...base,
        stockDetail: {
          price: '134.4368',
          previousClose: '141.44',
          priceUpdatedAt: '2026-12-22T12:53:01.000Z',
        },
        currentSession: 'preMarket',
        nowSeconds: seconds('2026-12-22T12:53:30Z'),
        dailyPoints,
        isDailyFailed,
      });
      expect(quote?.main.price).toBe('141.44');
      expect(quote?.latest?.price).toBe('134.4368');
      expect(quote?.isMainPending).toBe(isMainPending);
    },
  );

  it('reports an unconfirmed close as pending until the daily buckets confirm it', () => {
    const resolve = (dailyPoints?: IMarketStockPublicChartPoint[]) =>
      resolveStockShareTitleQuote({
        ...base,
        // Stamped hours after the bell, so it may not be the close.
        stockDetail: { ...RESTING, priceUpdatedAt: '2026-12-22T00:30:00Z' },
        currentSession: 'overnight',
        nowSeconds: seconds('2026-12-22T06:52:00Z'),
        tradePoints: [POST, NIGHT],
        dailyPoints,
      });
    expect(resolve()).toMatchObject({
      isCloseConfirmed: false,
      isMainPending: true,
    });
    expect(resolve(DAILY)).toMatchObject({
      main: { price: '141.44' },
      isCloseConfirmed: true,
      isMainPending: false,
    });
  });

  it('has nothing pending for a resting quote that carries its own move and time', () => {
    const quote = resolveStockShareTitleQuote({
      ...base,
      stockDetail: RESTING,
      currentSession: 'overnight',
      nowSeconds: seconds('2026-12-22T06:52:00Z'),
      dailyPoints: undefined,
    });
    expect(quote?.main.time).toBeDefined();
    expect(quote?.isMainPending).toBe(false);
  });

  it('measures a pre-market trade from the quote when the daily buckets are a day behind', () => {
    // Friday closed at 100 and Monday at 110, but the daily feed still ends on
    // Friday. Tuesday's pre-market trade at 105 is down from 110, not up.
    const quote = resolveStockShareTitleQuote({
      isHalted: false,
      dailyPoints: [
        point('2026-12-17T21:00:00Z', 98),
        point('2026-12-18T21:00:00Z', 100),
      ],
      stockDetail: {
        price: '105',
        previousClose: '110',
        priceChange24hValue: '-5',
        priceChange24hPercent: '-4.5455',
        priceUpdatedAt: '2026-12-22T12:53:01.000Z',
      },
      currentSession: 'preMarket',
      nowSeconds: seconds('2026-12-22T12:53:30Z'),
      tradePoints: [point('2026-12-22T12:50:00Z', 105.2, 'preMarket')],
    });
    expect(quote?.main.price).toBe('110');
    // Its close time and its own move belong to a day the feed has not sent.
    expect(quote?.main.time).toBeUndefined();
    expect(quote?.main.priceChangePercent).toBeUndefined();
    expect(quote?.latest).toMatchObject({
      price: '105',
      session: 'preMarket',
      priceChangeValue: '-5',
    });
    expect(Number(quote?.latest?.priceChangePercent)).toBeCloseTo(-4.55, 2);
  });

  it('keeps a daily close newer than a pre-market quote left from the day before', () => {
    // The quote stopped in Monday's pre-market, so its previous close is
    // Friday's. Monday's close in the daily feed is newer than the quote.
    const quote = resolveStockShareTitleQuote({
      ...base,
      stockDetail: {
        price: '140',
        previousClose: '141.22',
        priceChange24hValue: '-1.22',
        priceChange24hPercent: '-0.8639',
        priceUpdatedAt: '2026-12-21T12:53:01.000Z',
      },
      currentSession: 'preMarket',
      nowSeconds: seconds('2026-12-22T12:53:30Z'),
      tradePoints: [],
    });
    expect(quote?.main).toMatchObject({
      price: '141.44',
      priceChangeValue: '0.22',
      time: seconds('2026-12-21T21:00:00Z'),
    });
    expect(quote?.latest).toBeUndefined();
  });

  it('keeps the daily close when a resting quote still reports the close before', () => {
    // No pre-market trade yet: the quote rests at the last close and its
    // previous close is the day before, which is no sign of a late feed.
    const quote = resolveStockShareTitleQuote({
      ...base,
      stockDetail: RESTING,
      currentSession: 'preMarket',
      nowSeconds: seconds('2026-12-22T09:05:00Z'),
      tradePoints: [],
    });
    expect(quote?.main).toMatchObject({
      price: '141.44',
      priceChangeValue: '0.22',
      time: seconds('2026-12-21T21:00:00Z'),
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

  it.each([
    // Friday closed at 100 and Monday at 100.05, but the feed ends on Friday.
    ['a small move the daily buckets missed', 100.08, 100],
    // The feed is current, but settled Monday a little apart from the quote.
    ['a close the two feeds settled apart', 100.02, 100],
  ])(
    'shows the previous close of a pre-market quote alone after %s',
    (_name, closeBefore, newestClose) => {
      // The two cases cannot be told apart, so neither borrows the daily
      // bucket's date or move for a price that may not be its own.
      const quote = resolveStockShareTitleQuote({
        isHalted: false,
        dailyPoints: [
          point('2026-12-18T21:00:00Z', closeBefore),
          point('2026-12-21T21:00:00Z', newestClose),
        ],
        stockDetail: {
          price: '100.02',
          previousClose: '100.05',
          priceUpdatedAt: '2026-12-22T12:53:01.000Z',
        },
        currentSession: 'preMarket',
        nowSeconds: seconds('2026-12-22T12:53:30Z'),
        tradePoints: [],
      });
      expect(quote?.main.price).toBe('100.05');
      expect(quote?.main.time).toBeUndefined();
      expect(quote?.main.priceChangeValue).toBeUndefined();
      expect(quote?.latest).toMatchObject({
        price: '100.02',
        priceChangeValue: '-0.03',
      });
    },
  );

  it.each([
    ["yesterday's post-market", '2026-12-21T23:30:00.000Z'],
    ["yesterday's pre-market", '2026-12-21T12:53:01.000Z'],
  ])(
    'does not take a previous close from %s as the last close without the daily closes',
    (_name, priceUpdatedAt) => {
      // The day before closed at 100 and yesterday at 110. A quote left from
      // yesterday still reports 100, which 105 would wrongly be up from.
      const quote = resolveStockShareTitleQuote({
        isHalted: false,
        isDailyFailed: true,
        stockDetail: { price: '105', previousClose: '100', priceUpdatedAt },
        currentSession: 'preMarket',
        nowSeconds: seconds('2026-12-22T12:53:30Z'),
        tradePoints: [],
      });
      expect(quote?.main).toMatchObject({ price: '105', time: undefined });
      expect(quote?.main.priceChangeValue).toBeUndefined();
      expect(quote?.latest).toBeUndefined();
      expect(quote?.isCloseConfirmed).toBe(false);
    },
  );

  it('keeps a pre-market trade newer than such a quote, without a move', () => {
    const stale = {
      isHalted: false,
      isDailyFailed: true,
      stockDetail: {
        price: '105',
        previousClose: '100',
        priceUpdatedAt: '2026-12-21T23:30:00.000Z',
      },
      currentSession: 'preMarket' as const,
      nowSeconds: seconds('2026-12-22T12:53:30Z'),
    };
    const quote = resolveStockShareTitleQuote({
      ...stale,
      tradePoints: [
        // From before the quote: not newer than the price already shown.
        point('2026-12-21T23:00:00Z', 104),
        point('2026-12-22T12:50:00Z', 108, 'preMarket'),
      ],
    });
    expect(quote?.main).toMatchObject({ price: '105', time: undefined });
    expect(quote?.isCloseConfirmed).toBe(false);
    expect(quote?.latest).toMatchObject({
      price: '108',
      session: 'preMarket',
      isCurrent: true,
    });
    // 105 is not a close, so 108 is not measured from it.
    expect(quote?.latest?.priceChangeValue).toBeUndefined();
    expect(quote?.latest?.priceChangePercent).toBeUndefined();

    const older = resolveStockShareTitleQuote({
      ...stale,
      tradePoints: [point('2026-12-21T23:00:00Z', 104)],
    });
    expect(older?.latest).toBeUndefined();
  });

  describe('telling the close from a live quote', () => {
    const bell = seconds('2026-12-21T21:00:00Z');
    const post = {
      ...base,
      currentSession: 'postMarket' as const,
      sessionWindows: [POST_WINDOW],
      nowSeconds: bell + 90,
      tradePoints: [],
    };
    const quoteAt = (price: string, time: number) => ({
      ...RESTING,
      price,
      priceUpdatedAt: new Date(time * 1000).toISOString(),
    });

    it('keeps a trade from the first minute after the close apart from it', () => {
      const quote = resolveStockShareTitleQuote({
        ...post,
        stockDetail: quoteAt('142', bell + 30),
      });
      expect(quote?.main).toMatchObject({ price: '141.44', time: bell });
      expect(quote?.latest).toMatchObject({
        price: '142',
        session: 'postMarket',
      });
    });

    it('takes a closing print stamped late as the close', () => {
      const quote = resolveStockShareTitleQuote({
        ...post,
        stockDetail: quoteAt('141.44', bell + 5),
      });
      expect(quote?.main).toMatchObject({ price: '141.44', time: bell });
      expect(quote?.latest).toBeUndefined();
    });

    it('prefers the completed close over a quote from before the bell', () => {
      const quote = resolveStockShareTitleQuote({
        ...post,
        stockDetail: quoteAt('140', bell - 300),
        tradePoints: [POST],
        nowSeconds: seconds('2026-12-22T00:59:30Z'),
      });
      expect(quote?.main).toMatchObject({
        price: '141.44',
        priceChangeValue: '0.22',
        time: bell,
      });
      expect(quote?.latest).toMatchObject({
        price: '141',
        priceChangeValue: '-0.44',
      });
    });

    it.each([
      ['the daily closes are loading', undefined, false, true],
      ['the daily closes failed', undefined, true, false],
      ['the daily feed still ends on yesterday', [DAILY[0]], false, false],
    ])(
      'does not call a live quote the close while %s',
      (_name, dailyPoints, isDailyFailed, isLatestPending) => {
        const quote = resolveStockShareTitleQuote({
          ...post,
          dailyPoints,
          isDailyFailed,
          stockDetail: quoteAt('142', bell + 80),
          tradePoints: [POST],
        });
        expect(quote).toMatchObject({
          main: { price: '142', time: undefined },
          isLatestPending,
        });
        expect(quote?.latest).toBeUndefined();
      },
    );

    it('knows a quote stamped on the bell without the daily closes', () => {
      const quote = resolveStockShareTitleQuote({
        ...base,
        dailyPoints: undefined,
        stockDetail: RESTING,
        currentSession: 'overnight',
        nowSeconds: seconds('2026-12-22T06:52:00Z'),
        tradePoints: [NIGHT],
      });
      expect(quote?.main).toMatchObject({ price: '141.44', time: bell });
      expect(quote?.latest?.price).toBe('136.64');
    });

    it('uses the daily close overnight, not the previous close of the quote', () => {
      const quote = resolveStockShareTitleQuote({
        ...base,
        stockDetail: quoteAt('141', seconds('2026-12-22T00:59:30Z')),
        currentSession: 'overnight',
        nowSeconds: seconds('2026-12-22T02:01:00Z'),
        tradePoints: [],
      });
      expect(quote?.main.price).toBe('141.44');
      expect(quote?.latest).toMatchObject({
        price: '141',
        session: 'postMarket',
        isCurrent: false,
      });
    });

    it('keeps the newest quote when it is back at the close', () => {
      const quote = resolveStockShareTitleQuote({
        ...base,
        // A quote that traded in pre-market reports the last close.
        stockDetail: {
          ...quoteAt('141.44', seconds('2026-12-22T12:53:00Z')),
          previousClose: '141.44',
        },
        currentSession: 'preMarket',
        nowSeconds: seconds('2026-12-22T12:53:30Z'),
        tradePoints: [point('2026-12-22T12:50:00Z', 141.4, 'preMarket')],
      });
      expect(quote?.latest).toMatchObject({
        price: '141.44',
        priceChangeValue: '0',
      });
    });

    it('names an overnight quote as overnight when pre-market opens', () => {
      const open = seconds('2026-12-22T09:00:00Z');
      const quote = resolveStockShareTitleQuote({
        ...base,
        stockDetail: quoteAt('137', open - 40),
        currentSession: 'preMarket',
        nowSeconds: open + 20,
        tradePoints: [],
      });
      expect(quote?.latest).toMatchObject({
        session: 'overnight',
        isCurrent: false,
      });
    });

    it('names a post-market quote kept until pre-market as post-market', () => {
      const quote = resolveStockShareTitleQuote({
        ...base,
        stockDetail: quoteAt('141', seconds('2026-12-22T00:59:30Z')),
        currentSession: 'preMarket',
        sessionWindows: [
          window(
            EUSMarketSessionKey.PreMarket,
            '2026-12-22T09:00:00Z',
            '2026-12-22T14:30:00Z',
          ),
        ],
        nowSeconds: seconds('2026-12-22T09:01:00Z'),
        tradePoints: [],
      });
      expect(quote?.latest).toMatchObject({
        session: 'postMarket',
        isCurrent: false,
      });
    });

    it.each([
      ['in the gap after post-market', undefined, '2026-12-22T01:30:00Z'],
      ['without a schedule', 'postMarket', '2026-12-21T21:01:00Z'],
    ] as const)(
      "keeps Monday's close over Friday's daily one %s",
      (_name, currentSession, now) => {
        const quote = resolveStockShareTitleQuote({
          isHalted: false,
          dailyPoints: [DAILY[0]],
          stockDetail: RESTING,
          currentSession,
          nowSeconds: seconds(now),
          tradePoints: [],
        });
        expect(quote?.main).toMatchObject({ price: '141.44', time: bell });
        expect(quote?.latest).toBeUndefined();
      },
    );

    it('drops a daily close that regular trading has since overtaken', () => {
      // The daily feed still ends on Friday, hours after Monday's close, and
      // the schedule no longer lists that close.
      const quote = resolveStockShareTitleQuote({
        isHalted: false,
        dailyPoints: [
          point('2026-12-17T21:00:00Z', 99),
          point('2026-12-18T21:00:00Z', 100),
        ],
        stockDetail: quoteAt('105', seconds('2026-12-22T02:30:00Z')),
        currentSession: 'overnight',
        nowSeconds: seconds('2026-12-22T02:40:00Z'),
        tradePoints: [
          point('2026-12-21T20:59:00Z', 110, 'regular'),
          point('2026-12-22T02:35:00Z', 105.5, 'overnight'),
        ],
      });
      expect(quote).toMatchObject({
        main: { price: '105', time: undefined },
        isCloseConfirmed: false,
      });
      expect(quote?.latest).toMatchObject({ price: '105.5' });
      expect(quote?.latest?.priceChangePercent).toBeUndefined();
    });

    it('keeps the close when the trade feed crosses the open first', () => {
      // 09:31 in New York: the feed already holds today's first regular
      // bucket, while the session read without a schedule is still pre-market.
      const quote = resolveStockShareTitleQuote({
        ...base,
        stockDetail: quoteAt('102', seconds('2026-12-22T06:51:30Z')),
        currentSession: 'preMarket',
        nowSeconds: seconds('2026-12-22T14:31:00Z'),
        tradePoints: [
          point('2026-12-21T20:59:00Z', 141.4, 'regular'),
          point('2026-12-22T06:51:00Z', 102, 'overnight'),
          point('2026-12-22T14:30:00Z', 103, 'regular'),
        ],
      });
      expect(quote).toMatchObject({
        main: { price: '141.44', time: bell },
        latest: { price: '102', session: 'overnight' },
        isCloseConfirmed: true,
      });
    });

    it('drops a daily close once a short day has gone on to post-market', () => {
      // 14:00 in New York on a short day, with the daily feed a day behind.
      const quote = resolveStockShareTitleQuote({
        isHalted: false,
        dailyPoints: [point('2026-11-25T21:00:00Z', 100)],
        stockDetail: quoteAt('105', seconds('2026-11-27T18:30:00Z')),
        currentSession: 'postMarket',
        nowSeconds: seconds('2026-11-27T19:00:00Z'),
        tradePoints: [
          point('2026-11-27T17:59:00Z', 110, 'regular'),
          point('2026-11-27T18:30:00Z', 105),
        ],
      });
      expect(quote?.isCloseConfirmed).toBe(false);
    });

    it('does not take a midday quote for the close of a full day', () => {
      // 13:00 in New York is the bell on a short day only: here the day's
      // feed went on trading regular hours after it.
      const quote = resolveStockShareTitleQuote({
        isHalted: false,
        dailyPoints: undefined,
        isDailyFailed: true,
        stockDetail: quoteAt('140', seconds('2026-12-21T18:00:00Z')),
        currentSession: 'overnight',
        nowSeconds: seconds('2026-12-22T02:40:00Z'),
        tradePoints: [point('2026-12-21T20:59:00Z', 141.4, 'regular')],
      });
      expect(quote).toMatchObject({
        main: { price: '140', time: undefined },
        isCloseConfirmed: false,
      });
      expect(quote?.latest).toBeUndefined();
    });

    it('takes a 13:00 quote for the close when no regular trade follows it', () => {
      const quote = resolveStockShareTitleQuote({
        isHalted: false,
        dailyPoints: undefined,
        isDailyFailed: true,
        stockDetail: quoteAt('140', seconds('2026-11-27T18:00:00Z')),
        currentSession: 'overnight',
        nowSeconds: seconds('2026-11-28T02:40:00Z'),
        tradePoints: [point('2026-11-27T17:59:00Z', 139.9, 'regular')],
      });
      expect(quote).toMatchObject({
        main: { price: '140', time: seconds('2026-11-27T18:00:00Z') },
        isCloseConfirmed: true,
      });
    });

    it('keeps the last daily close on a holiday', () => {
      // Monday 2027-01-18 is a holiday; overnight opens that evening.
      const quote = resolveStockShareTitleQuote({
        isHalted: false,
        dailyPoints: [
          point('2027-01-14T21:00:00Z', 140),
          point('2027-01-15T21:00:00Z', 141),
        ],
        stockDetail: quoteAt('142', seconds('2027-01-19T02:05:00Z')),
        currentSession: 'overnight',
        nowSeconds: seconds('2027-01-19T02:06:00Z'),
        tradePoints: [],
      });
      expect(quote?.main.price).toBe('141');
      expect(quote?.latest).toMatchObject({
        price: '142',
        session: 'overnight',
      });
    });

    it.each([
      ['16:00 in summer', '2026-07-01T20:00:00Z', true],
      ['17:00 in summer', '2026-07-01T21:00:00Z', false],
      ['16:00 in winter', '2026-12-21T21:00:00Z', true],
      ['13:00 on a short day', '2026-11-27T18:00:00Z', true],
      ['the last summer-time Friday', '2026-10-30T20:00:00Z', true],
      ['the first winter-time Monday', '2026-11-02T20:00:00Z', false],
    ])('reads %s as the bell in New York time', (_name, time, isClose) => {
      const quote = resolveStockShareTitleQuote({
        isHalted: false,
        isDailyFailed: true,
        stockDetail: { price: '142', priceUpdatedAt: time },
        currentSession: 'overnight',
        nowSeconds: seconds(time) + 40_000,
        tradePoints: [],
      });
      expect(quote?.main.time).toBe(isClose ? seconds(time) : undefined);
    });

    it.each([
      ['with the schedule', [POST_WINDOW]],
      ['in New York time', undefined],
    ])(
      'takes a closing print stamped late as the close without the daily closes, %s',
      (_name, sessionWindows) => {
        const quote = resolveStockShareTitleQuote({
          ...post,
          sessionWindows,
          dailyPoints: undefined,
          isDailyFailed: true,
          stockDetail: quoteAt('141.44', bell + 5),
        });
        expect(quote?.main).toMatchObject({ price: '141.44', time: bell + 5 });
        expect(quote?.latest).toBeUndefined();
      },
    );

    it('keeps a quote from after that moment apart from the close', () => {
      const quote = resolveStockShareTitleQuote({
        ...post,
        nowSeconds: bell + 200,
        dailyPoints: undefined,
        isDailyFailed: true,
        stockDetail: quoteAt('142', bell + 61),
      });
      expect(quote?.main.time).toBeUndefined();
    });

    it('takes the bell from the schedule when it lists it', () => {
      const quote = resolveStockShareTitleQuote({
        ...post,
        dailyPoints: undefined,
        isDailyFailed: true,
        nowSeconds: seconds('2026-12-21T21:00:30Z'),
        sessionWindows: [
          { ...POST_WINDOW, startInstant: Date.parse('2026-12-21T18:00:00Z') },
        ],
        stockDetail: RESTING,
      });
      expect(quote?.main.time).toBeUndefined();
    });

    it.each([
      ['uses the daily close', DAILY, '141.44', bell],
      ['leaves the close open', undefined, '142', undefined],
    ])('%s for a quote without a time', (_name, dailyPoints, price, time) => {
      const quote = resolveStockShareTitleQuote({
        isHalted: false,
        dailyPoints,
        stockDetail: { price: '142' },
        currentSession: 'overnight',
        nowSeconds: seconds('2026-12-22T06:52:00Z'),
        tradePoints: [NIGHT],
      });
      expect(quote?.main).toMatchObject({ price, time });
      expect(quote?.latest?.priceChangeValue).toBe(
        dailyPoints ? '-4.8' : undefined,
      );
    });

    it('stops loading once the trades failed', () => {
      expect(
        resolveStockShareTitleQuote({
          ...post,
          stockDetail: RESTING,
          tradePoints: undefined,
          isTradesFailed: true,
        })?.isLatestPending,
      ).toBe(false);
    });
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
