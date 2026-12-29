import type { IPortfolioMetrics } from '@onekeyhq/shared/types/hyperliquid/sdk';

import {
  computeAccountHealthRisk,
  getPortfolioPeriodSummary,
} from './portfolioStats';

describe('getPortfolioPeriodSummary', () => {
  function summary(
    accountValueHistory: IPortfolioMetrics['accountValueHistory'],
    pnlHistory: IPortfolioMetrics['pnlHistory'],
  ) {
    return getPortfolioPeriodSummary(
      [['week', { accountValueHistory, pnlHistory, vlm: '0' }]],
      'week',
    );
  }

  it('retains peak net deposits after a withdrawal and removes trading gains from the denominator', () => {
    // Starting equity $200, deposit $300, withdraw $250. PnL gains $75 and then loses $125.
    expect(
      summary(
        [
          [1, '200'],
          [2, '575'],
          [3, '200'],
        ],
        [
          [1, '40'],
          [2, '115'],
          [3, '-10'],
        ],
      ),
    ).toMatchObject({ pnl: -50, pnlPercent: -10 });
  });

  it('applies the $100 capital floor to a small account', () => {
    expect(
      summary(
        [
          [1, '2.0283'],
          [2, '9.36'],
        ],
        [
          [1, '0'],
          [2, '-2.58'],
        ],
      ),
    ).toMatchObject({ pnl: -2.58, pnlPercent: -2.58 });
  });

  it('uses deposited capital when the window starts with zero equity', () => {
    expect(
      summary(
        [
          [1, '0'],
          [2, '220'],
        ],
        [
          [1, '0'],
          [2, '20'],
        ],
      ),
    ).toMatchObject({ pnl: 20, pnlPercent: 10 });
  });

  it('keeps dollar PnL when the histories do not align at millisecond precision', () => {
    expect(
      summary(
        [
          [1000, '200'],
          [2000, '210'],
        ],
        [
          [1001, '0'],
          [2000, '10'],
        ],
      ),
    ).toMatchObject({ pnl: 10, pnlPercent: undefined });
    expect(
      summary(
        [[1000, '200']],
        [
          [1000, '0'],
          [2000, '10'],
        ],
      ),
    ).toMatchObject({ pnl: 10, pnlPercent: undefined });
  });

  it('omits performance when there is only one sample', () => {
    expect(summary([[1000, '200']], [[1000, '10']])).toMatchObject({
      pnl: undefined,
      pnlPercent: undefined,
    });
  });
});

describe('computeAccountHealthRisk', () => {
  it('rates a low margin ratio, leverage and margin use as safe', () => {
    expect(computeAccountHealthRisk(1, 3, 10)).toEqual({ level: 'safe' });
  });

  it('lets a high margin ratio alone reach danger', () => {
    expect(computeAccountHealthRisk(80, 3, 10)).toEqual({ level: 'danger' });
  });

  it('does not count an unknown margin ratio as safe', () => {
    // Known 0% with 20x leverage and 90% margin use is "danger" on those two
    // signals alone once the unknown ratio mirrors them instead of voting safe.
    expect(computeAccountHealthRisk(0, 20, 90)).toEqual({ level: 'danger' });
    expect(computeAccountHealthRisk(null, 20, 60)).toEqual({ level: 'danger' });
    expect(computeAccountHealthRisk(0, 20, 60)).toEqual({ level: 'caution' });
  });

  it('stays safe with an unknown margin ratio when the other signals are safe', () => {
    expect(computeAccountHealthRisk(null, 3, 10)).toEqual({ level: 'safe' });
  });
});
