import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  EUSMarketSessionKey,
  EUSMarketStatusVariant,
  getDeviceUtcOffsetLabel,
  getUSMarketNextOpenCountdown,
  getUSMarketTradingHours,
  getUSTradingHoursCountdown,
  isAlwaysOpenTradingDays,
  resolveStockTokenStatusVariant,
  resolveUSMarketStatusVariant,
  resolveUSTradingHoursActiveRow,
  usMarketSessionKeyFromBackendSession,
} from './tradingHoursUtils';
import { US_MARKET_23X5_CONFIG } from './tradingHoursUtils.testFixtures';

import type { IMarketStockTradingHours } from '../../types/marketV2';

const hoursAt = (iso: string, config = US_MARKET_23X5_CONFIG) => {
  const hours = getUSMarketTradingHours(new Date(iso), config);
  if (!hours) throw new OneKeyLocalError(`Missing fixture window at ${iso}`);
  return hours;
};

const regularHours = hoursAt('2026-12-07T15:00:00Z');
const closedHours = hoursAt('2026-12-08T01:30:00Z');

describe('server trading-hour windows', () => {
  it.each([
    ['2026-12-07T08:59:59Z', EUSMarketSessionKey.Overnight],
    ['2026-12-07T09:00:00Z', EUSMarketSessionKey.PreMarket],
    ['2026-12-07T14:29:59Z', EUSMarketSessionKey.PreMarket],
    ['2026-12-07T14:30:00Z', EUSMarketSessionKey.Regular],
    ['2026-12-07T21:00:00Z', EUSMarketSessionKey.PostMarket],
    ['2026-12-08T01:00:00Z', 'closed'],
    ['2026-12-08T01:59:59Z', 'closed'],
  ])('uses half-open server boundaries at %s', (iso, key) => {
    expect(hoursAt(iso).activeRow).toBe(key);
  });

  it('preserves server descriptions and display order for the list and timeline', () => {
    expect(regularHours.rows.map((row) => row.key)).toEqual([
      'preMarket',
      'regular',
      'postMarket',
      'closed',
      'overnight',
      'halts',
    ]);
    expect(regularHours.segments.map((segment) => segment.key)).toEqual([
      'preMarket',
      'regular',
      'postMarket',
      'overnight',
    ]);
    expect(
      regularHours.segments.find((segment) => segment.key === 'regular')
        ?.description,
    ).toBe('22:30 – 04:59');
    expect(regularHours.closedEndInstant).toBe(1_796_695_200_000);
    expect(regularHours.dailyClosure).toEqual({
      startInstant: 1_796_691_600_000,
      endInstant: 1_796_695_200_000,
      ratio: 1 / 23,
    });
  });

  it('maps a legacy overnight window to the overnight presentation', () => {
    const config: IMarketStockTradingHours = {
      ...US_MARKET_23X5_CONFIG,
      sessions: US_MARKET_23X5_CONFIG.sessions.map((session) =>
        session.key === 'overnight'
          ? { ...session, key: 'legacyOvernight' }
          : session,
      ),
    };
    const hours = hoursAt('2026-12-07T06:00:00Z', config);
    expect(hours.activeRow).toBe(EUSMarketSessionKey.Overnight);
    expect(hours.dailyClosure).toBeUndefined();
  });

  it('ignores 0/0 windows, but lets a real market halt overlay a session', () => {
    expect(regularHours.activeRow).toBe(EUSMarketSessionKey.Regular);
    const config: IMarketStockTradingHours = {
      ...US_MARKET_23X5_CONFIG,
      sessions: US_MARKET_23X5_CONFIG.sessions.map((session) =>
        session.key === 'halted'
          ? { ...session, start: 1_796_653_800, end: 1_796_677_200 }
          : session,
      ),
    };
    expect(hoursAt('2026-12-07T15:00:00Z', config).activeRow).toBe('halts');
  });

  it('does not infer a schedule when configuration is absent, expired, or has no covering window', () => {
    expect(getUSMarketTradingHours(new Date(), undefined)).toBeUndefined();
    expect(
      getUSMarketTradingHours(
        new Date('2026-12-08T02:00:00Z'),
        US_MARKET_23X5_CONFIG,
      ),
    ).toBeUndefined();
    expect(
      getUSMarketTradingHours(
        new Date('2026-12-06T20:00:00Z'),
        US_MARKET_23X5_CONFIG,
      ),
    ).toBeUndefined();
  });

  it('uses holiday and early-close windows verbatim without calendar arithmetic', () => {
    const config: IMarketStockTradingHours = {
      ...US_MARKET_23X5_CONFIG,
      validUntil: Date.parse('2026-11-30T09:00:00Z') / 1000,
      sessions: [
        {
          key: 'closed',
          description: 'Thanksgiving weekend',
          start: Date.parse('2026-11-27T18:00:00Z') / 1000,
          end: Date.parse('2026-11-30T02:00:00Z') / 1000,
        },
        {
          key: 'overnight',
          description: '21:00 – 03:59',
          start: Date.parse('2026-11-30T02:00:00Z') / 1000,
          end: Date.parse('2026-11-30T09:00:00Z') / 1000,
        },
      ],
    };
    const hours = hoursAt('2026-11-28T15:00:00Z', config);
    expect(hours.activeRow).toBe('closed');
    expect(
      getUSTradingHoursCountdown({
        activeRow: 'closed',
        tradingHours: hours,
        now: new Date('2026-11-28T15:00:00Z'),
      })?.targetInstant,
    ).toBe(Date.parse('2026-11-30T02:00:00Z'));
  });
});

describe('market and token status precedence', () => {
  it('uses the valid schedule over a lagging market-status snapshot', () => {
    expect(
      resolveUSMarketStatusVariant({
        isUSListing: true,
        isOpen: true,
        marketTradingHours: closedHours,
        status: { open: true, session: 'OVERNIGHT', reason: null },
      }),
    ).toBe(EUSMarketStatusVariant.Closed);
    expect(
      resolveUSMarketStatusVariant({
        isUSListing: true,
        isOpen: true,
        marketTradingHours: regularHours,
        status: { open: false, session: 'CLOSED', reason: null },
      }),
    ).toBe(EUSMarketStatusVariant.Open);
  });

  it('names the session a caller resolved over a status polled apart', () => {
    // Without a schedule the live status can lag a session behind, or fail.
    expect(
      resolveUSMarketStatusVariant({
        isUSListing: true,
        isOpen: true,
        session: 'overnight',
        status: { open: true, session: 'PRE_MARKET', reason: null },
      }),
    ).toBe(EUSMarketStatusVariant.Overnight);
    expect(
      resolveUSMarketStatusVariant({
        isUSListing: true,
        isOpen: true,
        session: 'overnight',
      }),
    ).toBe(EUSMarketStatusVariant.Overnight);
    // A halt and the schedule still come first.
    expect(
      resolveUSMarketStatusVariant({
        isOpen: true,
        isPaused: true,
        session: 'overnight',
      }),
    ).toBe(EUSMarketStatusVariant.Halted);
    expect(
      resolveUSMarketStatusVariant({
        isUSListing: true,
        isOpen: true,
        session: 'overnight',
        marketTradingHours: regularHours,
      }),
    ).toBe(EUSMarketStatusVariant.Open);
  });

  it('preserves per-stock pause/closed signals and excludes non-US listings', () => {
    expect(
      resolveUSMarketStatusVariant({
        isOpen: true,
        isPaused: true,
        marketTradingHours: regularHours,
      }),
    ).toBe(EUSMarketStatusVariant.Halted);
    expect(
      resolveUSMarketStatusVariant({
        isOpen: false,
        marketTradingHours: regularHours,
      }),
    ).toBe(EUSMarketStatusVariant.Closed);
    expect(
      resolveUSMarketStatusVariant({ marketTradingHours: regularHours }),
    ).toBeUndefined();
    expect(
      resolveUSMarketStatusVariant({
        isUSListing: false,
        isOpen: true,
        isPaused: true,
        marketTradingHours: regularHours,
      }),
    ).toBeUndefined();
    expect(
      resolveUSTradingHoursActiveRow({
        isPaused: true,
        tradingHours: regularHours,
      }),
    ).toBe('halts');
  });

  it('distinguishes an open 24/7 instrument from the closed US listing', () => {
    expect(
      resolveUSMarketStatusVariant({
        isOpen: true,
        marketTradingHours: closedHours,
      }),
    ).toBe(EUSMarketStatusVariant.Open247);
    expect(
      resolveUSMarketStatusVariant({
        isUSListing: true,
        isOpen: true,
        marketTradingHours: closedHours,
      }),
    ).toBe(EUSMarketStatusVariant.Closed);
  });

  it('uses live status while configuration loads, without inventing clock windows', () => {
    expect(
      resolveUSMarketStatusVariant({
        isOpen: true,
        status: { open: true, session: 'POST_MARKET', reason: null },
      }),
    ).toBe(EUSMarketStatusVariant.PostMarket);
    expect(
      resolveUSMarketStatusVariant({
        isOpen: true,
        status: { open: false, session: 'CLOSED', reason: null },
      }),
    ).toBe(EUSMarketStatusVariant.Open247);
    expect(
      resolveUSMarketStatusVariant({
        isOpen: true,
        status: {
          open: false,
          session: 'CLOSED',
          reason: null,
          unavailable: true,
        },
      }),
    ).toBeUndefined();
  });

  it('keeps a token’s explicit availability independent of market sessions', () => {
    expect(
      resolveStockTokenStatusVariant({
        tradingHours: { days: '7 × 24' },
        marketTradingHours: closedHours,
      }),
    ).toBe(EUSMarketStatusVariant.TokenTradable);
    expect(
      resolveStockTokenStatusVariant({
        tradingHours: { days: '5 × 24', isMarketOpen: true },
        marketTradingHours: closedHours,
      }),
    ).toBe(EUSMarketStatusVariant.TokenTradable);
    expect(
      resolveStockTokenStatusVariant({
        tradingHours: { days: '7 × 24', isMarketOpen: false },
        marketTradingHours: regularHours,
      }),
    ).toBe(EUSMarketStatusVariant.Closed);
    expect(
      resolveStockTokenStatusVariant({
        tradingHours: { days: '7 × 24' },
        isTradingDisabled: true,
      }),
    ).toBe(EUSMarketStatusVariant.Halted);
    expect(
      resolveStockTokenStatusVariant({
        tradingHours: { days: '7 × 24', isPaused: true },
      }),
    ).toBe(EUSMarketStatusVariant.Halted);
    expect(
      resolveStockTokenStatusVariant({
        tradingHours: { days: '5 × 24' },
        marketTradingHours: closedHours,
      }),
    ).toBe(EUSMarketStatusVariant.Closed);
    expect(
      resolveStockTokenStatusVariant({
        tradingHours: { days: '5 × 24' },
        marketTradingHours: regularHours,
      }),
    ).toBe(EUSMarketStatusVariant.TokenTradable);
    expect(
      resolveStockTokenStatusVariant({ tradingHours: { days: '5 × 24' } }),
    ).toBeUndefined();
    expect(resolveStockTokenStatusVariant({})).toBeUndefined();
    expect(isAlwaysOpenTradingDays(' 7x24 ')).toBe(true);
    expect(isAlwaysOpenTradingDays('5 × 24')).toBe(false);
  });
});

describe('schedule countdowns', () => {
  it('counts down to the regular close and the daily break', () => {
    expect(
      getUSTradingHoursCountdown({
        activeRow: EUSMarketSessionKey.Regular,
        tradingHours: regularHours,
        now: new Date('2026-12-07T15:00:00Z'),
      }),
    ).toEqual(
      expect.objectContaining({
        kind: 'sessionEnds',
        targetInstant: 1_796_677_200_000,
      }),
    );
    const hours = hoursAt('2026-12-08T00:00:00Z');
    expect(
      getUSTradingHoursCountdown({
        activeRow: EUSMarketSessionKey.PostMarket,
        tradingHours: hours,
        now: new Date('2026-12-08T00:00:00Z'),
      }),
    ).toEqual({ kind: 'marketCloses', targetInstant: 1_796_691_600_000 });
  });

  it('counts overnight down to the supplied next pre-market window', () => {
    const now = new Date('2026-12-07T06:00:00Z');
    const hours = hoursAt(now.toISOString());
    expect(
      getUSTradingHoursCountdown({
        activeRow: EUSMarketSessionKey.Overnight,
        tradingHours: hours,
        now,
      }),
    ).toEqual(
      expect.objectContaining({
        kind: 'sessionStarts',
        targetInstant: 1_796_634_000_000,
      }),
    );
  });

  it('does not call a configuration coverage deadline a market close', () => {
    const now = new Date('2026-12-07T06:00:00Z');
    const hours = getUSMarketTradingHours(now, {
      ...US_MARKET_23X5_CONFIG,
      validUntil: 1_796_634_000,
      sessions: US_MARKET_23X5_CONFIG.sessions.filter(
        (session) => session.key === 'overnight',
      ),
    });
    if (!hours) throw new OneKeyLocalError('Missing overnight fixture');
    expect(
      getUSTradingHoursCountdown({
        activeRow: EUSMarketSessionKey.Overnight,
        tradingHours: hours,
        now,
      }),
    ).toBeUndefined();
  });

  it('uses the known reopen boundary without fabricating the next night window', () => {
    expect(
      getUSTradingHoursCountdown({
        activeRow: 'closed',
        tradingHours: closedHours,
        now: new Date('2026-12-08T01:30:00Z'),
      }),
    ).toEqual({ kind: 'marketOpens', targetInstant: 1_796_695_200_000 });
    expect(
      getUSTradingHoursCountdown({
        activeRow: 'halts',
        tradingHours: regularHours,
      }),
    ).toBeUndefined();
  });
});

describe('getDeviceUtcOffsetLabel', () => {
  const label = (offsetMinutes: number) => {
    const d = new Date('2026-01-15T15:00:00Z');
    jest
      .spyOn(Date.prototype, 'getTimezoneOffset')
      .mockReturnValue(offsetMinutes);
    const result = getDeviceUtcOffsetLabel(d);
    jest.restoreAllMocks();
    return result;
  };

  it('formats whole-hour and fractional offsets', () => {
    expect(label(-480)).toBe('UTC+8');
    expect(label(300)).toBe('UTC-5');
    expect(label(-330)).toBe('UTC+5:30');
    expect(label(-345)).toBe('UTC+5:45');
    expect(label(0)).toBe('UTC+0');
  });
});

describe('usMarketSessionKeyFromBackendSession', () => {
  it('maps backend sessions to engine keys', () => {
    expect(usMarketSessionKeyFromBackendSession('PRE_MARKET')).toBe(
      EUSMarketSessionKey.PreMarket,
    );
    expect(usMarketSessionKeyFromBackendSession('REGULAR')).toBe(
      EUSMarketSessionKey.Regular,
    );
    expect(usMarketSessionKeyFromBackendSession('POST_MARKET')).toBe(
      EUSMarketSessionKey.PostMarket,
    );
    expect(usMarketSessionKeyFromBackendSession('OVERNIGHT')).toBe(
      EUSMarketSessionKey.Overnight,
    );
    expect(usMarketSessionKeyFromBackendSession('CLOSED')).toBeUndefined();
    expect(usMarketSessionKeyFromBackendSession(undefined)).toBeUndefined();
  });
});

describe('getUSMarketNextOpenCountdown', () => {
  const now = Date.parse('2026-09-07T13:38:00.000Z');

  it('measures from the timestamp rather than the aged minute count', () => {
    // A response built 30 minutes ago still says 622; the timestamp does not.
    expect(
      getUSMarketNextOpenCountdown({
        nextOpenTime: '2026-09-08T00:00:00.000Z',
        nextOpenMinutes: 622,
        now,
      }),
    ).toEqual({ days: 0, hours: 10, minutes: 22, totalMinutes: 622 });
  });

  it('falls back to the minute count when no timestamp is given', () => {
    expect(
      getUSMarketNextOpenCountdown({ nextOpenMinutes: 1500, now }),
    ).toEqual({ days: 1, hours: 1, minutes: 0, totalMinutes: 1500 });
  });

  it('ticks the minute snapshot down from when it was observed', () => {
    // 20 minutes after the snapshot was read, 90 minutes is really 70.
    expect(
      getUSMarketNextOpenCountdown({
        nextOpenMinutes: 90,
        nextOpenMinutesObservedAt: now - 20 * 60 * 1000,
        now,
      }),
    ).toEqual({ days: 0, hours: 1, minutes: 10, totalMinutes: 70 });
  });

  it('drops the countdown once the observed minute snapshot runs out', () => {
    expect(
      getUSMarketNextOpenCountdown({
        nextOpenMinutes: 5,
        nextOpenMinutesObservedAt: now - 10 * 60 * 1000,
        now,
      }),
    ).toBeUndefined();
  });

  it('ignores an unparseable timestamp', () => {
    expect(
      getUSMarketNextOpenCountdown({
        nextOpenTime: 'not-a-date',
        nextOpenMinutes: 90,
        now,
      }),
    ).toEqual({ days: 0, hours: 1, minutes: 30, totalMinutes: 90 });
  });

  it('rounds the final partial minute up so it never reads as open', () => {
    expect(
      getUSMarketNextOpenCountdown({
        nextOpenTime: new Date(now + 1000).toISOString(),
        now,
      }),
    ).toEqual({ days: 0, hours: 0, minutes: 1, totalMinutes: 1 });
  });

  it('returns nothing once the open moment has passed', () => {
    expect(
      getUSMarketNextOpenCountdown({
        nextOpenTime: new Date(now - 60_000).toISOString(),
        now,
      }),
    ).toBeUndefined();
    expect(getUSMarketNextOpenCountdown({ now })).toBeUndefined();
  });
});
