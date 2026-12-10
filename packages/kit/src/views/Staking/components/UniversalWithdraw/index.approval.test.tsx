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

import { act, fireEvent, render, waitFor } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import { useUniversalWithdraw } from '../../hooks/useUniversalHooks';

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

jest.mock('../EarnFormFooter', () => ({
  useIsEarnActionInline: (isInModalContext: boolean) => !isInModalContext,
  EarnFormFooter: ({
    confirmText,
    confirmButtonProps,
    progress,
    keyboardStage,
  }: {
    confirmText: string;
    confirmButtonProps: {
      onPress: () => void;
      disabled?: boolean;
      loading?: boolean;
    };
    progress?: ReactNode;
    keyboardStage?: ReactNode;
  }) => {
    mockFooterAction(confirmButtonProps.onPress);
    return (
      <div>
        {progress}
        <button
          type="button"
          disabled={confirmButtonProps.disabled}
          data-loading={Boolean(confirmButtonProps.loading)}
          onClick={confirmButtonProps.onPress}
        >
          {confirmText}
        </button>
        {keyboardStage}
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
    return <div>{children}</div>;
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
    action?: { primary: string; onPrimaryPress: () => void };
    renderTitle?: () => ReactNode;
    descriptionComponent?: ReactNode;
  }) => (
    <div>
      {title || renderTitle?.()}
      {descriptionComponent}
      {action ? (
        <button type="button" onClick={action.onPrimaryPress}>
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
    }: {
      children?: ReactNode;
      onPress?: () => void;
      disabled?: boolean;
      loading?: boolean;
    }) => (
      <button
        type="button"
        onClick={onPress}
        disabled={disabled}
        data-loading={Boolean(loading)}
      >
        {children}
      </button>
    ),
    Divider: Container,
    HeightTransition: Container,
    Icon: Container,
    IconButton: Container,
    Image: Container,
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
      assertEarnApproval: (params: unknown) => mockAssertEarnApproval(params),
      getStakingConfigs: jest.fn().mockResolvedValue({}),
      buildUnstakeTransaction: (params: unknown) => mockBuildUnstake(params),
      buildInternalDappTx: (params: unknown) => mockBuildInternal(params),
      addEarnOrder: (params: unknown, options?: unknown) =>
        mockAddEarnOrder(params, options),
      checkAmount: (...args: unknown[]) => mockCheckAmount(...args),
      getTransactionConfirmation: (...args: unknown[]) => mockQuote(...args),
      estimateFee: (...args: unknown[]) => mockEstimateFee(...args),
    },
  },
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
  useBrowserAction: () => ({ current: { handleOpenWebSite: jest.fn() } }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
// The in-app keypad is native only, so these renders never show it
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountKeypad: () => null,
  AmountKeypadPanel: () => null,
  AmountKeypadShortcut: () => null,
  AmountRejectShake: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: () => null,
  calcPercentBalance: jest.fn(),
}));
jest.mock(
  '@onekeyhq/kit/src/components/PercentageStageOnKeyboard/useAmountInputFocus',
  () => ({
    useAmountInputFocus: () => ({
      isAmountFocused: false,
      onAmountFocusChange: jest.fn(),
    }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/EarnRiskWarningDialog',
  () => ({ useEarnRiskWarningGate: () => mockRiskAccepted }),
);
jest.mock('../../hooks/useEarnSignMessageWithoutVerify', () => ({
  useEarnSignMessageWithoutVerify: () => mockSignMessage,
}));
jest.mock('../../hooks/usePendleLayoutState', () => ({
  usePendleLayoutState: () => ({
    showPendleTransactionSection: mockShowTransactionSection.current,
  }),
}));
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
  useHandleWithdraw: () => jest.fn(),
}));
jest.mock('../CalculationList', () => ({ CalculationListItem: () => null }));
jest.mock('../EstimateNetworkFee', () => ({
  EstimateNetworkFee: ({
    loading,
    estimateFeeResp,
  }: {
    loading?: boolean;
    estimateFeeResp?: { feeFiatValue?: string };
  }) => (
    <div
      data-testid="estimate-fee"
      data-loading={Boolean(loading)}
      data-value={estimateFeeResp?.feeFiatValue ?? ''}
    />
  ),
}));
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
  EarnFormRow: ({ label, value }: { label: string; value?: ReactNode }) => (
    <div>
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
  StakeProgress: ({ currentStep }: { currentStep: number }) => (
    <div data-testid="withdraw-progress" data-step={currentStep} />
  ),
}));
jest.mock('../StakingAmountInput', () => ({
  StakingAmountInput: ({
    value,
    onChange,
    onBlur,
    balanceProps,
  }: {
    value: string;
    onChange: (value: string) => void;
    onBlur?: () => void;
    balanceProps?: { onPress?: () => void };
  }) => (
    <>
      <input
        aria-label="amount"
        value={value}
        onBlur={onBlur}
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

describe('UniversalWithdraw share approval continuation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    platformEnv.isDesktop = false;
    mockClaimLoading.current = false;
    mockAssertEarnApproval.mockReset().mockResolvedValue();
    mockAllowanceValue.current = '0';
    mockRouteFocus.current = true;
    mockShowTransactionSection.current = false;
    mockEstimateResult = undefined;
    mockFetchAllowance.mockReset();
    mockSignMessage.mockReset();
    mockPriceImpact.mockReset();
    mockHighPriceDialog.mockReset();
    mockEstimateRequest = undefined;
    mockRunEstimateOnDepsChange = false;
    mockEstimateFee.mockResolvedValue({});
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

  it('disables a withdrawal immediately when the typed amount exceeds the displayed balance', async () => {
    const screen = render(
      <UniversalWithdraw
        {...props}
        approveTarget={undefined}
        initialAmount={undefined}
      />,
    );
    const input = screen.getByLabelText('amount');
    fireEvent.change(input, { target: { value: '2.1' } });
    expect(
      screen.getByText(ETranslations.earn_insufficient_balance),
    ).toBeTruthy();
    const button = screen.getByRole('button', { name: 'global.withdraw' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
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

  it('keeps the fee placeholder for the latest request and supports retry after failure', async () => {
    mockShowTransactionSection.current = true;
    mockEstimateFee.mockResolvedValueOnce({ feeFiatValue: '1' });
    const screen = render(<UniversalWithdraw {...props} />);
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
    expect(screen.getByTestId('estimate-fee').getAttribute('data-value')).toBe(
      '1',
    );

    screen.rerender(
      <UniversalWithdraw {...props} transactionOutputTokenAddress="0xother" />,
    );
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    expect(
      screen.getByTestId('estimate-fee').getAttribute('data-loading'),
    ).toBe('true');
    expect(screen.getByTestId('estimate-fee').getAttribute('data-value')).toBe(
      '',
    );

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
    expect(
      screen.getByTestId('estimate-fee').getAttribute('data-loading'),
    ).toBe('true');
    await act(async () => {
      newer.resolve(Promise.reject(new Error('fee failure')));
      await expect(newerRequest).rejects.toThrow('fee failure');
    });
    expect(screen.queryByTestId('estimate-fee')).toBeNull();

    const retry = deferred<unknown>();
    mockEstimateFee.mockReturnValueOnce(retry.promise);
    let retryRequest: Promise<unknown> | undefined;
    act(() => {
      retryRequest = mockEstimateRequest?.();
    });
    await waitFor(() =>
      expect(
        screen.getByTestId('estimate-fee').getAttribute('data-loading'),
      ).toBe('true'),
    );
    await act(async () => {
      retry.resolve({ feeFiatValue: '2' });
      mockEstimateResult = await retryRequest;
    });
    screen.rerender(
      <UniversalWithdraw {...props} transactionOutputTokenAddress="0xother" />,
    );
    expect(
      screen.getByTestId('estimate-fee').getAttribute('data-loading'),
    ).toBe('false');
    expect(screen.getByTestId('estimate-fee').getAttribute('data-value')).toBe(
      '2',
    );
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
    mockSignMessage.mockResolvedValue({
      signature: 'signed',
      message: 'message',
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
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockSignMessage).toHaveBeenCalledTimes(3));
  });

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

  it('keeps a disabled path claim independent from selection and preserves its tip', async () => {
    platformEnv.isDesktop = true;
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
    const queued = await screen.findByRole('radio', { name: 'Queued' });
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
    expect(
      screen.getByText('Claim the previous withdrawal first'),
    ).toBeTruthy();
    expect(screen.getByText('Additional claim information')).toBeTruthy();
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
    claimButton.disabled = false;
    platformEnv.isDesktop = false;
    screen.rerender(renderForm());
    const nonDesktopPath = screen.getByRole('radio', { name: 'Queued' });
    expect(
      nonDesktopPath.parentElement?.contains(
        screen.getByRole('button', { name: 'Claim' }),
      ),
    ).toBe(false);
    expect(
      screen.getByText('Claim the previous withdrawal first'),
    ).toBeTruthy();
  });

  it('keeps a single-path claim available even when a single path card is hidden', async () => {
    platformEnv.isDesktop = true;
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
    platformEnv.isDesktop = true;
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
    platformEnv.isDesktop = true;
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

  it('does not continue when the broadcast result has no transaction id', async () => {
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
    act(() => mockNavigate.mock.calls[0][0].onSuccess([]));
    expect(mockToastMessage).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('data-loading')).toBe('true');
    expect(mockWaitForStatus).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('does not apply an old pending approval fact to a new account', async () => {
    mockFetchAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(<UniversalWithdraw {...props} />);
    const confirmation = await openApproval(screen);
    act(() => confirmation.onSuccess([]));
    expect(mockToastMessage).toHaveBeenCalledTimes(1);
    expect(
      screen
        .getByRole('button', { name: 'global.approve' })
        .getAttribute('data-loading'),
    ).toBe('true');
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
});
