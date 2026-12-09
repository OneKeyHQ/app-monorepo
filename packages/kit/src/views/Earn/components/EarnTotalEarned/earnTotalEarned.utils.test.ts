import type {
  IEarnAccountEarnings,
  IEarnCoverage,
  IEarnPositionEarnings,
} from '@onekeyhq/shared/types/earn/portfolioEarnings';

import {
  buildEarnTotalEarnedAccountData,
  buildEarnTotalEarnedPositionData,
  getEarnTotalEarnedExcludedProtocols,
  getEarnTotalEarnedRowSources,
  hasEarnTotalEarnedHistory,
  isEarnTotalEarnedDataUsable,
} from './earnTotalEarned.utils';

const fiat = (value: string) => ({ fiatValue: value, fiatValueUsd: value });
const token = (amount: string) => ({
  amount,
  fiatValue: amount,
  fiatValueUsd: amount,
});

function accountPeriod(total: string, loanInterest = '0') {
  return {
    total: fiat(total),
    yield: fiat(`y${total}`),
    rewards: fiat(`r${total}`),
    loanInterest: fiat(loanInterest),
  };
}

function positionPeriod(total: string) {
  return {
    total: token(total),
    yield: token(total),
    rewards: { ...token('0'), byToken: [] },
    loanInterest: token('0'),
  };
}

const account: IEarnAccountEarnings = {
  periods: {
    '7d': accountPeriod('0.07'),
    '30d': accountPeriod('0.31'),
    '365d': accountPeriod('1.21'),
    all: accountPeriod('1.55', '-0.02'),
  },
  sources: ['yield', 'rewards', 'loanInterest'],
  ratePerDay: fiat('0.011'),
  complete: true,
};

const position: IEarnPositionEarnings = {
  networkId: 'evm--56',
  accountAddress: '0xabc',
  provider: 'bitway',
  symbol: 'U',
  vault: '0xvault',
  category: 'yield',
  token: { symbol: 'U', address: '0xu', decimals: 18 },
  status: 'active',
  sources: ['yield'],
  periods: {
    '7d': positionPeriod('0.00343'),
    '30d': positionPeriod('0.0147'),
    '365d': positionPeriod('0.0398'),
    all: positionPeriod('0.04055'),
  },
};

describe('buildEarnTotalEarnedAccountData', () => {
  it('reads every period in fiat, in the given currency', () => {
    const data = buildEarnTotalEarnedAccountData(account, '$');
    expect(data.unit).toEqual({ currency: '$' });
    expect(data.sources).toEqual(['yield', 'rewards', 'loanInterest']);
    expect(data.periods['7d']).toEqual({
      total: '0.07',
      yield: 'y0.07',
      rewards: 'r0.07',
      loanInterest: '0',
    });
    expect(data.periods.all.loanInterest).toBe('-0.02');
    expect(new Set(Object.keys(data.periods))).toEqual(
      new Set(['7d', '30d', '365d', 'all']),
    );
  });
});

describe('buildEarnTotalEarnedPositionData', () => {
  it("reads every period in the position's token", () => {
    const data = buildEarnTotalEarnedPositionData(position);
    expect(data.unit).toEqual({ tokenSymbol: 'U' });
    expect(data.sources).toEqual(['yield']);
    expect(data.periods['7d'].total).toBe('0.00343');
    expect(data.periods.all).toEqual({
      total: '0.04055',
      yield: '0.04055',
      rewards: '0',
      loanInterest: '0',
    });
  });
});

describe('isEarnTotalEarnedDataUsable', () => {
  it('needs a number for every period', () => {
    const data = buildEarnTotalEarnedAccountData(account, '$');
    expect(isEarnTotalEarnedDataUsable(data)).toBe(true);
    expect(isEarnTotalEarnedDataUsable(undefined)).toBe(false);
    expect(
      isEarnTotalEarnedDataUsable({
        ...data,
        periods: {
          ...data.periods,
          '30d': { ...data.periods['30d'], total: '' },
        },
      }),
    ).toBe(false);
    expect(
      isEarnTotalEarnedDataUsable({
        ...data,
        periods: {
          ...data.periods,
          all: { ...data.periods.all, total: 'NaN' },
        },
      }),
    ).toBe(false);
  });
});

describe('getEarnTotalEarnedRowSources', () => {
  it.each([
    [
      ['rewards', 'yield'],
      ['yield', 'rewards'],
    ],
    [
      ['loanInterest', 'rewards', 'yield'],
      ['yield', 'rewards', 'loanInterest'],
    ],
    [
      ['yield', 'loanInterest'],
      ['yield', 'loanInterest'],
    ],
    [['yield'], []],
    [['rewards'], []],
    [[], []],
  ] as const)('lists %p as %p', (sources, rows) => {
    expect(getEarnTotalEarnedRowSources([...sources])).toEqual(rows);
  });
});

describe('getEarnTotalEarnedExcludedProtocols', () => {
  const entry = (
    provider: string,
    status: IEarnCoverage['status'],
    networkId = 'evm--1',
  ): IEarnCoverage => ({ networkId, provider, status, asOf: 1 });

  it('names each excluded protocol once', () => {
    expect(
      getEarnTotalEarnedExcludedProtocols([
        entry('bitway', 'ok'),
        entry('pendle', 'excluded'),
        entry('morpho', 'unavailable'),
        entry('pendle', 'excluded', 'evm--42161'),
        entry('everstake', 'partial'),
      ]),
    ).toEqual(['Pendle']);
  });

  it('keeps a provider the app does not know by its id', () => {
    expect(
      getEarnTotalEarnedExcludedProtocols([
        entry('pendle', 'excluded'),
        entry('newfixedrate', 'excluded'),
      ]),
    ).toEqual(['Pendle', 'newfixedrate']);
  });

  it('is empty when nothing is excluded', () => {
    expect(
      getEarnTotalEarnedExcludedProtocols([
        entry('bitway', 'ok'),
        entry('aave', 'stale'),
        entry('kamino', 'unsupported'),
      ]),
    ).toEqual([]);
    expect(getEarnTotalEarnedExcludedProtocols([])).toEqual([]);
  });
});

describe('hasEarnTotalEarnedHistory', () => {
  const data = (sources: IEarnAccountEarnings['sources']) => ({
    ...buildEarnTotalEarnedAccountData(account, '$'),
    sources,
  });

  it('is false only for an account with no source, no total and no rate (D120)', () => {
    expect(
      hasEarnTotalEarnedHistory({ data: data([]), value: '0', ratePerDay: 0 }),
    ).toBe(false);
    expect(
      hasEarnTotalEarnedHistory({
        data: data([]),
        value: '0',
        ratePerDay: '-0.01',
      }),
    ).toBe(false);
  });

  it('is true once anything was earned, even after every withdrawal', () => {
    expect(
      hasEarnTotalEarnedHistory({
        data: data(['yield']),
        value: '0',
        ratePerDay: '0',
      }),
    ).toBe(true);
    expect(
      hasEarnTotalEarnedHistory({
        data: data([]),
        value: '-0.02',
        ratePerDay: '0',
      }),
    ).toBe(true);
  });

  it('is true for a first deposit that earns, counting on from zero', () => {
    expect(
      hasEarnTotalEarnedHistory({
        data: data([]),
        value: '0',
        ratePerDay: '0.004',
      }),
    ).toBe(true);
  });
});
