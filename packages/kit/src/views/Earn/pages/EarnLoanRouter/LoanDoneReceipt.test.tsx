/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import enUS from '@onekeyhq/shared/src/locale/json/en_US.json';

import { LoanDoneReceipt } from './LoanDoneReceipt';

import type { ILoanRunDone } from './useLoanRouterRun';

jest.mock('@onekeyhq/components', () => ({
  XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  Image: ({ source }: { source: { uri: string } }) => (
    <img alt="" src={source.uri} />
  ),
}));

jest.mock('../EarnRouter/EarnDepositDone', () => ({
  formatDoneAmount: (amount: string, symbol: string) => `${amount} ${symbol}`,
}));

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));

const route = {
  collateral: { symbol: 'ETH' },
  borrow: { symbol: 'USDC' },
  marketLabel: 'Aave Ethereum',
  market: { logoURI: 'https://example.test/route-market.png' },
} as ILoanRunDone['plan']['route'];
const messages: Record<string, string> = enUS;

function receipt(
  supplied: boolean,
  borrowAmount: string,
  marketLogoURI?: string,
) {
  const done: ILoanRunDone = {
    supplied,
    plan: {
      route,
      networkAccountId: 'account',
      accountAddress: '0xowner',
      collateralAmount: '1.25',
      borrowAmount,
      marketLogoURI,
    },
  };
  return (
    <IntlProvider locale="en-US" messages={messages}>
      <LoanDoneReceipt done={done} />
    </IntlProvider>
  );
}

describe('LoanDoneReceipt', () => {
  it('shows both amounts and the market from the completed plan', () => {
    render(receipt(true, '200', 'https://example.test/aave.png'));
    expect(screen.getByText('1.25 ETH')).toBeTruthy();
    expect(screen.getByText('200 USDC')).toBeTruthy();
    expect(screen.getByText('Aave Ethereum')).toBeTruthy();
    expect(screen.getByRole('presentation').getAttribute('src')).toBe(
      'https://example.test/aave.png',
    );
  });

  it('does not claim a supply when only the borrow completed', () => {
    render(receipt(false, '200'));
    expect(screen.queryByText('1.25 ETH')).toBeNull();
    expect(screen.getByText('200 USDC')).toBeTruthy();
    expect(screen.getByRole('presentation').getAttribute('src')).toBe(
      'https://example.test/route-market.png',
    );
  });

  it('does not claim a borrow for a supply-only plan', () => {
    render(receipt(true, '0'));
    expect(screen.getByText('1.25 ETH')).toBeTruthy();
    expect(screen.queryByText(/USDC/)).toBeNull();
  });
});
