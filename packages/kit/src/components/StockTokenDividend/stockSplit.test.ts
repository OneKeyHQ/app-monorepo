import type {
  IMarketStockEvent,
  IMarketStockTokenCorporateAction,
} from '@onekeyhq/shared/types/marketV2';

import { getLatestStockSplit } from './stockSplit';

jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({}));

const now = Date.parse('2026-12-08T00:00:00Z');
const forward: IMarketStockEvent = {
  id: 'SNDK:stock_split:2026-11-20:8:1',
  type: 'stock_split',
  title: 'Stock Split',
  date: '2026-11-20',
  status: 'confirmed',
  splitDirection: 'forward',
  verificationStatus: 'verified',
  metadata: { numerator: 8, denominator: 1 },
};
const reverse: IMarketStockEvent = {
  ...forward,
  id: 'SQQQ:stock_split:2025-11-20:1:5',
  title: 'Reverse Stock Split',
  date: '2025-11-20',
  splitDirection: 'reverse',
  metadata: { numerator: 1, denominator: 5 },
};
const reverseAction: IMarketStockTokenCorporateAction = {
  id: 'sqqqx-reverse',
  type: 'reverse_split',
  effectiveAt: '2025-11-21T14:30:00Z',
  verificationStatus: 'verified',
  treatment: 'balance_multiplier',
  underlyingEvent: {
    splitDate: reverse.date,
    numerator: '1',
    denominator: '5',
  },
  before: { balanceMultiplier: '1' },
  after: { balanceMultiplier: '0.2' },
};

describe('getLatestStockSplit', () => {
  it.each([
    [forward, '8:1', false],
    [reverse, '1:5', true],
  ])(
    'uses the verified underlying event when token records are empty',
    (event, ratio, isReverse) => {
      expect(
        getLatestStockSplit({ events: [event], actions: [], now }),
      ).toEqual({
        date: event.date,
        ratio,
        reverse: isReverse,
      });
    },
  );

  it('keeps a verified token adjustment with its own underlying split', () => {
    expect(
      getLatestStockSplit({ events: [reverse], actions: [reverseAction], now }),
    ).toEqual({
      date: reverse.date,
      ratio: '1:5',
      reverse: true,
      tokenAction: reverseAction,
    });
    expect(
      getLatestStockSplit({ events: [forward], actions: [reverseAction], now })
        ?.tokenAction,
    ).toBeUndefined();
  });

  it('inherits a missing ratio only from the matching verified stock event', () => {
    const action = {
      ...reverseAction,
      underlyingEvent: { splitDate: reverse.date },
    };
    expect(
      getLatestStockSplit({ events: [reverse], actions: [action], now }),
    ).toEqual({
      date: reverse.date,
      ratio: '1:5',
      reverse: true,
      tokenAction: action,
    });
    expect(
      getLatestStockSplit({
        events: [{ ...forward, date: reverse.date }],
        actions: [action],
        now,
      })?.tokenAction,
    ).toBeUndefined();
    expect(
      getLatestStockSplit({
        events: [reverse],
        actions: [
          {
            ...action,
            underlyingEvent: { ...action.underlyingEvent, denominator: '10' },
          },
        ],
        now,
      })?.tokenAction,
    ).toBeUndefined();
  });

  it('excludes unverified, invalid and future events and token actions', () => {
    expect(
      getLatestStockSplit({
        events: [
          { ...forward, verificationStatus: undefined },
          { ...reverse, status: 'scheduled' },
          { ...forward, metadata: { numerator: 8, denominator: 0 } },
          { ...forward, date: '2026-12-12' },
        ],
        actions: [
          { ...reverseAction, verificationStatus: 'revoked' },
          { ...reverseAction, effectiveAt: '2026-12-12T00:00:00Z' },
        ],
        now,
      }),
    ).toBeUndefined();
  });
});
