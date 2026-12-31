/** @jest-environment jsdom */

import { StrictMode } from 'react';
import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { EarnFormPageTouchContext } from '@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise';
import type { IEarnFormPageTouchTarget } from '@onekeyhq/kit/src/components/AmountKeypad/useAmountKeypadRaise';
import { ManagePosition } from '@onekeyhq/kit/src/views/Borrow/components/ManagePosition';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useManagePositionContext } from './ManagePositionContext';

import type { GestureResponderEvent } from 'react-native';

const mockConfirm = jest.fn<
  Promise<boolean>,
  [import('./types').IManagePositionConfirmParams]
>(async () => true);
const mockApprovalParams = jest.fn();
const mockReportRunning = jest.fn<void, [boolean]>();
const mockApprovalState = { approving: false, isFormInteractionLocked: false };
let mockActionInline = false;
const mockResult = {
  checkAmountLoading: true,
  checkAmountResult: undefined as boolean | undefined,
  isCheckAmountMessageError: false,
  transactionConfirmation: undefined as
    | { apyDetail?: { apy?: string } }
    | undefined,
  transactionConfirmationLoading: false,
  isAuthorizationNeeded: false,
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'Supply' }),
}));
jest.mock('react-native', () => ({ Keyboard: { dismiss: jest.fn() } }));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopColorEase',
  () => ({ ANIMATE_ONLY_BG_COLOR: [] }),
);
jest.mock('@onekeyhq/components', () => ({
  SizableText: () => null,
  Stack: () => null,
  XStack: () => null,
  YStack: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: {},
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/useEarnDesktopSurfaces',
  () => ({ useEarnDesktopSurfaces: () => ({}) }),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual<typeof import('@onekeyhq/shared/src/platformEnv')>(
      '@onekeyhq/shared/src/platformEnv',
    ).default,
    isRuntimeBrowser: true,
  },
}));
// The in-app keypad's own suites cover its keys: here, what it types into
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad/EarnAmountKeypad', () => ({
  EarnAmountKeypad: ({
    balance,
    maxDecimals,
    onSelectStage,
  }: {
    balance: string;
    maxDecimals?: number;
    onSelectStage: (stage: number) => void;
  }) => (
    <div data-testid="in-app-keypad">
      {`${balance}, ${maxDecimals ?? ''} decimals`}
      {[25, 100].map((stage) => (
        <button key={stage} type="button" onClick={() => onSelectStage(stage)}>
          {`${stage}%`}
        </button>
      ))}
    </div>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  calcPercentBalance: () => '5',
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
// The footer's phone panel ways are ActionFooter's own tests'
jest.mock('@onekeyhq/kit/src/views/Earn/earnPhoneRollout', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/earnPhoneRollout')
  >('@onekeyhq/kit/src/views/Earn/earnPhoneRollout'),
  useIsEarnPhoneSheet: () => false,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy',
  () => ({
    useEarnDesktopHomeCopy: () => ({ approveAnd: (label: string) => label }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingFormWrapper',
  () => ({
    __esModule: true,
    default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingAmountInput',
  () => ({
    useOnBlurAmountValue: () => jest.fn(),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Staking/components/EarnFormFooter', () => ({
  EarnFormActionPlacementContext: jest
    .requireActual<typeof import('react')>('react')
    .createContext('footer'),
  useEarnFootRowInset: () => '$5',
  useIsEarnActionInline: () => mockActionInline,
  EarnFormFooter: ({
    confirmButtonProps,
    keypad,
    keypadRaised,
  }: {
    confirmButtonProps: { onPress: () => void; disabled?: boolean };
    keypad?: ReactNode;
    keypadRaised?: boolean;
  }) => (
    <>
      <button
        type="button"
        onClick={confirmButtonProps.onPress}
        disabled={confirmButtonProps.disabled}
      >
        Supply
      </button>
      {keypadRaised ? keypad : null}
    </>
  ),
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
      EarnFormSummaryPart: ({ children }: { children?: ReactNode }) => (
        <div>{children}</div>
      ),
    };
  },
);
jest.mock('../UniversalBorrowAction', () => ({
  useUniversalBorrowAction: () => mockResult,
}));
jest.mock('./hooks/useBorrowApproval', () => ({
  useBorrowApproval: (params: unknown) => {
    mockApprovalParams(params);
    return {
      ensureReadyToSubmit: async () => true,
      ...mockApprovalState,
    };
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFormRunning',
  () => ({
    useReportEarnFormRunning: (running: boolean) => mockReportRunning(running),
  }),
);
jest.mock('./hooks/useTokenSelector', () => ({
  useTokenSelector: () => ({
    selectorMode: 'disabled',
    tokenSelectorTriggerProps: {},
  }),
}));
jest.mock('./modules/InfoDisplaySection', () => ({
  InfoDisplaySection: () => null,
}));
jest.mock('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils')
  >('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils'),
  EarnFeeShortReason: () => null,
  EarnWaysFundingValue: () => null,
  EarnWaysRow: () => null,
  useEarnFeeShortReason: () => undefined,
  useEarnFeeShortfall: () => ({ isFeeShort: false, refresh: () => undefined }),
  useEarnWays: () => ({
    visible: false,
    active: false,
    phase: 'idle',
    purpose: 'fee',
    run: () => Promise.resolve(),
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/EstimateNetworkFee/useEarnFeeSponsored',
  () => ({ useEarnFeeSponsored: () => false }),
);
jest.mock('./hooks/useExternalFundsBalance', () => ({
  useExternalFundsBalance: () => ({
    balance: undefined,
    isCurrent: () => true,
    verifyCurrent: async () => true,
  }),
}));
const mockBlurAmount = jest.fn();
jest.mock('./modules/AmountInputSection', () => ({
  AmountInputSection: () => {
    const { state, actions, amountKeypad } = useManagePositionContext();
    return (
      <>
        <input
          aria-label="amount"
          value={state.amountValue}
          onChange={(event) => actions.onChangeAmountValue(event.target.value)}
        />
        <button type="button" onClick={actions.onMax}>
          Max
        </button>
        <button
          type="button"
          onClick={() => actions.onSelectPercentageStage(50)}
        >
          50%
        </button>
        <div
          role="button"
          tabIndex={0}
          onClick={state.tokenSelectorTriggerProps?.onPress}
          onKeyDown={state.tokenSelectorTriggerProps?.onKeyDown}
        >
          Pay with
        </div>
        <button
          type="button"
          onClick={() => {
            const { inputProps } = amountKeypad;
            if (!inputProps) return;
            inputProps.keypad.editor.fieldRef.current = {
              focus: jest.fn(),
              blur: mockBlurAmount,
            };
            inputProps.onKeypadFocusChange(true);
          }}
        >
          Tap the amount
        </button>
      </>
    );
  },
}));

const props = {
  accountId: 'account-a',
  networkId: 'evm--1',
  providerName: 'aave',
  borrowMarketAddress: 'market',
  borrowReserveAddress: 'reserve',
  action: 'supply' as const,
  balance: '10',
  initialAmount: '1',
  autoSubmitAmount: '1',
  autoSubmitKey: 1,
  isEarnForm: true,
  onConfirm: mockConfirm,
};

const initialIsNative = platformEnv.isNative;

beforeEach(() => {
  mockConfirm.mockClear();
  mockApprovalParams.mockClear();
  mockReportRunning.mockClear();
  mockApprovalState.approving = false;
  mockApprovalState.isFormInteractionLocked = false;
  mockActionInline = false;
  mockResult.checkAmountLoading = true;
  mockResult.checkAmountResult = undefined;
  mockResult.transactionConfirmation = undefined;
  mockResult.transactionConfirmationLoading = false;
});

afterEach(() => {
  platformEnv.isNative = initialIsNative;
});

async function supplyWithApy() {
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  mockResult.transactionConfirmation = { apyDetail: { apy: '5' } };
  render(<ManagePosition {...props} autoSubmitKey={undefined} decimals={6} />);
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  return mockConfirm.mock.lastCall?.[0];
}

it("hands the Earn supply's yearly rewards to the done view off native", async () => {
  const request = await supplyWithApy();
  expect(request?.receiptOutcome).toEqual(
    expect.objectContaining({ isEarning: true }),
  );
});

it('hands no receipt outcome to the native done view', async () => {
  platformEnv.isNative = true;
  const request = await supplyWithApy();
  expect(request?.receiptOutcome).toBeUndefined();
});

it('binds approval to the account address supplied by the funding form', () => {
  const ownerCapability = {
    isCurrent: () => true,
    verifyCurrent: async () => true,
  };
  render(
    <ManagePosition
      {...props}
      decimals={6}
      accountAddress="0xowner"
      ownerCapability={ownerCapability}
    />,
  );
  expect(mockApprovalParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ accountAddress: '0xowner', ownerCapability }),
  );
});

it("hands the approval the authorization Morpho's amount check names", () => {
  const renderForm = (
    providerName: string,
    action: 'borrow' | 'withdraw' | 'repay',
  ) => {
    render(
      <ManagePosition
        {...props}
        providerName={providerName}
        action={action}
        decimals={6}
      />,
    );
    return (
      mockApprovalParams.mock.lastCall?.[0] as {
        borrowDelegationApproveTarget?: { allowance: string };
      }
    ).borrowDelegationApproveTarget;
  };
  mockResult.isAuthorizationNeeded = true;
  const needed = {
    accountId: 'account-a',
    networkId: 'evm--1',
    provider: 'morpho-market',
    marketAddress: 'market',
    reserveAddress: 'reserve',
    allowance: '0',
  };
  expect(renderForm('morpho-market', 'withdraw')).toEqual(needed);
  expect(renderForm('morpho-market', 'borrow')).toEqual(needed);
  expect(renderForm('morpho-market', 'repay')).toBeUndefined();
  expect(renderForm('aave', 'withdraw')).toBeUndefined();

  mockResult.isAuthorizationNeeded = false;
  expect(renderForm('morpho-market', 'withdraw')?.allowance).not.toBe('0');
});

it('does not start the direct supply if its owner changes while verification is pending', async () => {
  const verification = Promise.withResolvers<boolean>();
  let revision = 1;
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  const ownerCapability = {
    isCurrent: () => revision === 1,
    verifyCurrent: () => verification.promise,
  };
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      ownerCapability={ownerCapability}
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(mockConfirm).not.toHaveBeenCalled());
  revision = 2;
  revision = 3;
  await act(async () => {
    verification.resolve(true);
    await verification.promise;
  });
  expect(mockConfirm).not.toHaveBeenCalled();
});

it('does not submit an old amount if the input changes during owner verification', async () => {
  const verification = Promise.withResolvers<boolean>();
  const verifyCurrent = jest.fn(() => verification.promise);
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  const ownerCapability = { isCurrent: () => true, verifyCurrent };
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      ownerCapability={ownerCapability}
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(verifyCurrent).toHaveBeenCalled());
  fireEvent.change(screen.getByLabelText('amount'), { target: { value: '2' } });
  await act(async () => {
    verification.resolve(true);
    await verification.promise;
  });
  expect(mockConfirm).not.toHaveBeenCalled();
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('2');
});

it('cancels the captured direct intent when Pay with opens by keyboard during verification', async () => {
  const verification = Promise.withResolvers<boolean>();
  const verifyCurrent = jest.fn(() => verification.promise);
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  const onTokenSelectorPress = jest.fn();
  const ownerCapability = { isCurrent: () => true, verifyCurrent };
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      ownerCapability={ownerCapability}
      onTokenSelectorPress={onTokenSelectorPress}
      payWithTrigger={{
        onKeyDown: () => {
          onTokenSelectorPress();
        },
      }}
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(verifyCurrent).toHaveBeenCalled());
  fireEvent.keyDown(screen.getByText('Pay with'), { key: 'Enter' });
  expect(onTokenSelectorPress).toHaveBeenCalledTimes(1);
  await act(async () => {
    verification.resolve(true);
    await verification.promise;
  });
  expect(mockConfirm).not.toHaveBeenCalled();
});

it('does not clear the input when an earlier owner transaction finishes later', async () => {
  const pending = Promise.withResolvers<boolean>();
  mockConfirm.mockReturnValueOnce(pending.promise);
  let current = true;
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  const ownerCapability = {
    isCurrent: () => current,
    verifyCurrent: async () => current,
  };
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      ownerCapability={ownerCapability}
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  current = false;
  await act(async () => {
    pending.resolve(true);
    await pending.promise;
  });
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('1');
});

it('invalidates a submitted external-wallet intent when the amount changes during preparation', async () => {
  const pending = Promise.withResolvers<boolean>();
  mockConfirm.mockReturnValueOnce(pending.promise);
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      ownerCapability={{
        isCurrent: () => true,
        verifyCurrent: async () => true,
      }}
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  const request = mockConfirm.mock.lastCall?.[0];
  expect(request?.isSubmitCurrent?.()).toBe(true);
  fireEvent.change(screen.getByLabelText('amount'), { target: { value: '2' } });
  expect(request?.isSubmitCurrent?.()).toBe(false);
  await act(async () => {
    pending.resolve(false);
    await pending.promise;
  });
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('2');
});

it('retains the swapped amount after confirmation is handed off', async () => {
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      preserveSubmittedAmount
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  await act(async () => {
    await Promise.resolve();
  });
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('1');
});

// A loan's one-action window keeps the amount while the wallet is open:
// closed without signing, the form is as it was
it.each([
  ['withdraw', true, '1'],
  ['withdraw', false, ''],
  ['repay', true, '1'],
  ['repay', false, ''],
] as const)(
  'a %s form keeping its submitted amount (%s) shows %j once confirmed',
  async (action, preserveSubmittedAmount, shown) => {
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = true;
    render(
      <ManagePosition
        {...props}
        action={action}
        autoSubmitKey={undefined}
        autoSubmitAmount={undefined}
        decimals={6}
        preserveSubmittedAmount={preserveSubmittedAmount}
      />,
    );
    fireEvent.click(screen.getByText('Supply'));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    await expect(mockConfirm.mock.results[0]?.value).resolves.toBe(true);
    await act(async () => {
      await Promise.resolve();
    });
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        shown,
      ),
    );
  },
);

it('clears an ordinary submitted amount after confirmation is handed off', async () => {
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  render(<ManagePosition {...props} autoSubmitKey={undefined} decimals={6} />);
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() =>
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '',
    ),
  );
});

it('applies the handoff after decimals arrive and submits once after validation', async () => {
  const onAutoSubmit = jest.fn();
  const view = render(
    <StrictMode>
      <ManagePosition {...props} onAutoSubmit={onAutoSubmit} />
    </StrictMode>,
  );
  expect(mockConfirm).not.toHaveBeenCalled();
  view.rerender(
    <StrictMode>
      <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />
    </StrictMode>,
  );
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('1');
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(
    <StrictMode>
      <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />
    </StrictMode>,
  );
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  expect(mockConfirm).toHaveBeenCalledWith(
    expect.objectContaining({ amount: '1' }),
  );
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
});

it('keeps an edit made before decimals arrive and cancels the automatic handoff', () => {
  const onAutoSubmit = jest.fn();
  const view = render(
    <ManagePosition {...props} onAutoSubmit={onAutoSubmit} />,
  );
  fireEvent.change(screen.getByLabelText('amount'), { target: { value: '2' } });
  view.rerender(
    <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />,
  );
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('2');
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(
    <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />,
  );
  expect(mockConfirm).not.toHaveBeenCalled();
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
});

it.each([
  ['Max', '10'],
  ['50%', '5'],
])(
  'keeps a %s choice made before decimals arrive and cancels automatic submission',
  (label, expected) => {
    const onAutoSubmit = jest.fn();
    const view = render(
      <ManagePosition {...props} onAutoSubmit={onAutoSubmit} />,
    );
    fireEvent.click(screen.getByText(label));
    view.rerender(
      <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      expected,
    );
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = true;
    view.rerender(
      <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />,
    );
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  },
);

it('cancels automatic submission before opening the payment token picker', () => {
  const onAutoSubmit = jest.fn();
  const onTokenSelectorPress = jest.fn();
  const view = render(
    <ManagePosition
      {...props}
      decimals={6}
      onAutoSubmit={onAutoSubmit}
      onTokenSelectorPress={onTokenSelectorPress}
    />,
  );
  fireEvent.click(screen.getByText('Pay with'));
  expect(onTokenSelectorPress).toHaveBeenCalledTimes(1);
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(
    <ManagePosition
      {...props}
      decimals={6}
      onAutoSubmit={onAutoSubmit}
      onTokenSelectorPress={onTokenSelectorPress}
    />,
  );
  expect(mockConfirm).not.toHaveBeenCalled();
});

it.each(['Enter', ' '])(
  'cancels the handoff before opening Pay with using %s',
  (key) => {
    const onAutoSubmit = jest.fn();
    const onTokenSelectorPress = jest.fn();
    const oldKeyHandler = jest.fn(() => {
      onTokenSelectorPress();
    });
    const view = render(
      <ManagePosition
        {...props}
        decimals={6}
        onAutoSubmit={onAutoSubmit}
        onTokenSelectorPress={onTokenSelectorPress}
        payWithTrigger={{ onKeyDown: oldKeyHandler }}
      />,
    );
    fireEvent.keyDown(screen.getByText('Pay with'), { key });
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    expect(onTokenSelectorPress).toHaveBeenCalledTimes(1);
    expect(onAutoSubmit.mock.invocationCallOrder[0]).toBeLessThan(
      onTokenSelectorPress.mock.invocationCallOrder[0],
    );
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = true;
    view.rerender(
      <ManagePosition
        {...props}
        decimals={6}
        onAutoSubmit={onAutoSubmit}
        onTokenSelectorPress={onTokenSelectorPress}
        payWithTrigger={{ onKeyDown: oldKeyHandler }}
      />,
    );
    expect(mockConfirm).not.toHaveBeenCalled();
  },
);

it.each(['Enter', ' '])(
  'cancels the handoff using the default Pay with %s shortcut',
  (key) => {
    const onAutoSubmit = jest.fn();
    const onTokenSelectorPress = jest.fn();
    render(
      <ManagePosition
        {...props}
        decimals={6}
        onAutoSubmit={onAutoSubmit}
        onTokenSelectorPress={onTokenSelectorPress}
      />,
    );
    fireEvent.keyDown(screen.getByText('Pay with'), { key });
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    expect(onTokenSelectorPress).toHaveBeenCalledTimes(1);
    expect(onAutoSubmit.mock.invocationCallOrder[0]).toBeLessThan(
      onTokenSelectorPress.mock.invocationCallOrder[0],
    );
  },
);

type IApprovalParams = {
  onApprovedSubmit: (accountAddress?: string) => Promise<void>;
  onApprovedTaskSubmit: (accountAddress?: string) => Promise<void>;
};
const lastApprovalParams = () =>
  mockApprovalParams.mock.lastCall?.[0] as IApprovalParams;

describe('the approval request across new data (MANAGE-15)', () => {
  const formProps = { ...props, autoSubmitKey: undefined, decimals: 6 };

  it('keeps one submit while the figures, the price and the handler change', () => {
    const view = render(<ManagePosition {...formProps} price="1" />);
    const submit = lastApprovalParams().onApprovedSubmit;
    mockResult.transactionConfirmationLoading = true;
    view.rerender(<ManagePosition {...formProps} price="1" />);
    mockResult.transactionConfirmation = { apyDetail: { apy: '7' } };
    mockResult.transactionConfirmationLoading = false;
    view.rerender(
      <ManagePosition
        {...formProps}
        price="2"
        onConfirm={jest.fn(async () => true)}
      />,
    );
    expect(lastApprovalParams().onApprovedSubmit).toBe(submit);
    expect(lastApprovalParams().onApprovedTaskSubmit).toBe(submit);
  });

  it("sends the latest handler the latest receipt once the approval's submit runs", async () => {
    const view = render(<ManagePosition {...formProps} price="1" />);
    const submit = lastApprovalParams().onApprovedSubmit;
    const latestConfirm = jest.fn<
      Promise<boolean>,
      [import('./types').IManagePositionConfirmParams]
    >(async () => true);
    mockResult.transactionConfirmation = { apyDetail: { apy: '7' } };
    view.rerender(
      <ManagePosition {...formProps} price="2" onConfirm={latestConfirm} />,
    );
    await act(async () => {
      await submit('0xowner');
    });
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(latestConfirm).toHaveBeenCalledTimes(1);
    const request = latestConfirm.mock.lastCall?.[0];
    expect(request).toEqual(
      expect.objectContaining({ amount: '1', accountAddress: '0xowner' }),
    );
    expect(request?.receiptOutcome?.values?.[0]).toEqual(
      expect.objectContaining({ main: expect.stringContaining('0.07') }),
    );
  });

  it('starts a new request for a new amount', () => {
    render(<ManagePosition {...formProps} />);
    const submit = lastApprovalParams().onApprovedSubmit;
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    expect(lastApprovalParams().onApprovedSubmit).not.toBe(submit);
  });
});

// The Earn window keeps its cards still while a press runs (EARN-09)
describe('the running press reported to the Earn window', () => {
  const formProps = { ...props, autoSubmitKey: undefined, decimals: 6 };

  it('reports a press from the click until the action is handed off', async () => {
    const pending = Promise.withResolvers<boolean>();
    mockConfirm.mockReturnValueOnce(pending.promise);
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = true;
    render(<ManagePosition {...formProps} />);
    expect(mockReportRunning).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByText('Supply'));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockReportRunning).toHaveBeenLastCalledWith(true);
    await act(async () => {
      pending.resolve(true);
      await pending.promise;
    });
    expect(mockReportRunning).toHaveBeenLastCalledWith(false);
  });

  it('reports an approval on its way', () => {
    const view = render(<ManagePosition {...formProps} />);
    expect(mockReportRunning).toHaveBeenLastCalledWith(false);
    mockApprovalState.approving = true;
    view.rerender(<ManagePosition {...formProps} price="2" />);
    expect(mockReportRunning).toHaveBeenLastCalledWith(true);
  });
});

// OK-69465: with the keys up only for the amount, a touch anywhere on the
// page's body (the empty room under the form included) puts them away
const PAGE_TOUCH_TARGET: IEarnFormPageTouchTarget = { current: undefined };

describe('the in-app keypad', () => {
  const formProps = { ...props, autoSubmitKey: undefined, decimals: 6 };
  const touch = (timestamp: number) =>
    ({ nativeEvent: { timestamp } }) as unknown as GestureResponderEvent;
  const amount = () => screen.getByLabelText<HTMLInputElement>('amount');
  const keypad = () => screen.queryByTestId('in-app-keypad');
  const tapAmount = () => fireEvent.click(screen.getByText('Tap the amount'));

  beforeEach(() => {
    platformEnv.isNative = true;
    mockBlurAmount.mockClear();
  });

  it('types the amount in a native window, up from a tap on it', () => {
    render(<ManagePosition {...formProps} />);
    expect(keypad()).toBeNull();
    tapAmount();
    expect(keypad()?.textContent).toContain('10, 6 decimals');
    fireEvent.click(screen.getByText('25%'));
    expect(amount().value).toBe('5');
    // All of it is Max
    fireEvent.click(screen.getByText('100%'));
    expect(amount().value).toBe('10');
  });

  it('uses the form default while token precision is unresolved', () => {
    render(<ManagePosition {...formProps} decimals={undefined} />);
    tapAmount();
    expect(keypad()?.textContent).toContain('6 decimals');
  });

  it('goes down while the form is locked for an approval', () => {
    const view = render(<ManagePosition {...formProps} />);
    tapAmount();
    expect(keypad()).not.toBeNull();
    mockApprovalState.isFormInteractionLocked = true;
    view.rerender(<ManagePosition {...formProps} price="2" />);
    expect(keypad()).toBeNull();
  });

  it.each([
    { place: 'off native', isNative: false, isInline: false },
    { place: 'where the button stands inline', isNative: true, isInline: true },
  ])('is the system keyboard $place', ({ isNative, isInline }) => {
    platformEnv.isNative = isNative;
    mockActionInline = isInline;
    render(<ManagePosition {...formProps} />);
    tapAmount();
    expect(keypad()).toBeNull();
  });

  it('takes the touches the page hands it and puts the raised keys away', () => {
    const target = PAGE_TOUCH_TARGET;
    target.current = undefined;
    render(
      <EarnFormPageTouchContext.Provider value={target}>
        <ManagePosition {...formProps} />
      </EarnFormPageTouchContext.Provider>,
    );
    // Down, the form takes no touches: another form on the page may have its
    // keys up
    expect(target.current).toBeUndefined();

    tapAmount();
    act(() => target.current?.(touch(3)));
    expect(mockBlurAmount).toHaveBeenCalledTimes(1);
  });

  it('gives the touches to the form whose keys are up when the page holds two', () => {
    const target = PAGE_TOUCH_TARGET;
    target.current = undefined;
    render(
      <EarnFormPageTouchContext.Provider value={target}>
        <ManagePosition {...formProps} />
        <ManagePosition {...formProps} action="withdraw" />
      </EarnFormPageTouchContext.Provider>,
    );
    fireEvent.click(screen.getAllByText('Tap the amount')[0]);
    act(() => target.current?.(touch(4)));
    expect(mockBlurAmount).toHaveBeenCalledTimes(1);
  });
});
