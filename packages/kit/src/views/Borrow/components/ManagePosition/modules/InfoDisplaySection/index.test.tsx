/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { BorrowInfoCard, InfoDisplaySection } from '.';

import { render, screen } from '@testing-library/react';

import type { IBorrowTransactionConfirmation } from '@onekeyhq/shared/types/staking';
import type { IToken } from '@onekeyhq/shared/types/token';

import { BorrowInfoSectionSkeleton } from './BorrowInfoSectionSkeleton';

jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));

let mockIsWideDesktop = true;
let mockIsPhoneSheet = false;
let mockContextValue: {
  state: Record<string, unknown>;
  actionResult: Record<string, unknown>;
} = {
  state: {},
  actionResult: {},
};

jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Divider: () => React.createElement('hr', { 'data-testid': 'card-divider' }),
    Skeleton: ({ h }: { h?: string }) =>
      React.createElement('div', {
        'data-testid': 'skeleton-bar',
        'data-h': h,
      }),
    XStack: ({
      children,
      minHeight,
    }: {
      children?: ReactNode;
      minHeight?: string | number;
    }) =>
      React.createElement(
        'div',
        minHeight !== undefined
          ? {
              'data-testid': 'skeleton-row',
              'data-min-height': String(minHeight),
            }
          : null,
        children,
      ),
    YStack: ({
      children,
      testID,
      pb,
      pt,
    }: {
      children?: ReactNode;
      testID?: string;
      pb?: string;
      pt?: string;
    }) =>
      React.createElement(
        'div',
        {
          ...(testID ? { 'data-testid': testID } : null),
          ...(pb ? { 'data-pb': pb } : null),
          ...(pt ? { 'data-pt': pt } : null),
        },
        children,
      ),
  };
});

jest.mock('@onekeyhq/kit/src/views/Borrow/hooks/useBorrowHealthFactor', () => ({
  useBorrowHealthFactor: () => ({ healthFactorData: undefined }),
}));

jest.mock('@onekeyhq/kit/src/views/Earn/earnPhoneRollout', () => ({
  useIsEarnPhoneSheet: () => mockIsPhoneSheet,
}));

jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => ({
  useIsEarnWideDesktop: () => mockIsWideDesktop,
}));

jest.mock('../../ManagePositionContext', () => ({
  useManagePositionContext: () => mockContextValue,
}));

jest.mock('../../reserveFormScope', () => ({
  useBorrowReserveFormScope: () => undefined,
}));

jest.mock('./ApyInfo', () => ({
  ApyInfo: () => <div data-testid="apy-info" />,
}));
jest.mock('./CollateralInfo', () => ({
  CollateralInfo: () => <div data-testid="collateral-info" />,
}));
jest.mock('./EarnLendingSummary', () => ({
  EarnLendingSummary: () => <div data-testid="earn-lending-summary" />,
}));
jest.mock('./FeeInfo', () => ({
  FeeInfo: ({ type }: { type: string }) => (
    <div data-testid={`fee-info-${type}`} />
  ),
}));
jest.mock('./HealthFactorInfo', () => ({
  HealthFactorInfo: () => <div data-testid="health-factor-info" />,
}));
jest.mock('./PositionInfo', () => ({
  PositionInfo: ({ type }: { type: string }) => (
    <div data-testid={`position-info-${type}`} />
  ),
}));
jest.mock('./ReserveBorrowSummary', () => ({
  ReserveBorrowSummary: () => <div data-testid="reserve-borrow-summary" />,
  ReserveFormRowsSkeleton: () => <div data-testid="reserve-rows-skeleton" />,
}));
jest.mock('./SwapOrBridgeInfo', () => ({
  SwapOrBridgeInfo: () => <div data-testid="swap-or-bridge-info" />,
}));

const cbBtcToken: IToken = {
  address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf',
  decimals: 8,
  isNative: false,
  name: 'Coinbase Wrapped BTC',
  networkId: 'evm--1',
  symbol: 'cbBTC',
};

const repayZeroConfirmation = {
  myBorrow: {
    current: {
      title: { text: '0.00003117' },
      description: { text: '$1.42' },
    },
  },
} as unknown as IBorrowTransactionConfirmation;

beforeEach(() => {
  mockIsWideDesktop = true;
  mockIsPhoneSheet = false;
  mockContextValue = {
    state: {
      accountId: 'acc-1',
      networkId: 'evm--1',
      providerName: 'aave',
      borrowMarketAddress: 'market-1',
      action: 'repay',
      amountValue: '',
      isDisabled: false,
      isEarnForm: false,
      showApyDetail: false,
      token: cbBtcToken,
    },
    actionResult: {
      transactionConfirmation: repayZeroConfirmation,
      transactionConfirmationLoading: false,
    },
  };
});

describe('InfoDisplaySection & BorrowInfoCard divider guards (OK-69807)', () => {
  it('omits the trailing divider and uses symmetric bottom padding on wide desktop Aave repay when secondary rows are empty', () => {
    const { container } = render(<InfoDisplaySection />);

    expect(screen.getByTestId('position-info-borrow')).toBeTruthy();
    expect(screen.queryByTestId('swap-or-bridge-info')).toBeNull();
    expect(screen.queryAllByTestId('card-divider')).toHaveLength(0);
    expect(
      container.querySelector('[data-pt="$5"][data-pb="$5"]'),
    ).not.toBeNull();
  });

  it('still omits the divider on wide desktop Aave repay after typing a positive amount with health factor', () => {
    mockContextValue.state.amountValue = '0.00001';
    mockContextValue.actionResult.transactionConfirmation = {
      ...repayZeroConfirmation,
      healthFactor: {
        current: { title: { text: '2.10' } },
        latest: { title: { text: '3.05' } },
      },
    };

    render(<InfoDisplaySection />);

    expect(screen.getByTestId('health-factor-info')).toBeTruthy();
    expect(screen.getByTestId('position-info-borrow')).toBeTruthy();
    expect(screen.queryAllByTestId('card-divider')).toHaveLength(0);
  });

  it('renders the divider between My Borrow and SwapOrBridge on legacy narrow layouts where swap/bridge stays inside the card', () => {
    mockIsWideDesktop = false;
    mockIsPhoneSheet = false;

    const { container } = render(<InfoDisplaySection />);

    expect(screen.getByTestId('position-info-borrow')).toBeTruthy();
    expect(screen.getByTestId('swap-or-bridge-info')).toBeTruthy();
    expect(screen.getAllByTestId('card-divider')).toHaveLength(1);
    expect(
      container.querySelector('[data-pt="$5"][data-pb="$3.5"]'),
    ).not.toBeNull();
  });

  it('renders the divider on desktop repay when a secondary refundFee row exists (Kamino)', () => {
    mockContextValue.actionResult.transactionConfirmation = {
      ...repayZeroConfirmation,
      refundFee: {
        title: { text: '0.002 SOL' },
      },
    };

    render(<InfoDisplaySection />);

    expect(screen.getByTestId('position-info-borrow')).toBeTruthy();
    expect(screen.getByTestId('fee-info-refund')).toBeTruthy();
    expect(screen.getAllByTestId('card-divider')).toHaveLength(1);
  });

  it('omits the divider on borrow opened from a portfolio position row where showApyDetail is false, and shows it when showApyDetail is true', () => {
    const borrowConfirmation = {
      ...repayZeroConfirmation,
      apyDetail: { apy: '4.2', normal: { text: '4.20%' } },
    } as unknown as IBorrowTransactionConfirmation;

    const { rerender } = render(
      <BorrowInfoCard
        action="borrow"
        amountValue=""
        isDisabled={false}
        token={cbBtcToken}
        accountId="acc-1"
        networkId="evm--1"
        showApyDetail={false}
        showSwapOrBridge={false}
        transactionConfirmation={borrowConfirmation}
        transactionConfirmationLoading={false}
      />,
    );

    expect(screen.getByTestId('position-info-borrow')).toBeTruthy();
    expect(screen.queryByTestId('apy-info')).toBeNull();
    expect(screen.queryAllByTestId('card-divider')).toHaveLength(0);

    rerender(
      <BorrowInfoCard
        action="borrow"
        amountValue=""
        isDisabled={false}
        token={cbBtcToken}
        accountId="acc-1"
        networkId="evm--1"
        showApyDetail
        showSwapOrBridge={false}
        transactionConfirmation={borrowConfirmation}
        transactionConfirmationLoading={false}
      />,
    );

    expect(screen.getByTestId('apy-info')).toBeTruthy();
    expect(screen.getAllByTestId('card-divider')).toHaveLength(1);
  });

  it('omits a leading divider on supply when primary rows are absent even if swap/bridge and secondary rows exist', () => {
    const secondaryOnlySupply = {
      apyDetail: { apy: '3.1', normal: { text: '3.10%' } },
      canBeCollateral: true,
      usageAsCollateral: true,
    } as unknown as IBorrowTransactionConfirmation;

    render(
      <BorrowInfoCard
        action="supply"
        amountValue=""
        isDisabled={false}
        token={cbBtcToken}
        accountId="acc-1"
        networkId="evm--1"
        showApyDetail
        showSwapOrBridge
        transactionConfirmation={secondaryOnlySupply}
        transactionConfirmationLoading={false}
      />,
    );

    expect(screen.getByTestId('apy-info')).toBeTruthy();
    expect(screen.getByTestId('collateral-info')).toBeTruthy();
    expect(screen.getByTestId('swap-or-bridge-info')).toBeTruthy();
    expect(screen.queryAllByTestId('card-divider')).toHaveLength(0);
  });

  it('uses symmetric $3.5 vertical padding when SwapOrBridgeInfo is the sole visible row', () => {
    const { container } = render(
      <BorrowInfoCard
        action="supply"
        amountValue=""
        isDisabled
        token={cbBtcToken}
        accountId="acc-1"
        networkId="evm--1"
        showApyDetail={false}
        showSwapOrBridge
        transactionConfirmation={undefined}
        transactionConfirmationLoading={false}
      />,
    );

    expect(screen.getByTestId('swap-or-bridge-info')).toBeTruthy();
    expect(screen.queryAllByTestId('card-divider')).toHaveLength(0);
    expect(
      container.querySelector('[data-pt="$3.5"][data-pb="$3.5"]'),
    ).not.toBeNull();
  });

  it('disables the skeleton swap row and divider when token is undefined even if showSwapOrBridge is true', () => {
    render(
      <BorrowInfoCard
        action="repay"
        amountValue=""
        isDisabled={false}
        token={undefined}
        accountId="acc-1"
        networkId="evm--1"
        showApyDetail={false}
        showSwapOrBridge
        transactionConfirmation={undefined}
        transactionConfirmationLoading
      />,
    );

    expect(screen.getByTestId('borrow-info-section-skeleton')).toBeTruthy();
    expect(screen.getAllByTestId('skeleton-row')).toHaveLength(1);
    expect(screen.queryAllByTestId('card-divider')).toHaveLength(0);
  });
});

describe('BorrowInfoSectionSkeleton alignment', () => {
  it('renders a single primary row with no divider on wide desktop repay at amount 0', () => {
    render(
      <BorrowInfoSectionSkeleton
        action="repay"
        amountValue=""
        showApyDetail={false}
      />,
    );

    expect(screen.getByTestId('borrow-info-section-skeleton')).toBeTruthy();
    expect(screen.getAllByTestId('skeleton-row')).toHaveLength(1);
    expect(screen.queryAllByTestId('card-divider')).toHaveLength(0);
  });

  it('renders two primary rows, a divider, and one tall swap row on legacy narrow repay with a positive amount', () => {
    mockIsWideDesktop = false;
    mockIsPhoneSheet = false;

    render(
      <BorrowInfoSectionSkeleton
        action="repay"
        amountValue="1"
        showApyDetail={false}
      />,
    );

    const rows = screen.getAllByTestId('skeleton-row');
    expect(rows).toHaveLength(3);
    expect(rows[2]?.getAttribute('data-min-height')).toBe('29');
    expect(screen.getAllByTestId('card-divider')).toHaveLength(1);
  });

  it('hides the secondary skeleton and divider on borrow when showApyDetail is false', () => {
    render(
      <BorrowInfoSectionSkeleton
        action="borrow"
        amountValue=""
        showApyDetail={false}
      />,
    );

    expect(screen.getAllByTestId('skeleton-row')).toHaveLength(1);
    expect(screen.queryAllByTestId('card-divider')).toHaveLength(0);
  });
});
