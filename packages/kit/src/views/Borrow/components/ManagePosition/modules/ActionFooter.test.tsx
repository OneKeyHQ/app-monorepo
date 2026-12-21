/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, waitFor } from '@testing-library/react';

import { EarnFormActionPlacementContext } from '@onekeyhq/kit/src/views/Staking/components/EarnFormFooter';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ActionFooter } from './ActionFooter';

const mockSubmit = jest.fn();
const mockApprove = jest.fn();
let mockFooterOnPress: (() => void) | undefined;
let mockFooterExtraContent: ReactNode;
let mockKeypadZone: ((action: ReactNode) => ReactNode) | undefined;
let mockKeypadProps:
  | {
      value: string;
      onChange: (value: string) => void;
      maxDecimals?: number;
      disabled?: boolean;
    }
  | undefined;
const mockApproval = {
  ensureReadyToSubmit: async () => true,
  onApprove: mockApprove,
  shouldApprove: false,
  approving: false,
  approvalProgressStarted: false,
  isFormInteractionLocked: false,
  loadingAllowance: false,
};
const mockState = {
  accountId: 'account-a',
  networkId: 'evm--1',
  providerName: 'aave',
  borrowMarketAddress: 'market',
  borrowReserveAddress: 'reserve',
  action: 'supply',
  amountValue: '1',
  keypadRaised: false,
  isEarnForm: true,
  isWithdrawAll: false,
  isRepayAll: false,
  submitting: false,
  isDisabled: false,
  isAmountInvalid: false,
  isInsufficientBalance: false,
  balance: '10',
  debtBalance: '2',
  decimals: 6,
  token: {
    address: '0xtoken',
    symbol: 'USDC',
    networkId: 'evm--1',
    decimals: 6,
    isNative: false,
  },
  tokenInfo: {
    accountId: 'account-a',
    networkId: 'evm--1',
    balanceParsed: '10',
    balanceVerified: true,
  },
};
const mockResult = {
  checkAmountLoading: true,
  checkAmountResult: undefined as boolean | undefined,
  isCheckAmountMessageError: false,
  transactionConfirmationLoading: false,
  estimateFeeResp: undefined as { feeFiatValue: string } | undefined,
  feePayerAddress: '0xpayer' as string | undefined,
};
type IMockWayNeed = { amount: string; token: { symbol: string } };
type IMockWaysParams = {
  need?: IMockWayNeed;
  purpose: string;
  enabled?: boolean;
  isCurrent?: () => boolean;
  verifyCurrent?: () => Promise<boolean>;
};
const mockWaysParams = jest.fn<void, [IMockWaysParams]>();
const mockWaysRun = jest.fn(async () => undefined);
let mockWaysAvailable = true;
const mockFeeShortfallParams = jest.fn<void, [Record<string, unknown>]>();
let mockFeeShortfall: {
  isFeeShort: boolean;
  need?: IMockWayNeed;
  refresh: () => void;
} = { isFeeShort: false, refresh: () => undefined };
let mockSponsored = false;
const mockExternalParams = jest.fn<void, [Record<string, unknown>]>();
let mockExternalBalance: string | undefined;
const mockChangeAmount = jest.fn();
const mockExternalIsCurrent = () => true;
const mockExternalVerify = async () => true;

jest.mock('../ManagePositionContext', () => ({
  useManagePositionContext: () => ({
    state: mockState,
    actionResult: mockResult,
    actions: {
      onSubmit: mockSubmit,
      setSubmitting: jest.fn(),
      onChangeAmountValue: mockChangeAmount,
    },
    approval: mockApproval,
  }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'Supply' }),
}));
jest.mock('react-native', () => ({ Keyboard: { dismiss: jest.fn() } }));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return { SizableText: Box, Stack: Box, XStack: Box, YStack: Box };
});
// The phone panel's phase: its own case sets it on
let mockEarnPhoneSheet = false;
jest.mock('@onekeyhq/kit/src/views/Earn/earnPhoneRollout', () => ({
  useIsEarnPhoneSheet: () => mockEarnPhoneSheet,
}));
// The ways run what is short: a need with something missing gets a way
// on the button, unless none can cover it
jest.mock('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils')
  >('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils'),
  EarnFeeShortReason: ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  ),
  EarnWaysFundingValue: () => <span>Funding</span>,
  EarnWaysRow: () => <div data-testid="earn-ways-row" />,
  useEarnFeeShortReason: () => 'Not enough ETH',
  useEarnFeeShortfall: (params: Record<string, unknown>) => {
    mockFeeShortfallParams(params);
    return mockFeeShortfall;
  },
  useEarnWays: (params: IMockWaysParams) => {
    mockWaysParams(params);
    const isShort = Boolean(
      params.enabled && params.need && Number(params.need.amount) > 0,
    );
    const canCover = isShort && mockWaysAvailable;
    return {
      need: params.need,
      purpose: params.purpose,
      phase: 'idle',
      visible: canCover,
      active: canCover,
      button:
        canCover && params.need
          ? {
              label: `Buy ${params.need.token.symbol}`,
              loading: false,
              disabled: false,
            }
          : undefined,
      run: mockWaysRun,
    };
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/EstimateNetworkFee/useEarnFeeSponsored',
  () => ({ useEarnFeeSponsored: () => mockSponsored }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/EstimateNetworkFee',
  () => ({
    EstimateNetworkFee: ({
      estimateFeeResp,
      value,
      isSponsored,
    }: {
      estimateFeeResp: { feeFiatValue: string };
      value?: ReactNode;
      isSponsored?: boolean;
    }) => (
      <div data-testid="fee-value">
        {isSponsored ? 'Sponsored' : (value ?? estimateFeeResp.feeFiatValue)}
      </div>
    ),
  }),
);
jest.mock('../hooks/useExternalFundsBalance', () => ({
  useExternalFundsBalance: (params: Record<string, unknown>) => {
    mockExternalParams(params);
    return {
      balance: mockExternalBalance,
      isCurrent: mockExternalIsCurrent,
      verifyCurrent: mockExternalVerify,
    };
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy',
  () => ({
    useEarnDesktopHomeCopy: () => ({ approveAnd: (label: string) => label }),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Staking/components/EarnFormFooter', () => ({
  EarnFormActionPlacementContext: jest
    .requireActual<typeof import('react')>('react')
    .createContext('footer'),
  useIsEarnActionInline: () => false,
  EarnFormFooter: ({
    confirmText,
    confirmButtonProps,
    extraContent,
    keypadZone,
  }: {
    confirmText?: string;
    confirmButtonProps: { onPress: () => void; disabled?: boolean };
    extraContent?: ReactNode;
    keypadZone?: (action: ReactNode) => ReactNode;
  }) => {
    mockFooterOnPress = confirmButtonProps.onPress;
    mockFooterExtraContent = extraContent;
    mockKeypadZone = keypadZone;
    return (
      <>
        {extraContent}
        <button
          type="button"
          disabled={confirmButtonProps.disabled}
          onClick={confirmButtonProps.onPress}
        >
          {confirmText}
        </button>
      </>
    );
  },
}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountKeypadPanel: ({
    action,
    showAction,
    shortcuts,
    keysLowered,
    children,
  }: {
    action?: ReactNode;
    showAction?: boolean;
    shortcuts?: ReactNode;
    keysLowered?: boolean;
    children?: ReactNode;
  }) => (
    <div data-testid="keypad-panel" data-keys-lowered={String(keysLowered)}>
      {showAction ? action : shortcuts}
      {children}
    </div>
  ),
  AmountKeypadShortcut: ({
    children,
    onPress,
    disabled,
  }: {
    children?: ReactNode;
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
  AmountKeypad: (props: {
    value: string;
    onChange: (value: string) => void;
    maxDecimals?: number;
    disabled?: boolean;
  }) => {
    mockKeypadProps = props;
    return <div data-testid="borrow-keys" />;
  },
}));
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: () => null,
}));
jest.mock('@onekeyhq/kit/src/views/Staking/components/StakeProgress', () => ({
  EStakeProgressStep: { approve: 0, deposit: 1 },
  StakeProgress: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/UniversalStake/EarnFormSummary',
  () => {
    const React = jest.requireActual<typeof import('react')>('react');
    return {
      EarnFormCompactContext: React.createContext(false),
      EarnFormFold: ({
        shows,
        children,
      }: {
        shows: boolean;
        children?: ReactNode;
      }) => (shows ? children : null),
      EarnFormRow: ({ label }: { label: string }) => (
        <div data-testid="fee-dash">{label}</div>
      ),
    };
  },
);

const initialPlatform = {
  isDesktop: platformEnv.isDesktop,
  isNative: platformEnv.isNative,
};
const PLATFORMS = [
  ['Electron', { isDesktop: true, isNative: false }],
  ['web', { isDesktop: false, isNative: false }],
  ['native', { isDesktop: false, isNative: true }],
] as const;
const DESKTOP_DESIGN_PLATFORMS = PLATFORMS.filter(
  ([, flags]) => !flags.isNative,
);
const NATIVE = { isDesktop: false, isNative: true };

afterEach(() => {
  Object.assign(platformEnv, initialPlatform);
});

beforeEach(() => {
  mockSubmit.mockReset();
  mockSubmit.mockResolvedValue(undefined);
  mockState.amountValue = '1';
  mockState.accountId = 'account-a';
  mockState.tokenInfo.accountId = 'account-a';
  mockState.action = 'supply';
  mockState.isEarnForm = true;
  mockState.isDisabled = false;
  mockState.balance = '10';
  mockState.token.isNative = false;
  mockState.tokenInfo.balanceParsed = '10';
  mockState.tokenInfo.balanceVerified = true;
  mockState.isInsufficientBalance = false;
  mockResult.checkAmountLoading = true;
  mockResult.checkAmountResult = undefined;
  mockResult.estimateFeeResp = undefined;
  mockResult.feePayerAddress = '0xpayer';
  mockApprove.mockReset();
  mockApproval.shouldApprove = false;
  mockApproval.approving = false;
  mockApproval.approvalProgressStarted = false;
  mockApproval.isFormInteractionLocked = false;
  mockApproval.loadingAllowance = false;
  mockFooterOnPress = undefined;
  mockFooterExtraContent = undefined;
  mockKeypadZone = undefined;
  mockKeypadProps = undefined;
  mockState.keypadRaised = false;
  mockWaysParams.mockClear();
  mockWaysRun.mockClear();
  mockWaysAvailable = true;
  mockEarnPhoneSheet = false;
  mockFeeShortfallParams.mockClear();
  mockFeeShortfall = { isFeeShort: false, refresh: () => undefined };
  mockSponsored = false;
  mockExternalParams.mockClear();
  mockExternalBalance = undefined;
});

const WEB = { isDesktop: false, isNative: false };
const lastWays = () => mockWaysParams.mock.lastCall?.[0];
const renderModalFooter = () =>
  render(<ActionFooter isAmountFocused={false} isInModalContext />);
// The wallet holds less than the amount typed
const holdLess = () => {
  mockState.balance = '0.1';
  mockState.tokenInfo.balanceParsed = '0.1';
  mockState.isInsufficientBalance = true;
};
const passCheck = () => {
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
};

it('keeps the action on the button while an approval runs', () => {
  Object.assign(platformEnv, WEB);
  holdLess();
  mockApproval.approving = true;
  const view = renderModalFooter();
  expect(view.getByRole('button', { name: 'Supply' })).toBeTruthy();
  expect(lastWays()).toEqual(
    expect.objectContaining({ enabled: false, need: undefined }),
  );
  expect(view.queryByTestId('earn-ways-row')).toBeNull();
});

it('counts a repay shortfall only within the debt and the verified balance', () => {
  Object.assign(platformEnv, WEB);
  mockState.action = 'repay';
  mockState.isEarnForm = false;
  holdLess();
  const view = renderModalFooter();
  expect(lastWays()).toEqual(
    expect.objectContaining({
      purpose: 'balance',
      need: expect.objectContaining({ amount: '0.9', held: '0.1' }),
    }),
  );
  expect(view.getByRole('button', { name: 'Buy USDC' })).toBeTruthy();
  mockState.amountValue = '3';
  view.rerender(<ActionFooter isAmountFocused={false} isInModalContext />);
  // The ways keep the balance they last served, with nothing to serve
  expect(lastWays()).toEqual(
    expect.objectContaining({ purpose: 'balance', need: undefined }),
  );
  mockState.amountValue = '1';
  mockState.accountId = 'account-b';
  view.rerender(<ActionFooter isAmountFocused={false} isInModalContext />);
  expect(lastWays()?.need).toBeUndefined();
  expect(
    view.getByRole('button', { name: 'Supply' }).hasAttribute('disabled'),
  ).toBe(true);
});

it.each(DESKTOP_DESIGN_PLATFORMS)(
  'hands the button to the ways for a verified Earn supply shortfall on %s',
  (_platform, flags) => {
    Object.assign(platformEnv, flags);
    holdLess();
    mockState.amountValue = '1.000001';
    const view = renderModalFooter();
    // Rounded up to what the balance shows, never short of the real need
    expect(lastWays()?.need).toEqual(
      expect.objectContaining({ amount: '0.9001' }),
    );
    expect(view.getByTestId('earn-ways-row')).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: 'Buy USDC' }));
    expect(mockWaysRun).toHaveBeenCalledTimes(1);
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(mockApprove).not.toHaveBeenCalled();
    mockState.tokenInfo.balanceVerified = false;
    view.rerender(<ActionFooter isAmountFocused={false} isInModalContext />);
    expect(lastWays()?.need).toBeUndefined();
    expect(view.queryByTestId('earn-ways-row')).toBeNull();
    expect(
      view.getByRole('button', { name: 'Supply' }).hasAttribute('disabled'),
    ).toBe(true);
  },
);

// The phone panel's phase off (a rollback): the old native flow
it.each(['supply', 'repay'])(
  'keeps the disabled action button for a %s shortfall on native while the phone panel is off',
  (action) => {
    Object.assign(platformEnv, NATIVE);
    mockState.action = action;
    mockState.isEarnForm = action === 'supply';
    holdLess();
    const view = renderModalFooter();
    expect(lastWays()).toEqual(
      expect.objectContaining({ enabled: false, need: undefined }),
    );
    expect(view.queryByTestId('earn-ways-row')).toBeNull();
    expect(
      view.getByRole('button', { name: 'Supply' }).hasAttribute('disabled'),
    ).toBe(true);
  },
);

// Once the phone panel ships, native gets the same row, large (P483); the
// old supply flow too (PHONE-BUILD-PLAN Phase 1, acceptance 16)
it.each(['supply', 'repay'])(
  'hands the button to the ways for a %s shortfall on native once the phone panel ships',
  (action) => {
    Object.assign(platformEnv, NATIVE);
    mockEarnPhoneSheet = true;
    mockState.action = action;
    mockState.isEarnForm = action === 'supply';
    holdLess();
    const view = renderModalFooter();
    expect(lastWays()).toEqual(
      expect.objectContaining({ enabled: true, purpose: 'balance' }),
    );
    expect(view.getByTestId('earn-ways-row')).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: 'Buy USDC' }));
    expect(mockWaysRun).toHaveBeenCalledTimes(1);
    expect(mockSubmit).not.toHaveBeenCalled();
  },
);

it.each(DESKTOP_DESIGN_PLATFORMS)(
  "counts an external wallet's shortfall from its owner's balance on %s",
  (_platform, flags) => {
    Object.assign(platformEnv, flags);
    // The form's read was for the wallet's owner
    mockState.accountId = 'external--60--0xowner';
    mockState.tokenInfo.accountId = 'external--60--0xowner';
    holdLess();
    const view = renderModalFooter();
    expect(mockExternalParams).toHaveBeenLastCalledWith(
      expect.objectContaining({
        enabled: true,
        accountId: 'external--60--0xowner',
        verifiedBalance: '0.1',
      }),
    );
    expect(lastWays()?.need).toBeUndefined();
    mockExternalBalance = '0.1';
    view.rerender(<ActionFooter isAmountFocused={false} isInModalContext />);
    expect(lastWays()).toEqual(
      expect.objectContaining({
        need: expect.objectContaining({ amount: '0.9' }),
        isCurrent: mockExternalIsCurrent,
        verifyCurrent: mockExternalVerify,
      }),
    );
  },
);

it("reads no external wallet's balance on native", () => {
  Object.assign(platformEnv, NATIVE);
  mockState.accountId = 'external--60--0xowner';
  holdLess();
  const view = renderModalFooter();
  expect(mockExternalParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ enabled: false, accountId: undefined }),
  );
  expect(view.getByRole('button', { name: 'Supply' })).toBeTruthy();
});

it.each(['supply', 'withdraw', 'borrow', 'repay'])(
  'shows the %s fee row on the desktop design once there is a fee, and none on native',
  (action) => {
    Object.assign(platformEnv, WEB);
    mockState.action = action;
    mockResult.estimateFeeResp = { feeFiatValue: '0.5' };
    const view = renderModalFooter();
    expect(view.getByTestId('earn-offer-network-fee')).toBeTruthy();
    view.unmount();
    Object.assign(platformEnv, NATIVE);
    const nativeView = renderModalFooter();
    expect(nativeView.queryByTestId('earn-offer-network-fee')).toBeNull();
    expect(mockFooterExtraContent).toBeUndefined();
  },
);

// QA 048, 055: before an amount the window read "Est. network fee" over a dash
it.each(['supply', 'withdraw', 'borrow', 'repay'])(
  'leaves the %s fee row out of a window while it has nothing to show, and holds its place on a page',
  (action) => {
    Object.assign(platformEnv, WEB);
    mockState.action = action;
    const view = renderModalFooter();
    expect(view.queryByTestId('earn-offer-network-fee')).toBeNull();
    expect(view.queryByTestId('fee-dash')).toBeNull();
    view.unmount();
    const page = render(<ActionFooter isAmountFocused={false} />);
    expect(page.getByTestId('earn-offer-network-fee')).toBeTruthy();
    expect(page.getByTestId('fee-dash')).toBeTruthy();
  },
);

it('shows the fee or a sponsor in the fee row, and no row for an amount that will not be sent', () => {
  Object.assign(platformEnv, WEB);
  mockResult.estimateFeeResp = { feeFiatValue: '0.5' };
  const view = renderModalFooter();
  expect(view.getByTestId('fee-value').textContent).toBe('0.5');
  mockSponsored = true;
  view.rerender(<ActionFooter isAmountFocused={false} isInModalContext />);
  expect(view.getByTestId('fee-value').textContent).toBe('Sponsored');
  // More than the wallet holds: nothing will be sent
  mockSponsored = false;
  mockState.isInsufficientBalance = true;
  view.rerender(<ActionFooter isAmountFocused={false} isInModalContext />);
  expect(view.queryByTestId('fee-value')).toBeNull();
  expect(view.queryByTestId('fee-dash')).toBeNull();
});

it("hands the button to the fee's ways while the fee coin is short", () => {
  Object.assign(platformEnv, WEB);
  passCheck();
  mockResult.estimateFeeResp = { feeFiatValue: '0.5' };
  mockFeeShortfall = {
    isFeeShort: true,
    need: { amount: '0.001', token: { symbol: 'ETH' } },
    refresh: () => undefined,
  };
  const view = renderModalFooter();
  expect(mockFeeShortfallParams).toHaveBeenLastCalledWith(
    expect.objectContaining({
      accountId: 'account-a',
      networkId: 'evm--1',
      feePayerAddress: '0xpayer',
      feeFiatValue: '0.5',
      enabled: true,
    }),
  );
  expect(lastWays()).toEqual(
    expect.objectContaining({ purpose: 'fee', need: mockFeeShortfall.need }),
  );
  expect(view.getByTestId('fee-value').textContent).toBe('Not enough ETH');
  fireEvent.click(view.getByRole('button', { name: 'Buy ETH' }));
  expect(mockWaysRun).toHaveBeenCalledTimes(1);
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('blocks the action while the fee is short and no way covers it', async () => {
  Object.assign(platformEnv, WEB);
  passCheck();
  mockWaysAvailable = false;
  mockFeeShortfall = {
    isFeeShort: true,
    need: { amount: '0.001', token: { symbol: 'ETH' } },
    refresh: () => undefined,
  };
  const view = renderModalFooter();
  const button = view.getByRole('button', { name: 'Supply' });
  expect(button.hasAttribute('disabled')).toBe(true);
  await act(async () => {
    mockFooterOnPress?.();
    await Promise.resolve();
  });
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('does not hand a swap off to the action while the fee is short', async () => {
  Object.assign(platformEnv, WEB);
  passCheck();
  mockWaysAvailable = false;
  mockFeeShortfall = { isFeeShort: true, refresh: () => undefined };
  const onAutoSubmit = jest.fn();
  render(
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      onAutoSubmit={onAutoSubmit}
    />,
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(mockSubmit).not.toHaveBeenCalled();
});

it.each([
  ['supply', '1'],
  ['repay', '1'],
  ['withdraw', undefined],
])(
  'reserves the native coin a native %s spends besides its fee',
  (action, reserved) => {
    Object.assign(platformEnv, WEB);
    mockState.action = action;
    mockState.token.isNative = true;
    renderModalFooter();
    expect(mockFeeShortfallParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ reservedNativeAmount: reserved }),
    );
  },
);

it.each(DESKTOP_DESIGN_PLATFORMS)(
  "shows the network fee in a wide Earn window's supply footer on %s",
  (_platform, flags) => {
    Object.assign(platformEnv, flags);
    mockResult.estimateFeeResp = { feeFiatValue: '0.5' };
    const view = render(
      <EarnFormActionPlacementContext.Provider value={320}>
        <ActionFooter isAmountFocused={false} isInModalContext />
      </EarnFormActionPlacementContext.Provider>,
    );
    expect(view.getByTestId('earn-offer-network-fee')).toBeTruthy();
  },
);

describe.each(PLATFORMS)('on %s', (_platform, flags) => {
  beforeEach(() => {
    Object.assign(platformEnv, flags);
  });

  it.each(['supply', 'withdraw', 'borrow', 'repay'])(
    'does not submit or approve %s when the amount check finishes without a result',
    async (action) => {
      mockState.action = action;
      mockState.isEarnForm = action === 'supply' || action === 'withdraw';
      mockApproval.shouldApprove = true;
      mockResult.checkAmountLoading = false;
      mockResult.checkAmountResult = undefined;
      const view = render(<ActionFooter isAmountFocused={false} />);
      const button = view.getByRole('button');
      expect(button.hasAttribute('disabled')).toBe(true);
      fireEvent.click(button);
      await act(async () => {
        mockFooterOnPress?.();
        await Promise.resolve();
      });
      expect(mockSubmit).not.toHaveBeenCalled();
      expect(mockApprove).not.toHaveBeenCalled();
    },
  );

  it('continues a press after the pending amount check succeeds', async () => {
    const view = render(<ActionFooter isAmountFocused={false} />);
    fireEvent.click(view.getByRole('button'));
    expect(mockSubmit).not.toHaveBeenCalled();
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = true;
    view.rerender(<ActionFooter isAmountFocused={false} />);
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
  });

  it('drops a press when the pending check returns no result', async () => {
    const view = render(<ActionFooter isAmountFocused={false} />);
    fireEvent.click(view.getByRole('button'));
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = undefined;
    view.rerender(<ActionFooter isAmountFocused={false} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(view.getByRole('button').hasAttribute('disabled')).toBe(true);
  });
});

it.each(['amount', 'account', 'change-back'])(
  'cancels a waiting press when its %s changes',
  async (change) => {
    const view = render(<ActionFooter isAmountFocused={false} />);
    fireEvent.click(view.getByRole('button'));
    if (change === 'account') mockState.accountId = 'account-b';
    else mockState.amountValue = '10';
    view.rerender(<ActionFooter isAmountFocused={false} />);
    if (change === 'change-back') {
      mockState.amountValue = '1';
      view.rerender(<ActionFooter isAmountFocused={false} />);
    }
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = true;
    view.rerender(<ActionFooter isAmountFocused={false} />);
    expect(mockSubmit).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole('button'));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
  },
);

it('does not replay an old manual press after the external owner changes away and back', async () => {
  let revision = 1;
  const oldOwner = {
    isCurrent: () => revision === 1,
    verifyCurrent: async () => revision === 1,
  };
  const view = render(
    <ActionFooter isAmountFocused={false} ownerCapability={oldOwner} />,
  );
  fireEvent.click(view.getByRole('button'));
  revision = 2;
  revision = 3;
  const newOwner = {
    isCurrent: () => revision === 3,
    verifyCurrent: async () => revision === 3,
  };
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(
    <ActionFooter isAmountFocused={false} ownerCapability={newOwner} />,
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('cancels a swap handoff when the amount changes, even if it changes back', () => {
  const onAutoSubmit = jest.fn();
  const footer = () => (
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      onAutoSubmit={onAutoSubmit}
    />
  );
  const view = render(footer());
  mockState.amountValue = '2';
  view.rerender(footer());
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  mockState.amountValue = '1';
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(footer());
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('waits for the handoff amount and its validation before submitting once', async () => {
  const onAutoSubmit = jest.fn();
  mockState.amountValue = '';
  const view = render(
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady={false}
      onAutoSubmit={onAutoSubmit}
    />,
  );
  expect(onAutoSubmit).not.toHaveBeenCalled();
  mockState.amountValue = '1';
  mockResult.checkAmountResult = true;
  view.rerender(
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      onAutoSubmit={onAutoSubmit}
    />,
  );
  expect(mockSubmit).not.toHaveBeenCalled();
  expect(onAutoSubmit).not.toHaveBeenCalled();
  mockResult.checkAmountLoading = false;
  view.rerender(
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      onAutoSubmit={onAutoSubmit}
    />,
  );
  await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
});

it('consumes the handoff when its external owner capability expires', () => {
  const onAutoSubmit = jest.fn();
  let current = true;
  const isAutoSubmitCurrent = () => current;
  const footer = () => (
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      isAutoSubmitCurrent={isAutoSubmitCurrent}
      onAutoSubmit={onAutoSubmit}
    />
  );
  const view = render(footer());
  current = false;
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(footer());
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('does not reuse a handoff after switching accounts and switching back', () => {
  const onAutoSubmit = jest.fn();
  const footer = () => (
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      onAutoSubmit={onAutoSubmit}
    />
  );
  const view = render(footer());
  mockState.accountId = 'account-b';
  view.rerender(footer());
  mockState.accountId = 'account-a';
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(footer());
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('does not submit twice when a manual press and a handoff wait for the same check', async () => {
  const onAutoSubmit = jest.fn();
  const footer = () => (
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      onAutoSubmit={onAutoSubmit}
    />
  );
  const view = render(footer());
  fireEvent.click(view.getByRole('button'));
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(footer());
  await waitFor(() => expect(mockSubmit).toHaveBeenCalled());
  expect(mockSubmit).toHaveBeenCalledTimes(1);
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
});

// OK-69465: the Borrow page types its amount on the in-app keypad on native,
// as the Earn forms do
describe('the in-app keypad', () => {
  const renderZone = () =>
    render(
      <div data-testid="keypad-zone">
        {mockKeypadZone?.(<button type="button">Keypad action</button>)}
      </div>,
    );

  it('uses the form default while token precision is unresolved', () => {
    Object.assign(platformEnv, NATIVE);
    const { decimals } = mockState;
    try {
      Object.assign(mockState, { decimals: undefined });
      renderModalFooter();
      renderZone();
      expect(mockKeypadProps?.maxDecimals).toBe(6);
    } finally {
      mockState.decimals = decimals;
    }
  });

  it('types the amount on the keypad in the modal footer on native', () => {
    Object.assign(platformEnv, NATIVE);
    mockState.amountValue = '';
    renderModalFooter();
    expect(mockKeypadZone).toBeDefined();
    const zone = renderZone();
    expect(zone.getByTestId('borrow-keys')).toBeTruthy();
    expect(mockKeypadProps?.value).toBe('');
    mockKeypadProps?.onChange('5');
    expect(mockChangeAmount).toHaveBeenCalledWith('5');
  });

  // OK-69465: down until the amount is tapped, so the rows under it (the
  // health factor) stay in view; the slot holds the button meanwhile
  it('keeps the keys down with the button in the slot until the amount is tapped', () => {
    Object.assign(platformEnv, NATIVE);
    mockState.amountValue = '';
    renderModalFooter();
    const lowered = renderZone();
    expect(
      lowered.getByTestId('keypad-panel').getAttribute('data-keys-lowered'),
    ).toBe('true');
    expect(lowered.getByRole('button', { name: 'Keypad action' })).toBeTruthy();
    expect(lowered.queryByRole('button', { name: '25%' })).toBeNull();
    lowered.unmount();
    mockState.keypadRaised = true;
    renderModalFooter();
    const raised = renderZone();
    expect(
      raised.getByTestId('keypad-panel').getAttribute('data-keys-lowered'),
    ).toBe('false');
    expect(raised.getByRole('button', { name: '25%' })).toBeTruthy();
  });

  it('gives the quick amounts way to the button once there is an amount', () => {
    Object.assign(platformEnv, NATIVE);
    mockState.amountValue = '';
    mockState.keypadRaised = true;
    renderModalFooter();
    const empty = renderZone();
    expect(empty.getByRole('button', { name: '25%' })).toBeTruthy();
    expect(empty.queryByRole('button', { name: 'Keypad action' })).toBeNull();
    empty.unmount();
    mockState.amountValue = '1';
    renderModalFooter();
    const typed = renderZone();
    expect(typed.queryByRole('button', { name: '25%' })).toBeNull();
    expect(typed.getByRole('button', { name: 'Keypad action' })).toBeTruthy();
  });

  it('stops the keys while the form is locked for an approval', () => {
    Object.assign(platformEnv, NATIVE);
    mockApproval.isFormInteractionLocked = true;
    renderModalFooter();
    renderZone();
    expect(mockKeypadProps?.disabled).toBe(true);
  });

  it.each(DESKTOP_DESIGN_PLATFORMS)('keeps no keypad on %s', (_name, flags) => {
    Object.assign(platformEnv, flags);
    renderModalFooter();
    expect(mockKeypadZone).toBeUndefined();
  });
});
