/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { EarnGuidePulse } from './EarnGuidePulse';
import { EarnPhoneGuideBar } from './EarnPhoneGuideBar';
import { EarnGuideEntryCard, EarnPhoneGuideCard } from './EarnPhoneGuideCard';

let mockReduceMotion = false;
const mockWithRepeat = jest.fn((value: unknown) => value);

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    onPress,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
  }) =>
    onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <div data-testid={testID}>{children}</div>
    );
  return {
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    Button: ({
      children,
      testID,
      onPress,
      disabled,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
      disabled?: boolean;
    }) => (
      <button
        type="button"
        data-testid={testID}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    IconButton: ({
      testID,
      onPress,
      ...rest
    }: {
      testID?: string;
      onPress?: () => void;
      'aria-label'?: string;
    }) => (
      <button
        type="button"
        data-testid={testID}
        aria-label={rest['aria-label']}
        onClick={onPress}
      />
    ),
    useTheme: () => ({
      neutral5: { val: '#ccc' },
      iconSuccess: { val: '#0a0' },
    }),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: (
      { id }: { id: string },
      values?: Record<string, string | number>,
    ) => (values ? `${id}:${JSON.stringify(values)}` : id),
  }),
}));
jest.mock('react-native', () => ({
  StyleSheet: { hairlineWidth: 1 },
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <svg>{children}</svg>,
  Circle: () => null,
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: ({ children }: { children?: ReactNode }) => (
      <div data-testid="pulse-ring">{children}</div>
    ),
  },
  cancelAnimation: jest.fn(),
  useAnimatedStyle: (style: () => unknown) => style(),
  useReducedMotion: () => mockReduceMotion,
  useSharedValue: (value: number) => ({ value }),
  withRepeat: (value: unknown) => mockWithRepeat(value),
  withTiming: (value: unknown) => value,
}));

beforeEach(() => {
  mockReduceMotion = false;
  mockWithRepeat.mockClear();
});

describe('the guide card (D and P)', () => {
  it('shows its step among the steps and its button, and X closes only it', () => {
    const onPrimary = jest.fn();
    const onClose = jest.fn();
    render(
      <EarnPhoneGuideCard
        testID="earn-guide-card-fee"
        title="Add ETH for network fees"
        body="Fees on Base are paid in ETH"
        step={{ index: 1, total: 3 }}
        primary={{ label: 'Add ETH', onPress: onPrimary }}
        onClose={onClose}
        arrow="down"
      />,
    );
    expect(screen.getByText('Add ETH for network fees')).toBeTruthy();
    expect(screen.getByText('Fees on Base are paid in ETH')).toBeTruthy();
    expect(
      screen.getByText(
        `${ETranslations.tx_confirm_queue_position__desc}:${JSON.stringify({
          current: 1,
          total: 3,
        })}`,
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('earn-guide-card-fee-primary'));
    expect(onPrimary).toHaveBeenCalledTimes(1);
    const close = screen.getByTestId('earn-guide-card-fee-close');
    expect(close.getAttribute('aria-label')).toBe(ETranslations.global_close);
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves the button out where the window owns it (the deposit step)', () => {
    render(
      <EarnPhoneGuideCard
        testID="earn-guide-card-deposit"
        title="Deposit USDC"
        step={{ index: 2, total: 2 }}
        onClose={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('earn-guide-card-deposit-primary')).toBeNull();
  });
});

describe('the entry card on the Trending USDC row (D120, P456, P463)', () => {
  it('opens the Earn window with a wallet', () => {
    const onEarn = jest.fn();
    const onConnectWallet = jest.fn();
    const onClose = jest.fn();
    render(
      <EarnGuideEntryCard
        hasWallet
        onEarn={onEarn}
        onConnectWallet={onConnectWallet}
        onClose={onClose}
      />,
    );
    expect(
      screen.getByText(ETranslations.wallet_defi_portfolio_empty_cta),
    ).toBeTruthy();
    expect(
      screen.getByText(ETranslations.earn_guide_vault_body__desc),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('earn-guide-entry-primary'));
    expect(onEarn).toHaveBeenCalledTimes(1);
    expect(onConnectWallet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('earn-guide-entry-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('connects a wallet without one', () => {
    const onEarn = jest.fn();
    const onConnectWallet = jest.fn();
    render(
      <EarnGuideEntryCard
        hasWallet={false}
        onEarn={onEarn}
        onConnectWallet={onConnectWallet}
        onClose={jest.fn()}
      />,
    );
    expect(
      screen.getByText(ETranslations.earn_guide_connect__desc),
    ).toBeTruthy();
    expect(screen.getByText(ETranslations.global_connect_wallet)).toBeTruthy();
    fireEvent.click(screen.getByTestId('earn-guide-entry-primary'));
    expect(onConnectWallet).toHaveBeenCalledTimes(1);
    expect(onEarn).not.toHaveBeenCalled();
  });
});

describe("the folded guide's bar and pill (D125, P402, P462)", () => {
  it('opens the current step and hides with its X', () => {
    const onPress = jest.fn();
    const onHide = jest.fn();
    render(
      <EarnPhoneGuideBar
        done={1}
        total={3}
        onPress={onPress}
        onHide={onHide}
      />,
    );
    expect(screen.getByText('1/3')).toBeTruthy();
    expect(
      screen.getByText(ETranslations.wallet_defi_portfolio_empty_cta),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('earn-guide-bar-open'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onHide).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('earn-guide-bar-hide'));
    expect(onHide).toHaveBeenCalledTimes(1);
  });
});

describe('the ring on the control a card points at', () => {
  it('breathes while active, and holds still under reduced motion', () => {
    const view = render(
      <EarnGuidePulse isActive>
        <span>USDC</span>
      </EarnGuidePulse>,
    );
    expect(screen.getByTestId('pulse-ring')).toBeTruthy();
    expect(mockWithRepeat).toHaveBeenCalledTimes(1);
    view.unmount();
    mockReduceMotion = true;
    mockWithRepeat.mockClear();
    render(
      <EarnGuidePulse isActive>
        <span>USDC</span>
      </EarnGuidePulse>,
    );
    expect(screen.getByTestId('pulse-ring')).toBeTruthy();
    expect(mockWithRepeat).not.toHaveBeenCalled();
  });

  it('draws no ring while inactive', () => {
    render(
      <EarnGuidePulse isActive={false}>
        <span>USDC</span>
      </EarnGuidePulse>,
    );
    expect(screen.queryByTestId('pulse-ring')).toBeNull();
    expect(mockWithRepeat).not.toHaveBeenCalled();
  });
});
