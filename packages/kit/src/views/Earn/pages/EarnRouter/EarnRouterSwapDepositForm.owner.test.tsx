/** @jest-environment jsdom */
import {
  type ComponentProps,
  type ReactNode,
  createContext,
  useEffect,
  useState,
} from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnSwapRecovery } from '@onekeyhq/shared/types/earn/funding';
import type { IFetchQuoteResult } from '@onekeyhq/shared/types/swap/types';

const mockGetAddress = jest.fn(async () => '0xowner');
const mockNativeConfig = jest.fn<
  Promise<{ networkId: string; reserveGas: number }>,
  [{ networkId: string }]
>();
type IQuoteRequest = Parameters<
  typeof import('./earnRouterSwap').fetchEarnSwapQuote
>[0];
type IRetainedFunding = ReturnType<
  typeof import('./earnFundingRegistry').useEarnFunding
>;
type IReconcileRequest = Parameters<
  typeof import('./earnRouterSwap').reconcileEarnSwapFunding
>[0];
type IPrepareSwap = typeof import('./earnRouterSwap').prepareEarnSwap;
type IConfirmSwap = typeof import('./earnRouterSwap').confirmEarnSwap;
type IWaitForSwap = typeof import('./earnRouterSwap').waitForEarnSwap;
let mockRetainedFunding: IRetainedFunding;
const mockReleaseReservation = jest.fn(async () => undefined);
const mockMarkFunded = jest.fn(async (deposit: string) => {
  if (mockRetainedFunding && mockRetainedFunding.status === 'submitted') {
    mockRetainedFunding = {
      status: 'funded',
      txId: mockRetainedFunding.txId,
      receivedAmount: deposit,
    };
  }
});
const mockReserveFunding = jest.fn((..._args: unknown[]) => ({
  release: mockReleaseReservation,
  abandon: jest.fn(),
  markUnknown: jest.fn(async () => undefined),
  markSubmitted: jest.fn(async (txId: string) => {
    mockRetainedFunding = { status: 'submitted', txId };
  }),
  markFunded: mockMarkFunded,
}));
const mockRefreshFunding = jest.fn<Promise<IRetainedFunding>, [string]>();
const mockReadSwapCredit = jest.fn<
  Promise<
    | { type: 'credit'; amount: string }
    | { type: 'reverted' }
    | { type: 'noCredit' }
    | undefined
  >,
  [unknown]
>();
const mockReadBalance = jest.fn<Promise<string | undefined>, [unknown]>();
const mockFinishUnquantified = jest.fn<Promise<void>, [unknown]>();
const mockReconcile = jest.fn<Promise<unknown>, [IReconcileRequest]>();
const mockPrepareSwap = jest.fn<
  ReturnType<IPrepareSwap>,
  Parameters<IPrepareSwap>
>();
const mockConfirmSwap = jest.fn<
  ReturnType<IConfirmSwap>,
  Parameters<IConfirmSwap>
>();
const mockWaitForSwap = jest.fn<
  ReturnType<IWaitForSwap>,
  Parameters<IWaitForSwap>
>();
type IDialogShowMockArg = {
  onConfirm?: () => Promise<void>;
  onClose?: () => void;
  renderContent?: {
    props?: {
      adapter?: {
        sendSwapTx: (opts?: Record<string, unknown>) => Promise<void>;
      };
    };
  };
};
const mockShowDialog = jest.fn<unknown, [IDialogShowMockArg]>();
const mockToastMessage = jest.fn<void, [{ title?: string }]>();
const mockRecoverSwapFunding = jest.fn<Promise<unknown>, [string]>();
// This runtime has the confirmation of the swap's claim open
let mockOwnConfirmationOpen = false;
const mockQuote = jest.fn<Promise<IFetchQuoteResult>, [IQuoteRequest]>();
const mockStakeSummary = jest.fn(async (_params: { amount: string }) => ({}));
const mockLendingSummary = jest.fn(
  async ({ marketAddress }: { marketAddress: string }) => ({
    marker: marketAddress,
  }),
);
const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
let mockIsDesktopDesign = true;
// The phone panel's phase (EARN_PHONE_ROLLOUT.earnSheet) and its keyboard
let mockEarnSheetOn = true;
let mockKeyboardShown = false;
let mockActionInline = false;
// What the form answered to the last amount typed
let mockAmountAnswer: boolean | void;
const mockNavigateToConfirm = jest.fn<Promise<void>, [unknown]>();
const mockPersistHistory = jest.fn<Promise<void>, [unknown]>();
let mockWaysPhase: 'idle' | 'funding' | 'added' = 'idle';
// What a whole payment brought, as the ways report it once it landed
let mockWaysLanded: string | undefined;
let mockLandedOrderAmount: string | undefined;
// The ways row's hooks (WAYS-01/02): a short need gets one way, which takes
// the button
type IUseEarnWays = typeof import('../../components/EarnWaysRow').useEarnWays;
type IFeeShortfall = ReturnType<
  typeof import('../../components/EarnWaysRow').useEarnFeeShortfall
>;
const mockRunWays = jest.fn(async () => undefined);
// A whole payment sent before the window closed (12-10)
const mockTransferSent = jest.fn((_params: unknown) => false);
// Buy and Receive both as buttons (12-10): Receive is the second one
let mockWaysSecondary: { key: string; label: string } | undefined;
const mockRunWayByKey = jest.fn(async (_key: string) => undefined);
const mockUseEarnWays = jest.fn(
  (params: Parameters<IUseEarnWays>[0]): ReturnType<IUseEarnWays> => {
    const isShort = Boolean(
      params.enabled !== false && Number(params.need?.amount ?? 0) > 0,
    );
    const way = { key: `${params.purpose}-way`, kind: 'card' as const };
    return {
      need: params.need,
      purpose: params.purpose,
      ways: isShort ? [way] : [],
      picked: isShort ? way : undefined,
      pick: jest.fn(),
      phase: mockWaysPhase,
      locked: false,
      funding: undefined,
      visible: isShort,
      active: isShort,
      button: isShort
        ? {
            label: `get ${params.need?.amount ?? ''}`,
            loading: false,
            disabled: false,
          }
        : undefined,
      run: mockRunWays,
      secondary: isShort ? mockWaysSecondary : undefined,
      runWay: mockRunWayByKey,
      landed: mockWaysLanded,
      landedOrderAmount: mockLandedOrderAmount,
      networkNames: {},
    };
  },
);
let mockFeeShortfall: IFeeShortfall;
const mockUseFeeShortfall = jest.fn(
  (
    _params: Parameters<
      typeof import('../../components/EarnWaysRow').useEarnFeeShortfall
    >[0],
  ) => mockFeeShortfall,
);

jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'en-US',
    // The shortfall line names how much is missing
    formatMessage: (
      { id }: { id: string },
      values?: { short?: string; amount?: string; token?: string },
    ) => {
      if (values?.short) {
        return `${id} ${values.short}`;
      }
      if (
        id === 'provider.min_amount_required' ||
        id === 'provider.max_amount_required'
      ) {
        return `${id} ${values?.amount ?? ''} ${values?.token ?? ''}`;
      }
      if (id === 'swap_max_insufficient_for_network_fees__msg') {
        return `${id} ${values?.token ?? ''} ${values?.amount ?? ''}`;
      }
      return id;
    },
  }),
}));
jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    show: (params: IDialogShowMockArg) => mockShowDialog(params),
  },
  Notice: ({
    testID,
    title,
    action,
  }: {
    testID?: string;
    title?: string;
    action?: { primary: string; onPrimaryPress: () => void };
  }) => (
    <div data-testid={testID ?? 'alert'}>
      <span>{title}</span>
      {action ? (
        <button type="button" onClick={action.onPrimaryPress}>
          {action.primary}
        </button>
      ) : null}
    </div>
  ),
  HeightTransition: ({
    hide,
    skipInitialAnimation = false,
    children,
  }: {
    hide?: boolean;
    skipInitialAnimation?: boolean;
    children?: ReactNode;
  }) =>
    hide ? null : (
      <div data-skips-initial={skipInitialAnimation}>{children}</div>
    ),
  Button: ({
    testID,
    disabled,
    onPress,
    children,
  }: {
    testID?: string;
    disabled?: boolean;
    onPress?: () => void;
    children?: ReactNode;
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
  NumberSizeableText: Box,
  SizableText: Box,
  Stack: Box,
  XStack: Box,
  YStack: Box,
  Toast: { error: jest.fn(), message: mockToastMessage },
  rootNavigationRef: { current: null },
  useDeepCompareEffect: useEffect,
  useIsKeyboardShown: () => mockKeyboardShown,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { getAccountAddressForApi: mockGetAddress },
    serviceNetwork: { getNetwork: async () => ({}) },
    serviceSwap: { fetchSwapNativeTokenConfig: mockNativeConfig },
    serviceStaking: {
      getTransactionConfirmation: mockStakeSummary,
      getBorrowTransactionConfirmation: mockLendingSummary,
      recoverEarnSwapFunding: (scope: string) => mockRecoverSwapFunding(scope),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: <T,>(read: () => Promise<T>, deps: unknown[]) => {
    const [result, setResult] = useState<T>();
    useEffect(() => {
      let current = true;
      void read()
        .then((value) => {
          if (current) setResult(value);
        })
        .catch(() => undefined);
      return () => {
        current = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
    return { result };
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({
    navigationToTxConfirm: (params: unknown) => mockNavigateToConfirm(params),
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { id: 'usd', symbol: '$' } }],
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
}));
jest.mock('@onekeyhq/kit/src/utils/fiatConvert', () => ({
  convertFiat: () => '0',
}));
jest.mock('@onekeyhq/shared/src/utils/numberUtils', () => ({
  __esModule: true,
  ...jest.requireActual<
    typeof import('@onekeyhq/shared/src/utils/numberUtils')
  >('@onekeyhq/shared/src/utils/numberUtils'),
  numberFormat: (value: string) => value,
}));
jest.mock('@onekeyhq/shared/src/utils/tokenRebaseUtils', () =>
  jest.requireActual<
    typeof import('@onekeyhq/shared/src/utils/tokenRebaseUtils')
  >('@onekeyhq/shared/src/utils/tokenRebaseUtils'),
);
jest.mock(
  '../../../Borrow/components/ManagePosition/modules/InfoDisplaySection/EarnLendingSummary',
  () => ({
    EarnLendingSummary: ({
      transactionConfirmation,
    }: {
      transactionConfirmation?: { marker?: string };
    }) => (
      <div data-testid="lending-summary">{transactionConfirmation?.marker}</div>
    ),
  }),
);
jest.mock('../../../Staking/components/EarnFormFooter', () => ({
  EarnFormActionPlacementContext: createContext<
    'footer' | 'inline' | 'fixed' | number
  >('footer'),
  useIsEarnActionInline: () => mockActionInline,
  useEarnFootRowInset: () => (mockActionInline ? '$3.5' : 34),
  EarnFormFooter: ({
    confirmButtonProps,
    confirmText,
    extraContent,
    keypad,
    keypadRaised,
    secondaryAction,
  }: {
    confirmButtonProps: {
      testID: string;
      disabled?: boolean;
      onPress?: () => void;
    };
    confirmText: string;
    extraContent?: ReactNode;
    keypad?: ReactNode;
    keypadRaised?: boolean;
    secondaryAction?: { label: string; onPress: () => void };
  }) => (
    <div>
      {extraContent}
      {secondaryAction ? (
        <button
          type="button"
          data-testid="earn-form-secondary-action"
          onClick={secondaryAction.onPress}
        >
          {secondaryAction.label}
        </button>
      ) : null}
      <button
        type="button"
        data-testid={confirmButtonProps.testID}
        disabled={confirmButtonProps.disabled}
        onClick={confirmButtonProps.onPress}
      >
        {confirmText}
      </button>
      {keypadRaised ? keypad : null}
    </div>
  ),
}));
jest.mock('../../components/EarnWaysRow', () => ({
  ...jest.requireActual<
    typeof import('../../components/EarnWaysRow/earnWays.utils')
  >('../../components/EarnWaysRow/earnWays.utils'),
  useEarnWays: (params: Parameters<IUseEarnWays>[0]) => mockUseEarnWays(params),
  isEarnTransferSent: (params: unknown) => mockTransferSent(params),
  useEarnFeeShortfall: (
    params: Parameters<
      typeof import('../../components/EarnWaysRow').useEarnFeeShortfall
    >[0],
  ) => mockUseFeeShortfall(params),
  useEarnFeeShortReason: () =>
    mockFeeShortfall.isFeeShort ? 'fee-short' : undefined,
  EarnWaysRow: ({ ways }: { ways: ReturnType<IUseEarnWays> }) => (
    <div data-testid="earn-ways-row">{ways.picked?.key}</div>
  ),
  EarnFeeShortReason: Box,
  EarnWaysFundingValue: ({ pb }: { pb?: string }) => (
    <span data-testid="funding-value" data-bottom-inset={pb} />
  ),
  // As the row's own does: the second button runs its way by key
  getEarnWaysSecondaryAction: (state?: ReturnType<IUseEarnWays>) => {
    const secondary = state?.secondary;
    const runWay = state?.runWay;
    return secondary && runWay
      ? {
          label: secondary.label,
          onPress: () => {
            void runWay(secondary.key);
          },
        }
      : undefined;
  },
}));
jest.mock('../../../Staking/components/ProtocolDetails/EarnText', () => ({
  EarnText: () => null,
}));
jest.mock(
  '../../../Staking/components/ProtocolDetails/PendleSharedComponents',
  () => ({ usePendleTransactionDetails: () => [] }),
);
jest.mock('../../../Staking/components/StakeProgress', () => ({
  EStakeProgressStep: { deposit: 2, approve: 1 },
  StakeProgress: () => null,
}));
jest.mock('../../../Staking/components/StakingAmountInput', () => ({
  useEarnAmountBoxCarry: () => null,
  useOnBlurAmountValue: () => () => undefined,
  StakingAmountInput: ({
    value,
    onChange,
    onKeypadFocusChange,
    inAppKeypad,
    balanceProps,
    enableMaxAmount,
    tokenSelectorTriggerProps,
    onSelectPercentageStage,
  }: {
    value: string;
    onChange: (value: string) => boolean | void;
    onKeypadFocusChange?: (focused: boolean) => void;
    inAppKeypad?: boolean;
    balanceProps: { onPress?: () => void };
    enableMaxAmount?: boolean;
    tokenSelectorTriggerProps: { disabled?: boolean; onPress?: () => void };
    onSelectPercentageStage: (n: number) => void;
  }) => (
    <div>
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
      <button
        type="button"
        disabled={tokenSelectorTriggerProps.disabled}
        onClick={tokenSelectorTriggerProps.onPress}
      >
        Pay with
      </button>
      <button
        data-testid="max"
        disabled={!balanceProps.onPress || !enableMaxAmount}
        onClick={balanceProps.onPress}
      >
        Max
      </button>
      <button onClick={() => onSelectPercentageStage(50)}>50%</button>
      <button onClick={() => onSelectPercentageStage(100)}>100%</button>
    </div>
  ),
}));
jest.mock('../../../Staking/components/StakingAmountResultLine', () => ({
  StakingAmountResultLine: ({
    testID,
    value,
  }: {
    testID: string;
    value: string;
  }) => <div data-testid={testID}>{value}</div>,
}));
jest.mock('../../../Staking/components/StakingFormWrapper', () => ({
  __esModule: true,
  default: Box,
}));
jest.mock('../../../Staking/components/UniversalStake/EarnFormSummary', () => ({
  EARN_BUTTON_LOOK_TRANSITION: {},
  EarnFormCompactContext: createContext(false),
  EarnFormOffersInlineContext: createContext(false),
  EarnFormFold: ({
    shows,
    children,
  }: {
    shows: boolean;
    children?: ReactNode;
  }) => (shows ? children : null),
  EarnFormRow: ({
    label,
    value,
    testID,
  }: {
    label: string;
    value?: ReactNode;
    testID?: string;
  }) => (
    <div data-testid={testID}>
      {label}
      {value}
    </div>
  ),
  EarnFormSummary: Box,
  EarnFormSummaryPart: ({
    part,
    children,
  }: {
    part: string;
    children?: ReactNode;
  }) => <div data-testid={`summary-part-${part}`}>{children}</div>,
  buildOutcomeValueFromText: () => undefined,
  buildRewardNoteRows: () => [],
  buildRewardsOutcome: () => ({}),
  buildRowKeys: () => [],
  splitPendleRewardRows: () => ({ detailRows: [] }),
}));
jest.mock(
  '../../../Staking/components/UniversalStake/useEarnRewardTokens',
  () => ({ useEarnRewardTokens: () => [] }),
);
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    swapAnd: (v: string) => v,
    bridgeAnd: (v: string) => v,
    payWith: 'Pay',
    estAnnualRewards: 'Rewards',
    pendleRateRowTitles: [],
  }),
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('./earnFirstFrameCache', () => ({
  readFirstFrame: () => undefined,
  keepFirstFrame: jest.fn(),
  buildEmptyAmountFirstFrameKey: () => '',
  buildSupplyEmptyFirstFrameKey: () => '',
}));
jest.mock('./earnFundingRegistry', () => ({
  useEarnFunding: () => mockRetainedFunding,
  readHeldEarnFunding: () => mockRetainedFunding,
  refreshEarnFunding: (scope: string) => mockRefreshFunding(scope),
  getEarnFunding: () => mockRetainedFunding,
  reserveEarnFunding: (...args: unknown[]) => mockReserveFunding(...args),
  releaseEarnFunding: jest.fn(),
  EarnFundingUnavailableError: jest.requireActual<
    typeof import('./earnFundingRegistry')
  >('./earnFundingRegistry').EarnFundingUnavailableError,
  isEarnFundingActive: () => mockOwnConfirmationOpen,
}));
jest.mock('./earnRouterSwap', () => ({
  EarnSwapError:
    jest.requireActual<typeof import('./earnRouterSwap')>('./earnRouterSwap')
      .EarnSwapError,
  fetchEarnSwapQuote: (params: IQuoteRequest) => mockQuote(params),
  readEarnSwapCredit: (params: unknown) => mockReadSwapCredit(params),
  readEarnSwapBalance: (params: unknown) => mockReadBalance(params),
  finishUnquantifiedEarnSwap: (params: unknown) =>
    mockFinishUnquantified(params),
  reconcileEarnSwapFunding: (params: IReconcileRequest) =>
    mockReconcile(params),
  prepareEarnSwap: (...args: Parameters<IPrepareSwap>) =>
    mockPrepareSwap(...args),
  confirmEarnSwap: (...args: Parameters<IConfirmSwap>) =>
    mockConfirmSwap(...args),
  waitForEarnSwap: (...args: Parameters<IWaitForSwap>) =>
    mockWaitForSwap(...args),
  waitForEarnSwapBalance: (params: unknown) => mockReadBalance(params),
}));
jest.mock('./earnRouterSwapHistory', () => ({
  createEarnSwapRecovery: jest.fn(),
  persistEarnSwapHistory: (params: unknown) => mockPersistHistory(params),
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
jest.mock(
  '@onekeyhq/kit/src/views/Swap/pages/components/SwapReviewDialog',
  () => ({
    SwapReviewDialog: () => null,
  }),
);
const mockDirectSwapSend = jest.fn();
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketDirectSendTx',
  () => ({
    buildMarketGasInfoFeeInfo: jest.fn(() => ({})),
    estimateMarketApproveGasInfos: jest.fn(async () => ({
      gasInfos: [],
      gasFeeFiatValue: '0.1',
    })),
    estimateMarketDirectGasInfos: jest.fn(async () => ({
      gasInfos: [],
      gasFeeFiatValue: '0.1',
      preparedUnsignedTx: { encodedTx: { to: '0xrouter' } },
    })),
    prepareMarketDirectUnsignedTx: jest.fn(async () => ({
      encodedTx: { to: '0xrouter' },
    })),
    sendMarketDirectUnsignedTxs: (...args: unknown[]) =>
      mockDirectSwapSend(...args) as unknown,
  }),
);
jest.mock('@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils', () => ({
  checkSwapLatestBalanceSufficient: jest.fn(async () => ({
    isSufficient: true,
  })),
}));
jest.mock('../../earnPhoneRollout', () => ({
  useIsEarnPhoneSheet: () => !mockIsDesktopDesign && mockEarnSheetOn,
}));
jest.mock('../../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../../hooks/useEarnLayout')>(
    '../../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => mockIsDesktopDesign,
}));

const { EarnRouterSwapDepositForm } = jest.requireActual<
  typeof import('./EarnRouterSwapDepositForm')
>('./EarnRouterSwapDepositForm');

const owner = {
  token: 'owner-a',
  revision: '1',
  isCurrent: () => true,
  verifyCurrent: async () => true,
  subscribe: () => () => undefined,
};
const payToken: ComponentProps<typeof EarnRouterSwapDepositForm>['payToken'] = {
  key: 'pay',
  networkId: 'evm--1',
  amount: '10',
  fiatValueUsd: '10',
  priceUsd: '1',
  isDepositToken: false,
  token: {
    $key: 'pay',
    address: '0xpay',
    symbol: 'PAY',
    name: 'Pay',
    decimals: 18,
    isNative: false,
  },
};
const depositToken = {
  address: `0x${'1'.repeat(40)}`,
  symbol: 'ONE',
  decimals: 18,
  priceUsd: '1',
};
const props: ComponentProps<typeof EarnRouterSwapDepositForm> = {
  accountId: 'external--wc--1',
  networkId: 'evm--1',
  externalOwner: owner,
  requiresExternalOwner: true,
  actionLabel: 'Deposit',
  depositLineLabel: 'You deposit',
  payToken,
  depositToken,
  initialAmount: '1',
  onOpenPayWith: jest.fn(),
  onSwapped: jest.fn(),
};

beforeEach(() => {
  jest.useFakeTimers();
  mockGetAddress.mockReset().mockResolvedValue('0xowner');
  mockQuote.mockReset();
  mockRetainedFunding = undefined;
  mockReserveFunding.mockClear();
  mockRefreshFunding.mockReset().mockResolvedValue(undefined);
  mockReadSwapCredit.mockReset().mockResolvedValue(undefined);
  mockReadBalance.mockReset().mockResolvedValue('10');
  mockFinishUnquantified.mockReset().mockResolvedValue(undefined);
  mockReconcile.mockReset().mockResolvedValue(undefined);
  // A press stops where the swap would be prepared, unless a test goes on
  mockPrepareSwap.mockReset().mockImplementation(() => {
    throw new TypeError('prepareEarnSwap is not set');
  });
  mockConfirmSwap.mockReset();
  mockWaitForSwap.mockReset();
  mockShowDialog.mockClear();
  mockRunWays.mockClear();
  mockNavigateToConfirm.mockReset().mockResolvedValue(undefined);
  mockPersistHistory.mockReset().mockResolvedValue(undefined);
  mockTransferSent.mockReset().mockReturnValue(false);
  mockWaysSecondary = undefined;
  mockRunWayByKey.mockClear();
  mockUseEarnWays.mockClear();
  mockEarnSheetOn = true;
  mockKeyboardShown = false;
  mockActionInline = false;
  mockAmountAnswer = undefined;
  mockWaysPhase = 'idle';
  mockWaysLanded = undefined;
  mockLandedOrderAmount = undefined;
  mockUseFeeShortfall.mockClear();
  mockFeeShortfall = {
    feeShortfall: undefined,
    isFeeShort: false,
    need: undefined,
    refresh: jest.fn(),
  };
  mockRecoverSwapFunding.mockReset().mockResolvedValue(undefined);
  mockOwnConfirmationOpen = false;
  mockReleaseReservation.mockClear();
  mockLendingSummary.mockClear();
  mockStakeSummary.mockClear();
  mockNativeConfig
    .mockReset()
    .mockResolvedValue({ networkId: 'evm--1', reserveGas: 1 });
});
afterEach(() => jest.useRealTimers());

// Quote expiry, the refresh control and funding recovery used to run in
// Electron alone; they run on every platform, native included
describe.each([
  { platform: 'web', isNative: false, isDesktopDesign: true },
  { platform: 'native', isNative: true, isDesktopDesign: false },
])(
  'funding preview and recovery on $platform',
  ({ isNative, isDesktopDesign }) => {
    const initialNative = platformEnv.isNative;
    const summary = {
      kind: 'staking' as const,
      provider: 'Unitas',
      symbol: 'ONE',
      vault: 'vault',
      accountAddress: '0xowner',
    };
    const action = () =>
      screen.getByRole<HTMLButtonElement>('button', { name: 'Deposit' });
    const amountLine = () =>
      screen.getByTestId('earn-router-swap-deposit-amount').textContent;
    beforeEach(() => {
      platformEnv.isNative = isNative;
      mockIsDesktopDesign = isDesktopDesign;
    });
    afterEach(() => {
      platformEnv.isNative = initialNative;
      mockIsDesktopDesign = true;
    });

    it('stops an old deposit press once the payment selection has changed', async () => {
      const funding = Promise.withResolvers<IRetainedFunding>();
      mockRefreshFunding.mockReturnValueOnce(funding.promise);
      mockQuote.mockResolvedValue({ toAmount: '5' } as IFetchQuoteResult);
      let isCurrent = true;
      const isPaymentIntentCurrent = () => isCurrent;
      const openPayWith = jest.fn();
      const form = (isPaymentSelectionBlocked = false) => (
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={{ ...summary, provider: 'spark' }}
          isPaymentIntentCurrent={isPaymentIntentCurrent}
          isPaymentSelectionBlocked={isPaymentSelectionBlocked}
          onOpenPayWith={openPayWith}
        />
      );
      const view = render(form());
      await act(async () => {});
      await act(async () => jest.advanceTimersByTimeAsync(500));
      await act(async () => jest.advanceTimersByTimeAsync(350));
      expect(action().disabled).toBe(false);

      fireEvent.click(action());
      expect(mockRefreshFunding).toHaveBeenCalledTimes(1);
      isCurrent = false;
      await act(async () => funding.resolve(undefined));
      expect(mockReserveFunding).not.toHaveBeenCalled();
      expect(mockQuote).toHaveBeenCalledTimes(1);
      fireEvent.click(action());
      expect(mockRefreshFunding).toHaveBeenCalledTimes(1);

      view.rerender(form(true));
      expect(action().disabled).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Pay with' }));
      expect(openPayWith).toHaveBeenCalledTimes(1);
    });

    it.each([
      [undefined, undefined],
      ['8', '7'],
      ['3.25', '3.25'],
    ])(
      'carries on with a funded swap by its record, bounded by its receipt (receipt amount %s)',
      async (verifiedAmount, expected) => {
        const evidence = verifiedAmount
          ? { type: 'credit' as const, amount: verifiedAmount }
          : undefined;
        mockRetainedFunding = {
          status: 'funded',
          txId: 'old-swap',
          receivedAmount: '7',
        };
        mockRefreshFunding.mockResolvedValue(mockRetainedFunding);
        mockReadSwapCredit.mockResolvedValue(evidence);
        const onSwapped = jest.fn();
        render(
          <EarnRouterSwapDepositForm
            {...props}
            summaryRequest={summary}
            onSwapped={onSwapped}
          />,
        );
        await act(async () => {});
        expect(action().disabled).toBe(false);
        await act(async () => fireEvent.click(action()));
        expect(mockReadSwapCredit).toHaveBeenCalledWith(
          expect.objectContaining({ txId: 'old-swap' }),
        );
        if (!expected) {
          expect(mockReadBalance).not.toHaveBeenCalled();
          expect(onSwapped).not.toHaveBeenCalled();
          expect(mockFinishUnquantified).not.toHaveBeenCalled();
          return;
        }
        expect(mockReadBalance).toHaveBeenCalledTimes(1);
        expect(onSwapped).toHaveBeenCalledTimes(1);
        expect(onSwapped).toHaveBeenCalledWith(
          expect.objectContaining({
            amount: expected,
            fundingTxId: 'old-swap',
          }),
        );
        // No window asks about an amount it cannot prove
        expect(mockShowDialog).not.toHaveBeenCalled();
        expect(mockFinishUnquantified).not.toHaveBeenCalled();
      },
    );

    it('continues the same funded swap after an unavailable balance', async () => {
      mockRetainedFunding = {
        status: 'funded',
        txId: 'old-swap',
        receivedAmount: '7',
      };
      mockRefreshFunding.mockResolvedValue(mockRetainedFunding);
      mockReadSwapCredit.mockResolvedValue({ type: 'credit', amount: '4' });
      mockReadBalance
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce('3');
      const onSwapped = jest.fn();
      const onTransferHold = jest.fn();
      render(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={summary}
          onSwapped={onSwapped}
          onTransferHold={onTransferHold}
        />,
      );
      await act(async () => {});
      await act(async () => fireEvent.click(action()));
      expect(mockReadBalance).toHaveBeenCalledTimes(1);
      expect(onSwapped).not.toHaveBeenCalled();
      expect(action().disabled).toBe(false);
      expect(onTransferHold).toHaveBeenLastCalledWith(payToken);

      await act(async () => fireEvent.click(action()));
      expect(mockReadBalance).toHaveBeenCalledTimes(2);
      expect(onSwapped).toHaveBeenCalledTimes(1);
      expect(onSwapped).toHaveBeenCalledWith(
        expect.objectContaining({ amount: '3', fundingTxId: 'old-swap' }),
      );
      expect(mockFinishUnquantified).not.toHaveBeenCalled();
      expect(mockReserveFunding).not.toHaveBeenCalled();
      expect(mockPrepareSwap).not.toHaveBeenCalled();
      expect(mockConfirmSwap).not.toHaveBeenCalled();
    });

    it.each([
      'refreshEarnFunding',
      'readEarnSwapCredit',
      'readEarnSwapBalance',
      'finishUnquantifiedEarnSwap',
    ])(
      'logs only a sanitized local diagnostic when %s fails during recovery',
      async (step) => {
        mockRetainedFunding = {
          status: 'funded',
          txId: 'old-swap',
          receivedAmount: '7',
        };
        mockRefreshFunding.mockResolvedValue(mockRetainedFunding);
        mockReadSwapCredit.mockResolvedValue({ type: 'credit', amount: '4' });
        mockReadBalance.mockResolvedValue('0');
        const error = Object.assign(new Error('old-swap 0xowner'), {
          code: 'ERR_NETWORK',
          response: { amount: '7' },
        });
        if (step === 'refreshEarnFunding')
          mockRefreshFunding.mockRejectedValue(error);
        if (step === 'readEarnSwapCredit')
          mockReadSwapCredit.mockRejectedValue(error);
        if (step === 'readEarnSwapBalance')
          mockReadBalance.mockRejectedValue(error);
        if (step === 'finishUnquantifiedEarnSwap')
          mockFinishUnquantified.mockRejectedValue(error);
        const emit = jest
          .spyOn(defaultLogger.staking.page, '_emitLog')
          .mockImplementation(() => {});
        try {
          render(
            <EarnRouterSwapDepositForm {...props} summaryRequest={summary} />,
          );
          await act(async () => {});
          await act(async () => fireEvent.click(action()));
          expect(emit).toHaveBeenCalledWith(
            'workflowDiagnostic',
            [
              {
                flow: 'funding',
                step,
                reason: 'recoveryFailed',
                networkId: 'evm--1',
                errorName: 'Error',
                errorCode: 'ERR_NETWORK',
              },
            ],
            [{ type: 'local', level: 'warn' }],
          );
          expect(action().disabled).toBe(false);
          expect(mockReserveFunding).not.toHaveBeenCalled();
        } finally {
          emit.mockRestore();
        }
      },
    );

    it.each(['reverted', 'noCredit'] as const)(
      'lets a funded swap go once its receipt shows %s, whatever its record says',
      async (type) => {
        mockRetainedFunding = {
          status: 'funded',
          txId: 'old-swap',
          receivedAmount: '7',
        };
        mockRefreshFunding.mockResolvedValue(mockRetainedFunding);
        mockReadSwapCredit.mockResolvedValue({ type });
        const onSwapped = jest.fn();
        render(
          <EarnRouterSwapDepositForm
            {...props}
            summaryRequest={summary}
            onSwapped={onSwapped}
          />,
        );
        await act(async () => {});
        await act(async () => fireEvent.click(action()));
        expect(onSwapped).not.toHaveBeenCalled();
        expect(mockShowDialog).not.toHaveBeenCalled();
        expect(mockFinishUnquantified).toHaveBeenCalledWith(
          expect.objectContaining({
            txId: 'old-swap',
            expectedStatus: 'funded',
          }),
        );
      },
    );

    it('lets a funded swap go once its tokens have left the wallet, with no window', async () => {
      mockRetainedFunding = {
        status: 'funded',
        txId: 'old-swap',
        receivedAmount: '7',
      };
      mockRefreshFunding.mockResolvedValue(mockRetainedFunding);
      mockReadSwapCredit.mockResolvedValue({ type: 'credit', amount: '7' });
      mockReadBalance.mockResolvedValue('0');
      const onSwapped = jest.fn();
      render(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={summary}
          onSwapped={onSwapped}
        />,
      );
      await act(async () => {});
      await act(async () => fireEvent.click(action()));
      expect(onSwapped).not.toHaveBeenCalled();
      expect(mockShowDialog).not.toHaveBeenCalled();
      expect(mockFinishUnquantified).toHaveBeenCalledWith(
        expect.objectContaining({
          txId: 'old-swap',
          expectedStatus: 'funded',
        }),
      );
    });

    it('keeps the payment picker available without quoting an unsupported funding path', async () => {
      const openPicker = jest.fn();
      render(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={summary}
          supportsSwapFunding={false}
          depositToken={{ ...depositToken, address: '', isNative: true }}
          onOpenPayWith={openPicker}
        />,
      );
      await act(async () => Promise.resolve());
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      const unavailable = screen.getByTestId<HTMLButtonElement>(
        'earn-router-swap-deposit',
      );
      expect(unavailable.disabled).toBe(true);
      expect(unavailable.textContent).toBe('global.not_available');
      fireEvent.click(unavailable);
      expect(mockQuote).not.toHaveBeenCalled();
      expect(mockReserveFunding).not.toHaveBeenCalled();
      expect(screen.getByTestId('alert').textContent).toBe(
        'global.not_available',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Pay with' }));
      expect(openPicker).toHaveBeenCalledTimes(1);
    });

    it('shows Pending for submitted and unresolved swaps', async () => {
      mockRetainedFunding = { status: 'preparing' };
      const draw = () => (
        <EarnRouterSwapDepositForm
          {...props}
          initialAmount=""
          summaryRequest={summary}
          supportsSwapFunding={false}
        />
      );
      const view = render(draw());
      await act(async () => Promise.resolve());
      expect(screen.queryByTestId('earn-router-funding-notice')).toBeNull();
      mockRetainedFunding = { status: 'unknown' };
      view.rerender(draw());
      expect(screen.getByTestId('earn-router-funding-notice')).toBeTruthy();
      expect(
        screen.queryByTestId('earn-router-funding-unknown-recheck'),
      ).toBeNull();
      mockRetainedFunding = { status: 'submitted', txId: 'tx' };
      view.rerender(draw());
      expect(screen.getByTestId('earn-router-funding-notice').textContent).toBe(
        'global.pending',
      );
      expect(
        screen.getByRole<HTMLButtonElement>('button', {
          name: 'global.refresh',
        }).disabled,
      ).toBe(false);
      mockRetainedFunding = {
        status: 'funded',
        txId: 'tx',
        receivedAmount: '1',
      };
      view.rerender(draw());
      expect(screen.queryByTestId('earn-router-funding-notice')).toBeNull();
      expect(action().disabled).toBe(false);
    });

    // A swap stays blocked if the recheck cannot determine its outcome.
    const sendable = { ...summary, provider: 'spark' };
    const settleQuote = async () => {
      await act(async () => {});
      await act(async () => jest.advanceTimersByTimeAsync(500));
      await act(async () => jest.advanceTimersByTimeAsync(350));
    };

    it('blocks another swap on a claim with no hash, here or after reopening', async () => {
      mockQuote.mockResolvedValue({ toAmount: '5' } as IFetchQuoteResult);
      mockRetainedFunding = { status: 'unknown' };
      mockRefreshFunding.mockImplementation(async () => mockRetainedFunding);
      const draw = () => (
        <EarnRouterSwapDepositForm {...props} summaryRequest={sendable} />
      );
      const view = render(draw());
      await settleQuote();
      expect(screen.getByTestId('earn-router-funding-notice')).toBeTruthy();
      expect(
        screen.queryByTestId('earn-router-funding-unknown-recheck'),
      ).toBeNull();
      expect(action().disabled).toBe(true);
      await act(async () => fireEvent.click(action()));
      expect(mockRecoverSwapFunding).not.toHaveBeenCalled();
      expect(mockReserveFunding).not.toHaveBeenCalled();

      view.unmount();
      render(draw());
      await settleQuote();
      expect(screen.getByTestId('earn-router-funding-notice')).toBeTruthy();
      expect(action().disabled).toBe(true);
    });

    it.each([
      ['found: it is the pending swap it is, and nothing new is sent', true],
      ['not found: recheck without a new swap', false],
    ])(
      'looks a lost swap up by its uuid on opening and at the press (%s)',
      async (_case, isFound) => {
        mockQuote.mockResolvedValue({ toAmount: '5' } as IFetchQuoteResult);
        mockRetainedFunding = {
          status: 'unknown',
          swapTxUuid: 'uuid',
          swapRecovery: {} as IEarnSwapRecovery,
        };
        mockRefreshFunding.mockImplementation(async () => mockRetainedFunding);
        const draw = () => (
          <EarnRouterSwapDepositForm {...props} summaryRequest={sendable} />
        );
        const view = render(draw());
        await settleQuote();
        const lookedUp = mockRecoverSwapFunding.mock.calls.length;
        expect(lookedUp).toBeGreaterThan(0);
        expect(screen.getByTestId('earn-router-funding-notice')).toBeTruthy();
        if (isFound) {
          mockReconcile.mockImplementationOnce(async () => {
            mockRetainedFunding = { status: 'submitted', txId: 'swap' };
          });
        }
        await act(async () =>
          fireEvent.click(
            screen.getByRole('button', { name: 'global.refresh' }),
          ),
        );
        expect(mockReconcile).toHaveBeenCalledTimes(1);
        expect(mockReserveFunding).not.toHaveBeenCalled();
        view.rerender(draw());
        if (isFound) {
          expect(
            screen.getByTestId('earn-router-funding-notice').textContent,
          ).toBe('global.pending');
        }
      },
    );

    it('shows Pending for a swap on its way, or one whose confirmation this window has open', async () => {
      mockQuote.mockResolvedValue({ toAmount: '5' } as IFetchQuoteResult);
      mockRetainedFunding = { status: 'submitted', txId: 'swap' };
      const draw = () => (
        <EarnRouterSwapDepositForm {...props} summaryRequest={sendable} />
      );
      const view = render(draw());
      await settleQuote();
      expect(screen.getByTestId('earn-router-funding-notice')).toBeTruthy();
      // A pending claim remains visible before and after the local confirmation.
      mockRetainedFunding = { status: 'unknown' };
      view.rerender(draw());
      expect(screen.getByTestId('earn-router-funding-notice')).toBeTruthy();
      mockOwnConfirmationOpen = true;
      view.rerender(draw());
      expect(screen.getByTestId('earn-router-funding-notice')).toBeTruthy();
      expect(
        screen.queryByTestId('earn-router-funding-unknown-recheck'),
      ).toBeNull();
    });

    it('asks for a fresh quote when the route lapsed in the wallet', async () => {
      const { EarnSwapError } =
        jest.requireMock<typeof import('./earnRouterSwap')>('./earnRouterSwap');
      const { Toast } = jest.requireMock<{
        Toast: { error: jest.Mock };
      }>('@onekeyhq/components');
      Toast.error.mockClear();
      mockQuote.mockResolvedValue({ toAmount: '5' } as IFetchQuoteResult);
      mockPrepareSwap.mockResolvedValue({
        execution: { swapInfo: {} },
      } as Awaited<ReturnType<IPrepareSwap>>);
      mockConfirmSwap.mockImplementation(async () => {
        throw new EarnSwapError('expired');
      });
      render(
        <EarnRouterSwapDepositForm {...props} summaryRequest={sendable} />,
      );
      await settleQuote();
      expect(action().disabled).toBe(false);
      await act(async () => fireEvent.click(action()));
      await act(async () => jest.advanceTimersByTimeAsync(0));
      expect(Toast.error).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'global.try_again' }),
      );
      expect(
        screen.getByRole('button', { name: 'swap_page.button_refresh_quotes' }),
      ).toBeTruthy();
    });

    // The press sends the payment from the form (12-11): the provider's own
    // check of what will reach it, the swap service's transaction, then the
    // wallet's confirmation. The reservation covers the send until Swap history takes over.
    it.each([false, true])(
      'sends the whole payment across after the provider check (confirmation retry: %s)',
      async (retry) => {
        const quoteResult = {
          protocol: 'swap',
          info: { provider: 'onekey', providerName: 'OneKey' },
          fromTokenInfo: {
            networkId: 'evm--56',
            contractAddress: '0xpay',
            symbol: 'USDT',
            decimals: 18,
            isNative: false,
          },
          toTokenInfo: {
            networkId: 'evm--1',
            contractAddress: '0xdeposit',
            symbol: 'USDC',
            decimals: 6,
            isNative: false,
          },
          fromAmount: '1',
          toAmount: '0.99',
          minToAmount: '0.98',
        } as unknown as IFetchQuoteResult;
        mockQuote.mockResolvedValue(quoteResult);
        mockConfirmSwap.mockImplementation(
          jest.requireActual<typeof import('./earnRouterSwap')>(
            './earnRouterSwap',
          ).confirmEarnSwap,
        );
        const swapInfo = {
          orderId: 'order-1',
          sender: {
            amount: '1',
            token: quoteResult.fromTokenInfo,
            accountInfo: { accountId: 'payer', networkId: 'evm--56' },
          },
          receiver: {
            amount: '0.99',
            token: quoteResult.toTokenInfo,
            accountInfo: { accountId: 'hd-1--0', networkId: 'evm--1' },
          },
          accountAddress: '0xowner',
          receivingAddress: '0xowner',
          swapBuildResData: { result: quoteResult },
        };
        mockPrepareSwap.mockReset().mockResolvedValue({
          buildRes: { result: quoteResult },
          payer: {
            accountId: 'payer',
            networkId: 'evm--56',
            address: '0xowner',
          },
          receiver: {
            accountId: 'hd-1--0',
            networkId: 'evm--1',
            address: '0xowner',
          },
          validUntil: Date.now() + 60_000,
          execution: { encodedTx: { to: '0xrouter' }, swapInfo },
          approvesInfo: [],
        } as unknown as Awaited<ReturnType<IPrepareSwap>>);
        const beforeTransfer = jest.fn().mockResolvedValue(true);
        render(
          <EarnRouterSwapDepositForm
            {...props}
            payNetworkId="evm--56"
            summaryRequest={sendable}
            beforeTransfer={beforeTransfer}
          />,
        );
        await settleQuote();
        const ways = mockUseEarnWays.mock.calls.at(-1)?.[0];
        const way = {
          key: 'bridge:pay',
          kind: 'bridge' as const,
          source: payToken,
          fromAmount: '1',
        };
        mockDirectSwapSend.mockReset();
        if (retry) {
          mockDirectSwapSend.mockImplementationOnce(
            async (sendParams: {
              validateFinalUnsignedTx?: (tx: { uuid: string }) => Promise<void>;
              onBeforeSignAndSend?: () => Promise<void>;
            }) => {
              await sendParams.validateFinalUnsignedTx?.({
                uuid: 'bridge-try-1',
              });
              await sendParams.onBeforeSignAndSend?.();
              throw Object.assign(new Error('User rejected'), {
                code: 803,
                key: 'global.cancel',
              });
            },
          );
        }
        mockDirectSwapSend.mockImplementationOnce(
          async (sendParams: {
            validateFinalUnsignedTx?: (tx: { uuid: string }) => Promise<void>;
            onBeforeSignAndSend?: () => Promise<void>;
          }) => {
            await sendParams.validateFinalUnsignedTx?.({
              uuid: 'bridge-try-2',
            });
            await sendParams.onBeforeSignAndSend?.();
            return [{ signedTx: { txid: '0xbridge', swapInfo } }];
          },
        );
        mockShowDialog.mockImplementationOnce(
          (dialogParams: {
            onClose?: () => void;
            renderContent?: {
              props?: {
                adapter?: {
                  sendSwapTx: (opts?: Record<string, unknown>) => Promise<void>;
                };
              };
            };
          }) => {
            const adapter = dialogParams.renderContent?.props?.adapter;
            void (async () => {
              if (retry) {
                await adapter?.sendSwapTx({});
              }
              await adapter?.sendSwapTx({});
              dialogParams.onClose?.();
            })();
            return { close: async () => dialogParams.onClose?.() };
          },
        );
        const onBroadcast = jest.fn();
        let sent: boolean | undefined;
        await act(async () => {
          sent = await ways?.sendTransfer?.(way, { onBroadcast });
        });
        expect(sent).toBe(true);
        expect(beforeTransfer).toHaveBeenCalledWith('0.98', '0.99');
        expect(mockPrepareSwap).toHaveBeenCalledWith(
          expect.objectContaining({
            amount: '1',
            account: expect.objectContaining({ networkId: 'evm--56' }),
            toAccount: expect.objectContaining({ networkId: 'evm--1' }),
          }),
        );
        expect(mockShowDialog).toHaveBeenCalledTimes(1);
        expect(mockNavigateToConfirm).not.toHaveBeenCalled();
        expect(mockDirectSwapSend).toHaveBeenCalledWith(
          expect.objectContaining({
            buildUnsignedParams: expect.objectContaining({
              isInternalSwap: true,
              encodedTx: { to: '0xrouter' },
              swapInfo,
            }),
          }),
        );
        expect(onBroadcast).toHaveBeenCalledTimes(1);
        expect(mockPersistHistory).toHaveBeenCalledTimes(1);
        expect(mockPersistHistory).toHaveBeenCalledWith(
          expect.objectContaining({ txId: '0xbridge', swapInfo }),
        );
        expect(mockReserveFunding).toHaveBeenCalledWith(
          expect.stringContaining('standalone'),
          { amount: '1' },
        );
        expect(mockConfirmSwap).toHaveBeenCalledTimes(1);
      },
    );

    it('lets a whole payment go on a preview run out, as its send asks for its own quote (12-11)', async () => {
      mockQuote.mockResolvedValue({ toAmount: '0.99' } as IFetchQuoteResult);
      render(
        <EarnRouterSwapDepositForm
          {...props}
          payNetworkId="evm--56"
          summaryRequest={sendable}
        />,
      );
      await settleQuote();
      const label = action().textContent;
      expect(action().disabled).toBe(false);
      // Its preview is past its 15 s: a swap's press asks for a fresh one
      // first, the payment across does not
      await act(async () => {
        jest.advanceTimersByTime(15_001);
      });
      expect(
        screen.queryByRole('button', {
          name: 'swap_page.button_refresh_quotes',
        }),
      ).toBeNull();
      expect(action().textContent).toBe(label);
      expect(action().disabled).toBe(false);
      mockRunWays.mockClear();
      await act(async () => fireEvent.click(action()));
      expect(mockRunWays).toHaveBeenCalledTimes(1);
    });

    it('sends nothing where the provider turns the amount down, or the wallet is closed on it', async () => {
      const quoteResult = {
        protocol: 'swap',
        info: { provider: 'onekey', providerName: 'OneKey' },
        fromTokenInfo: {
          networkId: 'evm--56',
          contractAddress: '0xpay',
          symbol: 'USDT',
          decimals: 18,
          isNative: false,
        },
        toTokenInfo: {
          networkId: 'evm--1',
          contractAddress: '0xdeposit',
          symbol: 'USDC',
          decimals: 6,
          isNative: false,
        },
        fromAmount: '1',
        toAmount: '0.99',
      } as unknown as IFetchQuoteResult;
      mockQuote.mockResolvedValue(quoteResult);
      mockPrepareSwap.mockReset().mockResolvedValue({
        buildRes: { result: quoteResult },
        payer: {
          accountId: 'payer',
          networkId: 'evm--56',
          address: '0xowner',
        },
        receiver: {
          accountId: 'hd-1--0',
          networkId: 'evm--1',
          address: '0xowner',
        },
        validUntil: Date.now() + 60_000,
        execution: {
          encodedTx: { to: '0xrouter' },
          swapInfo: {
            sender: {
              amount: '1',
              token: quoteResult.fromTokenInfo,
              accountInfo: { accountId: 'payer', networkId: 'evm--56' },
            },
            receiver: {
              amount: '0.99',
              token: quoteResult.toTokenInfo,
              accountInfo: { accountId: 'hd-1--0', networkId: 'evm--1' },
            },
            accountAddress: '0xowner',
            receivingAddress: '0xowner',
            swapBuildResData: { result: quoteResult },
          },
        },
        approvesInfo: [],
      } as unknown as Awaited<ReturnType<IPrepareSwap>>);
      const beforeTransfer = jest.fn().mockResolvedValue(false);
      render(
        <EarnRouterSwapDepositForm
          {...props}
          payNetworkId="evm--56"
          summaryRequest={sendable}
          beforeTransfer={beforeTransfer}
        />,
      );
      await settleQuote();
      const ways = mockUseEarnWays.mock.calls.at(-1)?.[0];
      const way = {
        key: 'bridge:pay',
        kind: 'bridge' as const,
        source: payToken,
        fromAmount: '1',
      };
      const onBroadcast = jest.fn();
      let sent: boolean | undefined;
      await act(async () => {
        sent = await ways?.sendTransfer?.(way, { onBroadcast });
      });
      expect(sent).toBe(false);
      expect(mockPrepareSwap).not.toHaveBeenCalled();
      expect(mockNavigateToConfirm).not.toHaveBeenCalled();

      mockConfirmSwap.mockImplementation(
        jest.requireActual<typeof import('./earnRouterSwap')>(
          './earnRouterSwap',
        ).confirmEarnSwap,
      );
      beforeTransfer.mockResolvedValue(true);
      mockShowDialog.mockImplementationOnce(
        (dialogParams: { onClose?: () => void }) => {
          void Promise.resolve().then(() => dialogParams.onClose?.());
          return { close: async () => dialogParams.onClose?.() };
        },
      );
      await act(async () => {
        sent = await ways?.sendTransfer?.(way, { onBroadcast });
      });
      expect(sent).toBe(false);
      expect(onBroadcast).not.toHaveBeenCalled();
      expect(mockPersistHistory).not.toHaveBeenCalled();
    });

    // Where the protocol runs the deposit itself (Unitas) no combined order
    // can follow a swap on its own network either: the swap is a step of its
    // own from the ways, as a bridge is, and Pay with stays a picker (12-10)
    it('runs a swap for a protocol that deposits itself in two steps, the picker kept', async () => {
      mockQuote.mockResolvedValue({ toAmount: '0.99' } as IFetchQuoteResult);
      const openPicker = jest.fn();
      render(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={sendable}
          supportsSwapFunding={false}
          onOpenPayWith={openPicker}
        />,
      );
      await settleQuote();
      const button = action();
      expect(button.disabled).toBe(false);
      expect(screen.queryByText('global.not_available')).toBeNull();
      const ways = mockUseEarnWays.mock.calls.at(-1)?.[0];
      expect(ways?.transfer).toEqual({ source: payToken, fromAmount: '1' });
      // A swap on the deposit's own network, quoted for its line
      expect(mockQuote.mock.calls.at(-1)?.[0]).toMatchObject({
        amount: '1',
        fromToken: { networkId: 'evm--1' },
        toToken: { networkId: 'evm--1' },
      });
      fireEvent.click(button);
      expect(mockRunWays).toHaveBeenCalledTimes(1);
      expect(mockReserveFunding).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Pay with' }));
      expect(openPicker).toHaveBeenCalledTimes(1);
    });

    it.each([undefined, 'evm--56'])(
      'drops an in-flight standalone quote when its payer becomes scaled on %s (OK-69814)',
      async (payNetworkId) => {
        mockQuote.mockResolvedValue({ toAmount: '0.99' } as IFetchQuoteResult);
        const draw = (balanceMultiplier?: string) => (
          <EarnRouterSwapDepositForm
            {...props}
            payNetworkId={payNetworkId}
            payToken={{
              ...payToken,
              token: { ...payToken.token, balanceMultiplier },
            }}
            summaryRequest={sendable}
            supportsSwapFunding={false}
          />
        );
        const view = render(draw());
        await settleQuote();
        const ways = mockUseEarnWays.mock.calls.at(-1)?.[0];
        const delayed = Promise.withResolvers<IFetchQuoteResult>();
        mockQuote.mockClear().mockReturnValueOnce(delayed.promise);
        const onBroadcast = jest.fn();
        const pending = ways?.sendTransfer?.(
          {
            key: 'swap:pay',
            kind: payNetworkId ? 'bridge' : 'swap',
            source: payToken,
            fromAmount: '1',
          },
          { onBroadcast },
        );
        await act(async () => {
          await Promise.resolve();
        });
        expect(mockQuote).toHaveBeenCalledTimes(1);
        view.rerender(draw('1.5'));
        await act(async () => {
          delayed.resolve({ toAmount: '0.99' } as IFetchQuoteResult);
          await pending;
        });
        expect(mockPrepareSwap).not.toHaveBeenCalled();
        expect(mockNavigateToConfirm).not.toHaveBeenCalled();
        expect(onBroadcast).not.toHaveBeenCalled();
      },
    );

    // No combined order across networks (#312): the bridge is a step of
    // its own, run from the ways, then the offer's own form deposits
    // (PHONE-BUILD-PLAN Phase 1, the two-step table). Pay with's token pays
    // the whole amount (12-10): all of it goes across, quoted for its line
    it('runs a cross-chain deposit in two steps, the whole amount across first, while keeping a historical bridge recoverable', async () => {
      mockQuote.mockResolvedValue({ toAmount: '0.99' } as IFetchQuoteResult);
      const draw = () => (
        <EarnRouterSwapDepositForm
          {...props}
          payNetworkId="evm--56"
          summaryRequest={sendable}
        />
      );
      const view = render(draw());
      await settleQuote();
      const button = screen.getByTestId<HTMLButtonElement>(
        'earn-router-swap-deposit',
      );
      // The press names both steps and runs the payment across from the
      // ways, once what lands is quoted
      expect(button.textContent).toBe('Deposit');
      expect(button.disabled).toBe(false);
      expect(amountLine()).toContain('0.99');
      const ways = mockUseEarnWays.mock.calls.at(-1)?.[0];
      expect(ways?.purpose).toBe('balance');
      expect(ways?.need).toMatchObject({
        networkId: 'evm--1',
        accountId: props.accountId,
        amount: '1',
        token: { symbol: 'ONE', address: depositToken.address },
      });
      expect(ways?.sources).toEqual([payToken]);
      expect(ways?.transfer).toEqual({ source: payToken, fromAmount: '1' });
      // The bridge's own quote, to the deposit's account on its network
      expect(mockQuote.mock.calls.at(-1)?.[0]).toMatchObject({
        amount: '1',
        fromToken: { networkId: 'evm--56' },
        toToken: { networkId: 'evm--1' },
        toAccount: { networkId: 'evm--1' },
      });
      // Nothing says the route is missing, and there is no way to pick
      expect(screen.queryByTestId('alert')).toBeNull();
      expect(screen.queryByTestId('earn-ways-row')).toBeNull();
      fireEvent.click(button);
      expect(mockRunWays).toHaveBeenCalledTimes(1);
      expect(mockReserveFunding).not.toHaveBeenCalled();

      mockRetainedFunding = { status: 'submitted', txId: 'bridge' };
      view.rerender(draw());
      expect(button.textContent).toBe('global.refresh');
      expect(button.disabled).toBe(false);
      mockRetainedFunding = {
        status: 'funded',
        txId: 'bridge',
        receivedAmount: '1',
      };
      view.rerender(draw());
      expect(button.textContent).toBe('global.refresh');
      expect(button.disabled).toBe(false);
    });

    it('waits for what lands to be quoted before the payment goes', async () => {
      const quote = Promise.withResolvers<IFetchQuoteResult>();
      mockQuote.mockReturnValue(quote.promise);
      render(
        <EarnRouterSwapDepositForm
          {...props}
          payNetworkId="evm--56"
          summaryRequest={sendable}
        />,
      );
      await settleQuote();
      expect(action().disabled).toBe(true);
      fireEvent.click(action());
      expect(mockRunWays).not.toHaveBeenCalled();
      await act(async () =>
        quote.resolve({ toAmount: '0.99' } as IFetchQuoteResult),
      );
      await settleQuote();
      expect(action().disabled).toBe(false);
    });

    it('stays on a whole payment sent before the window closed, though what pays went short by it (12-10)', async () => {
      mockQuote.mockResolvedValue({ toAmount: '0.99' } as IFetchQuoteResult);
      const spent = { ...payToken, amount: '0.2' };
      const draw = () => (
        <EarnRouterSwapDepositForm
          {...props}
          payToken={spent}
          payNetworkId="evm--56"
          fundingAssetGuard={{ available: false, isCurrent: () => false }}
          summaryRequest={sendable}
        />
      );
      // Not sent: short, so Pay with's token comes in first on its network
      const view = render(draw());
      await settleQuote();
      expect(mockUseEarnWays.mock.calls.at(-1)?.[0].transfer).toBeUndefined();
      expect(mockUseEarnWays.mock.calls.at(-1)?.[0].enabled).toBe(false);
      // Sent from here before: the payment stays, its order to take up
      mockTransferSent.mockReturnValue(true);
      view.rerender(draw());
      await settleQuote();
      expect(mockUseEarnWays.mock.calls.at(-1)?.[0].enabled).toBe(true);
      expect(action().disabled).toBe(true);
      expect(mockUseEarnWays.mock.calls.at(-1)?.[0].transfer).toEqual({
        source: spent,
        fromAmount: '1',
      });
      expect(mockTransferSent).toHaveBeenLastCalledWith({
        need: expect.objectContaining({
          networkId: 'evm--1',
          accountId: props.accountId,
        }),
        source: spent,
        fromAmount: '1',
      });
    });

    it("pays the whole amount across even where the offer's network holds it (12-10)", async () => {
      mockQuote.mockResolvedValue({ toAmount: '0.99' } as IFetchQuoteResult);
      const onBridgeLanded = jest.fn();
      const landed = {
        ...payToken,
        key: 'landed',
        isDepositToken: true,
        amount: '0',
      };
      const draw = (amount: string, initialAmount = '') => (
        <EarnRouterSwapDepositForm
          {...props}
          initialAmount={initialAmount}
          payNetworkId="evm--56"
          payTokens={[payToken, { ...landed, amount }]}
          summaryRequest={sendable}
          onBridgeLanded={onBridgeLanded}
        />
      );
      const view = render(draw('0'));
      await settleQuote();
      // No amount yet (P410): the action, off
      expect(action().disabled).toBe(true);
      view.unmount();

      // The offer's network holds more than the amount: Pay with's pick
      // pays anyway, all of it
      render(draw('5', '1'));
      await settleQuote();
      expect(mockUseEarnWays.mock.calls.at(-1)?.[0].need).toMatchObject({
        amount: '1',
        held: '5',
      });
      expect(action().disabled).toBe(false);
      fireEvent.click(action());
      expect(mockRunWays).toHaveBeenCalledTimes(1);
      expect(onBridgeLanded).not.toHaveBeenCalled();
    });

    it.each([
      { landed: '0.98', handed: '0.98', title: 'what landed' },
      { landed: '3', handed: '1', title: 'no more than was sent' },
    ])(
      'hands over to the offer network with $title, once',
      async ({ landed, handed }) => {
        mockQuote.mockResolvedValue({ toAmount: '0.99' } as IFetchQuoteResult);
        const onBridgeLanded = jest.fn();
        const draw = (amount: string) => (
          <EarnRouterSwapDepositForm
            {...props}
            payNetworkId="evm--56"
            payTokens={[
              payToken,
              { ...payToken, key: 'landed', isDepositToken: true, amount },
            ]}
            summaryRequest={sendable}
            onBridgeLanded={onBridgeLanded}
          />
        );
        const view = render(draw('0'));
        await settleQuote();
        // It landed: the ways say so with what came, then Pay with takes it
        mockWaysPhase = 'added';
        mockWaysLanded = landed;
        view.rerender(draw(landed));
        expect(onBridgeLanded).not.toHaveBeenCalled();
        mockWaysPhase = 'idle';
        view.rerender(draw(landed));
        expect(onBridgeLanded).toHaveBeenCalledTimes(1);
        expect(onBridgeLanded).toHaveBeenCalledWith(handed);
        view.rerender(draw(landed));
        expect(onBridgeLanded).toHaveBeenCalledTimes(1);
      },
    );

    it('can look up a pending bridge without allowing a new transfer when the asset is unavailable', async () => {
      mockQuote.mockResolvedValue({ toAmount: '0.99' } as IFetchQuoteResult);
      render(
        <EarnRouterSwapDepositForm
          {...props}
          payNetworkId="evm--56"
          summaryRequest={sendable}
          fundingAssetGuard={{ available: false, isCurrent: () => false }}
        />,
      );
      await settleQuote();
      const ways = mockUseEarnWays.mock.calls.at(-1)?.[0];
      expect(ways?.enabled).toBe(true);
      expect(ways?.need).toMatchObject({ networkId: 'evm--1' });
      expect(action().disabled).toBe(true);
      fireEvent.click(action());
      expect(mockRunWays).not.toHaveBeenCalled();
    });

    it('holds what pays while the payment is out, then lets it go (12-10)', async () => {
      mockQuote.mockResolvedValue({ toAmount: '0.99' } as IFetchQuoteResult);
      const onTransferHold = jest.fn();
      let eligible = true;
      const draw = () => (
        <EarnRouterSwapDepositForm
          {...props}
          payNetworkId="evm--56"
          summaryRequest={sendable}
          onTransferHold={onTransferHold}
          fundingAssetGuard={{ available: eligible, isCurrent: () => eligible }}
        />
      );
      const view = render(draw());
      await settleQuote();
      expect(onTransferHold).toHaveBeenLastCalledWith(undefined);
      // Sent: Pay with keeps this token, whatever its balance now
      mockWaysPhase = 'funding';
      view.rerender(draw());
      expect(onTransferHold).toHaveBeenLastCalledWith(payToken);
      const held = onTransferHold.mock.calls.length;
      eligible = false;
      view.rerender(draw());
      expect(mockUseEarnWays.mock.calls.at(-1)?.[0].enabled).toBe(true);
      mockWaysPhase = 'added';
      view.rerender(draw());
      expect(onTransferHold).toHaveBeenCalledTimes(held);
      mockWaysPhase = 'idle';
      view.rerender(draw());
      expect(onTransferHold).toHaveBeenLastCalledWith(undefined);
      expect(action().disabled).toBe(true);
    });

    it.each([
      {
        output: 'native coin',
        networkId: 'evm--1',
        isNativeOutput: true,
        balanceMultiplier: undefined,
      },
      {
        output: 'scaled token',
        networkId: 'evm--1',
        isNativeOutput: false,
        balanceMultiplier: '1.5',
      },
    ])(
      'blocks a swap into a $output before quoting while keeping its record recoverable',
      async ({ networkId, isNativeOutput, balanceMultiplier }) => {
        const draw = () => (
          <EarnRouterSwapDepositForm
            {...props}
            networkId={networkId}
            depositToken={{
              ...depositToken,
              address: isNativeOutput ? '' : depositToken.address,
              isNative: isNativeOutput,
              balanceMultiplier,
            }}
            summaryRequest={summary}
          />
        );
        const view = render(draw());
        await act(async () => {
          jest.advanceTimersByTime(1000);
        });
        const unavailable = screen.getByTestId<HTMLButtonElement>(
          'earn-router-swap-deposit',
        );
        expect(unavailable.textContent).toBe('global.not_available');
        expect(unavailable.disabled).toBe(true);
        expect(screen.getByTestId('alert').textContent).toBe(
          'global.not_available',
        );
        fireEvent.click(unavailable);
        expect(mockQuote).not.toHaveBeenCalled();
        expect(mockReserveFunding).not.toHaveBeenCalled();

        mockRetainedFunding = { status: 'submitted', txId: 'swap' };
        view.rerender(draw());
        expect(unavailable.textContent).toBe('global.refresh');
        expect(unavailable.disabled).toBe(false);
        expect(mockQuote).not.toHaveBeenCalled();
      },
    );

    it.each(['settlement', 'recovery'])(
      'runs a two-step Solana Kamino deposit through Swap: %s (OK-69814)',
      async (scenario) => {
        mockQuote.mockResolvedValue({ toAmount: '2.41' } as IFetchQuoteResult);
        const solPayToken: ComponentProps<
          typeof EarnRouterSwapDepositForm
        >['payToken'] = {
          ...payToken,
          key: 'sol--101|SOL',
          networkId: 'sol--101',
          amount: '0.2649',
          fiatValueUsd: '16.34',
          priceUsd: '61.68',
          token: {
            ...payToken.token,
            $key: 'sol--101|SOL',
            networkId: 'sol--101',
            address: '',
            symbol: 'SOL',
            name: 'Solana',
            decimals: 9,
            isNative: true,
          },
        };
        const usdgAddress = '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH';
        const onBridgeLanded = jest.fn();
        const draw = () => (
          <EarnRouterSwapDepositForm
            {...props}
            networkId="sol--101"
            onBridgeLanded={onBridgeLanded}
            payToken={solPayToken}
            depositToken={{
              address: usdgAddress,
              symbol: 'USDG',
              decimals: 6,
              priceUsd: '1',
              isNative: false,
            }}
            initialAmount="0.03901829"
            summaryRequest={{ ...sendable, symbol: 'USDG' }}
          />
        );
        const view = render(draw());
        await settleQuote();
        const button = screen.getByTestId<HTMLButtonElement>(
          'earn-router-swap-deposit',
        );
        expect(button.textContent).toBe('Deposit');
        expect(button.disabled).toBe(false);
        expect(amountLine()).toContain('2.41');
        expect(screen.queryByTestId('alert')).toBeNull();
        expect(mockQuote.mock.calls.at(-1)?.[0]).toMatchObject({
          amount: '0.03901829',
          standalone: true,
          fromToken: { networkId: 'sol--101', isNative: true },
          toToken: { networkId: 'sol--101', contractAddress: usdgAddress },
        });
        const ways = mockUseEarnWays.mock.calls.at(-1)?.[0];
        expect(ways?.transfer).toEqual({
          source: solPayToken,
          fromAmount: '0.03901829',
        });
        fireEvent.click(button);
        expect(mockRunWays).toHaveBeenCalledTimes(1);
        expect(mockReserveFunding).not.toHaveBeenCalled();

        if (scenario === 'settlement') {
          mockWaysPhase = 'funding';
          view.rerender(draw());
          mockWaysPhase = 'added';
          mockWaysLanded = '2.45';
          mockLandedOrderAmount = '2.45';
          view.rerender(draw());
          mockWaysPhase = 'idle';
          view.rerender(draw());
          expect(onBridgeLanded).toHaveBeenCalledTimes(1);
          expect(onBridgeLanded).toHaveBeenCalledWith('2.45');
          return;
        }
        mockRetainedFunding = { status: 'submitted', txId: 'old-sol-swap' };
        view.rerender(draw());
        expect(button.textContent).toBe('global.refresh');
        expect(button.disabled).toBe(false);
        mockRetainedFunding = {
          status: 'funded',
          txId: 'old-sol-swap',
          receivedAmount: '2.41',
        };
        view.rerender(draw());
        expect(button.textContent).toBe('global.refresh');
        expect(button.disabled).toBe(false);
      },
    );

    it('rechecks a recorded swap from the button, with no window', async () => {
      mockRetainedFunding = { status: 'submitted', txId: 'swap' };
      mockRefreshFunding.mockResolvedValue(mockRetainedFunding);
      render(<EarnRouterSwapDepositForm {...props} summaryRequest={summary} />);
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      const refresh = screen.getByTestId<HTMLButtonElement>(
        'earn-router-swap-deposit',
      );
      expect(refresh.textContent).toBe('global.refresh');
      await act(async () => fireEvent.click(refresh));
      expect(mockReconcile).toHaveBeenCalledTimes(1);
      expect(mockShowDialog).not.toHaveBeenCalled();
    });

    it('finishes a sent swap that lands with no amount to carry on with, with no window', async () => {
      mockQuote.mockResolvedValue({ toAmount: '5' } as IFetchQuoteResult);
      mockPrepareSwap.mockResolvedValue({
        execution: { swapInfo: {} },
      } as Awaited<ReturnType<IPrepareSwap>>);
      mockConfirmSwap.mockImplementation(async ({ onAccepted }) => {
        const sent = {} as NonNullable<Awaited<ReturnType<IConfirmSwap>>>;
        await onAccepted('0xswap', sent);
        return sent;
      });
      mockWaitForSwap.mockResolvedValue({});
      const onSwapped = jest.fn();
      render(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={{ ...summary, provider: 'spark' }}
          onSwapped={onSwapped}
        />,
      );
      await act(async () => {});
      await act(async () => jest.advanceTimersByTimeAsync(500));
      await act(async () => jest.advanceTimersByTimeAsync(350));
      expect(action().disabled).toBe(false);
      await act(async () => fireEvent.click(action()));
      await act(async () => jest.advanceTimersByTimeAsync(0));
      expect(mockWaitForSwap).toHaveBeenCalledWith(
        expect.objectContaining({ txId: '0xswap' }),
      );
      expect(mockShowDialog).not.toHaveBeenCalled();
      expect(mockFinishUnquantified).toHaveBeenCalledWith(
        expect.objectContaining({ txId: '0xswap' }),
      );
      expect(onSwapped).not.toHaveBeenCalled();
    });

    it('waits for SwapReviewDialog Done before firing onSwapped when a fast-chain swap lands early', async () => {
      const dialogDone =
        Promise.withResolvers<NonNullable<Awaited<ReturnType<IConfirmSwap>>>>();
      mockQuote.mockResolvedValue({ toAmount: '5' } as IFetchQuoteResult);
      mockPrepareSwap.mockResolvedValue({
        execution: { swapInfo: {} },
      } as Awaited<ReturnType<IPrepareSwap>>);
      mockConfirmSwap.mockImplementation(async ({ onAccepted }) => {
        const sent = {
          signedTx: { txid: '0xfast' },
          decodedTx: {},
        } as unknown as NonNullable<Awaited<ReturnType<IConfirmSwap>>>;
        await onAccepted('0xfast', sent);
        return dialogDone.promise;
      });
      mockWaitForSwap.mockResolvedValue({ receivedAmount: '5' });
      mockReadBalance.mockResolvedValue('5');
      mockMarkFunded.mockImplementation(async (deposit: string) => {
        mockRetainedFunding = {
          status: 'funded',
          txId: '0xfast',
          receivedAmount: deposit,
        };
      });
      const onSwapped = jest.fn();
      render(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={{ ...summary, provider: 'spark' }}
          onSwapped={onSwapped}
        />,
      );
      await act(async () => {});
      await act(async () => jest.advanceTimersByTimeAsync(500));
      await act(async () => jest.advanceTimersByTimeAsync(350));
      await act(async () => fireEvent.click(action()));
      await act(async () => jest.advanceTimersByTimeAsync(0));

      expect(mockMarkFunded).toHaveBeenCalledWith('5');
      expect(onSwapped).not.toHaveBeenCalled();

      await act(async () => {
        dialogDone.resolve({
          signedTx: { txid: '0xfast' },
          decodedTx: {},
        } as unknown as NonNullable<Awaited<ReturnType<IConfirmSwap>>>);
        await dialogDone.promise;
      });
      await act(async () => jest.advanceTimersByTimeAsync(0));
      expect(onSwapped).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: '5',
          fundingTxId: '0xfast',
        }),
      );
    });

    it('keeps the active CTA and estimate while funding is tracked, and only refreshes the expired preview on press', async () => {
      const preflight = Promise.withResolvers<boolean>();
      const refresh = Promise.withResolvers<IFetchQuoteResult>();
      const fresh = { toAmount: '0.76' } as IFetchQuoteResult;
      const beforeSwap = jest.fn(() => preflight.promise);
      mockQuote
        .mockResolvedValueOnce({
          toAmount: '0.7392',
          estTime: 4,
        } as IFetchQuoteResult)
        .mockResolvedValueOnce(fresh)
        .mockReturnValueOnce(refresh.promise);
      const draw = () => (
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={{ ...summary, provider: 'spark' }}
          beforeSwap={beforeSwap}
        />
      );
      const view = render(draw());
      await act(async () => Promise.resolve());
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      await act(async () => {
        jest.advanceTimersByTime(350);
      });
      expect(amountLine()).toContain('0.7392');
      expect(action().disabled).toBe(false);
      await act(async () => {
        fireEvent.click(action());
      });
      expect(beforeSwap).toHaveBeenCalledWith('0.76', '0.76');
      mockRetainedFunding = { status: 'submitted', txId: 'swap' };
      view.rerender(draw());
      expect(action().disabled).toBe(true);
      expect(
        screen.queryByRole('button', { name: 'global.refresh' }),
      ).toBeNull();
      expect(amountLine()).toContain('0.7392');
      mockRetainedFunding = undefined;
      await act(async () => {
        preflight.resolve(false);
      });
      expect(mockReleaseReservation).toHaveBeenCalledTimes(1);
      await act(async () => {
        jest.advanceTimersByTime(14_649);
      });
      expect(mockQuote).toHaveBeenCalledTimes(2);
      expect(action().disabled).toBe(false);
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(mockQuote).toHaveBeenCalledTimes(2);
      const refreshButton = screen.getByRole<HTMLButtonElement>('button', {
        name: 'swap_page.button_refresh_quotes',
      });
      expect(refreshButton.disabled).toBe(false);
      await act(async () => {
        fireEvent.click(refreshButton);
        fireEvent.click(refreshButton);
      });
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      expect(mockQuote).toHaveBeenCalledTimes(3);
      expect(mockQuote.mock.calls[2]?.[0].onBest).toBeUndefined();
      expect(amountLine()).toContain('0.7392');
      expect(refreshButton.disabled).toBe(true);
      expect(mockReserveFunding).toHaveBeenCalledTimes(1);
      await act(async () => {
        refresh.resolve({ toAmount: '0.7391' } as IFetchQuoteResult);
      });
      expect(amountLine()).toContain('0.7391');
    });

    it('retries the same preview without editing the amount or starting the swap', async () => {
      const quote = Promise.withResolvers<IFetchQuoteResult>();
      mockQuote
        .mockRejectedValueOnce(new Error('network unavailable'))
        .mockReturnValueOnce(quote.promise);
      render(<EarnRouterSwapDepositForm {...props} />);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      await act(async () => {
        jest.advanceTimersByTime(500);
        await Promise.resolve();
      });
      expect(screen.getByText('global.an_error_occurred')).toBeTruthy();
      const retry = screen.getByRole<HTMLButtonElement>('button', {
        name: 'swap_page.button_refresh_quotes',
      });
      fireEvent.click(retry);
      expect(retry.disabled).toBe(true);
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      expect(mockQuote).toHaveBeenCalledTimes(2);
      expect(mockQuote).toHaveBeenLastCalledWith(
        expect.objectContaining({ amount: '1', distinguishQuoteErrors: true }),
      );
      await act(async () => {
        quote.resolve({ toAmount: '5' } as IFetchQuoteResult);
        await quote.promise;
      });
      expect(screen.queryByTestId('alert')).toBeNull();
      expect(amountLine()).toContain('5');
      expect(props.onSwapped).not.toHaveBeenCalled();
    });
  },
);

it('does not retain the old estimate while a different destination token is quoted', async () => {
  const first = Promise.withResolvers<IFetchQuoteResult>();
  const second = Promise.withResolvers<IFetchQuoteResult>();
  mockQuote
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const view = render(<EarnRouterSwapDepositForm {...props} />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  await act(async () => {
    first.resolve({ toAmount: '13' } as IFetchQuoteResult);
    await first.promise;
  });
  expect(
    screen.getByTestId('earn-router-swap-deposit-amount').textContent,
  ).toContain('13');
  view.rerender(
    <EarnRouterSwapDepositForm
      {...props}
      depositToken={{
        ...depositToken,
        address: `0x${'2'.repeat(40)}`,
        symbol: 'TWO',
      }}
    />,
  );
  expect(
    screen.getByTestId('earn-router-swap-deposit-amount').textContent,
  ).not.toContain('13');
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  await act(async () => {
    second.resolve({ toAmount: '7' } as IFetchQuoteResult);
    await second.promise;
  });
  expect(
    screen.getByTestId('earn-router-swap-deposit-amount').textContent,
  ).toContain('7');
});

it('ignores late quote updates after an external owner changes', async () => {
  const first = Promise.withResolvers<IFetchQuoteResult>();
  const second = Promise.withResolvers<IFetchQuoteResult>();
  mockQuote
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  let aCurrent = true;
  const ownerA = {
    ...owner,
    isCurrent: () => aCurrent,
    verifyCurrent: async () => aCurrent,
  };
  const ownerB = { ...owner, token: 'owner-b', revision: '2' };
  const view = render(
    <EarnRouterSwapDepositForm {...props} externalOwner={ownerA} />,
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  expect(mockQuote).toHaveBeenCalledTimes(1);
  // No interim best quote is shown on any platform: only the final one
  expect(mockQuote.mock.calls[0]?.[0].onBest).toBeUndefined();
  aCurrent = false;
  view.rerender(
    <EarnRouterSwapDepositForm {...props} externalOwner={ownerB} />,
  );
  await act(async () => {
    first.resolve({ toAmount: '13' } as IFetchQuoteResult);
    await first.promise;
    await Promise.resolve();
  });
  expect(
    screen.getByTestId('earn-router-swap-deposit-amount').textContent,
  ).not.toContain('13');
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  expect(mockQuote).toHaveBeenCalledTimes(2);
  await act(async () => {
    second.resolve({ toAmount: '7' } as IFetchQuoteResult);
    await second.promise;
  });
  expect(
    screen.getByTestId('earn-router-swap-deposit-amount').textContent,
  ).toContain('7');
});

// A run belongs to the owner it started under: once that changes it stops
// and the form is idle again, never left loading and locked (EARN-14)
it('returns to idle when the external owner changes during a run', async () => {
  const fresh = Promise.withResolvers<IFetchQuoteResult>();
  mockQuote
    .mockResolvedValueOnce({ toAmount: '5' } as IFetchQuoteResult)
    .mockReturnValueOnce(fresh.promise);
  const sendable = {
    kind: 'staking' as const,
    provider: 'spark',
    symbol: 'ONE',
    vault: 'vault',
    accountAddress: '0xowner',
  };
  const ownerB = { ...owner, token: 'owner-b', revision: '2' };
  const view = render(
    <EarnRouterSwapDepositForm {...props} summaryRequest={sendable} />,
  );
  await act(async () => {});
  await act(async () => jest.advanceTimersByTimeAsync(500));
  await act(async () => jest.advanceTimersByTimeAsync(350));
  const payWith = () =>
    screen.getByRole<HTMLButtonElement>('button', { name: 'Pay with' });
  const press = screen.getByTestId<HTMLButtonElement>(
    'earn-router-swap-deposit',
  );
  expect(press.disabled).toBe(false);
  await act(async () => fireEvent.click(press));
  // Waiting on its fresh quote: the pick holds
  expect(mockReserveFunding).toHaveBeenCalledTimes(1);
  expect(payWith().disabled).toBe(true);
  view.rerender(
    <EarnRouterSwapDepositForm
      {...props}
      summaryRequest={sendable}
      externalOwner={ownerB}
    />,
  );
  expect(payWith().disabled).toBe(false);
  await act(async () => {
    fresh.resolve({ toAmount: '5' } as IFetchQuoteResult);
    await fresh.promise;
  });
  expect(mockPrepareSwap).not.toHaveBeenCalled();
  expect(mockReleaseReservation).toHaveBeenCalledTimes(1);
  expect(payWith().disabled).toBe(false);
});

it('waits for the new network reserve before enabling native Max', async () => {
  const next = Promise.withResolvers<{
    networkId: string;
    reserveGas: number;
  }>();
  mockNativeConfig
    .mockResolvedValueOnce({ networkId: 'evm--1', reserveGas: 1 })
    .mockReturnValueOnce(next.promise);
  const nativePay = {
    ...payToken,
    token: { ...payToken.token, address: '', isNative: true },
  };
  const view = render(
    <EarnRouterSwapDepositForm
      {...props}
      payToken={nativePay}
      initialAmount=""
    />,
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  fireEvent.click(screen.getByTestId('max'));
  expect((screen.getByTestId('amount') as HTMLInputElement).value).toBe('8');
  view.rerender(
    <EarnRouterSwapDepositForm
      {...props}
      payToken={nativePay}
      initialAmount=""
      payNetworkId="evm--8453"
    />,
  );
  expect((screen.getByTestId('max') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText('50%'));
  expect((screen.getByTestId('amount') as HTMLInputElement).value).toBe('5');
  fireEvent.click(screen.getByText('100%'));
  expect((screen.getByTestId('amount') as HTMLInputElement).value).toBe('5');
  await act(async () => {
    next.resolve({ networkId: 'evm--8453', reserveGas: 2 });
    await next.promise;
  });
  fireEvent.click(screen.getByTestId('max'));
  expect((screen.getByTestId('amount') as HTMLInputElement).value).toBe('6');
});

it('does not show a previous lending market summary after the market changes', async () => {
  mockQuote.mockResolvedValue({ toAmount: '13' } as IFetchQuoteResult);
  const summary = {
    kind: 'lending' as const,
    provider: 'aave',
    marketAddress: 'market-a',
    reserveAddress: 'reserve',
    accountId: props.accountId,
  };
  const view = render(
    <EarnRouterSwapDepositForm {...props} summaryRequest={summary} />,
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  await act(async () => {
    jest.advanceTimersByTime(350);
    await Promise.resolve();
  });
  expect(screen.getByTestId('lending-summary').textContent).toBe('market-a');
  view.rerender(
    <EarnRouterSwapDepositForm
      {...props}
      summaryRequest={{ ...summary, marketAddress: 'market-b' }}
    />,
  );
  expect(screen.getByTestId('lending-summary').textContent).not.toBe(
    'market-a',
  );
  await act(async () => {
    jest.advanceTimersByTime(350);
    await Promise.resolve();
  });
  expect(screen.getByTestId('lending-summary').textContent).toBe('market-b');
});

it('does not carry a no-route alert to a different token pair', async () => {
  const { EarnSwapError } =
    jest.requireMock<typeof import('./earnRouterSwap')>('./earnRouterSwap');
  const next = Promise.withResolvers<IFetchQuoteResult>();
  mockQuote
    .mockRejectedValueOnce(new EarnSwapError('noRoute'))
    .mockReturnValueOnce(next.promise);
  const view = render(<EarnRouterSwapDepositForm {...props} />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  expect(screen.getByTestId('alert').textContent).toBe(
    'swap_page.alert.no_provider_supports_trade',
  );
  view.rerender(
    <EarnRouterSwapDepositForm
      {...props}
      depositToken={{
        ...depositToken,
        address: `0x${'2'.repeat(40)}`,
        symbol: 'TWO',
      }}
    />,
  );
  expect(screen.queryByTestId('alert')).toBeNull();
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
  });
  await act(async () => {
    next.resolve({ toAmount: '7' } as IFetchQuoteResult);
    await next.promise;
  });
  expect(screen.queryByTestId('alert')).toBeNull();
});

it('keeps the payment-token picker available for an authoritative no-route result', async () => {
  const { EarnSwapError } =
    jest.requireMock<typeof import('./earnRouterSwap')>('./earnRouterSwap');
  mockQuote.mockRejectedValueOnce(new EarnSwapError('noRoute'));
  const openPayWith = jest.fn();
  render(<EarnRouterSwapDepositForm {...props} onOpenPayWith={openPayWith} />);
  await act(async () => {
    await Promise.resolve();
  });
  await act(async () => {
    jest.advanceTimersByTime(500);
  });
  expect(
    screen.getByText('swap_page.alert.no_provider_supports_trade'),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'global.retry' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Pay with' }));
  expect(openPayWith).toHaveBeenCalledTimes(1);
  expect(mockQuote).toHaveBeenCalledTimes(1);
});

describe('Earn deposit quote notices', () => {
  const { EarnSwapError } =
    jest.requireMock<typeof import('./earnRouterSwap')>('./earnRouterSwap');

  const settlePreview = async () => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  const minimumError = () =>
    new EarnSwapError('unsupported', undefined, {
      kind: 'limit',
      side: 'min',
      raw: '5.004679',
      value: '5.004679',
      source: 'structured',
    });

  it('shows the precise provider minimum and clears it immediately when the amount changes', async () => {
    let resolveNext!: (value: IFetchQuoteResult) => void;
    const next = new Promise<IFetchQuoteResult>((resolve) => {
      resolveNext = resolve;
    });
    mockQuote.mockRejectedValueOnce(minimumError()).mockReturnValueOnce(next);

    render(<EarnRouterSwapDepositForm {...props} />);
    await settlePreview();

    expect(screen.getByTestId('alert').textContent).toBe(
      'provider.min_amount_required 5.004679 PAY',
    );
    expect(screen.queryByText('global.an_error_occurred')).toBeNull();
    expect(
      screen.queryByText('swap_page.alert.no_provider_supports_trade'),
    ).toBeNull();

    fireEvent.change(screen.getByTestId('amount'), {
      target: { value: '6' },
    });
    expect(screen.queryByTestId('alert')).toBeNull();

    await settlePreview();
    expect(screen.queryByTestId('alert')).toBeNull();

    await act(async () => {
      resolveNext({
        info: { provider: 'dex', providerName: 'DEX' },
        fromTokenInfo: {
          networkId: 'evm--1',
          contractAddress: '0xpay',
          symbol: 'PAY',
          decimals: 18,
        },
        toTokenInfo: {
          networkId: 'evm--1',
          contractAddress: depositToken.address,
          symbol: 'ONE',
          decimals: 18,
        },
        fromAmount: '6',
        toAmount: '5',
      });
      await next;
    });
    expect(screen.queryByTestId('alert')).toBeNull();
  });

  it('explains a signed-order-only quote without claiming Swap has no provider', async () => {
    mockQuote.mockRejectedValueOnce(
      new EarnSwapError('unsupported', undefined, {
        kind: 'signedOrderUnsupported',
      }),
    );

    render(<EarnRouterSwapDepositForm {...props} />);
    await settlePreview();

    const text = screen.getByTestId('alert').textContent ?? '';
    expect(text).toContain(
      'dapp_connect_security_checks_order_signature_request__title',
    );
    expect(text).toContain('provider.unavailable');
    expect(text).not.toContain('swap_page.alert.no_provider_supports_trade');
    expect(mockPrepareSwap).not.toHaveBeenCalled();
    expect(mockConfirmSwap).not.toHaveBeenCalled();
  });
});

it.each([
  {
    symbol: 'USDC',
    decimals: 6,
    inputDecimals: 18,
    quote: '0.12345678',
    request: '0.123456',
    visible: '0.123456',
  },
  {
    symbol: 'WBTC',
    decimals: 8,
    inputDecimals: undefined,
    quote: '0.12345678',
    request: '0.12345678',
    visible: '0.123456',
  },
  {
    symbol: 'WBTC',
    decimals: 8,
    inputDecimals: 8,
    quote: '0.00000001',
    request: '0.00000001',
    visible: '0.00000001',
  },
  {
    symbol: 'WETH',
    decimals: 18,
    inputDecimals: 4,
    quote: '0.12345678',
    request: '0.1234',
    visible: '0.1234',
  },
  {
    symbol: 'WBTC',
    decimals: 8,
    inputDecimals: 8,
    quote: '0.000000001',
    request: undefined,
    visible: undefined,
  },
])(
  'previews $quote $symbol at its spendable precision after the quote arrives',
  async ({ symbol, decimals, inputDecimals, quote, request, visible }) => {
    const summary = {
      kind: 'staking' as const,
      provider: 'etherfi',
      accountAddress: '0xowner',
      symbol,
      vault: 'vault',
    };
    const deferred = Promise.withResolvers<IFetchQuoteResult>();
    mockQuote.mockReturnValue(deferred.promise);
    render(
      <EarnRouterSwapDepositForm
        {...props}
        depositToken={{ ...depositToken, symbol, decimals, inputDecimals }}
        summaryRequest={summary}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(1000);
      await Promise.resolve();
    });
    expect(mockStakeSummary).not.toHaveBeenCalled();
    await act(async () => {
      deferred.resolve({ toAmount: quote } as IFetchQuoteResult);
      await deferred.promise;
    });
    await act(async () => {
      jest.advanceTimersByTime(500);
      await Promise.resolve();
    });
    const line = screen.getByTestId('earn-router-swap-deposit-amount');
    if (request !== undefined) {
      expect(mockStakeSummary).toHaveBeenCalledTimes(1);
      expect(mockStakeSummary).toHaveBeenCalledWith(
        expect.objectContaining({ amount: request, provider: 'etherfi' }),
      );
      expect(line.textContent).toBe(`≈ ${visible} ${symbol}`);
    } else {
      expect(mockStakeSummary).not.toHaveBeenCalled();
      expect(line.textContent).toBe('–');
    }
  },
);

it('requests separate summaries for quotes with the same displayed deposit', async () => {
  mockQuote
    .mockResolvedValueOnce({ toAmount: '0.12345678' } as IFetchQuoteResult)
    .mockResolvedValueOnce({ toAmount: '0.12345679' } as IFetchQuoteResult);
  render(
    <EarnRouterSwapDepositForm
      {...props}
      depositToken={{ ...depositToken, symbol: 'WBTC', decimals: 8 }}
      summaryRequest={{
        kind: 'staking',
        provider: 'etherfi',
        accountAddress: '0xowner',
        symbol: 'WBTC',
        vault: 'vault',
      }}
    />,
  );
  const settleQuoteAndSummary = async () => {
    await act(async () => {
      jest.advanceTimersByTime(500);
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(350);
      await Promise.resolve();
    });
  };
  await act(async () => {
    await Promise.resolve();
  });
  await settleQuoteAndSummary();
  fireEvent.change(screen.getByTestId('amount'), { target: { value: '2' } });
  await settleQuoteAndSummary();
  expect(mockStakeSummary.mock.calls.map(([params]) => params.amount)).toEqual([
    '0.12345678',
    '0.12345679',
  ]);
});

// The height transition lays its content out by it: changed on a later draw, it
// left the line cut off or without any height
it('decides once whether the deposit line grows in under the box', async () => {
  mockQuote.mockResolvedValue({ toAmount: '1' } as IFetchQuoteResult);
  const skipsInitial = () =>
    screen
      .getByTestId('earn-router-swap-deposit-amount')
      .closest<HTMLElement>('[data-skips-initial]')?.dataset.skipsInitial;
  const picked = render(
    <EarnRouterSwapDepositForm {...props} revealsDepositLine />,
  );
  expect(skipsInitial()).toBe('false');
  picked.rerender(
    <EarnRouterSwapDepositForm {...props} revealsDepositLine={false} />,
  );
  await act(async () => jest.advanceTimersByTimeAsync(500));
  expect(skipsInitial()).toBe('false');
  picked.unmount();

  render(<EarnRouterSwapDepositForm {...props} revealsDepositLine={false} />);
  expect(skipsInitial()).toBe('true');
  await act(async () => jest.advanceTimersByTimeAsync(500));
});

// Pay with changed the token and, with it, the keypad: this form kept the
// system keyboard, which hid its button from the start (OK-70031)
describe('the keypad under the amount', () => {
  const initialNative = platformEnv.isNative;
  const keypad = () => screen.queryByTestId('in-app-keypad');
  const amount = () => screen.getByTestId<HTMLInputElement>('amount');
  const renderForm = async (isNative: boolean) => {
    platformEnv.isNative = isNative;
    mockIsDesktopDesign = !isNative;
    mockQuote.mockResolvedValue({ toAmount: '1' } as IFetchQuoteResult);
    const view = render(<EarnRouterSwapDepositForm {...props} />);
    await act(async () => jest.advanceTimersByTimeAsync(500));
    return view;
  };
  afterEach(() => {
    platformEnv.isNative = initialNative;
    mockIsDesktopDesign = true;
  });

  it("is the in-app one on native, up from a tap on the amount until it's locked", async () => {
    const { rerender } = await renderForm(true);
    expect(amount().dataset.inAppKeypad).toBe('true');
    expect(keypad()).toBeNull();

    fireEvent.focus(amount());
    expect(keypad()?.textContent).toBe('10 PAY, 18 decimals');
    fireEvent.click(screen.getByTestId('in-app-keypad'));
    expect(amount().value).toBe('2.5');

    rerender(<EarnRouterSwapDepositForm {...props} isDisabled />);
    expect(keypad()).toBeNull();
    rerender(<EarnRouterSwapDepositForm {...props} />);
    expect(keypad()).not.toBeNull();
    fireEvent.blur(amount());
    expect(keypad()).toBeNull();
  });

  // Unanswered, the keypad moves its caret past a digit the amount never got
  it('hears of an amount the form refuses', async () => {
    await renderForm(true);
    fireEvent.change(amount(), { target: { value: '1.5' } });
    expect(mockAmountAnswer).toBe(true);
    fireEvent.change(amount(), { target: { value: `0.${'1'.repeat(19)}` } });
    expect(mockAmountAnswer).toBe(false);
    expect(amount().value).toBe('1.5');
  });

  // P491: Android reports no keyboard for it
  it("folds the phone panel's Details away while it's up", async () => {
    const { EarnFormCompactContext } = jest.requireMock<
      typeof import('../../../Staking/components/UniversalStake/EarnFormSummary')
    >('../../../Staking/components/UniversalStake/EarnFormSummary');
    const { rerender } = await renderForm(true);
    rerender(
      <EarnFormCompactContext.Provider value>
        <EarnRouterSwapDepositForm {...props} />
      </EarnFormCompactContext.Provider>,
    );
    await act(async () => jest.advanceTimersByTimeAsync(500));
    expect(screen.getByTestId('summary-part-details')).toBeTruthy();
    fireEvent.focus(amount());
    expect(screen.getByTestId('summary-part-result')).toBeTruthy();
    expect(screen.queryByTestId('summary-part-details')).toBeNull();
    fireEvent.blur(amount());
    expect(screen.getByTestId('summary-part-details')).toBeTruthy();
  });

  it.each([
    { place: 'off native', isNative: false, isInline: false },
    { place: 'where the button stands inline', isNative: true, isInline: true },
  ])('is the system keyboard $place', async ({ isNative, isInline }) => {
    mockActionInline = isInline;
    await renderForm(isNative);
    expect(amount().dataset.inAppKeypad).toBeUndefined();
    fireEvent.focus(amount());
    expect(keypad()).toBeNull();
  });
});

describe('ways to bring a short amount or fee in (WAYS-01, WAYS-02)', () => {
  const { EarnFormActionPlacementContext } = jest.requireMock<
    typeof import('../../../Staking/components/EarnFormFooter')
  >('../../../Staking/components/EarnFormFooter');
  // The window's deposit modal: the footer beside its side column
  const inWindow = (node: ReactNode) => (
    <EarnFormActionPlacementContext.Provider value={320}>
      {node}
    </EarnFormActionPlacementContext.Provider>
  );
  const heldDeposit = {
    ...payToken,
    key: 'deposit',
    isDepositToken: true,
    token: {
      ...payToken.token,
      $key: 'deposit',
      address: depositToken.address,
      symbol: 'ONE',
    },
  };
  const heldOther = {
    ...payToken,
    key: 'other',
    amount: '50',
    token: {
      ...payToken.token,
      $key: 'other',
      address: '0xother',
      symbol: 'OTHER',
    },
  };
  const lastWays = () => mockUseEarnWays.mock.calls.at(-1)?.[0];
  const lastFeeCheck = () => mockUseFeeShortfall.mock.calls.at(-1)?.[0];
  const button = () =>
    screen.getByTestId('earn-router-swap-deposit') as HTMLButtonElement;
  // A provider whose swap can be sent, so the button is the swap's to give
  const sendable = {
    kind: 'staking' as const,
    provider: 'spark',
    symbol: 'ONE',
    vault: 'vault',
    accountAddress: '0xowner',
  };
  const flushQuote = async () => {
    await act(async () => {});
    await act(async () => jest.advanceTimersByTimeAsync(500));
    await act(async () => jest.advanceTimersByTimeAsync(350));
  };

  it('runs a way from the button where the amount is over the balance', async () => {
    mockQuote.mockResolvedValue({ toAmount: '12' } as IFetchQuoteResult);
    let isIntentCurrent = true;
    render(
      <EarnRouterSwapDepositForm
        {...props}
        initialAmount="12"
        summaryRequest={sendable}
        payTokens={[payToken, heldDeposit, heldOther]}
        isPaymentIntentCurrent={() => isIntentCurrent}
      />,
    );
    await flushQuote();
    expect(lastWays()).toMatchObject({
      purpose: 'balance',
      enabled: true,
      need: {
        amount: '2',
        held: '10',
        networkId: 'evm--1',
        accountId: 'external--wc--1',
        walletId: 'external',
      },
      verifyCurrent: owner.verifyCurrent,
    });
    // Pay with pays with the deposit token itself: never swapped to the payer
    expect(lastWays()?.sources?.map((source) => source.key)).toEqual([
      'pay',
      'other',
    ]);
    expect(lastWays()?.isCurrent?.()).toBe(true);
    isIntentCurrent = false;
    expect(lastWays()?.isCurrent?.()).toBe(false);
    isIntentCurrent = true;
    expect(screen.getByTestId('earn-ways-row').textContent).toBe('balance-way');
    expect(button().textContent).toBe('get 2');
    expect(button().disabled).toBe(false);
    // How much is missing, in the line under the amount (12-10)
    expect(
      screen.getByText('defi_emode_amount_short__desc 2 PAY'),
    ).toBeTruthy();
    // A way from what is held: one button
    expect(screen.queryByTestId('earn-form-secondary-action')).toBeNull();
    // The fee row and its balance read are the window's alone
    expect(screen.queryByText('global.est_network_fee')).toBeNull();
    expect(lastFeeCheck()).toMatchObject({
      accountId: undefined,
      enabled: false,
    });
    fireEvent.click(button());
    expect(mockRunWays).toHaveBeenCalledTimes(1);
    expect(mockPrepareSwap).not.toHaveBeenCalled();
  });

  it('gives Receive the second button beside Buy where nothing held covers the amount (12-10)', async () => {
    mockWaysSecondary = { key: 'receive', label: 'Receive PAY' };
    mockQuote.mockResolvedValue({ toAmount: '12' } as IFetchQuoteResult);
    render(
      inWindow(
        <EarnRouterSwapDepositForm
          {...props}
          initialAmount="12"
          summaryRequest={sendable}
          payTokens={[payToken]}
        />,
      ),
    );
    await flushQuote();
    const second = screen.getByTestId('earn-form-secondary-action');
    expect(second.textContent).toBe('Receive PAY');
    fireEvent.click(second);
    expect(mockRunWayByKey).toHaveBeenCalledWith('receive');
    expect(mockRunWays).not.toHaveBeenCalled();
    fireEvent.click(button());
    expect(mockRunWays).toHaveBeenCalledTimes(1);
  });

  it("leaves the phone's ways to the phone's own forms", async () => {
    const initialNative = platformEnv.isNative;
    platformEnv.isNative = true;
    try {
      mockQuote.mockResolvedValue({ toAmount: '12' } as IFetchQuoteResult);
      render(
        <EarnRouterSwapDepositForm
          {...props}
          initialAmount="12"
          summaryRequest={sendable}
          payTokens={[payToken, heldOther]}
        />,
      );
      await flushQuote();
      expect(lastWays()).toMatchObject({ enabled: false, need: undefined });
      expect(lastFeeCheck()).toMatchObject({
        accountId: undefined,
        enabled: false,
      });
      expect(screen.queryByTestId('earn-ways-row')).toBeNull();
      expect(button().textContent).toBe('Deposit');
      expect(button().disabled).toBe(true);
    } finally {
      platformEnv.isNative = initialNative;
    }
  });

  it("shows the swap's own fee over its button in the window", async () => {
    mockQuote.mockResolvedValue({
      toAmount: '1',
      // Gas-free for a OneKey wallet only: an external one pays it
      fee: {
        percentageFee: 0,
        estimatedFeeFiatValue: 0.42,
        isFreeNetworkFee: true,
      },
    } as IFetchQuoteResult);
    render(
      inWindow(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={sendable}
          payTokens={[payToken, heldOther]}
        />,
      ),
    );
    await flushQuote();
    expect(screen.getByText('global.est_network_fee')).toBeTruthy();
    expect(screen.getByText('0.42')).toBeTruthy();
    expect(lastFeeCheck()).toMatchObject({
      accountId: 'external--wc--1',
      networkId: 'evm--1',
      feePayerAddress: '0xowner',
      feeFiatValue: '0.42',
      isSponsored: false,
      enabled: true,
    });
    expect(lastWays()).toMatchObject({ purpose: 'fee', need: undefined });
    expect(screen.queryByTestId('earn-ways-row')).toBeNull();
    expect(button().textContent).toBe('Deposit');
    expect(button().disabled).toBe(false);
  });

  it('says a payment on its way in the fee line, until it lands (12-11)', async () => {
    mockQuote.mockResolvedValue({
      toAmount: '0.99',
      fee: { percentageFee: 0, estimatedFeeFiatValue: 0.42 },
    } as IFetchQuoteResult);
    const draw = () =>
      inWindow(
        <EarnRouterSwapDepositForm
          {...props}
          payNetworkId="evm--56"
          summaryRequest={sendable}
        />,
      );
    const view = render(draw());
    await flushQuote();
    expect(screen.getByText('global.est_network_fee')).toBeTruthy();
    expect(screen.queryByTestId('earn-transfer-wait')).toBeNull();
    // Sent: the line is the bridge's own, where it comes from and its wait
    mockWaysPhase = 'funding';
    view.rerender(draw());
    expect(screen.getByTestId('earn-transfer-wait').textContent).toBe(
      'swap_page.bridge',
    );
    // The fold clips the part of the network badge below the token.
    expect(
      screen.getByTestId('funding-value').getAttribute('data-bottom-inset'),
    ).toBe('$1');
    expect(screen.queryByText('global.est_network_fee')).toBeNull();
    // Landed and taken up: the deposit's fee has the line again
    mockWaysPhase = 'idle';
    view.rerender(draw());
    expect(screen.queryByTestId('earn-transfer-wait')).toBeNull();
    expect(screen.queryByTestId('funding-value')).toBeNull();
    expect(screen.getByText('global.est_network_fee')).toBeTruthy();
  });

  it('holds the swap on a fee the wallet cannot pay, and runs its way', async () => {
    mockQuote.mockResolvedValue({
      toAmount: '1',
      fee: { percentageFee: 0, estimatedFeeFiatValue: 3 },
    } as IFetchQuoteResult);
    mockFeeShortfall = { ...mockFeeShortfall, isFeeShort: true };
    const view = render(
      inWindow(
        <EarnRouterSwapDepositForm {...props} summaryRequest={sendable} />,
      ),
    );
    await flushQuote();
    expect(screen.getByText('fee-short')).toBeTruthy();
    expect(button().textContent).toBe('Deposit');
    expect(button().disabled).toBe(true);
    // The fee alone holds it
    mockFeeShortfall = { ...mockFeeShortfall, isFeeShort: false };
    view.rerender(
      inWindow(
        <EarnRouterSwapDepositForm {...props} summaryRequest={sendable} />,
      ),
    );
    expect(button().disabled).toBe(false);
    mockFeeShortfall = { ...mockFeeShortfall, isFeeShort: true };
    const feeNeed = {
      token: { ...payToken.token, address: '', isNative: true, symbol: 'ETH' },
      networkId: 'evm--1',
      accountId: 'external--wc--1',
      walletId: 'external',
      amount: '0.01',
      held: '0',
    };
    mockFeeShortfall = { ...mockFeeShortfall, need: feeNeed };
    view.rerender(
      inWindow(
        <EarnRouterSwapDepositForm {...props} summaryRequest={sendable} />,
      ),
    );
    expect(lastWays()).toMatchObject({ purpose: 'fee', need: feeNeed });
    expect(screen.getByTestId('earn-ways-row').textContent).toBe('fee-way');
    expect(button().textContent).toBe('get 0.01');
    fireEvent.click(button());
    expect(mockRunWays).toHaveBeenCalledTimes(1);
    expect(mockPrepareSwap).not.toHaveBeenCalled();
  });

  it('never holds a swap the service makes gas-free for the wallet', async () => {
    mockQuote.mockResolvedValue({
      toAmount: '1',
      fee: {
        percentageFee: 0,
        estimatedFeeFiatValue: 0.42,
        isFreeNetworkFee: true,
      },
    } as IFetchQuoteResult);
    render(
      inWindow(
        <EarnRouterSwapDepositForm
          {...props}
          accountId="hd-1--m/44'/60'/0'/0/0"
          externalOwner={undefined}
          requiresExternalOwner={false}
          summaryRequest={sendable}
        />,
      ),
    );
    await flushQuote();
    expect(screen.getByText('prime.status_free')).toBeTruthy();
    expect(screen.queryByText('0.42')).toBeNull();
    expect(lastFeeCheck()).toMatchObject({ isSponsored: true });
  });

  it.each([
    ['0.0000157', 'max', '0'],
    ['0.002', '100%', '0'],
    ['0.002000001', 'max', '0'],
    ['0.002000001', '100%', '0'],
    ['0.00200001', 'max', '0.00000001'],
  ])(
    'silences preview and checks the actual native amount filled for %s via %s (OK-70841, OK-70835)',
    async (balance, control, expected) => {
      mockNativeConfig.mockResolvedValue({
        networkId: 'evm--1',
        reserveGas: 0.001,
      });
      mockQuote.mockResolvedValue({ toAmount: '1' } as IFetchQuoteResult);
      const tinyNativePay = {
        ...payToken,
        amount: balance,
        token: {
          ...payToken.token,
          address: '',
          symbol: 'ETH',
          decimals: 18,
          isNative: true,
        },
      };
      render(
        <EarnRouterSwapDepositForm
          {...props}
          payToken={tinyNativePay}
          initialAmount="0.00001"
          summaryRequest={sendable}
        />,
      );
      await flushQuote();
      await act(async () => {
        jest.advanceTimersByTime(400);
        await Promise.resolve();
      });
      expect(mockStakeSummary).toHaveBeenCalledWith(
        expect.objectContaining({
          disableAutoToast: true,
        }),
      );

      mockToastMessage.mockClear();
      fireEvent.click(
        control === 'max'
          ? screen.getByTestId('max')
          : screen.getByText('100%'),
      );
      expect(screen.getByTestId<HTMLInputElement>('amount').value).toBe(
        expected,
      );
      if (expected === '0') {
        expect(mockToastMessage).toHaveBeenCalledTimes(1);
        expect(mockToastMessage).toHaveBeenCalledWith({
          title: 'swap_max_insufficient_for_network_fees__msg ETH 0.002',
        });
      } else {
        expect(mockToastMessage).not.toHaveBeenCalled();
      }
    },
  );

  it('releases the reservation if WETH stops being accepted while the fresh quote is pending', async () => {
    const refresh = Promise.withResolvers<IFetchQuoteResult>();
    const quote = { toAmount: '1' } as IFetchQuoteResult;
    mockQuote.mockResolvedValueOnce(quote).mockReturnValueOnce(refresh.promise);
    let eligible = true;
    const onSwapHold = jest.fn();
    render(
      inWindow(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={sendable}
          onSwapHold={onSwapHold}
          fundingAssetGuard={{ available: true, isCurrent: () => eligible }}
        />,
      ),
    );
    await flushQuote();
    await act(async () => {
      fireEvent.click(button());
    });
    expect(mockQuote).toHaveBeenCalledTimes(2);
    eligible = false;
    await act(async () => {
      refresh.resolve(quote);
      await refresh.promise;
    });
    expect(mockPrepareSwap).not.toHaveBeenCalled();
    expect(mockConfirmSwap).not.toHaveBeenCalled();
    expect(mockReleaseReservation).toHaveBeenCalledTimes(1);
    expect(onSwapHold).toHaveBeenLastCalledWith(false);
  });

  it('releases onSwapHold when handleStart aborts before prepare because payment intent became stale during refreshEarnFunding (OK-70843)', async () => {
    mockQuote.mockResolvedValue({ toAmount: '1' } as IFetchQuoteResult);
    let resolveRefreshFirst: ((value: IRetainedFunding) => void) | undefined;
    mockRefreshFunding.mockImplementationOnce(
      () =>
        new Promise<IRetainedFunding>((resolve) => {
          resolveRefreshFirst = resolve;
        }),
    );

    const onSwapHold = jest.fn();
    let intentCurrent = true;
    const stableIntentCheck = () => intentCurrent;

    const view = render(
      inWindow(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={sendable}
          onSwapHold={onSwapHold}
          isPaymentIntentCurrent={stableIntentCheck}
        />,
      ),
    );
    await flushQuote();
    expect(onSwapHold).toHaveBeenLastCalledWith(false);

    // Case 1: stable ref-backed isPaymentIntentCurrent flips false while refreshEarnFunding is in flight
    fireEvent.click(button());
    expect(onSwapHold).toHaveBeenLastCalledWith(true);

    intentCurrent = false;
    await act(async () => {
      resolveRefreshFirst?.(undefined);
      await Promise.resolve();
    });
    expect(mockPrepareSwap).not.toHaveBeenCalled();
    expect(onSwapHold).toHaveBeenLastCalledWith(false);

    // Case 2: prop-driven isPaymentIntentCurrent flips false while refreshEarnFunding is still pending
    let resolveRefreshSecond: ((value: IRetainedFunding) => void) | undefined;
    mockRefreshFunding.mockImplementationOnce(
      () =>
        new Promise<IRetainedFunding>((resolve) => {
          resolveRefreshSecond = resolve;
        }),
    );
    intentCurrent = true;
    view.rerender(
      inWindow(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={sendable}
          onSwapHold={onSwapHold}
          isPaymentIntentCurrent={() => true}
        />,
      ),
    );
    fireEvent.click(button());
    expect(onSwapHold).toHaveBeenLastCalledWith(true);

    view.rerender(
      inWindow(
        <EarnRouterSwapDepositForm
          {...props}
          summaryRequest={sendable}
          onSwapHold={onSwapHold}
          isPaymentIntentCurrent={() => false}
        />,
      ),
    );
    expect(onSwapHold).toHaveBeenLastCalledWith(false);

    await act(async () => {
      resolveRefreshSecond?.(undefined);
      await Promise.resolve();
    });
    expect(mockPrepareSwap).not.toHaveBeenCalled();
    expect(onSwapHold).toHaveBeenLastCalledWith(false);
  });
});
