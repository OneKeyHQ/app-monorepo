/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';

import enUS from '@onekeyhq/shared/src/locale/json/en_US.json';

import { LoanDoneReceipt, LoanDoneView } from './LoanDoneReceipt';

import type { ILoanRouterToken } from './loanRouter.utils';
import type { ILoanRunDone } from './useLoanRouterRun';

let mockIsDesktopDesign = true;

jest.mock('@onekeyhq/components', () => ({
  XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  YStack: ({
    children,
    testID,
    flex,
    jc,
  }: {
    children?: ReactNode;
    testID?: string;
    flex?: number;
    jc?: string;
  }) => (
    <div
      data-testid={testID}
      data-flex={flex === undefined ? undefined : String(flex)}
      data-jc={jc}
    >
      {children}
    </div>
  ),
  SizableText: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  Image: ({ source }: { source: { uri: string } }) => (
    <img alt="" src={source.uri} />
  ),
}));

jest.mock('../EarnRouter/EarnDepositDone', () => ({
  EarnDoneHeader: () => <div>Transaction submitted</div>,
  formatDoneAmount: (amount: string, symbol: string) => `${amount} ${symbol}`,
}));

jest.mock('../../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../../hooks/useEarnLayout')>(
    '../../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => mockIsDesktopDesign,
}));

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));

const route = {
  collateral: { symbol: 'ETH' },
  borrow: { symbol: 'USDC' },
  marketLabel: 'Aave Ethereum',
  market: { logoURI: 'https://example.test/route-market.png' },
} as ILoanRunDone['plan']['route'];
const messages: Record<string, string> = enUS;

function buildDone(
  supplied: boolean,
  borrowAmount: string,
  marketLogoURI?: string,
  supplyToken?: ILoanRouterToken,
): ILoanRunDone {
  return {
    supplied,
    plan: {
      route,
      supplyToken,
      networkAccountId: 'account',
      accountAddress: '0xowner',
      collateralAmount: '1.25',
      borrowAmount,
      marketLogoURI,
    },
  };
}

function receipt(
  supplied: boolean,
  borrowAmount: string,
  marketLogoURI?: string,
  supplyToken?: ILoanRouterToken,
) {
  return (
    <IntlProvider locale="en-US" messages={messages}>
      <LoanDoneReceipt
        done={buildDone(supplied, borrowAmount, marketLogoURI, supplyToken)}
      />
    </IntlProvider>
  );
}

beforeEach(() => {
  mockIsDesktopDesign = true;
});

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

  // #195 #214: WETH supplied as itself to the native ETH reserve reads WETH,
  // the token the wallet paid, not the reserve's ETH
  it('names the token the wallet supplied rather than the reserve', () => {
    render(
      receipt(true, '200', undefined, {
        symbol: 'WETH',
        name: 'Wrapped Ether',
        logoURI: '',
        address: '0xweth',
        decimals: 18,
        networkId: 'evm--1',
        reserveAddress: '0xreserve',
      }),
    );
    expect(screen.getByText('1.25 WETH')).toBeTruthy();
    expect(screen.queryByText('1.25 ETH')).toBeNull();
  });
});

describe('LoanDoneView', () => {
  const view = () => (
    <IntlProvider locale="en-US" messages={messages}>
      <LoanDoneView done={buildDone(true, '200')} />
    </IntlProvider>
  );

  // D425: the block stands centred in the fixed 640 x 640 window
  it('centres the receipt in the window', () => {
    render(view());
    const done = screen.getByTestId('earn-loan-done');
    expect(done.getAttribute('data-flex')).toBe('1');
    expect(done.getAttribute('data-jc')).toBe('center');
    expect(screen.getByText('Transaction submitted')).toBeTruthy();
    expect(screen.getByText('1.25 ETH')).toBeTruthy();
  });

  // Native and narrow windows show the same rows, not the old sentence, from
  // the top under the title bar
  it('shows the receipt rows from the top below 768 px and on native', () => {
    mockIsDesktopDesign = false;
    render(view());
    const done = screen.getByTestId('earn-loan-done');
    expect(done.getAttribute('data-flex')).toBeNull();
    expect(done.getAttribute('data-jc')).toBeNull();
    expect(screen.getByTestId('earn-loan-done-receipt')).toBeTruthy();
    expect(screen.getByText('1.25 ETH')).toBeTruthy();
    expect(screen.getByText('200 USDC')).toBeTruthy();
    expect(screen.getByText('Aave Ethereum')).toBeTruthy();
  });
});
