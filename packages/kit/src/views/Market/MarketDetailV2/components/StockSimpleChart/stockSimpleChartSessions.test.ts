import { findStockPriceLineChartAreaSegment } from '@onekeyhq/kit/src/components/StockPriceLineChart/StockPriceLineChart';
import type { IMarketStockTradingHours } from '@onekeyhq/shared/types/marketV2';

import {
  attachStockSimpleChartSessionPoints,
  buildStockSimpleChartAreaSegments,
  buildStockSimpleChartSessionSpans,
  getStockSimpleChartSessionPoints,
  resolveStockSimpleChartUntaggedSession,
  toStockSimpleChartTradingSession,
} from './stockSimpleChartSessions';

import type {
  IStockSimpleChartSessionLabels,
  IStockSimpleChartSessionPoint,
} from './stockSimpleChartSessions';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceMarketV2: { fetchMarketStockChart: jest.fn() } },
}));
jest.mock(
  '@onekeyhq/kit/src/components/StockPriceLineChart/StockPriceLineChart',
  () => ({
    findStockPriceLineChartAreaSegment: jest.requireActual<
      typeof import('@onekeyhq/kit/src/components/StockPriceLineChart/StockPriceLineChart')
    >('@onekeyhq/kit/src/components/StockPriceLineChart/StockPriceLineChart')
      .findStockPriceLineChartAreaSegment,
  }),
);

const LABELS: IStockSimpleChartSessionLabels = {
  preMarket: 'Pre',
  regular: 'Regular',
  postMarket: 'Post',
  overnight: 'Overnight',
  closed: 'Closed',
  halted: 'Halted',
};

const HOUR = 60 * 60;
// Thu 2026-12-17 04:00 ET (09:00 UTC).
const PRE_OPEN = Date.UTC(2026, 11, 17, 9) / 1000;
const REGULAR_OPEN = PRE_OPEN + 5.5 * HOUR;
const REGULAR_CLOSE = PRE_OPEN + 12 * HOUR;
const POST_CLOSE = PRE_OPEN + 16 * HOUR;

// One bucket per `step` seconds over [start, end), all of one session.
const bucketsOf = (
  start: number,
  end: number,
  step: number,
  session?: IStockSimpleChartSessionPoint['session'],
): IStockSimpleChartSessionPoint[] =>
  Array.from({ length: Math.round((end - start) / step) }, (_, index) => ({
    t: start + index * step,
    session,
  }));

// A trading day as the share chart serves it: post-market comes untagged.
const tradingDay = (dayOffset: number, step: number) => {
  const shift = dayOffset * 24 * HOUR;
  return [
    ...bucketsOf(PRE_OPEN + shift, REGULAR_OPEN + shift, step, 'preMarket'),
    ...bucketsOf(REGULAR_OPEN + shift, REGULAR_CLOSE + shift, step, 'regular'),
    ...bucketsOf(REGULAR_CLOSE + shift, POST_CLOSE + shift, step),
  ];
};

const segmentAt = (
  segments: ReturnType<typeof buildStockSimpleChartAreaSegments>,
  time: number,
) => findStockPriceLineChartAreaSegment(segments, time);

describe('toStockSimpleChartTradingSession', () => {
  it('keeps the sessions the endpoint tags and drops anything else', () => {
    expect(toStockSimpleChartTradingSession('preMarket')).toBe('preMarket');
    expect(toStockSimpleChartTradingSession('overnight')).toBe('overnight');
    expect(toStockSimpleChartTradingSession(undefined)).toBeUndefined();
    expect(toStockSimpleChartTradingSession('closingAuction')).toBeUndefined();
  });
});

describe('resolveStockSimpleChartUntaggedSession', () => {
  it('reads an untagged bucket as post-market unless one session was asked for', () => {
    expect(resolveStockSimpleChartUntaggedSession()).toBe('postMarket');
    expect(resolveStockSimpleChartUntaggedSession('fullHours')).toBe(
      'postMarket',
    );
    expect(resolveStockSimpleChartUntaggedSession('overnight')).toBe(
      'overnight',
    );
  });
});

describe('session points side table', () => {
  it('keeps the sessions of a share response beside its points', () => {
    const points: [number, number][] = [
      [200, 1],
      [100, 2],
    ];
    attachStockSimpleChartSessionPoints(points, [
      { t: 200, o: 1, h: 1, l: 1, c: 1, v: 1, session: 'regular' },
      { t: 100, o: 2, h: 2, l: 2, c: 2, v: 2, session: 'preMarket' },
    ]);
    expect(getStockSimpleChartSessionPoints(points)).toEqual([
      { t: 100, session: 'preMarket' },
      { t: 200, session: 'regular' },
    ]);
    expect(getStockSimpleChartSessionPoints([[100, 2]])).toBeUndefined();
  });
});

describe('buildStockSimpleChartSessionSpans', () => {
  it('merges buckets of one session and lets an untagged run be post-market', () => {
    expect(
      buildStockSimpleChartSessionSpans(tradingDay(0, 60), 'postMarket'),
    ).toEqual([
      { start: PRE_OPEN, end: REGULAR_OPEN, session: 'preMarket' },
      { start: REGULAR_OPEN, end: REGULAR_CLOSE, session: 'regular' },
      { start: REGULAR_CLOSE, end: POST_CLOSE, session: 'postMarket' },
    ]);
  });

  it('ends a bucket after one step where the feed skips ahead', () => {
    expect(
      buildStockSimpleChartSessionSpans(
        [
          { t: 0, session: 'regular' },
          { t: 60, session: 'regular' },
          { t: 10_000, session: 'regular' },
        ],
        'postMarket',
      ),
    ).toEqual([
      { start: 0, end: 120, session: 'regular' },
      { start: 10_000, end: 10_060, session: 'regular' },
    ]);
  });
});

describe('buildStockSimpleChartAreaSegments', () => {
  it('fills daily ranges with one gradient and no session row', () => {
    const segments = buildStockSimpleChartAreaSegments({
      range: '1M',
      untaggedSession: 'postMarket',
      labels: LABELS,
    });
    const segment = segmentAt(segments, 0);
    expect(segment?.gradient).toBe(true);
    expect(segment?.label).toBeUndefined();
  });

  it('makes only regular trading a gradient on a trading day', () => {
    const segments = buildStockSimpleChartAreaSegments({
      range: '1D',
      sessionPoints: tradingDay(0, 60),
      untaggedSession: 'postMarket',
      labels: LABELS,
    });
    expect(segmentAt(segments, PRE_OPEN + HOUR)).toEqual(
      expect.objectContaining({ gradient: false, label: 'Pre' }),
    );
    expect(segmentAt(segments, REGULAR_OPEN)).toEqual(
      expect.objectContaining({
        gradient: true,
        label: 'Regular',
        labelColor: '$textSuccess',
      }),
    );
    expect(segmentAt(segments, PRE_OPEN + HOUR)?.labelColor).toBe('$orange11');
    expect(segmentAt(segments, REGULAR_CLOSE)?.labelColor).toBe('$textInfo');
    // The 16:00 closing auction comes untagged, so it reads as post-market.
    expect(segmentAt(segments, REGULAR_CLOSE)).toEqual(
      expect.objectContaining({ gradient: false, label: 'Post' }),
    );
  });

  it('fills the gaps of a week with the daily closure, overnight and the weekend', () => {
    // Thu, Fri, then Mon: the week leaves overnight buckets out.
    const segments = buildStockSimpleChartAreaSegments({
      range: '1W',
      sessionPoints: [
        ...tradingDay(0, 15 * 60),
        ...tradingDay(1, 15 * 60),
        ...tradingDay(4, 15 * 60),
      ],
      untaggedSession: 'postMarket',
      labels: LABELS,
    });
    // Thu 20:30 ET: the daily closure before overnight starts at 21:00.
    expect(segmentAt(segments, POST_CLOSE + 0.5 * HOUR)?.label).toBe('Closed');
    // Fri 01:00 ET.
    expect(segmentAt(segments, POST_CLOSE + 5 * HOUR)?.label).toBe('Overnight');
    // Sat noon ET.
    expect(
      segmentAt(segments, PRE_OPEN + 2 * 24 * HOUR + 8 * HOUR)?.label,
    ).toBe('Closed');
    // Sun 22:00 ET, the overnight session before Monday's pre-market.
    expect(
      segmentAt(segments, PRE_OPEN + 4 * 24 * HOUR - 6 * HOUR)?.label,
    ).toBe('Overnight');
  });

  it('names the time past the last bucket from today’s trading windows', () => {
    const tradingHours: IMarketStockTradingHours = {
      timeZone: 'America/New_York',
      validUntil: POST_CLOSE + 24 * HOUR,
      sessions: [
        {
          key: 'overnight',
          description: '',
          start: POST_CLOSE + HOUR,
          end: PRE_OPEN + 24 * HOUR,
        },
        {
          key: 'closed',
          description: '',
          start: POST_CLOSE,
          end: POST_CLOSE + HOUR,
        },
        { key: 'halted', description: '', start: 0, end: 0 },
      ],
    };
    const segments = buildStockSimpleChartAreaSegments({
      range: '1D',
      sessionPoints: tradingDay(0, 60),
      untaggedSession: 'postMarket',
      tradingHours,
      labels: LABELS,
    });
    expect(segmentAt(segments, POST_CLOSE + 0.5 * HOUR)?.label).toBe('Closed');
    expect(segmentAt(segments, POST_CLOSE + 2 * HOUR)).toEqual(
      expect.objectContaining({ gradient: false, label: 'Overnight' }),
    );
  });

  it('leaves the area to the dots when the sessions are missing', () => {
    // Still loading or the fetch failed: today's windows alone must not draw
    // a regular-hours gradient.
    const segments = buildStockSimpleChartAreaSegments({
      range: '1D',
      untaggedSession: 'postMarket',
      tradingHours: {
        timeZone: 'America/New_York',
        validUntil: POST_CLOSE,
        sessions: [
          {
            key: 'regular',
            description: '',
            start: REGULAR_OPEN,
            end: REGULAR_CLOSE,
          },
        ],
      },
      labels: LABELS,
    });
    expect(segments).toBeUndefined();
  });

  it('calls everything closed when the share has no buckets at all', () => {
    const segments = buildStockSimpleChartAreaSegments({
      range: '1D',
      sessionPoints: [],
      untaggedSession: 'postMarket',
      labels: LABELS,
    });
    expect(segmentAt(segments, REGULAR_OPEN)).toEqual(
      expect.objectContaining({ gradient: false, label: 'Closed' }),
    );
  });

  it('calls the time before the first bucket and after the last closed', () => {
    // A tokenized price trades through Sunday; the share's 24h window starts
    // later, at the overnight open.
    const segments = buildStockSimpleChartAreaSegments({
      range: '1D',
      sessionPoints: tradingDay(0, 60),
      untaggedSession: 'postMarket',
      labels: LABELS,
    });
    expect(segmentAt(segments, PRE_OPEN - 10 * HOUR)).toEqual(
      expect.objectContaining({
        gradient: false,
        label: 'Closed',
        labelColor: '$textSubdued',
      }),
    );
    expect(segmentAt(segments, POST_CLOSE + 10 * HOUR)?.label).toBe('Closed');
  });

  it('keeps the session across a few missing buckets', () => {
    // Regular buckets at 10:00, 10:01 and 10:06, then on.
    const tenAm = REGULAR_OPEN + 0.5 * HOUR;
    const segments = buildStockSimpleChartAreaSegments({
      range: '1D',
      sessionPoints: [
        ...bucketsOf(PRE_OPEN, REGULAR_OPEN, 60, 'preMarket'),
        ...bucketsOf(REGULAR_OPEN, tenAm + 120, 60, 'regular'),
        ...bucketsOf(tenAm + 360, REGULAR_CLOSE, 60, 'regular'),
      ],
      untaggedSession: 'postMarket',
      labels: LABELS,
    });
    expect(segmentAt(segments, tenAm + 240)).toEqual(
      expect.objectContaining({ gradient: true, label: 'Regular' }),
    );
  });

  it('keeps pre-market across a gap instead of guessing overnight', () => {
    // Pre-market buckets skip 07:00-07:10 ET.
    const sevenAm = PRE_OPEN + 3 * HOUR;
    const segments = buildStockSimpleChartAreaSegments({
      range: '1D',
      sessionPoints: [
        ...bucketsOf(PRE_OPEN, sevenAm, 60, 'preMarket'),
        ...bucketsOf(sevenAm + 600, REGULAR_OPEN, 60, 'preMarket'),
      ],
      untaggedSession: 'postMarket',
      labels: LABELS,
    });
    expect(segmentAt(segments, sevenAm + 300)?.label).toBe('Pre');
  });

  it('keeps a sparse response from stretching a bucket over the weekend', () => {
    // Friday 19:55 ET post-market, then Monday 04:00 ET pre-market only.
    const fridayLast = POST_CLOSE + 24 * HOUR - 5 * 60;
    const mondayPre = PRE_OPEN + 4 * 24 * HOUR;
    const segments = buildStockSimpleChartAreaSegments({
      range: '1W',
      sessionPoints: [
        { t: fridayLast },
        { t: mondayPre, session: 'preMarket' },
      ],
      untaggedSession: 'postMarket',
      labels: LABELS,
    });
    // Saturday noon ET.
    expect(
      segmentAt(segments, PRE_OPEN + 2 * 24 * HOUR + 8 * HOUR)?.label,
    ).toBe('Closed');
  });

  it('keeps an empty response closed even inside today’s windows', () => {
    const segments = buildStockSimpleChartAreaSegments({
      range: '1D',
      sessionPoints: [],
      untaggedSession: 'postMarket',
      tradingHours: {
        timeZone: 'America/New_York',
        validUntil: POST_CLOSE,
        sessions: [
          {
            key: 'regular',
            description: '',
            start: REGULAR_OPEN,
            end: REGULAR_CLOSE,
          },
        ],
      },
      labels: LABELS,
    });
    expect(segmentAt(segments, REGULAR_OPEN + HOUR)).toEqual(
      expect.objectContaining({ gradient: false, label: 'Closed' }),
    );
  });

  it('puts a trading halt ahead of the regular window it interrupts', () => {
    // Share buckets stop at 11:00 ET on a halt; the token keeps trading.
    const haltStart = REGULAR_OPEN + 1.5 * HOUR;
    const haltEnd = haltStart + HOUR;
    const segments = buildStockSimpleChartAreaSegments({
      range: '1D',
      sessionPoints: [
        ...bucketsOf(PRE_OPEN, REGULAR_OPEN, 60, 'preMarket'),
        ...bucketsOf(REGULAR_OPEN, haltStart, 60, 'regular'),
      ],
      untaggedSession: 'postMarket',
      tradingHours: {
        timeZone: 'America/New_York',
        validUntil: POST_CLOSE,
        sessions: [
          {
            key: 'regular',
            description: '',
            start: REGULAR_OPEN,
            end: REGULAR_CLOSE,
          },
          { key: 'halted', description: '', start: haltStart, end: haltEnd },
          // A placeholder, not a halt.
          { key: 'halted', description: '', start: 0, end: 0 },
        ],
      },
      labels: LABELS,
    });
    expect(segmentAt(segments, haltStart + 0.5 * HOUR)).toEqual(
      expect.objectContaining({
        gradient: false,
        label: 'Halted',
        labelColor: '$textCritical',
      }),
    );
    expect(segmentAt(segments, haltEnd + 0.5 * HOUR)).toEqual(
      expect.objectContaining({ gradient: true, label: 'Regular' }),
    );
    expect(segmentAt(segments, haltStart - 60)?.label).toBe('Regular');
  });

  it('keeps a halt halted after the share resumes trading', () => {
    // A 20-minute halt at 11:00 ET; regular buckets resume at 11:20.
    const haltStart = REGULAR_OPEN + 1.5 * HOUR;
    const haltEnd = haltStart + 20 * 60;
    const segments = buildStockSimpleChartAreaSegments({
      range: '1D',
      sessionPoints: [
        ...bucketsOf(REGULAR_OPEN, haltStart, 60, 'regular'),
        ...bucketsOf(haltEnd, REGULAR_CLOSE, 60, 'regular'),
      ],
      untaggedSession: 'postMarket',
      tradingHours: {
        timeZone: 'America/New_York',
        validUntil: POST_CLOSE,
        sessions: [
          { key: 'halted', description: '', start: haltStart, end: haltEnd },
        ],
      },
      labels: LABELS,
    });
    expect(segmentAt(segments, haltStart + 10 * 60)).toEqual(
      expect.objectContaining({ gradient: false, label: 'Halted' }),
    );
    expect(segmentAt(segments, haltEnd + 60)?.label).toBe('Regular');
  });

  it('does not stretch a sparse response’s last bucket into the closure', () => {
    // Friday 19:55 ET post-market, then nothing until Monday pre-market.
    const fridayLast = POST_CLOSE + 24 * HOUR - 5 * 60;
    const segments = buildStockSimpleChartAreaSegments({
      range: '1W',
      sessionPoints: [
        { t: fridayLast },
        { t: PRE_OPEN + 4 * 24 * HOUR, session: 'preMarket' },
      ],
      untaggedSession: 'postMarket',
      labels: LABELS,
    });
    // Friday 20:30 ET.
    expect(segmentAt(segments, fridayLast + 35 * 60)?.label).toBe('Closed');
  });

  it('calls the time before a later trading window closed', () => {
    const segments = buildStockSimpleChartAreaSegments({
      range: '1D',
      sessionPoints: bucketsOf(PRE_OPEN, REGULAR_OPEN, 60, 'preMarket'),
      untaggedSession: 'postMarket',
      tradingHours: {
        timeZone: 'America/New_York',
        validUntil: POST_CLOSE,
        sessions: [
          {
            key: 'postMarket',
            description: '',
            start: REGULAR_CLOSE,
            end: POST_CLOSE,
          },
        ],
      },
      labels: LABELS,
    });
    expect(segmentAt(segments, REGULAR_OPEN + HOUR)?.label).toBe('Closed');
    expect(segmentAt(segments, REGULAR_CLOSE + HOUR)?.label).toBe('Post');
  });
});
