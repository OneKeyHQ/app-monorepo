/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockRoute: { params: unknown } = { params: undefined };
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => mockRoute,
}));

const mockPageProps: unknown[] = [];
jest.mock('./EarnHistoryPage', () => ({
  EarnHistoryPage: (props: unknown) => {
    mockPageProps.push(props);
    return null;
  },
}));

import { render } from '@testing-library/react';

import BorrowHistoryList from '../../../Borrow/pages/BorrowHistoryList';
import HistoryList from '../../../Staking/pages/HistoryList';

beforeEach(() => {
  mockPageProps.length = 0;
});

// Every way into either history (both panels, the portfolio, the details
// pages, deep links) lands on the one History page
describe('the history routes', () => {
  it("open a lending market's transactions on the History page", () => {
    mockRoute.params = {
      accountId: 'acc-1',
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: '0xmarket',
      title: 'History',
      type: 'platformBonus',
    };
    render(<BorrowHistoryList />);
    expect(mockPageProps).toEqual([
      {
        title: 'History',
        source: {
          kind: 'lending',
          accountId: 'acc-1',
          networkId: 'evm--1',
          provider: 'aave',
          marketAddress: '0xmarket',
          type: 'platformBonus',
        },
      },
    ]);
  });

  it("open a vault's transactions on the History page, alerts and filter kept", () => {
    const alerts = [{ alert: 'Paid weekly', badge: 'info' }];
    mockRoute.params = {
      accountId: 'acc-1',
      networkId: 'evm--1',
      symbol: 'USDC',
      provider: 'spark',
      stakeTag: 'spark-usdc',
      protocolVault: '0xvault',
      filterType: 'rebate',
      title: 'Reward history',
      alerts,
    };
    render(<HistoryList />);
    expect(mockPageProps).toEqual([
      {
        title: 'Reward history',
        alerts,
        source: {
          kind: 'vault',
          accountId: 'acc-1',
          networkId: 'evm--1',
          symbol: 'USDC',
          provider: 'spark',
          stakeTag: 'spark-usdc',
          protocolVault: '0xvault',
          filterType: 'rebate',
        },
      },
    ]);
  });
});
