/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import {
  ArbitrumSUSDai,
  ArbitrumUSDC,
} from '@onekeyhq/shared/src/consts/addresses';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { EarnFormCompactContext } from '../components/UniversalStake/EarnFormSummary';

import { createUSDaiFundingPlan } from './planner';
import {
  getUSDaiProgress,
  DEFAULT_USD_AI_ROUTE_LOGOS as mockLogos,
  usdAiScope,
} from './usdAiFundingStore';
import { USDaiUsdcDepositForm } from './USDaiUsdcDepositForm';

let mockActionInline = false;
// What the form answered to the last amount typed
let mockAmountAnswer: boolean | void;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
    formatNumber: String,
  }),
}));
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
    Button: Box,
    Divider: () => null,
    HeightTransition: ({
      children,
      hide,
    }: {
      children?: ReactNode;
      hide?: boolean;
    }) => (hide ? null : <div>{children}</div>),
    Icon: () => null,
    Notice: ({ testID, title }: { testID?: string; title?: string }) => (
      <div data-testid={testID ?? 'notice'}>{title}</div>
    ),
    SizableText: Box,
    Skeleton: () => <div data-testid="skeleton" />,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/components/EarnAlertContent', () => ({
  getEarnAmountPlainText: (text: string) => text,
}));
jest.mock('../components/ProtocolDetails/EarnAmountText', () => ({
  EarnAmountText: ({
    value,
    children,
  }: {
    value?: string;
    children?: ReactNode;
  }) => <span>{value ?? children}</span>,
}));
jest.mock('../hooks/useFitModalHeight', () => ({
  easeModalHeightChanges: jest.fn(),
  getModalRoomToGrow: () => 0,
}));
// The in-app keypad's own suites cover its keys: here, what it types into
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountRejectShake: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad/EarnAmountKeypad', () => ({
  EarnAmountKeypad: ({
    balance,
    maxDecimals,
    tokenSymbol,
    onSelectStage,
  }: {
    balance: string;
    maxDecimals?: number;
    tokenSymbol?: string;
    onSelectStage: (stage: number) => void;
  }) => (
    <button
      type="button"
      data-testid="in-app-keypad"
      onClick={() => onSelectStage(25)}
    >
      {`${balance} ${tokenSymbol ?? ''}, ${maxDecimals ?? ''} decimals`}
    </button>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  // The account's address, then its network
  usePromiseResult: (
    _load: unknown,
    _deps: unknown,
    options?: { initResult?: string },
  ) => ({ result: options ? '0xowner' : undefined }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: false }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: {} }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/ActionBuy',
  () => ({ openFiatCryptoWidget: jest.fn() }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
}));
jest.mock('../../Earn/pages/EarnRouter/earnFormRunning', () => ({
  useReportEarnFormRunning: () => undefined,
}));
jest.mock('../components/EarnFormFooter', () => ({
  useIsEarnActionInline: () => mockActionInline,
  EarnFormFooter: ({
    keypad,
    keypadRaised,
    progress,
    confirmText,
    confirmButtonProps,
  }: {
    keypad?: ReactNode;
    keypadRaised?: boolean;
    progress?: ReactNode;
    confirmText?: string;
    confirmButtonProps: { disabled: boolean };
  }) => (
    <div>
      {progress}
      <button
        type="button"
        disabled={confirmButtonProps.disabled}
        data-testid="submit"
      >
        {confirmText}
      </button>
      {keypadRaised ? keypad : null}
    </div>
  ),
}));
jest.mock('../components/ManagePageV2ReceiveInput', () => ({
  ManagePageV2ReceiveInput: () => null,
}));
jest.mock('../components/ProtocolDetails/EarnSwapRoute', () => ({
  EarnSwapRoute: () => <div data-testid="route" />,
}));
jest.mock('../components/StakeProgress', () => ({
  StakeTaskProgress: ({
    steps,
  }: {
    steps: Array<{ id: string; label: string; status: string }>;
  }) => (
    <div
      data-testid="progress"
      data-steps={steps.map((s) => `${s.label}:${s.status}`).join('|')}
    />
  ),
}));
const mockAmountBoxCarry = jest.fn<void, unknown[]>();
jest.mock('../components/StakingAmountInput', () => ({
  useEarnAmountBoxCarry: (...args: unknown[]) => {
    mockAmountBoxCarry(...args);
  },
  useOnBlurAmountValue: () => () => undefined,
  StakingAmountInput: ({
    value,
    onChange,
    onKeypadFocusChange,
    inAppKeypad,
  }: {
    value: string;
    onChange: (value: string) => boolean | void;
    onKeypadFocusChange?: (focused: boolean) => void;
    inAppKeypad?: boolean;
  }) => (
    <input
      data-testid="amount"
      data-in-app-keypad={inAppKeypad}
      value={value}
      onChange={(e) => {
        mockAmountAnswer = onChange(e.target.value);
      }}
      onFocus={() => onKeypadFocusChange?.(true)}
      onBlur={() => onKeypadFocusChange?.(false)}
    />
  ),
}));
jest.mock('../components/StakingFormWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('../hooks/useHandleSwap', () => ({
  useHandleSwap: () => ({ handleSwap: jest.fn() }),
}));
jest.mock('./USDaiNetworkFees', () => ({
  USDaiStepProgress: ({
    steps,
  }: {
    steps: Array<{ id: string; label: string; status: string }>;
  }) => (
    <div
      data-testid="progress"
      data-steps={steps.map((s) => `${s.label}:${s.status}`).join('|')}
    />
  ),
  USDaiNetworkFees: ({
    needsContinuationApproval,
    resumeFrom,
  }: {
    needsContinuationApproval?: boolean;
    resumeFrom?: string;
  }) => (
    <div
      data-testid="fees"
      data-continuation-approval={String(Boolean(needsContinuationApproval))}
      data-resume-from={resumeFrom ?? ''}
    />
  ),
}));
let mockExecutionOverrides: Record<string, unknown> = {};
let mockQuoteOverrides: Record<string, unknown> = {};
let mockResumeApprovals: Record<string, unknown> | undefined;
let mockCapturedExecutionSuccess: ((result: unknown) => void) | undefined;

jest.mock('./useUSDaiFundingExecution', () => ({
  useUSDaiFundingExecution: ({
    onSuccess,
  }: {
    onSuccess?: (result: unknown) => void;
  }) => {
    mockCapturedExecutionSuccess = onSuccess;
    return {
      progress: { kind: 'new' },
      isRunning: false,
      execute: jest.fn(),
      ...mockExecutionOverrides,
    };
  },
  useUSDaiResumeApprovals: () => mockResumeApprovals,
  useUSDaiTokenMetadata: () => ({ logos: mockLogos, sUSDaiPriceUsd: '1' }),
  useUSDaiUsdcQuote: () => ({
    activeRoute: 'route_a_direct_susdai',
    isQuoting: false,
    hasNoRoute: false,
    needsSwapApproval: false,
    approvals: {},
    ...mockQuoteOverrides,
  }),
}));

const props: ComponentProps<typeof USDaiUsdcDepositForm> = {
  accountId: 'hd-1',
  networkId: 'evm--42161',
  payToken: {
    key: 'usdc',
    networkId: 'evm--42161',
    amount: '10',
    fiatValueUsd: '10',
    priceUsd: '1',
    isDepositToken: false,
    token: {
      $key: 'usdc',
      address: ArbitrumUSDC,
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: 6,
      isNative: false,
    },
  },
  isPaymentIntentCurrent: () => true,
  beforeSwap: jest.fn(),
  validateStakeAmount: jest.fn(),
  isInModalContext: true,
};

// This form kept the system keyboard, which hid its button from the start
// (OK-70031)
describe('the keypad under the amount', () => {
  const initialNative = platformEnv.isNative;
  const keypad = () => screen.queryByTestId('in-app-keypad');
  const amount = () => screen.getByTestId<HTMLInputElement>('amount');
  afterEach(() => {
    platformEnv.isNative = initialNative;
    mockActionInline = false;
    mockAmountAnswer = undefined;
    mockExecutionOverrides = {};
    mockQuoteOverrides = {};
    mockResumeApprovals = undefined;
    mockCapturedExecutionSuccess = undefined;
    mockAmountBoxCarry.mockClear();
  });

  it('keeps Deposit disabled during the first funding read and only offers Retry on failure', () => {
    mockExecutionOverrides = { progress: undefined };
    const view = render(<USDaiUsdcDepositForm {...props} />);
    const submit = () => screen.getByTestId<HTMLButtonElement>('submit');
    expect(submit().textContent).toBe('earn.deposit');
    expect(submit().disabled).toBe(true);
    mockExecutionOverrides = { progress: undefined, fundingReadFailed: true };
    view.rerender(<USDaiUsdcDepositForm {...props} />);
    expect(submit().textContent).toBe('global.retry');
    mockExecutionOverrides = {};
    view.rerender(<USDaiUsdcDepositForm {...props} />);
    expect(submit().textContent).toBe('earn.deposit');
    expect(submit().disabled).toBe(true);
  });

  it('hides swap details for a carried amount beyond USDC precision', () => {
    render(<USDaiUsdcDepositForm {...props} initialAmount="0.0000001" />);
    expect(screen.queryByTestId('route')).toBeNull();
    expect(screen.queryByTestId('fees')).toBeNull();
    expect(screen.queryByTestId('progress')).toBeNull();
  });

  it('shows swap details on Route A without a fake 2-step progress bar, and shows progress on Route C', () => {
    const view = render(<USDaiUsdcDepositForm {...props} />);
    const visibleParts = () =>
      ['route', 'fees', 'progress'].filter((id) => screen.queryByTestId(id));
    expect(visibleParts()).toEqual([]);
    for (const value of ['1', '', '0', '2.5', '0.00']) {
      fireEvent.change(amount(), { target: { value } });
      expect(visibleParts()).toEqual(
        Number(value) > 0 ? ['route', 'fees'] : [],
      );
    }

    mockQuoteOverrides = {
      activeRoute: 'route_c_pyusd_mint',
      isQuoting: true,
      approvals: {},
    };
    view.rerender(<USDaiUsdcDepositForm {...props} />);
    fireEvent.change(amount(), { target: { value: '2.5' } });
    // While Route C quote & allowances are still resolving, withhold unverified 5-step projection so 5 -> 3 never flashes
    expect(visibleParts()).toEqual(['route']);

    // Single or double allowance RPC failure ('unknown') also withholds unverified step counts instead of showing fake 4/5 steps
    for (const unknownApprovals of [
      { pyusd: 'unknown', usdAi: 'satisfied' },
      { pyusd: 'unknown', usdAi: 'unknown' },
    ]) {
      mockQuoteOverrides = {
        activeRoute: 'route_c_pyusd_mint',
        isQuoting: false,
        approvals: unknownApprovals,
      };
      view.rerender(<USDaiUsdcDepositForm {...props} />);
      expect(visibleParts()).toEqual(['route']);
    }

    // Subsequent successful re-query cleanly projects exact 3 steps
    mockQuoteOverrides = {
      activeRoute: 'route_c_pyusd_mint',
      isQuoting: false,
      approvals: { pyusd: 'satisfied', usdAi: 'satisfied' },
    };
    view.rerender(<USDaiUsdcDepositForm {...props} />);
    expect(visibleParts()).toEqual(['route', 'fees', 'progress']);
    expect(screen.getByTestId('progress').dataset.steps).toBe(
      '1. global.swap:current|2. Mint:waiting|3. earn.deposit:waiting',
    );
  });

  it('renders multi-reward fiat values, Approve-and-Swap CTA, localized expired notice and clears input on completion', () => {
    mockQuoteOverrides = {
      activeRoute: 'route_a_direct_susdai',
      activeSwapQuote: { toAmount: '1' },
      needsSwapApproval: true,
      confirmation: {
        rewards: [
          { title: { text: '7.52 USDai' }, description: { text: '($7.51)' } },
          {
            title: { text: '997.965 CHIP' },
            description: { text: '($19.98)' },
          },
        ],
      },
    };
    mockExecutionOverrides = {
      errorCode: 'expired',
    };
    const onSuccess = jest.fn();
    render(
      <USDaiUsdcDepositForm
        {...props}
        initialAmount="1"
        onSuccess={onSuccess}
      />,
    );
    expect(screen.getByText('$27.49')).toBeTruthy();
    expect(screen.getByText('7.52 USDai + 997.965 CHIP')).toBeTruthy();
    expect(screen.getByTestId('submit').textContent).toBe(
      'swap_page.approve_and_swap',
    );
    expect(screen.getByTestId('usdai-usdc-execution-error').textContent).toBe(
      'buy_error_quote_expired__msg',
    );
    expect(amount().value).toBe('1');

    act(() => {
      mockCapturedExecutionSuccess?.({
        route: 'route_a_direct_susdai',
        amount: '1',
        symbol: 'USDC',
        txId: '0x1',
      });
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(amount().value).toBe('');
  });

  it('folds multi-token annual rewards when empty in compact modal mode and renders summed USD hero once an amount is entered (OK-70845)', () => {
    mockQuoteOverrides = {
      activeRoute: 'route_a_direct_susdai',
      activeSwapQuote: { toAmount: '1' },
      confirmation: {
        rewards: [
          { title: { text: '7.52 USDai' }, description: { text: '($7.51)' } },
          {
            title: { text: '997.965 CHIP' },
            description: { text: '($19.98)' },
          },
        ],
      },
    };
    render(
      <EarnFormCompactContext.Provider value>
        <USDaiUsdcDepositForm {...props} />
      </EarnFormCompactContext.Provider>,
    );
    expect(screen.queryByTestId('usdai-annual-rewards')).toBeNull();

    fireEvent.change(amount(), { target: { value: '1' } });
    expect(screen.getByTestId('usdai-annual-rewards')).toBeTruthy();
    expect(screen.getByText('$27.49')).toBeTruthy();
    expect(screen.getByText('7.52 USDai + 997.965 CHIP')).toBeTruthy();
  });

  it('projects 3-step Route C resume progress without fake approvals when allowances are already satisfied (OK-69512)', () => {
    const identity = {
      accountId: 'hd-1',
      networkId: 'evm--42161',
      accountAddress: '0xowner',
      vault: ArbitrumSUSDai.toLowerCase(),
    };
    const plan = createUSDaiFundingPlan({
      ...identity,
      id: 'plan-c',
      route: 'route_c_pyusd_mint',
      amount: '10',
    });
    const swapResume = getUSDaiProgress(identity, [
      {
        scope: usdAiScope(plan, 'swap'),
        funding: {
          status: 'funded',
          txId: '0xswap',
          intentAmount: '10',
          receivedAmount: '9.98',
        },
      },
    ]);
    // While either resume balance or resume allowances are still resolving, withhold unverified progress/fees so 5 -> 3 step jump never flashes
    mockResumeApprovals = { pyusd: 'required', usdAi: 'required' };
    mockExecutionOverrides = {
      progress: swapResume,
      persistedRecord: 'record' in swapResume ? swapResume.record : undefined,
      resumeAmount: undefined,
    };
    const view = render(<USDaiUsdcDepositForm {...props} />);
    expect(screen.queryByTestId('progress')).toBeNull();
    expect(screen.queryByTestId('fees')).toBeNull();

    mockResumeApprovals = undefined;
    mockExecutionOverrides = {
      progress: swapResume,
      persistedRecord: 'record' in swapResume ? swapResume.record : undefined,
      resumeAmount: '8',
    };
    view.rerender(<USDaiUsdcDepositForm {...props} />);
    expect(screen.queryByTestId('progress')).toBeNull();
    expect(screen.queryByTestId('fees')).toBeNull();

    mockResumeApprovals = { pyusd: 'satisfied', usdAi: 'satisfied' };
    view.rerender(<USDaiUsdcDepositForm {...props} />);
    expect(screen.getByTestId('progress').dataset.steps).toBe(
      '1. global.swap:completed|2. Mint:current|3. earn.deposit:waiting',
    );
    expect(screen.getByTestId('fees').dataset).toMatchObject({
      continuationApproval: 'false',
      resumeFrom: 'PYUSD',
    });

    // After Mint is also confirmed and USDai allowance is satisfied, next step points directly to Deposit
    const mintResume = getUSDaiProgress(identity, [
      {
        scope: usdAiScope(plan, 'mint_usdai'),
        funding: {
          status: 'funded',
          txId: '0xmint',
          intentAmount: '9.98',
          receivedAmount: '9.98',
        },
      },
    ]);
    mockExecutionOverrides = {
      progress: mintResume,
      persistedRecord: 'record' in mintResume ? mintResume.record : undefined,
      resumeAmount: '9.98',
    };
    view.rerender(<USDaiUsdcDepositForm {...props} />);
    expect(screen.getByTestId('progress').dataset.steps).toBe(
      '1. global.swap:completed|2. Mint:completed|3. earn.deposit:current',
    );
    expect(screen.getByTestId('fees').dataset).toMatchObject({
      continuationApproval: 'false',
      resumeFrom: 'USDai',
    });

    // Recheck while stake is pending keeps progress and fee stages synchronized without re-adding Approve or Swap/Mint
    const mintScope = usdAiScope(plan, 'mint_usdai');
    const stakeRecheck = getUSDaiProgress(identity, [
      {
        scope: mintScope,
        funding: {
          status: 'funded',
          txId: '0xmint',
          intentAmount: '9.98',
          receivedAmount: '9.98',
        },
      },
      {
        scope: usdAiScope(plan, 'stake'),
        funding: {
          status: 'submitted',
          txId: '0xstake',
          intentAmount: '9.98',
          source: { scope: mintScope, txId: '0xmint' },
        },
      },
    ]);
    mockExecutionOverrides = {
      progress: stakeRecheck,
      persistedRecord:
        'record' in stakeRecheck ? stakeRecheck.record : undefined,
    };
    view.rerender(<USDaiUsdcDepositForm {...props} />);
    expect(screen.getByTestId('progress').dataset.steps).toBe(
      '1. global.swap:completed|2. Mint:completed|3. earn.deposit:current',
    );
    expect(screen.getByTestId('fees').dataset).toMatchObject({
      continuationApproval: 'false',
      resumeFrom: 'USDai',
    });
  });

  it('withholds unconfirmed approval steps and fees across resume and running transitions when allowance is unknown (OK-69512)', () => {
    const visibleParts = () =>
      ['route', 'fees', 'progress'].filter((id) => screen.queryByTestId(id));
    const identity = {
      accountId: 'hd-1',
      networkId: 'evm--42161',
      accountAddress: '0xowner',
      vault: ArbitrumSUSDai.toLowerCase(),
    };
    const plan = createUSDaiFundingPlan({
      ...identity,
      id: 'plan-unknown',
      route: 'route_c_pyusd_mint',
      amount: '10',
    });

    // 1. Fresh Route C order with unknown / unknown entering execution.isRunning -> Swap pending (recheck) -> Swap funded (resume) keeps unverified steps & fees hidden until runner verifies allowances
    const swapSubmittedRecheck = getUSDaiProgress(identity, [
      {
        scope: usdAiScope(plan, 'swap'),
        funding: {
          status: 'submitted',
          txId: '0xswap',
          intentAmount: '10',
        },
      },
    ]);
    mockQuoteOverrides = {
      activeRoute: 'route_c_pyusd_mint',
      isQuoting: false,
      approvals: { pyusd: 'unknown', usdAi: 'unknown' },
    };
    mockExecutionOverrides = {
      isRunning: true,
      persistedRecord: plan,
    };
    const view = render(<USDaiUsdcDepositForm {...props} initialAmount="10" />);
    expect(visibleParts()).toEqual(['route']);

    // Even if swap transitions to submitted (recheck) during execution, never flashes a bogus 4-step projection from USDC input
    mockResumeApprovals = { pyusd: 'required', usdAi: 'satisfied' };
    mockExecutionOverrides = {
      isRunning: true,
      progress: swapSubmittedRecheck,
      persistedRecord:
        'record' in swapSubmittedRecheck
          ? swapSubmittedRecheck.record
          : undefined,
    };
    view.rerender(<USDaiUsdcDepositForm {...props} initialAmount="10" />);
    expect(visibleParts()).toEqual(['route']);

    // 2. Resumed Route C order after Swap with unknown / satisfied hides BOTH steps and fees while idle
    const swapResume = getUSDaiProgress(identity, [
      {
        scope: usdAiScope(plan, 'swap'),
        funding: {
          status: 'funded',
          txId: '0xswap',
          intentAmount: '10',
          receivedAmount: '9.98',
        },
      },
    ]);
    const resumeRecord = 'record' in swapResume ? swapResume.record : undefined;
    mockResumeApprovals = { pyusd: 'unknown', usdAi: 'satisfied' };
    mockExecutionOverrides = {
      isRunning: false,
      progress: swapResume,
      persistedRecord: resumeRecord,
      resumeAmount: '9.98',
    };
    view.rerender(<USDaiUsdcDepositForm {...props} initialAmount="10" />);
    expect(visibleParts()).toEqual(['route']);

    // 3. Clicking submit on that resumed order (isRunning = true while approve_pyusd is still idle) still hides fake 2/4 steps & fees
    mockExecutionOverrides = {
      isRunning: true,
      progress: swapResume,
      persistedRecord: resumeRecord,
      resumeAmount: '9.98',
    };
    view.rerender(<USDaiUsdcDepositForm {...props} initialAmount="10" />);
    expect(visibleParts()).toEqual(['route']);

    // 4. Once runner verifies PYUSD allowance on-chain (e.g. skipped) and starts Mint, verified 3-step progress & Mint·Deposit fees render
    const verifiedRunningRecord = createUSDaiFundingPlan({
      ...identity,
      id: 'plan-unknown',
      route: 'route_c_pyusd_mint',
      amount: '10',
    });
    verifiedRunningRecord.steps[0].status = 'confirmed';
    verifiedRunningRecord.steps[1].status = 'skipped';
    verifiedRunningRecord.steps[2].status = 'signing';
    mockExecutionOverrides = {
      isRunning: true,
      progress: swapResume,
      persistedRecord: verifiedRunningRecord,
      resumeAmount: '9.98',
    };
    view.rerender(<USDaiUsdcDepositForm {...props} initialAmount="10" />);
    expect(visibleParts()).toEqual(['route', 'fees', 'progress']);
    expect(screen.getByTestId('progress').dataset.steps).toBe(
      '1. global.swap:completed|2. Mint:current|3. earn.deposit:waiting',
    );
    expect(screen.getByTestId('fees').dataset).toMatchObject({
      continuationApproval: 'false',
      resumeFrom: 'PYUSD',
    });

    // 5. Fresh Route C order with KNOWN approvals (10 USDC -> 9.98 PYUSD, 9.99 PYUSD allowance) retains 3-step projection across submitted (recheck) -> funded (resume) without 3 -> 4 -> 3 jump
    mockResumeApprovals = { pyusd: 'required', usdAi: 'satisfied' };
    mockQuoteOverrides = {
      activeRoute: 'route_c_pyusd_mint',
      isQuoting: false,
      needsSwapApproval: true,
      approvals: { pyusd: 'satisfied', usdAi: 'satisfied' },
    };
    mockExecutionOverrides = {
      isRunning: false,
      progress: { kind: 'new' },
      persistedRecord: undefined,
    };
    view.rerender(<USDaiUsdcDepositForm {...props} initialAmount="10" />);
    expect(visibleParts()).toEqual(['route', 'fees', 'progress']);

    // Swap submitted (recheck intermediate state while isRunning = true)
    mockQuoteOverrides = {
      activeRoute: 'route_a_direct_susdai',
      isQuoting: false,
      needsSwapApproval: false,
      approvals: {},
    };
    mockExecutionOverrides = {
      isRunning: true,
      progress: swapSubmittedRecheck,
      persistedRecord:
        'record' in swapSubmittedRecheck
          ? swapSubmittedRecheck.record
          : undefined,
      resumeAmount: undefined,
    };
    view.rerender(<USDaiUsdcDepositForm {...props} initialAmount="10" />);
    expect(visibleParts()).toEqual(['route', 'fees', 'progress']);
    expect(screen.getByTestId('progress').dataset.steps).toBe(
      '1. swap_page.approve_and_swap:current|2. Mint:waiting|3. earn.deposit:waiting',
    );
    expect(screen.getByTestId('fees').dataset).toMatchObject({
      continuationApproval: 'false',
      resumeFrom: 'PYUSD',
    });

    // Swap confirmed (resume intermediate state while isRunning = true)
    mockExecutionOverrides = {
      isRunning: true,
      progress: swapResume,
      persistedRecord: resumeRecord,
      resumeAmount: undefined,
    };
    view.rerender(<USDaiUsdcDepositForm {...props} initialAmount="10" />);
    expect(visibleParts()).toEqual(['route', 'fees', 'progress']);
    expect(screen.getByTestId('progress').dataset.steps).toBe(
      '1. swap_page.approve_and_swap:completed|2. Mint:current|3. earn.deposit:waiting',
    );
    expect(screen.getByTestId('fees').dataset).toMatchObject({
      continuationApproval: 'false',
      resumeFrom: 'PYUSD',
    });
  });

  it('invalidates expired execution notices when the user edits the amount, clears input or toggles route (OK-69509)', () => {
    const clearError = jest.fn();
    mockQuoteOverrides = {
      activeRoute: 'route_a_direct_susdai',
      activeSwapQuote: { toAmount: '100' },
    };
    mockExecutionOverrides = {
      errorCode: 'expired',
      errorScope: {
        group: 'g1',
        mode: 'new',
        amount: '100',
        route: 'route_a_direct_susdai',
      },
      clearError,
    };
    render(<USDaiUsdcDepositForm {...props} initialAmount="100" />);
    expect(screen.getByTestId('usdai-usdc-execution-error').textContent).toBe(
      'buy_error_quote_expired__msg',
    );

    // Changing amount from 100 to 10 hides stale error and invokes clearError
    fireEvent.change(amount(), { target: { value: '10' } });
    expect(clearError).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('usdai-usdc-execution-error')).toBeNull();

    // Restoring 100 and toggling route from Direct to Mint also hides stale error
    fireEvent.change(amount(), { target: { value: '100' } });
    expect(screen.getByTestId('usdai-usdc-execution-error')).toBeTruthy();
    fireEvent.click(screen.getByTestId('usdai-usdc-route-toggle'));
    expect(clearError).toHaveBeenCalledTimes(3);
    expect(screen.queryByTestId('usdai-usdc-execution-error')).toBeNull();

    // Clearing input never shows a stale execution error
    fireEvent.change(amount(), { target: { value: '' } });
    expect(screen.queryByTestId('usdai-usdc-execution-error')).toBeNull();
  });

  it('preserves continuation expiry notice when a new Route C deposit transitions into resume after Swap (OK-69509)', () => {
    const identity = {
      accountId: 'hd-1',
      networkId: 'evm--42161',
      accountAddress: '0xowner',
      vault: ArbitrumSUSDai.toLowerCase(),
    };
    const plan = createUSDaiFundingPlan({
      ...identity,
      id: 'plan-transition',
      route: 'route_c_pyusd_mint',
      amount: '10',
    });
    const swapResume = getUSDaiProgress(identity, [
      {
        scope: usdAiScope(plan, 'swap'),
        funding: {
          status: 'funded',
          txId: '0xswap',
          intentAmount: '10',
          receivedAmount: '9.98',
        },
      },
    ]);
    mockResumeApprovals = { pyusd: 'satisfied', usdAi: 'satisfied' };
    mockExecutionOverrides = {
      progress: swapResume,
      persistedRecord: 'record' in swapResume ? swapResume.record : undefined,
      resumeAmount: '9.98',
      errorCode: 'expired',
      errorScope: {
        group: 'g1',
        mode: 'recovery',
        transitionedFromNew: true,
        amount: '10',
        route: 'route_c_pyusd_mint',
      },
    };
    render(<USDaiUsdcDepositForm {...props} initialAmount="10" />);
    expect(screen.getByTestId('usdai-usdc-recovery-notice')).toBeTruthy();
    expect(screen.getByTestId('usdai-usdc-execution-error').textContent).toBe(
      'buy_error_quote_expired__msg',
    );
  });

  it('keeps failed swap recheck errors visible after receipt removal until a new user intent clears them', () => {
    const clearError = jest.fn();
    mockQuoteOverrides = {
      activeRoute: 'route_a_direct_susdai',
      activeSwapQuote: undefined,
    };
    mockExecutionOverrides = {
      progress: { kind: 'new' },
      errorMessage: 'Transaction failed onchain',
      errorScope: {
        group: 'g1',
        mode: 'recovery',
        fromRecheck: true,
        txId: '0xfailedswap',
        amount: '10',
        route: 'route_c_pyusd_mint',
      },
      clearError,
    };
    const { rerender } = render(<USDaiUsdcDepositForm {...props} />);
    expect(screen.queryByTestId('usdai-usdc-recovery-notice')).toBeNull();
    expect(screen.getByTestId('usdai-usdc-execution-error').textContent).toBe(
      'Transaction failed onchain',
    );

    // Entering a new deposit amount dismisses the terminal recheck error
    fireEvent.change(amount(), { target: { value: '5' } });
    expect(clearError).toHaveBeenCalledTimes(1);

    // Parent resetting initialAmount also dismisses the terminal recheck error
    rerender(<USDaiUsdcDepositForm {...props} initialAmount="12" />);
    expect(clearError).toHaveBeenCalledTimes(2);
  });

  it("is the in-app one on native, up from a tap on the amount until it's locked", () => {
    platformEnv.isNative = true;
    const { rerender } = render(<USDaiUsdcDepositForm {...props} />);
    expect(amount().dataset.inAppKeypad).toBe('true');
    expect(keypad()).toBeNull();

    fireEvent.focus(amount());
    expect(keypad()?.textContent).toBe('10 USDC, 6 decimals');
    fireEvent.click(screen.getByTestId('in-app-keypad'));
    expect(amount().value).toBe('2.5');

    rerender(<USDaiUsdcDepositForm {...props} isDisabled />);
    expect(keypad()).toBeNull();
    rerender(<USDaiUsdcDepositForm {...props} />);
    expect(keypad()).not.toBeNull();
    fireEvent.blur(amount());
    expect(keypad()).toBeNull();
  });

  // Unanswered, the keypad moves its caret past a digit the amount never got
  it('hears of an amount the form refuses', () => {
    platformEnv.isNative = true;
    render(<USDaiUsdcDepositForm {...props} />);
    fireEvent.change(amount(), { target: { value: '1.5' } });
    expect(mockAmountAnswer).toBe(true);
    fireEvent.change(amount(), { target: { value: '1.1234567' } });
    expect(mockAmountAnswer).toBe(false);
    expect(amount().value).toBe('1.5');
  });

  it.each([
    { place: 'off native', isNative: false, isInline: false },
    { place: 'where the button stands inline', isNative: true, isInline: true },
  ])('is the system keyboard $place', ({ isNative, isInline }) => {
    platformEnv.isNative = isNative;
    mockActionInline = isInline;
    render(<USDaiUsdcDepositForm {...props} />);
    expect(amount().dataset.inAppKeypad).toBeUndefined();
    fireEvent.focus(amount());
    expect(keypad()).toBeNull();
  });

  it('publishes amount box carry, keeps Route A fold open while rewards load, and shows dash when non-compact projection is unavailable', () => {
    mockQuoteOverrides = {
      activeRoute: 'route_a_direct_susdai',
      activeSwapQuote: { toAmount: '10' },
      isQuoting: false,
      isRewardsQuoting: true,
      confirmation: undefined,
    };
    const view = render(
      <EarnFormCompactContext.Provider value={false}>
        <USDaiUsdcDepositForm {...props} initialAmount="10" />
      </EarnFormCompactContext.Provider>,
    );
    expect(mockAmountBoxCarry).toHaveBeenCalledWith(
      expect.objectContaining({
        tokenSymbol: 'USDC',
        balance: '10',
      }),
    );
    expect(screen.queryAllByTestId('skeleton').length).toBeGreaterThan(0);

    mockQuoteOverrides = {
      activeRoute: 'route_a_direct_susdai',
      activeSwapQuote: undefined,
      isQuoting: false,
      isRewardsQuoting: false,
      hasNoRoute: true,
      confirmation: undefined,
    };
    view.rerender(
      <EarnFormCompactContext.Provider value={false}>
        <USDaiUsdcDepositForm {...props} initialAmount="10" />
      </EarnFormCompactContext.Provider>,
    );
    expect(screen.queryByText('$0.00')).toBeNull();
    expect(screen.getAllByText('–').length).toBeGreaterThan(0);
  });

  it('drops an incompatible >6-decimal initialAmount at mount so editing remains normal (P2-R5-02)', () => {
    const onAmountChange = jest.fn();
    render(
      <USDaiUsdcDepositForm
        {...props}
        initialAmount="0.12345678"
        onAmountChange={onAmountChange}
      />,
    );
    expect(amount().value).toBe('');
    expect(onAmountChange).toHaveBeenCalledWith('');
    fireEvent.change(amount(), { target: { value: '1.25' } });
    expect(amount().value).toBe('1.25');
  });
});
