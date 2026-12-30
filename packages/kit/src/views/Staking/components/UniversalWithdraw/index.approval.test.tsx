/** @jest-environment jsdom */
import {
  StrictMode,
  Suspense,
  startTransition,
  useLayoutEffect,
  useState,
} from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { UniversalWithdraw } from '.';

import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
} from '@testing-library/react';

import { keepFirstFrame } from '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFirstFrameCache';
import {
  ArbitrumSUSDai,
  ArbitrumUSDai,
} from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import {
  ECheckAmountActionType,
  EEarnLabels,
  EStakingActionType,
} from '@onekeyhq/shared/types/staking';

import { useUniversalWithdraw } from '../../hooks/useUniversalHooks';

import { buildWithdrawWaysOutKey } from './warmWithdrawWaysOut';

jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable',
  () => ({
    buildKeyboardPressProps: () => undefined,
  }),
);

jest.mock('../ServerExecutedOrderDialog', () => ({
  showServerExecutedOrderDialog: jest.fn(),
}));
jest.mock('../ClaimConversionDialog', () => ({
  runClaimConversion: jest.fn(),
}));

type IProps = ComponentProps<typeof UniversalWithdraw>;
type INavigationParams = {
  encodedTx?: unknown;
  onBeforeSend?: () => void | Promise<void>;
  onSafePreSendFail?: (error: Error) => void;
  onSuccess: (data: { decodedTx: { txid: string } }[]) => void;
  onLateBroadcastAccepted?: (fact: {
    uuid: string;
    accountId: string;
    networkId: string;
    txid: string;
  }) => void | Promise<void>;
};

const mockNavigate = jest.fn<Promise<void>, [INavigationParams]>();
const mockGetAccount = jest.fn<Promise<{ address: string }>, [unknown]>();
const mockBuildUnstake = jest.fn<Promise<unknown>, [unknown]>();
const mockBuildInternal = jest.fn<Promise<unknown>, [unknown]>();
const mockAddEarnOrder = jest.fn<Promise<void>, [unknown, unknown?]>();
const mockWithdrawSuccess = jest.fn();
const mockWorkflowCreation = jest.fn<
  void,
  [{ taskId: string; steps: { id: string }[] }]
>();
const mockFetchAllowance = jest.fn<Promise<{ allowanceParsed: string }>, []>();
const mockAssertEarnApproval = jest.fn<Promise<void>, [unknown]>();
const mockTrackAllowance = jest.fn();
const mockRetryAllowance = jest.fn();
const mockAllowanceValue = { current: '0' };
const mockRouteFocus = { current: true };
const mockShowTransactionSection = { current: false };
const mockVerify = jest.fn<Promise<boolean>, []>();
const mockFooterAction = jest.fn<void, [() => void]>();
const mockOpenWebSite = jest.fn<void, [unknown]>();
const mockGetWithdrawWays = jest.fn<Promise<unknown>, unknown[]>();
const mockFeeSponsored = { current: false };
// The phone design's withdraw sheet, once its phase is on
const mockPhoneWithdraw = { current: false };
type IMockFeeShortfall = {
  isFeeShort: boolean;
  feeShortfall?: { isShort: boolean };
  need?: { amount: string };
  refresh: () => void;
};
const mockFeeShortfall: { current: IMockFeeShortfall } = {
  current: { isFeeShort: false, refresh: () => undefined },
};
const mockFeeShortfallParams = jest.fn<void, [unknown]>();
const mockFeeWaysRun = jest.fn<Promise<void>, []>();
type IMockFeeWays = {
  visible: boolean;
  active: boolean;
  phase: 'idle' | 'funding' | 'watching' | 'added';
  purpose: 'fee' | 'balance';
  button?: { label: string; loading: boolean; disabled: boolean };
  run: () => Promise<void>;
};
const mockFeeWays: { current: IMockFeeWays } = {
  current: {
    visible: false,
    active: false,
    phase: 'idle',
    purpose: 'fee',
    run: () => mockFeeWaysRun(),
  },
};

jest.mock('../EarnFormFooter', () => ({
  useIsEarnActionInline: (isInModalContext: boolean) => !isInModalContext,
  EarnFormFooter: ({
    confirmText,
    confirmButtonProps,
    progress,
    extraContent,
    keypad,
    keypadRaised,
  }: {
    confirmText: string;
    confirmButtonProps: {
      onPress: () => void;
      disabled?: boolean;
      loading?: boolean;
    };
    progress?: ReactNode;
    extraContent?: ReactNode;
    keypad?: ReactNode;
    keypadRaised?: boolean;
  }) => {
    mockFooterAction(confirmButtonProps.onPress);
    return (
      <div
        data-testid="form-footer"
        data-keypad-raised={keypad ? keypadRaised : undefined}
      >
        {extraContent}
        {progress}
        <button
          type="button"
          disabled={confirmButtonProps.disabled}
          data-loading={Boolean(confirmButtonProps.loading)}
          onClick={confirmButtonProps.onPress}
        >
          {confirmText}
        </button>
      </div>
    );
  },
}));

type IConfirmParams = Parameters<NonNullable<IProps['onConfirm']>>[0] & {
  isSendCurrent?: () => boolean;
  isResultCurrent?: () => boolean;
};
const mockConfirm = jest.fn<Promise<boolean>, [IConfirmParams]>();
const mockCheckAmount = jest.fn<Promise<unknown>, unknown[]>();
const mockQuote = jest.fn<Promise<unknown>, unknown[]>();
const mockClaimStart = jest.fn<void, [(() => void) | undefined]>();
const mockClaimLoading = { current: false };
const mockEstimateFee = jest.fn<Promise<unknown>, unknown[]>();
let mockEstimateRequest: (() => Promise<unknown>) | undefined;
let mockEstimateResult: unknown;
// The request the fee row's Retry made, for a test to await
let mockEstimateRun: Promise<unknown> | undefined;
let mockRunEstimateOnDepsChange = false;
const mockRiskAccepted = jest.fn();
const mockSignMessage = jest.fn();
const mockPriceImpact = jest.fn<
  { percent: string; lossAmount: string } | undefined,
  [unknown]
>();
const mockHighPriceDialog = jest.fn<Promise<boolean>, [unknown, unknown]>();
const mockToastError = jest.fn<void, [unknown]>();
const mockToastMessage = jest.fn<void, [unknown]>();
const mockDialog = jest.fn<
  void,
  [{ renderContent: ReactNode; onConfirm: () => void }]
>();
const mockWaitForStatus = jest.fn<
  Promise<EOnChainHistoryTxStatus | undefined>,
  [unknown]
>();
const mockHandleWithdraw = jest.fn<Promise<void>, [unknown]>();

jest.mock('../../../Earn/tasks/earnWorkflowTaskController', () => {
  const actual = jest.requireActual<
    typeof import('../../../Earn/tasks/earnWorkflowTaskController')
  >('../../../Earn/tasks/earnWorkflowTaskController');
  return {
    ...actual,
    createEarnWorkflowTaskController: (
      params: Parameters<typeof actual.createEarnWorkflowTaskController>[0],
    ) => {
      mockWorkflowCreation(params.task);
      return actual.createEarnWorkflowTaskController(params);
    },
  };
});

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('react-native', () => ({
  Keyboard: { dismiss: jest.fn() },
  StyleSheet: { hairlineWidth: 1 },
  Platform: {
    OS: 'web',
    select: (items: Record<string, unknown>) => items.web ?? items.default,
  },
}));

jest.mock('@onekeyhq/components', () => {
  const Container = ({
    children,
    onPress,
    role,
    ...props
  }: {
    children?: ReactNode;
    onPress?: () => void;
    role?: string;
    'aria-checked'?: boolean;
    'aria-disabled'?: boolean;
    testID?: string;
  }) => {
    if (role === 'radio') {
      return (
        <div
          role="radio"
          aria-checked={props['aria-checked']}
          aria-disabled={props['aria-disabled']}
          data-testid={props.testID}
          tabIndex={onPress ? 0 : -1}
          onClick={onPress}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') onPress?.();
          }}
        >
          {children}
        </div>
      );
    }
    if (onPress) {
      return (
        <div
          role="button"
          tabIndex={0}
          onClick={onPress}
          onKeyDown={(event) => {
            if (event.key === 'Enter') onPress();
          }}
        >
          {children}
        </div>
      );
    }
    return <div data-testid={props.testID}>{children}</div>;
  };
  const Page = Object.assign(Container, {
    Footer: Container,
    FooterActions: ({
      onConfirmText,
      confirmButtonProps,
    }: {
      onConfirmText: string;
      confirmButtonProps: {
        onPress: () => void;
        disabled?: boolean;
        loading?: boolean;
      };
    }) => {
      mockFooterAction(confirmButtonProps.onPress);
      return (
        <button
          type="button"
          disabled={confirmButtonProps.disabled}
          data-loading={Boolean(confirmButtonProps.loading)}
          onClick={confirmButtonProps.onPress}
        >
          {onConfirmText}
        </button>
      );
    },
  });
  const Accordion = Object.assign(Container, {
    Item: Container,
    Trigger: Container,
    Content: Container,
    HeightAnimator: Container,
  });
  const Notice = ({
    title,
    action,
    renderTitle,
    descriptionComponent,
  }: {
    title?: string;
    action?: {
      primary: string;
      onPrimaryPress: () => void;
      isPrimaryDisabled?: boolean;
    };
    renderTitle?: () => ReactNode;
    descriptionComponent?: ReactNode;
  }) => (
    <div>
      {title || renderTitle?.()}
      {descriptionComponent}
      {action ? (
        // Marked rather than disabled, so a test can press a held action and
        // see that it starts nothing
        <button
          type="button"
          aria-disabled={action.isPrimaryDisabled}
          onClick={action.onPrimaryPress}
        >
          {action.primary}
        </button>
      ) : null}
    </div>
  );
  return {
    Accordion,
    Page,
    Notice,
    NoticeGroup: Container,
    Button: ({
      children,
      onPress,
      disabled,
      loading,
      hitSlop,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      disabled?: boolean;
      loading?: boolean;
      hitSlop?: { top?: number; bottom?: number };
    }) => (
      <button
        type="button"
        onClick={onPress}
        disabled={disabled}
        data-loading={Boolean(loading)}
        data-hit-slop={hitSlop ? JSON.stringify(hitSlop) : undefined}
      >
        {children}
      </button>
    ),
    Divider: Container,
    HeightTransition: Container,
    Icon: Container,
    IconButton: Container,
    Image: Container,
    NumberSizeableText: Container,
    SizableText: Container,
    Skeleton: Container,
    Stack: Container,
    XStack: Container,
    YStack: Container,
    Dialog: {
      show: (params: { renderContent: ReactNode; onConfirm: () => void }) => {
        mockDialog(params);
        return { close: async () => undefined };
      },
    },
    Toast: {
      error: (params: unknown) => mockToastError(params),
      message: (params: unknown) => mockToastMessage(params),
    },
  };
});

jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: { toastIfError: jest.fn(), showToastOfError: jest.fn() },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccount: (params: unknown) => mockGetAccount(params),
      getAccountAddressForApi: async (params: unknown) =>
        (await mockGetAccount(params)).address,
    },
    serviceStaking: {
      getEarnFunding: async () => null,
      fetchTokenAllowance: () => mockFetchAllowance(),
      assertEarnApproval: (params: unknown) => mockAssertEarnApproval(params),
      getStakingConfigs: jest.fn().mockResolvedValue({}),
      buildUnstakeTransaction: (params: unknown) => mockBuildUnstake(params),
      buildInternalDappTx: (params: unknown) => mockBuildInternal(params),
      addEarnOrder: (params: unknown, options?: unknown) =>
        mockAddEarnOrder(params, options),
      checkAmount: (...args: unknown[]) => mockCheckAmount(...args),
      getTransactionConfirmation: (...args: unknown[]) => mockQuote(...args),
      estimateFee: (...args: unknown[]) => mockEstimateFee(...args),
      getWithdrawWays: (...args: unknown[]) => mockGetWithdrawWays(...args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow', () => {
  const { resolveEarnFeeRowState, showsEarnFeeRow } = jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils')
  >('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils');
  return {
    resolveEarnFeeRowState,
    showsEarnFeeRow,
    EarnFeeShortReason: ({ children }: { children?: ReactNode }) => (
      <span data-testid="fee-short-reason">{children}</span>
    ),
    EarnWaysFundingValue: () => <span data-testid="fee-ways-funding" />,
    EarnWaysRow: () => <div data-testid="earn-ways-row" />,
    useEarnFeeShortReason: (shortfall?: { isShort: boolean }) =>
      shortfall?.isShort ? 'Not enough ETH' : undefined,
    useEarnFeeShortfall: (params: unknown) => {
      mockFeeShortfallParams(params);
      return mockFeeShortfall.current;
    },
    useEarnWays: () => mockFeeWays.current,
  };
});
jest.mock('../EstimateNetworkFee/useEarnFeeSponsored', () => ({
  useEarnFeeSponsored: () => mockFeeSponsored.current,
}));
jest.mock('./phone/useIsEarnPhoneWithdraw', () => ({
  useIsEarnPhoneWithdraw: () => mockPhoneWithdraw.current,
}));
// The native touch area, which the web build has none of
jest.mock('./phone/EarnWithdrawPhoneLayout', () => ({
  EARN_PHONE_SMALL_BUTTON_HIT_SLOP: { top: 7, bottom: 7 },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    method: () => Promise<unknown>,
    _deps: unknown[],
    options?: { undefinedResultIfReRun?: boolean },
  ) => {
    const { useEffect, useRef } =
      jest.requireActual<typeof import('react')>('react');
    const methodRef = useRef(method);
    methodRef.current = method;
    const depsKey = JSON.stringify(_deps);
    const shouldRun = Boolean(options?.undefinedResultIfReRun);
    useEffect(() => {
      if (mockRunEstimateOnDepsChange && shouldRun) void methodRef.current();
    }, [depsKey, shouldRun]);
    if (options?.undefinedResultIfReRun) mockEstimateRequest = method;
    return {
      result: options?.undefinedResultIfReRun ? mockEstimateResult : undefined,
      // As the hook's own run, it rejects with the request it made
      run: () => {
        mockEstimateRun = methodRef.current();
        return mockEstimateRun.then((value) => value);
      },
    };
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockRouteFocus.current,
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({ navigationToTxConfirm: mockNavigate }),
}));
jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: (params: unknown) => mockWaitForStatus(params),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({
    current: {
      handleOpenWebSite: (params: unknown) => mockOpenWebSite(params),
    },
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
// The in-app keypad's own suites cover its keys: here, whether it's up
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountKeypad: () => null,
  AmountKeypadPanel: () => null,
  AmountKeypadShortcut: () => null,
  AmountRejectShake: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  calcPercentBalance: jest.fn(),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/EarnRiskWarningDialog',
  () => ({ useEarnRiskWarningGate: () => mockRiskAccepted }),
);
jest.mock('../../hooks/useEarnSignMessageWithoutVerify', () => ({
  useEarnSignMessageWithoutVerify: () => mockSignMessage,
}));
const mockPendleLayout = {
  current: undefined as
    | {
        isPendleLikeLayout?: boolean;
        pendleAccordionItems?: ReactNode[];
      }
    | undefined,
};
const mockInlineEstimateFee = jest.fn();
jest.mock('../../hooks/usePendleLayoutState', () => ({
  usePendleLayoutState: () => ({
    showPendleTransactionSection: mockShowTransactionSection.current,
    ...mockPendleLayout.current,
  }),
}));
jest.mock('../EstimateNetworkFee', () => {
  const actual = jest.requireActual<typeof import('../EstimateNetworkFee')>(
    '../EstimateNetworkFee',
  );
  return {
    ...actual,
    EstimateNetworkFee: (props: Record<string, unknown>) => {
      mockInlineEstimateFee(props);
      return actual.EstimateNetworkFee(
        props as Parameters<typeof actual.EstimateNetworkFee>[0],
      );
    },
  };
});
jest.mock('../../hooks/useQuoteRefresh', () => ({
  useQuoteRefresh: () => ({
    quoteRefreshing: false,
    handleLocalRefreshQuote: jest.fn(),
  }),
}));
jest.mock('../../hooks/useUtilsHooks', () => ({
  useTrackTokenAllowance: () => ({
    allowance: mockAllowanceValue.current,
    allowanceAvailable: true,
    allowanceError: false,
    loading: false,
    retryAllowance: mockRetryAllowance,
    trackAllowance: mockTrackAllowance,
    fetchAllowanceResponse: mockFetchAllowance,
  }),
}));
jest.mock('../../pages/ProtocolDetails/useHandleActions', () => ({
  useHandleWithdraw: () => mockHandleWithdraw,
}));
jest.mock('../CalculationList', () => ({ CalculationListItem: () => null }));
jest.mock('../ManagePageV2ReceiveInput', () => ({
  ManagePageV2ReceiveInput: ({
    loading,
    receive,
  }: {
    loading?: boolean;
    receive?: { description?: { text?: string } };
  }) => (
    <div
      data-testid="receive-preview"
      data-loading={Boolean(loading)}
      data-value={receive?.description?.text ?? ''}
    />
  ),
}));
jest.mock('../ProtocolDetails/EarnActionIcon', () => ({
  ActionPopupContent: () => null,
  EarnActionIcon: ({
    onActionSuccess,
    trigger,
    actionIcon,
  }: {
    onActionSuccess?: () => void;
    actionIcon?: { disabled?: boolean };
    trigger: (params: {
      onPress: () => void;
      disabled: boolean;
      loading: boolean;
    }) => ReactNode;
  }) =>
    trigger({
      onPress: () => mockClaimStart(onActionSuccess),
      disabled: Boolean(actionIcon?.disabled) || mockClaimLoading.current,
      loading: mockClaimLoading.current,
    }),
}));
jest.mock('../ProtocolDetails/EarnAmountText', () => ({
  EarnAmountText: () => null,
}));
jest.mock('../ProtocolDetails/EarnText', () => ({
  EarnText: ({ text }: { text?: { text?: string } }) => (
    <span>{text?.text}</span>
  ),
  getCheckAmountAlertProps: ({
    type,
    text,
  }: {
    type?: string;
    text?: { text?: string };
  }) => ({
    type: type ?? 'warning',
    renderTitle: () => <span>{text?.text}</span>,
  }),
  resolveEarnAlertType: (type?: string) => type ?? 'warning',
}));
jest.mock('../ProtocolDetails/EarnTooltip', () => ({
  EarnTooltip: () => null,
}));
jest.mock('../ProtocolDetails/PendleSharedComponents', () => ({
  usePendleTransactionDetails: () => [],
}));
jest.mock('../UniversalStake/EarnFormSummary', () => ({
  EarnFormFold: ({
    shows,
    children,
  }: {
    shows: boolean;
    children?: ReactNode;
  }) => (shows ? children : null),
  EarnFormSummary: ({
    outcome,
    rows,
    footnote,
  }: {
    outcome?: { label: string; values?: { main: string }[] };
    rows?: ReactNode[];
    footnote?: ReactNode;
  }) => (
    <div>
      {outcome?.label}
      <span data-testid="summary-outcome">
        {outcome?.values?.map((value) => value.main).join(',')}
      </span>
      {rows}
      {footnote}
    </div>
  ),
  EarnFormRow: ({
    label,
    value,
    testID,
    isLoading,
  }: {
    label: string;
    value?: ReactNode;
    testID?: string;
    isLoading?: boolean;
  }) => (
    <div data-testid={testID} data-loading={Boolean(isLoading)}>
      {label}
      {value}
    </div>
  ),
  buildRewardNoteRows: () => [],
  buildRewardsOutcome: () => ({ values: [] }),
}));
jest.mock('../showHighPriceImpactDialog', () => ({
  calcPriceImpactInfo: (params: unknown) => mockPriceImpact(params),
  showHighPriceImpactDialog: (intl: unknown, params: unknown) =>
    mockHighPriceDialog(intl, params),
}));
jest.mock('../StakeProgress', () => ({
  EStakeProgressStep: { approve: 0, deposit: 1, unstake: 2 },
  StakeProgress: ({
    currentStep,
    isRunning,
  }: {
    currentStep: number;
    isRunning?: boolean;
  }) => (
    <div
      data-testid="withdraw-progress"
      data-step={currentStep}
      data-running={Boolean(isRunning)}
    />
  ),
}));
jest.mock('../StakingAmountInput', () => ({
  StakingAmountInput: ({
    value,
    onChange,
    onBlur,
    balanceProps,
    inAppKeypad,
    onKeypadFocusChange,
  }: {
    value: string;
    onChange: (value: string) => void;
    onBlur?: () => void;
    balanceProps?: { onPress?: () => void };
    inAppKeypad?: boolean;
    onKeypadFocusChange?: (focused: boolean) => void;
  }) => (
    <>
      <input
        aria-label="amount"
        data-in-app-keypad={inAppKeypad}
        value={value}
        onFocus={() => onKeypadFocusChange?.(true)}
        onBlur={() => {
          onKeypadFocusChange?.(false);
          onBlur?.();
        }}
        onChange={(event) => onChange(event.target.value)}
      />
      <button type="button" onClick={balanceProps?.onPress}>
        max
      </button>
    </>
  ),
  useOnBlurAmountValue:
    (value: string, setValue: (next: string) => void) => () => {
      if (value.startsWith('.')) setValue(`0${value}`);
    },
}));

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const approveTarget = {
  accountId: 'account-a',
  networkId: 'evm--1',
  spenderAddress: '0xspender',
  token: {
    address: '0xtoken',
    decimals: 18,
    symbol: 'liquidETH',
    name: 'Liquid ETH',
    isNative: false,
    networkId: 'evm--1',
  },
};

const props: IProps = {
  accountId: 'account-a',
  accountAddress: '0xaccount',
  networkId: 'evm--1',
  providerName: 'etherfi',
  protocolVault: '0xvault',
  tokenSymbol: 'eETH',
  balance: '2',
  price: '1',
  initialAmount: '1',
  amountUnit: 'shares',
  withdrawalSafetyPolicy: 'confirm-and-revalidate',
  withdrawAssetsReady: true,
  transactionInputTokenAddress: '0xtoken',
  transactionOutputTokenAddress: '0xoutput',
  showSingleWithdrawPath: true,
  approveTarget,
  protocolInfo: {
    stakeTag: '',
    provider: 'etherfi',
    networkId: 'evm--1',
    symbol: 'eETH',
    vault: '0xvault',
    providerDetail: { name: 'ether.fi', logoURI: '' },
    withdrawApprove: { tokenAddress: '0xtoken' },
  },
  actionGuard: {
    loading: false,
    blocked: false,
    verifyBeforeAction: mockVerify,
  },
  onConfirm: mockConfirm,
};

function renderWithSuspendingAddressChange() {
  const suspended = new Promise<never>(() => undefined);
  const committedAddresses: string[] = [];
  let suspendedRenders = 0;

  function CommitMarker({ address }: { address: string }) {
    useLayoutEffect(() => {
      committedAddresses.push(address);
    }, [address]);
    return null;
  }

  function SuspendAfterWithdraw({ suspend }: { suspend: boolean }) {
    if (suspend) {
      suspendedRenders += 1;
      throw suspended;
    }
    return null;
  }

  function App() {
    const [view, setView] = useState({
      address: '0xaccount',
      suspend: false,
    });
    return (
      <>
        <button
          type="button"
          onClick={() =>
            startTransition(() =>
              setView({ address: '0xother', suspend: true }),
            )
          }
        >
          Suspend address B
        </button>
        <button
          type="button"
          onClick={() => setView({ address: '0xother', suspend: false })}
        >
          Commit address B
        </button>
        <Suspense fallback={<span>Suspended</span>}>
          <UniversalWithdraw
            {...props}
            accountAddress={view.address}
            approveTarget={undefined}
          />
          <CommitMarker address={view.address} />
          <SuspendAfterWithdraw suspend={view.suspend} />
        </Suspense>
      </>
    );
  }

  return {
    screen: render(<App />),
    committedAddresses,
    getSuspendedRenders: () => suspendedRenders,
  };
}

async function openApproval(screen: ReturnType<typeof render>) {
  const button = await screen.findByRole(
    'button',
    { name: 'global.approve' },
    { timeout: 5000 },
  );
  await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(2), {
    timeout: 5000,
  });
  await waitFor(() => expect(mockCheckAmount).toHaveBeenCalled(), {
    timeout: 5000,
  });
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
    timeout: 5000,
  });
  fireEvent.click(button);
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
  const params = mockNavigate.mock.calls[0][0];
  mockVerify.mockClear();
  return params;
}

async function beginApproval(screen: ReturnType<typeof render>) {
  const params = await openApproval(screen);
  act(() => {
    params.onSuccess([{ decodedTx: { txid: 'synthetic' } }]);
  });
  await waitFor(() => expect(mockFetchAllowance).toHaveBeenCalledTimes(2));
}

async function handOffWithdrawal(screen: ReturnType<typeof render>) {
  const button = await screen.findByRole(
    'button',
    { name: 'global.withdraw' },
    { timeout: 5000 },
  );
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
    timeout: 5000,
  });
  fireEvent.click(button);
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '',
    ),
  );
  const sendCurrent = mockConfirm.mock.calls[0][0].isSendCurrent;
  expect(sendCurrent).toEqual(expect.any(Function));
  return () => sendCurrent?.() ?? false;
}

function FormWithRealSingleWithdraw({
  accountAddress = '0xaccount',
  actionGuard = props.actionGuard,
}: {
  accountAddress?: string;
  actionGuard?: IProps['actionGuard'];
}) {
  const withdraw = useUniversalWithdraw({
    accountId: 'account-a',
    networkId: 'evm--1',
  });
  return (
    <UniversalWithdraw
      {...props}
      accountAddress={accountAddress}
      actionGuard={actionGuard}
      onConfirm={(params) =>
        withdraw({
          amount: params.amount,
          withdrawAll: params.withdrawAll,
          symbol: 'eETH',
          provider: 'etherfi',
          protocolVault: '0xvault',
          inputTokenAddress: '0xtoken',
          outputTokenAddress: '0xoutput',
          withdrawType: params.withdrawType,
          stakingInfo: {
            label: EEarnLabels.Withdraw,
            protocol: 'etherfi',
            tags: ['withdraw'],
          },
          isActionCurrent: params.isActionCurrent,
          isSendCurrent: params.isSendCurrent,
          isResultCurrent: params.isResultCurrent,
          taskAccountAddress: params.taskAccountAddress,
          workflowHandoff: params.workflowHandoff,
          onSuccess: mockWithdrawSuccess,
        })
      }
    />
  );
}

const lockClaimToken = {
  uniqueKey: 'lock-claim',
  address: '0xclaim',
  decimals: 18,
  isNative: false,
  logoURI: '',
  name: 'Claim token',
  symbol: 'CLAIM',
  totalSupply: '0',
  riskLevel: 0,
  coingeckoId: '',
  networkId: 'evm--1',
};
const lockClaimTip = {
  type: 'info',
  text: { text: 'Claim the previous withdrawal first' },
  button: {
    type: 'claim',
    text: { text: 'Claim' },
    disabled: false,
    data: { balance: '1', token: { info: lockClaimToken } },
  },
};
const lockCancelTip = {
  type: 'warning',
  text: { text: 'A withdrawal is already queued' },
  button: {
    type: EStakingActionType.CancelWithdrawal,
    text: { text: 'Cancel withdrawal' },
    disabled: false,
  },
};
// The vault-details lock as the protocol details page passes it
const lockedFooterAction: IProps['footerActionOverride'] = {
  text: 'global.withdraw',
  onPress: jest.fn(),
  disabled: true,
};

// Kept outside the render, so a handler that missed a lock change stays stale
const lockProtocolInfo: IProps['protocolInfo'] = {
  stakeTag: '',
  provider: 'etherfi',
  networkId: 'evm--1',
  symbol: 'eETH',
  vault: '0xvault',
  providerDetail: { name: 'ether.fi', logoURI: '' },
  withdrawApprove: { tokenAddress: '0xtoken' },
  earnAccount: {
    accountId: 'earn-account',
    networkId: 'evm--1',
    accountAddress: '0xaccount',
    account: {
      id: 'earn-account',
      name: 'Account',
      type: undefined,
      path: '',
      coinType: '60',
      impl: 'evm',
      pub: '',
      address: '0xaccount',
      addressDetail: {
        isValid: true,
        networkId: 'evm--1',
        address: '0xaccount',
        baseAddress: '0xaccount',
        normalizedAddress: '0xaccount',
        displayAddress: '0xaccount',
        allowEmptyAddress: false,
      },
    },
  },
};
const lockTokenInfo: IProps['tokenInfo'] = {
  accountId: 'account-a',
  networkId: 'evm--1',
  provider: 'etherfi',
  vault: '0xvault',
  balanceParsed: '2',
  token: lockClaimToken,
  price: '1',
};

function renderLockForm(footerActionOverride?: IProps['footerActionOverride']) {
  return (
    <UniversalWithdraw
      {...props}
      approveTarget={undefined}
      footerActionOverride={footerActionOverride}
      protocolInfo={lockProtocolInfo}
      tokenInfo={lockTokenInfo}
    />
  );
}

describe('UniversalWithdraw share approval continuation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    platformEnv.isNative = false;
    mockPhoneWithdraw.current = false;
    mockClaimLoading.current = false;
    mockAssertEarnApproval.mockReset().mockResolvedValue();
    mockHandleWithdraw.mockReset().mockResolvedValue();
    mockAllowanceValue.current = '0';
    mockRouteFocus.current = true;
    mockShowTransactionSection.current = false;
    mockEstimateResult = undefined;
    mockFetchAllowance.mockReset();
    mockSignMessage.mockReset();
    mockPriceImpact.mockReset();
    mockHighPriceDialog.mockReset();
    mockEstimateRequest = undefined;
    mockEstimateRun = undefined;
    mockRunEstimateOnDepsChange = false;
    mockEstimateFee.mockResolvedValue({});
    mockGetWithdrawWays.mockReset().mockResolvedValue(undefined);
    mockFeeSponsored.current = false;
    mockFeeShortfall.current = {
      isFeeShort: false,
      refresh: () => undefined,
    };
    mockFeeWays.current = {
      visible: false,
      active: false,
      phase: 'idle',
      purpose: 'fee',
      run: () => mockFeeWaysRun(),
    };
    mockVerify.mockResolvedValue(true);
    mockRiskAccepted.mockResolvedValue(true);
    mockConfirm.mockResolvedValue(true);
    mockNavigate.mockResolvedValue(undefined);
    mockGetAccount.mockResolvedValue({ address: '0xaccount' });
    mockBuildUnstake.mockResolvedValue({
      tx: { from: '0xaccount', to: '0xtarget', value: '0x0', data: '0x' },
    });
    mockBuildInternal.mockResolvedValue({
      from: '0xaccount',
      to: '0xtarget',
      value: '0x0',
      data: '0x',
    });
    mockAddEarnOrder.mockResolvedValue(undefined);
    mockWaitForStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    mockCheckAmount.mockResolvedValue({ code: 0, data: { alerts: [] } });
    mockQuote.mockResolvedValue({
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
            },
          ],
        },
      },
    });
  });

  it('prefetches the other path for display and still waits for a fresh quote before sending', async () => {
    const pending = deferred<unknown>();
    const quote = {
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
            },
            {
              withdrawType: 'instant',
              title: { text: 'Instant' },
              description: { text: '1' },
            },
          ],
        },
      },
    };
    let instantRequests = 0;
    mockQuote.mockImplementation(async (...args: unknown[]) => {
      const request = args[0] as { withdrawType?: string };
      if (request.withdrawType === 'instant') {
        instantRequests += 1;
        if (instantRequests === 2) return pending.promise;
        return {
          withdrawPath: {
            data: {
              confirmBoxes: [
                quote.withdrawPath.data.confirmBoxes[0],
                {
                  ...quote.withdrawPath.data.confirmBoxes[1],
                  description: { text: '1.2345' },
                },
              ],
            },
          },
        };
      }
      return quote;
    });
    const screen = render(
      <UniversalWithdraw {...props} approveTarget={undefined} />,
    );
    await waitFor(() => expect(instantRequests).toBe(1), { timeout: 5000 });
    expect(
      mockQuote.mock.calls.every(
        ([request]) => Number((request as { amount: string }).amount) > 0,
      ),
    ).toBe(true);
    fireEvent.click(screen.getByText('Instant'));
    await waitFor(() => expect(instantRequests).toBe(2), { timeout: 5000 });
    const button = screen.getByRole('button', { name: 'global.withdraw' });
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(screen.getByTestId('summary-outcome').textContent).toBe('1.2345');
    fireEvent.click(button);
    expect(mockConfirm).not.toHaveBeenCalled();
    await act(async () => pending.resolve(quote));
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
  });

  it.each([
    ['desktop', false, false],
    ['native with the sheet on', true, true],
    ['native with the sheet off', true, false],
  ] as const)(
    'disables a withdrawal immediately when the typed amount exceeds the displayed balance on %s',
    async (_layout, isNative, phoneWithdraw) => {
      platformEnv.isNative = isNative;
      mockPhoneWithdraw.current = phoneWithdraw;
      const screen = render(
        <UniversalWithdraw
          {...props}
          offerSwitch={<div>Selected protocol</div>}
          approveTarget={undefined}
          initialAmount={undefined}
        />,
      );
      const input = screen.getByLabelText('amount');
      fireEvent.change(input, { target: { value: '2.1' } });
      const error = screen.getByText(ETranslations.earn_insufficient_balance);
      expect(
        input.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        error.compareDocumentPosition(screen.getByText('Selected protocol')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      const button = screen.getByRole('button', { name: 'global.withdraw' });
      expect(button.hasAttribute('disabled')).toBe(true);
      fireEvent.click(button);
      expect(mockConfirm).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    },
  );

  // QA 049: the result and the server's notes stood for an amount no one holds
  it('says nothing of what an amount over the balance would bring', async () => {
    mockQuote.mockResolvedValue({
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
            },
          ],
          tip: { type: 'info', text: { text: 'Funds wait 7 days' } },
        },
      },
    });
    const screen = render(renderLockForm());
    await screen.findByTestId('earn-withdraw-form-tip', undefined, {
      timeout: 5000,
    });
    expect(screen.getByTestId('summary-outcome').textContent).toBe('1');
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '999' },
    });
    expect(
      screen.getByText(ETranslations.earn_insufficient_balance),
    ).toBeTruthy();
    expect(screen.queryByTestId('earn-withdraw-form-tip')).toBeNull();
    expect(screen.getByTestId('summary-outcome').textContent).toBe('');
  });

  // QA 096: read from the current answer alone, the tips left with every
  // keystroke and came back a second later, the rows under them jumping
  it('keeps the tips of the answer on screen, held, while the next answer is on its way', async () => {
    const quote = {
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
              tip: lockCancelTip,
            },
          ],
          tip: { type: 'info', text: { text: 'Funds wait 7 days' } },
        },
      },
    };
    mockQuote.mockResolvedValue(quote);
    const screen = render(renderLockForm());
    const cancel = await screen.findByRole(
      'button',
      { name: 'Cancel withdrawal' },
      { timeout: 5000 },
    );
    expect(cancel.hasAttribute('disabled')).toBe(false);

    const next = deferred<unknown>();
    mockQuote.mockReturnValue(next.promise);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '0.5' },
    });
    // Still there, and taking no press, as a held way takes none (WD-04)
    expect(screen.getByTestId('earn-withdraw-form-tip').textContent).toContain(
      'Funds wait 7 days',
    );
    expect(screen.getByTestId('earn-withdraw-path-tip').textContent).toContain(
      'A withdrawal is already queued',
    );
    expect(
      screen
        .getByRole('button', { name: 'Cancel withdrawal' })
        .hasAttribute('disabled'),
    ).toBe(true);
    await act(async () => next.resolve(quote));
    await waitFor(
      () =>
        expect(
          screen
            .getByRole('button', { name: 'Cancel withdrawal' })
            .hasAttribute('disabled'),
        ).toBe(false),
      { timeout: 5000 },
    );
  });

  it('keeps the typed decimal and normalizes a leading decimal point', () => {
    const screen = render(
      <UniversalWithdraw
        {...props}
        approveTarget={undefined}
        initialAmount={undefined}
      />,
    );
    const input = screen.getByLabelText('amount') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '.5' } });
    expect(input.value).toBe('0.5');
    fireEvent.change(input, { target: { value: '1.' } });
    expect(input.value).toBe('1.');
  });

  it('does not open an approval when the registered target validation fails', async () => {
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockAssertEarnApproval.mockRejectedValue(new Error('invalid target'));
    const screen = render(<UniversalWithdraw {...props} />);
    const button = await screen.findByRole('button', {
      name: 'global.approve',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockAssertEarnApproval).toHaveBeenCalled());
    expect(mockAssertEarnApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'account-a',
        expectedAccountAddress: '0xaccount',
        tokenAddress: '0xtoken',
        spenderAddress: '0xspender',
        action: 'unstake',
      }),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not open approval when the same account changes address during validation', async () => {
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const validation = deferred<void>();
    mockAssertEarnApproval.mockReturnValue(validation.promise);
    const screen = render(<UniversalWithdraw {...props} />);
    const button = await screen.findByRole('button', {
      name: 'global.approve',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockAssertEarnApproval).toHaveBeenCalled());
    mockGetAccount.mockResolvedValue({ address: '0xother' });
    await act(async () => validation.resolve());
    await waitFor(() =>
      expect(button.getAttribute('data-loading')).toBe('false'),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('shows only the current receive quote and does not reload it during amount validation', async () => {
    const makeQuote = (amount: string) => ({
      receive: { title: { text: 'Receive' }, description: { text: amount } },
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
            },
          ],
        },
      },
    });
    mockQuote.mockResolvedValue(makeQuote('old'));
    const screen = render(<UniversalWithdraw {...props} />);
    const preview = screen.getByTestId('receive-preview');
    await waitFor(
      () => expect(preview.getAttribute('data-value')).toBe('old'),
      { timeout: 5000 },
    );
    await waitFor(
      () =>
        expect(
          screen
            .getByRole('button', { name: 'global.approve' })
            .hasAttribute('disabled'),
        ).toBe(false),
      { timeout: 5000 },
    );
    const quote = deferred<unknown>();
    const check = deferred<unknown>();
    mockQuote.mockReturnValueOnce(quote.promise);
    mockCheckAmount.mockReturnValueOnce(check.promise);
    screen.rerender(
      <UniversalWithdraw {...props} transactionOutputTokenAddress="0xother" />,
    );
    expect(preview.getAttribute('data-loading')).toBe('true');
    expect(preview.getAttribute('data-value')).toBe('');
    await waitFor(
      () =>
        expect(mockQuote).toHaveBeenCalledWith(
          expect.objectContaining({ outputTokenAddress: '0xother' }),
        ),
      { timeout: 5000 },
    );
    await act(async () => quote.resolve(makeQuote('new')));
    await waitFor(
      () =>
        expect(mockCheckAmount).toHaveBeenCalledWith(
          expect.objectContaining({ outputTokenAddress: '0xother' }),
        ),
      { timeout: 5000 },
    );
    expect(preview.getAttribute('data-loading')).toBe('false');
    expect(preview.getAttribute('data-value')).toBe('new');
    await act(async () => check.resolve({ code: 0, data: { alerts: [] } }));
    expect(preview.getAttribute('data-loading')).toBe('false');
  });

  it('keeps approval loading across quote and amount checks after changing the output token', async () => {
    const screen = render(<UniversalWithdraw {...props} />);
    const button = await screen.findByRole('button', {
      name: 'global.approve',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    const quote = deferred<unknown>();
    const check = deferred<unknown>();
    mockQuote.mockReturnValueOnce(quote.promise);
    mockCheckAmount.mockReturnValueOnce(check.promise);
    screen.rerender(
      <UniversalWithdraw {...props} transactionOutputTokenAddress="0xother" />,
    );
    await waitFor(
      () =>
        expect(mockQuote).toHaveBeenCalledWith(
          expect.objectContaining({ outputTokenAddress: '0xother' }),
        ),
      { timeout: 5000 },
    );
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('data-loading')).toBe('true');
    await act(async () =>
      quote.resolve({
        withdrawPath: {
          data: {
            confirmBoxes: [
              {
                withdrawType: 'queued',
                title: { text: 'Queued' },
                description: { text: '1' },
              },
            ],
          },
        },
      }),
    );
    await waitFor(
      () =>
        expect(mockCheckAmount).toHaveBeenCalledWith(
          expect.objectContaining({ outputTokenAddress: '0xother' }),
        ),
      { timeout: 5000 },
    );
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('data-loading')).toBe('true');
    await act(async () => check.resolve({ code: 0, data: { alerts: [] } }));
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    expect(button.getAttribute('data-loading')).toBe('false');
  });

  it('does not revive an old quote when switching back and the new request fails', async () => {
    const oldQuote = {
      receive: { title: { text: 'Receive' }, description: { text: 'old' } },
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
            },
          ],
        },
      },
    };
    mockQuote.mockResolvedValue(oldQuote);
    const screen = render(<UniversalWithdraw {...props} />);
    const preview = screen.getByTestId('receive-preview');
    const button = await screen.findByRole('button', {
      name: 'global.approve',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    expect(preview.getAttribute('data-value')).toBe('old');

    const otherQuote = deferred<unknown>();
    mockQuote.mockReturnValueOnce(otherQuote.promise);
    screen.rerender(
      <UniversalWithdraw {...props} transactionOutputTokenAddress="0xother" />,
    );
    await waitFor(
      () =>
        expect(mockQuote).toHaveBeenCalledWith(
          expect.objectContaining({ outputTokenAddress: '0xother' }),
        ),
      { timeout: 5000 },
    );
    const quoteCount = mockQuote.mock.calls.length;
    mockQuote.mockRejectedValueOnce(new Error('quote unavailable'));
    screen.rerender(<UniversalWithdraw {...props} />);
    await waitFor(
      () => expect(mockQuote).toHaveBeenCalledTimes(quoteCount + 1),
      {
        timeout: 5000,
      },
    );
    await waitFor(() =>
      expect(preview.getAttribute('data-loading')).toBe('false'),
    );
    expect(preview.getAttribute('data-value')).toBe('');
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();

    await act(async () => otherQuote.resolve({}));
    expect(preview.getAttribute('data-value')).toBe('');
    expect(button.hasAttribute('disabled')).toBe(true);

    mockQuote.mockResolvedValue({
      ...oldQuote,
      receive: { title: { text: 'Receive' }, description: { text: 'fresh' } },
    });
    screen.rerender(
      <UniversalWithdraw {...props} transactionOutputTokenAddress="0xother" />,
    );
    screen.rerender(<UniversalWithdraw {...props} />);
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    expect(preview.getAttribute('data-value')).toBe('fresh');
  });

  // WD-12: the fee row is pinned over the button and stays there: a
  // placeholder while the latest request runs, a dash after it fails
  it('keeps the fee placeholder for the latest request and supports retry after failure', async () => {
    mockShowTransactionSection.current = true;
    mockEstimateFee.mockResolvedValueOnce({ feeFiatValue: '1' });
    const screen = render(<UniversalWithdraw {...props} />);
    const feeRow = () => screen.getByTestId('earn-withdraw-network-fee');
    const button = await screen.findByRole('button', {
      name: 'global.approve',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    await act(async () => {
      mockEstimateResult = await mockEstimateRequest?.();
    });
    screen.rerender(<UniversalWithdraw {...props} />);
    expect(feeRow().textContent).toBe('global.est_network_fee1');
    // In the footer, over the button, not in the summary
    expect(screen.getByTestId('form-footer').contains(feeRow())).toBe(true);

    screen.rerender(
      <UniversalWithdraw {...props} transactionOutputTokenAddress="0xother" />,
    );
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    expect(feeRow().getAttribute('data-loading')).toBe('true');
    expect(feeRow().textContent).toBe('global.est_network_fee');

    const older = deferred<unknown>();
    const newer = deferred<unknown>();
    mockEstimateFee
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    const olderRequest = mockEstimateRequest?.();
    const newerRequest = mockEstimateRequest?.();
    await waitFor(() => expect(mockEstimateFee).toHaveBeenCalledTimes(3));
    await act(async () => {
      older.resolve(Promise.reject(new Error('old fee failure')));
      await expect(olderRequest).rejects.toThrow('old fee failure');
    });
    expect(feeRow().getAttribute('data-loading')).toBe('true');
    await act(async () => {
      newer.resolve(Promise.reject(new Error('fee failure')));
      await expect(newerRequest).rejects.toThrow('fee failure');
    });
    expect(feeRow().getAttribute('data-loading')).toBe('false');
    // OK-69218: the estimate that failed says so in its row, with Retry
    expect(feeRow().textContent).toBe('global.est_network_feeglobal.retry');

    const retry = deferred<unknown>();
    mockEstimateFee.mockReturnValueOnce(retry.promise);
    act(() => {
      fireEvent.click(
        within(feeRow()).getByRole('button', { name: 'global.retry' }),
      );
    });
    await waitFor(() =>
      expect(feeRow().getAttribute('data-loading')).toBe('true'),
    );
    expect(within(feeRow()).queryByRole('button')).toBeNull();
    await act(async () => {
      retry.resolve({ feeFiatValue: '2' });
      mockEstimateResult = await mockEstimateRun;
    });
    screen.rerender(
      <UniversalWithdraw {...props} transactionOutputTokenAddress="0xother" />,
    );
    expect(feeRow().getAttribute('data-loading')).toBe('false');
    expect(feeRow().textContent).toBe('global.est_network_fee2');
  });

  it('keeps the approval and withdrawal steps visible through confirmation and cancellation', async () => {
    const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
    const withdrawal = deferred<boolean>();
    mockWaitForStatus.mockReturnValue(receipt.promise);
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    mockConfirm.mockReturnValue(withdrawal.promise);
    const screen = render(<UniversalWithdraw {...props} />);
    const params = await openApproval(screen);
    expect(
      screen.getByTestId('withdraw-progress').getAttribute('data-step'),
    ).toBe('0');
    act(() => params.onSuccess([{ decodedTx: { txid: 'synthetic' } }]));
    mockAllowanceValue.current = '2';
    screen.rerender(<UniversalWithdraw {...props} />);
    expect(
      screen.getByTestId('withdraw-progress').getAttribute('data-step'),
    ).toBe('0');
    await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Success));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(
      screen.getByTestId('withdraw-progress').getAttribute('data-step'),
    ).toBe('1');
    await act(async () => withdrawal.resolve(false));
    expect(
      screen.getByTestId('withdraw-progress').getAttribute('data-step'),
    ).toBe('1');
    mockRouteFocus.current = false;
    screen.rerender(<UniversalWithdraw {...props} />);
    expect(
      screen.getByTestId('withdraw-progress').getAttribute('data-step'),
    ).toBe('1');
    mockRouteFocus.current = true;
    mockAllowanceValue.current = '0';
    screen.rerender(<UniversalWithdraw {...props} />);
    expect(
      screen.getByTestId('withdraw-progress').getAttribute('data-step'),
    ).toBe('0');
    mockAllowanceValue.current = '2';
    screen.rerender(<UniversalWithdraw {...props} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '0.5' },
    });
    expect(screen.queryByTestId('withdraw-progress')).toBeNull();
  });

  it('does not carry approval progress across an account switch and return', async () => {
    const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitForStatus.mockReturnValue(receipt.promise);
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(<UniversalWithdraw {...props} />);
    const params = await openApproval(screen);
    act(() => params.onSuccess([{ decodedTx: { txid: 'synthetic' } }]));
    mockAllowanceValue.current = '2';
    screen.rerender(<UniversalWithdraw {...props} />);
    expect(
      screen.getByTestId('withdraw-progress').getAttribute('data-step'),
    ).toBe('0');
    screen.rerender(
      <UniversalWithdraw
        {...props}
        accountId="account-b"
        accountAddress="0xother"
        approveTarget={{ ...approveTarget, accountId: 'account-b' }}
      />,
    );
    screen.rerender(<UniversalWithdraw {...props} />);
    expect(screen.queryByTestId('withdraw-progress')).toBeNull();
    await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Success));
    expect(screen.queryByTestId('withdraw-progress')).toBeNull();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('clears pending progress after a confirmed failed approval', async () => {
    const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitForStatus.mockReturnValue(receipt.promise);
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(<UniversalWithdraw {...props} />);
    const params = await openApproval(screen);
    act(() => params.onSuccess([{ decodedTx: { txid: 'synthetic' } }]));
    mockAllowanceValue.current = '2';
    screen.rerender(<UniversalWithdraw {...props} />);
    await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Failed));
    expect(screen.queryByTestId('withdraw-progress')).toBeNull();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('does not mark an unknown approval as completed', async () => {
    const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitForStatus.mockReturnValue(receipt.promise);
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(<UniversalWithdraw {...props} />);
    const params = await openApproval(screen);
    act(() => params.onSuccess([{ decodedTx: { txid: 'synthetic' } }]));
    mockAllowanceValue.current = '2';
    screen.rerender(<UniversalWithdraw {...props} />);
    await act(async () => receipt.resolve(undefined));
    expect(
      screen.getByTestId('withdraw-progress').getAttribute('data-step'),
    ).toBe('0');
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('does not repeat a legacy fee estimate when the quote finishes without changing the request', async () => {
    mockRunEstimateOnDepsChange = true;
    const quote = deferred<unknown>();
    mockQuote.mockReturnValue(quote.promise);
    render(
      <UniversalWithdraw
        {...props}
        providerName="pendle"
        withdrawalSafetyPolicy={undefined}
        amountUnit={undefined}
        approveTarget={undefined}
        showSingleWithdrawPath={false}
      />,
    );
    await waitFor(() => expect(mockQuote).toHaveBeenCalled(), {
      timeout: 5000,
    });
    await waitFor(() => expect(mockEstimateFee).toHaveBeenCalledTimes(1));
    await act(async () => quote.resolve({}));
    await waitFor(() => expect(mockQuote).toHaveReturned());
    expect(mockEstimateFee).toHaveBeenCalledTimes(1);
  });

  it('re-estimates when an external wallet changes address with the same account ID', async () => {
    mockRunEstimateOnDepsChange = true;
    mockQuote.mockReturnValue(new Promise(() => undefined));
    const estimateProps: IProps = {
      ...props,
      providerName: 'native',
      withdrawalSafetyPolicy: undefined,
      amountUnit: undefined,
      approveTarget: undefined,
      showSingleWithdrawPath: false,
    };
    const screen = render(<UniversalWithdraw {...estimateProps} />);
    await waitFor(() => expect(mockEstimateFee).toHaveBeenCalledTimes(1));
    mockGetAccount.mockResolvedValue({ address: '0xother' });
    screen.rerender(
      <UniversalWithdraw {...estimateProps} accountAddress="0xother" />,
    );
    await waitFor(() => expect(mockEstimateFee).toHaveBeenCalledTimes(2));
    expect(mockEstimateFee).toHaveBeenLastCalledWith(
      expect.objectContaining({ accountAddress: '0xother' }),
    );
  });

  it('does not estimate using an account address that differs from the displayed wallet', async () => {
    mockRunEstimateOnDepsChange = true;
    mockQuote.mockReturnValue(new Promise(() => undefined));
    render(
      <UniversalWithdraw
        {...props}
        accountAddress="0xother"
        providerName="native"
        withdrawalSafetyPolicy={undefined}
        amountUnit={undefined}
        approveTarget={undefined}
        showSingleWithdrawPath={false}
      />,
    );
    await waitFor(() => expect(mockGetAccount).toHaveBeenCalled());
    await act(async () => Promise.resolve());
    expect(mockEstimateFee).not.toHaveBeenCalled();
  });

  it('re-estimates when Max changes the withdrawal mode without changing its amount', async () => {
    mockRunEstimateOnDepsChange = true;
    mockQuote.mockReturnValue(new Promise(() => undefined));
    const screen = render(
      <UniversalWithdraw
        {...props}
        initialAmount="2"
        providerName="stakefish"
        tokenSymbol="ETH"
        withdrawalSafetyPolicy={undefined}
        amountUnit={undefined}
        approveTarget={undefined}
        showSingleWithdrawPath={false}
      />,
    );
    await waitFor(() => expect(mockEstimateFee).toHaveBeenCalledTimes(1));
    expect(mockEstimateFee).toHaveBeenLastCalledWith(
      expect.objectContaining({ amount: '2', withdrawAll: false }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'max' }));
    await waitFor(() => expect(mockEstimateFee).toHaveBeenCalledTimes(2));
    expect(mockEstimateFee).toHaveBeenLastCalledWith(
      expect.objectContaining({ amount: '2', withdrawAll: true }),
    );
  });

  it('runs Stakefish full-withdrawal signing inside the withdrawal task', async () => {
    const sign = { signature: 'signature', message: 'message' };
    mockBuildUnstake.mockResolvedValue({
      tx: { from: '0xaccount', to: '0xtarget', value: '0x0', data: '0x' },
      orderId: 'stakefish-order',
    });
    mockSignMessage.mockImplementation(async () => {
      expect(mockWorkflowCreation).toHaveBeenCalledTimes(1);
      return sign;
    });
    function StakefishForm() {
      const withdraw = useUniversalWithdraw({
        accountId: 'account-a',
        networkId: 'evm--1',
      });
      return (
        <UniversalWithdraw
          {...props}
          providerName="stakefish"
          tokenSymbol="ETH"
          identity="validator"
          withdrawalSafetyPolicy={undefined}
          amountUnit={undefined}
          approveTarget={undefined}
          showSingleWithdrawPath={false}
          onConfirm={(params) =>
            withdraw({
              amount: params.amount,
              withdrawAll: params.withdrawAll,
              symbol: 'ETH',
              provider: 'stakefish',
              identity: 'validator',
              stakingInfo: {
                label: EEarnLabels.Withdraw,
                protocol: 'stakefish',
                tags: [],
              },
              taskAccountAddress: params.taskAccountAddress,
              isActionCurrent: params.isActionCurrent,
              isSendCurrent: params.isSendCurrent,
              isResultCurrent: params.isResultCurrent,
              isTaskIntentCurrent: params.isTaskIntentCurrent,
              workflowHandoff: params.workflowHandoff,
            })
          }
        />
      );
    }
    const screen = render(<StakefishForm />);
    fireEvent.click(screen.getByRole('button', { name: 'max' }));
    const button = await screen.findByRole('button', {
      name: 'global.withdraw',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockSignMessage).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: '0xaccount' }),
    );
    expect(mockBuildUnstake).toHaveBeenCalledWith(
      expect.objectContaining({
        withdrawAll: true,
        signature: sign.signature,
        message: sign.message,
      }),
    );
    expect(
      mockWorkflowCreation.mock.calls[0][0].steps.map(({ id }) => id),
    ).toEqual(['signWithdrawal', 'build', 'withdraw']);
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    const confirmation = mockNavigate.mock.calls[0][0];
    await expect(confirmation.onBeforeSend?.()).resolves.toBeUndefined();
    await act(async () =>
      confirmation.onSuccess([{ decodedTx: { txid: 'withdraw-tx' } }]),
    );
    await waitFor(() => expect(mockAddEarnOrder).toHaveBeenCalledTimes(1));
  });

  it('does not build a Stakefish exit when the validator changes during signing', async () => {
    const signing = deferred<{ signature: string; message: string }>();
    mockSignMessage.mockReturnValue(signing.promise);
    function StakefishForm({ validator }: { validator: string }) {
      const withdraw = useUniversalWithdraw({
        accountId: 'account-a',
        networkId: 'evm--1',
      });
      return (
        <UniversalWithdraw
          {...props}
          providerName="stakefish"
          tokenSymbol="ETH"
          identity={validator}
          withdrawalSafetyPolicy={undefined}
          amountUnit={undefined}
          approveTarget={undefined}
          showSingleWithdrawPath={false}
          onConfirm={(params) =>
            withdraw({
              amount: params.amount,
              withdrawAll: params.withdrawAll,
              symbol: 'ETH',
              provider: 'stakefish',
              identity: validator,
              taskAccountAddress: params.taskAccountAddress,
              isActionCurrent: params.isActionCurrent,
              isTaskIntentCurrent: params.isTaskIntentCurrent,
              workflowHandoff: params.workflowHandoff,
            })
          }
        />
      );
    }
    const screen = render(<StakefishForm validator="validator-a" />);
    fireEvent.click(screen.getByRole('button', { name: 'max' }));
    const button = await screen.findByRole('button', {
      name: 'global.withdraw',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockSignMessage).toHaveBeenCalledTimes(1));
    screen.rerender(<StakefishForm validator="validator-b" />);
    await act(async () =>
      signing.resolve({ signature: 'signed', message: 'message' }),
    );
    await waitFor(() =>
      expect(button.getAttribute('data-loading')).toBe('false'),
    );
    expect(mockBuildUnstake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps the Stakefish confirmation usable after an approval task resets the form', async () => {
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    mockSignMessage.mockResolvedValue({
      signature: 'signed',
      message: 'message',
    });
    mockBuildUnstake.mockResolvedValue({
      tx: { from: '0xaccount', to: '0xtarget', value: '0x0', data: '0x' },
      orderId: 'stakefish-order',
    });
    function StakefishApprovalForm() {
      const withdraw = useUniversalWithdraw({
        accountId: 'account-a',
        networkId: 'evm--1',
      });
      return (
        <UniversalWithdraw
          {...props}
          providerName="stakefish"
          tokenSymbol="ETH"
          identity="validator"
          onConfirm={(params) =>
            withdraw({
              amount: params.amount,
              withdrawAll: params.withdrawAll,
              symbol: 'ETH',
              provider: 'stakefish',
              identity: 'validator',
              stakingInfo: {
                label: EEarnLabels.Withdraw,
                protocol: 'stakefish',
                tags: [],
              },
              taskAccountAddress: params.taskAccountAddress,
              isActionCurrent: params.isActionCurrent,
              isSendCurrent: params.isSendCurrent,
              isResultCurrent: params.isResultCurrent,
              isTaskIntentCurrent: params.isTaskIntentCurrent,
              workflowHandoff: params.workflowHandoff,
            })
          }
        />
      );
    }
    const screen = render(<StakefishApprovalForm />);
    await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
    fireEvent.click(screen.getByRole('button', { name: 'max' }));
    const approval = await openApproval(screen);
    await approval.onBeforeSend?.();
    await act(async () =>
      approval.onSuccess([{ decodedTx: { txid: 'approval-tx' } }]),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    const confirmation = mockNavigate.mock.calls[1][0];
    await expect(confirmation.onBeforeSend?.()).resolves.toBeUndefined();
    await act(async () =>
      confirmation.onSuccess([{ decodedTx: { txid: 'withdraw-tx' } }]),
    );
    await waitFor(() => expect(mockAddEarnOrder).toHaveBeenCalledTimes(1));
    expect(mockWorkflowCreation).toHaveBeenCalledTimes(1);
  });

  it('reuses a Stakefish signature only for the same account and validator', async () => {
    // Ten minutes left on the provider's expiry (STK-10)
    mockSignMessage.mockResolvedValue({
      signature: 'signed',
      message: 'message',
      expiredAt: String(Math.floor(Date.now() / 1000) + 600),
    });
    mockRiskAccepted.mockResolvedValue(false);
    function StakefishForm({
      address,
      validator,
    }: {
      address: string;
      validator: string;
    }) {
      const withdraw = useUniversalWithdraw({
        accountId: 'account-a',
        networkId: 'evm--1',
      });
      return (
        <UniversalWithdraw
          {...props}
          accountAddress={address}
          providerName="stakefish"
          tokenSymbol="ETH"
          identity={validator}
          withdrawalSafetyPolicy={undefined}
          amountUnit={undefined}
          approveTarget={undefined}
          showSingleWithdrawPath={false}
          onConfirm={(params) =>
            withdraw({
              amount: params.amount,
              withdrawAll: params.withdrawAll,
              symbol: 'ETH',
              provider: 'stakefish',
              identity: validator,
              taskAccountAddress: params.taskAccountAddress,
              isTaskIntentCurrent: params.isTaskIntentCurrent,
            })
          }
        />
      );
    }
    const screen = render(
      <StakefishForm address="0xaccount" validator="validator-a" />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'max' }));
    const button = await screen.findByRole('button', {
      name: 'global.withdraw',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockSignMessage).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(button.getAttribute('data-loading')).toBe('false'),
    );
    fireEvent.click(button);
    await waitFor(() =>
      expect(button.getAttribute('data-loading')).toBe('false'),
    );
    expect(mockSignMessage).toHaveBeenCalledTimes(1);

    mockGetAccount.mockResolvedValue({ address: '0xother' });
    screen.rerender(
      <StakefishForm address="0xother" validator="validator-a" />,
    );
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockSignMessage).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(button.getAttribute('data-loading')).toBe('false'),
    );
    screen.rerender(
      <StakefishForm address="0xother" validator="validator-b" />,
    );
    // Another validator is another stake: the amount starts over with it
    // (OK-69809), so all of it is asked for again
    fireEvent.click(screen.getByRole('button', { name: 'max' }));
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockSignMessage).toHaveBeenCalledTimes(3));
    expect(mockSignMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ identity: 'validator-b' }),
    );
  });

  // STK-10: a signature whose expiry is unknown or near is never sent again
  it.each([
    ['has no expiry', undefined],
    ['expires within a minute', 'soon'],
  ])(
    'signs a Stakefish withdrawal again when the kept signature %s',
    async (_case, expiry) => {
      mockSignMessage.mockResolvedValue({
        signature: 'signed',
        message: 'message',
        expiredAt:
          expiry === 'soon'
            ? String(Math.floor(Date.now() / 1000) + 30)
            : undefined,
      });
      mockRiskAccepted.mockResolvedValue(false);
      function StakefishForm() {
        const withdraw = useUniversalWithdraw({
          accountId: 'account-a',
          networkId: 'evm--1',
        });
        return (
          <UniversalWithdraw
            {...props}
            accountAddress="0xaccount"
            providerName="stakefish"
            tokenSymbol="ETH"
            identity="validator-a"
            withdrawalSafetyPolicy={undefined}
            amountUnit={undefined}
            approveTarget={undefined}
            showSingleWithdrawPath={false}
            onConfirm={(params) =>
              withdraw({
                amount: params.amount,
                withdrawAll: params.withdrawAll,
                symbol: 'ETH',
                provider: 'stakefish',
                identity: 'validator-a',
                taskAccountAddress: params.taskAccountAddress,
                isTaskIntentCurrent: params.isTaskIntentCurrent,
              })
            }
          />
        );
      }
      const screen = render(<StakefishForm />);
      fireEvent.click(screen.getByRole('button', { name: 'max' }));
      const button = await screen.findByRole('button', {
        name: 'global.withdraw',
      });
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      fireEvent.click(button);
      await waitFor(() => expect(mockSignMessage).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(button.getAttribute('data-loading')).toBe('false'),
      );
      fireEvent.click(button);
      await waitFor(() => expect(mockSignMessage).toHaveBeenCalledTimes(2));
    },
  );

  it('uses account A for a queued quote when an account B render suspends', async () => {
    jest.useFakeTimers();
    const pending = deferred<unknown>();
    mockQuote.mockReturnValue(pending.promise);
    const { screen, committedAddresses, getSuspendedRenders } =
      renderWithSuspendingAddressChange();
    try {
      expect(mockQuote).not.toHaveBeenCalled();
      fireEvent.click(
        screen.getByRole('button', { name: 'Suspend address B' }),
      );
      expect(getSuspendedRenders()).toBeGreaterThan(0);
      expect(committedAddresses).not.toContain('0xother');
      expect(mockQuote).not.toHaveBeenCalled();

      await act(async () => jest.advanceTimersByTimeAsync(350));

      expect(mockQuote).toHaveBeenCalledTimes(1);
      expect(mockQuote).toHaveBeenCalledWith(
        expect.objectContaining({ accountAddress: '0xaccount' }),
      );
      expect(committedAddresses).not.toContain('0xother');
    } finally {
      screen.unmount();
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('uses account B for a queued quote after account B commits', async () => {
    jest.useFakeTimers();
    const pending = deferred<unknown>();
    mockQuote.mockReturnValue(pending.promise);
    const { screen, committedAddresses } = renderWithSuspendingAddressChange();
    try {
      expect(mockQuote).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Commit address B' }));
      expect(committedAddresses).toContain('0xother');
      expect(mockQuote).not.toHaveBeenCalled();

      await act(async () => jest.advanceTimersByTimeAsync(350));

      expect(mockQuote).toHaveBeenCalledTimes(1);
      expect(mockQuote).toHaveBeenCalledWith(
        expect.objectContaining({ accountAddress: '0xother' }),
      );
    } finally {
      screen.unmount();
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('accepts a pending account A quote while an account B render is suspended', async () => {
    const pending = deferred<unknown>();
    const quote = {
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
            },
          ],
        },
      },
    };
    mockQuote.mockReturnValueOnce(pending.promise).mockResolvedValue(quote);
    const { screen, committedAddresses, getSuspendedRenders } =
      renderWithSuspendingAddressChange();
    await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Suspend address B' }));
    await waitFor(() => expect(getSuspendedRenders()).toBeGreaterThan(0));
    expect(committedAddresses).not.toContain('0xother');
    await act(async () => pending.resolve(quote));

    expect(
      await screen.findByText('Queued', {}, { timeout: 5000 }),
    ).toBeTruthy();
    const button = screen.getByRole('button', { name: 'global.withdraw' });
    await waitFor(
      () => expect(button.getAttribute('data-loading')).toBe('false'),
      {
        timeout: 5000,
      },
    );
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(committedAddresses).not.toContain('0xother');
  });

  it('applies a pending account A amount check while an account B render is suspended', async () => {
    const pending = deferred<unknown>();
    mockCheckAmount.mockReturnValueOnce(pending.promise);
    const { screen, committedAddresses, getSuspendedRenders } =
      renderWithSuspendingAddressChange();
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Suspend address B' }));
    await waitFor(() => expect(getSuspendedRenders()).toBeGreaterThan(0));
    expect(committedAddresses).not.toContain('0xother');
    await act(async () =>
      pending.resolve({ code: 1, message: 'A amount rejected' }),
    );

    expect(await screen.findByText('A amount rejected')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'global.withdraw' });
    await waitFor(() =>
      expect(button.getAttribute('data-loading')).toBe('false'),
    );
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(committedAddresses).not.toContain('0xother');
  });

  it('does not apply an account A amount check after account B commits', async () => {
    const oldCheck = deferred<unknown>();
    const newCheck = deferred<unknown>();
    mockCheckAmount
      .mockReturnValueOnce(oldCheck.promise)
      .mockReturnValueOnce(newCheck.promise);
    const { screen, committedAddresses } = renderWithSuspendingAddressChange();
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Commit address B' }));
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalledTimes(2), {
      timeout: 5000,
    });
    expect(committedAddresses).toContain('0xother');
    await act(async () =>
      oldCheck.resolve({ code: 1, message: 'A amount rejected' }),
    );
    expect(screen.queryByText('A amount rejected')).toBeNull();
    const button = screen.getByRole('button', { name: 'global.withdraw' });
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('data-loading')).toBe('true');

    await act(async () => newCheck.resolve({ code: 0, data: { alerts: [] } }));
    await waitFor(() =>
      expect(button.getAttribute('data-loading')).toBe('false'),
    );
    expect(button.hasAttribute('disabled')).toBe(false);
  });

  it('binds Max withdrawal to the selected share amount even if balance increases', async () => {
    const screen = render(
      <UniversalWithdraw
        {...props}
        approveTarget={undefined}
        maxWithdrawAmountMode="fixed"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'max' }));
    await waitFor(
      () =>
        expect(mockCheckAmount).toHaveBeenCalledWith(
          expect.objectContaining({ amount: '2', withdrawAll: false }),
        ),
      { timeout: 5000 },
    );
    await waitFor(
      () =>
        expect(mockQuote).toHaveBeenCalledWith(
          expect.objectContaining({ amount: '2' }),
        ),
      { timeout: 5000 },
    );
    screen.rerender(
      <UniversalWithdraw
        {...props}
        balance="3"
        approveTarget={undefined}
        maxWithdrawAmountMode="fixed"
      />,
    );
    const button = await screen.findByRole('button', {
      name: 'global.withdraw',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    await act(async () => {
      await mockEstimateRequest?.();
    });
    expect(mockEstimateFee).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '2', withdrawAll: false }),
    );
    fireEvent.click(button);
    await waitFor(() =>
      expect(mockConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ amount: '2', withdrawAll: false }),
      ),
    );
  });

  it('preserves the existing live-balance Max behavior when no fixed mode is selected', async () => {
    const screen = render(
      <UniversalWithdraw
        {...props}
        providerName="native"
        approveTarget={undefined}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'max' }));
    await waitFor(
      () =>
        expect(mockCheckAmount).toHaveBeenCalledWith(
          expect.objectContaining({ amount: '2', withdrawAll: true }),
        ),
      { timeout: 5000 },
    );
    const button = await screen.findByRole('button', {
      name: 'global.withdraw',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    await act(async () => {
      await mockEstimateRequest?.();
    });
    expect(mockEstimateFee).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '2', withdrawAll: true }),
    );
    fireEvent.click(button);
    await waitFor(() =>
      expect(mockConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ amount: '2', withdrawAll: true }),
      ),
    );
  });

  it.each([
    ['.5', '0.5'],
    ['.000000000000000001', '0.000000000000000001'],
  ])(
    'normalizes share input %s without requiring input blur',
    async (input, expected) => {
      const screen = render(
        <UniversalWithdraw
          {...props}
          initialAmount={undefined}
          decimals={18}
          approveTarget={undefined}
          maxWithdrawAmountMode="fixed"
        />,
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: input },
      });
      const button = await screen.findByRole('button', {
        name: 'global.withdraw',
      });
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
        timeout: 5000,
      });
      await waitFor(
        () =>
          expect(mockCheckAmount).toHaveBeenCalledWith(
            expect.objectContaining({ amount: expected }),
          ),
        { timeout: 5000 },
      );
      await waitFor(
        () =>
          expect(mockQuote).toHaveBeenCalledWith(
            expect.objectContaining({ amount: expected }),
          ),
        { timeout: 5000 },
      );
      await act(async () => {
        await mockEstimateRequest?.();
      });
      expect(mockEstimateFee).toHaveBeenCalledWith(
        expect.objectContaining({ amount: expected }),
      );
      fireEvent.click(button);
      await waitFor(() =>
        expect(mockConfirm).toHaveBeenCalledWith(
          expect.objectContaining({ amount: expected }),
        ),
      );
    },
  );

  it('uses the normalized share amount for the approval transaction', async () => {
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(
      <UniversalWithdraw
        {...props}
        initialAmount={undefined}
        maxWithdrawAmountMode="fixed"
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '.5' },
    });
    const button = await screen.findByRole('button', {
      name: 'global.approve',
    });
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalled(), {
      timeout: 5000,
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith(
        expect.objectContaining({
          approvesInfo: [expect.objectContaining({ amount: '0.5' })],
        }),
      ),
    );
  });

  it('continues when blur only normalizes the amount while the action guard is pending', async () => {
    const guard = deferred<boolean>();
    const screen = render(
      <UniversalWithdraw
        {...props}
        initialAmount={undefined}
        approveTarget={undefined}
        maxWithdrawAmountMode="fixed"
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '.5' },
    });
    const button = await screen.findByRole('button', {
      name: 'global.withdraw',
    });
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalled(), {
      timeout: 5000,
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    mockVerify.mockReturnValueOnce(guard.promise);
    fireEvent.click(button);
    await waitFor(() => expect(mockVerify).toHaveBeenCalled());
    fireEvent.blur(screen.getByLabelText('amount'));
    await act(async () => {
      guard.resolve(true);
    });
    await waitFor(() =>
      expect(mockConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ amount: '0.5' }),
      ),
    );
  });

  it('continues an in-flight withdrawal when a changed scope suspends and is discarded', async () => {
    const pending = deferred<boolean>();
    const suspended = new Promise<never>(() => undefined);
    let suspendedRenders = 0;
    const committedAccounts: string[] = [];
    mockConfirm.mockReturnValueOnce(pending.promise);

    function CommitMarker({ accountId }: { accountId: string }) {
      useLayoutEffect(() => {
        committedAccounts.push(accountId);
      }, [accountId]);
      return null;
    }

    function SuspendAfterWithdraw({ suspend }: { suspend: boolean }) {
      if (suspend) {
        suspendedRenders += 1;
        throw suspended;
      }
      return null;
    }

    function App() {
      const [view, setView] = useState({
        accountId: 'account-a',
        suspend: false,
      });
      return (
        <>
          <button
            type="button"
            onClick={() =>
              startTransition(() =>
                setView({ accountId: 'account-b', suspend: true }),
              )
            }
          >
            Suspend account B
          </button>
          <button
            type="button"
            onClick={() => setView({ accountId: 'account-a', suspend: false })}
          >
            Discard account B
          </button>
          <Suspense fallback={<span>Suspended</span>}>
            <UniversalWithdraw
              {...props}
              accountId={view.accountId}
              approveTarget={undefined}
            />
            <CommitMarker accountId={view.accountId} />
            <SuspendAfterWithdraw suspend={view.suspend} />
          </Suspense>
        </>
      );
    }

    const screen = render(<App />);
    const button = await screen.findByRole('button', {
      name: 'global.withdraw',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    const resultCurrent = mockConfirm.mock.calls[0][0].isResultCurrent;
    const actionCurrent = mockConfirm.mock.calls[0][0].isActionCurrent;
    expect(resultCurrent?.()).toBe(true);
    await waitFor(() => expect(actionCurrent?.()).toBe(true));
    expect(button.getAttribute('data-loading')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Suspend account B' }));
    await waitFor(() => expect(suspendedRenders).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: 'Discard account B' }));
    expect(committedAccounts).not.toContain('account-b');
    expect(actionCurrent?.()).toBe(true);
    await act(async () => pending.resolve(true));

    await waitFor(() =>
      expect(button.getAttribute('data-loading')).toBe('false'),
    );
    expect(resultCurrent?.()).toBe(true);
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
  });

  it('continues account A after approval while an account B render is suspended', async () => {
    const allowance = deferred<{ allowanceParsed: string }>();
    const suspended = new Promise<never>(() => undefined);
    const committedAccounts: string[] = [];
    let suspendedRenders = 0;
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockReturnValueOnce(allowance.promise);

    function CommitMarker({ accountId }: { accountId: string }) {
      useLayoutEffect(() => {
        committedAccounts.push(accountId);
      }, [accountId]);
      return null;
    }

    function SuspendAfterWithdraw({ suspend }: { suspend: boolean }) {
      if (suspend) {
        suspendedRenders += 1;
        throw suspended;
      }
      return null;
    }

    function App() {
      const [view, setView] = useState({
        accountId: 'account-a',
        suspend: false,
      });
      return (
        <>
          <button
            type="button"
            onClick={() =>
              startTransition(() =>
                setView({ accountId: 'account-b', suspend: true }),
              )
            }
          >
            Suspend account B
          </button>
          <button
            type="button"
            onClick={() => setView({ accountId: 'account-a', suspend: false })}
          >
            Discard account B
          </button>
          <Suspense fallback={<span>Suspended</span>}>
            <UniversalWithdraw {...props} accountId={view.accountId} />
            <CommitMarker accountId={view.accountId} />
            <SuspendAfterWithdraw suspend={view.suspend} />
          </Suspense>
        </>
      );
    }

    const screen = render(<App />);
    await beginApproval(screen);
    fireEvent.click(screen.getByRole('button', { name: 'Suspend account B' }));
    await waitFor(() => expect(suspendedRenders).toBeGreaterThan(0));
    expect(committedAccounts).not.toContain('account-b');
    expect(screen.queryByText('Suspended')).toBeNull();

    await act(async () => allowance.resolve({ allowanceParsed: '2' }));
    await waitFor(() => expect(mockVerify).toHaveBeenCalled());
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '1' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Discard account B' }));
    expect(committedAccounts).not.toContain('account-b');
  });

  it('does not continue an in-flight withdrawal after the changed scope commits', async () => {
    const pending = deferred<boolean>();
    mockConfirm.mockReturnValueOnce(pending.promise);
    const initial = { ...props, approveTarget: undefined };
    const screen = render(<UniversalWithdraw {...initial} />);
    const button = await screen.findByRole('button', {
      name: 'global.withdraw',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    const resultCurrent = mockConfirm.mock.calls[0][0].isResultCurrent;
    expect(resultCurrent?.()).toBe(true);

    screen.rerender(<UniversalWithdraw {...initial} accountId="account-b" />);
    expect(resultCurrent?.()).toBe(false);
    await act(async () => pending.resolve(true));
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '1',
    );
    await waitFor(() =>
      expect(button.getAttribute('data-loading')).toBe('false'),
    );
  });

  it('keeps the in-flight action current when blur only normalizes the amount', async () => {
    const pending = deferred<boolean>();
    mockConfirm.mockReturnValueOnce(pending.promise);
    const screen = render(
      <UniversalWithdraw
        {...props}
        initialAmount={undefined}
        approveTarget={undefined}
        maxWithdrawAmountMode="fixed"
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '.5' },
    });
    const button = await screen.findByRole('button', {
      name: 'global.withdraw',
    });
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalled(), {
      timeout: 5000,
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    const isCurrent = mockConfirm.mock.calls[0][0].isActionCurrent;
    expect(isCurrent?.()).toBe(true);
    const checkCount = mockCheckAmount.mock.calls.length;
    const quoteCount = mockQuote.mock.calls.length;
    fireEvent.blur(screen.getByLabelText('amount'));
    expect(isCurrent?.()).toBe(true);
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 800));
    });
    expect(mockCheckAmount).toHaveBeenCalledTimes(checkCount);
    expect(mockQuote).toHaveBeenCalledTimes(quoteCount);
    await act(async () => {
      pending.resolve(false);
    });
  });

  it('keeps the send guard valid after the form resets following handoff', async () => {
    const screen = render(
      <UniversalWithdraw {...props} approveTarget={undefined} />,
    );
    const isSendCurrent = await handOffWithdrawal(screen);
    expect(isSendCurrent()).toBe(true);
  });

  it('invalidates the old send guard when the user changes the amount after handoff', async () => {
    const screen = render(
      <UniversalWithdraw
        {...props}
        approveTarget={undefined}
        initialAmount={undefined}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1' },
    });
    const isSendCurrent = await handOffWithdrawal(screen);
    expect(isSendCurrent()).toBe(true);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.5' },
    });
    expect(isSendCurrent()).toBe(false);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '' },
    });
    expect(isSendCurrent()).toBe(false);
  });

  describe.each([
    ['web', false],
    ['native', true],
  ] as const)('withdraw path rows on %s', (_platform, isNative) => {
    beforeEach(() => {
      platformEnv.isNative = isNative;
      mockPhoneWithdraw.current = isNative;
    });

    it('keeps a disabled path claim independent from selection and preserves its tip', async () => {
      const claimToken = {
        uniqueKey: 'path-claim',
        address: '0xclaim',
        decimals: 18,
        isNative: false,
        logoURI: '',
        name: 'Claim token',
        symbol: 'CLAIM',
        totalSupply: '0',
        riskLevel: 0,
        coingeckoId: '',
        networkId: 'evm--1',
      };
      const claimButton = {
        type: 'claim',
        text: { text: 'Claim' },
        disabled: false,
        data: { balance: '1', token: { info: claimToken } },
      };
      mockQuote.mockResolvedValue({
        withdrawPath: {
          data: {
            confirmBoxes: [
              {
                withdrawType: 'instant',
                title: { text: 'Instant' },
                description: { text: '1' },
                subtitle: { text: 'First detail' },
                subtitleDescription: { text: 'Second detail' },
              },
              {
                withdrawType: 'queued',
                title: { text: 'Queued' },
                description: { text: '1' },
                subtitleDescription: { text: 'Queued fee' },
                disabled: true,
                tip: {
                  text: { text: 'Claim the previous withdrawal first' },
                  description: { text: 'Additional claim information' },
                  button: claimButton,
                },
              },
            ],
          },
        },
      });
      const renderForm = () => (
        <UniversalWithdraw
          {...props}
          approveTarget={undefined}
          tokenInfo={{
            accountId: 'account-a',
            networkId: 'evm--1',
            provider: 'etherfi',
            vault: '0xvault',
            balanceParsed: '2',
            token: claimToken,
            price: '1',
          }}
        />
      );
      const screen = render(renderForm());
      const queued = await screen.findByRole('radio', { name: /Queued/ });
      const instant = screen.getByRole('radio', { name: /Instant/ });
      const claim = screen.getByRole('button', { name: 'Claim' });
      expect(queued.getAttribute('aria-disabled')).toBe('true');
      expect(instant.getAttribute('aria-checked')).toBe('true');
      expect(queued.contains(claim)).toBe(false);
      expect(queued.parentElement?.contains(claim)).toBe(true);
      expect(screen.getByText('First detail')).toBeTruthy();
      expect(screen.getByText('Second detail')).toBeTruthy();
      const title = screen.getByText('Instant');
      const timing = screen.getByText('First detail');
      const fee = screen.getByText('Second detail');
      expect(timing.parentElement).toBe(title.parentElement);
      expect(fee.parentElement).toBe(title.parentElement?.parentElement);
      // The held path writes its claim tip in its own row and Claim takes the
      // place of its fee; no page-level notice repeats the tip (D252, P263)
      expect(
        screen.getAllByText('Claim the previous withdrawal first'),
      ).toHaveLength(1);
      expect(
        queued.contains(
          screen.getByText('Claim the previous withdrawal first'),
        ),
      ).toBe(true);
      expect(
        queued.contains(screen.getByText('Additional claim information')),
      ).toBe(true);
      expect(screen.queryByText('Queued fee')).toBeNull();
      fireEvent.click(queued);
      fireEvent.keyDown(claim, { key: 'Enter' });
      fireEvent.keyDown(claim, { key: ' ' });
      expect(instant.getAttribute('aria-checked')).toBe('true');
      expect(mockConfirm).not.toHaveBeenCalled();
      fireEvent.click(claim);
      expect(instant.getAttribute('aria-checked')).toBe('true');
      expect(mockClaimStart).toHaveBeenCalledTimes(1);
      expect(mockConfirm).not.toHaveBeenCalled();
      mockClaimLoading.current = true;
      screen.rerender(renderForm());
      expect(
        screen.getByRole('button', { name: 'Claim' }).hasAttribute('disabled'),
      ).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Claim' }));
      expect(mockClaimStart).toHaveBeenCalledTimes(1);
      mockClaimLoading.current = false;
      claimButton.disabled = true;
      screen.rerender(renderForm());
      expect(
        screen.getByRole('button', { name: 'Claim' }).hasAttribute('disabled'),
      ).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Claim' }));
      expect(mockClaimStart).toHaveBeenCalledTimes(1);
    });

    it('writes the claim tip in a path row that can still be picked and keeps its fee', async () => {
      mockQuote.mockResolvedValue({
        withdrawPath: {
          data: {
            confirmBoxes: [
              {
                withdrawType: 'instant',
                title: { text: 'Instant' },
                description: { text: '1' },
              },
              {
                withdrawType: 'queued',
                title: { text: 'Queued' },
                description: { text: '1' },
                subtitleDescription: { text: 'Queued fee' },
                tip: {
                  text: { text: 'Claim first' },
                  button: lockClaimTip.button,
                },
              },
            ],
          },
        },
      });
      const screen = render(
        <UniversalWithdraw
          {...props}
          approveTarget={undefined}
          tokenInfo={lockTokenInfo}
        />,
      );
      const queued = await screen.findByRole(
        'radio',
        { name: /Queued/ },
        { timeout: 5000 },
      );
      expect(queued.getAttribute('aria-disabled')).toBe('false');
      expect(
        queued.parentElement?.contains(
          screen.getByRole('button', { name: 'Claim' }),
        ),
      ).toBe(true);
      expect(screen.getAllByText('Claim first')).toHaveLength(1);
      expect(queued.contains(screen.getByText('Claim first'))).toBe(true);
      // A path the user can still pick keeps the fee it is chosen by
      expect(queued.contains(screen.getByText('Queued fee'))).toBe(true);
    });

    it('cancels a queued withdrawal from its path row', async () => {
      mockQuote.mockResolvedValue({
        withdrawPath: {
          data: {
            confirmBoxes: [
              {
                withdrawType: 'instant',
                title: { text: 'Instant' },
                description: { text: '1' },
              },
              {
                withdrawType: 'queued',
                title: { text: 'Queued' },
                description: { text: '1' },
                disabled: true,
                tip: lockCancelTip,
              },
            ],
          },
        },
      });
      const findCancel = (screen: ReturnType<typeof render>) =>
        screen.findByRole(
          'button',
          { name: 'Cancel withdrawal' },
          { timeout: 5000 },
        );

      // Without an earn account there is no withdrawal to cancel from here
      const withoutAccount = render(
        <UniversalWithdraw {...props} approveTarget={undefined} />,
      );
      const blocked = await findCancel(withoutAccount);
      expect(blocked.hasAttribute('disabled')).toBe(true);
      fireEvent.click(blocked);
      expect(mockHandleWithdraw).not.toHaveBeenCalled();
      withoutAccount.unmount();

      const screen = render(
        <UniversalWithdraw
          {...props}
          approveTarget={undefined}
          protocolInfo={lockProtocolInfo}
        />,
      );
      const cancel = await findCancel(screen);
      const queued = screen.getByRole('radio', { name: /Queued/ });
      const instant = screen.getByRole('radio', { name: /Instant/ });
      expect(queued.contains(cancel)).toBe(false);
      expect(queued.parentElement?.contains(cancel)).toBe(true);
      expect(cancel.hasAttribute('disabled')).toBe(false);
      fireEvent.click(cancel);
      await waitFor(() => expect(mockHandleWithdraw).toHaveBeenCalledTimes(1));
      expect(mockHandleWithdraw).toHaveBeenCalledWith(
        expect.objectContaining({
          withdrawType: EStakingActionType.CancelWithdrawal,
          protocolInfo: lockProtocolInfo,
          accountId: 'earn-account',
          networkId: 'evm--1',
          symbol: 'eETH',
          provider: 'etherfi',
        }),
      );
      expect(instant.getAttribute('aria-checked')).toBe('true');
      expect(mockConfirm).not.toHaveBeenCalled();

      // No cancel while a withdrawal is running
      const pending = deferred<boolean>();
      mockConfirm.mockReturnValueOnce(pending.promise);
      const withdraw = screen.getByRole('button', {
        name: 'global.withdraw',
      });
      await waitFor(
        () => expect(withdraw.hasAttribute('disabled')).toBe(false),
        { timeout: 5000 },
      );
      fireEvent.click(withdraw);
      await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(
          screen
            .getByRole('button', { name: 'Cancel withdrawal' })
            .hasAttribute('disabled'),
        ).toBe(true),
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel withdrawal' }),
      );
      expect(mockHandleWithdraw).toHaveBeenCalledTimes(1);
      await act(async () => pending.resolve(false));
      await waitFor(() =>
        expect(
          screen
            .getByRole('button', { name: 'Cancel withdrawal' })
            .hasAttribute('disabled'),
        ).toBe(false),
      );
    });

    it('holds Cancel withdrawal and Claim in path rows under a disabled footer override', async () => {
      mockQuote.mockResolvedValue({
        withdrawPath: {
          data: {
            confirmBoxes: [
              {
                withdrawType: 'instant',
                title: { text: 'Instant' },
                description: { text: '1' },
                tip: lockClaimTip,
              },
              {
                withdrawType: 'queued',
                title: { text: 'Queued' },
                description: { text: '1' },
                disabled: true,
                tip: lockCancelTip,
              },
            ],
          },
        },
      });
      const screen = render(renderLockForm(lockedFooterAction));
      const cancel = await screen.findByRole(
        'button',
        { name: 'Cancel withdrawal' },
        { timeout: 5000 },
      );
      const claim = screen.getByRole('button', { name: 'Claim' });
      expect(cancel.hasAttribute('disabled')).toBe(true);
      expect(claim.hasAttribute('disabled')).toBe(true);
      fireEvent.click(cancel);
      fireEvent.click(claim);
      await act(async () => undefined);
      expect(mockHandleWithdraw).not.toHaveBeenCalled();
      expect(mockClaimStart).not.toHaveBeenCalled();

      // An override that can be pressed, such as Connect Wallet, holds
      // nothing
      screen.rerender(
        renderLockForm({ text: 'Connect wallet', onPress: jest.fn() }),
      );
      const openCancel = screen.getByRole('button', {
        name: 'Cancel withdrawal',
      });
      const openClaim = screen.getByRole('button', { name: 'Claim' });
      expect(openCancel.hasAttribute('disabled')).toBe(false);
      expect(openClaim.hasAttribute('disabled')).toBe(false);
      fireEvent.click(openCancel);
      await waitFor(() => expect(mockHandleWithdraw).toHaveBeenCalledTimes(1));
      expect(mockHandleWithdraw).toHaveBeenCalledWith(
        expect.objectContaining({
          withdrawType: EStakingActionType.CancelWithdrawal,
          accountId: 'earn-account',
        }),
      );
      fireEvent.click(openClaim);
      expect(mockClaimStart).toHaveBeenCalledTimes(1);
      expect(mockConfirm).not.toHaveBeenCalled();
    });
  });

  // WD-16: the tips are lines of the form, their actions small buttons on them
  it('holds Cancel withdrawal and Claim on their lines under a disabled footer override, but not an explainer', async () => {
    mockQuote.mockResolvedValue({
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
              tip: lockCancelTip,
            },
          ],
          tip: {
            type: 'info',
            text: { text: 'A liquidity request is required' },
            button: {
              type: 'popup',
              text: { text: 'Detail' },
              data: { description: [{ text: 'Requests settle in turn' }] },
            },
          },
        },
      },
    });
    const screen = render(renderLockForm());
    const cancel = await screen.findByRole(
      'button',
      { name: 'Cancel withdrawal' },
      { timeout: 5000 },
    );
    expect(cancel.hasAttribute('disabled')).toBe(false);
    expect(screen.getByTestId('earn-withdraw-path-tip').textContent).toContain(
      'A withdrawal is already queued',
    );
    expect(screen.getByTestId('earn-withdraw-form-tip').textContent).toContain(
      'A liquidity request is required',
    );

    // A lock that arrives once the tip shows holds its Cancel at once
    screen.rerender(renderLockForm(lockedFooterAction));
    const heldCancel = screen.getByRole('button', {
      name: 'Cancel withdrawal',
    });
    expect(heldCancel.hasAttribute('disabled')).toBe(true);
    fireEvent.click(heldCancel);
    await act(async () => undefined);
    expect(mockHandleWithdraw).not.toHaveBeenCalled();
    // An explainer sends nothing, so the lock leaves it open
    const detail = screen.getByRole('button', { name: 'Detail' });
    expect(detail.hasAttribute('disabled')).toBe(false);
    fireEvent.click(detail);
    expect(mockDialog).toHaveBeenCalledTimes(1);

    screen.rerender(renderLockForm());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel withdrawal' }));
    await waitFor(() => expect(mockHandleWithdraw).toHaveBeenCalledTimes(1));
    screen.unmount();

    // A claim that has no path row of its own shows on its own line
    mockQuote.mockResolvedValue({
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
              tip: lockClaimTip,
            },
          ],
        },
      },
    });
    const claimScreen = render(renderLockForm(lockedFooterAction));
    const heldClaim = await claimScreen.findByRole(
      'button',
      { name: 'Claim' },
      { timeout: 5000 },
    );
    expect(heldClaim.hasAttribute('disabled')).toBe(true);
    expect(
      claimScreen.getByTestId('earn-withdraw-claim-line').textContent,
    ).toContain('Claim the previous withdrawal first');
    fireEvent.click(heldClaim);
    expect(mockClaimStart).not.toHaveBeenCalled();

    claimScreen.rerender(renderLockForm());
    const openClaim = claimScreen.getByRole('button', { name: 'Claim' });
    expect(openClaim.hasAttribute('disabled')).toBe(false);
    fireEvent.click(openClaim);
    expect(mockClaimStart).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('keeps a single-path claim available even when a single path card is hidden', async () => {
    const claimToken = {
      uniqueKey: 'single-claim',
      address: '0xclaim',
      decimals: 18,
      isNative: false,
      logoURI: '',
      name: 'Claim',
      symbol: 'CLAIM',
      totalSupply: '0',
      riskLevel: 0,
      coingeckoId: '',
      networkId: 'evm--1',
    };
    mockQuote.mockResolvedValue({
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
              tip: {
                text: { text: 'Claim first' },
                button: {
                  type: 'claim',
                  text: { text: 'Claim' },
                  data: { balance: '1', token: { info: claimToken } },
                },
              },
            },
          ],
        },
      },
    });
    const screen = render(
      <UniversalWithdraw
        {...props}
        approveTarget={undefined}
        showSingleWithdrawPath={false}
        tokenInfo={{
          accountId: 'account-a',
          networkId: 'evm--1',
          provider: 'etherfi',
          vault: '0xvault',
          balanceParsed: '2',
          token: claimToken,
          price: '1',
        }}
      />,
    );
    const claim = await screen.findByRole(
      'button',
      { name: 'Claim' },
      { timeout: 5000 },
    );
    fireEvent.click(claim);
    expect(mockClaimStart).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('refreshes the share withdrawal quote after the claim success callback', async () => {
    const pending = deferred<unknown>();
    const claimToken = {
      uniqueKey: 'claim-token',
      address: '0xclaim',
      decimals: 18,
      isNative: false,
      logoURI: '',
      name: 'Claim token',
      symbol: 'CLAIM',
      totalSupply: '0',
      riskLevel: 0,
      coingeckoId: '',
      networkId: 'evm--1',
    };
    const quote = {
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
              tip: {
                text: { text: 'Claim first' },
                button: {
                  type: 'claim',
                  text: { text: 'Claim' },
                  data: { balance: '1', token: { info: claimToken } },
                },
              },
            },
            {
              withdrawType: 'instant',
              title: { text: 'Instant' },
              description: { text: '1' },
            },
          ],
        },
      },
    };
    mockQuote.mockResolvedValue(quote);
    const screen = render(
      <UniversalWithdraw
        {...props}
        approveTarget={undefined}
        initialAmount=".5"
        maxWithdrawAmountMode="fixed"
        tokenInfo={{
          accountId: 'account-a',
          networkId: 'evm--1',
          provider: 'etherfi',
          vault: '0xvault',
          balanceParsed: '2',
          token: claimToken,
          price: '1',
        }}
      />,
    );
    const withdrawButton = await screen.findByRole('button', {
      name: 'global.withdraw',
    });
    await waitFor(
      () => expect(withdrawButton.hasAttribute('disabled')).toBe(false),
      { timeout: 5000 },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Claim' }));
    await waitFor(() => expect(mockClaimStart).toHaveBeenCalledTimes(1));
    const quoteCount = mockQuote.mock.calls.length;
    const originalRequest = mockQuote.mock.calls.findLast(
      ([request]) =>
        (request as { withdrawType?: string }).withdrawType === 'queued',
    );
    expect(originalRequest).toEqual([
      expect.objectContaining({
        accountAddress: '0xaccount',
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xvault',
        amount: '0.5',
      }),
    ]);
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    mockQuote.mockReturnValueOnce(pending.promise);
    act(() => mockClaimStart.mock.calls[0][0]?.());
    await waitFor(() =>
      expect(withdrawButton.hasAttribute('disabled')).toBe(true),
    );
    expect(screen.queryByRole('button', { name: 'Claim' })).toBeNull();
    await waitFor(
      () => expect(mockQuote).toHaveBeenCalledTimes(quoteCount + 1),
      {
        timeout: 5000,
      },
    );
    expect(mockQuote.mock.calls[quoteCount]).toEqual(originalRequest);
    await act(async () => pending.resolve(quote));
    await waitFor(() =>
      expect(withdrawButton.hasAttribute('disabled')).toBe(false),
    );
  });

  it('invalidates the old send guard when the user changes the withdrawal path during handoff', async () => {
    const pending = deferred<boolean>();
    mockConfirm.mockReturnValue(pending.promise);
    mockQuote.mockResolvedValue({
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
            },
            {
              withdrawType: 'instant',
              title: { text: 'Instant' },
              description: { text: '1' },
            },
          ],
        },
      },
    });
    const screen = render(
      <UniversalWithdraw {...props} approveTarget={undefined} />,
    );
    const button = await screen.findByRole('button', {
      name: 'global.withdraw',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    const isSendCurrent = mockConfirm.mock.calls[0][0].isSendCurrent;
    expect(isSendCurrent?.()).toBe(true);
    fireEvent.click(screen.getByText('Instant'));
    expect(isSendCurrent?.()).toBe(false);
    await act(async () => pending.resolve(false));
  });

  it.each([
    'account',
    'address',
    'network',
    'provider',
    'vault',
    'identity',
    'input',
    'output',
    'max mode',
  ] as const)(
    'invalidates the old send guard if %s changes and changes back',
    async (scope) => {
      const initial = { ...props, approveTarget: undefined };
      const screen = render(<UniversalWithdraw {...initial} />);
      const isSendCurrent = await handOffWithdrawal(screen);
      expect(isSendCurrent()).toBe(true);
      let changed: Partial<IProps>;
      if (scope === 'account') {
        changed = { accountId: 'account-b', accountAddress: '0xother' };
      } else if (scope === 'address') {
        changed = { accountAddress: '0xother' };
      } else if (scope === 'network') {
        changed = { networkId: 'evm--10' };
      } else if (scope === 'provider') {
        changed = { providerName: 'other-provider' };
      } else if (scope === 'vault') {
        changed = { protocolVault: '0xother-vault' };
      } else if (scope === 'identity') {
        changed = { identity: 'other-position' };
      } else if (scope === 'input') {
        changed = { transactionInputTokenAddress: '0xother-input' };
      } else if (scope === 'max mode') {
        changed = { maxWithdrawAmountMode: 'fixed' };
      } else {
        changed = { transactionOutputTokenAddress: '0xother-output' };
      }
      screen.rerender(<UniversalWithdraw {...initial} {...changed} />);
      screen.rerender(<UniversalWithdraw {...initial} />);
      expect(isSendCurrent()).toBe(false);
    },
  );

  it('invalidates the old send guard after the form unmounts', async () => {
    const screen = render(
      <UniversalWithdraw {...props} approveTarget={undefined} />,
    );
    const isSendCurrent = await handOffWithdrawal(screen);
    expect(isSendCurrent()).toBe(true);
    screen.unmount();
    expect(isSendCurrent()).toBe(false);
  });

  it.each(['disabled', 'footer override'] as const)(
    'blocks the send guard but keeps the result current when %s appears after handoff',
    async (reason) => {
      const initial = { ...props, approveTarget: undefined };
      const screen = render(<UniversalWithdraw {...initial} />);
      const isSendCurrent = await handOffWithdrawal(screen);
      const isResultCurrent = mockConfirm.mock.calls[0][0].isResultCurrent;
      expect(isSendCurrent()).toBe(true);
      expect(isResultCurrent?.()).toBe(true);
      const blocked: Partial<IProps> =
        reason === 'disabled'
          ? { isDisabled: true }
          : {
              footerActionOverride: {
                text: 'Switch account',
                onPress: jest.fn(),
              },
            };
      screen.rerender(<UniversalWithdraw {...initial} {...blocked} />);
      expect(isSendCurrent()).toBe(false);
      expect(isResultCurrent?.()).toBe(true);
    },
  );

  it('invalidates the send guard when the synchronous protocol guard blocks', async () => {
    let allowed = true;
    const screen = render(
      <UniversalWithdraw
        {...props}
        approveTarget={undefined}
        actionGuard={{
          loading: false,
          blocked: false,
          verifyBeforeAction: mockVerify,
          isActionAllowed: () => allowed,
        }}
      />,
    );
    const isSendCurrent = await handOffWithdrawal(screen);
    expect(isSendCurrent()).toBe(true);
    allowed = false;
    expect(isSendCurrent()).toBe(false);
  });

  it.each(['account', 'unmount'] as const)(
    'keeps the result current when the protocol guard blocks but invalidates it on %s',
    async (invalidation) => {
      let allowed = true;
      const initial: IProps = {
        ...props,
        approveTarget: undefined,
        actionGuard: {
          loading: false,
          blocked: false,
          verifyBeforeAction: mockVerify,
          isActionAllowed: () => allowed,
        },
      };
      const screen = render(<UniversalWithdraw {...initial} />);
      const isSendCurrent = await handOffWithdrawal(screen);
      const isResultCurrent = mockConfirm.mock.calls[0][0].isResultCurrent;
      expect(isResultCurrent).toEqual(expect.any(Function));
      expect(isSendCurrent()).toBe(true);
      expect(isResultCurrent?.()).toBe(true);
      allowed = false;
      expect(isSendCurrent()).toBe(false);
      expect(isResultCurrent?.()).toBe(true);
      if (invalidation === 'account') {
        screen.rerender(
          <UniversalWithdraw {...initial} accountId="account-b" />,
        );
      } else {
        screen.unmount();
      }
      expect(isResultCurrent?.()).toBe(false);
    },
  );

  it('leaves the legacy withdrawal confirmation without a new send guard', async () => {
    const screen = render(
      <UniversalWithdraw
        {...props}
        approveTarget={undefined}
        withdrawalSafetyPolicy={undefined}
      />,
    );
    const button = await screen.findByRole(
      'button',
      { name: 'global.withdraw' },
      { timeout: 5000 },
    );
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockConfirm.mock.calls[0][0].isSendCurrent).toBeUndefined();
    expect(mockConfirm.mock.calls[0][0].taskAccountAddress).toBe('0xaccount');
  });

  it('uses the latest committed address when the legacy form changes account address', async () => {
    const initial = {
      ...props,
      approveTarget: undefined,
      withdrawalSafetyPolicy: undefined,
    };
    const screen = render(<UniversalWithdraw {...initial} />);
    screen.rerender(
      <UniversalWithdraw {...initial} accountAddress="0xother" />,
    );
    const button = await screen.findByRole(
      'button',
      { name: 'global.withdraw' },
      { timeout: 5000 },
    );
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockConfirm.mock.calls[0][0].taskAccountAddress).toBe('0xother');
  });

  it('keeps the current policy usable after StrictMode replays effects', async () => {
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(
      <StrictMode>
        <UniversalWithdraw {...props} />
      </StrictMode>,
    );
    const button = await screen.findByRole(
      'button',
      { name: 'global.approve' },
      { timeout: 5000 },
    );
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalled(), {
      timeout: 5000,
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
  });

  it.each([true, false])(
    'asks about Pendle price impact after approval before withdrawal: %s',
    async (confirmImpact) => {
      const decision = deferred<boolean>();
      mockPriceImpact.mockReturnValue({ percent: '3', lossAmount: '0.03' });
      mockHighPriceDialog.mockReturnValue(decision.promise);
      mockFetchAllowance
        .mockResolvedValueOnce({ allowanceParsed: '0' })
        .mockResolvedValue({ allowanceParsed: '2' });
      const screen = render(
        <UniversalWithdraw {...props} providerName="pendle" />,
      );
      await beginApproval(screen);
      await waitFor(() => expect(mockHighPriceDialog).toHaveBeenCalledTimes(1));
      expect(mockWaitForStatus).toHaveBeenCalledTimes(1);
      expect(mockConfirm).not.toHaveBeenCalled();
      await act(async () => decision.resolve(confirmImpact));
      if (confirmImpact) {
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
      } else {
        expect(mockConfirm).not.toHaveBeenCalled();
        expect(
          (screen.getByLabelText('amount') as HTMLInputElement).value,
        ).toBe('1');
      }
    },
  );

  it('recovers when the live Pendle read finds sufficient allowance after the initial lookup failed', async () => {
    const hooks = jest.requireMock<typeof import('../../hooks/useUtilsHooks')>(
      '../../hooks/useUtilsHooks',
    );
    const actual = jest.requireActual<
      typeof import('../../hooks/useUtilsHooks')
    >('../../hooks/useUtilsHooks');
    const track = jest
      .spyOn(hooks, 'useTrackTokenAllowance')
      .mockImplementation(actual.useTrackTokenAllowance);
    try {
      mockFetchAllowance
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ allowanceParsed: '2' });
      const screen = render(
        <UniversalWithdraw
          {...props}
          providerName="pendle"
          withdrawalSafetyPolicy={undefined}
        />,
      );
      const button = await screen.findByRole('button', {
        name: 'global.approve',
      });
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
        timeout: 5000,
      });
      expect(mockFetchAllowance).toHaveBeenCalledTimes(1);
      fireEvent.click(button);
      await screen.findByRole('button', { name: 'global.swap' });
      expect(mockFetchAllowance).toHaveBeenCalledTimes(3);
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockConfirm).not.toHaveBeenCalled();
    } finally {
      track.mockRestore();
    }
  });

  it('continues a legacy Pendle approval without a transaction id after allowance is available', async () => {
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    const screen = render(
      <UniversalWithdraw
        {...props}
        providerName="pendle"
        withdrawalSafetyPolicy={undefined}
      />,
    );
    const confirmation = await openApproval(screen);
    act(() => confirmation.onSuccess([{ decodedTx: { txid: '' } }]));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockWaitForStatus).not.toHaveBeenCalled();
    expect(mockTrackAllowance).toHaveBeenCalledWith('');
  });

  it('does not continue a legacy Pendle withdrawal with a quote for the previous amount', async () => {
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    const screen = render(
      <UniversalWithdraw
        {...props}
        providerName="pendle"
        withdrawalSafetyPolicy={undefined}
      />,
    );
    const confirmation = await openApproval(screen);
    const nextQuote = deferred<unknown>();
    mockQuote.mockReturnValue(nextQuote.promise);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.5' },
    });
    await waitFor(() =>
      expect(mockQuote).toHaveBeenCalledWith(
        expect.objectContaining({ amount: '1.5' }),
      ),
    );
    act(() => confirmation.onSuccess([{ decodedTx: { txid: 'synthetic' } }]));
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: 'global.approve' })
          .getAttribute('data-loading'),
      ).toBe('false'),
    );
    expect(mockFetchAllowance).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
    nextQuote.resolve({ withdrawPath: { data: { confirmBoxes: [] } } });
  });

  it('does not use an old allowance result after the legacy amount changes', async () => {
    const allowance = deferred<{ allowanceParsed: string }>();
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockReturnValueOnce(allowance.promise);
    const screen = render(
      <UniversalWithdraw
        {...props}
        providerName="pendle"
        withdrawalSafetyPolicy={undefined}
      />,
    );
    const confirmation = await openApproval(screen);
    act(() => confirmation.onSuccess([{ decodedTx: { txid: 'synthetic' } }]));
    await waitFor(() => expect(mockFetchAllowance).toHaveBeenCalledTimes(2));
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.5' },
    });
    await act(async () => allowance.resolve({ allowanceParsed: '1' }));
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('invalidates a legacy handoff send guard when the amount changes', async () => {
    const pending = deferred<boolean>();
    mockConfirm.mockReturnValueOnce(pending.promise);
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    const screen = render(
      <UniversalWithdraw
        {...props}
        providerName="pendle"
        withdrawalSafetyPolicy={undefined}
      />,
    );
    const confirmation = await openApproval(screen);
    act(() => confirmation.onSuccess([{ decodedTx: { txid: 'synthetic' } }]));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    const sendCurrent = mockConfirm.mock.calls[0][0].isSendCurrent;
    expect(sendCurrent?.()).toBe(true);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.5' },
    });
    expect(sendCurrent?.()).toBe(false);
    await act(async () => pending.resolve(false));
  });

  it('uses the latest legacy Pendle form amount after approval', async () => {
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    const screen = render(
      <UniversalWithdraw
        {...props}
        providerName="pendle"
        withdrawalSafetyPolicy={undefined}
      />,
    );
    const confirmation = await openApproval(screen);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.5' },
    });
    await waitFor(() =>
      expect(mockQuote).toHaveBeenCalledWith(
        expect.objectContaining({ amount: '1.5' }),
      ),
    );
    act(() => confirmation.onSuccess([{ decodedTx: { txid: 'synthetic' } }]));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '1.5' }),
    );
  });

  it('blocks an approval if its account address changes before send', async () => {
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(<UniversalWithdraw {...props} />);
    const confirmation = await openApproval(screen);
    mockGetAccount.mockResolvedValue({ address: '0xother' });
    await expect(
      Promise.resolve(confirmation.onBeforeSend?.()),
    ).rejects.toThrow('Earn withdrawal account changed');
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('keeps a single withdrawal confirmation usable after approval resets the form', async () => {
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    mockBuildUnstake.mockResolvedValue({
      tx: { from: '0xaccount', to: '0xtarget', value: '0x0', data: '0x' },
      orderId: 'order-1',
    });
    const screen = render(<FormWithRealSingleWithdraw />);
    const approval = await openApproval(screen);
    await approval.onBeforeSend?.();
    await act(async () =>
      approval.onSuccess([{ decodedTx: { txid: 'approval-tx' } }]),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    expect(
      screen
        .getByRole('button', { name: 'global.withdraw' })
        .hasAttribute('disabled'),
    ).toBe(true);
    const withdrawal = mockNavigate.mock.calls[1][0];
    await expect(withdrawal.onBeforeSend?.()).resolves.toBeUndefined();
    await act(async () =>
      withdrawal.onSuccess([{ decodedTx: { txid: 'withdraw-tx' } }]),
    );
    await waitFor(() => expect(mockWithdrawSuccess).toHaveBeenCalledTimes(1));
    expect(mockWithdrawSuccess).toHaveBeenCalledWith([
      { decodedTx: { txid: 'withdraw-tx' } },
    ]);
    expect(mockGetAccount).toHaveBeenCalledWith({
      accountId: 'account-a',
      networkId: 'evm--1',
    });
    expect(mockAddEarnOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', txId: 'withdraw-tx' }),
      undefined,
    );
    expect(mockWorkflowCreation).toHaveBeenCalledTimes(1);
  });

  it.each(['account', 'risk'] as const)(
    'rejects a single withdrawal confirmation when %s changes after handoff',
    async (change) => {
      mockFetchAllowance
        .mockResolvedValueOnce({ allowanceParsed: '0' })
        .mockResolvedValue({ allowanceParsed: '2' });
      let allowed = true;
      const guard = {
        loading: false,
        blocked: false,
        verifyBeforeAction: mockVerify,
        isActionAllowed: () => allowed,
      };
      const screen = render(<FormWithRealSingleWithdraw actionGuard={guard} />);
      const approval = await openApproval(screen);
      await approval.onBeforeSend?.();
      await act(async () =>
        approval.onSuccess([{ decodedTx: { txid: 'approval-tx' } }]),
      );
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
      await waitFor(() =>
        expect(
          (screen.getByLabelText('amount') as HTMLInputElement).value,
        ).toBe(''),
      );
      const withdrawal = mockNavigate.mock.calls[1][0];
      if (change === 'account') {
        mockGetAccount.mockResolvedValue({ address: '0xother' });
        screen.rerender(
          <FormWithRealSingleWithdraw
            accountAddress="0xother"
            actionGuard={guard}
          />,
        );
      } else {
        allowed = false;
      }
      await expect(withdrawal.onBeforeSend?.()).rejects.toThrow();
      expect(mockWithdrawSuccess).not.toHaveBeenCalled();
      expect(mockAddEarnOrder).not.toHaveBeenCalled();
    },
  );

  it('executes Pendle cooldown through the form and real workflow after approval', async () => {
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    mockQuote.mockResolvedValue({
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'instant',
              title: { text: 'Cooldown' },
              description: { text: '1' },
            },
            {
              withdrawType: 'queued',
              title: { text: 'Other' },
              description: { text: '2' },
            },
          ],
        },
      },
    });
    function FormWithRealWithdraw() {
      const withdraw = useUniversalWithdraw({
        accountId: 'account-a',
        networkId: 'evm--1',
      });
      return (
        <UniversalWithdraw
          {...props}
          providerName="pendle"
          onConfirm={(params) =>
            withdraw({
              amount: params.amount,
              withdrawAll: params.withdrawAll,
              symbol: 'ETH',
              provider: 'pendle',
              protocolVault: '0xvault',
              inputTokenAddress: '0xtoken',
              outputTokenAddress: '0xoutput',
              withdrawType: params.withdrawType,
              useEthenaCooldown: params.useEthenaCooldown,
              resumeEthenaCooldownUnstake: params.resumeEthenaCooldownUnstake,
              onStepChange: params.onStepChange,
              onEthenaCooldownUnstakeReady: params.onEthenaCooldownUnstakeReady,
              isActionCurrent: params.isActionCurrent,
              isSendCurrent: params.isSendCurrent,
              isResultCurrent: params.isResultCurrent,
              taskAccountAddress: params.taskAccountAddress,
              workflowHandoff: params.workflowHandoff,
            })
          }
        />
      );
    }
    const screen = render(<FormWithRealWithdraw />);
    const approval = await openApproval(screen);
    await approval.onBeforeSend?.();
    await act(async () =>
      approval.onSuccess([{ decodedTx: { txid: 'approval-tx' } }]),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    const swap = mockNavigate.mock.calls[1][0];
    expect(swap.encodedTx).toBeDefined();
    await swap.onBeforeSend?.();
    await act(async () => swap.onSuccess([{ decodedTx: { txid: 'swap-tx' } }]));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(3));
    const unstake = mockNavigate.mock.calls[2][0];
    await unstake.onBeforeSend?.();
    await act(async () =>
      unstake.onSuccess([{ decodedTx: { txid: 'unstake-tx' } }]),
    );
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    expect(mockBuildUnstake).toHaveBeenCalledTimes(2);
    expect(mockWorkflowCreation).toHaveBeenCalledTimes(1);
    expect(
      mockWorkflowCreation.mock.calls[0][0].steps.map(({ id }) => id),
    ).toEqual([
      'approve',
      'allowance',
      'prepareBusiness',
      'swap',
      'settlement',
      'unstake',
    ]);
    expect(mockBuildUnstake).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ ethenaPath: true }),
    );
    expect(mockBuildUnstake).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ useEthenaCooldown: true }),
    );
  });

  it('keeps the approval task active after a safe pre-send failure and retry', async () => {
    mockConfirm.mockResolvedValue(false);
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    const screen = render(<UniversalWithdraw {...props} />);
    const confirmation = await openApproval(screen);
    const error = new Error('temporary account lookup failure');
    mockGetAccount.mockRejectedValueOnce(error);
    await expect(confirmation.onBeforeSend?.()).rejects.toThrow(error.message);
    expect(confirmation.onSafePreSendFail).toEqual(expect.any(Function));
    confirmation.onSafePreSendFail?.(error);
    await confirmation.onBeforeSend?.();
    await act(async () =>
      confirmation.onSuccess([{ decodedTx: { txid: 'approval-tx' } }]),
    );
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockWorkflowCreation).toHaveBeenCalledTimes(1);
  });

  it('passes the same workflow handoff to the withdrawal after approval', async () => {
    mockConfirm.mockResolvedValue(false);
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    const screen = render(<UniversalWithdraw {...props} />);
    await beginApproval(screen);
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        workflowHandoff: expect.objectContaining({
          register: expect.any(Function),
        }),
      }),
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '1',
    );
  });

  it('waits for the allowance and verifies the guard before continuing', async () => {
    const pending = deferred<{ allowanceParsed: string }>();
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockReturnValueOnce(pending.promise);
    const screen = render(<UniversalWithdraw {...props} />);
    await beginApproval(screen);
    expect(mockVerify).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
    await act(async () => pending.resolve({ allowanceParsed: '2' }));
    expect(mockVerify).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockVerify).toHaveBeenCalledTimes(1);
    expect(mockConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '1', withdrawType: 'queued' }),
    );
    expect(mockTrackAllowance).toHaveBeenCalledWith('synthetic');
  });

  it.each([false, true])(
    'keeps account B approval current when a saved account A handler runs: %s',
    async (runOldHandler) => {
      const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
      mockWaitForStatus.mockReturnValueOnce(receipt.promise);
      mockFetchAllowance
        .mockResolvedValueOnce({ allowanceParsed: '0' })
        .mockResolvedValue({ allowanceParsed: '2' });
      const initial = { ...props, actionGuard: undefined };
      const screen = render(<UniversalWithdraw {...initial} />);
      const approve = await screen.findByRole('button', {
        name: 'global.approve',
      });
      await waitFor(
        () => expect(approve.hasAttribute('disabled')).toBe(false),
        {
          timeout: 5000,
        },
      );
      const oldAction = mockFooterAction.mock.calls.at(-1)?.[0];
      expect(oldAction).toEqual(expect.any(Function));

      mockGetAccount.mockResolvedValue({ address: '0xaccount-b' });
      screen.rerender(
        <UniversalWithdraw
          {...initial}
          accountId="account-b"
          accountAddress="0xaccount-b"
          approveTarget={{ ...approveTarget, accountId: 'account-b' }}
        />,
      );
      await waitFor(
        () =>
          expect(mockQuote).toHaveBeenCalledWith(
            expect.objectContaining({ accountAddress: '0xaccount-b' }),
          ),
        { timeout: 5000 },
      );
      await waitFor(
        () =>
          expect(mockCheckAmount).toHaveBeenCalledWith(
            expect.objectContaining({ accountId: 'account-b' }),
          ),
        { timeout: 5000 },
      );
      await waitFor(
        () => expect(approve.hasAttribute('disabled')).toBe(false),
        {
          timeout: 5000,
        },
      );
      fireEvent.click(approve);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      const confirmation = mockNavigate.mock.calls[0][0];
      await act(async () => {
        await confirmation.onBeforeSend?.();
        confirmation.onSuccess([{ decodedTx: { txid: 'synthetic-b' } }]);
      });
      await waitFor(() => expect(mockWaitForStatus).toHaveBeenCalled());
      expect(approve.getAttribute('data-loading')).toBe('true');

      if (runOldHandler) {
        await act(async () => {
          oldAction?.();
        });
      }
      await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Success));
      await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(approve.getAttribute('data-loading')).toBe('false'),
      );
    },
  );

  it('does not continue when the synchronous action guard blocks during the post-approval check', async () => {
    const allowance = deferred<{ allowanceParsed: string }>();
    const verification = deferred<boolean>();
    let allowed = true;
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockReturnValueOnce(allowance.promise);
    const screen = render(
      <UniversalWithdraw
        {...props}
        actionGuard={{
          loading: false,
          blocked: false,
          verifyBeforeAction: mockVerify,
          isActionAllowed: () => allowed,
        }}
      />,
    );
    await beginApproval(screen);
    mockVerify.mockImplementation(() => verification.promise);
    await act(async () => allowance.resolve({ allowanceParsed: '2' }));
    await waitFor(() => expect(mockVerify).toHaveBeenCalledTimes(1));
    expect(mockConfirm).not.toHaveBeenCalled();

    allowed = false;
    await act(async () => {
      verification.resolve(true);
      await verification.promise;
    });
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('rejects an opened approval when the synchronous guard blocks before send', async () => {
    let allowed = true;
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(
      <UniversalWithdraw
        {...props}
        actionGuard={{
          loading: false,
          blocked: false,
          verifyBeforeAction: mockVerify,
          isActionAllowed: () => allowed,
        }}
      />,
    );
    const confirmation = await openApproval(screen);
    expect(confirmation.onBeforeSend).toEqual(expect.any(Function));
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).resolves.toBeUndefined();

    allowed = false;
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).rejects.toThrow();
    expect(mockTrackAllowance).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it.each(['disabled', 'token decimals'] as const)(
    'invalidates an opened approval when %s changes, even if it changes back',
    async (reason) => {
      mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
      const screen = render(<UniversalWithdraw {...props} />);
      const confirmation = await openApproval(screen);
      await expect(
        Promise.resolve().then(() => confirmation.onBeforeSend?.()),
      ).resolves.toBeUndefined();
      const changed =
        reason === 'disabled'
          ? { isDisabled: true }
          : {
              approveTarget: {
                ...approveTarget,
                token: { ...approveTarget.token, decimals: 6 },
              },
            };
      screen.rerender(<UniversalWithdraw {...props} {...changed} />);
      await expect(
        Promise.resolve().then(() => confirmation.onBeforeSend?.()),
      ).rejects.toThrow();
      screen.rerender(<UniversalWithdraw {...props} />);
      await expect(
        Promise.resolve().then(() => confirmation.onBeforeSend?.()),
      ).rejects.toThrow();
    },
  );

  it('tracks a sent approval after the form becomes disabled', async () => {
    const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitForStatus.mockReturnValueOnce(receipt.promise);
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(<UniversalWithdraw {...props} />);
    const confirmation = await openApproval(screen);
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).resolves.toBeUndefined();
    screen.rerender(<UniversalWithdraw {...props} isDisabled />);
    act(() => confirmation.onSuccess([{ decodedTx: { txid: 'synthetic' } }]));
    expect(mockTrackAllowance).toHaveBeenCalledWith('synthetic');
    await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Success));
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('tracks a sent approval but does not resume withdrawal after the form is disabled and re-enabled', async () => {
    const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitForStatus.mockReturnValueOnce(receipt.promise);
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    const screen = render(<UniversalWithdraw {...props} />);
    const confirmation = await openApproval(screen);
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).resolves.toBeUndefined();
    act(() => confirmation.onSuccess([{ decodedTx: { txid: 'synthetic' } }]));
    expect(mockTrackAllowance).toHaveBeenCalledWith('synthetic');
    screen.rerender(<UniversalWithdraw {...props} isDisabled />);
    screen.rerender(<UniversalWithdraw {...props} />);
    await waitFor(
      () =>
        expect(
          screen
            .getByRole('button', { name: 'global.approve' })
            .hasAttribute('disabled'),
        ).toBe(false),
      { timeout: 5000 },
    );
    await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Success));
    await act(async () => {});
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(mockFetchAllowance).toHaveBeenCalledTimes(1);
  });

  it('invalidates an opened approval when the withdrawal quote becomes unresolved', async () => {
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(<UniversalWithdraw {...props} />);
    const confirmation = await openApproval(screen);
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).resolves.toBeUndefined();
    const pending = deferred<unknown>();
    mockQuote.mockReturnValue(pending.promise);
    screen.rerender(<UniversalWithdraw {...props} pendleSlippage={1} />);
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: 'global.approve' })
          .hasAttribute('disabled'),
      ).toBe(true),
    );
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).rejects.toThrow();
    mockQuote.mockResolvedValue({
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
            },
          ],
        },
      },
    });
    screen.rerender(<UniversalWithdraw {...props} />);
    await waitFor(
      () =>
        expect(
          screen
            .getByRole('button', { name: 'global.approve' })
            .hasAttribute('disabled'),
        ).toBe(false),
      { timeout: 5000 },
    );
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).rejects.toThrow();
  });

  it('keeps an opened approval valid when a disabled render suspends and is discarded', async () => {
    const suspended = new Promise<never>(() => undefined);
    let attempts = 0;
    function Suspend({ active }: { active: boolean }) {
      if (active) {
        attempts += 1;
        throw suspended;
      }
      return null;
    }
    function App() {
      const [disabled, setDisabled] = useState(false);
      return (
        <>
          <button
            type="button"
            onClick={() => startTransition(() => setDisabled(true))}
          >
            Suspend disabled
          </button>
          <button type="button" onClick={() => setDisabled(false)}>
            Discard disabled
          </button>
          <Suspense fallback={<span>Suspended</span>}>
            <UniversalWithdraw {...props} isDisabled={disabled} />
            <Suspend active={disabled} />
          </Suspense>
        </>
      );
    }
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(<App />);
    const confirmation = await openApproval(screen);
    fireEvent.click(screen.getByRole('button', { name: 'Suspend disabled' }));
    await waitFor(() => expect(attempts).toBeGreaterThan(0));
    expect(screen.queryByText('Suspended')).toBeNull();
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).resolves.toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Discard disabled' }));
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).resolves.toBeUndefined();
  });

  it('keeps tracking an approval already sent when its guard later blocks', async () => {
    let allowed = true;
    const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitForStatus.mockReturnValueOnce(receipt.promise);
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    const screen = render(
      <UniversalWithdraw
        {...props}
        actionGuard={{
          loading: false,
          blocked: false,
          verifyBeforeAction: mockVerify,
          isActionAllowed: () => allowed,
        }}
      />,
    );
    const confirmation = await openApproval(screen);
    expect(confirmation.onBeforeSend).toEqual(expect.any(Function));
    await expect(
      Promise.resolve().then(() => confirmation.onBeforeSend?.()),
    ).resolves.toBeUndefined();

    allowed = false;
    act(() => confirmation.onSuccess([{ decodedTx: { txid: 'synthetic' } }]));
    expect(mockTrackAllowance).toHaveBeenCalledWith('synthetic');
    await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Success));
    await waitFor(() => expect(mockFetchAllowance).toHaveBeenCalledTimes(2));
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('does not continue when approval confirmation is still pending', async () => {
    mockWaitForStatus.mockResolvedValue(undefined);
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(<UniversalWithdraw {...props} />);
    const button = await screen.findByRole(
      'button',
      { name: 'global.approve' },
      { timeout: 5000 },
    );
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await act(async () =>
      mockNavigate.mock.calls[0][0].onSuccess([
        { decodedTx: { txid: 'synthetic' } },
      ]),
    );
    await waitFor(() => expect(mockWaitForStatus).toHaveBeenCalledTimes(1));
    expect(mockFetchAllowance).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('waits for confirmation with the safety policy even for non-share amounts', async () => {
    mockWaitForStatus.mockResolvedValue(undefined);
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(
      <UniversalWithdraw {...props} amountUnit={undefined} />,
    );
    const button = await screen.findByRole(
      'button',
      { name: 'global.approve' },
      { timeout: 5000 },
    );
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await act(async () =>
      mockNavigate.mock.calls[0][0].onSuccess([
        { decodedTx: { txid: 'synthetic' } },
      ]),
    );
    await waitFor(() => expect(mockWaitForStatus).toHaveBeenCalledTimes(1));
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it.each(['unavailable', 'invalid'] as const)(
    'does not open approval when live allowance is %s',
    async (failure) => {
      if (failure === 'unavailable') {
        mockFetchAllowance.mockRejectedValue('unavailable');
      } else {
        mockFetchAllowance.mockResolvedValue({ allowanceParsed: 'NaN' });
      }
      const screen = render(<UniversalWithdraw {...props} />);
      const button = await screen.findByRole(
        'button',
        { name: 'global.approve' },
        { timeout: 5000 },
      );
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
        timeout: 5000,
      });
      fireEvent.click(button);
      await waitFor(() => expect(mockFetchAllowance).toHaveBeenCalledTimes(1));
      await act(async () => Promise.resolve());
      expect(mockNavigate).not.toHaveBeenCalled();
      if (failure === 'invalid')
        expect(mockToastError).toHaveBeenCalledTimes(1);
    },
  );

  it('rechecks the allowance when the broadcast result has no transaction id', async () => {
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(<UniversalWithdraw {...props} />);
    const button = await screen.findByRole(
      'button',
      { name: 'global.approve' },
      { timeout: 5000 },
    );
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    const rechecks = mockRetryAllowance.mock.calls.length;
    act(() => mockNavigate.mock.calls[0][0].onSuccess([]));
    await waitFor(() =>
      expect(mockRetryAllowance).toHaveBeenCalledTimes(rechecks + 1),
    );
    expect(mockToastMessage).not.toHaveBeenCalled();
    await waitFor(
      () =>
        expect(
          screen
            .getByRole('button', { name: 'global.approve' })
            .getAttribute('data-loading'),
        ).toBe('false'),
      { timeout: 5000 },
    );
    expect(mockWaitForStatus).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('does not apply an old pending approval fact to a new account', async () => {
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(<UniversalWithdraw {...props} />);
    const confirmation = await openApproval(screen);
    act(() => confirmation.onSuccess([]));
    expect(mockToastMessage).not.toHaveBeenCalled();
    mockGetAccount.mockResolvedValue({ address: '0xaccount-b' });
    screen.rerender(
      <UniversalWithdraw
        {...props}
        accountId="account-b"
        accountAddress="0xaccount-b"
        approveTarget={{ ...approveTarget, accountId: 'account-b' }}
      />,
    );
    await act(async () =>
      confirmation.onLateBroadcastAccepted?.({
        uuid: 'old-approval',
        accountId: 'account-a',
        networkId: 'evm--1',
        txid: 'old-tx',
      }),
    );
    expect(mockTrackAllowance).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
    await waitFor(
      () =>
        expect(
          screen
            .getByRole('button', { name: 'global.approve' })
            .getAttribute('data-loading'),
        ).toBe('false'),
      { timeout: 5000 },
    );
    expect(mockTrackAllowance).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('does not continue an approval after the amount changes', async () => {
    const pending = deferred<{ allowanceParsed: string }>();
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockReturnValueOnce(pending.promise);
    const screen = render(<UniversalWithdraw {...props} />);
    await beginApproval(screen);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.5' },
    });
    await act(async () => pending.resolve({ allowanceParsed: '2' }));
    expect(mockVerify).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('does not continue an old approval after the safety policy changes', async () => {
    const pending = deferred<{ allowanceParsed: string }>();
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockReturnValueOnce(pending.promise);
    const screen = render(<UniversalWithdraw {...props} />);
    await beginApproval(screen);
    screen.rerender(
      <UniversalWithdraw {...props} withdrawalSafetyPolicy={undefined} />,
    );
    await act(async () => pending.resolve({ allowanceParsed: '2' }));
    expect(mockVerify).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('does not continue a non-strict approval after enabling the safety policy', async () => {
    const pending = deferred<{ allowanceParsed: string }>();
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockReturnValueOnce(pending.promise);
    const screen = render(
      <UniversalWithdraw {...props} withdrawalSafetyPolicy={undefined} />,
    );
    await beginApproval(screen);
    screen.rerender(<UniversalWithdraw {...props} />);
    await act(async () => pending.resolve({ allowanceParsed: '2' }));
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('does not open a stale approval when the safety policy is enabled during its allowance check', async () => {
    const pending = deferred<{ allowanceParsed: string }>();
    mockFetchAllowance.mockReturnValueOnce(pending.promise);
    const screen = render(
      <UniversalWithdraw {...props} withdrawalSafetyPolicy={undefined} />,
    );
    const button = await screen.findByRole(
      'button',
      { name: 'global.approve' },
      { timeout: 5000 },
    );
    await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(2), {
      timeout: 5000,
    });
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalled(), {
      timeout: 5000,
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    fireEvent.click(button);
    await waitFor(() => expect(mockFetchAllowance).toHaveBeenCalledTimes(1));
    screen.rerender(<UniversalWithdraw {...props} />);
    screen.rerender(
      <UniversalWithdraw {...props} withdrawalSafetyPolicy={undefined} />,
    );
    await act(async () => pending.resolve({ allowanceParsed: '0' }));
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not continue an approval after the account changes', async () => {
    const pending = deferred<{ allowanceParsed: string }>();
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockReturnValueOnce(pending.promise);
    const screen = render(<UniversalWithdraw {...props} />);
    await beginApproval(screen);
    screen.rerender(
      <UniversalWithdraw
        {...props}
        accountId="account-b"
        accountAddress="0xother"
        approveTarget={{ ...approveTarget, accountId: 'account-b' }}
      />,
    );
    await act(async () => pending.resolve({ allowanceParsed: '2' }));
    expect(mockVerify).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('does not continue an approval after the address changes on the same account', async () => {
    const pending = deferred<{ allowanceParsed: string }>();
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockReturnValueOnce(pending.promise);
    const screen = render(<UniversalWithdraw {...props} />);
    await beginApproval(screen);
    screen.rerender(<UniversalWithdraw {...props} accountAddress="0xother" />);
    await act(async () => pending.resolve({ allowanceParsed: '2' }));
    expect(mockVerify).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('does not continue after allowance polling fails', async () => {
    const pending = deferred<{ allowanceParsed: string }>();
    mockFetchAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockReturnValueOnce(pending.promise)
      .mockRejectedValue(new Error('allowance lookup failed'));
    const screen = render(<UniversalWithdraw {...props} />);
    await beginApproval(screen);
    jest.useFakeTimers();
    try {
      await act(async () => {
        pending.resolve({ allowanceParsed: '0' });
        await jest.advanceTimersByTimeAsync(30_000);
      });
      expect(mockFetchAllowance).toHaveBeenCalledTimes(16);
      expect(mockTrackAllowance).toHaveBeenCalledWith('synthetic');
      expect(mockRetryAllowance).not.toHaveBeenCalled();
      expect(mockVerify).not.toHaveBeenCalled();
      expect(mockConfirm).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('blocks withdrawal after a failed amount check and retries explicitly', async () => {
    mockCheckAmount.mockRejectedValueOnce('temporary failure');
    const screen = render(<UniversalWithdraw {...props} />);
    const retry = await screen.findByRole(
      'button',
      { name: 'global.retry' },
      { timeout: 5000 },
    );
    expect(
      screen
        .getByRole('button', { name: 'global.approve' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalled();

    mockCheckAmount.mockResolvedValue({ code: 0, data: { alerts: [] } });
    fireEvent.click(retry);
    await waitFor(
      () =>
        expect(
          screen
            .getByRole('button', { name: 'global.approve' })
            .hasAttribute('disabled'),
        ).toBe(false),
      { timeout: 5000 },
    );
  });

  it('blocks an amount check error without a server message', async () => {
    mockCheckAmount.mockResolvedValue({ code: 1, message: '' });
    const screen = render(<UniversalWithdraw {...props} />);
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalled(), {
      timeout: 5000,
    });
    await waitFor(() =>
      expect(screen.getByText('global.an_error_occurred')).toBeTruthy(),
    );
    expect(
      screen
        .getByRole('button', { name: 'global.approve' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('ignores an amount check for the previous address on the same account', async () => {
    const oldCheck = deferred<unknown>();
    const newCheck = deferred<unknown>();
    mockCheckAmount
      .mockReturnValueOnce(oldCheck.promise)
      .mockReturnValueOnce(newCheck.promise);
    const screen = render(<UniversalWithdraw {...props} />);
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
    screen.rerender(<UniversalWithdraw {...props} accountAddress="0xother" />);
    await waitFor(() => expect(mockCheckAmount).toHaveBeenCalledTimes(2), {
      timeout: 5000,
    });
    await act(async () => oldCheck.resolve({ code: 0, data: { alerts: [] } }));
    expect(
      screen
        .getByRole('button', { name: 'global.approve' })
        .hasAttribute('disabled'),
    ).toBe(true);
    await act(async () => newCheck.resolve({ code: 0, data: { alerts: [] } }));
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: 'global.approve' })
          .hasAttribute('disabled'),
      ).toBe(false),
    );
  });

  describe('amount checks without the confirmed-withdrawal policy', () => {
    const nativeProps: IProps = {
      ...props,
      providerName: 'native',
      withdrawalSafetyPolicy: undefined,
      amountUnit: undefined,
      approveTarget: undefined,
      showSingleWithdrawPath: false,
    };
    const findWithdraw = (screen: ReturnType<typeof render>) =>
      screen.findByRole(
        'button',
        { name: 'global.withdraw' },
        { timeout: 5000 },
      );
    const expectBlocked = async (screen: ReturnType<typeof render>) => {
      const button = await findWithdraw(screen);
      expect(button.hasAttribute('disabled')).toBe(true);
      fireEvent.click(button);
      await act(async () => undefined);
      expect(mockConfirm).not.toHaveBeenCalled();
    };

    it('lets a passed check through', async () => {
      const screen = render(<UniversalWithdraw {...nativeProps} />);
      const button = await findWithdraw(screen);
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
        timeout: 5000,
      });
      fireEvent.click(button);
      await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    });

    // Number() reads each of these as 0, which let the withdrawal through
    it.each<{ label: string; code: unknown }>([
      { label: 'null', code: null },
      { label: 'an empty string', code: '' },
      { label: 'an empty list', code: [] },
      { label: 'missing', code: undefined },
      { label: 'a decimal zero', code: '0.0' },
    ])('blocks a check whose code is $label', async ({ code }) => {
      mockCheckAmount.mockResolvedValue({
        code,
        message: '',
        data: { alerts: [] },
      });
      const screen = render(<UniversalWithdraw {...nativeProps} />);
      expect(
        await screen.findByText(
          'global.an_error_occurred',
          {},
          { timeout: 5000 },
        ),
      ).toBeTruthy();
      await expectBlocked(screen);
    });

    it('shows a generic error for a failure without a reason and keeps a readable one', async () => {
      mockCheckAmount.mockResolvedValue({ code: 1, message: '' });
      const blank = render(<UniversalWithdraw {...nativeProps} />);
      expect(
        await blank.findByText(
          'global.an_error_occurred',
          {},
          { timeout: 5000 },
        ),
      ).toBeTruthy();
      await expectBlocked(blank);
      blank.unmount();

      mockCheckAmount.mockResolvedValue({
        code: 1,
        message: 'Minimum withdrawal is 2',
      });
      const reason = render(<UniversalWithdraw {...nativeProps} />);
      expect(
        await reason.findByText(
          'Minimum withdrawal is 2',
          {},
          { timeout: 5000 },
        ),
      ).toBeTruthy();
      await expectBlocked(reason);
    });

    it('blocks a passed check whose alerts are not a list', async () => {
      mockCheckAmount.mockResolvedValue({
        code: 0,
        data: { alerts: 'Heads up' },
      });
      const screen = render(<UniversalWithdraw {...nativeProps} />);
      expect(
        await screen.findByText(
          'global.an_error_occurred',
          {},
          { timeout: 5000 },
        ),
      ).toBeTruthy();
      await expectBlocked(screen);
    });

    it('blocks a check that could not be made and retries explicitly', async () => {
      mockCheckAmount.mockRejectedValueOnce(new Error('offline'));
      const screen = render(<UniversalWithdraw {...nativeProps} />);
      const retry = await screen.findByRole(
        'button',
        { name: 'global.retry' },
        { timeout: 5000 },
      );
      expect(screen.getByText('global.an_error_occurred')).toBeTruthy();
      await expectBlocked(screen);

      fireEvent.click(retry);
      const button = await findWithdraw(screen);
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
        timeout: 5000,
      });
      expect(mockCheckAmount).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole('button', { name: 'global.retry' })).toBeNull();
    });

    describe('Babylon early withdrawal', () => {
      // Babylon is withdraw-only: WithdrawOptions opens one order with its id
      // and a preset amount, and this form is the only way to withdraw it
      const babylonProps: IProps = {
        ...nativeProps,
        networkId: 'btc--0',
        accountAddress: 'bc1qaccount',
        providerName: 'babylon',
        protocolVault: undefined,
        tokenSymbol: 'BTC',
        identity: 'order-1',
        initialAmount: '0.01',
        balance: '0.01',
        transactionInputTokenAddress: undefined,
        transactionOutputTokenAddress: undefined,
        actionGuard: undefined,
        protocolInfo: {
          stakeTag: '',
          provider: 'babylon',
          networkId: 'btc--0',
          symbol: 'BTC',
          vault: '',
          providerDetail: { name: 'Babylon', logoURI: '' },
        },
      };

      it('checks the order on opening and withdraws it once the check passes', async () => {
        const screen = render(<UniversalWithdraw {...babylonProps} />);
        const button = await findWithdraw(screen);
        await waitFor(
          () => expect(button.hasAttribute('disabled')).toBe(false),
          { timeout: 5000 },
        );
        expect(mockCheckAmount).toHaveBeenCalledWith(
          expect.objectContaining({
            accountId: 'account-a',
            action: ECheckAmountActionType.UNSTAKING,
            amount: '0.01',
            identity: 'order-1',
            networkId: 'btc--0',
            provider: 'babylon',
          }),
        );
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
        expect(mockConfirm.mock.calls[0][0]).toEqual(
          expect.objectContaining({ amount: '0.01' }),
        );
      });

      it('holds the order while its check cannot be made and withdraws after Retry', async () => {
        mockCheckAmount.mockRejectedValueOnce(new Error('offline'));
        const screen = render(<UniversalWithdraw {...babylonProps} />);
        const retry = await screen.findByRole(
          'button',
          { name: 'global.retry' },
          { timeout: 5000 },
        );
        await expectBlocked(screen);

        fireEvent.click(retry);
        const button = await findWithdraw(screen);
        await waitFor(
          () => expect(button.hasAttribute('disabled')).toBe(false),
          { timeout: 5000 },
        );
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
        expect(mockCheckAmount).toHaveBeenLastCalledWith(
          expect.objectContaining({ identity: 'order-1', amount: '0.01' }),
        );
      });
    });

    describe('a stake picked in the list of a per-stake provider', () => {
      // Everstake SOL lists its stakes where the amount box stands. A pick
      // hands the same form another stake and its amount (OK-69809): before,
      // each pick opened a new form, whose button went grey and came back
      const stakeProps = (identity: string, amount?: string): IProps => ({
        ...nativeProps,
        networkId: 'sol--101',
        accountAddress: 'sol-address',
        providerName: 'everstake',
        protocolVault: undefined,
        tokenSymbol: 'SOL',
        identity,
        initialAmount: amount,
        balance: amount ?? '5',
        transactionInputTokenAddress: undefined,
        transactionOutputTokenAddress: undefined,
        actionGuard: undefined,
        protocolInfo: {
          stakeTag: '',
          provider: 'everstake',
          networkId: 'sol--101',
          symbol: 'SOL',
          vault: '',
          providerDetail: { name: 'Everstake', logoURI: '' },
        },
      });
      const passed = { code: 0, data: { alerts: [] } };
      const settle = async (screen: ReturnType<typeof render>) => {
        const button = await findWithdraw(screen);
        await waitFor(
          () => expect(button.hasAttribute('disabled')).toBe(false),
          { timeout: 5000 },
        );
        await waitFor(() =>
          expect(button.getAttribute('data-loading')).toBe('false'),
        );
        return button;
      };
      const waitForCheckOf = (identity: string, amount: string) =>
        waitFor(
          () =>
            expect(mockCheckAmount).toHaveBeenLastCalledWith(
              expect.objectContaining({ identity, amount }),
            ),
          { timeout: 5000 },
        );

      it("takes the picked stake's amount and keeps its button on while the answers come", async () => {
        const screen = render(
          <UniversalWithdraw {...stakeProps('stake-a', '1')} />,
        );
        const button = await settle(screen);

        const check = deferred<unknown>();
        mockCheckAmount.mockReturnValueOnce(check.promise);
        screen.rerender(<UniversalWithdraw {...stakeProps('stake-b', '2')} />);
        // The same button, on as it was
        expect(await findWithdraw(screen)).toBe(button);
        expect(button.hasAttribute('disabled')).toBe(false);
        await waitForCheckOf('stake-b', '2');
        expect(button.hasAttribute('disabled')).toBe(false);
        expect(mockConfirm).not.toHaveBeenCalled();

        await act(async () => {
          check.resolve(passed);
        });
        await settle(screen);
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
        expect(mockConfirm.mock.calls[0][0]).toEqual(
          expect.objectContaining({ amount: '2' }),
        );
      });

      // A provider's stakes share one fee scope: the fee of the stake before
      // never stands for the stake picked while its own is asked
      it("never shows the last stake's fee for the stake picked", async () => {
        mockGetAccount.mockResolvedValue({ address: 'sol-address' });
        mockEstimateFee.mockResolvedValueOnce({ feeFiatValue: '1' });
        const screen = render(
          <UniversalWithdraw {...stakeProps('stake-a', '1')} />,
        );
        const feeRow = () => screen.queryByTestId('earn-withdraw-network-fee');
        await settle(screen);
        await act(async () => {
          mockEstimateResult = await mockEstimateRequest?.();
        });
        screen.rerender(<UniversalWithdraw {...stakeProps('stake-a', '1')} />);
        expect(feeRow()?.textContent).toBe('global.est_network_fee1');

        screen.rerender(<UniversalWithdraw {...stakeProps('stake-b', '2')} />);
        await settle(screen);
        expect(feeRow()?.textContent).toBe('global.est_network_fee');

        mockEstimateFee.mockResolvedValueOnce({ feeFiatValue: '2' });
        await act(async () => {
          mockEstimateResult = await mockEstimateRequest?.();
        });
        screen.rerender(<UniversalWithdraw {...stakeProps('stake-b', '2')} />);
        expect(feeRow()?.textContent).toBe('global.est_network_fee2');
      });

      it('sends a press made while the answers are out only once they pass, for the stake picked', async () => {
        const screen = render(
          <UniversalWithdraw {...stakeProps('stake-a', '1')} />,
        );
        const button = await settle(screen);

        const check = deferred<unknown>();
        mockCheckAmount.mockReturnValueOnce(check.promise);
        screen.rerender(<UniversalWithdraw {...stakeProps('stake-b', '2')} />);
        // Pressed at once, before the new stake's check has even been asked
        fireEvent.click(button);
        await waitFor(() =>
          expect(button.getAttribute('data-loading')).toBe('true'),
        );
        await waitForCheckOf('stake-b', '2');
        expect(mockConfirm).not.toHaveBeenCalled();

        await act(async () => {
          check.resolve(passed);
        });
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
        expect(mockConfirm.mock.calls[0][0]).toEqual(
          expect.objectContaining({ amount: '2' }),
        );
      });

      it('never sends a press waiting on one stake for another stake of the same amount', async () => {
        const screen = render(
          <UniversalWithdraw {...stakeProps('stake-a', '1')} />,
        );
        const button = await settle(screen);

        const checkB = deferred<unknown>();
        const checkC = deferred<unknown>();
        mockCheckAmount
          .mockReturnValueOnce(checkB.promise)
          .mockReturnValueOnce(checkC.promise);
        screen.rerender(<UniversalWithdraw {...stakeProps('stake-b', '1')} />);
        await waitForCheckOf('stake-b', '1');
        fireEvent.click(button);
        await waitFor(() =>
          expect(button.getAttribute('data-loading')).toBe('true'),
        );

        // Another stake is picked before the answers are in: the press was
        // for the stake before it
        screen.rerender(<UniversalWithdraw {...stakeProps('stake-c', '1')} />);
        await waitForCheckOf('stake-c', '1');
        await act(async () => {
          checkB.resolve(passed);
          checkC.resolve(passed);
        });
        await settle(screen);
        expect(mockConfirm).not.toHaveBeenCalled();

        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
      });

      // A withdrawal on its way ended on the form of the stake picked after
      // it: that stake's amount was cleared, and with no amount box in the
      // list's place its button stayed off until another stake was picked
      it("leaves the picked stake its amount and its button when the last stake's withdrawal ends", async () => {
        const screen = render(
          <UniversalWithdraw {...stakeProps('stake-a', '1')} />,
        );
        const button = await settle(screen);
        const amount = () =>
          (screen.getByLabelText('amount') as unknown as { value: string })
            .value;
        const lastWithdrawal = deferred<boolean>();
        mockConfirm.mockReturnValueOnce(lastWithdrawal.promise);
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
        expect(button.getAttribute('data-loading')).toBe('true');

        screen.rerender(<UniversalWithdraw {...stakeProps('stake-b', '2')} />);
        await waitForCheckOf('stake-b', '2');
        // The button is the picked stake's, not held by the withdrawal
        // before it
        await settle(screen);
        expect(amount()).toBe('2');

        await act(async () => {
          lastWithdrawal.resolve(true);
        });
        expect(amount()).toBe('2');
        expect(button.hasAttribute('disabled')).toBe(false);
        expect(button.getAttribute('data-loading')).toBe('false');

        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(2));
        expect(mockConfirm.mock.calls[1][0]).toEqual(
          expect.objectContaining({ amount: '2' }),
        );
      });

      // A stake picked again after another is a new pick: the withdrawal
      // pressed for it before the other was picked ends without clearing
      // what the form holds for it now
      it('leaves a stake picked again its amount and its button when its earlier withdrawal ends', async () => {
        const screen = render(
          <UniversalWithdraw {...stakeProps('stake-a', '1')} />,
        );
        const button = await settle(screen);
        const amount = () =>
          (screen.getByLabelText('amount') as unknown as { value: string })
            .value;
        const earlierWithdrawal = deferred<boolean>();
        mockConfirm.mockReturnValueOnce(earlierWithdrawal.promise);
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));

        screen.rerender(<UniversalWithdraw {...stakeProps('stake-b', '2')} />);
        await waitForCheckOf('stake-b', '2');
        screen.rerender(<UniversalWithdraw {...stakeProps('stake-a', '1')} />);
        await waitForCheckOf('stake-a', '1');
        await settle(screen);
        expect(amount()).toBe('1');

        await act(async () => {
          earlierWithdrawal.resolve(true);
        });
        expect(amount()).toBe('1');
        expect(button.hasAttribute('disabled')).toBe(false);
        expect(button.getAttribute('data-loading')).toBe('false');

        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(2));
        expect(mockConfirm.mock.calls[1][0]).toEqual(
          expect.objectContaining({ amount: '1' }),
        );
      });

      it('still starts over after a withdrawal of the stake that stays picked unless preserveSubmittedAmount is set', async () => {
        const screen = render(
          <UniversalWithdraw {...stakeProps('stake-a', '1')} />,
        );
        const button = await settle(screen);
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
        await waitFor(() =>
          expect(
            (screen.getByLabelText('amount') as unknown as { value: string })
              .value,
          ).toBe(''),
        );
      });

      // OK-70089: opening the transaction confirmation resolves onConfirm on
      // handoff; closing that confirmation without signing must return to the
      // picked stake with its summary, fee and Withdraw button intact
      it('keeps a whole-stake order’s summary, fee and Withdraw button active after returning from transaction confirmation without signing (OK-70089)', async () => {
        mockConfirm.mockResolvedValue(true);
        mockGetAccount.mockResolvedValue({ address: 'sol-address' });
        mockQuote.mockResolvedValue({
          withdrawPath: {
            data: {
              confirmBoxes: [
                {
                  withdrawType: 'queued',
                  title: { text: 'Claimable' },
                  subtitle: { text: '~2 days' },
                  description: { text: '2.9878 SOL' },
                },
              ],
            },
          },
        });
        mockEstimateFee.mockResolvedValue({ feeFiatValue: '0.01' });
        const orderModalProps: IProps = {
          ...stakeProps('stake-1', '2.9878'),
          isInModalContext: true,
          preserveSubmittedAmount: true,
          amountSlot: <div data-testid="earn-withdraw-orders" />,
        };
        const screen = render(<UniversalWithdraw {...orderModalProps} />);
        const button = await settle(screen);
        await act(async () => {
          mockEstimateResult = await mockEstimateRequest?.();
        });
        screen.rerender(<UniversalWithdraw {...orderModalProps} />);

        const footer = screen.getByTestId('form-footer');
        await waitFor(
          () =>
            expect(
              within(footer).getByTestId('summary-outcome').textContent,
            ).toBe('2.9878 SOL'),
          { timeout: 3000 },
        );
        expect(footer.textContent).toContain('Claimable~2 days');
        expect(
          within(footer).getByTestId('earn-withdraw-network-fee').textContent,
        ).toBe('global.est_network_fee0.01');

        // First press opens SendConfirm (detached handoff resolves true)
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
        expect(mockConfirm).toHaveBeenLastCalledWith(
          expect.objectContaining({ amount: '2.9878' }),
        );

        // Returning from SendConfirm without signing: Receive, Claimable, fee and button stay active
        await settle(screen);
        const footerAfterReturn = screen.getByTestId('form-footer');
        expect(
          within(footerAfterReturn).getByTestId('summary-outcome').textContent,
        ).toBe('2.9878 SOL');
        expect(footerAfterReturn.textContent).toContain('Claimable~2 days');
        expect(
          within(footerAfterReturn).getByTestId('earn-withdraw-network-fee')
            .textContent,
        ).toBe('global.est_network_fee0.01');
        expect(button.hasAttribute('disabled')).toBe(false);

        // Pressing Withdraw a second time re-opens SendConfirm for the same picked stake
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(2));
        expect(mockConfirm).toHaveBeenLastCalledWith(
          expect.objectContaining({ amount: '2.9878' }),
        );
      });

      it('keeps a fixed order amount on the two-page order withdraw form when preserveSubmittedAmount is enabled (OK-70089)', async () => {
        mockConfirm.mockResolvedValue(true);
        const screen = render(
          <UniversalWithdraw
            {...stakeProps('babylon-order-1', '0.05')}
            preserveSubmittedAmount
          />,
        );
        const button = await settle(screen);
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
        await settle(screen);
        expect(
          (screen.getByLabelText('amount') as unknown as { value: string })
            .value,
        ).toBe('0.05');
        expect(button.hasAttribute('disabled')).toBe(false);
      });

      it('keeps withdrawAll when preserveSubmittedAmount preserves an editable Max input across handoff (OK-70089)', async () => {
        mockConfirm.mockResolvedValue(true);
        const screen = render(
          <UniversalWithdraw
            {...stakeProps('stake-1')}
            identity={undefined}
            initialAmount={undefined}
            balance="2"
            preserveSubmittedAmount
          />,
        );
        fireEvent.click(screen.getByRole('button', { name: 'max' }));
        const button = await settle(screen);
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
        expect(mockConfirm).toHaveBeenLastCalledWith(
          expect.objectContaining({ amount: '2', withdrawAll: true }),
        );

        await settle(screen);
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(2));
        expect(mockConfirm).toHaveBeenLastCalledWith(
          expect.objectContaining({ amount: '2', withdrawAll: true }),
        );
      });

      // The form kept the last stake's answer until the picked stake's own
      // came, and read it where an answer is read whatever it was asked for
      it("hands the picked stake's withdrawal nothing of the last stake's answer", async () => {
        mockQuote.mockResolvedValue({ effectiveApy: '4.2' });
        const screen = render(
          <UniversalWithdraw {...stakeProps('stake-a', '1')} />,
        );
        const button = await settle(screen);
        await waitFor(
          () =>
            expect(mockQuote).toHaveBeenCalledWith(
              expect.objectContaining({ identity: 'stake-a' }),
            ),
          { timeout: 5000 },
        );
        await act(async () => {
          await new Promise((done) => {
            setTimeout(done, 0);
          });
        });
        // The answer is in: a withdrawal of this stake carries it
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
        expect(mockConfirm.mock.calls[0][0].effectiveApy).toBe('4.2');

        // The picked stake's own answer could not be read
        mockQuote.mockRejectedValue(new Error('offline'));
        screen.rerender(<UniversalWithdraw {...stakeProps('stake-b', '2')} />);
        await waitForCheckOf('stake-b', '2');
        await waitFor(
          () =>
            expect(mockQuote).toHaveBeenLastCalledWith(
              expect.objectContaining({ identity: 'stake-b' }),
            ),
          { timeout: 5000 },
        );
        await settle(screen);
        fireEvent.click(button);
        await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(2));
        expect(mockConfirm.mock.calls[1][0]).toEqual(
          expect.objectContaining({ amount: '2' }),
        );
        expect(mockConfirm.mock.calls[1][0].effectiveApy).toBeUndefined();
      });

      it('clears an amount typed for the last stake, and keeps it while the stake stays', async () => {
        const screen = render(<UniversalWithdraw {...stakeProps('stake-a')} />);
        const amount = () =>
          screen.getByLabelText('amount') as unknown as { value: string };
        fireEvent.change(screen.getByLabelText('amount'), {
          target: { value: '0.5' },
        });
        expect(amount().value).toBe('0.5');

        screen.rerender(<UniversalWithdraw {...stakeProps('stake-a')} />);
        expect(amount().value).toBe('0.5');

        screen.rerender(<UniversalWithdraw {...stakeProps('stake-b')} />);
        expect(amount().value).toBe('');
        await act(async () => undefined);
        expect(mockConfirm).not.toHaveBeenCalled();
      });
    });

    describe('with a withdraw path to quote', () => {
      // Spark, Bitway and Unitas quote a path first. Without the
      // confirmed-withdrawal policy the check does not wait for that quote.
      const sparkProps: IProps = { ...nativeProps, providerName: 'spark' };
      const queuedQuote = {
        withdrawPath: {
          data: {
            confirmBoxes: [
              {
                withdrawType: 'queued',
                title: { text: 'Queued' },
                description: { text: '1' },
              },
            ],
          },
        },
      };

      it('still shows the reason of a failed check when the path quote fails', async () => {
        mockQuote.mockRejectedValue(new Error('quote failed'));
        mockCheckAmount.mockResolvedValue({
          code: 1,
          message: 'Minimum withdrawal is 2',
        });
        const screen = render(<UniversalWithdraw {...sparkProps} />);
        expect(
          await screen.findByText(
            'Minimum withdrawal is 2',
            {},
            { timeout: 5000 },
          ),
        ).toBeTruthy();
        await expectBlocked(screen);
      });

      it('checks again once the path is ready and follows that check', async () => {
        const pathQuote = deferred<unknown>();
        mockQuote.mockImplementation(async (...args: unknown[]) => {
          const request = args[0] as { withdrawType?: string };
          // The first quote finds the path; the quote of that path is held
          return request.withdrawType ? pathQuote.promise : queuedQuote;
        });
        const screen = render(<UniversalWithdraw {...sparkProps} />);
        await waitFor(
          () =>
            expect(mockCheckAmount).toHaveBeenCalledWith(
              expect.objectContaining({ withdrawType: 'queued' }),
            ),
          { timeout: 5000 },
        );
        // A check that passed before the path was ready does not count
        expect((await findWithdraw(screen)).hasAttribute('disabled')).toBe(
          true,
        );
        const checksBeforePath = mockCheckAmount.mock.calls.length;
        mockCheckAmount.mockResolvedValueOnce({
          code: 1,
          message: 'Queue is full',
        });

        await act(async () => pathQuote.resolve(queuedQuote));
        expect(
          await screen.findByText('Queue is full', {}, { timeout: 5000 }),
        ).toBeTruthy();
        expect(mockCheckAmount).toHaveBeenCalledTimes(checksBeforePath + 1);
        await expectBlocked(screen);
      });
    });
  });

  describe('Cancel withdrawal on its line', () => {
    const quoteWithTip = (tip: typeof lockCancelTip) => ({
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '1' },
              tip,
            },
          ],
        },
      },
    });
    const findCancel = (screen: ReturnType<typeof render>) =>
      screen.findByRole(
        'button',
        { name: 'Cancel withdrawal' },
        { timeout: 5000 },
      );
    const expectCancelHeld = async (screen: ReturnType<typeof render>) => {
      await waitFor(() =>
        expect(
          screen
            .getByRole('button', { name: 'Cancel withdrawal' })
            .hasAttribute('disabled'),
        ).toBe(true),
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel withdrawal' }),
      );
      await act(async () => undefined);
      expect(mockHandleWithdraw).not.toHaveBeenCalled();
    };

    it('follows the server when it says the withdrawal cannot be cancelled', async () => {
      mockQuote.mockResolvedValue(
        quoteWithTip({
          ...lockCancelTip,
          button: { ...lockCancelTip.button, disabled: true },
        }),
      );
      const screen = render(renderLockForm());
      await findCancel(screen);
      await expectCancelHeld(screen);
    });

    it('holds it without an earn account to send it from', async () => {
      mockQuote.mockResolvedValue(quoteWithTip(lockCancelTip));
      const screen = render(
        <UniversalWithdraw {...props} approveTarget={undefined} />,
      );
      await findCancel(screen);
      await expectCancelHeld(screen);
    });

    it('holds it while a withdrawal is being sent', async () => {
      mockQuote.mockResolvedValue(quoteWithTip(lockCancelTip));
      const screen = render(renderLockForm());
      const cancel = await findCancel(screen);
      expect(cancel.hasAttribute('disabled')).toBe(false);

      const pending = deferred<boolean>();
      mockConfirm.mockReturnValueOnce(pending.promise);
      const withdraw = screen.getByRole('button', { name: 'global.withdraw' });
      await waitFor(
        () => expect(withdraw.hasAttribute('disabled')).toBe(false),
        { timeout: 5000 },
      );
      fireEvent.click(withdraw);
      await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
      await expectCancelHeld(screen);

      await act(async () => pending.resolve(false));
      await waitFor(() =>
        expect(
          screen
            .getByRole('button', { name: 'Cancel withdrawal' })
            .hasAttribute('disabled'),
        ).toBe(false),
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel withdrawal' }),
      );
      await waitFor(() => expect(mockHandleWithdraw).toHaveBeenCalledTimes(1));
    });

    // The phone's withdraw sheet: the small button's 30 pt reach 44 pt
    it("gives the small button the phone's touch area in its withdraw sheet", async () => {
      mockQuote.mockResolvedValue(quoteWithTip(lockCancelTip));
      const screen = render(renderLockForm());
      expect((await findCancel(screen)).getAttribute('data-hit-slop')).toBe(
        null,
      );
      screen.unmount();

      mockPhoneWithdraw.current = true;
      const phone = render(renderLockForm());
      expect((await findCancel(phone)).getAttribute('data-hit-slop')).toBe(
        JSON.stringify({ top: 7, bottom: 7 }),
      );
    });

    it('holds it while an approval is open', async () => {
      mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
      mockQuote.mockResolvedValue(quoteWithTip(lockCancelTip));
      const screen = render(
        <UniversalWithdraw
          {...props}
          protocolInfo={lockProtocolInfo}
          tokenInfo={lockTokenInfo}
        />,
      );
      const cancel = await findCancel(screen);
      expect(cancel.hasAttribute('disabled')).toBe(false);

      const approve = await screen.findByRole(
        'button',
        { name: 'global.approve' },
        { timeout: 5000 },
      );
      await waitFor(
        () => expect(approve.hasAttribute('disabled')).toBe(false),
        { timeout: 5000 },
      );
      fireEvent.click(approve);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      await expectCancelHeld(screen);
    });
  });
  describe('lines, ways and the pinned fee', () => {
    const quoteTwoWays = (queuedTip?: unknown) => ({
      tip: {
        type: 'info',
        text: { text: 'Withdrawals are processed by the vault' },
      },
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'instant',
              title: { text: 'Instant withdrawal' },
              description: { text: '0.995 USDT' },
            },
            {
              withdrawType: 'queued',
              title: { text: 'Queued withdrawal' },
              description: { text: '1 USDT' },
              tip: queuedTip,
            },
          ],
        },
      },
    });
    const underlyingProps: IProps = {
      ...props,
      approveTarget: undefined,
      amountUnit: undefined,
    };
    const footerButton = (screen: ReturnType<typeof render>) =>
      within(screen.getByTestId('form-footer')).getByRole('button');

    const usdAiProps: IProps = {
      ...props,
      providerName: 'USDai',
      networkId: 'evm--42161',
      requestSymbol: 'USDai',
      tokenSymbol: 'sUSDai',
      decimals: 18,
      minAmount: '1',
      initialAmount: '1.1',
      balance: '1.6925',
      amountUnit: 'shares',
      approveTarget: undefined,
      withdrawalSafetyPolicy: undefined,
      showSingleWithdrawPath: false,
      transactionInputTokenAddress: ArbitrumSUSDai,
      transactionOutputTokenAddress: ArbitrumUSDai,
      protocolVault: ArbitrumSUSDai,
      protocolInfo: {
        stakeTag: '',
        providerDetail: { name: 'USD.AI', logoURI: '' },
        vault: ArbitrumSUSDai,
        provider: 'USDai',
        networkId: 'evm--42161',
        symbol: 'USDai',
        withdrawApprove: undefined,
      },
    };

    it('uses the full USDai balance for the warning, checks, quote and submission (OK-69516)', async () => {
      const screen = render(<UniversalWithdraw {...usdAiProps} />);
      expect(screen.getByTestId('earn-withdraw-min-amount')).toBeTruthy();
      const button = footerButton(screen);
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
        timeout: 5000,
      });
      const full = { amount: '1.6925', withdrawAll: true };
      expect(mockCheckAmount).toHaveBeenLastCalledWith(
        expect.objectContaining(full),
      );
      expect(mockQuote).toHaveBeenLastCalledWith(
        expect.objectContaining({ amount: full.amount }),
      );
      fireEvent.click(button);
      await waitFor(() =>
        expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining(full)),
      );
    });

    it('recomputes the USDai remainder at share precision when the balance changes and ignores below-minimum input (OK-69516)', async () => {
      const screen = render(
        <UniversalWithdraw {...usdAiProps} balance="2.099999999999999999" />,
      );
      await waitFor(
        () =>
          expect(mockCheckAmount).toHaveBeenCalledWith(
            expect.objectContaining({
              amount: '2.099999999999999999',
              withdrawAll: true,
            }),
          ),
        { timeout: 5000 },
      );
      screen.rerender(<UniversalWithdraw {...usdAiProps} balance="2.1" />);
      expect(screen.queryByTestId('earn-withdraw-min-amount')).toBeNull();
      await waitFor(() => {
        expect(mockCheckAmount).toHaveBeenLastCalledWith(
          expect.objectContaining({ amount: '1.1', withdrawAll: false }),
        );
        expect(mockQuote).toHaveBeenLastCalledWith(
          expect.objectContaining({ amount: '1.1' }),
        );
      });

      screen.rerender(
        <UniversalWithdraw {...usdAiProps} initialAmount="0.99" />,
      );
      expect(screen.queryByTestId('earn-withdraw-min-amount')).toBeNull();
      await waitFor(() =>
        expect(mockCheckAmount).toHaveBeenCalledWith(
          expect.objectContaining({ amount: '0.99', withdrawAll: false }),
        ),
      );
    });

    it('invalidates USDai preparation when a balance change reverses full redemption (OK-69516)', async () => {
      const pending = deferred<boolean>();
      mockConfirm.mockReturnValueOnce(pending.promise);
      const screen = render(<UniversalWithdraw {...usdAiProps} />);
      const button = footerButton(screen);
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
        timeout: 5000,
      });
      fireEvent.click(button);
      await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
      const { isActionCurrent, isSendCurrent } = mockConfirm.mock.calls[0][0];
      expect(isActionCurrent?.()).toBe(true);
      screen.rerender(<UniversalWithdraw {...usdAiProps} balance="2.1" />);
      expect(isActionCurrent?.()).toBe(false);
      expect(isSendCurrent?.()).toBe(false);
      screen.rerender(<UniversalWithdraw {...usdAiProps} />);
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
        timeout: 5000,
      });
      expect(isActionCurrent?.()).toBe(false);
      expect(isSendCurrent?.()).toBe(false);
      await act(async () => pending.resolve(true));
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '1.1',
      );
    });

    it.each([
      { isNative: false, code: 70_044 },
      { isNative: true, code: 70_044 },
      { isNative: false, code: 70_006 },
    ])(
      'holds only the USDai minimum across path checks (native=$isNative, code=$code, OK-70437)',
      async ({ isNative, code }) => {
        platformEnv.isNative = isNative;
        const firstQuote = deferred<unknown>();
        const nextQuote = deferred<unknown>();
        const finalCheck = deferred<unknown>();
        const feedback = {
          code,
          message:
            code === 70_044
              ? 'Minimum 1 sUSDai'
              : 'Insufficient deposit balance',
        };
        const path = {
          withdrawPath: {
            data: {
              confirmBoxes: [
                {
                  withdrawType: 'queued',
                  title: { text: 'Processed on' },
                  description: { text: '0.427 USDai' },
                  subtitle: { text: 'Dec 31, 2026' },
                },
              ],
            },
          },
        };
        mockQuote
          .mockReturnValueOnce(firstQuote.promise)
          .mockReturnValue(nextQuote.promise);
        mockCheckAmount
          .mockResolvedValueOnce(feedback)
          .mockResolvedValueOnce(feedback)
          .mockReturnValue(finalCheck.promise);
        const screen = render(
          <UniversalWithdraw
            {...underlyingProps}
            networkId="evm--42161"
            providerName="USDai"
            tokenSymbol="sUSDai"
            requestSymbol="USDai"
            balance="1.692488"
            initialAmount={undefined}
            amountUnit="shares"
            minAmount="1"
            transactionInputTokenAddress={ArbitrumSUSDai}
            transactionOutputTokenAddress={ArbitrumUSDai}
            protocolVault={ArbitrumSUSDai}
            withdrawalSafetyPolicy={undefined}
            showSingleWithdrawPath={false}
            protocolInfo={{
              stakeTag: '',
              networkId: 'evm--42161',
              vault: ArbitrumSUSDai,
              provider: 'USDai',
              symbol: 'USDai',
              providerDetail: { name: 'USD.AI', logoURI: '' },
            }}
          />,
        );
        fireEvent.change(screen.getByLabelText('amount'), {
          target: { value: '0.423122' },
        });
        await screen.findByText(feedback.message);
        await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(1));
        await act(async () => firstQuote.resolve(path));
        expect(Boolean(screen.queryByText(feedback.message))).toBe(
          code === 70_044,
        );
        await waitFor(() => expect(mockQuote).toHaveBeenCalledTimes(2));
        await act(async () => nextQuote.resolve(path));
        await waitFor(() => expect(mockCheckAmount).toHaveBeenCalledTimes(3));
        expect(Boolean(screen.queryByText(feedback.message))).toBe(
          code === 70_044,
        );
        expect(footerButton(screen).hasAttribute('disabled')).toBe(true);
        fireEvent.change(screen.getByLabelText('amount'), {
          target: { value: '1.2' },
        });
        expect(screen.queryByText(feedback.message)).toBeNull();
        await act(async () => finalCheck.resolve(feedback));
        expect(screen.queryByText(feedback.message)).toBeNull();
      },
    );

    const goldProps: IProps = {
      ...underlyingProps,
      providerName: 'unitas',
      requestSymbol: 'XAUt',
      tokenSymbol: 'XGLD',
      balance: '0.000196',
      decimals: 18,
      minAmount: '0.0001',
      initialAmount: '0.000049',
      showSingleWithdrawPath: false,
      withdrawalSafetyPolicy: undefined,
      protocolInfo: {
        stakeTag: '',
        networkId: 'evm--1',
        vault: '0xvault',
        provider: 'unitas',
        providerDetail: { name: 'Unitas', logoURI: '' },
        symbol: 'XAUt',
      },
    };
    const goldQuote = {
      tip: { type: 'info', text: { text: 'Next settlement cycle' } },
      withdrawPath: {
        data: {
          confirmBoxes: [
            {
              withdrawType: 'queued',
              title: { text: 'Queued' },
              description: { text: '0.000049 XAUt' },
            },
          ],
        },
      },
    };
    const belowMinimum = { code: 1, message: 'Minimum 0.0001 XGLD' };

    it('presents the Unitas tip and minimum together when the quote arrives first', async () => {
      const check = deferred<unknown>();
      mockCheckAmount.mockReturnValue(check.promise);
      mockQuote.mockResolvedValue(goldQuote);
      const screen = render(<UniversalWithdraw {...goldProps} />);
      await waitFor(
        () =>
          expect(mockQuote).toHaveBeenCalledWith(
            expect.objectContaining({ withdrawType: 'queued' }),
          ),
        { timeout: 3000 },
      );
      expect(screen.queryByTestId('earn-withdraw-form-tip')).toBeNull();
      expect(footerButton(screen).hasAttribute('disabled')).toBe(true);
      await act(async () => check.resolve(belowMinimum));
      await screen.findByText(belowMinimum.message);
      expect(
        screen.getByTestId('earn-withdraw-form-tip').textContent,
      ).toContain('Next settlement cycle');
      expect(footerButton(screen).hasAttribute('disabled')).toBe(true);
      fireEvent.change(screen.getByRole('textbox', { name: 'amount' }), {
        target: { value: '' },
      });
      expect(screen.queryByText(belowMinimum.message)).toBeNull();
      await waitFor(() =>
        expect(screen.queryByTestId('earn-withdraw-form-tip')).toBeNull(),
      );
    });

    it('waits for the Unitas path recheck but releases the error on quote failure', async () => {
      const quote = deferred<unknown>();
      mockQuote.mockImplementation(async () => {
        await quote.promise;
        throw new OneKeyLocalError('Quote failed');
      });
      mockCheckAmount.mockResolvedValue(belowMinimum);
      const screen = render(<UniversalWithdraw {...goldProps} />);
      await waitFor(() => expect(mockQuote).toHaveBeenCalled());
      expect(screen.queryByText(belowMinimum.message)).toBeNull();
      await act(async () => quote.resolve(undefined));
      await screen.findByText(belowMinimum.message);
      expect(footerButton(screen).hasAttribute('disabled')).toBe(true);
    });

    // WD-08: the way picked says what the done view starts from
    it("hands the picked way's You receive to the withdrawal", async () => {
      mockQuote.mockResolvedValue(quoteTwoWays());
      const screen = render(<UniversalWithdraw {...underlyingProps} />);
      await screen.findByRole('radio', { name: /Instant withdrawal/ });
      const button = footerButton(screen);
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
        timeout: 5000,
      });
      fireEvent.click(button);
      await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
      expect(mockConfirm.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          withdrawType: 'instant',
          receiveAmount: '0.995',
        }),
      );
    });

    it('hands no You receive for a cancellation or a swap', async () => {
      mockQuote.mockResolvedValue(quoteTwoWays());
      const cancel = render(
        <UniversalWithdraw {...underlyingProps} initialWithdrawType="cancel" />,
      );
      const cancelButton = footerButton(cancel);
      expect(cancelButton.textContent).toBe('global.confirm');
      await waitFor(
        () => expect(cancelButton.hasAttribute('disabled')).toBe(false),
        { timeout: 5000 },
      );
      fireEvent.click(cancelButton);
      await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
      expect(mockConfirm.mock.calls[0][0].receiveAmount).toBeUndefined();
      cancel.unmount();

      mockConfirm.mockClear();
      mockQuote.mockResolvedValue({
        withdrawPath: {
          data: {
            confirmBoxes: [
              {
                withdrawType: 'instant',
                title: { text: 'Sell' },
                description: { text: '0.995 USDT' },
              },
            ],
          },
        },
      });
      const swap = render(
        <UniversalWithdraw
          {...underlyingProps}
          providerName="pendle"
          withdrawalSafetyPolicy={undefined}
        />,
      );
      const swapButton = footerButton(swap);
      expect(swapButton.textContent).toBe('global.swap');
      await waitFor(
        () => expect(swapButton.hasAttribute('disabled')).toBe(false),
        { timeout: 5000 },
      );
      fireEvent.click(swapButton);
      await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
      expect(mockConfirm.mock.calls[0][0].receiveAmount).toBeUndefined();
    });

    // WD-02: with several ways the picked way's own warning used to show
    // nowhere, and took the form's tip with it
    it("writes the picked way's warning in its row and keeps the form's tip as a line", async () => {
      mockQuote.mockResolvedValue(
        quoteTwoWays({
          type: 'warning',
          text: { text: 'The full unclaimed amount starts a new cooldown' },
        }),
      );
      const screen = render(<UniversalWithdraw {...underlyingProps} />);
      const queued = await screen.findByRole('radio', {
        name: /Queued withdrawal/,
      });
      expect(
        screen.queryByText('The full unclaimed amount starts a new cooldown'),
      ).toBeNull();
      fireEvent.click(queued);
      await waitFor(() =>
        expect(
          screen.getByRole('radio', { name: /Queued withdrawal/ }).textContent,
        ).toContain('The full unclaimed amount starts a new cooldown'),
      );
      await waitFor(() =>
        expect(
          screen.getByTestId('earn-withdraw-form-tip').textContent,
        ).toContain('Withdrawals are processed by the vault'),
      );
      expect(screen.queryByTestId('earn-withdraw-path-tip')).toBeNull();
    });

    // WD-04: a new answer no longer takes the ways away and brings them back
    it('keeps the ways in place, not pressable, while the next answer loads', async () => {
      mockQuote.mockResolvedValue(quoteTwoWays());
      const screen = render(<UniversalWithdraw {...underlyingProps} />);
      await screen.findByRole('radio', { name: /Instant withdrawal/ });
      await waitFor(() =>
        expect(
          screen
            .getByRole('radio', { name: /Queued withdrawal/ })
            .getAttribute('aria-disabled'),
        ).toBe('false'),
      );
      const next = deferred<unknown>();
      mockQuote.mockImplementation(async (...args: unknown[]) =>
        (args[0] as { amount?: string }).amount === '1.5'
          ? next.promise
          : quoteTwoWays(),
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '1.5' },
      });
      await waitFor(() =>
        expect(mockQuote).toHaveBeenCalledWith(
          expect.objectContaining({ amount: '1.5' }),
        ),
      );
      const held = screen.getByRole('radio', { name: /Queued withdrawal/ });
      expect(held.getAttribute('aria-disabled')).toBe('true');
      expect(screen.queryByTestId('earn-withdraw-ways-placeholder')).toBeNull();
      expect(footerButton(screen).hasAttribute('disabled')).toBe(true);
      fireEvent.click(held);
      expect(
        screen
          .getByRole('radio', { name: /Instant withdrawal/ })
          .getAttribute('aria-checked'),
      ).toBe('true');

      await act(async () => next.resolve(quoteTwoWays()));
      await waitFor(() =>
        expect(
          screen
            .getByRole('radio', { name: /Queued withdrawal/ })
            .getAttribute('aria-disabled'),
        ).toBe('false'),
      );
    });

    // WD-07: the shape this vault's ways had last time stands in only for a
    // typed amount, and only until its first answer
    it('stands in for the ways only once an amount is typed, until its answer', async () => {
      keepFirstFrame(
        buildWithdrawWaysOutKey({
          networkId: 'evm--1',
          providerName: 'etherfi',
          symbol: 'eETH',
          vault: '0xvault',
        }),
        [
          { title: { text: '' }, description: { text: '' } },
          { title: { text: '' }, description: { text: '' } },
        ],
      );
      const answer = deferred<unknown>();
      mockQuote.mockReturnValue(answer.promise);
      const screen = render(
        <UniversalWithdraw {...underlyingProps} initialAmount="" />,
      );
      await act(async () => undefined);
      expect(screen.queryByTestId('earn-withdraw-ways-placeholder')).toBeNull();
      expect(screen.queryByRole('radio')).toBeNull();
      expect(mockQuote).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '1' },
      });
      await waitFor(() =>
        expect(
          screen.getByTestId('earn-withdraw-ways-placeholder'),
        ).toBeTruthy(),
      );
      await act(async () => answer.resolve(quoteTwoWays()));
      await waitFor(() =>
        expect(
          screen.queryByTestId('earn-withdraw-ways-placeholder'),
        ).toBeNull(),
      );
      expect(
        await screen.findByRole(
          'radio',
          { name: /Instant withdrawal/ },
          { timeout: 5000 },
        ),
      ).toBeTruthy();
    });

    // G1.12 (B17): the ways before an amount, read only while it is empty
    it('lists the ways before an amount and lets one be picked', async () => {
      mockGetWithdrawWays.mockResolvedValue([
        {
          withdrawType: 'instant',
          feeRate: '0.005',
          availableLiquidity: '210.13',
        },
        { withdrawType: 'queued', feeRate: '0', waitSeconds: 7 * 86_400 },
      ]);
      const screen = render(
        <UniversalWithdraw {...underlyingProps} initialAmount="" />,
      );
      const instant = await screen.findByRole('radio', {
        name: /content__fast/,
      });
      expect(mockGetWithdrawWays).toHaveBeenCalledWith({
        networkId: 'evm--1',
        provider: 'etherfi',
        symbol: 'eETH',
        vault: '0xvault',
        accountAddress: '0xaccount',
      });
      expect(instant.textContent).toContain('0.5%');
      expect(instant.getAttribute('aria-checked')).toBe('true');
      const queued = screen.getByRole('radio', { name: /global\.standard/ });
      expect(queued.textContent).toContain('earn.number_days');
      expect(queued.textContent).toContain('perp.0_fee');
      expect(screen.getByText('defi.available_liquidity')).toBeTruthy();
      expect(mockQuote).not.toHaveBeenCalled();

      fireEvent.click(queued);
      await waitFor(() =>
        expect(
          screen
            .getByRole('radio', { name: /global\.standard/ })
            .getAttribute('aria-checked'),
        ).toBe('true'),
      );
      expect(screen.queryByText('defi.available_liquidity')).toBeNull();

      // The pick carries into the quote once there is an amount
      mockQuote.mockResolvedValue(quoteTwoWays());
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '1' },
      });
      await waitFor(() =>
        expect(
          screen
            .getByRole('radio', { name: /Queued withdrawal/ })
            .getAttribute('aria-checked'),
        ).toBe('true'),
      );
      expect(screen.queryByRole('radio', { name: /content__fast/ })).toBeNull();
    });

    it('leaves a way picked by hand with the stake it was picked for', async () => {
      mockGetWithdrawWays.mockResolvedValue([
        { withdrawType: 'instant', feeRate: '0.005' },
        { withdrawType: 'queued', feeRate: '0', waitSeconds: 7 * 86_400 },
      ]);
      const stake = (identity: string) => (
        <UniversalWithdraw
          {...underlyingProps}
          initialAmount=""
          identity={identity}
        />
      );
      const screen = render(stake('stake-a'));
      const isPicked = (name: RegExp) =>
        screen.getByRole('radio', { name }).getAttribute('aria-checked');
      fireEvent.click(
        await screen.findByRole('radio', { name: /global\.standard/ }),
      );
      await waitFor(() => expect(isPicked(/global\.standard/)).toBe('true'));

      // The same stake again keeps the pick. Another stake starts from the
      // first way, as a form opened for it did when each pick opened one
      screen.rerender(stake('stake-a'));
      expect(isPicked(/global\.standard/)).toBe('true');
      screen.rerender(stake('stake-b'));
      await waitFor(() => expect(isPicked(/content__fast/)).toBe('true'));
      expect(isPicked(/global\.standard/)).toBe('false');
    });

    it("keeps today's empty form when the server has no ways to list", async () => {
      mockGetWithdrawWays.mockResolvedValue(undefined);
      const screen = render(
        <UniversalWithdraw {...underlyingProps} initialAmount="" />,
      );
      await waitFor(() => expect(mockGetWithdrawWays).toHaveBeenCalled());
      await act(async () => undefined);
      expect(screen.queryByRole('radio')).toBeNull();
      expect(screen.queryByText('earn.claimable')).toBeNull();
    });

    it("gives a single way's wait before an amount", async () => {
      mockGetWithdrawWays.mockResolvedValue([
        { withdrawType: 'queued', waitSeconds: 2 * 86_400 },
      ]);
      const screen = render(
        <UniversalWithdraw {...underlyingProps} initialAmount="" />,
      );
      await waitFor(() =>
        expect(screen.getByText('earn.claimable')).toBeTruthy(),
      );
      expect(screen.getByText('earn.up_to_number_days')).toBeTruthy();
      expect(screen.queryByRole('radio')).toBeNull();
    });

    // OK-69217: where the stakes stand in place of the amount box, a list
    // that can take the window's height, what the stake picked brings sits
    // over the button with its fee, in view whatever the list does
    it('pins what the picked stake brings over the fee where the stakes stand in place of the amount box', async () => {
      mockEstimateFee.mockResolvedValue({ feeFiatValue: '0.42' });
      const stakeForm = (
        <UniversalWithdraw
          {...underlyingProps}
          isInModalContext
          amountSlot={<div data-testid="earn-withdraw-orders" />}
        />
      );
      const screen = render(stakeForm);
      await act(async () => {
        mockEstimateResult = await mockEstimateRequest?.();
      });
      screen.rerender(stakeForm);
      const footer = screen.getByTestId('form-footer');
      const inFooter = Array.from(footer.querySelectorAll('[data-testid]')).map(
        (node) => node.getAttribute('data-testid'),
      );
      expect(inFooter).toContain('summary-outcome');
      expect(inFooter.indexOf('summary-outcome')).toBeLessThan(
        inFooter.indexOf('earn-withdraw-network-fee'),
      );
      expect(inFooter).not.toContain('earn-withdraw-orders');
    });

    it('keeps the summary in the form where an amount box or a page holds it', async () => {
      // No stake picked: nothing over the fee, and no room held for it
      const unpicked = render(
        <UniversalWithdraw
          {...underlyingProps}
          isInModalContext
          initialAmount={undefined}
          amountSlot={<div />}
        />,
      );
      await act(async () => undefined);
      expect(unpicked.queryByTestId('summary-outcome')).toBeNull();
      unpicked.unmount();

      // The window's amount box, the summary under it as before
      const boxed = render(
        <UniversalWithdraw {...underlyingProps} isInModalContext />,
      );
      await act(async () => undefined);
      expect(
        boxed
          .getByTestId('form-footer')
          .contains(boxed.getByTestId('summary-outcome')),
      ).toBe(false);
      boxed.unmount();

      // A page's form, its button right under the rows
      const page = render(
        <UniversalWithdraw {...underlyingProps} amountSlot={<div />} />,
      );
      await act(async () => undefined);
      expect(
        page
          .getByTestId('form-footer')
          .contains(page.getByTestId('summary-outcome')),
      ).toBe(false);
    });

    // WD-12, WAYS-01: the fee sits over the button; a fee the wallet can't
    // pay says why and hands the button to the ways that bring its coin
    it('pins the fee over the button and hands the button to the fee ways when short', async () => {
      mockQuote.mockResolvedValue(quoteTwoWays());
      mockEstimateResult = undefined;
      mockFeeShortfall.current = {
        isFeeShort: true,
        feeShortfall: { isShort: true },
        need: { amount: '0.001' },
        refresh: () => undefined,
      };
      mockFeeWays.current = {
        visible: true,
        active: true,
        phase: 'idle',
        purpose: 'fee',
        button: { label: 'Swap ETH', loading: false, disabled: false },
        run: () => mockFeeWaysRun(),
      };
      mockFeeWaysRun.mockResolvedValue(undefined);
      const screen = render(<UniversalWithdraw {...underlyingProps} />);
      await screen.findByRole('radio', { name: /Instant withdrawal/ });
      const footer = screen.getByTestId('form-footer');
      expect(within(footer).getByTestId('earn-ways-row')).toBeTruthy();
      expect(
        within(footer).getByTestId('earn-withdraw-network-fee').textContent,
      ).toBe('global.est_network_feeNot enough ETH');
      const button = footerButton(screen);
      expect(button.textContent).toBe('Swap ETH');
      fireEvent.click(button);
      expect(mockFeeWaysRun).toHaveBeenCalledTimes(1);
      expect(mockConfirm).not.toHaveBeenCalled();
      expect(mockFeeShortfallParams).toHaveBeenLastCalledWith(
        expect.objectContaining({ enabled: true, isSponsored: false }),
      );

      // No way to bring the coin in: the withdrawal stays held
      mockFeeWays.current = {
        ...mockFeeWays.current,
        visible: false,
        active: false,
        button: undefined,
      };
      screen.rerender(<UniversalWithdraw {...underlyingProps} />);
      expect(screen.queryByTestId('earn-ways-row')).toBeNull();
      expect(footerButton(screen).textContent).toBe('global.withdraw');
      await act(async () => undefined);
      expect(footerButton(screen).hasAttribute('disabled')).toBe(true);
    });

    it('leaves the button to a withdrawal already being sent when the fee turns short', async () => {
      mockQuote.mockResolvedValue(quoteTwoWays());
      const pending = deferred<boolean>();
      mockConfirm.mockReturnValueOnce(pending.promise);
      const screen = render(<UniversalWithdraw {...underlyingProps} />);
      await screen.findByRole('radio', { name: /Instant withdrawal/ });
      const button = footerButton(screen);
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
        timeout: 5000,
      });
      fireEvent.click(button);
      await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));

      mockFeeShortfall.current = {
        isFeeShort: true,
        feeShortfall: { isShort: true },
        need: { amount: '0.001' },
        refresh: () => undefined,
      };
      mockFeeWays.current = {
        visible: true,
        active: true,
        phase: 'idle',
        purpose: 'fee',
        button: { label: 'Swap ETH', loading: false, disabled: false },
        run: () => mockFeeWaysRun(),
      };
      screen.rerender(<UniversalWithdraw {...underlyingProps} />);
      expect(footerButton(screen).textContent).toBe('global.withdraw');
      fireEvent.click(footerButton(screen));
      expect(mockFeeWaysRun).not.toHaveBeenCalled();

      await act(async () => pending.resolve(false));
      await waitFor(() =>
        expect(footerButton(screen).textContent).toBe('Swap ETH'),
      );
    });

    // OK-70031: up from the start, the keypad would hold the steps and the
    // button under it
    it('opens with the in-app keypad down, over the button only for the amount', async () => {
      platformEnv.isNative = true;
      mockQuote.mockResolvedValue(quoteTwoWays());
      const typedProps = { ...underlyingProps, initialAmount: undefined };
      const screen = render(
        <UniversalWithdraw {...typedProps} isInModalContext />,
      );
      const amount = screen.getByLabelText('amount');
      const footer = screen.getByTestId('form-footer');
      expect(amount.dataset.inAppKeypad).toBe('true');
      expect(footer.dataset.keypadRaised).toBe('false');
      fireEvent.focus(amount);
      expect(footer.dataset.keypadRaised).toBe('true');
      fireEvent.blur(amount);
      expect(footer.dataset.keypadRaised).toBe('false');

      // The details page's form keeps the system keyboard
      screen.rerender(<UniversalWithdraw {...typedProps} />);
      expect(footer.dataset.keypadRaised).toBeUndefined();
      await act(async () => undefined);
    });

    it('keeps the fee ways off on native, where the fee row stays as it was', async () => {
      platformEnv.isNative = true;
      mockQuote.mockResolvedValue(quoteTwoWays());
      mockFeeShortfall.current = {
        isFeeShort: true,
        feeShortfall: { isShort: true },
        refresh: () => undefined,
      };
      mockFeeWays.current = {
        ...mockFeeWays.current,
        visible: true,
        active: true,
        button: { label: 'Swap ETH', loading: false, disabled: false },
      };
      const screen = render(<UniversalWithdraw {...underlyingProps} />);
      await screen.findByRole('radio', { name: /Instant withdrawal/ });
      expect(screen.queryByTestId('earn-ways-row')).toBeNull();
      const button = footerButton(screen);
      expect(button.textContent).toBe('global.withdraw');
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
        timeout: 5000,
      });
      expect(mockFeeShortfallParams).toHaveBeenLastCalledWith(
        expect.objectContaining({ enabled: false }),
      );
    });

    // WAYS-01 in the phone's withdraw sheet, once it ships: a short fee hands
    // the button to the ways, as on the desktop
    it("hands a short fee to the fee ways in the phone's withdraw sheet", async () => {
      platformEnv.isNative = true;
      mockPhoneWithdraw.current = true;
      mockQuote.mockResolvedValue(quoteTwoWays());
      mockFeeShortfall.current = {
        isFeeShort: true,
        feeShortfall: { isShort: true },
        need: { amount: '0.001' },
        refresh: () => undefined,
      };
      mockFeeWays.current = {
        visible: true,
        active: true,
        phase: 'idle',
        purpose: 'fee',
        button: { label: 'Swap ETH', loading: false, disabled: false },
        run: () => mockFeeWaysRun(),
      };
      const screen = render(<UniversalWithdraw {...underlyingProps} />);
      await screen.findByRole('radio', { name: /Instant withdrawal/ });
      const footer = screen.getByTestId('form-footer');
      expect(within(footer).getByTestId('earn-ways-row')).toBeTruthy();
      expect(footerButton(screen).textContent).toBe('Swap ETH');
      expect(mockFeeShortfallParams).toHaveBeenLastCalledWith(
        expect.objectContaining({ enabled: true }),
      );
    });

    it('says a sponsored fee is sponsored', async () => {
      mockQuote.mockResolvedValue(quoteTwoWays());
      mockFeeSponsored.current = true;
      mockEstimateFee.mockResolvedValue({ feeFiatValue: '0.42' });
      const screen = render(<UniversalWithdraw {...underlyingProps} />);
      await screen.findByRole('radio', { name: /Instant withdrawal/ });
      await act(async () => {
        mockEstimateResult = await mockEstimateRequest?.();
      });
      screen.rerender(<UniversalWithdraw {...underlyingProps} />);
      expect(screen.getByTestId('earn-withdraw-network-fee').textContent).toBe(
        `global.est_network_fee${ETranslations.wallet_onekey_sponsored__title}`,
      );
    });

    // OK-69218: a failed estimate read as a dash on a page and left the
    // window's row out, as if there were nothing to estimate
    it('says a failed estimate in the fee row and asks again on Retry', async () => {
      mockQuote.mockResolvedValue(quoteTwoWays());
      const screen = render(
        <UniversalWithdraw {...underlyingProps} isInModalContext />,
      );
      await screen.findByRole('radio', { name: /Instant withdrawal/ });
      await waitFor(
        () => expect(footerButton(screen).hasAttribute('disabled')).toBe(false),
        { timeout: 5000 },
      );
      const feeRow = () => screen.getByTestId('earn-withdraw-network-fee');
      mockEstimateFee.mockRejectedValueOnce(new Error('offline'));
      await act(async () => {
        await expect(mockEstimateRequest?.()).rejects.toThrow('offline');
      });
      expect(feeRow().textContent).toBe('global.est_network_feeglobal.retry');
      // The button does not wait on the fee, as before
      expect(
        screen
          .getByRole('button', { name: 'global.withdraw' })
          .hasAttribute('disabled'),
      ).toBe(false);

      mockEstimateFee.mockResolvedValueOnce({ feeFiatValue: '0.42' });
      await act(async () => {
        fireEvent.click(
          within(feeRow()).getByRole('button', { name: 'global.retry' }),
        );
      });
      await act(async () => {
        mockEstimateResult = await mockEstimateRun;
      });
      screen.rerender(
        <UniversalWithdraw {...underlyingProps} isInModalContext />,
      );
      expect(feeRow().textContent).toBe('global.est_network_fee0.42');
    });

    // Asked again from the row, an estimate that failed again was a
    // rejection nothing took. Jest fails a test on one left unhandled
    it('keeps Retry on the fee row when the estimate fails again', async () => {
      mockQuote.mockResolvedValue(quoteTwoWays());
      const screen = render(
        <UniversalWithdraw {...underlyingProps} isInModalContext />,
      );
      await screen.findByRole('radio', { name: /Instant withdrawal/ });
      await waitFor(
        () => expect(footerButton(screen).hasAttribute('disabled')).toBe(false),
        { timeout: 5000 },
      );
      const feeRow = () => screen.getByTestId('earn-withdraw-network-fee');
      mockEstimateFee.mockRejectedValueOnce(new Error('offline'));
      await act(async () => {
        await expect(mockEstimateRequest?.()).rejects.toThrow('offline');
      });
      expect(feeRow().textContent).toBe('global.est_network_feeglobal.retry');

      mockEstimateFee.mockRejectedValueOnce(new Error('still offline'));
      await act(async () => {
        fireEvent.click(
          within(feeRow()).getByRole('button', { name: 'global.retry' }),
        );
      });
      await act(async () => {
        await expect(mockEstimateRun).rejects.toThrow('still offline');
        await new Promise((done) => {
          setTimeout(done, 0);
        });
      });
      expect(feeRow().textContent).toBe('global.est_network_feeglobal.retry');
    });

    it('does not fail the row for an older estimate that fails after a newer one was asked', async () => {
      mockQuote.mockResolvedValue(quoteTwoWays());
      const screen = render(<UniversalWithdraw {...underlyingProps} />);
      await screen.findByRole('radio', { name: /Instant withdrawal/ });
      const feeRow = () => screen.getByTestId('earn-withdraw-network-fee');
      const older = deferred<unknown>();
      const newer = deferred<unknown>();
      mockEstimateFee
        .mockReturnValueOnce(older.promise)
        .mockReturnValueOnce(newer.promise);
      const olderRequest = mockEstimateRequest?.();
      const newerRequest = mockEstimateRequest?.();
      await act(async () => {
        older.resolve(Promise.reject(new Error('old fee failure')));
        await expect(olderRequest).rejects.toThrow('old fee failure');
      });
      expect(within(feeRow()).queryByRole('button')).toBeNull();

      await act(async () => {
        newer.resolve({ feeFiatValue: '0.42' });
        mockEstimateResult = await newerRequest;
      });
      screen.rerender(<UniversalWithdraw {...underlyingProps} />);
      expect(feeRow().textContent).toBe('global.est_network_fee0.42');
    });

    // WD-13: Lido's fee can't be estimated before its permit is signed: the
    // row is there, with a dash
    it("gives Lido's form its fee row with a dash", async () => {
      const screen = render(
        <UniversalWithdraw
          {...underlyingProps}
          providerName="lido"
          withdrawalSafetyPolicy={undefined}
        />,
      );
      await act(async () => undefined);
      const fee = screen.getByTestId('earn-withdraw-network-fee');
      await waitFor(() =>
        expect(fee.getAttribute('data-loading')).toBe('false'),
      );
      expect(fee.textContent).toBe('global.est_network_fee');
    });

    // WD-16: the server's warnings and the minimum are lines, a link a button
    // on its line
    it('writes the server alerts and the minimum as lines under the amount', async () => {
      mockQuote.mockResolvedValue(quoteTwoWays());
      mockCheckAmount.mockResolvedValue({
        code: 0,
        data: {
          alerts: [
            {
              type: 'warning',
              text: { text: 'Liquidity is low' },
              button: {
                text: { text: 'Learn more' },
                type: 'link',
                data: { link: 'https://example.test/liquidity' },
              },
            },
          ],
        },
      });
      const screen = render(
        <UniversalWithdraw {...underlyingProps} minAmount="0.8" balance="2" />,
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '1.5' },
      });
      const alert = await screen.findByTestId(
        'earn-withdraw-check-alert-0',
        undefined,
        { timeout: 5000 },
      );
      expect(alert.textContent).toContain('Liquidity is low');
      fireEvent.click(
        within(alert).getByRole('button', { name: 'Learn more' }),
      );
      expect(mockOpenWebSite).toHaveBeenCalledWith(
        expect.objectContaining({
          webSite: expect.objectContaining({
            url: 'https://example.test/liquidity',
          }),
        }),
      );
      expect(screen.getByTestId('earn-withdraw-min-amount').textContent).toBe(
        'earn.unstake_all_due_to_min_withdrawal',
      );
    });

    // GLOBAL-12: a read that failed says so on its line, with Retry
    it('puts a failed read of the withdrawal assets on a line with Retry', async () => {
      const retry = jest.fn();
      const screen = render(
        <UniversalWithdraw
          {...props}
          approveTarget={undefined}
          withdrawAssetsStatus="error"
          onRetryWithdrawAssets={retry}
        />,
      );
      const line = await screen.findByTestId('earn-withdraw-assets-error');
      expect(line.textContent).toContain('global.an_error_occurred');
      fireEvent.click(
        within(line).getByRole('button', { name: 'global.retry' }),
      );
      expect(retry).toHaveBeenCalledTimes(1);
    });

    // WD-18: the step running spins
    it('spins the approval step while the approval is open', async () => {
      mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
      const screen = render(<UniversalWithdraw {...props} />);
      await waitFor(() =>
        expect(
          screen.getByTestId('withdraw-progress').getAttribute('data-running'),
        ).toBe('false'),
      );
      await openApproval(screen);
      await waitFor(() =>
        expect(
          screen.getByTestId('withdraw-progress').getAttribute('data-running'),
        ).toBe('true'),
      );
    });

    it('keeps native and narrow web (< 768 px) on legacy notices, inline fee, and no empty-amount withdraw-ways preview while phone withdraw sheet is off', async () => {
      const originalMatchMedia = globalThis.matchMedia;
      globalThis.matchMedia = jest.fn().mockImplementation((query: string) => ({
        matches: query === '(max-width: 767px)',
        media: query,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      }));
      try {
        mockGetWithdrawWays.mockResolvedValue([
          { withdrawType: 'instant', feeRate: '0', waitSeconds: 0 },
          { withdrawType: 'queued', feeRate: '0', waitSeconds: 86_400 },
        ]);
        const screen = render(
          <UniversalWithdraw
            {...underlyingProps}
            initialAmount=""
            minAmount="0.8"
            balance="2"
          />,
        );
        await act(async () => undefined);
        expect(mockGetWithdrawWays).not.toHaveBeenCalled();
        expect(
          screen.queryByRole('radio', { name: /content__fast/ }),
        ).toBeNull();
        expect(screen.queryByTestId('earn-withdraw-network-fee')).toBeNull();

        mockQuote.mockResolvedValue(quoteTwoWays());
        fireEvent.change(screen.getByLabelText('amount'), {
          target: { value: '1.5' },
        });
        await screen.findByRole('radio', { name: /Instant withdrawal/ });
        expect(screen.queryByTestId('earn-withdraw-min-amount')).toBeNull();
      } finally {
        globalThis.matchMedia = originalMatchMedia;
      }
    });

    it('keeps queued Cancel withdrawal reachable on legacy layouts when Instant is active, and passes sponsorship and Pendle inline fees', async () => {
      platformEnv.isNative = true;
      mockPhoneWithdraw.current = false;
      mockShowTransactionSection.current = true;
      mockFeeSponsored.current = true;
      mockInlineEstimateFee.mockClear();
      mockPendleLayout.current = {
        isPendleLikeLayout: true,
        pendleAccordionItems: [<div key="pendle-rate">Pendle Rate</div>],
      };
      mockEstimateFee.mockResolvedValue({
        feeFiatValue: '0',
        sponsor: { sponsored: true },
      });

      try {
        mockQuote.mockResolvedValue({
          withdrawPath: {
            data: {
              confirmBoxes: [
                {
                  withdrawType: 'instant',
                  title: { text: 'Instant' },
                  description: { text: '1' },
                },
                {
                  withdrawType: 'queued',
                  title: { text: 'Queued' },
                  description: { text: '1' },
                  disabled: true,
                  tip: {
                    type: 'info',
                    text: { text: 'Pending withdrawal queued' },
                    button: {
                      type: EStakingActionType.CancelWithdrawal,
                      text: { text: 'Cancel withdrawal' },
                    },
                  },
                },
              ],
            },
          },
        });
        const renderProps = {
          ...underlyingProps,
          protocolInfo: {
            ...underlyingProps.protocolInfo!,
            earnAccount: {
              accountId: 'account-a',
              networkId: 'evm--1',
              accountAddress: '0xaccount',
            } as never,
          },
        };
        const screen = render(<UniversalWithdraw {...renderProps} />);
        const cancelBtn = await screen.findByRole(
          'button',
          { name: 'Cancel withdrawal' },
          { timeout: 5000 },
        );
        expect(cancelBtn.getAttribute('aria-disabled')).toBe('false');
        fireEvent.click(cancelBtn);
        await waitFor(() =>
          expect(mockHandleWithdraw).toHaveBeenCalledWith(
            expect.objectContaining({
              withdrawType: EStakingActionType.CancelWithdrawal,
              accountId: 'account-a',
            }),
          ),
        );

        await act(async () => {
          mockEstimateResult = await mockEstimateRequest?.();
        });
        screen.rerender(<UniversalWithdraw {...renderProps} />);

        // EstimateNetworkFee renders inline even for Pendle layouts and receives isSponsored
        expect(mockInlineEstimateFee).toHaveBeenCalledWith(
          expect.objectContaining({
            isSponsored: true,
            isVisible: true,
          }),
        );
      } finally {
        platformEnv.isNative = false;
        mockShowTransactionSection.current = false;
        mockFeeSponsored.current = false;
        mockPendleLayout.current = undefined;
      }
    });
  });
});
