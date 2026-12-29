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
let mockIsDesktopDesign = false;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'History' }),
}));
jest.mock('@onekeyhq/components/src/actions/Tooltip', () => ({
  Tooltip: () => null,
}));
jest.mock('@onekeyhq/components', () => ({
  useIsWebHorizontalLayout: () => mockIsDesktopDesign,
  XStack: ({
    children,
    enterStyle,
  }: {
    children?: ReactNode;
    enterStyle?: { opacity: number };
  }) => <div data-enter-opacity={enterStyle?.opacity}>{children}</div>,
  IconButton: ({
    icon,
    disabled,
    onPress,
    'aria-disabled': ariaDisabled,
  }: {
    icon: string;
    disabled?: boolean;
    onPress?: () => void;
    'aria-disabled'?: boolean;
  }) => (
    <button
      type="button"
      disabled={disabled}
      aria-disabled={ariaDisabled}
      onClick={onPress}
    >
      {icon === 'SliderHorOutline' ? 'Slippage' : icon}
    </button>
  ),
  Button: ({ mr, onPress }: { mr?: string; onPress?: () => void }) => (
    <button type="button" data-mr={mr} onClick={onPress}>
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

// OK-70464: on the detail page the word stopped 9 px short of the form's edge
describe('the History button at the end of its line', () => {
  const marginOf = () =>
    screen.getByText('History button').getAttribute('data-mr');

  afterEach(() => {
    mockIsDesktopDesign = false;
  });

  it("keeps the button's own margin on the desktop design, last on the line", () => {
    mockIsDesktopDesign = true;
    render(<HeaderRightView {...viewProps} showHistory />);
    expect(marginOf()).toBeNull();
  });

  it('keeps its distance from the refresh button after it', () => {
    mockIsDesktopDesign = true;
    render(
      <HeaderRightView
        {...viewProps}
        showHistory
        showQuoteRefresh
        hasRefreshQuote
      />,
    );
    expect(marginOf()).toBe('unset');
  });

  it('stays as it was on the phone', () => {
    render(<HeaderRightView {...viewProps} showHistory />);
    expect(marginOf()).toBe('unset');
  });
});

describe('history clock (EARN-22, MANAGE-04)', () => {
  beforeEach(() => {
    mockPendingCount = 0;
  });

  it('keeps the desktop picker clock visible through a protocol remount', () => {
    const openNext = jest.fn();
    const { rerender } = render(
      <HeaderRightView
        key="loading"
        {...LOADING_HEADER_CONTROLS}
        historyIconOnly
        isDesktopOfferPicker
      />,
    );
    const clock = () => screen.getByRole('button');
    expect(clock().closest('[data-enter-opacity="0"]')).toBeNull();
    expect(clock().getAttribute('aria-disabled')).toBe('true');
    rerender(
      <HeaderRightView
        key="next"
        {...viewProps}
        showHistory
        onHistory={openNext}
        historyIconOnly
        isDesktopOfferPicker
      />,
    );
    expect(clock().closest('[data-enter-opacity="0"]')).toBeNull();
    fireEvent.click(clock());
    expect(openNext).toHaveBeenCalledTimes(1);
    rerender(<HeaderRightView {...viewProps} showHistory historyIconOnly />);
    expect(clock().closest('[data-enter-opacity="0"]')).toBeTruthy();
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

  // QA 053: dimmed while each protocol's form loaded and back as it landed,
  // the clock blinked at every switch
  it("holds a loading form's clock in its place and its look, answering no press", () => {
    const onHistory = jest.fn();
    render(
      <HeaderRightView
        {...LOADING_HEADER_CONTROLS}
        onHistory={onHistory}
        historyIconOnly
      />,
    );
    const clock = screen.getByRole<HTMLButtonElement>('button', {
      name: 'ClockTimeHistoryOutline',
    });
    expect(clock.disabled).toBe(false);
    expect(clock.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(clock);
    expect(onHistory).not.toHaveBeenCalled();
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
