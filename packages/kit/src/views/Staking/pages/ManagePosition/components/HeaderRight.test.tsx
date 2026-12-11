/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import {
  HeaderRight,
  HeaderRightView,
  LOADING_HEADER_CONTROLS,
} from './HeaderRight';

import type { IHeaderRightViewProps } from './HeaderRight';

let mockPendingCount = 0;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'History' }),
}));
jest.mock('@onekeyhq/components/src/actions/Tooltip', () => ({
  Tooltip: () => null,
}));
jest.mock('@onekeyhq/components', () => ({
  XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  IconButton: ({
    icon,
    disabled,
    onPress,
  }: {
    icon: string;
    disabled?: boolean;
    onPress?: () => void;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {icon === 'SliderHorOutline' ? 'Slippage' : icon}
    </button>
  ),
  Button: ({ onPress }: { onPress?: () => void }) => (
    <button type="button" onClick={onPress}>
      History button
    </button>
  ),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useStakingPendingTxs', () => ({
  useStakingPendingTxs: () => ({
    pendingCount: mockPendingCount,
    refreshPending: jest.fn(),
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/RefreshCooldownButton',
  () => ({
    RefreshCooldownButton: ({ onPress }: { onPress: () => void }) => (
      <button type="button" onClick={onPress}>
        Refresh
      </button>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingActivityIndicator',
  () => ({
    PendingIndicator: ({ num }: { num: number }) => <span>Pending {num}</span>,
  }),
);

const viewProps: IHeaderRightViewProps = {
  pendingCount: 0,
  showHistory: false,
  showPendleControls: false,
  hasRefreshQuote: false,
  onHistory: jest.fn(),
  onOpenSlippage: jest.fn(),
  onRefreshQuote: jest.fn(),
};

describe('manage header controls', () => {
  it('shows only the configured control and invokes its handler', () => {
    const onOpenSlippage = jest.fn();
    const onRefreshQuote = jest.fn();
    const { rerender } = render(
      <HeaderRight
        networkId="evm--1"
        showSlippageControl
        onOpenSlippage={onOpenSlippage}
        onRefreshQuote={onRefreshQuote}
      />,
    );

    fireEvent.click(screen.getByText('Slippage'));
    expect(onOpenSlippage).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Refresh')).toBeNull();

    rerender(
      <HeaderRight
        networkId="evm--1"
        showQuoteRefresh
        onOpenSlippage={onOpenSlippage}
        onRefreshQuote={onRefreshQuote}
      />,
    );
    expect(screen.queryByText('Slippage')).toBeNull();
    fireEvent.click(screen.getByText('Refresh'));
    expect(onRefreshQuote).toHaveBeenCalledTimes(1);

    rerender(
      <HeaderRight
        networkId="evm--1"
        showSlippageControl
        showQuoteRefresh
        onOpenSlippage={onOpenSlippage}
        onRefreshQuote={onRefreshQuote}
      />,
    );
    expect(
      screen.getAllByRole('button').map((button) => button.textContent),
    ).toEqual(['Slippage', 'Refresh']);
  });
});

describe('history clock (EARN-22, MANAGE-04)', () => {
  beforeEach(() => {
    mockPendingCount = 0;
  });

  it("keeps the Earn window's clock when transactions are pending", () => {
    const onHistory = jest.fn();
    render(
      <HeaderRightView
        {...viewProps}
        pendingCount={2}
        onHistory={onHistory}
        historyIconOnly
      />,
    );
    expect(screen.queryByText('Pending 2')).toBeNull();
    fireEvent.click(screen.getByText('ClockTimeHistoryOutline'));
    expect(onHistory).toHaveBeenCalledTimes(1);
  });

  it('keeps the pending count in the phone header', () => {
    render(<HeaderRightView {...viewProps} pendingCount={2} showHistory />);
    expect(screen.getByText('Pending 2')).toBeTruthy();
    expect(screen.queryByText('ClockTimeHistoryOutline')).toBeNull();
    expect(screen.queryByText('History button')).toBeNull();
  });

  it("holds a loading form's clock in place, not pressable", () => {
    render(<HeaderRightView {...LOADING_HEADER_CONTROLS} historyIconOnly />);
    expect(
      (
        screen.getByRole('button', {
          name: 'ClockTimeHistoryOutline',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it('shows no stand-in in the phone header while the form loads', () => {
    render(<HeaderRightView {...LOADING_HEADER_CONTROLS} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('lifts History for a loan window though the server names none', () => {
    const onLift = jest.fn();
    const { rerender } = render(
      <HeaderRight networkId="evm--1" onHistory={jest.fn()} onLift={onLift} />,
    );
    expect(onLift).toHaveBeenLastCalledWith(null);
    rerender(
      <HeaderRight
        networkId="evm--1"
        onHistory={jest.fn()}
        onLift={onLift}
        alwaysShowHistory
      />,
    );
    expect(onLift).toHaveBeenLastCalledWith(
      expect.objectContaining({ showHistory: true }),
    );
  });

  it('shows no History that cannot open', () => {
    const onLift = jest.fn();
    render(
      <HeaderRight networkId="evm--1" onLift={onLift} alwaysShowHistory />,
    );
    expect(onLift).toHaveBeenLastCalledWith(null);
  });
});
