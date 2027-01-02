/** @jest-environment jsdom */
import { Suspense, startTransition, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { UniversalStake } from '.';

import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
} from '@testing-library/react';

import type { IWrappedInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { EthereumWETH } from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPermitCache } from '@onekeyhq/shared/types/earn';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import { EApproveType, EEarnLabels } from '@onekeyhq/shared/types/staking';
import type { IEarnPermit2ApproveSignData } from '@onekeyhq/shared/types/staking';
import { EWrappedType } from '@onekeyhq/shared/types/swap/types';
import type { IFetchTokenDetailItem } from '@onekeyhq/shared/types/token';
import type { IBroadcastAcceptedFact } from '@onekeyhq/shared/types/tx';

import { permitStakeWorkflowRegistry } from '../../earnDepositTask/permitStakeWorkflowRegistry';
import { depositTaskRegistry } from '../../earnDepositTask/registry';
import {
  createDepositTask,
  reduceDepositTask,
} from '../../earnDepositTask/state';
import {
  getDepositTaskOwnerKey,
  useRetainedDepositTask,
} from '../../earnDepositTask/useRetainedDepositTask';
import { useUniversalStake } from '../../hooks/useUniversalHooks';

import { EarnFormCompactContext } from './EarnFormSummary';

import type {
  IDepositTaskHandle,
  IEarnStakeConfirmParams,
} from '../../earnDepositTask/types';

jest.mock('../ServerExecutedOrderDialog', () => ({
  showServerExecutedOrderDialog: jest.fn(),
}));
jest.mock('../ClaimConversionDialog', () => ({
  runClaimConversion: jest.fn(),
}));

type IConfirm = {
  wrappedInfo?: IWrappedInfo;
  approvesInfo: { amount: string }[];
  onBeforeSend?: () => void | Promise<void>;
  onBeforePreActions?: () => void | Promise<void>;
  onCancel?: () => void;
  onLateBroadcastAccepted?: (
    fact: IBroadcastAcceptedFact,
  ) => void | Promise<void>;
  onSuccess: (
    data: {
      signedTx?: { txid: string };
      decodedTx: { txid: string; status?: string };
    }[],
  ) => void;
};
let mockSelectorEpoch = 0;
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnSelectorRevision', () => ({
  useEarnSelectorRevision: () => {
    const captured = mockSelectorEpoch;
    return { isCurrent: () => captured === mockSelectorEpoch };
  },
}));
// A desktop-design window by default; narrow windows and native follow the
// phone design
const mockEarnLayout = { wide: true };
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout')
  >('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout');
  return {
    ...actual,
    useIsEarnDesktopDesign: () =>
      actual.isEarnDesktopDesignPlatform() && mockEarnLayout.wide,
  };
});
// The ways row (WAYS-01) belongs to its own unit: here it is a state the
// form reads, idle unless a test sets it
const mockWaysState: {
  visible: boolean;
  active: boolean;
  phase: string;
  purpose: string;
  button?: { label: string; loading?: boolean; disabled?: boolean };
  run: jest.Mock;
  secondary?: { key: string; label: string };
  runWay?: (key: string) => Promise<void>;
} = {
  visible: false,
  active: false,
  phase: 'idle',
  purpose: 'fee',
  run: jest.fn(),
};
// What the form last asked the ways for
const mockWaysParams: { pairOutsideWays?: boolean } = {};
const mockFeeShortfall = { isFeeShort: false, refresh: jest.fn() };
jest.mock('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils')
  >('@onekeyhq/kit/src/views/Earn/components/EarnWaysRow/earnWays.utils'),
  EarnFeeShortReason: ({
    children,
  }: {
    children?: import('react').ReactNode;
  }) => <span>{children}</span>,
  EarnWaysFundingValue: () => null,
  EarnWaysRow: () => <div data-testid="earn-ways-row" />,
  useEarnFeeShortReason: () => 'fee-short-reason',
  useEarnFeeShortfall: () => mockFeeShortfall,
  useEarnWays: (params: { pairOutsideWays?: boolean }) => {
    mockWaysParams.pairOutsideWays = params.pairOutsideWays;
    return mockWaysState;
  },
  // As the row's own does: the second button runs its way by key
  getEarnWaysSecondaryAction: (state?: typeof mockWaysState) => {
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

const mockAmountInputChange: { current?: (value: string) => void } = {};
// The box the Earn window kept from the last protocol's form, when there is one
const mockAmountBoxCarry: {
  current: {
    box: {
      current?: { title: string; tokenSymbol?: string; balance?: string };
    };
    keepsToken: boolean;
  } | null;
} = { current: null };
const mockEmptyGlobalError = { enabled: false };
const mockDelayedAlertAction: {
  enabled: boolean;
  callback?: () => void;
} = { enabled: false };
const mockNavigate = jest.fn<Promise<void>, [IConfirm]>();
const mockDialog = jest.fn<
  void,
  [{ onConfirm: (dialog: { close: () => Promise<void> }) => Promise<void> }]
>();
const mockWaitStatus = jest.fn<
  Promise<EOnChainHistoryTxStatus | undefined>,
  [unknown]
>();
const mockAllowance = jest.fn<Promise<{ allowanceParsed: string }>, []>();
const mockWrappedBalance = jest.fn<
  Promise<IFetchTokenDetailItem[]>,
  [unknown]
>();
const mockCheck = jest.fn<Promise<unknown>, [unknown]>();
const mockToast = jest.fn<void, [unknown]>();
const mockToastIfError = jest.fn<void, [unknown]>();
const mockShowToastOfError = jest.fn<void, [unknown]>();
const mockRisk = jest.fn<Promise<boolean>, [unknown]>();
const mockTrack = jest.fn<void, [string]>();
const mockRetryAllowance = jest.fn();
const mockAllowanceState = { available: true, error: false, value: '1' };
const mockPreviewAllowance = { value: undefined as string | undefined };
const mockRealPreview = { enabled: false };
const mockRealQuoteRefresh = { enabled: false };
const mockPreviewFocus = { focused: true };
const mockPreviewOptions = jest.fn();
const mockStakeProgress = jest.fn();
const mockStakeTaskProgress = jest.fn();
const mockPendleLayout = jest.fn();
const mockShowEstimate = { value: false };
const mockAccount = jest.fn<Promise<{ address: string }>, [unknown]>();
const mockAssertEarnApproval = jest.fn<Promise<void>, [unknown]>();
const mockBot = jest.fn<Promise<boolean>, [unknown]>();
const mockEstimate = jest.fn<Promise<unknown>, [unknown]>();
const mockConfirmation = jest.fn<Promise<unknown>, [unknown]>();
const mockBuildStake = jest.fn<Promise<unknown>, [unknown]>();
const mockPrepareWrap = jest.fn<Promise<IWrappedInfo>, [unknown]>();
type IOrderResult =
  | { localStatus: 'saved'; remoteStatus: 'synced' }
  | { localStatus: 'saved'; remoteStatus: 'failed' | 'pending' }
  | { localStatus: 'failed'; remoteStatus: 'notAttempted' };
const mockAddOrder = jest.fn<Promise<IOrderResult>, [unknown]>();
const mockTaskAddress = jest.fn<Promise<string>, []>();
const mockTaskSuccess = jest.fn<void, [unknown]>();
const mockTaskSubmitted = jest.fn<void, [string]>();
const mockBuildInternal = jest.fn<Promise<unknown>, [unknown]>();
const mockStakefishSign = jest.fn<
  Promise<{ signature: string; message: string; expiredAt?: string }>,
  [unknown]
>();
const mockPermitSign = jest.fn<
  Promise<{ signature: string; unsignedMessage: IEarnPermit2ApproveSignData }>,
  [unknown]
>();
const mockPermitCache = jest.fn<IEarnPermitCache | null, [unknown]>();
const mockUpdatePermitCache = jest.fn<void, [unknown]>();
const mockRemovePermitCache = jest.fn<void, [unknown]>();
const mockPriceImpactDialog = jest.fn<
  Promise<boolean>,
  Parameters<
    typeof import('../showHighPriceImpactDialog').showHighPriceImpactDialog
  >
>();
const mockGasAlert = jest.fn<
  void,
  [
    {
      onConfirm: (dialog: { close: () => Promise<void> }) => Promise<void>;
      onCancel?: () => void;
    },
  ]
>();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: { short?: string }) => {
      if (mockEmptyGlobalError.enabled && id === 'global.an_error_occurred') {
        return '';
      }
      // The shortfall line names how much is missing
      return values?.short ? `${id} ${values.short}` : id;
    },
  }),
}));
jest.mock('react-native-reanimated', () => ({
  useReducedMotion: () => false,
  Easing: { bezierFn: () => (value: number) => value },
}));
jest.mock('@onekeyhq/kit/src/components/HyperlinkText', () => ({
  FormatHyperlinkText: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('../../../Earn/earnSwap', () => ({
  prepareEarnWrap: (input: unknown) => mockPrepareWrap(input),
}));
jest.mock('react-native', () => ({
  Keyboard: { dismiss: jest.fn() },
  StyleSheet: { hairlineWidth: 1 },
  Platform: {
    OS: 'web',
    select: (items: Record<string, unknown>) => items.web ?? items.default,
  },
}));
// The phone panel's phase and its keyboard: their own cases set them
let mockEarnPhoneSheet = false;
let mockKeyboardShown = false;
jest.mock('@onekeyhq/components', () => {
  const deferredPromise = jest.requireActual<
    typeof import('@onekeyhq/components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  const Container = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  const Page = Object.assign(Container, {
    Footer: Container,
    FooterActions: ({
      onConfirmText,
      confirmButtonProps,
      cancelButton,
    }: {
      onConfirmText: string;
      confirmButtonProps: {
        onPress: () => void;
        disabled?: boolean;
        loading?: boolean;
      };
      cancelButton?: ReactNode;
    }) => (
      <>
        {cancelButton}
        <button
          type="button"
          onClick={confirmButtonProps.onPress}
          disabled={confirmButtonProps.disabled || confirmButtonProps.loading}
          data-loading={confirmButtonProps.loading ? 'true' : 'false'}
        >
          {onConfirmText}
        </button>
      </>
    ),
  });
  const Accordion = Object.assign(Container, {
    Item: Container,
    Trigger: Container,
    Content: Container,
    HeightAnimator: Container,
  });
  const Popover = Object.assign(Container, {
    Trigger: Container,
    Content: Container,
  });
  return {
    Page,
    Accordion,
    Popover,
    Button: ({
      children,
      onPress,
    }: {
      children?: ReactNode;
      onPress?: () => void;
    }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
    ButtonPressHapticProvider: Container,
    ImpactFeedbackStyle: { Light: 'light' },
    NoticeGroup: Container,
    Notice: ({
      action,
      title,
      type,
    }: {
      action?: { primary: string; onPrimaryPress: () => void };
      title?: ReactNode;
      type?: string;
    }) =>
      action ? (
        <div data-testid={`alert-${type ?? ''}`}>
          {title}
          <button
            type="button"
            onClick={() => {
              if (mockDelayedAlertAction.enabled) {
                mockDelayedAlertAction.callback = action.onPrimaryPress;
              } else {
                action.onPrimaryPress();
              }
            }}
          >
            {action.primary}
          </button>
        </div>
      ) : (
        <div data-testid={`alert-${type ?? ''}`}>{title}</div>
      ),
    Divider: Container,
    AnimatePresence: Container,
    HeightTransition: Container,
    Icon: Container,
    IconButton: Container,
    Image: Container,
    NumberSizeableText: Container,
    SizableText: Container,
    Skeleton: Object.assign(Container, {
      BodyMd: () => <div data-testid="skeleton" />,
      BodyLg: () => <div data-testid="skeleton" />,
    }),
    Stack: Container,
    XStack: Container,
    YStack: Container,
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: deferredPromise.useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
    Dialog: {
      show: (params: Parameters<typeof mockDialog>[0]) => mockDialog(params),
    },
    Toast: {
      message: (p: unknown) => mockToast(p),
      error: (p: unknown) => mockToast(p),
    },
    useIsKeyboardShown: () => mockKeyboardShown,
  };
});
jest.mock('@onekeyhq/kit/src/views/Earn/earnPhoneRollout', () => ({
  useIsEarnPhoneSheet: () => mockEarnPhoneSheet,
}));
// Each part of the summary marked where it renders
jest.mock('./EarnFormSummary', () => {
  const actual =
    jest.requireActual<typeof import('./EarnFormSummary')>('./EarnFormSummary');
  return {
    ...actual,
    EarnFormSummaryPart: (
      partProps: ComponentProps<typeof actual.EarnFormSummaryPart>,
    ) => (
      <div data-testid={`summary-part-${partProps.part}`}>
        <actual.EarnFormSummaryPart {...partProps} />
      </div>
    ),
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceToken: {
      fetchTokensDetails: (input: unknown) => mockWrappedBalance(input),
    },
    serviceAccount: {
      getAccount: (p: unknown) => mockAccount(p),
      getAccountAddressForApi: () => mockTaskAddress(),
    },
    serviceStaking: {
      assertEarnApproval: (params: unknown) => mockAssertEarnApproval(params),
      checkAmount: (p: unknown) => mockCheck(p),
      fetchTokenAllowance: () => mockAllowance(),
      buildStakeTransaction: (p: unknown) => mockBuildStake(p),
      buildInternalDappTx: (p: unknown) => mockBuildInternal(p),
      addEarnOrder: (p: unknown) => mockAddOrder(p),
      getTransactionConfirmation: (p: unknown) => mockConfirmation(p),
      estimateFee: (p: unknown) => mockEstimate(p),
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
    deps: unknown[],
    options?: { undefinedResultIfReRun?: boolean },
  ) => {
    if (options?.undefinedResultIfReRun) {
      mockPreviewOptions(options);
      if (mockRealPreview.enabled) {
        const actual = jest.requireActual<
          typeof import('@onekeyhq/kit/src/hooks/usePromiseResult')
        >('@onekeyhq/kit/src/hooks/usePromiseResult');
        return actual.usePromiseResult(method, deps, options);
      }
      return {
        result: { scope: deps[1], allowance: mockPreviewAllowance.value },
        run: jest.fn(),
      };
    }
    return { result: undefined, run: jest.fn() };
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => mockPreviewFocus.focused,
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({ navigationToTxConfirm: mockNavigate }),
}));
jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: (p: unknown) => mockWaitStatus(p),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserAction: () => ({ current: { handleOpenWebSite: jest.fn() } }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/earn', () => ({
  useEarnActions: () => ({
    current: {
      getPermitCache: mockPermitCache,
      updatePermitCache: mockUpdatePermitCache,
      removePermitCache: mockRemovePermitCache,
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
  AmountKeypadCover: ({
    raised,
    children,
  }: {
    raised: boolean;
    children?: ReactNode;
  }) => (
    <div data-testid="keypad-cover" data-raised={raised}>
      {children}
    </div>
  ),
  AmountRejectShake: ({ children }: { children?: ReactNode }) => children,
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
jest.mock('@onekeyhq/kit/src/utils/botWalletAccountUtils', () => ({
  isAccountIdDeactivatedBotWallet: (params: unknown) => mockBot(params),
}));
jest.mock('@onekeyhq/kit/src/utils/botWalletWarningDialog', () => ({
  showBotWalletDeactivatedWarningDialog: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/components/EarnAprSuffixText', () => ({
  EarnAprSuffixText: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/showProtocolListDialog',
  () => ({ ProtocolListContent: () => null }),
);
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({
  __esModule: true,
  default: {
    toastIfError: (error: unknown) => mockToastIfError(error),
    showToastOfError: (error: unknown) => mockShowToastOfError(error),
  },
}));
jest.mock('../../hooks/useEarnPermitApprove', () => ({
  useEarnPermitApprove: () => ({ getPermitSignature: mockPermitSign }),
}));
jest.mock('../../hooks/useEarnSignMessageWithoutVerify', () => ({
  useEarnSignMessageWithoutVerify: () => mockStakefishSign,
}));
jest.mock('../../hooks/usePendleLayoutState', () => ({
  usePendleLayoutState: (params: unknown) => {
    mockPendleLayout(params);
    return { showPendleTransactionSection: mockShowEstimate.value };
  },
}));
jest.mock('../../hooks/useQuoteRefresh', () => {
  const actual = jest.requireActual<
    typeof import('../../hooks/useQuoteRefresh')
  >('../../hooks/useQuoteRefresh');
  return {
    useQuoteRefresh: (params: Parameters<typeof actual.useQuoteRefresh>[0]) => {
      const result = actual.useQuoteRefresh(
        mockRealQuoteRefresh.enabled
          ? params
          : {
              ...params,
              enabled: false,
              refreshKey: undefined,
              onQuoteReset: undefined,
              onQuoteRefreshingChange: undefined,
            },
      );
      return mockRealQuoteRefresh.enabled
        ? result
        : { quoteRefreshing: false, handleLocalRefreshQuote: jest.fn() };
    },
  };
});
jest.mock('../../hooks/useUtilsHooks', () => ({
  useTrackTokenAllowance: () => ({
    allowance: mockAllowanceState.value,
    allowanceAvailable: mockAllowanceState.available,
    allowanceError: mockAllowanceState.error,
    loading: false,
    trackAllowance: mockTrack,
    retryAllowance: mockRetryAllowance,
    fetchAllowanceResponse: mockAllowance,
  }),
}));
jest.mock('../EarnRiskWarningDialog', () => ({
  showEarnRiskWarningDialog: (p: unknown) => mockRisk(p),
  useEarnRiskWarningGate: () => mockRisk,
}));
jest.mock('../EstimateNetworkFee', () => ({
  ...jest.requireActual<typeof import('../EstimateNetworkFee')>(
    '../EstimateNetworkFee',
  ),
  EstimateNetworkFee: ({
    estimateFeeResp,
  }: {
    estimateFeeResp: { feeFiatValue: string };
  }) => <span data-testid="estimated-fee">{estimateFeeResp.feeFiatValue}</span>,
  useShowStakeEstimateGasAlert: () => mockGasAlert,
}));
jest.mock('../BtcFeeRateInput', () => ({ BtcFeeRateInput: () => null }));
jest.mock('../CalculationList', () => ({ CalculationListItem: () => null }));
jest.mock('../ManagePageV2ReceiveInput', () => ({
  ManagePageV2ReceiveInput: ({
    loading,
    receive,
  }: {
    loading?: boolean;
    receive?: { description?: { text?: string } };
  }) => (
    <span
      data-testid="quote-loading"
      data-receive={receive?.description?.text ?? ''}
    >
      {loading ? 'true' : 'false'}
    </span>
  ),
}));
jest.mock('../ProtocolDetails/EarnActionIcon', () => ({
  EarnActionIcon: () => null,
}));
jest.mock('../ProtocolDetails/EarnPlatformBonusSection', () => ({
  EarnPlatformBonusSection: () => null,
}));
jest.mock('../ProtocolDetails/EarnText', () => ({
  EarnText: () => null,
  getCheckAmountAlertProps: ({ type }: { type: string }) => ({ type }),
}));
jest.mock('../ProtocolDetails/EarnTooltip', () => ({
  EarnTooltip: () => null,
}));
jest.mock('../ProtocolDetails/EarnValidatorSelect', () => ({
  EarnValidatorSelect: () => null,
}));
jest.mock('../ProtocolDetails/PendleSharedComponents', () => ({
  PendleAccordionTriggerContent: () => null,
  PendleSummarySection: () => null,
  usePendleTransactionDetails: () => [],
}));
jest.mock('../ProtocolDisplayShared', () => ({
  ProtocolImage: () => null,
  formatTvl: () => '',
}));
jest.mock('../showHighPriceImpactDialog', () => ({
  ...jest.requireActual<typeof import('../showHighPriceImpactDialog')>(
    '../showHighPriceImpactDialog',
  ),
  showHighPriceImpactDialog: (
    ...params: Parameters<typeof mockPriceImpactDialog>
  ) => mockPriceImpactDialog(...params),
}));
jest.mock('../StakeProgress', () => ({
  EStakeProgressStep: { approve: 0, deposit: 1, unstake: 2 },
  StakeProgress: (props: unknown) => {
    mockStakeProgress(props);
    return <div data-testid="legacy-stake-progress" />;
  },
  StakeTaskProgress: (progress: unknown) => {
    mockStakeTaskProgress(progress);
    return <div data-testid="task-progress" />;
  },
}));
jest.mock('../StakingAmountInput', () => ({
  useEarnAmountBoxCarry: () => mockAmountBoxCarry.current,
  StakingAmountInput: ({
    value,
    onChange,
    disabled,
    holdsLook,
    tokenSelectorTriggerProps,
    balanceProps,
    inAppKeypad,
    onKeypadFocusChange,
  }: {
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
    holdsLook?: boolean;
    tokenSelectorTriggerProps?: { disabled?: boolean; onPress?: () => void };
    balanceProps?: { value?: string; loading?: boolean; onPress?: () => void };
    inAppKeypad?: boolean;
    onKeypadFocusChange?: (focused: boolean) => void;
  }) => {
    mockAmountInputChange.current = onChange;
    return (
      <>
        <input
          aria-label="amount"
          disabled={disabled}
          data-holds-look={holdsLook ? 'true' : undefined}
          data-balance={balanceProps?.loading ? 'loading' : balanceProps?.value}
          data-in-app-keypad={inAppKeypad}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => onKeypadFocusChange?.(true)}
          onBlur={() => onKeypadFocusChange?.(false)}
        />
        {balanceProps?.onPress ? (
          <button type="button" onClick={balanceProps.onPress}>
            Use balance
          </button>
        ) : null}
        {tokenSelectorTriggerProps?.onPress ? (
          <button
            type="button"
            disabled={tokenSelectorTriggerProps.disabled}
            onClick={tokenSelectorTriggerProps.onPress}
          >
            Select asset
          </button>
        ) : null}
      </>
    );
  },
  useOnBlurAmountValue: () => jest.fn(),
}));
jest.mock('../TradeOrBuy', () => ({ TradeOrBuy: () => null }));

const token = {
  uniqueKey: 'usdt',
  address: '0xdac17f958d2ee523a2206206994597c13d831ec7',
  symbol: 'USDT',
  name: 'Tether',
  decimals: 6,
  isNative: false,
  logoURI: '',
  totalSupply: '0',
  riskLevel: 0,
  coingeckoId: 'tether',
  networkId: 'evm--1',
};
const props: ComponentProps<typeof UniversalStake> = {
  accountId: 'account',
  networkId: 'evm--1',
  balance: '5',
  decimals: 6,
  tokenSymbol: 'USDT',
  providerName: 'etherfi',
  tokenInfo: {
    token,
    balanceParsed: '5',
    price: '1',
    accountId: 'account',
    networkId: 'evm--1',
    provider: 'etherfi',
    vault: '0xvault',
  },
  approveType: EApproveType.Legacy,
  currentAllowance: '1',
  approveTarget: {
    accountId: 'account',
    networkId: 'evm--1',
    spenderAddress: '0x1111111111111111111111111111111111111111',
    token,
  },
  protocolInfo: {
    stakeTag: '',
    earnAccount: {
      accountId: 'account',
      networkId: 'evm--1',
      accountAddress: '0xowner',
      account: {
        id: 'account',
        name: 'Account',
        type: undefined,
        path: '',
        coinType: '60',
        impl: 'evm',
        pub: '',
        address: '0xowner',
        addressDetail: {
          isValid: true,
          networkId: 'evm--1',
          address: '0xowner',
          baseAddress: '0xowner',
          normalizedAddress: '0xowner',
          displayAddress: '0xowner',
          allowEmptyAddress: false,
        },
      },
    },
    provider: 'etherfi',
    networkId: 'evm--1',
    symbol: 'USDT',
    vault: '0xvault',
    providerDetail: { name: 'ether.fi', logoURI: '' },
  },
  preparationPolicy: 'confirm-setup-before-deposit',
};
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function StakeTaskHarness({
  onConfirmSpy,
  ...harnessProps
}: ComponentProps<typeof UniversalStake> & {
  // Sees what the form hands the page on each onConfirm
  onConfirmSpy?: (params: IEarnStakeConfirmParams) => void;
}) {
  const { accountId, networkId, tokenInfo, providerName, protocolInfo } =
    harnessProps;
  const stake = useUniversalStake({ accountId, networkId });
  return (
    <UniversalStake
      {...harnessProps}
      transactionInputTokenAddress={tokenInfo?.token.address}
      onConfirm={(params, isActionCurrent) => {
        onConfirmSpy?.(params);
        return stake({
          ...params,
          validatorPublicKey: params.validatorPubkey,
          symbol: tokenInfo?.token.symbol ?? '',
          provider: providerName ?? 'etherfi',
          protocolVault: protocolInfo?.vault,
          inputTokenAddress: tokenInfo?.token.address,
          inputToken: tokenInfo?.token,
          postWrapStakeToken: harnessProps.postWrapApproveTarget?.token,
          postWrapApproveSpenderAddress:
            harnessProps.postWrapApproveTarget?.spenderAddress,
          stakingInfo: {
            protocol: providerName ?? 'etherfi',
            label: EEarnLabels.Stake,
            tags: [],
          },
          onSuccess: mockTaskSuccess,
          onSubmitted: mockTaskSubmitted,
          isActionCurrent,
        });
      }}
    />
  );
}

function RetainedStakeHarness(
  harnessProps: ComponentProps<typeof UniversalStake>,
) {
  const ownerKey = getDepositTaskOwnerKey({
    accountId: harnessProps.accountId,
    accountAddress: harnessProps.protocolInfo?.earnAccount?.accountAddress,
    networkId: harnessProps.networkId,
    provider: harnessProps.providerName,
    vault: harnessProps.protocolInfo?.vault,
  });
  const retained = useRetainedDepositTask(ownerKey);
  if (retained.status === 'checking') return <span>Restoring task</span>;
  if (retained.status === 'unavailable') return <span>Task unavailable</span>;
  return (
    <StakeTaskHarness
      {...harnessProps}
      retainedTask={retained.status === 'ready' ? retained.value : null}
    />
  );
}

async function submitConfirmation(index: number, txid: string) {
  await act(async () => {
    const confirmation = mockNavigate.mock.calls[index][0];
    await confirmation.onBeforeSend?.();
    confirmation.onSuccess([{ decodedTx: { txid } }]);
  });
}

async function beginReset(
  overrides: Partial<ComponentProps<typeof UniversalStake>> = {},
) {
  const screen = render(<StakeTaskHarness {...props} {...overrides} />);
  fireEvent.change(screen.getByLabelText('amount'), { target: { value: '2' } });
  const button = await screen.findByRole(
    'button',
    { name: 'earn.approve_deposit' },
    { timeout: 5000 },
  );
  await waitFor(() => expect(mockCheck).toHaveBeenCalled(), { timeout: 5000 });
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
    timeout: 5000,
  });
  fireEvent.click(button);
  await waitFor(() => expect(mockDialog).toHaveBeenCalledTimes(1));
  await act(async () =>
    mockDialog.mock.calls[0][0].onConfirm({ close: async () => undefined }),
  );
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
  expect(mockNavigate.mock.calls[0][0].approvesInfo[0].amount).toBe('0');
  return screen;
}

function ConcurrentStakeHarness({ onSuspended }: { onSuspended: () => void }) {
  const [view, setView] = useState({ accountId: 'account', suspend: false });
  const suspended = useState(() => new Promise<never>(() => undefined))[0];

  function SuspendAfterStake() {
    if (view.suspend) {
      onSuspended();
      throw suspended;
    }
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() =>
          startTransition(() => setView({ accountId: 'other', suspend: true }))
        }
      >
        Suspend other account
      </button>
      <button
        type="button"
        onClick={() => setView({ accountId: 'account', suspend: false })}
      >
        Restore account
      </button>
      <button
        type="button"
        onClick={() => setView({ accountId: 'other', suspend: false })}
      >
        Commit other account
      </button>
      <Suspense fallback={<span>Loading account</span>}>
        <StakeTaskHarness {...props} accountId={view.accountId} />
        <span data-testid="committed-account">{view.accountId}</span>
        <SuspendAfterStake />
      </Suspense>
    </>
  );
}

const defaultIsNative = platformEnv.isNative;
const defaultIsDesktop = platformEnv.isDesktop;

describe('EtherFi USDT approval reset', () => {
  const reservations = new Map<string, symbol>();
  const reserveTask = depositTaskRegistry.reserve;
  const permitReservations = new Map<
    string,
    { owner: string; token: symbol }
  >();
  const reservePermit = permitStakeWorkflowRegistry.reserve;
  beforeEach(() => {
    jest.resetAllMocks();
    platformEnv.isDesktop = true;
    mockEarnLayout.wide = true;
    mockEmptyGlobalError.enabled = false;
    mockDelayedAlertAction.enabled = false;
    mockDelayedAlertAction.callback = undefined;
    mockAssertEarnApproval.mockResolvedValue();
    jest
      .spyOn(depositTaskRegistry, 'reserve')
      .mockImplementation((key, state) => {
        const reservationToken = reserveTask(key, state);
        if (reservationToken) reservations.set(key, reservationToken);
        return reservationToken;
      });
    jest
      .spyOn(permitStakeWorkflowRegistry, 'reserve')
      .mockImplementation((key, owner, workflow) => {
        const reservation = reservePermit(key, owner, workflow);
        if (reservation)
          permitReservations.set(key, { owner, token: reservation });
        return reservation;
      });
    mockAllowanceState.available = true;
    mockAllowanceState.error = false;
    mockAllowanceState.value = '1';
    mockShowEstimate.value = false;
    mockPreviewAllowance.value = undefined;
    mockRealPreview.enabled = false;
    mockRealQuoteRefresh.enabled = false;
    mockPreviewFocus.focused = true;
    mockAccount.mockResolvedValue({ address: '0xowner' });
    mockBot.mockResolvedValue(false);
    mockAllowance.mockResolvedValue({ allowanceParsed: '1' });
    mockWrappedBalance.mockResolvedValue([
      {
        info: {
          ...token,
          address: EthereumWETH,
          symbol: 'WETH',
          name: 'Wrapped Ether',
          decimals: 18,
          isNative: false,
        },
        balance: '100000000000000000000',
        balanceParsed: '100',
        fiatValue: '0',
        price: 0,
      },
    ]);
    mockRisk.mockResolvedValue(true);
    mockPriceImpactDialog.mockResolvedValue(true);
    mockStakefishSign.mockResolvedValue({
      signature: 'validator-signature',
      message: 'validator-message',
    });
    mockPermitCache.mockReturnValue(null);
    mockPermitSign.mockResolvedValue({
      signature: 'permit-signature',
      unsignedMessage: {
        domain: {
          name: 'Token',
          version: '1',
          chainId: 1,
          verifyingContract: '0xtoken',
        },
        message: {
          owner: '0xowner',
          spender: '0xspender',
          value: '2',
          nonce: '1',
          deadline: '100',
        },
        primaryType: 'Permit',
        types: { EIP712Domain: [], Permit: [] },
      },
    });
    mockAddOrder.mockResolvedValue({
      localStatus: 'saved',
      remoteStatus: 'synced',
    });
    mockTaskAddress.mockResolvedValue('0xowner');
    mockNavigate.mockResolvedValue(undefined);
    mockBuildStake.mockResolvedValue({ tx: { to: '0xvault', data: '0x' } });
    mockPrepareWrap.mockResolvedValue({
      from: '0xowner',
      amount: '2',
      contract: EthereumWETH,
      type: EWrappedType.DEPOSIT,
    });
    mockBuildInternal.mockResolvedValue({
      from: '0xowner',
      to: '0xvault',
      data: '0x',
    });
    mockConfirmation.mockResolvedValue({});
    mockCheck.mockResolvedValue({ code: 0, message: '', data: { alerts: [] } });
  });

  afterEach(() => {
    platformEnv.isNative = defaultIsNative;
    platformEnv.isDesktop = defaultIsDesktop;
    jest.restoreAllMocks();
    reservations.forEach((reservationToken, key) =>
      depositTaskRegistry.release(key, reservationToken),
    );
    reservations.clear();
    permitReservations.forEach((reservation, key) =>
      permitStakeWorkflowRegistry.release(
        key,
        reservation.owner,
        reservation.token,
      ),
    );
    permitReservations.clear();
  });

  it.each([
    { layout: 'wide', inline: true },
    { layout: 'narrow', inline: false },
    { layout: 'native', inline: false },
  ])(
    'shows a server amount error in the correct place for the $layout layout',
    async ({ layout, inline }) => {
      platformEnv.isNative = layout === 'native';
      mockEarnLayout.wide = layout !== 'narrow';
      mockCheck.mockResolvedValue({
        code: 1,
        message: 'Minimum 10 U',
        data: {},
      });
      const screen = render(<UniversalStake {...props} initialAmount="1" />);
      const message = await screen.findByText('Minimum 10 U');
      expect(Boolean(message.closest('[data-testid="alert-critical"]'))).toBe(
        !inline,
      );
      expect(
        screen
          .getByRole('button', { name: 'earn.deposit' })
          .hasAttribute('disabled'),
      ).toBe(true);
    },
  );

  it('clears the desktop amount error when the changed amount passes validation', async () => {
    mockCheck.mockResolvedValueOnce({
      code: 1,
      message: 'Minimum 10 U',
      data: {},
    });
    const screen = render(<UniversalStake {...props} initialAmount="1" />);
    await screen.findByText('Minimum 10 U');
    mockCheck.mockResolvedValue({
      code: 0,
      message: '',
      data: { alerts: [] },
    });
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    await waitFor(() => expect(screen.queryByText('Minimum 10 U')).toBeNull());
    expect(mockCheck).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '2' }),
    );
  });

  it.each([
    { layout: 'wide', verified: true, expected: true },
    { layout: 'wide', verified: false, expected: false },
    { layout: 'wide', verified: true, loading: true, expected: false },
    { layout: 'narrow', verified: true, expected: false },
    { layout: 'native', verified: true, expected: false },
  ])(
    'only displays a verified balance error in the desktop design: $layout / $verified',
    async ({ layout, verified, loading, expected }) => {
      platformEnv.isNative = layout === 'native';
      mockEarnLayout.wide = layout !== 'narrow';
      const screen = render(
        <UniversalStake
          {...props}
          initialAmount="6"
          isBalanceVerified={verified}
          balanceLoading={loading}
        />,
      );
      await waitFor(() => expect(mockCheck).toHaveBeenCalled());
      // How much is missing (12-10): 6 typed over 5 held
      expect(
        Boolean(screen.queryByText('defi_emode_amount_short__desc 1 USDT')),
      ).toBe(expected);
    },
  );

  it("holds the server's word on an amount over the balance until it fits (12-10)", async () => {
    mockCheck.mockResolvedValue({
      code: 1,
      message: 'server validation failed',
      data: {},
    });
    mockAllowanceState.value = '10';
    mockAllowance.mockResolvedValue({ allowanceParsed: '10' });
    const screen = render(
      <UniversalStake
        {...props}
        initialAmount="6"
        currentAllowance="10"
        isBalanceVerified
      />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalled());
    await act(async () => Promise.resolve());
    // The line under the box says the balance is short; the server's word
    // on the same amount would say it twice
    expect(
      screen.getByText('defi_emode_amount_short__desc 1 USDT'),
    ).toBeTruthy();
    expect(screen.queryByText('server validation failed')).toBeNull();
    expect(screen.queryByTestId('alert-critical')).toBeNull();
    const deposit = screen.getByRole('button', { name: 'earn.deposit' });
    expect(deposit.hasAttribute('disabled')).toBe(true);
    // Within the balance, the server's word stands and still blocks
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '4' },
    });
    await screen.findByText('server validation failed');
    expect(
      screen.queryByText('defi_emode_amount_short__desc 1 USDT'),
    ).toBeNull();
    expect(deposit.hasAttribute('disabled')).toBe(true);
  });

  it('does not duplicate a matching server balance error', async () => {
    mockCheck.mockResolvedValue({
      code: 1,
      message: 'earn.insufficient_balance',
      data: {},
    });
    const screen = render(
      <UniversalStake {...props} initialAmount="6" isBalanceVerified />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalled());
    await act(async () => Promise.resolve());
    expect(
      screen.getAllByText('defi_emode_amount_short__desc 1 USDT'),
    ).toHaveLength(1);
    expect(screen.queryByText('earn.insufficient_balance')).toBeNull();
    expect(screen.queryByTestId('alert-critical')).toBeNull();
  });

  it.each([123, null, undefined, '   '])(
    'keeps a failed amount check blocking when its message is invalid: %s',
    async (message) => {
      mockCheck.mockResolvedValue({ code: 1, message, data: {} });
      const screen = render(
        <UniversalStake
          {...props}
          initialAmount="1"
          balance="0.5"
          currentAllowance="5"
          isBalanceVerified
        />,
      );
      await waitFor(() => expect(mockCheck).toHaveBeenCalled());
      await act(async () => Promise.resolve());
      // Over the balance, the shortfall line speaks for the amount
      expect(
        screen.getByText('defi_emode_amount_short__desc 0.5 USDT'),
      ).toBeTruthy();
      expect(screen.queryByText('global.an_error_occurred')).toBeNull();
      const deposit = screen.getByRole('button', { name: 'earn.deposit' });
      expect(deposit.hasAttribute('disabled')).toBe(true);
      // Within it, the failed check still blocks and says so
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '0.4' },
      });
      await screen.findByText('global.an_error_occurred');
      expect(deposit.hasAttribute('disabled')).toBe(true);
    },
  );

  it.each([
    { name: 'null', code: null },
    { name: 'empty', code: '' },
    { name: 'whitespace', code: ' ' },
    { name: 'false', code: false },
    { name: 'empty array', code: [] },
  ])('blocks a malformed amount-check code: $name', async ({ code }) => {
    mockCheck.mockResolvedValue({ code, message: '', data: {} });
    const screen = render(
      <UniversalStake {...props} initialAmount="1" currentAllowance="5" />,
    );
    await screen.findByText('global.an_error_occurred');
    const deposit = screen.getByRole('button', { name: 'earn.deposit' });
    expect(deposit.hasAttribute('disabled')).toBe(true);
  });

  it.each([0, '0'])(
    'accepts an explicit amount-check success code: %s',
    async (code) => {
      mockCheck.mockResolvedValue({
        code,
        message: '',
        data: { alerts: [] },
      });
      const screen = render(
        <UniversalStake {...props} initialAmount="1" currentAllowance="5" />,
      );
      await waitFor(() => expect(mockCheck).toHaveBeenCalled());
      const deposit = screen.getByRole('button', { name: 'earn.deposit' });
      await waitFor(() => expect(deposit.hasAttribute('disabled')).toBe(false));
    },
  );

  it('blocks a malformed amount-check code on native until a fresh check passes', async () => {
    platformEnv.isNative = true;
    mockCheck.mockResolvedValue({ code: null, message: '', data: {} });
    const screen = render(
      <UniversalStake {...props} initialAmount="1" currentAllowance="5" />,
    );
    const message = await screen.findByText('global.an_error_occurred');
    expect(message.closest('[data-testid="alert-critical"]')).toBeTruthy();
    const deposit = screen.getByRole('button', { name: 'earn.deposit' });
    expect(deposit.hasAttribute('disabled')).toBe(true);
    mockCheck.mockResolvedValue({
      code: 0,
      message: '',
      data: { alerts: [] },
    });
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    await waitFor(() => expect(deposit.hasAttribute('disabled')).toBe(false));
    expect(screen.queryByText('global.an_error_occurred')).toBeNull();
  });

  it('keeps a failed amount check blocked when the error translation is empty', async () => {
    mockEmptyGlobalError.enabled = true;
    try {
      mockCheck.mockResolvedValue({ code: null, message: '', data: {} });
      const screen = render(
        <UniversalStake {...props} initialAmount="1" currentAllowance="5" />,
      );
      await waitFor(() => expect(mockCheck).toHaveBeenCalled());
      const deposit = screen.getByRole('button', { name: 'earn.deposit' });
      await waitFor(() =>
        expect(deposit.getAttribute('data-loading')).toBe('false'),
      );
      expect(deposit.hasAttribute('disabled')).toBe(true);
      fireEvent.click(deposit);
      expect(mockNavigate).not.toHaveBeenCalled();
      mockCheck.mockResolvedValue({
        code: 0,
        message: '',
        data: { alerts: [] },
      });
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await waitFor(() => expect(deposit.hasAttribute('disabled')).toBe(false));
    } finally {
      mockEmptyGlobalError.enabled = false;
    }
  });

  it('keeps precision errors ahead of the verified balance error', () => {
    const screen = render(
      <UniversalStake {...props} decimals={18} isBalanceVerified />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '5.0000001' },
    });
    screen.rerender(<UniversalStake {...props} isBalanceVerified />);
    // The desktop design says it in the amount's line (WAYS-06)
    expect(
      screen.getByText('wallet.bulk_send_error_max_decimal_places'),
    ).toBeTruthy();
    expect(screen.queryByTestId('alert-critical')).toBeNull();
    expect(screen.queryByText('earn.insufficient_balance')).toBeNull();
  });

  it('does not show a balance error for an active deposit task', async () => {
    const overrides = directApprovalOverrides(async () => true);
    const screen = render(
      <StakeTaskHarness
        {...overrides}
        initialAmount="2"
        balance="5"
        isBalanceVerified
      />,
    );
    const approve = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
    fireEvent.click(approve);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    screen.rerender(
      <StakeTaskHarness
        {...overrides}
        initialAmount="2"
        balance="1"
        isBalanceVerified
      />,
    );
    expect(screen.getByTestId('task-progress')).toBeTruthy();
    expect(screen.queryByText('earn.insufficient_balance')).toBeNull();
    await act(async () => mockNavigate.mock.calls[0][0].onCancel?.());
  });

  it('waits for the current amount check before continuing a funded deposit', async () => {
    const check = deferred<unknown>();
    mockCheck.mockReturnValueOnce(check.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const onAutoSubmit = jest.fn();
    const onAmountChange = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        currentAllowance="5"
        autoSubmitKey={1}
        onAutoSubmit={onAutoSubmit}
        onAmountChange={onAmountChange}
      />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalled());
    expect(onAutoSubmit).not.toHaveBeenCalled();
    expect(onAmountChange).toHaveBeenCalledWith('2');
    await act(async () =>
      check.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
  });

  it.each([
    'empty error response',
    'rejected request',
    'null code',
    'false code',
    'empty code',
  ] as const)(
    'blocks a funded deposit after an %s and allows a fresh check',
    async (failure) => {
      const retry = deferred<unknown>();
      if (failure === 'empty error response') {
        mockCheck.mockResolvedValueOnce({ code: 1, message: '', data: {} });
      } else if (failure === 'rejected request') {
        mockCheck.mockRejectedValueOnce(new Error('network failure'));
      } else {
        const codes = {
          'null code': null,
          'false code': false,
          'empty code': '',
        };
        const code = codes[failure];
        mockCheck.mockResolvedValueOnce({ code, message: '', data: {} });
      }
      mockCheck.mockReturnValueOnce(retry.promise);
      mockAllowanceState.value = '5';
      mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
      const screen = render(
        <StakeTaskHarness
          {...props}
          initialAmount="2"
          currentAllowance="5"
          autoSubmitKey={1}
          isAutoSubmitCurrent={() => false}
        />,
      );
      await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
      const retryButton = await screen.findByRole('button', {
        name: 'global.retry',
      });
      const depositButton = screen.getByRole('button', {
        name: 'earn.deposit',
      });
      expect(depositButton.hasAttribute('disabled')).toBe(true);
      fireEvent.click(depositButton);
      expect(mockNavigate).not.toHaveBeenCalled();
      fireEvent.click(retryButton);
      await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
      expect(depositButton.hasAttribute('disabled')).toBe(true);
      await act(async () =>
        retry.resolve({ code: 0, message: '', data: { alerts: [] } }),
      );
      await waitFor(() =>
        expect(depositButton.hasAttribute('disabled')).toBe(false),
      );
      expect(mockNavigate).not.toHaveBeenCalled();
    },
  );

  it.each([
    { platform: 'web', provider: 'etherfi', code: 1 },
    { platform: 'web', provider: 'morpho', code: 70_006 },
    { platform: 'web', provider: 'spark', code: 70_006 },
    { platform: 'native', provider: 'etherfi', code: 1 },
  ])(
    'requires an explicit deposit after retrying a failed automatic amount check on $platform (code $code)',
    async ({ platform, provider, code }) => {
      platformEnv.isNative = platform === 'native';
      mockCheck.mockResolvedValueOnce({
        code,
        message: 'validation failed',
        data: {},
      });
      mockAllowanceState.value = '5';
      mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
      const onAutoSubmit = jest.fn();
      const screen = render(
        <StakeTaskHarness
          {...props}
          providerName={provider}
          initialAmount="2"
          currentAllowance="5"
          autoSubmitKey={1}
          isAutoSubmitCurrent={() => true}
          onAutoSubmit={onAutoSubmit}
        />,
      );
      const retry = await screen.findByRole('button', {
        name: 'global.retry',
      });
      await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
      expect(mockCheck).toHaveBeenCalledWith(
        expect.objectContaining({ provider, symbol: 'USDT', amount: '2' }),
      );
      expect(mockBuildStake).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
      fireEvent.click(retry);
      await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
      const deposit = screen.getByRole('button', { name: 'earn.deposit' });
      await waitFor(() => expect(deposit.hasAttribute('disabled')).toBe(false));
      expect(mockNavigate).not.toHaveBeenCalled();
      fireEvent.click(deposit);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    },
  );

  it('does not show a stale handoff check failure after the amount changes', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    mockCheck
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const screen = render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        currentAllowance="5"
        autoSubmitKey={1}
        isAutoSubmitCurrent={() => false}
      />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '3' },
    });
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    await act(async () => first.reject(new Error('stale failure')));
    expect(screen.queryByRole('button', { name: 'global.retry' })).toBeNull();
    const deposit = screen.getByRole('button', { name: 'earn.deposit' });
    expect(deposit.hasAttribute('disabled')).toBe(true);
    await act(async () =>
      second.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    await waitFor(() => expect(deposit.hasAttribute('disabled')).toBe(false));
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('ignores a delayed retry action from an earlier handoff', async () => {
    mockDelayedAlertAction.enabled = true;
    mockCheck.mockResolvedValue({
      code: 1,
      message: 'not available',
      data: {},
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        autoSubmitKey={1}
        isAutoSubmitCurrent={() => false}
      />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'global.retry' }),
    );
    const oldRetry = mockDelayedAlertAction.callback;
    expect(oldRetry).toBeDefined();
    screen.rerender(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        autoSubmitKey={2}
        isAutoSubmitCurrent={() => false}
      />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    await screen.findByRole('button', { name: 'global.retry' });
    act(() => oldRetry?.());
    expect(screen.getByRole('button', { name: 'global.retry' })).toBeTruthy();
    expect(mockCheck).toHaveBeenCalledTimes(2);
  });

  it('accepts the string zero success code for a funded amount check', async () => {
    mockCheck.mockResolvedValue({
      code: '0',
      message: '',
      data: { alerts: [] },
    });
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const screen = render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        currentAllowance="5"
        autoSubmitKey={1}
        isAutoSubmitCurrent={() => false}
      />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    const deposit = screen.getByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(deposit.hasAttribute('disabled')).toBe(false));
    expect(screen.queryByRole('button', { name: 'global.retry' })).toBeNull();
  });

  it('does not continue automatic staking if the captured handoff owner expires during validation', async () => {
    const check = deferred<unknown>();
    mockCheck.mockReturnValueOnce(check.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    let current = true;
    const onAutoSubmit = jest.fn();
    render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        currentAllowance="5"
        autoSubmitKey={1}
        isAutoSubmitCurrent={() => current}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalled());
    current = false;
    await act(async () =>
      check.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockBuildStake).not.toHaveBeenCalled();
  });

  it('does not start automatic staking if consuming the handoff expires its owner', async () => {
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    let current = true;
    const onAutoSubmit = jest.fn(() => {
      current = false;
    });
    render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        currentAllowance="5"
        autoSubmitKey={1}
        isAutoSubmitCurrent={() => current}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockBuildStake).not.toHaveBeenCalled();
  });

  it('continues once when a current handoff is consumed by its parent', async () => {
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const onAutoSubmit = jest.fn();
    function FundedStake() {
      const [key, setKey] = useState<number | undefined>(1);
      return (
        <StakeTaskHarness
          {...props}
          initialAmount="2"
          currentAllowance="5"
          autoSubmitKey={key}
          isAutoSubmitCurrent={() => true}
          onAutoSubmit={() => {
            onAutoSubmit();
            setKey(undefined);
          }}
        />
      );
    }
    render(<FundedStake />);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  });

  it('does not auto-submit a funding amount after the input changes', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    mockCheck
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const onAutoSubmit = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        autoSubmitKey={1}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '3' },
    });
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    await act(async () =>
      first.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () =>
      second.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps an edit made before decimals arrive instead of applying the old funding amount', async () => {
    const onAutoSubmit = jest.fn();
    const onAmountChange = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        decimals={undefined}
        initialAmount="2"
        autoSubmitKey={1}
        onAutoSubmit={onAutoSubmit}
        onAmountChange={onAmountChange}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '3' },
    });
    screen.rerender(
      <StakeTaskHarness
        {...props}
        decimals={6}
        initialAmount="2"
        autoSubmitKey={1}
        onAutoSubmit={onAutoSubmit}
        onAmountChange={onAmountChange}
      />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '3',
    );
    expect(onAmountChange).toHaveBeenLastCalledWith('3');
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps an edit made before decimals arrive for an ordinary initial amount', () => {
    const screen = render(
      <StakeTaskHarness {...props} decimals={undefined} initialAmount="2" />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '3' },
    });
    screen.rerender(
      <StakeTaskHarness {...props} decimals={6} initialAmount="2" />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '3',
    );
  });

  it('does not apply a pending funding amount after the account changes', () => {
    const onAmountChange = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        decimals={undefined}
        initialAmount="2"
        autoSubmitKey={1}
        onAmountChange={onAmountChange}
      />,
    );
    screen.rerender(
      <StakeTaskHarness
        {...props}
        accountId="other-account"
        decimals={6}
        initialAmount="2"
        onAmountChange={onAmountChange}
      />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '',
    );
    expect(onAmountChange).not.toHaveBeenCalledWith('2');
    screen.rerender(
      <StakeTaskHarness
        {...props}
        accountId="other-account"
        decimals={6}
        initialAmount="4"
        autoSubmitKey={2}
        isAutoSubmitCurrent={() => false}
        onAmountChange={onAmountChange}
      />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '4',
    );
    expect(onAmountChange).toHaveBeenLastCalledWith('4');
  });

  it.each([
    { platform: 'web', rule: 'per address', switched: '', returned: '2' },
    { platform: 'native', rule: 'per form', switched: '2', returned: '3' },
  ] as const)(
    'keeps an external wallet amount draft $rule on $platform',
    ({ platform, switched, returned }) => {
      const externalId = 'external--wc--test--evm';
      const info = props.protocolInfo;
      const earnAccount = info?.earnAccount;
      const account = earnAccount?.account;
      const tokenInfo = props.tokenInfo;
      if (!info || !earnAccount || !account || !tokenInfo) {
        throw new OneKeyLocalError('Missing stake account fixture');
      }
      const form = (address: string) => (
        <StakeTaskHarness
          {...props}
          accountId={externalId}
          tokenInfo={{ ...tokenInfo, accountId: externalId }}
          approveTarget={{ ...props.approveTarget, accountId: externalId }}
          protocolInfo={{
            ...info,
            earnAccount: {
              ...earnAccount,
              accountId: externalId,
              accountAddress: address,
              account: {
                ...account,
                id: externalId,
                address,
                addressDetail: {
                  ...account.addressDetail,
                  address,
                  baseAddress: address,
                  normalizedAddress: address,
                  displayAddress: address,
                },
              },
            },
          }}
        />
      );
      const addressA = '0x1111111111111111111111111111111111111111';
      const addressB = '0x2222222222222222222222222222222222222222';
      platformEnv.isNative = platform === 'native';
      const screen = render(form(addressA));
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      screen.rerender(form(addressB));
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        switched,
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '3' },
      });
      screen.rerender(form(addressA));
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        returned,
      );
    },
  );

  it('keeps a funding edit after the consumed auto-submit key disappears', () => {
    const onAmountChange = jest.fn();
    const onAutoSubmit = jest.fn();
    const Harness = ({ decimals }: { decimals?: number }) => {
      const [key, setKey] = useState<number | undefined>(1);
      return (
        <StakeTaskHarness
          {...props}
          decimals={decimals}
          initialAmount="2"
          autoSubmitKey={key}
          onAmountChange={onAmountChange}
          onAutoSubmit={() => {
            onAutoSubmit();
            setKey(undefined);
          }}
        />
      );
    };
    const screen = render(<Harness />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '3' },
    });
    screen.rerender(<Harness decimals={6} />);
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '3',
    );
    expect(onAmountChange).toHaveBeenLastCalledWith('3');
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps and reports an explicit empty edit before ordinary seed decimals arrive', () => {
    const onAmountChange = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        decimals={undefined}
        initialAmount="2"
        onAmountChange={onAmountChange}
      />,
    );
    act(() => mockAmountInputChange.current?.(''));
    screen.rerender(
      <StakeTaskHarness
        {...props}
        decimals={6}
        initialAmount="2"
        onAmountChange={onAmountChange}
      />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '',
    );
    expect(onAmountChange).toHaveBeenLastCalledWith('');
  });

  it('keeps a new handoff produced while the earlier edit consumes its handoff', () => {
    mockCheck.mockReturnValue(new Promise(() => undefined));
    const onAutoSubmit = jest.fn();
    const Harness = () => {
      const [handoff, setHandoff] = useState({ amount: '2', key: 1 });
      return (
        <StakeTaskHarness
          {...props}
          decimals={handoff.key === 1 ? undefined : 6}
          initialAmount={handoff.amount}
          autoSubmitKey={handoff.key}
          onAutoSubmit={() => {
            onAutoSubmit();
            setHandoff({ amount: '4', key: 2 });
          }}
        />
      );
    };
    const screen = render(<Harness />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '3' },
    });
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '4',
    );
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not report an old empty edit after its callback creates a new handoff', () => {
    mockCheck.mockReturnValue(new Promise(() => undefined));
    const onAmountChange = jest.fn();
    const Harness = () => {
      const [handoff, setHandoff] = useState({ amount: '2', key: 1 });
      return (
        <StakeTaskHarness
          {...props}
          decimals={handoff.key === 1 ? undefined : 6}
          initialAmount={handoff.amount}
          autoSubmitKey={handoff.key}
          onAutoSubmit={() => setHandoff({ amount: '4', key: 2 })}
          onAmountChange={onAmountChange}
        />
      );
    };
    const screen = render(<Harness />);
    act(() => mockAmountInputChange.current?.(''));
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '4',
    );
    expect(onAmountChange).not.toHaveBeenCalledWith('');
    expect(onAmountChange).toHaveBeenLastCalledWith('4');
  });

  it('accepts the first handoff after editing an initially unseeded form', () => {
    mockCheck.mockReturnValue(new Promise(() => undefined));
    const onAutoSubmit = jest.fn();
    const screen = render(<StakeTaskHarness {...props} decimals={6} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '3' },
    });
    screen.rerender(
      <StakeTaskHarness
        {...props}
        decimals={6}
        initialAmount="4"
        autoSubmitKey={1}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '4',
    );
    expect(onAutoSubmit).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it.each([0, 2])(
    'preserves an entered amount but disables submission when late decimals are %s',
    async (decimals) => {
      mockAllowanceState.value = '5';
      mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
      const screen = render(
        <StakeTaskHarness
          {...props}
          decimals={undefined}
          currentAllowance="5"
        />,
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '1.234' },
      });
      await waitFor(() => expect(mockCheck).toHaveBeenCalled());
      await waitFor(() =>
        expect(
          screen
            .getByRole('button', { name: 'earn.deposit' })
            .hasAttribute('disabled'),
        ).toBe(false),
      );
      screen.rerender(
        <StakeTaskHarness
          {...props}
          decimals={decimals}
          currentAllowance="5"
        />,
      );
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '1.234',
      );
      expect(
        screen
          .getByRole('button', { name: 'earn.deposit' })
          .hasAttribute('disabled'),
      ).toBe(true);
    },
  );

  it('allows progressively deleting excess precision after decimals arrive', async () => {
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const screen = render(
      <StakeTaskHarness {...props} decimals={undefined} currentAllowance="5" />,
    );
    const input = screen.getByLabelText('amount') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '1.2345' } });
    expect(input.value).toBe('1.2345');
    screen.rerender(
      <StakeTaskHarness {...props} decimals={2} currentAllowance="5" />,
    );
    fireEvent.change(input, { target: { value: '10.234' } });
    expect(input.value).toBe('10.234');
    fireEvent.change(input, { target: { value: '1.23' } });
    expect(input.value).toBe('1.23');
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: 'earn.deposit' })
          .hasAttribute('disabled'),
      ).toBe(false),
    );
  });

  it.each(['web', 'native'] as const)(
    'shows deposit estimates only while a positive amount is entered on %s',
    async (platform) => {
      platformEnv.isNative = platform === 'native';
      mockAllowanceState.value = '5';
      mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
      mockEstimate.mockResolvedValue({ feeFiatValue: '0.25' });
      mockConfirmation.mockResolvedValue({
        rewards: [
          { title: { text: '0.12 USDT' }, description: { text: '($0.12)' } },
        ],
      });
      const screen = render(
        <StakeTaskHarness
          {...props}
          currentAllowance="5"
          preparationPolicy={undefined}
          isInModalContext={platform === 'native'}
        />,
      );
      const input = screen.getByLabelText('amount');
      const expectNoEstimates = () => {
        expect(
          screen.queryByText(ETranslations.earn_est_annual_rewards__title),
        ).toBeNull();
        expect(
          screen.queryByText(ETranslations.global_est_network_fee),
        ).toBeNull();
        expect(screen.queryByText('0.12')).toBeNull();
        expect(screen.queryByText('0.25')).toBeNull();
      };
      expectNoEstimates();
      fireEvent.change(input, { target: { value: '2' } });
      await screen.findByText('0.12');
      await screen.findByText('0.25');
      expect(
        screen.getByText(ETranslations.global_est_network_fee),
      ).toBeTruthy();
      fireEvent.change(input, { target: { value: '' } });
      expectNoEstimates();
      fireEvent.change(input, { target: { value: '1' } });
      await screen.findByText('0.12');
      fireEvent.change(input, { target: { value: '0' } });
      expectNoEstimates();
    },
  );

  it.each(['web', 'native'] as const)(
    'settles the summary and fee once late decimals invalidate the amount on %s',
    async (platform) => {
      platformEnv.isNative = platform === 'native';
      mockAllowanceState.value = '5';
      mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
      mockEstimate.mockResolvedValue({ feeFiatValue: '1' });
      const screen = render(
        <StakeTaskHarness
          {...props}
          decimals={undefined}
          currentAllowance="5"
        />,
      );
      const input = screen.getByLabelText('amount') as HTMLInputElement;
      fireEvent.change(input, { target: { value: '1.2345' } });
      await waitFor(() => expect(mockEstimate).toHaveBeenCalled());
      await waitFor(() =>
        expect(screen.queryAllByTestId('skeleton')).toHaveLength(0),
      );
      screen.rerender(
        <StakeTaskHarness {...props} decimals={2} currentAllowance="5" />,
      );
      // Still more decimals than the token has: nothing is quoted for it
      fireEvent.change(input, { target: { value: '1.234' } });
      expect(input.value).toBe('1.234');
      // The desktop design says it in the amount's line (WAYS-06)
      expect(
        screen.getByText('wallet.bulk_send_error_max_decimal_places'),
      ).toBeTruthy();
      expect(Boolean(screen.queryByTestId('alert-critical'))).toBe(
        platform === 'native',
      );
      await waitFor(() =>
        expect(screen.queryAllByTestId('skeleton')).toHaveLength(0),
      );
      expect(screen.getByText('global.est_network_fee')).toBeTruthy();
      expect(screen.getAllByText('–').length).toBeGreaterThan(0);
      expect(
        screen
          .getByRole('button', { name: 'earn.deposit' })
          .hasAttribute('disabled'),
      ).toBe(true);
    },
  );

  it('discards an old amount check when late decimals invalidate the amount', async () => {
    const first = deferred<unknown>();
    mockCheck.mockReturnValueOnce(first.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const screen = render(
      <StakeTaskHarness {...props} decimals={undefined} currentAllowance="5" />,
    );
    const input = screen.getByLabelText('amount') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '1.234' } });
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    screen.rerender(
      <StakeTaskHarness {...props} decimals={2} currentAllowance="5" />,
    );
    await act(async () =>
      first.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    expect(
      screen
        .getByRole('button', { name: 'earn.deposit' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '1.23' } });
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        screen
          .getByRole('button', { name: 'earn.deposit' })
          .hasAttribute('disabled'),
      ).toBe(false),
    );
  });

  it('ignores a pending quote if late decimals invalidate the same numeric amount', async () => {
    mockAllowanceState.value = '5';
    const quote = deferred<unknown>();
    const onQuoteReset = jest.fn();
    mockConfirmation.mockReturnValueOnce(quote.promise);
    const screen = render(
      <StakeTaskHarness
        {...props}
        decimals={undefined}
        preparationPolicy={undefined}
        onQuoteReset={onQuoteReset}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.234' },
    });
    await waitFor(() => expect(mockConfirmation).toHaveBeenCalledTimes(1));
    screen.rerender(
      <StakeTaskHarness
        {...props}
        decimals={2}
        preparationPolicy={undefined}
        onQuoteReset={onQuoteReset}
      />,
    );
    await act(async () => quote.resolve({}));
    expect(onQuoteReset).not.toHaveBeenCalled();
  });

  it('ignores a pending periodic quote after late decimals invalidate the amount', async () => {
    mockAllowanceState.value = '5';
    mockRealQuoteRefresh.enabled = true;
    try {
      const quote = deferred<unknown>();
      const onQuoteReset = jest.fn();
      const common = {
        ...props,
        providerName: 'pendle',
        preparationPolicy: undefined,
        onQuoteReset,
      };
      const screen = render(
        <StakeTaskHarness {...common} decimals={undefined} refreshKey={1} />,
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '1.234' },
      });
      await waitFor(() => expect(mockConfirmation).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(onQuoteReset).toHaveBeenCalledTimes(1));
      onQuoteReset.mockClear();
      mockConfirmation.mockReturnValueOnce(quote.promise);
      screen.rerender(
        <StakeTaskHarness {...common} decimals={undefined} refreshKey={2} />,
      );
      await waitFor(() => expect(mockConfirmation).toHaveBeenCalledTimes(2));
      screen.rerender(
        <StakeTaskHarness {...common} decimals={2} refreshKey={2} />,
      );
      await act(async () => quote.resolve({}));
      expect(onQuoteReset).not.toHaveBeenCalled();
    } finally {
      mockRealQuoteRefresh.enabled = false;
      mockShowEstimate.value = false;
    }
  });

  it('discards a late pre-approval Pendle quote after allowance updates so stale approval state cannot overwrite a newer quote or error', async () => {
    mockAllowanceState.value = '0';
    const quotePreApproval = deferred<unknown>();
    const quotePostApproval = deferred<unknown>();
    const onQuoteReset = jest.fn();
    mockConfirmation
      .mockReturnValueOnce(quotePreApproval.promise)
      .mockReturnValueOnce(quotePostApproval.promise);

    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="pendle"
        preparationPolicy={undefined}
        currentAllowance="0"
        onQuoteReset={onQuoteReset}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    await waitFor(() => expect(mockConfirmation).toHaveBeenCalledTimes(1));

    // Allowance advances so shouldApprove flips from true -> false
    mockAllowanceState.value = '10';
    screen.rerender(
      <StakeTaskHarness
        {...props}
        providerName="pendle"
        preparationPolicy={undefined}
        currentAllowance="10"
        onQuoteReset={onQuoteReset}
      />,
    );
    await waitFor(() => expect(mockConfirmation).toHaveBeenCalledTimes(2));

    // Post-approval quote rejects; late pre-approval quote resolving afterwards must NOT overwrite the failed state
    await act(async () => {
      quotePostApproval.reject(new Error('post-approval quote failed'));
    });
    await act(async () => {
      quotePreApproval.resolve({
        rewards: [
          { title: { text: '1 STALE_PT' }, description: { text: '($1.00)' } },
        ],
      });
    });
    expect(onQuoteReset).not.toHaveBeenCalled();
    expect(screen.queryByText('1 STALE_PT')).toBeNull();
  });

  it('clears stale confirmation on header refresh failure, recovers summary on subsequent refresh success, and settles loading on superseded debounced quotes', async () => {
    mockAllowanceState.value = '10';
    mockRealQuoteRefresh.enabled = true;
    mockShowEstimate.value = true;
    try {
      const pendleQuote = (label: string) => ({
        receive: {
          title: { text: 'Receive' },
          description: { text: label },
        },
      });
      mockConfirmation.mockResolvedValueOnce(pendleQuote('10 INIT_PT'));
      const common = {
        ...props,
        providerName: 'pendle',
        preparationPolicy: undefined,
        currentAllowance: '10',
        receiveInputConfig: {
          enabled: true,
          price: '1',
          tokenSymbol: 'PT',
          tokenAddress: '0xpt',
          decimals: 18,
        },
      };
      const screen = render(<StakeTaskHarness {...common} refreshKey={1} />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await waitFor(() =>
        expect(screen.getByTestId('quote-loading').dataset.receive).toBe(
          '10 INIT_PT',
        ),
      );

      // Header refresh fails -> stale '10 INIT_PT' must be cleared
      mockConfirmation.mockRejectedValueOnce(
        new OneKeyLocalError('refresh failed'),
      );
      screen.rerender(<StakeTaskHarness {...common} refreshKey={2} />);
      await waitFor(() =>
        expect(screen.getByTestId('quote-loading').dataset.receive).toBe(''),
      );

      // Next header refresh succeeds -> failedQuote cleared so new '15 FRESH_PT' displays
      mockConfirmation.mockResolvedValueOnce(pendleQuote('15 FRESH_PT'));
      screen.rerender(<StakeTaskHarness {...common} refreshKey={3} />);
      await waitFor(() =>
        expect(screen.getByTestId('quote-loading').dataset.receive).toBe(
          '15 FRESH_PT',
        ),
      );

      // Debounced request R1 superseded by header refresh R2 must never leave quote-loading stuck true
      const debouncedR1 = deferred<unknown>();
      const refreshR2 = deferred<unknown>();
      mockConfirmation
        .mockReturnValueOnce(debouncedR1.promise)
        .mockReturnValueOnce(refreshR2.promise);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '3' },
      });
      await waitFor(() => expect(mockConfirmation).toHaveBeenCalledTimes(4));
      expect(screen.getByTestId('quote-loading').textContent).toBe('true');
      screen.rerender(<StakeTaskHarness {...common} refreshKey={4} />);
      await waitFor(() => expect(mockConfirmation).toHaveBeenCalledTimes(5));
      await act(async () => {
        debouncedR1.resolve(pendleQuote('STALE_R1'));
        refreshR2.resolve(pendleQuote('22 SETTLED_PT'));
      });
      await waitFor(() =>
        expect(screen.getByTestId('quote-loading').textContent).toBe('false'),
      );
      expect(screen.getByTestId('quote-loading').dataset.receive).toBe(
        '22 SETTLED_PT',
      );

      // Pre-approval Pendle header refresh works when !isPreparationQuoteDeferred (with currentAllowance="0" unchanged)
      screen.unmount();
      mockAllowanceState.value = '0';
      mockConfirmation.mockResolvedValueOnce(
        pendleQuote('25 PRE_APPROVE_INIT_PT'),
      );
      const preApproveCommon = { ...common, currentAllowance: '0' };
      const preApproveScreen = render(
        <StakeTaskHarness {...preApproveCommon} refreshKey={1} />,
      );
      fireEvent.change(preApproveScreen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await waitFor(() =>
        expect(
          preApproveScreen.getByTestId('quote-loading').dataset.receive,
        ).toBe('25 PRE_APPROVE_INIT_PT'),
      );
      mockConfirmation.mockResolvedValueOnce(
        pendleQuote('30 PRE_APPROVE_REFRESH_PT'),
      );
      preApproveScreen.rerender(
        <StakeTaskHarness {...preApproveCommon} refreshKey={2} />,
      );
      await waitFor(() =>
        expect(
          preApproveScreen.getByTestId('quote-loading').dataset.receive,
        ).toBe('30 PRE_APPROVE_REFRESH_PT'),
      );
    } finally {
      mockRealQuoteRefresh.enabled = false;
      mockShowEstimate.value = false;
    }
  });

  it('rejects an unsent deposit when late decimals make its amount unrepresentable', async () => {
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const screen = render(
      <StakeTaskHarness {...props} decimals={undefined} currentAllowance="5" />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.234' },
    });
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    const confirmation = mockNavigate.mock.calls[0][0];
    expect(confirmation.onBeforeSend).toBeDefined();
    screen.rerender(
      <StakeTaskHarness {...props} decimals={2} currentAllowance="5" />,
    );
    screen.rerender(
      <StakeTaskHarness {...props} decimals={6} currentAllowance="5" />,
    );
    await expect(confirmation.onBeforeSend?.()).rejects.toThrow();
    act(() => confirmation.onCancel?.());
  });

  it('does not build a direct deposit if decimals invalidate its amount during the risk dialog', async () => {
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    const risk = deferred<boolean>();
    mockRisk.mockReturnValueOnce(risk.promise);
    const common = {
      ...props,
      providerName: 'morpho',
      tokenSymbol: 'USDC',
      approveType: undefined,
      preparationPolicy: undefined,
      tokenInfo: props.tokenInfo
        ? { ...props.tokenInfo, token: usdc }
        : undefined,
      approveTarget: { ...props.approveTarget, token: usdc },
    };
    const screen = render(
      <StakeTaskHarness {...common} decimals={undefined} />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.234' },
    });
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockRisk).toHaveBeenCalledTimes(1));
    screen.rerender(<StakeTaskHarness {...common} decimals={2} />);
    screen.rerender(<StakeTaskHarness {...common} decimals={6} />);
    await act(async () => risk.resolve(true));
    expect(mockBuildStake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('keeps the draft when precision changes to another valid value during the risk dialog', async () => {
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    const risk = deferred<boolean>();
    mockRisk.mockReturnValueOnce(risk.promise);
    const common = {
      ...props,
      providerName: 'morpho',
      tokenSymbol: 'USDC',
      approveType: undefined,
      preparationPolicy: undefined,
      tokenInfo: props.tokenInfo
        ? { ...props.tokenInfo, token: usdc }
        : undefined,
      approveTarget: { ...props.approveTarget, token: usdc },
    };
    const screen = render(<StakeTaskHarness {...common} decimals={6} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.234' },
    });
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockRisk).toHaveBeenCalledTimes(1));
    screen.rerender(<StakeTaskHarness {...common} decimals={18} />);
    await act(async () => risk.resolve(true));
    expect(mockBuildStake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '1.234',
    );
  });

  it.each([
    ['no fee', undefined],
    ['high fee', { feeFiatValue: '10', coverFeeSeconds: 7 * 24 * 3600 }],
  ])(
    'releases the %s check after precision changes away and back',
    async (_label, feeResult) => {
      const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
      const fee = deferred<unknown>();
      const common = {
        ...props,
        providerName: 'morpho',
        tokenSymbol: 'USDC',
        approveType: undefined,
        preparationPolicy: undefined,
        tokenInfo: props.tokenInfo
          ? { ...props.tokenInfo, token: usdc }
          : undefined,
        approveTarget: { ...props.approveTarget, token: usdc },
      };
      const screen = render(
        <StakeTaskHarness {...common} decimals={undefined} />,
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '1.234' },
      });
      const button = screen.getByRole('button', { name: 'earn.deposit' });
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      await waitFor(() => expect(mockEstimate).toHaveBeenCalled());
      const previousCalls = mockEstimate.mock.calls.length;
      mockEstimate.mockReturnValueOnce(fee.promise);
      fireEvent.click(button);
      await waitFor(() =>
        expect(mockEstimate.mock.calls.length).toBeGreaterThan(previousCalls),
      );
      screen.rerender(<StakeTaskHarness {...common} decimals={2} />);
      screen.rerender(<StakeTaskHarness {...common} decimals={6} />);
      await act(async () => fee.resolve(feeResult));
      expect(mockGasAlert).not.toHaveBeenCalled();
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      expect(mockNavigate).not.toHaveBeenCalled();
      fireEvent.click(button);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    },
  );

  it('rejects an open single-transaction confirmation after its frozen amount loses precision', async () => {
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    const common = {
      ...props,
      providerName: 'morpho',
      tokenSymbol: 'USDC',
      approveType: undefined,
      preparationPolicy: undefined,
      tokenInfo: props.tokenInfo
        ? { ...props.tokenInfo, token: usdc }
        : undefined,
      approveTarget: { ...props.approveTarget, token: usdc },
    };
    const screen = render(<StakeTaskHarness {...common} decimals={6} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.234' },
    });
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    const confirmation = mockNavigate.mock.calls[0][0];
    expect(confirmation.onBeforeSend).toBeDefined();
    expect(confirmation.onBeforePreActions?.()).toBeUndefined();
    screen.rerender(<StakeTaskHarness {...common} decimals={2} />);
    expect(() => confirmation.onBeforePreActions?.()).toThrow();
    await expect(confirmation.onBeforeSend?.()).rejects.toThrow();
    screen.rerender(<StakeTaskHarness {...common} decimals={6} />);
    await expect(confirmation.onBeforeSend?.()).rejects.toThrow();
    act(() => confirmation.onCancel?.());
  });

  it('keeps a single confirmation usable after the form is reset and edited', async () => {
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    const common = {
      ...props,
      providerName: 'morpho',
      tokenSymbol: 'USDC',
      approveType: undefined,
      preparationPolicy: undefined,
      tokenInfo: props.tokenInfo
        ? { ...props.tokenInfo, token: usdc }
        : undefined,
      approveTarget: { ...props.approveTarget, token: usdc },
    };
    const screen = render(<StakeTaskHarness {...common} decimals={6} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.234' },
    });
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '0.5' },
    });
    const confirmation = mockNavigate.mock.calls[0][0];
    expect(confirmation.onBeforePreActions?.()).toBeUndefined();
    await expect(confirmation.onBeforeSend?.()).resolves.toBeUndefined();
    act(() => confirmation.onCancel?.());
  });

  it('rechecks confirmation precision after the asynchronous account read', async () => {
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    const common = {
      ...props,
      providerName: 'morpho',
      tokenSymbol: 'USDC',
      approveType: undefined,
      preparationPolicy: undefined,
      tokenInfo: props.tokenInfo
        ? { ...props.tokenInfo, token: usdc }
        : undefined,
      approveTarget: { ...props.approveTarget, token: usdc },
    };
    const screen = render(<StakeTaskHarness {...common} decimals={6} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.234' },
    });
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    const confirmation = mockNavigate.mock.calls[0][0];
    const address = deferred<string>();
    mockTaskAddress.mockReturnValueOnce(address.promise);
    const beforeSend = Promise.resolve(confirmation.onBeforeSend?.()).then(
      () => undefined,
      (error: unknown) => error,
    );
    screen.rerender(<StakeTaskHarness {...common} decimals={2} />);
    await act(async () => address.resolve('0xowner'));
    expect(await beforeSend).toEqual(
      expect.objectContaining({ message: 'Stake amount precision changed' }),
    );
    act(() => confirmation.onCancel?.());
  });

  it('records a sent deposit even if token precision later changes', async () => {
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'precision-order',
    });
    const screen = render(
      <StakeTaskHarness {...props} decimals={undefined} currentAllowance="5" />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.234' },
    });
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    const confirmation = mockNavigate.mock.calls[0][0];
    await act(async () => confirmation.onBeforeSend?.());
    screen.rerender(
      <StakeTaskHarness {...props} decimals={2} currentAllowance="5" />,
    );
    await act(async () => {
      confirmation.onSuccess([{ decodedTx: { txid: 'precision-tx' } }]);
    });
    await waitFor(() =>
      expect(mockAddOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: 'precision-order',
          txId: 'precision-tx',
        }),
      ),
    );
  });

  it.each([
    ['1.2300', 2, ['1.230', '1.23']],
    ['1.0000', 0, ['1.000', '1.00', '1.0', '1.']],
  ] as const)(
    'accepts a late-decimals amount that is exactly representable: %s',
    async (amount, decimals, corrections) => {
      mockAllowanceState.value = '5';
      mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
      const screen = render(
        <StakeTaskHarness
          {...props}
          decimals={undefined}
          currentAllowance="5"
        />,
      );
      const input = screen.getByLabelText('amount') as HTMLInputElement;
      fireEvent.change(input, { target: { value: amount } });
      await waitFor(() => expect(mockCheck).toHaveBeenCalled());
      screen.rerender(
        <StakeTaskHarness
          {...props}
          decimals={decimals}
          currentAllowance="5"
        />,
      );
      expect(input.value).toBe(amount);
      await waitFor(() =>
        expect(
          screen
            .getByRole('button', { name: 'earn.deposit' })
            .hasAttribute('disabled'),
        ).toBe(false),
      );
      for (const value of corrections) {
        fireEvent.change(input, { target: { value } });
        expect(input.value).toBe(value);
      }
    },
  );

  it.each(['web', 'native'] as const)(
    'cancels a funded auto-submit on %s when the user makes a numerically equivalent edit',
    async (platform) => {
      platformEnv.isNative = platform === 'native';
      const check = deferred<unknown>();
      mockCheck.mockReturnValue(check.promise);
      mockAllowanceState.value = '5';
      mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
      const onAutoSubmit = jest.fn();
      const screen = render(
        <StakeTaskHarness
          {...props}
          initialAmount="2"
          currentAllowance="5"
          autoSubmitKey={1}
          onAutoSubmit={onAutoSubmit}
        />,
      );
      await waitFor(() => expect(mockCheck).toHaveBeenCalled());
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2.0' },
      });
      expect(onAutoSubmit).toHaveBeenCalledTimes(1);
      await act(async () =>
        check.resolve({ code: 0, message: '', data: { alerts: [] } }),
      );
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    },
  );

  it('cancels automatic submission when the user chooses the balance', async () => {
    const check = deferred<unknown>();
    mockCheck.mockReturnValue(check.promise);
    const onAutoSubmit = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        autoSubmitKey={1}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Use balance' }));
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    await act(async () =>
      check.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('cancels a handoff when the user attempts an invalid edit', async () => {
    const check = deferred<unknown>();
    mockCheck.mockReturnValue(check.promise);
    const onAutoSubmit = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        autoSubmitKey={1}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: 'invalid' },
    });
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    await act(async () =>
      check.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('accepts a later funding handoff after an earlier one was edited', () => {
    mockCheck.mockReturnValue(new Promise(() => undefined));
    const onAutoSubmit = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        decimals={undefined}
        initialAmount="2"
        autoSubmitKey={1}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '3' },
    });
    screen.rerender(
      <StakeTaskHarness
        {...props}
        decimals={6}
        initialAmount="4"
        autoSubmitKey={2}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '4',
    );
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  });

  it('applies a new funding handoff after the previous amount was already applied and edited', () => {
    mockCheck.mockReturnValue(new Promise(() => undefined));
    const onAutoSubmit = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        decimals={6}
        initialAmount="2"
        autoSubmitKey={1}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '3' },
    });
    screen.rerender(
      <StakeTaskHarness
        {...props}
        decimals={6}
        initialAmount="4"
        autoSubmitKey={2}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '4',
    );
  });

  it('applies a new handoff after an active confirmation releases the input', async () => {
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const common = { ...props, currentAllowance: '5' };
    const screen = render(<StakeTaskHarness {...common} initialAmount="2" />);
    const deposit = screen.getByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(deposit.hasAttribute('disabled')).toBe(false));
    fireEvent.click(deposit);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    mockCheck.mockReturnValue(new Promise(() => undefined));
    screen.rerender(
      <StakeTaskHarness {...common} initialAmount="4" autoSubmitKey={1} />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
    await act(async () => mockNavigate.mock.calls[0][0].onCancel?.());
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '4',
      ),
    );
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('rechecks an unchanged amount for a later funding handoff', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    mockCheck
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const onAutoSubmit = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        currentAllowance="5"
        autoSubmitKey={1}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    screen.rerender(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        currentAllowance="5"
        autoSubmitKey={2}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(mockBuildStake).not.toHaveBeenCalled();
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    await act(async () =>
      first.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    expect(onAutoSubmit).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () =>
      second.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
  });

  it('does not reuse a completed check for a later handoff of the same amount', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    mockCheck
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const onAutoSubmit = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        currentAllowance="5"
        autoSubmitKey={1}
        isStakeAssetRefreshing
        onAutoSubmit={onAutoSubmit}
      />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    await act(async () =>
      first.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    expect(onAutoSubmit).not.toHaveBeenCalled();
    screen.rerender(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        currentAllowance="5"
        autoSubmitKey={2}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(mockBuildStake).not.toHaveBeenCalled();
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    expect(onAutoSubmit).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () =>
      second.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
  });

  it('does not recheck a consumed handoff when only the approval spender changes', async () => {
    const Harness = ({ spender }: { spender: string }) => {
      const [key, setKey] = useState<number | undefined>(1);
      return (
        <StakeTaskHarness
          {...props}
          initialAmount="2"
          autoSubmitKey={key}
          approveTarget={{ ...props.approveTarget, spenderAddress: spender }}
          isAutoSubmitCurrent={() => false}
          onAutoSubmit={() => setKey(undefined)}
        />
      );
    };
    const screen = render(
      <Harness spender="0x1111111111111111111111111111111111111111" />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId('quote-loading').textContent).toBe('false'),
    );
    screen.rerender(
      <Harness spender="0x2222222222222222222222222222222222222222" />,
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(mockCheck).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
  });

  it('waits for the funded amount check after decimals arrive to an empty form', async () => {
    const check = deferred<unknown>();
    mockCheck.mockReturnValueOnce(check.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const onAutoSubmit = jest.fn();
    const common = {
      ...props,
      initialAmount: '2',
      currentAllowance: '5',
      autoSubmitKey: 1,
      onAutoSubmit,
    };
    const screen = render(
      <StakeTaskHarness {...common} decimals={undefined} />,
    );
    screen.rerender(<StakeTaskHarness {...common} decimals={6} />);
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(mockBuildStake).not.toHaveBeenCalled();
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    expect(button.hasAttribute('disabled')).toBe(true);
    await act(async () =>
      check.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
  });

  it('does not leave an invalid late funding amount waiting for an input commit', async () => {
    const onAutoSubmit = jest.fn();
    const common = {
      ...props,
      initialAmount: '1.234',
      currentAllowance: '5',
      autoSubmitKey: 1,
      onAutoSubmit,
    };
    const screen = render(
      <StakeTaskHarness {...common} decimals={undefined} />,
    );
    screen.rerender(<StakeTaskHarness {...common} decimals={2} />);
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '',
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('rechecks the same funded amount after precision becomes valid', async () => {
    const check = deferred<unknown>();
    mockCheck.mockReturnValueOnce(check.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const screen = render(
      <StakeTaskHarness
        {...props}
        decimals={undefined}
        currentAllowance="5"
        autoSubmitKey={1}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1.234' },
    });
    screen.rerender(
      <StakeTaskHarness
        {...props}
        decimals={2}
        currentAllowance="5"
        autoSubmitKey={1}
      />,
    );
    screen.rerender(
      <StakeTaskHarness
        {...props}
        decimals={6}
        currentAllowance="5"
        autoSubmitKey={1}
      />,
    );
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(mockBuildStake).not.toHaveBeenCalled();
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    expect(button.hasAttribute('disabled')).toBe(true);
    await act(async () =>
      check.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('rechecks a funded amount after the committed account changes away and back', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    mockCheck
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const onAutoSubmit = jest.fn();
    const common = {
      ...props,
      initialAmount: '2',
      currentAllowance: '5',
      autoSubmitKey: 1,
      isStakeAssetRefreshing: true,
      onAutoSubmit,
    };
    const screen = render(<StakeTaskHarness {...common} />);
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    await act(async () =>
      first.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    screen.rerender(
      <StakeTaskHarness
        {...common}
        accountId="account-b"
        approveTarget={{ ...common.approveTarget, accountId: 'account-b' }}
      />,
    );
    screen.rerender(
      <StakeTaskHarness {...common} isStakeAssetRefreshing={false} />,
    );
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(mockBuildStake).not.toHaveBeenCalled();
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    expect(onAutoSubmit).not.toHaveBeenCalled();
    await act(async () =>
      second.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
  });

  it('rechecks a funded amount after the form is hidden and revealed', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    mockCheck
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const never = new Promise<never>(() => undefined);
    const Block = ({ hidden }: { hidden: boolean }) => {
      if (hidden) throw never;
      return null;
    };
    const Harness = () => {
      const [hidden, setHidden] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setHidden(true)}>
            Hide form
          </button>
          <button type="button" onClick={() => setHidden(false)}>
            Show form
          </button>
          <Suspense fallback={<span>Form hidden</span>}>
            <StakeTaskHarness
              {...props}
              currentAllowance="5"
              autoSubmitKey={1}
            />
            <Block hidden={hidden} />
          </Suspense>
        </>
      );
    };
    const screen = render(<Harness />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Hide form' }));
    expect(screen.getByText('Form hidden')).toBeTruthy();
    await act(async () =>
      first.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show form' }));
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(mockBuildStake).not.toHaveBeenCalled();
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    expect(button.hasAttribute('disabled')).toBe(true);
    await act(async () =>
      second.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('rechecks an already validated handoff after the form is revealed', async () => {
    const second = deferred<unknown>();
    mockCheck
      .mockResolvedValueOnce({ code: 0, message: '', data: { alerts: [] } })
      .mockReturnValueOnce(second.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const onAutoSubmit = jest.fn();
    const never = new Promise<never>(() => undefined);
    const Block = ({ hidden }: { hidden: boolean }) => {
      if (hidden) throw never;
      return null;
    };
    const Harness = () => {
      const [hidden, setHidden] = useState(false);
      const [refreshing, setRefreshing] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setHidden(true)}>
            Hide form
          </button>
          <button type="button" onClick={() => setHidden(false)}>
            Show form
          </button>
          <button type="button" onClick={() => setRefreshing(false)}>
            Finish refresh
          </button>
          <Suspense fallback={<span>Form hidden</span>}>
            <StakeTaskHarness
              {...props}
              initialAmount="2"
              currentAllowance="5"
              autoSubmitKey={1}
              isStakeAssetRefreshing={refreshing}
              onAutoSubmit={onAutoSubmit}
            />
            <Block hidden={hidden} />
          </Suspense>
        </>
      );
    };
    const screen = render(<Harness />);
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId('quote-loading').textContent).toBe('false'),
    );
    expect(onAutoSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Hide form' }));
    expect(screen.getByText('Form hidden')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show form' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish refresh' }));
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    expect(button.hasAttribute('disabled')).toBe(true);
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    expect(onAutoSubmit).not.toHaveBeenCalled();
    await act(async () =>
      second.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
  });

  it('keeps a failed funded amount check disabled and allows an edited retry', async () => {
    const check = deferred<unknown>();
    mockCheck.mockReturnValueOnce(check.promise);
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const onAutoSubmit = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        currentAllowance="5"
        autoSubmitKey={1}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    await act(async () =>
      check.resolve({
        code: 1,
        message: 'Amount unavailable',
        data: { alerts: [] },
      }),
    );
    const button = screen.getByRole('button', { name: 'earn.deposit' });
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Amount unavailable')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '3' },
    });
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not auto-submit when consuming a handoff synchronously edits the amount', async () => {
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const onAutoSubmit = jest.fn(() => {
      if (!mockAmountInputChange.current)
        throw new OneKeyLocalError('Missing amount input callback');
      mockAmountInputChange.current('3');
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        initialAmount="2"
        currentAllowance="5"
        autoSubmitKey={1}
        isAutoSubmitCurrent={() => true}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '3',
    );
    expect(mockBuildStake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('opens the high fee dialog after Stakefish validator signing and builds only after confirmation', async () => {
    const eth = {
      ...token,
      symbol: 'ETH',
      name: 'Ether',
      address: '',
      decimals: 18,
      isNative: true,
    };
    mockEstimate.mockResolvedValue({
      feeFiatValue: '10',
      coverFeeSeconds: 7 * 24 * 3600,
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="stakefish"
        tokenSymbol="ETH"
        decimals={18}
        approveType={undefined}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: eth } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: eth }}
        ongoingValidator={{
          type: 'select',
          key: 'validator',
          select: {
            defaultValue: 'new',
            options: [
              {
                value: 'new',
                label: { text: 'New validator' },
                extra: { isCreateNewValidator: true },
              },
            ],
          },
        }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockStakefishSign).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockGasAlert).toHaveBeenCalledTimes(1));
    expect(mockBuildStake).not.toHaveBeenCalled();
    await act(async () => {
      await mockGasAlert.mock.calls[0][0].onConfirm({
        close: async () => undefined,
      });
    });
    await waitFor(() =>
      expect(mockBuildStake).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'stakefish',
          permitSignature: 'validator-signature',
          message: 'validator-message',
          expectedAccountAddress: '0xowner',
        }),
      ),
    );
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    await submitConfirmation(0, 'validator-deposit');
    expect(mockTaskSuccess).toHaveBeenCalledTimes(1);
  });

  it('uses the selected Stakefish validator for top-up without signing a new validator message', async () => {
    const eth = {
      ...token,
      symbol: 'ETH',
      name: 'Ether',
      address: '',
      decimals: 18,
      isNative: true,
    };
    mockEstimate.mockResolvedValue(undefined);
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="stakefish"
        tokenSymbol="ETH"
        decimals={18}
        approveType={undefined}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: eth } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: eth }}
        ongoingValidator={{
          type: 'select',
          key: 'validator',
          select: {
            defaultValue: 'existing-validator',
            options: [
              {
                value: 'existing-validator',
                label: { text: 'Existing validator' },
              },
            ],
          },
        }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() =>
      expect(mockBuildStake).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'stakefish',
          validatorPublicKey: 'existing-validator',
          permitSignature: undefined,
        }),
      ),
    );
    expect(mockStakefishSign).not.toHaveBeenCalled();
  });

  // STK-10: a kept validator message goes out again only while the provider
  // still takes it, and not after a build it went into failed
  describe('a kept Stakefish validator signature', () => {
    const renderValidatorStake = () => {
      const eth = {
        ...token,
        symbol: 'ETH',
        name: 'Ether',
        address: '',
        decimals: 18,
        isNative: true,
      };
      const screen = render(
        <StakeTaskHarness
          {...props}
          providerName="stakefish"
          tokenSymbol="ETH"
          decimals={18}
          approveType={undefined}
          preparationPolicy={undefined}
          tokenInfo={
            props.tokenInfo ? { ...props.tokenInfo, token: eth } : undefined
          }
          approveTarget={{ ...props.approveTarget, token: eth }}
          ongoingValidator={{
            type: 'select',
            key: 'validator',
            select: {
              defaultValue: 'new',
              options: [
                {
                  value: 'new',
                  label: { text: 'New validator' },
                  extra: { isCreateNewValidator: true },
                },
              ],
            },
          }}
        />,
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      return screen;
    };
    const pressDeposit = async (screen: ReturnType<typeof render>) => {
      const button = await screen.findByRole('button', {
        name: 'earn.deposit',
      });
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      fireEvent.click(button);
    };

    beforeEach(() => {
      // A fee worth a warning holds the deposit after the signing
      mockEstimate.mockResolvedValue({
        feeFiatValue: '10',
        coverFeeSeconds: 7 * 24 * 3600,
      });
    });

    it.each([
      ['sends it again while the provider still takes it', 10 * 60_000, 1],
      ['signs again once it is about to expire', 30_000, 2],
      ['signs again when its expiry cannot be read', undefined, 2],
    ])('%s', async (_case, expiresIn, signs) => {
      mockStakefishSign.mockResolvedValue({
        signature: 'validator-signature',
        message: 'validator-message',
        expiredAt:
          expiresIn === undefined ? undefined : String(Date.now() + expiresIn),
      });
      const screen = renderValidatorStake();
      await pressDeposit(screen);
      await waitFor(() => expect(mockGasAlert).toHaveBeenCalledTimes(1));
      // Turned down at the fee warning: nothing was built
      act(() => mockGasAlert.mock.calls[0][0].onCancel?.());
      await pressDeposit(screen);
      await waitFor(() => expect(mockGasAlert).toHaveBeenCalledTimes(2));
      expect(mockStakefishSign).toHaveBeenCalledTimes(signs);
      expect(mockBuildStake).not.toHaveBeenCalled();
    });

    it('signs again after the build it went into failed', async () => {
      mockEstimate.mockResolvedValue(undefined);
      mockStakefishSign.mockResolvedValue({
        signature: 'validator-signature',
        message: 'validator-message',
        expiredAt: String(Date.now() + 10 * 60_000),
      });
      mockBuildStake.mockRejectedValueOnce(new Error('signature refused'));
      const screen = renderValidatorStake();
      await pressDeposit(screen);
      await waitFor(() => expect(mockBuildStake).toHaveBeenCalledTimes(1));
      await pressDeposit(screen);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      expect(mockBuildStake).toHaveBeenCalledTimes(2);
      expect(mockStakefishSign).toHaveBeenCalledTimes(2);
    });
  });

  it('signs Permit and hands off the deposit in one task, releasing the first task for a second deposit', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockEstimate.mockResolvedValue(undefined);
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'permit-order',
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockPermitSign).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: '0xowner' }),
    );
    expect(mockBuildStake).toHaveBeenCalledWith(
      expect.objectContaining({
        permitSignature: 'permit-signature',
        expectedAccountAddress: '0xowner',
      }),
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
    await submitConfirmation(0, 'permit-deposit');
    await waitFor(() =>
      expect(mockAddOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: 'permit-order',
          txId: 'permit-deposit',
        }),
      ),
    );
    expect(mockTaskSuccess).toHaveBeenCalledTimes(1);
    expect(mockRemovePermitCache).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedSignature: 'permit-signature',
        expectedAccountAddress: '0xowner',
      }),
    );
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '3' },
    });
    const next = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(next.hasAttribute('disabled')).toBe(false));
    fireEvent.click(next);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    expect(mockBuildStake).toHaveBeenCalledTimes(2);
    expect(mockPermitSign).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        amountValue: '3',
        expectedAccountAddress: '0xowner',
      }),
    );
    await submitConfirmation(1, 'second-permit-deposit');
    await waitFor(() => expect(mockTaskSuccess).toHaveBeenCalledTimes(2));
  });

  it.each(['account', 'network', 'unmount'] as const)(
    'records the original Permit deposit after %s without calling the old page',
    async (change) => {
      const usdc = {
        ...token,
        address: '0xusdc',
        symbol: 'USDC',
        name: 'USD Coin',
      };
      const permitProps = {
        ...props,
        providerName: 'morpho',
        tokenSymbol: 'USDC',
        approveType: EApproveType.Permit,
        preparationPolicy: undefined,
        tokenInfo: props.tokenInfo
          ? { ...props.tokenInfo, token: usdc }
          : undefined,
        approveTarget: { ...props.approveTarget, token: usdc },
      };
      mockAllowanceState.value = '0';
      mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
      mockEstimate.mockResolvedValue(undefined);
      mockBuildStake.mockResolvedValue({
        tx: { to: '0xvault', data: '0x' },
        orderId: 'permit-order',
      });
      const screen = render(<StakeTaskHarness {...permitProps} />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      const button = await screen.findByRole('button', {
        name: 'earn.approve_deposit',
      });
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      fireEvent.click(button);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(
          (screen.getByLabelText('amount') as HTMLInputElement).value,
        ).toBe('2'),
      );
      await mockNavigate.mock.calls[0][0].onBeforeSend?.();
      if (change === 'account')
        screen.rerender(
          <StakeTaskHarness {...permitProps} accountId="other" />,
        );
      else if (change === 'network')
        screen.rerender(
          <StakeTaskHarness {...permitProps} networkId="evm--137" />,
        );
      else screen.unmount();
      await act(async () => {
        mockNavigate.mock.calls[0][0].onSuccess([
          { decodedTx: { txid: 'late-permit' } },
        ]);
      });
      await waitFor(() =>
        expect(mockAddOrder).toHaveBeenCalledWith(
          expect.objectContaining({
            orderId: 'permit-order',
            txId: 'late-permit',
          }),
        ),
      );
      expect(mockTaskSuccess).not.toHaveBeenCalled();
      expect(mockRemovePermitCache).toHaveBeenCalledWith(
        expect.objectContaining({
          expectedSignature: 'permit-signature',
          expectedAccountAddress: '0xowner',
        }),
      );
    },
  );

  it('starts only one Permit attempt for two clicks in the same render', async () => {
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    const pendingRisk = deferred<boolean>();
    mockRisk.mockReturnValue(pendingRisk.promise);
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    act(() => {
      button.click();
      button.click();
    });
    expect(mockRisk).toHaveBeenCalledTimes(1);
    await act(async () => pendingRisk.resolve(false));
    expect(mockPermitSign).not.toHaveBeenCalled();
  });

  it('opens a new Permit deposit after the first was closed with nothing sent', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'permit-order',
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    const input = screen.getByLabelText('amount');
    fireEvent.change(input, { target: { value: '2' } });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await act(async () => {
      const confirmation = mockNavigate.mock.calls[0][0];
      await confirmation.onBeforeSend?.();
      confirmation.onCancel?.();
    });
    fireEvent.change(input, { target: { value: '2' } });
    const retry = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(retry.hasAttribute('disabled')).toBe(false));
    fireEvent.click(retry);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    expect(mockToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: 'global.pending' }),
    );
  });

  it('allows a new Permit attempt after cancellation before sending', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'permit-order',
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    const input = screen.getByLabelText('amount');
    fireEvent.change(input, { target: { value: '2' } });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    act(() => mockNavigate.mock.calls[0][0].onCancel?.());
    fireEvent.change(input, { target: { value: '2' } });
    const next = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(next.hasAttribute('disabled')).toBe(false));
    fireEvent.click(next);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
  });

  it('leaves the form free when a Permit hash is reported after its confirmation was closed', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'permit-order',
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    const input = screen.getByLabelText('amount');
    fireEvent.change(input, { target: { value: '2' } });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    const confirmation = mockNavigate.mock.calls[0][0];
    await act(async () => {
      await confirmation.onBeforeSend?.();
      confirmation.onCancel?.();
      await confirmation.onLateBroadcastAccepted?.({
        uuid: 'request',
        accountId: 'account',
        networkId: 'evm--1',
        txid: 'late-permit',
      });
    });
    // The form freed itself when the page closed; it does not take the
    // hash back as a lock
    fireEvent.change(input, { target: { value: '2' } });
    const retry = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(retry.hasAttribute('disabled')).toBe(false));
    fireEvent.click(retry);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    expect(mockWaitStatus).not.toHaveBeenCalled();
  });

  it('does not reuse a Permit cache entry from a different resolved address', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockPermitCache.mockReturnValue({
      accountId: 'account',
      accountAddress: '0xother',
      networkId: 'evm--1',
      providerName: 'morpho',
      approveSpenderAddress: '0xspender',
      tokenAddress: '0xusdc',
      amount: '2',
      signature: 'old-signature',
      expiredAt: Date.now() + 10_000,
    });
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockEstimate.mockResolvedValue(undefined);
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockPermitSign).toHaveBeenCalledTimes(1);
    expect(mockBuildStake).toHaveBeenCalledWith(
      expect.objectContaining({ permitSignature: 'permit-signature' }),
    );
  });

  it.each(['fact-first', 'success-first'] as const)(
    'records a cancelled Permit attempt only once when callbacks arrive in %s order',
    async (order) => {
      const usdc = {
        ...token,
        address: '0xusdc',
        symbol: 'USDC',
        name: 'USD Coin',
      };
      mockAllowanceState.value = '0';
      mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
      mockBuildStake.mockResolvedValue({
        tx: { to: '0xvault', data: '0x' },
        orderId: 'permit-order',
      });
      const delayedOrder = deferred<IOrderResult>();
      mockAddOrder.mockReturnValue(delayedOrder.promise);
      const screen = render(
        <StakeTaskHarness
          {...props}
          providerName="morpho"
          tokenSymbol="USDC"
          approveType={EApproveType.Permit}
          preparationPolicy={undefined}
          tokenInfo={
            props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
          }
          approveTarget={{ ...props.approveTarget, token: usdc }}
        />,
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      const button = await screen.findByRole('button', {
        name: 'earn.approve_deposit',
      });
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      fireEvent.click(button);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      const confirmation = mockNavigate.mock.calls[0][0];
      await act(async () => {
        await confirmation.onBeforeSend?.();
        confirmation.onCancel?.();
      });
      const fact = {
        uuid: 'request',
        accountId: 'account',
        networkId: 'evm--1',
        txid: 'late-permit',
      };
      await act(async () => {
        if (order === 'fact-first') {
          void confirmation.onLateBroadcastAccepted?.(fact);
          confirmation.onSuccess([{ decodedTx: { txid: 'late-permit' } }]);
        } else {
          confirmation.onSuccess([{ decodedTx: { txid: 'late-permit' } }]);
          void confirmation.onLateBroadcastAccepted?.(fact);
        }
        await Promise.resolve();
      });
      expect(mockAddOrder).toHaveBeenCalledTimes(1);
      await act(async () =>
        delayedOrder.resolve({ localStatus: 'saved', remoteStatus: 'failed' }),
      );
      expect(mockTaskSuccess).not.toHaveBeenCalled();
      expect(mockAddOrder).toHaveBeenCalledTimes(1);
    },
  );

  it('records the Permit order and reports its success when an account read after the send fails', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'permit-order',
    });
    const delayedOrder = deferred<IOrderResult>();
    mockAddOrder.mockReturnValue(delayedOrder.promise);
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await submitConfirmation(0, 'permit-deposit');
    await waitFor(() => expect(mockAddOrder).toHaveBeenCalledTimes(1));
    mockTaskAddress.mockRejectedValue(new Error('network down'));
    await act(async () =>
      delayedOrder.resolve({ localStatus: 'saved', remoteStatus: 'synced' }),
    );
    expect(mockTaskSuccess).toHaveBeenCalledTimes(1);
  });

  it('clears only the original Permit when a cancelled confirmation later reports a verified broadcast', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockEstimate.mockResolvedValue(undefined);
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'permit-order',
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '2',
      ),
    );
    const confirmation = mockNavigate.mock.calls[0][0];
    await confirmation.onBeforeSend?.();
    confirmation.onCancel?.();
    await confirmation.onLateBroadcastAccepted?.({
      uuid: 'request',
      accountId: 'account',
      networkId: 'evm--1',
      txid: 'late-permit',
    });
    expect(mockRemovePermitCache).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedSignature: 'permit-signature',
        expectedAccountAddress: '0xowner',
      }),
    );
    expect(mockTaskSuccess).not.toHaveBeenCalled();
  });

  it('reuses a Permit cache entry bound to the same owner through the deposit task', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockPermitCache.mockReturnValue({
      accountId: 'account',
      accountAddress: '0xowner',
      networkId: 'evm--1',
      providerName: 'morpho',
      approveSpenderAddress: '0xspender',
      tokenAddress: '0xusdc',
      amount: '2',
      signature: 'cached-signature',
      expiredAt: Date.now() + 10_000,
    });
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockEstimate.mockResolvedValue(undefined);
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockPermitSign).not.toHaveBeenCalled();
    expect(mockBuildStake).toHaveBeenCalledWith(
      expect.objectContaining({ permitSignature: 'cached-signature' }),
    );
  });

  it('warns about a high estimated fee before submitting a cached Morpho Permit', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockPermitCache.mockReturnValue({
      accountId: 'account',
      accountAddress: '0xowner',
      networkId: 'evm--1',
      providerName: 'morpho',
      approveSpenderAddress: '0xspender',
      tokenAddress: '0xusdc',
      amount: '2',
      signature: 'cached-signature',
      expiredAt: Date.now() + 10_000,
    });
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockEstimate.mockResolvedValue({
      feeFiatValue: '10',
      coverFeeSeconds: 7 * 24 * 3600,
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockGasAlert).toHaveBeenCalledTimes(1));
    expect(mockEstimate).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'morpho',
        approveType: EApproveType.Permit,
        accountAddress: undefined,
      }),
    );
    expect(mockEstimate.mock.calls[0][0]).not.toHaveProperty('permitSignature');
    expect(mockPermitSign).not.toHaveBeenCalled();
    expect(mockBuildStake).not.toHaveBeenCalled();
    await act(async () => {
      await mockGasAlert.mock.calls[0][0].onConfirm({
        close: async () => undefined,
      });
    });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockBuildStake).toHaveBeenCalledWith(
      expect.objectContaining({ permitSignature: 'cached-signature' }),
    );
  });

  it('does not estimate an insufficient allowance with a cached Permit for another provider', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockPermitCache.mockReturnValue({
      accountId: 'account',
      accountAddress: '0xowner',
      networkId: 'evm--1',
      providerName: 'etherfi',
      approveSpenderAddress: '0xspender',
      tokenAddress: '0xusdc',
      amount: '2',
      signature: 'cached-signature',
      expiredAt: Date.now() + 10_000,
    });
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="etherfi"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockPermitSign).not.toHaveBeenCalled();
    expect(mockEstimate).not.toHaveBeenCalled();
  });

  it('releases the cached Permit task after an estimate failure so the user can retry', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockPermitCache.mockReturnValue({
      accountId: 'account',
      accountAddress: '0xowner',
      networkId: 'evm--1',
      providerName: 'morpho',
      approveSpenderAddress: '0xspender',
      tokenAddress: '0xusdc',
      amount: '2',
      signature: 'cached-signature',
      expiredAt: Date.now() + 10_000,
    });
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const error = new Error('fee estimate unavailable');
    mockEstimate
      .mockRejectedValueOnce(error)
      .mockResolvedValue({ feeFiatValue: '1', coverFeeSeconds: 1 });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() =>
      expect(mockShowToastOfError).toHaveBeenCalledWith(error),
    );
    expect(mockBuildStake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockBuildStake).toHaveBeenCalledTimes(1);
    expect(mockPermitSign).not.toHaveBeenCalled();
  });

  it('does not use a cached Permit fee response after changing accounts', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockPermitCache.mockReturnValue({
      accountId: 'account',
      accountAddress: '0xowner',
      networkId: 'evm--1',
      providerName: 'morpho',
      approveSpenderAddress: '0xspender',
      tokenAddress: '0xusdc',
      amount: '2',
      signature: 'cached-signature',
      expiredAt: Date.now() + 10_000,
    });
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    const pending = deferred<{
      feeFiatValue: string;
      coverFeeSeconds: number;
    }>();
    mockEstimate.mockReturnValue(pending.promise);
    const morphoProps = {
      ...props,
      providerName: 'morpho',
      tokenSymbol: 'USDC',
      approveType: EApproveType.Permit,
      preparationPolicy: undefined,
      tokenInfo: props.tokenInfo
        ? { ...props.tokenInfo, token: usdc }
        : undefined,
      approveTarget: { ...props.approveTarget, token: usdc },
    };
    const screen = render(<StakeTaskHarness {...morphoProps} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockEstimate).toHaveBeenCalledTimes(1));
    screen.rerender(<StakeTaskHarness {...morphoProps} accountId="other" />);
    await act(async () => {
      pending.resolve({ feeFiatValue: '10', coverFeeSeconds: 7 * 24 * 3600 });
    });
    expect(mockGasAlert).not.toHaveBeenCalled();
    expect(mockBuildStake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('preserves the existing Permit fee estimation behavior when allowance is insufficient', async () => {
    const usdc = {
      ...token,
      address: '0xusdc',
      symbol: 'USDC',
      name: 'USD Coin',
    };
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockEstimate.mockResolvedValue({
      feeFiatValue: '10',
      coverFeeSeconds: 7 * 24 * 3600,
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        approveType={EApproveType.Permit}
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockPermitSign).toHaveBeenCalledTimes(1);
    expect(mockEstimate).not.toHaveBeenCalled();
    expect(mockGasAlert).not.toHaveBeenCalled();
  });

  it('reopens a legacy approval closed with nothing sent', async () => {
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    const confirmation = mockNavigate.mock.calls[0][0];
    expect(confirmation.onBeforeSend).toBeDefined();
    await act(async () => {
      await confirmation.onBeforeSend?.();
      confirmation.onCancel?.();
    });
    const again = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(again.hasAttribute('disabled')).toBe(false));
    fireEvent.click(again);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    expect(mockToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: 'global.pending' }),
    );
  });

  it('continues a legacy approval to deposit only after allowance is observed', async () => {
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'legacy-order',
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        tokenSymbol="USDC"
        preparationPolicy={undefined}
        tokenInfo={
          props.tokenInfo ? { ...props.tokenInfo, token: usdc } : undefined
        }
        approveTarget={{ ...props.approveTarget, token: usdc }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockNavigate.mock.calls[0][0].approvesInfo[0].amount).toBe('2');
    expect(mockBuildStake).not.toHaveBeenCalled();
    await act(async () => {
      const confirmation = mockNavigate.mock.calls[0][0];
      await confirmation.onBeforeSend?.();
      expect(mockBuildStake).not.toHaveBeenCalled();
      mockAllowance.mockResolvedValue({ allowanceParsed: '2' });
      confirmation.onSuccess([{ decodedTx: { txid: 'legacy-approval' } }]);
    });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    expect(mockBuildStake).toHaveBeenCalledTimes(1);
    expect(mockWaitStatus).not.toHaveBeenCalled();
    await submitConfirmation(1, 'legacy-deposit');
    await waitFor(() => expect(mockAddOrder).toHaveBeenCalledTimes(1));
  });

  describe('Pendle deposit price impact', () => {
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    const pendleProps: ComponentProps<typeof UniversalStake> = {
      ...props,
      providerName: 'pendle',
      tokenSymbol: 'USDC',
      preparationPolicy: undefined,
      tokenInfo: props.tokenInfo
        ? { ...props.tokenInfo, provider: 'pendle', token: usdc }
        : undefined,
      protocolInfo: props.protocolInfo
        ? { ...props.protocolInfo, provider: 'pendle' }
        : undefined,
      approveTarget: { ...props.approveTarget, token: usdc },
      receiveInputConfig: { enabled: true, price: '1', tokenSymbol: 'PT' },
    };
    const quote = (receiveAmount: string) => ({
      receive: {
        title: { text: 'Receive' },
        description: { text: `${receiveAmount} PT` },
      },
    });

    async function beginPendleDeposit(allowance: '0' | '5') {
      mockAllowanceState.value = allowance;
      mockAllowance.mockResolvedValue({ allowanceParsed: allowance });
      const view = render(
        <StakeTaskHarness {...pendleProps} currentAllowance={allowance} />,
      );
      fireEvent.change(view.getByLabelText('amount'), {
        target: { value: '2' },
      });
      const button = await view.findByRole('button', {
        // A market's stake is a purchase: "Buy", and "Approve and Buy"
        name: allowance === '0' ? 'earn_approve_and__action' : 'global.buy',
      });
      if (allowance === '0') {
        expect(mockConfirmation).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(mockConfirmation).toHaveBeenCalled());
      }
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      fireEvent.click(button);
      return view;
    }

    async function finishPendleApproval() {
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      expect(mockNavigate.mock.calls[0][0].approvesInfo[0].amount).toBe('2');
      mockAllowance
        .mockResolvedValueOnce({ allowanceParsed: '0' })
        .mockResolvedValue({ allowanceParsed: '2' });
      await submitConfirmation(0, 'pendle-approval');
    }

    it.each([false, true])(
      'uses the new post-approval quote and builds only if its loss warning is accepted (%s)',
      async (accepted) => {
        mockConfirmation.mockResolvedValue(quote('2'));
        const decision = deferred<boolean>();
        mockPriceImpactDialog.mockReturnValue(decision.promise);
        const view = await beginPendleDeposit('0');
        await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
        expect(mockPriceImpactDialog).not.toHaveBeenCalled();
        mockConfirmation.mockResolvedValue(quote('1.8'));
        await finishPendleApproval();
        await waitFor(() =>
          expect(mockPriceImpactDialog).toHaveBeenCalledTimes(1),
        );
        expect(mockPriceImpactDialog).toHaveBeenCalledWith(expect.anything(), {
          percent: '10.00',
          lossAmount: '$0.20',
        });
        expect(mockBuildStake).not.toHaveBeenCalled();
        expect(mockNavigate).toHaveBeenCalledTimes(1);
        await act(async () => decision.resolve(accepted));
        if (accepted) {
          await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
          expect(mockBuildStake).toHaveBeenCalledTimes(1);
        } else {
          await view.findByRole('button', { name: 'global.retry' });
          expect(mockBuildStake).not.toHaveBeenCalled();
          expect(mockNavigate).toHaveBeenCalledTimes(1);
        }
      },
    );

    it.each([false, true])(
      'preserves the loss warning when allowance is already sufficient (%s)',
      async (accepted) => {
        mockConfirmation.mockResolvedValue(quote('1.8'));
        const decision = deferred<boolean>();
        mockPriceImpactDialog.mockReturnValue(decision.promise);
        const view = await beginPendleDeposit('5');
        await waitFor(() =>
          expect(mockPriceImpactDialog).toHaveBeenCalledTimes(1),
        );
        expect(mockBuildStake).not.toHaveBeenCalled();
        expect(mockNavigate).not.toHaveBeenCalled();
        await act(async () => decision.resolve(accepted));
        if (accepted) {
          await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
          expect(mockBuildStake).toHaveBeenCalledTimes(1);
        } else {
          expect(
            (view.getByLabelText('amount') as HTMLInputElement).value,
          ).toBe('2');
          expect(mockBuildStake).not.toHaveBeenCalled();
          expect(mockNavigate).not.toHaveBeenCalled();
        }
      },
    );

    it.each([
      ['0', '1.98'],
      ['0', '1.99'],
      ['5', '1.98'],
      ['5', '1.99'],
    ] as const)(
      'does not add a warning at or below 1%% loss (allowance=%s, receive=%s)',
      async (allowance, receiveAmount) => {
        mockConfirmation.mockResolvedValue(quote(receiveAmount));
        await beginPendleDeposit(allowance);
        if (allowance === '0') await finishPendleApproval();
        await waitFor(() =>
          expect(mockNavigate).toHaveBeenCalledTimes(allowance === '0' ? 2 : 1),
        );
        expect(mockBuildStake).toHaveBeenCalledTimes(1);
        expect(mockPriceImpactDialog).not.toHaveBeenCalled();
      },
    );

    it.each(['unmount', 'account change'] as const)(
      'does not build after %s while the post-approval warning is open',
      async (change) => {
        mockConfirmation.mockResolvedValue(quote('1.8'));
        const decision = deferred<boolean>();
        mockPriceImpactDialog.mockReturnValue(decision.promise);
        const view = await beginPendleDeposit('0');
        await finishPendleApproval();
        await waitFor(() =>
          expect(mockPriceImpactDialog).toHaveBeenCalledTimes(1),
        );
        if (change === 'unmount') view.unmount();
        else
          view.rerender(
            <StakeTaskHarness {...pendleProps} accountId="other-account" />,
          );
        await act(async () => decision.resolve(true));
        expect(mockBuildStake).not.toHaveBeenCalled();
        expect(mockNavigate).toHaveBeenCalledTimes(1);
      },
    );
  });

  it('keeps legacy USDT reset confirmation and waits for zero before approval', async () => {
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'legacy-order',
    });
    await beginReset({ providerName: 'morpho', preparationPolicy: undefined });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    await act(async () => {
      const confirmation = mockNavigate.mock.calls[0][0];
      await confirmation.onBeforeSend?.();
      mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
      confirmation.onSuccess([{ decodedTx: { txid: 'legacy-reset' } }]);
    });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2), {
      timeout: 5000,
    });
    expect(mockNavigate.mock.calls[1][0].approvesInfo[0].amount).toBe('2');
    expect(mockBuildStake).not.toHaveBeenCalled();
    await act(async () => {
      const confirmation = mockNavigate.mock.calls[1][0];
      await confirmation.onBeforeSend?.();
      mockAllowance.mockResolvedValue({ allowanceParsed: '2' });
      confirmation.onSuccess([{ decodedTx: { txid: 'legacy-approval' } }]);
    });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(3));
    expect(mockBuildStake).toHaveBeenCalledTimes(1);
    expect(mockWaitStatus).not.toHaveBeenCalled();
  });

  it('resumes a Spark deposit after approval and cancellation without approving again', async () => {
    if (!props.tokenInfo || !props.protocolInfo)
      throw new OneKeyLocalError('Missing Spark fixture');
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    const sparkProps: ComponentProps<typeof UniversalStake> = {
      ...props,
      providerName: 'spark',
      preparationPolicy: undefined,
      currentAllowance: '0',
      tokenSymbol: 'USDC',
      tokenInfo: { ...props.tokenInfo, provider: 'spark', token: usdc },
      protocolInfo: { ...props.protocolInfo, provider: 'spark' },
      approveTarget: { ...props.approveTarget, token: usdc },
    };
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'spark-order',
    });
    const first = render(<RetainedStakeHarness {...sparkProps} />);
    fireEvent.change(first.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const approve = await first.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
    fireEvent.click(approve);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    mockAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    await submitConfirmation(0, 'spark-approval');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    await act(async () => mockNavigate.mock.calls[1][0].onCancel?.());
    first.unmount();

    const second = render(<RetainedStakeHarness {...sparkProps} />);
    await waitFor(() =>
      expect(second.getByLabelText('amount').getAttribute('value')).toBe('2'),
    );
    const retry = await second.findByRole('button', { name: 'global.retry' });
    fireEvent.click(retry);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(3));
    expect(
      mockNavigate.mock.calls.filter(
        ([confirmation]) => confirmation.approvesInfo,
      ),
    ).toHaveLength(1);
    expect(mockBuildStake).toHaveBeenCalledTimes(2);
    await submitConfirmation(2, 'spark-deposit');
    await waitFor(() => expect(mockAddOrder).toHaveBeenCalledTimes(1));
    second.unmount();
  });

  it('shows a kept task without quote or fee placeholders (STK-09)', async () => {
    if (!props.tokenInfo || !props.protocolInfo)
      throw new OneKeyLocalError('Missing Spark fixture');
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    const sparkProps: ComponentProps<typeof UniversalStake> = {
      ...props,
      providerName: 'spark',
      preparationPolicy: undefined,
      currentAllowance: '0',
      tokenSymbol: 'USDC',
      tokenInfo: { ...props.tokenInfo, provider: 'spark', token: usdc },
      protocolInfo: { ...props.protocolInfo, provider: 'spark' },
      approveTarget: { ...props.approveTarget, token: usdc },
    };
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'spark-order',
    });
    const first = render(<RetainedStakeHarness {...sparkProps} />);
    fireEvent.change(first.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const approve = await first.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
    fireEvent.click(approve);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    mockAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    await submitConfirmation(0, 'spark-approval');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    await act(async () => mockNavigate.mock.calls[1][0].onCancel?.());
    first.unmount();

    const second = render(<RetainedStakeHarness {...sparkProps} />);
    expect(
      await second.findByRole('button', { name: 'global.retry' }),
    ).toBeTruthy();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(second.getByLabelText('amount').getAttribute('value')).toBe('2');
    expect(second.queryAllByTestId('skeleton')).toHaveLength(0);
  });

  function getWrapProps(
    providerName = 'etherfi',
  ): ComponentProps<typeof UniversalStake> {
    const nativeToken = {
      ...token,
      uniqueKey: 'eth',
      address: '',
      symbol: 'ETH',
      name: 'Ether',
      decimals: 18,
      isNative: true,
    };
    const wrappedToken = {
      ...token,
      uniqueKey: 'weth',
      address: EthereumWETH,
      symbol: 'WETH',
      name: 'Wrapped Ether',
      decimals: 18,
      isNative: false,
    };
    if (!props.tokenInfo) throw new OneKeyLocalError('Missing token info');
    return {
      ...props,
      providerName,
      preparationPolicy:
        providerName === props.providerName
          ? props.preparationPolicy
          : undefined,
      decimals: 18,
      tokenSymbol: 'ETH',
      tokenInfo: {
        ...props.tokenInfo,
        provider: providerName,
        token: nativeToken,
      },
      protocolInfo: props.protocolInfo && {
        ...props.protocolInfo,
        provider: providerName,
      },
      approveType: undefined,
      approveTarget: { ...props.approveTarget, token: nativeToken },
      postWrapApproveTarget: {
        spenderAddress: '0x1111111111111111111111111111111111111111',
        token: wrappedToken,
      },
      stakeType: 'wrap',
    };
  }

  it.each(['0', '5'])(
    'names the active Native step after wrapping ETH with WETH allowance %s',
    async (allowance) => {
      mockAllowance.mockResolvedValue({ allowanceParsed: allowance });
      mockWaitStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
      const view = render(<RetainedStakeHarness {...getWrapProps('native')} />);
      fireEvent.change(view.getByLabelText('amount'), {
        target: { value: '2' },
      });
      const wrap = await view.findByRole('button', {
        name: 'Limit.native_token_no_sell_wrap',
      });
      await waitFor(() => expect(wrap.hasAttribute('disabled')).toBe(false));
      fireEvent.click(wrap);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      await submitConfirmation(0, 'wrap-tx');
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));

      const checkStep = (id: string, label: string) => {
        expect(mockStakeTaskProgress).toHaveBeenLastCalledWith(
          expect.objectContaining({
            steps: expect.arrayContaining([
              expect.objectContaining({ id: 'wrap', status: 'completed' }),
              expect.objectContaining({ id, label, status: 'current' }),
            ]),
          }),
        );
        const button = view.getByRole('button', { name: label });
        expect(button.hasAttribute('disabled')).toBe(true);
        expect(button.getAttribute('data-loading')).toBe('true');
      };
      if (allowance === '0') {
        checkStep('approve', 'global.approve');
        mockAllowance.mockResolvedValue({ allowanceParsed: '2' });
        await submitConfirmation(1, 'approval-tx');
        await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(3));
      }
      checkStep('deposit', 'earn.deposit');
      await act(async () => mockNavigate.mock.calls.at(-1)?.[0].onCancel?.());
    },
  );

  it('starts a fresh EtherFi form after cancelling and unmounting', async () => {
    const wrapProps = getWrapProps();
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockWaitStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    const first = render(<RetainedStakeHarness {...wrapProps} />);
    fireEvent.change(first.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await first.findByRole('button', {
      name: 'Limit.native_token_no_sell_wrap',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await submitConfirmation(0, 'wrap-tx');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    await act(async () => mockNavigate.mock.calls[1][0].onCancel?.());
    first.unmount();

    const second = render(<RetainedStakeHarness {...wrapProps} />);
    await waitFor(() =>
      expect(second.getByLabelText('amount').getAttribute('value')).toBe(''),
    );
    expect(second.queryByRole('button', { name: 'global.retry' })).toBeNull();
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(mockPrepareWrap).toHaveBeenCalledTimes(1);
    expect(mockBuildStake).not.toHaveBeenCalled();
    second.unmount();
  });

  it('defers the USDT approval estimate until the nonzero allowance is reset', async () => {
    jest.useFakeTimers();
    try {
      mockEstimate.mockResolvedValue({ feeFiatValue: '1' });
      const screen = render(<UniversalStake {...props} />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).not.toHaveBeenCalled();

      mockAllowanceState.value = '0';
      screen.rerender(<UniversalStake {...props} currentAllowance="0" />);
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'approve', amount: '2' }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not show a delayed approval estimate after allowance changes to require a reset', async () => {
    jest.useFakeTimers();
    try {
      const pending = deferred<{ feeFiatValue: string }>();
      mockShowEstimate.value = true;
      mockAllowanceState.value = '0';
      mockEstimate.mockReturnValueOnce(pending.promise);
      const screen = render(<UniversalStake {...props} />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).toHaveBeenCalledTimes(1);
      mockAllowanceState.value = '1';
      screen.rerender(<UniversalStake {...props} />);
      await act(async () => pending.resolve({ feeFiatValue: 'stale' }));
      expect(screen.queryByTestId('estimated-fee')).toBeNull();
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each(['account', 'vault'] as const)(
    'does not reuse a delayed estimate after the %s changes',
    async (changedScope) => {
      jest.useFakeTimers();
      try {
        const pending = deferred<{ feeFiatValue: string }>();
        mockShowEstimate.value = true;
        mockAllowanceState.value = '0';
        mockEstimate
          .mockReturnValueOnce(pending.promise)
          .mockResolvedValue({ feeFiatValue: 'fresh' });
        const screen = render(<UniversalStake {...props} />);
        fireEvent.change(screen.getByLabelText('amount'), {
          target: { value: '2' },
        });
        await act(async () => jest.advanceTimersByTimeAsync(351));
        expect(mockEstimate).toHaveBeenCalledTimes(1);
        screen.rerender(
          <UniversalStake
            {...props}
            accountId={
              changedScope === 'account' ? 'account-b' : props.accountId
            }
            protocolInfo={
              changedScope === 'vault' && props.protocolInfo
                ? { ...props.protocolInfo, vault: 'other' }
                : props.protocolInfo
            }
          />,
        );
        await act(async () => pending.resolve({ feeFiatValue: 'stale' }));
        expect(screen.queryByTestId('estimated-fee')).toBeNull();
        await act(async () => jest.advanceTimersByTimeAsync(351));
        expect(screen.getByTestId('estimated-fee').textContent).toBe('fresh');
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('refreshes the USDC estimate when allowance changes without editing the amount', async () => {
    jest.useFakeTimers();
    try {
      const usdc = {
        ...token,
        symbol: 'USDC',
        address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      };
      const usdcProps = {
        ...props,
        tokenSymbol: 'USDC',
        tokenInfo: props.tokenInfo
          ? { ...props.tokenInfo, token: usdc }
          : undefined,
        approveTarget: { ...props.approveTarget, token: usdc },
      };
      mockAllowanceState.value = '0';
      mockEstimate.mockResolvedValue({ feeFiatValue: '1' });
      const screen = render(<UniversalStake {...usdcProps} />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).toHaveBeenCalledTimes(1);
      mockAllowanceState.value = '1';
      screen.rerender(<UniversalStake {...usdcProps} />);
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).toHaveBeenCalledTimes(2);
      expect(mockEstimate).toHaveBeenLastCalledWith(
        expect.objectContaining({ amount: '2', action: 'approve' }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('refreshes a non-EtherFi estimate when allowance changes during a request', async () => {
    jest.useFakeTimers();
    try {
      const pending = deferred<{ feeFiatValue: string }>();
      const regularProps = {
        ...props,
        providerName: 'morpho',
        preparationPolicy: undefined,
      };
      mockAllowanceState.value = '0';
      mockEstimate
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValue({ feeFiatValue: 'fresh' });
      const screen = render(<UniversalStake {...regularProps} />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).toHaveBeenCalledTimes(1);

      mockAllowanceState.value = '1';
      screen.rerender(<UniversalStake {...regularProps} />);
      await act(async () => pending.resolve({ feeFiatValue: 'stale' }));
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).toHaveBeenCalledTimes(2);
      expect(mockEstimate).toHaveBeenLastCalledWith(
        expect.objectContaining({ amount: '2', action: 'approve' }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the account-bound confirmation usable after the amount resets', async () => {
    mockAllowanceState.value = '3';
    mockAllowance.mockResolvedValue({ allowanceParsed: '3' });
    mockEstimate.mockResolvedValue(undefined);
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'order',
    });
    const screen = render(
      <StakeTaskHarness
        {...props}
        providerName="morpho"
        preparationPolicy={undefined}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    const confirmation = mockNavigate.mock.calls[0][0];
    await expect(confirmation.onBeforeSend?.()).resolves.toBeUndefined();
    await act(async () => {
      await Promise.resolve(
        confirmation.onSuccess([
          { decodedTx: { txid: 'stake-tx', status: 'pending' } },
        ]),
      );
    });
    await waitFor(() =>
      expect(mockTaskSubmitted).toHaveBeenCalledWith('stake-tx'),
    );
    expect(mockAddOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order', txId: 'stake-tx' }),
    );
    expect(mockTaskSuccess).toHaveBeenCalledTimes(1);
  });

  it('cancels a queued estimate when a successful submission clears the amount', async () => {
    jest.useFakeTimers();
    try {
      const pending = deferred<boolean>();
      const onConfirm = jest.fn(() => pending.promise);
      const regularProps = {
        ...props,
        providerName: 'morpho',
        preparationPolicy: undefined,
        onConfirm,
      };
      mockAllowanceState.value = '3';
      mockEstimate.mockResolvedValue(undefined);
      const screen = render(<UniversalStake {...regularProps} />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await act(async () => jest.advanceTimersByTimeAsync(351));
      fireEvent.click(screen.getByRole('button', { name: 'earn.deposit' }));
      await act(async () => Promise.resolve());
      expect(onConfirm).toHaveBeenCalledTimes(1);

      mockAllowanceState.value = '4';
      screen.rerender(<UniversalStake {...regularProps} />);
      await act(async () => pending.resolve(true));
      expect(screen.getByLabelText('amount').getAttribute('value')).toBe('');
      mockEstimate.mockClear();
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('discards a rejected estimate after its scope changes', async () => {
    jest.useFakeTimers();
    try {
      const pending = deferred<{ feeFiatValue: string }>();
      const regularProps = {
        ...props,
        providerName: 'morpho',
        preparationPolicy: undefined,
      };
      mockAllowanceState.value = '0';
      mockEstimate
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValue(undefined);
      const screen = render(<UniversalStake {...regularProps} />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await act(async () => jest.advanceTimersByTimeAsync(351));
      mockAllowanceState.value = '1';
      screen.rerender(<UniversalStake {...regularProps} />);
      await act(async () => {
        pending.reject(new OneKeyLocalError('stale estimate failed'));
        await pending.promise.catch(() => undefined);
      });
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not request an estimate after the form unmounts', async () => {
    jest.useFakeTimers();
    try {
      const regularProps = {
        ...props,
        providerName: 'morpho',
        preparationPolicy: undefined,
      };
      const screen = render(<UniversalStake {...regularProps} />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      screen.unmount();
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('refreshes a pending estimate when the supplied account address changes', async () => {
    jest.useFakeTimers();
    try {
      const pending = deferred<{ feeFiatValue: string }>();
      const regularProps = {
        ...props,
        providerName: 'morpho',
        preparationPolicy: undefined,
      };
      if (!regularProps.protocolInfo?.earnAccount) {
        throw new OneKeyLocalError('Earn account is required');
      }
      mockAccount
        .mockResolvedValueOnce({ address: '0xowner' })
        .mockResolvedValue({ address: '0xother' });
      mockAllowanceState.value = '0';
      mockEstimate
        .mockReturnValueOnce(pending.promise)
        .mockResolvedValue(undefined);
      const screen = render(<UniversalStake {...regularProps} />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await act(async () => jest.advanceTimersByTimeAsync(351));
      screen.rerender(
        <UniversalStake
          {...regularProps}
          protocolInfo={{
            ...regularProps.protocolInfo,
            earnAccount: {
              ...regularProps.protocolInfo.earnAccount,
              accountAddress: '0xother',
            },
          }}
        />,
      );
      await act(async () => pending.resolve({ feeFiatValue: 'stale' }));
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(mockEstimate).toHaveBeenCalledTimes(2);
      expect(mockEstimate).toHaveBeenLastCalledWith(
        expect.objectContaining({ accountAddress: '0xother' }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([EApproveType.Legacy, EApproveType.Permit])(
    'requests and displays the desktop yield preview immediately even before %s approval (OK-69676)',
    async (approveType) => {
      jest.useFakeTimers();
      try {
        const deposit = {
          ...props,
          providerName: 'unitas',
          preparationPolicy: undefined,
          approveType,
        };
        mockAllowanceState.value = '0';
        const view = render(<UniversalStake {...deposit} />);
        fireEvent.change(view.getByLabelText('amount'), {
          target: { value: '2' },
        });
        await act(async () => jest.advanceTimersByTimeAsync(351));
        expect(mockConfirmation).toHaveBeenCalledTimes(1);
        expect(mockConfirmation).toHaveBeenCalledWith(
          expect.objectContaining({ action: 'stake', amount: '2' }),
        );
        expect(mockPendleLayout).toHaveBeenLastCalledWith(
          expect.objectContaining({ hideYieldPreview: false }),
        );
        mockAllowanceState.value = '3';
        view.rerender(<UniversalStake {...deposit} />);
        await act(async () => jest.advanceTimersByTimeAsync(351));
        expect(mockConfirmation).toHaveBeenCalledTimes(2);
        expect(mockPendleLayout).toHaveBeenLastCalledWith(
          expect.objectContaining({ hideYieldPreview: false }),
        );
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('drops a late stake quote and hides preview when preparationPolicy enters a setup step', async () => {
    mockAllowanceState.value = '5';
    mockRealQuoteRefresh.enabled = true;
    try {
      const quote = deferred<unknown>();
      const onQuoteReset = jest.fn();
      mockConfirmation.mockReturnValueOnce(quote.promise);
      const common = {
        ...props,
        providerName: 'etherfi',
        preparationPolicy: 'confirm-setup-before-deposit' as const,
        onQuoteReset,
      };
      const view = render(<StakeTaskHarness {...common} refreshKey={1} />);
      fireEvent.change(view.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await waitFor(() => expect(mockConfirmation).toHaveBeenCalledTimes(1));
      mockAllowanceState.value = '0';
      view.rerender(<StakeTaskHarness {...common} refreshKey={2} />);
      await act(async () => quote.resolve({}));
      expect(mockConfirmation).toHaveBeenCalledTimes(1);
      expect(onQuoteReset).not.toHaveBeenCalled();
      expect(mockPendleLayout).toHaveBeenLastCalledWith(
        expect.objectContaining({ hideYieldPreview: true }),
      );
    } finally {
      mockRealQuoteRefresh.enabled = false;
      mockShowEstimate.value = false;
    }
  });

  it.each([
    { desktop: true, wide: true, native: false },
    { desktop: true, wide: false, native: false },
    { desktop: false, wide: true, native: false },
    { desktop: false, wide: true, native: true },
  ])(
    'refreshes the Pendle preview when approval becomes unnecessary (desktop=$desktop wide=$wide native=$native)',
    async ({ desktop, wide, native }) => {
      mockEarnLayout.wide = wide;
      platformEnv.isDesktop = desktop;
      platformEnv.isNative = native;
      jest.useFakeTimers();
      try {
        const pendleProps = {
          ...props,
          providerName: 'pendle',
          preparationPolicy: undefined,
        };
        mockAllowanceState.value = '0';
        const screen = render(<UniversalStake {...pendleProps} />);
        fireEvent.change(screen.getByLabelText('amount'), {
          target: { value: '2' },
        });
        await act(async () => jest.advanceTimersByTimeAsync(351));
        expect(mockConfirmation).toHaveBeenCalledTimes(1);
        mockAllowanceState.value = '3';
        screen.rerender(<UniversalStake {...pendleProps} />);
        await act(async () => jest.advanceTimersByTimeAsync(351));
        expect(mockConfirmation).toHaveBeenCalledTimes(2);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it.each([false, true])(
    'only suppresses a rejected submission if its scope changed: %s',
    async (changedScope) => {
      const pending = deferred<boolean>();
      const onConfirm = jest.fn(() => pending.promise);
      const regularProps = {
        ...props,
        providerName: 'morpho',
        preparationPolicy: undefined,
        onConfirm,
      };
      mockAllowanceState.value = '3';
      const screen = render(<UniversalStake {...regularProps} />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      const button = await screen.findByRole('button', {
        name: 'earn.deposit',
      });
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      fireEvent.click(button);
      await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
      if (changedScope) {
        screen.rerender(<UniversalStake {...regularProps} accountId="other" />);
      }
      await act(async () => {
        pending.reject(new OneKeyLocalError('Earn swap quote cancelled'));
        await pending.promise.catch(() => undefined);
      });
      expect(mockToastIfError).toHaveBeenCalledTimes(changedScope ? 0 : 1);
      expect(mockShowToastOfError).toHaveBeenCalledTimes(changedScope ? 0 : 1);
    },
  );

  it('keeps a queued quote on the committed vault while another vault suspends', async () => {
    jest.useFakeTimers();
    try {
      const sourceProtocolInfo = props.protocolInfo;
      if (!sourceProtocolInfo)
        throw new OneKeyLocalError('Protocol info is required');
      const protocolInfo = sourceProtocolInfo;
      const onSuspended = jest.fn();
      const suspended = new Promise<never>(() => undefined);

      const Harness = () => {
        const [view, setView] = useState({ vault: '0xvaultA', suspend: false });
        const SuspendAfterStake = () => {
          if (view.suspend) {
            onSuspended();
            throw suspended;
          }
          return null;
        };
        return (
          <>
            <button
              type="button"
              onClick={() =>
                startTransition(() =>
                  setView({ vault: '0xvaultB', suspend: true }),
                )
              }
            >
              Suspend another vault
            </button>
            <Suspense fallback={<span>Loading vault</span>}>
              <UniversalStake
                {...props}
                approveType={undefined}
                preparationPolicy={undefined}
                protocolInfo={{ ...protocolInfo, vault: view.vault }}
              />
              <span data-testid="committed-vault">{view.vault}</span>
              <SuspendAfterStake />
            </Suspense>
          </>
        );
      };

      const screen = render(<Harness />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      expect(mockConfirmation).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText('Suspend another vault'));
      expect(onSuspended).toHaveBeenCalled();
      expect(screen.getByTestId('committed-vault').textContent).toBe(
        '0xvaultA',
      );
      expect(mockConfirmation).not.toHaveBeenCalled();
      await act(async () => jest.advanceTimersByTimeAsync(351));
      expect(screen.getByTestId('committed-vault').textContent).toBe(
        '0xvaultA',
      );
      expect(mockConfirmation).toHaveBeenCalledTimes(1);
      expect(mockConfirmation).toHaveBeenCalledWith(
        expect.objectContaining({ vault: '0xvaultA', amount: '2' }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([false, true])(
    'handles the pending quote according to whether the next vault commits: %s',
    async (commitSecondVault) => {
      jest.useFakeTimers();
      try {
        const sourceProtocolInfo = props.protocolInfo;
        if (!sourceProtocolInfo)
          throw new OneKeyLocalError('Protocol info is required');
        const protocolInfo = sourceProtocolInfo;
        const pendingQuote = deferred<unknown>();
        const quote = { effectiveApy: '4.56' };
        const onQuoteReset = jest.fn();
        const onSecondRender = jest.fn();
        const suspended = new Promise<never>(() => undefined);
        mockConfirmation.mockReturnValueOnce(pendingQuote.promise);

        const Harness = () => {
          const [vault, setVault] = useState('0xvaultA');
          const SuspendAfterStake = () => {
            if (vault === '0xvaultB') {
              onSecondRender();
              if (!commitSecondVault) throw suspended;
            }
            return null;
          };
          return (
            <>
              <button
                type="button"
                onClick={() => startTransition(() => setVault('0xvaultB'))}
              >
                Switch vault
              </button>
              <Suspense fallback={<span>Loading vault</span>}>
                <UniversalStake
                  {...props}
                  approveType={undefined}
                  preparationPolicy={undefined}
                  protocolInfo={{ ...protocolInfo, vault }}
                  onQuoteReset={onQuoteReset}
                />
                <span data-testid="committed-vault">{vault}</span>
                <SuspendAfterStake />
              </Suspense>
            </>
          );
        };

        const screen = render(<Harness />);
        fireEvent.change(screen.getByLabelText('amount'), {
          target: { value: '2' },
        });
        await act(async () => jest.advanceTimersByTimeAsync(351));
        expect(mockConfirmation).toHaveBeenCalledTimes(1);
        expect(mockConfirmation).toHaveBeenCalledWith(
          expect.objectContaining({ vault: '0xvaultA', amount: '2' }),
        );
        expect(mockPendleLayout).toHaveBeenLastCalledWith(
          expect.objectContaining({ loading: true }),
        );
        expect(screen.getByTestId('quote-loading').textContent).toBe('true');

        fireEvent.click(screen.getByText('Switch vault'));
        expect(onSecondRender).toHaveBeenCalled();
        expect(screen.getByTestId('committed-vault').textContent).toBe(
          commitSecondVault ? '0xvaultB' : '0xvaultA',
        );
        await act(async () => pendingQuote.resolve(quote));
        expect(screen.getByTestId('committed-vault').textContent).toBe(
          commitSecondVault ? '0xvaultB' : '0xvaultA',
        );
        expect(onQuoteReset).toHaveBeenCalledTimes(commitSecondVault ? 0 : 1);
        // The old vault's quote leaves nothing loading behind; a committed
        // vault waits for its own amount check from the switch on (STK-07)
        expect(screen.getByTestId('quote-loading').textContent).toBe(
          commitSecondVault ? 'true' : 'false',
        );
        expect(mockPendleLayout).toHaveBeenLastCalledWith(
          expect.objectContaining({
            transactionConfirmation: commitSecondVault ? undefined : quote,
            loading: commitSecondVault,
          }),
        );
        if (commitSecondVault) {
          await act(async () => jest.advanceTimersByTimeAsync(351));
          expect(mockCheck).toHaveBeenLastCalledWith(
            expect.objectContaining({ protocolVault: '0xvaultB', amount: '2' }),
          );
        }
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it.each([
    ['Infinity', true],
    ['-1', true],
    ['', true],
    ['2', false],
  ] as const)(
    'keeps wrap approval visible for allowance %s when needed: %s',
    (allowance, needsApproval) => {
      mockPreviewAllowance.value = allowance;
      const nativeToken = {
        ...token,
        symbol: 'ETH',
        address: '',
        isNative: true,
        decimals: 18,
      };
      const wrappedToken = {
        ...token,
        symbol: 'WETH',
        address: EthereumWETH,
        decimals: 18,
      };
      const screen = render(
        <UniversalStake
          {...props}
          tokenSymbol="ETH"
          tokenInfo={{
            token: nativeToken,
            balanceParsed: '5',
            price: '1',
            accountId: 'account',
            networkId: 'evm--1',
            provider: 'etherfi',
            vault: '0xvault',
          }}
          approveType={undefined}
          approveTarget={{ ...props.approveTarget, token: nativeToken }}
          postWrapApproveTarget={{
            spenderAddress: '0x1111111111111111111111111111111111111111',
            token: wrappedToken,
          }}
          stakeType="wrap"
        />,
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      expect(mockPreviewOptions).toHaveBeenCalledWith(
        expect.objectContaining({
          undefinedResultIfError: true,
          keepResultIfError: true,
        }),
      );
      expect(mockStakeProgress).toHaveBeenLastCalledWith(
        expect.objectContaining({
          step2LabelId: needsApproval ? 'global.approve' : undefined,
        }),
      );
    },
  );

  it.each([false, true])(
    'handles an optional allowance preview failure after unmount=%s',
    async (unmount) => {
      mockRealPreview.enabled = true;
      let reject: (error: Error) => void = () => undefined;
      mockAllowance.mockReturnValueOnce(
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
      );
      const nativeToken = {
        ...token,
        symbol: 'ETH',
        address: '',
        isNative: true,
        decimals: 18,
      };
      const wrappedToken = {
        ...token,
        symbol: 'WETH',
        address: EthereumWETH,
        decimals: 18,
      };
      const screen = render(
        <UniversalStake
          {...props}
          tokenSymbol="ETH"
          tokenInfo={{
            token: nativeToken,
            balanceParsed: '5',
            price: '1',
            accountId: 'account',
            networkId: 'evm--1',
            provider: 'etherfi',
            vault: '0xvault',
          }}
          approveType={undefined}
          approveTarget={{ ...props.approveTarget, token: nativeToken }}
          postWrapApproveTarget={{
            spenderAddress: '0x1111111111111111111111111111111111111111',
            token: wrappedToken,
          }}
          stakeType="wrap"
        />,
      );
      await waitFor(() => expect(mockAllowance).toHaveBeenCalled());
      if (unmount) screen.unmount();
      await act(async () => {
        reject(new OneKeyLocalError('allowance preview failed'));
      });
      if (!unmount) {
        fireEvent.change(screen.getByLabelText('amount'), {
          target: { value: '2' },
        });
        expect(mockStakeProgress).toHaveBeenLastCalledWith(
          expect.objectContaining({ step2LabelId: 'global.approve' }),
        );
      }
    },
  );

  it('does not reuse a prior preview across blurred spender changes', async () => {
    mockRealPreview.enabled = true;
    const pendingAllowance = deferred<{ allowanceParsed: string }>();
    mockAllowance
      .mockResolvedValueOnce({ allowanceParsed: '2' })
      .mockReturnValueOnce(pendingAllowance.promise);
    const nativeToken = {
      ...token,
      symbol: 'ETH',
      address: '',
      isNative: true,
      decimals: 18,
    };
    const wrappedToken = {
      ...token,
      symbol: 'WETH',
      address: EthereumWETH,
      decimals: 18,
    };
    const wrapProps: ComponentProps<typeof UniversalStake> = {
      ...props,
      tokenSymbol: 'ETH',
      tokenInfo: {
        token: nativeToken,
        balanceParsed: '5',
        price: '1',
        accountId: 'account',
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xvault',
      },
      approveType: undefined,
      approveTarget: { ...props.approveTarget, token: nativeToken },
      postWrapApproveTarget: {
        spenderAddress: '0x3333333333333333333333333333333333333333',
        token: wrappedToken,
      },
      stakeType: 'wrap',
    };
    const screen = render(<UniversalStake {...wrapProps} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1' },
    });
    await waitFor(() => {
      expect(mockStakeProgress).toHaveBeenLastCalledWith(
        expect.objectContaining({ step2LabelId: undefined }),
      );
    });

    mockPreviewFocus.focused = false;
    screen.rerender(
      <UniversalStake
        {...wrapProps}
        postWrapApproveTarget={{
          spenderAddress: '0x4444444444444444444444444444444444444444',
          token: wrappedToken,
        }}
      />,
    );
    expect(mockAllowance).toHaveBeenCalledTimes(1);
    expect(mockStakeProgress).toHaveBeenLastCalledWith(
      expect.objectContaining({ step2LabelId: 'global.approve' }),
    );

    screen.rerender(<UniversalStake {...wrapProps} />);
    expect(mockStakeProgress).toHaveBeenLastCalledWith(
      expect.objectContaining({ step2LabelId: 'global.approve' }),
    );
    mockPreviewFocus.focused = true;
    screen.rerender(<UniversalStake {...wrapProps} />);
    await waitFor(() => expect(mockAllowance).toHaveBeenCalledTimes(2));
    expect(mockStakeProgress).toHaveBeenLastCalledWith(
      expect.objectContaining({ step2LabelId: 'global.approve' }),
    );
    await act(async () => {
      pendingAllowance.resolve({ allowanceParsed: '0' });
    });
    expect(mockStakeProgress).toHaveBeenLastCalledWith(
      expect.objectContaining({ step2LabelId: 'global.approve' }),
    );
  });

  async function startWrappedTaskGuardTest({
    editAmountBeforeSubmit = false,
  }: { editAmountBeforeSubmit?: boolean } = {}) {
    const nativeToken = {
      ...token,
      symbol: 'ETH',
      name: 'ETH',
      address: '',
      isNative: true,
      decimals: 18,
    };
    const wrappedToken = {
      ...token,
      symbol: 'WETH',
      name: 'WETH',
      address: EthereumWETH,
      decimals: 18,
    };
    const verify = jest.fn().mockResolvedValue(true);
    const actionGuard = {
      loading: false,
      blocked: false,
      verifyBeforeAction: verify,
    };
    const pending = deferred<boolean>();
    const onConfirm = jest.fn(
      (_params: IEarnStakeConfirmParams) => pending.promise,
    );
    const taskProps: ComponentProps<typeof UniversalStake> = {
      ...props,
      balance: '5',
      tokenSymbol: 'ETH',
      tokenInfo: {
        token: nativeToken,
        balanceParsed: '5',
        price: '1',
        accountId: 'account',
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xvault',
      },
      approveType: undefined,
      approveTarget: { ...props.approveTarget, token: nativeToken },
      postWrapApproveTarget: {
        spenderAddress: '0x1111111111111111111111111111111111111111',
        token: wrappedToken,
      },
      stakeType: 'wrap',
      actionGuard: editAmountBeforeSubmit ? undefined : actionGuard,
      onConfirm,
    };
    const screen = render(<UniversalStake {...taskProps} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: editAmountBeforeSubmit ? '1' : '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'Limit.native_token_no_sell_wrap',
    });
    await waitFor(() => expect(mockCheck).toHaveBeenCalled());
    if (editAmountBeforeSubmit) {
      // The amount changes while its first check is still running; the
      // button waits for the new amount's check (STK-07)
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    }
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    const beforeSend = onConfirm.mock.calls[0][0].beforeDepositTaskSend;
    expect(beforeSend).toBeDefined();
    verify.mockClear();
    return {
      screen,
      taskProps,
      actionGuard,
      verify,
      beforeSend,
      onConfirm,
      pending,
    };
  }

  it('does not reset a wrapped task if its completion was not settled', async () => {
    const { screen, onConfirm, pending } = await startWrappedTaskGuardTest();
    let task = createDepositTask({
      taskId: 'wrapped-unsettled',
      identity: {
        accountId: 'account',
        accountAddress: '0xowner',
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xvault',
        inputTokenAddress: '',
        depositTokenAddress: EthereumWETH,
        amount: '2',
        spenderAddress: '0x1111111111111111111111111111111111111111',
      },
      steps: [{ id: 'deposit', kind: 'deposit' }],
    });
    const event = {
      taskId: task.taskId,
      stepId: 'deposit',
      attemptId: 'attempt',
    };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'handoff' });
    task = { ...task, recording: { txid: 'tx', status: 'succeeded' } };
    const handle: IDepositTaskHandle = {
      getTask: () => task,
      run: jest.fn(),
      retry: jest.fn(),
      retryStatus: jest.fn(),
      cancel: jest.fn(),
      dispose: jest.fn(),
    };
    act(() => {
      onConfirm.mock.calls[0][0].onDepositTaskReady?.(handle);
    });
    await act(async () => pending.resolve(true));
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
    expect(handle.dispose).not.toHaveBeenCalled();
  });

  it.each(['disabled', 'blocked'] as const)(
    'keeps a pending task blocked when an enabled render suspends: %s',
    async (reason) => {
      const pending = deferred<boolean>();
      const onConfirm = jest.fn(
        (_params: IEarnStakeConfirmParams) => pending.promise,
      );
      const verify = jest.fn().mockResolvedValue(true);
      const onSuspended = jest.fn();
      const suspended = new Promise<never>(() => undefined);
      const nativeToken = {
        ...token,
        symbol: 'ETH',
        address: '',
        isNative: true,
        decimals: 18,
      };
      const wrappedToken = {
        ...token,
        symbol: 'WETH',
        address: EthereumWETH,
        decimals: 18,
      };

      function Harness() {
        const [view, setView] = useState({ blocked: false, suspend: false });
        function SuspendAfterStake() {
          if (view.suspend) {
            onSuspended();
            throw suspended;
          }
          return null;
        }
        return (
          <>
            <button
              type="button"
              onClick={() => setView({ blocked: true, suspend: false })}
            >
              Commit blocked state
            </button>
            <button
              type="button"
              onClick={() =>
                startTransition(() =>
                  setView({ blocked: false, suspend: true }),
                )
              }
            >
              Suspend enabled state
            </button>
            <Suspense fallback={<span>Loading form</span>}>
              <UniversalStake
                {...props}
                balance="5"
                tokenSymbol="ETH"
                tokenInfo={{
                  token: nativeToken,
                  balanceParsed: '5',
                  price: '1',
                  accountId: 'account',
                  networkId: 'evm--1',
                  provider: 'etherfi',
                  vault: '0xvault',
                }}
                approveType={undefined}
                approveTarget={{ ...props.approveTarget, token: nativeToken }}
                postWrapApproveTarget={{
                  spenderAddress: '0x1111111111111111111111111111111111111111',
                  token: wrappedToken,
                }}
                stakeType="wrap"
                actionGuard={{
                  loading: false,
                  blocked: reason === 'blocked' && view.blocked,
                  verifyBeforeAction: verify,
                }}
                isDisabled={reason === 'disabled' && view.blocked}
                onConfirm={onConfirm}
              />
              <span data-testid="committed-guard">
                {view.blocked ? 'blocked' : 'enabled'}
              </span>
              <SuspendAfterStake />
            </Suspense>
          </>
        );
      }

      const screen = render(<Harness />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      const button = await screen.findByRole('button', {
        name: 'Limit.native_token_no_sell_wrap',
      });
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      fireEvent.click(button);
      await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
      const beforeSend = onConfirm.mock.calls[0][0].beforeDepositTaskSend;
      expect(beforeSend).toBeDefined();

      fireEvent.click(screen.getByText('Commit blocked state'));
      expect(screen.getByTestId('committed-guard').textContent).toBe('blocked');
      expect(await beforeSend?.('deposit', new AbortController().signal)).toBe(
        false,
      );
      fireEvent.click(screen.getByText('Suspend enabled state'));
      await waitFor(() => expect(onSuspended).toHaveBeenCalled());
      expect(screen.getByTestId('committed-guard').textContent).toBe('blocked');
      expect(await beforeSend?.('deposit', new AbortController().signal)).toBe(
        false,
      );
      await act(async () => pending.resolve(false));
    },
  );

  it('checks input validity before wrap but does not block later task steps on spent ETH', async () => {
    const { screen, taskProps, verify, beforeSend } =
      await startWrappedTaskGuardTest();
    expect(await beforeSend?.('wrap', new AbortController().signal)).toBe(true);
    expect(verify).toHaveBeenCalledWith({ allowRevoke: false });
    verify.mockClear();
    screen.rerender(<UniversalStake {...taskProps} balance="0" />);

    expect(await beforeSend?.('wrap', new AbortController().signal)).toBe(
      false,
    );
    expect(verify).not.toHaveBeenCalled();
    expect(await beforeSend?.('approve', new AbortController().signal)).toBe(
      true,
    );
    expect(await beforeSend?.('deposit', new AbortController().signal)).toBe(
      true,
    );
    expect(verify.mock.calls).toEqual([
      [{ allowRevoke: false }],
      [{ allowRevoke: false }],
    ]);
  });

  it('ignores a stale input check that finishes after the task validates its wrapped asset', async () => {
    const staleCheck = deferred<unknown>();
    const valid = { code: 0, message: '', data: { alerts: [] } };
    // The first amount's check is still running when the task validates
    mockCheck.mockReturnValueOnce(staleCheck.promise).mockResolvedValue(valid);

    const { onConfirm, beforeSend } = await startWrappedTaskGuardTest({
      editAmountBeforeSubmit: true,
    });
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(3));
    const prepare = onConfirm.mock.calls[0][0].prepareWrappedDeposit;
    expect(prepare).toBeDefined();
    let prepared: Awaited<ReturnType<NonNullable<typeof prepare>>> | undefined;
    await act(async () => {
      prepared = await prepare?.(new AbortController().signal);
    });
    expect(prepared).toEqual({
      type: 'confirm',
      effectiveApy: undefined,
      receiptOutcome: null,
    });
    expect(mockCheck).toHaveBeenCalledTimes(4);
    await act(async () => {
      staleCheck.resolve({
        code: 1,
        message: 'stale input validation error',
        data: { alerts: [] },
      });
      await staleCheck.promise;
    });
    expect(await beforeSend?.('deposit', new AbortController().signal)).toBe(
      true,
    );
  });

  it('prepares the wrapped deposit with WETH inputs and the fresh quote', async () => {
    const { onConfirm } = await startWrappedTaskGuardTest();
    const prepare = onConfirm.mock.calls[0][0].prepareWrappedDeposit;
    expect(prepare).toBeDefined();
    mockCheck.mockClear();
    mockConfirmation.mockClear().mockResolvedValue({ effectiveApy: '4.56' });
    mockEstimate.mockClear().mockResolvedValue(undefined);
    let preparation:
      | Awaited<ReturnType<NonNullable<typeof prepare>>>
      | undefined;
    await act(async () => {
      preparation = await prepare?.(new AbortController().signal);
    });
    expect(preparation).toEqual({
      type: 'confirm',
      effectiveApy: '4.56',
      receiptOutcome: null,
    });
    expect(mockCheck).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'account',
        networkId: 'evm--1',
        amount: '2',
        inputTokenAddress: EthereumWETH,
        stakeType: 'normal',
      }),
    );
    expect(mockConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--1',
        amount: '2',
        inputTokenAddress: EthereumWETH,
      }),
    );
    expect(mockEstimate).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--1',
        amount: '2',
        inputTokenAddress: EthereumWETH,
        stakeType: 'normal',
      }),
    );
  });

  it.each([123, { reason: 'invalid' }])(
    'blocks wrapped deposit preparation when the error message is invalid: %s',
    async (message) => {
      const { onConfirm, screen } = await startWrappedTaskGuardTest();
      const prepare = onConfirm.mock.calls[0][0].prepareWrappedDeposit;
      expect(prepare).toBeDefined();
      mockCheck.mockResolvedValueOnce({ code: 1, message, data: {} });
      mockConfirmation.mockClear();
      let result: Awaited<ReturnType<NonNullable<typeof prepare>>> | undefined;
      await act(async () => {
        result = await prepare?.(new AbortController().signal);
      });
      expect(result).toEqual({ type: 'cancelled' });
      expect(screen.getByText('global.an_error_occurred')).toBeTruthy();
      expect(mockConfirmation).not.toHaveBeenCalled();
      expect(mockBuildStake).not.toHaveBeenCalled();
    },
  );

  it('rejects an array code while preparing a wrapped deposit', async () => {
    const { onConfirm, screen } = await startWrappedTaskGuardTest();
    const prepare = onConfirm.mock.calls[0][0].prepareWrappedDeposit;
    expect(prepare).toBeDefined();
    mockCheck.mockResolvedValueOnce({ code: [0], message: '', data: {} });
    mockConfirmation.mockClear();
    let result: Awaited<ReturnType<NonNullable<typeof prepare>>> | undefined;
    await act(async () => {
      result = await prepare?.(new AbortController().signal);
    });
    expect(result).toEqual({ type: 'cancelled' });
    expect(screen.getByText('global.an_error_occurred')).toBeTruthy();
    expect(mockConfirmation).not.toHaveBeenCalled();
    expect(mockBuildStake).not.toHaveBeenCalled();
  });

  it('blocks wrapped deposit send after an invalid check with an empty error translation', async () => {
    try {
      const { onConfirm, beforeSend } = await startWrappedTaskGuardTest();
      expect(await beforeSend?.('deposit', new AbortController().signal)).toBe(
        true,
      );
      const prepare = onConfirm.mock.calls[0][0].prepareWrappedDeposit;
      expect(prepare).toBeDefined();
      mockEmptyGlobalError.enabled = true;
      mockCheck.mockResolvedValueOnce({ code: [0], message: '', data: {} });
      let result: Awaited<ReturnType<NonNullable<typeof prepare>>> | undefined;
      await act(async () => {
        result = await prepare?.(new AbortController().signal);
      });
      expect(result).toEqual({ type: 'cancelled' });
      expect(await beforeSend?.('deposit', new AbortController().signal)).toBe(
        false,
      );
      expect(mockBuildStake).not.toHaveBeenCalled();
    } finally {
      mockEmptyGlobalError.enabled = false;
    }
  });

  it('does not let an older preparation estimate replace the deposit estimate', async () => {
    mockShowEstimate.value = true;
    const pending = deferred<{ feeFiatValue: string }>();
    mockEstimate.mockResolvedValue(undefined);
    const { onConfirm, screen, taskProps } = await startWrappedTaskGuardTest();
    mockEstimate
      .mockReset()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue({ feeFiatValue: 'deposit' });
    mockAllowanceState.value = '0';
    screen.rerender(<UniversalStake {...taskProps} />);
    await waitFor(() => expect(mockEstimate).toHaveBeenCalledTimes(1));
    const prepare = onConfirm.mock.calls[0][0].prepareWrappedDeposit;
    expect(prepare).toBeDefined();
    await act(async () => prepare?.(new AbortController().signal));
    expect(screen.getByTestId('estimated-fee').textContent).toBe('deposit');
    await act(async () => pending.resolve({ feeFiatValue: 'old' }));
    expect(screen.getByTestId('estimated-fee').textContent).toBe('deposit');
  });

  it('shows wrap pre-validation alerts without an extra critical error', async () => {
    const nativeToken = {
      ...token,
      symbol: 'ETH',
      name: 'ETH',
      address: '',
      isNative: true,
      decimals: 18,
    };
    const wrappedToken = {
      ...token,
      symbol: 'WETH',
      name: 'WETH',
      address: EthereumWETH,
      decimals: 18,
    };
    const onConfirm = jest.fn();
    const screen = render(
      <UniversalStake
        {...props}
        balance="5"
        tokenSymbol="ETH"
        tokenInfo={{
          token: nativeToken,
          balanceParsed: '5',
          price: '1',
          accountId: 'account',
          networkId: 'evm--1',
          provider: 'etherfi',
          vault: '0xvault',
        }}
        approveType={undefined}
        approveTarget={{ ...props.approveTarget, token: nativeToken }}
        postWrapApproveTarget={{
          spenderAddress: '0x1111111111111111111111111111111111111111',
          token: wrappedToken,
        }}
        stakeType="wrap"
        onConfirm={onConfirm}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'Limit.native_token_no_sell_wrap',
    });
    await waitFor(() => expect(mockCheck).toHaveBeenCalled());
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    mockCheck.mockResolvedValueOnce({
      code: 0,
      message: 'server success message',
      data: { alerts: [{ type: 'warning', text: { text: 'risk alert' } }] },
    });
    fireEvent.click(button);
    expect(await screen.findByTestId('alert-warning')).toBeTruthy();
    expect(screen.queryByTestId('alert-critical')).toBeNull();
    expect(screen.queryByText('server success message')).toBeNull();
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(mockBuildStake).not.toHaveBeenCalled();
  });

  it('blocks a successful amount response with alerts without showing its success message as an error', async () => {
    const { onConfirm, beforeSend, screen } = await startWrappedTaskGuardTest();
    const prepare = onConfirm.mock.calls[0][0].prepareWrappedDeposit;
    mockCheck.mockResolvedValueOnce({
      code: 0,
      message: 'server success message',
      data: { alerts: [{ type: 'warning', text: { text: 'risk alert' } }] },
    });
    let result: Awaited<ReturnType<NonNullable<typeof prepare>>> | undefined;
    await act(async () => {
      result = await prepare?.(new AbortController().signal);
    });
    expect(result).toEqual({ type: 'cancelled' });
    expect(screen.getByTestId('alert-warning')).toBeTruthy();
    expect(screen.queryByText('server success message')).toBeNull();
    expect(screen.queryByTestId('alert-critical')).toBeNull();
    expect(await beforeSend?.('deposit', new AbortController().signal)).toBe(
      false,
    );
    expect(mockBuildStake).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it.each(['invalid amount', 'guard rejected'] as const)(
    'cancels wrapped deposit preparation when %s',
    async (reason) => {
      const { onConfirm, verify } = await startWrappedTaskGuardTest();
      const prepare = onConfirm.mock.calls[0][0].prepareWrappedDeposit;
      expect(prepare).toBeDefined();
      mockCheck.mockClear();
      mockConfirmation.mockClear();
      if (reason === 'invalid amount') {
        mockCheck.mockResolvedValueOnce({
          code: 1,
          message: 'invalid amount',
          data: { alerts: [] },
        });
      } else {
        verify.mockResolvedValue(false);
      }
      let preparation:
        | Awaited<ReturnType<NonNullable<typeof prepare>>>
        | undefined;
      await act(async () => {
        preparation = await prepare?.(new AbortController().signal);
      });
      expect(preparation).toEqual({ type: 'cancelled' });
      if (reason === 'invalid amount') {
        expect(mockConfirmation).not.toHaveBeenCalled();
      } else {
        expect(verify).toHaveBeenCalledWith({ allowRevoke: false });
      }
      expect(mockBuildStake).not.toHaveBeenCalled();
    },
  );

  it.each(['blocked', 'disabled', 'scope'] as const)(
    'blocks a task confirmation when the form is %s',
    async (reason) => {
      const { screen, taskProps, actionGuard, verify, beforeSend } =
        await startWrappedTaskGuardTest();
      if (reason === 'blocked') {
        screen.rerender(
          <UniversalStake
            {...taskProps}
            actionGuard={{ ...actionGuard, blocked: true }}
          />,
        );
      } else if (reason === 'disabled') {
        screen.rerender(<UniversalStake {...taskProps} isDisabled />);
      } else {
        screen.rerender(<UniversalStake {...taskProps} accountId="other" />);
      }
      expect(await beforeSend?.('deposit', new AbortController().signal)).toBe(
        false,
      );
      expect(verify).not.toHaveBeenCalled();
    },
  );

  it('blocks a task confirmation when the read-only action guard rejects it', async () => {
    const { verify, beforeSend } = await startWrappedTaskGuardTest();
    verify.mockResolvedValueOnce(false);
    expect(await beforeSend?.('deposit', new AbortController().signal)).toBe(
      false,
    );
    expect(verify).toHaveBeenCalledWith({ allowRevoke: false });
  });

  it.each(['blocked', 'disabled', 'scope'] as const)(
    'blocks a task confirmation when %s changes during the guard check',
    async (reason) => {
      const { screen, taskProps, actionGuard, verify, beforeSend } =
        await startWrappedTaskGuardTest();
      const pendingGuard = deferred<boolean>();
      verify.mockReturnValueOnce(pendingGuard.promise);
      const checking = beforeSend?.('deposit', new AbortController().signal);
      expect(verify).toHaveBeenCalledWith({ allowRevoke: false });
      if (reason === 'blocked') {
        screen.rerender(
          <UniversalStake
            {...taskProps}
            actionGuard={{ ...actionGuard, blocked: true }}
          />,
        );
      } else if (reason === 'disabled') {
        screen.rerender(<UniversalStake {...taskProps} isDisabled />);
      } else {
        screen.rerender(<UniversalStake {...taskProps} accountId="other" />);
      }
      pendingGuard.resolve(true);
      expect(await checking).toBe(false);
    },
  );

  it('blocks the transaction and offers retry when approval tracking is unknown', async () => {
    mockAllowanceState.available = false;
    mockAllowanceState.error = true;
    const screen = render(<UniversalStake {...props} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'global.retry' }));
    expect(mockRetryAllowance).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('disables the transaction action when the parent becomes disabled after entering an amount', async () => {
    const screen = render(<UniversalStake {...props} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    screen.rerender(<UniversalStake {...props} isDisabled />);
    expect(button.hasAttribute('disabled')).toBe(true);
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
  });

  function directApprovalOverrides(verify: () => Promise<boolean>) {
    const usdc = {
      ...token,
      symbol: 'USDC',
      name: 'USD Coin',
      address: '0x1111111111111111111111111111111111111111',
    };
    mockAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    return {
      ...props,
      tokenSymbol: 'USDC',
      tokenInfo: {
        token: usdc,
        balanceParsed: '5',
        price: '1',
        accountId: 'account',
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xvault',
      },
      approveTarget: { ...props.approveTarget, token: usdc },
      actionGuard: {
        loading: false,
        blocked: false,
        verifyBeforeAction: verify,
      },
    } satisfies ComponentProps<typeof UniversalStake>;
  }

  async function beginDirectApproval(
    verify: () => Promise<boolean>,
    extra?: { onTaskRecoveryComplete?: (reason?: 'remoteUnknown') => void },
  ) {
    const overrides = directApprovalOverrides(verify);
    const screen = render(<StakeTaskHarness {...overrides} {...extra} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(mockCheck).toHaveBeenCalled());
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    return { screen, overrides };
  }

  it('allows an unchanged funded amount to be retried after cancelling an unsent direct task', async () => {
    const overrides = directApprovalOverrides(async () => true);
    const onAutoSubmit = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...overrides}
        initialAmount="2"
        autoSubmitKey={1}
        isAutoSubmitCurrent={() => false}
        onAutoSubmit={onAutoSubmit}
      />,
    );
    const approve = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(onAutoSubmit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
    fireEvent.click(approve);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    await act(async () => mockNavigate.mock.calls[0][0].onCancel?.());
    const retry = await screen.findByRole('button', {
      name: /earn\.approve_deposit|global\.retry/,
    });
    await waitFor(() => expect(retry.hasAttribute('disabled')).toBe(false));
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
    fireEvent.click(retry);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
  });

  it.each([false, true])(
    'rechecks a revealed funded approval against its original selector revision (changed=%s)',
    async (changed) => {
      const validation = deferred<unknown>();
      const valid = { code: 0, message: '', data: { alerts: [] } };
      mockCheck
        .mockResolvedValueOnce(valid)
        .mockReturnValueOnce(validation.promise)
        .mockResolvedValue(valid);
      mockWaitStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
      const overrides = directApprovalOverrides(async () => true);
      const never = new Promise<never>(() => undefined);
      const Block = ({ hidden }: { hidden: boolean }) => {
        if (hidden) throw never;
        return null;
      };
      const Harness = () => {
        const [hidden, setHidden] = useState(false);
        return (
          <>
            <button type="button" onClick={() => setHidden(true)}>
              Hide form
            </button>
            <button type="button" onClick={() => setHidden(false)}>
              Show form
            </button>
            <Suspense fallback={<span>Form hidden</span>}>
              <StakeTaskHarness
                {...overrides}
                initialAmount="2"
                autoSubmitKey={1}
                isAutoSubmitCurrent={() => false}
              />
              <Block hidden={hidden} />
            </Suspense>
          </>
        );
      };
      const screen = render(<Harness />);
      const approve = await screen.findByRole('button', {
        name: 'earn.approve_deposit',
      });
      await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
      fireEvent.click(approve);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole('button', { name: 'Hide form' }));
      expect(screen.getByText('Form hidden')).toBeTruthy();
      if (changed) {
        // The selector advanced away and back before the hidden form rendered.
        mockSelectorEpoch += 2;
      }
      fireEvent.click(screen.getByRole('button', { name: 'Show form' }));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 400));
      });
      expect(mockCheck).toHaveBeenCalledTimes(1);
      if (changed) {
        // The stale confirmation closes instead of sending
        await expect(
          Promise.resolve().then(() =>
            mockNavigate.mock.calls[0][0].onBeforeSend?.(),
          ),
        ).rejects.toBeInstanceOf(BeforeSendAbortError);
        expect(mockNavigate).toHaveBeenCalledTimes(1);
        expect(mockBuildStake).not.toHaveBeenCalled();
        return;
      }
      await submitConfirmation(0, 'approval-tx');
      // Preparing the deposit must run a fresh amount check after approval.
      await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      await act(async () => validation.resolve(valid));
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    },
  );

  it('does not start a form amount check while revealing an active funded task', async () => {
    const overrides = directApprovalOverrides(async () => true);
    const never = new Promise<never>(() => undefined);
    const Block = ({ hidden }: { hidden: boolean }) => {
      if (hidden) throw never;
      return null;
    };
    const Harness = () => {
      const [hidden, setHidden] = useState(false);
      const [decimals, setDecimals] = useState(6);
      return (
        <>
          <button type="button" onClick={() => setHidden(true)}>
            Hide form
          </button>
          <button type="button" onClick={() => setHidden(false)}>
            Show form
          </button>
          <button type="button" onClick={() => setDecimals(18)}>
            Change precision
          </button>
          <Suspense fallback={<span>Form hidden</span>}>
            <StakeTaskHarness
              {...overrides}
              decimals={decimals}
              initialAmount="2"
              autoSubmitKey={1}
              isAutoSubmitCurrent={() => false}
            />
            <Block hidden={hidden} />
          </Suspense>
        </>
      );
    };
    const screen = render(<Harness />);
    const approve = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
    fireEvent.click(approve);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockCheck).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Hide form' }));
    expect(screen.getByText('Form hidden')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show form' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change precision' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(mockCheck).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('task-progress')).toBeTruthy();
    await act(async () => mockNavigate.mock.calls[0][0].onCancel?.());
  });

  it.each([false, true])(
    'restores a form when its unsent task is cancelled while hidden (funded=%s)',
    async (withHandoff) => {
      const overrides = directApprovalOverrides(async () => true);
      const never = new Promise<never>(() => undefined);
      const Block = ({ hidden }: { hidden: boolean }) => {
        if (hidden) throw never;
        return null;
      };
      const Harness = () => {
        const [hidden, setHidden] = useState(false);
        return (
          <>
            <button type="button" onClick={() => setHidden(true)}>
              Hide form
            </button>
            <button type="button" onClick={() => setHidden(false)}>
              Show form
            </button>
            <Suspense fallback={<span>Form hidden</span>}>
              <StakeTaskHarness
                {...overrides}
                initialAmount="2"
                autoSubmitKey={withHandoff ? 1 : undefined}
                isAutoSubmitCurrent={() => false}
              />
              <Block hidden={hidden} />
            </Suspense>
          </>
        );
      };
      const screen = render(<Harness />);
      const approve = await screen.findByRole('button', {
        name: 'earn.approve_deposit',
      });
      await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
      fireEvent.click(approve);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole('button', { name: 'Hide form' }));
      expect(screen.getByText('Form hidden')).toBeTruthy();
      await act(async () => mockNavigate.mock.calls[0][0].onCancel?.());
      fireEvent.click(screen.getByRole('button', { name: 'Show form' }));
      const retry = await screen.findByRole('button', {
        name: /earn\.approve_deposit|global\.retry/,
      });
      await waitFor(() => expect(retry.hasAttribute('disabled')).toBe(false));
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '2',
      );
      fireEvent.click(retry);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    },
  );

  it('renders stake progress inside the manage-position modal', async () => {
    const overrides = directApprovalOverrides(async () => true);
    const screen = render(<StakeTaskHarness {...overrides} isInModalContext />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    await screen.findByTestId('legacy-stake-progress');
    const approve = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
    fireEvent.click(approve);
    await screen.findByTestId('task-progress');
  });

  it('leaves the steps to the button in the Earn window until the press (11-10)', async () => {
    const overrides = directApprovalOverrides(async () => true);
    const screen = render(
      <EarnFormCompactContext.Provider value>
        <StakeTaskHarness {...overrides} isInModalContext />
      </EarnFormCompactContext.Provider>,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const approve = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
    // The button names both steps; the path comes with the press, as the
    // window's lending form and its bridge bring theirs
    expect(screen.queryByTestId('legacy-stake-progress')).toBeNull();
    fireEvent.click(approve);
    await screen.findByTestId('task-progress');
  });

  it('disables asset selection while a deposit task is active', async () => {
    const onSelectAsset = jest.fn();
    const overrides = directApprovalOverrides(async () => true);
    const screen = render(
      <StakeTaskHarness
        {...overrides}
        tokenSelectorTriggerProps={{ onPress: onSelectAsset }}
      />,
    );
    const selector = screen.getByRole('button', { name: 'Select asset' });
    fireEvent.click(selector);
    expect(onSelectAsset).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const approve = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
    fireEvent.click(approve);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(selector.hasAttribute('disabled')).toBe(true);
    fireEvent.click(selector);
    expect(onSelectAsset).toHaveBeenCalledTimes(1);
  });

  it('leaves an approval closed after its send started free to be tried again', async () => {
    const { screen } = await beginDirectApproval(async () => true);
    const confirmation = mockNavigate.mock.calls[0][0];
    await act(async () => {
      await confirmation.onBeforeSend?.();
      confirmation.onCancel?.();
    });
    const approve = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
    expect(screen.queryByRole('button', { name: 'global.pending' })).toBeNull();
    expect(mockToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: 'global.pending' }),
    );
    // A hash reported once the form is free again does not lock it back
    await act(async () => {
      confirmation.onSuccess([{ decodedTx: { txid: 'late-approval-tx' } }]);
    });
    expect(mockWaitStatus).not.toHaveBeenCalled();
    fireEvent.click(
      await screen.findByRole('button', { name: 'earn.approve_deposit' }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
  });

  it('records a deposit hash that arrives after its confirmation was closed, and leaves the form free', async () => {
    mockWaitStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'order-1',
    });
    const { screen } = await beginDirectApproval(async () => true);
    await submitConfirmation(0, 'approval-tx');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));

    const deposit = mockNavigate.mock.calls[1][0];
    await act(async () => {
      await deposit.onBeforeSend?.();
      deposit.onCancel?.();
    });
    expect(screen.queryByRole('button', { name: 'global.pending' })).toBeNull();
    await act(async () => {
      deposit.onSuccess([
        {
          signedTx: { txid: 'late-deposit-tx' },
          decodedTx: { txid: 'late-deposit-tx', status: 'pending' },
        },
      ]);
    });
    await waitFor(() => expect(mockAddOrder).toHaveBeenCalledTimes(1));
    expect(mockAddOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', txId: 'late-deposit-tx' }),
    );
    expect(mockTaskSuccess).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('amount').hasAttribute('disabled')).toBe(
      false,
    );
  });

  it('retries only the failed order recording while asset metadata is loading', async () => {
    mockWaitStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'order-1',
    });
    mockAddOrder
      .mockResolvedValueOnce({
        localStatus: 'failed',
        remoteStatus: 'notAttempted',
      })
      .mockResolvedValue({ localStatus: 'saved', remoteStatus: 'synced' });
    const { screen, overrides } = await beginDirectApproval(async () => true);
    await submitConfirmation(0, 'approval-tx');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    await submitConfirmation(1, 'deposit-tx');
    await waitFor(() => expect(mockAddOrder).toHaveBeenCalledTimes(1));
    const retry = await screen.findByRole('button', { name: 'global.retry' });
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
    const blockedGuard = jest.fn().mockResolvedValue(false);
    screen.rerender(
      <StakeTaskHarness
        {...overrides}
        isStakeAssetLoading
        isDisabled
        actionGuard={{
          loading: false,
          blocked: true,
          verifyBeforeAction: blockedGuard,
        }}
      />,
    );
    await waitFor(() => expect(retry.hasAttribute('disabled')).toBe(false));
    fireEvent.click(retry);
    await waitFor(() => expect(mockAddOrder).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mockTaskSuccess).toHaveBeenCalledTimes(1));
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(blockedGuard).not.toHaveBeenCalled();
    screen.rerender(<StakeTaskHarness {...overrides} />);
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
  });

  // QA 087, 110: the deposit went out and its order was on record; the
  // server answered the first report with "retryable", or the report did not
  // get through. The form ended on a "Sync error" warning in place of its
  // completion, and Done could only say "Pending". The server is told again
  // when the transaction settles
  it.each(['pending', 'failed'] as const)(
    'completes a deposit whose order is on record when its first report is %s on the server',
    async (remoteStatus) => {
      const onTaskRecoveryComplete = jest.fn();
      mockWaitStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
      mockBuildStake.mockResolvedValue({
        tx: { to: '0xvault', data: '0x' },
        orderId: 'order-1',
      });
      mockAddOrder.mockResolvedValueOnce({
        localStatus: 'saved',
        remoteStatus,
      });
      const { screen } = await beginDirectApproval(async () => true, {
        onTaskRecoveryComplete,
      });
      await submitConfirmation(0, 'approval-tx');
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
      await submitConfirmation(1, 'deposit-tx');
      await waitFor(() => expect(mockTaskSuccess).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(
          (screen.getByLabelText('amount') as HTMLInputElement).value,
        ).toBe(''),
      );
      expect(screen.queryByText('global.sync_error')).toBeNull();
      expect(mockToast).not.toHaveBeenCalledWith({ title: 'global.pending' });
      expect(mockAddOrder).toHaveBeenCalledTimes(1);
      expect(onTaskRecoveryComplete).not.toHaveBeenCalledWith('remoteUnknown');
    },
  );

  it('only dismisses an uncertain remote order after a final transaction status without resending', async () => {
    const onTaskRecoveryComplete = jest.fn();
    mockWaitStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'order-1',
    });
    // The answer to the report was lost: whether the order is on record is
    // not known
    mockAddOrder.mockRejectedValueOnce(new Error('background response lost'));
    const { screen } = await beginDirectApproval(async () => true, {
      onTaskRecoveryComplete,
    });
    await submitConfirmation(0, 'approval-tx');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    await submitConfirmation(1, 'deposit-tx');
    const done = await screen.findByRole('button', { name: 'global.done' });
    expect(screen.getByText('global.sync_error')).toBeTruthy();
    expect(done.hasAttribute('disabled')).toBe(false);
    expect(screen.queryByRole('button', { name: 'global.retry' })).toBeNull();
    mockWaitStatus.mockResolvedValue(undefined);
    fireEvent.click(done);
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith({ title: 'global.pending' }),
    );
    expect(screen.getByRole('button', { name: 'global.done' })).toBeTruthy();
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
    expect(mockWaitStatus).toHaveBeenCalledWith(
      expect.objectContaining({ txid: 'deposit-tx', maxAttempts: 1 }),
    );
    mockWaitStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    fireEvent.click(done);
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    expect(mockAddOrder).toHaveBeenCalledTimes(1);
    expect(mockTaskSuccess).not.toHaveBeenCalled();
    expect(onTaskRecoveryComplete).toHaveBeenCalledWith('remoteUnknown');
    expect(mockNavigate).toHaveBeenCalledTimes(2);
  });

  it('reports a completed order, and keeps its form on Done while the actual account differs', async () => {
    mockWaitStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'order-1',
    });
    mockAddOrder.mockImplementationOnce(async () => {
      mockTaskAddress.mockResolvedValue(
        '0x2222222222222222222222222222222222222222',
      );
      return { localStatus: 'saved', remoteStatus: 'synced' };
    });
    const { screen } = await beginDirectApproval(async () => true);
    await submitConfirmation(0, 'approval-tx');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    await submitConfirmation(1, 'deposit-tx');
    const done = await screen.findByRole('button', { name: 'global.done' });
    expect(mockTaskSuccess).toHaveBeenCalledTimes(1);
    fireEvent.click(done);
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith({
        title: 'global.an_error_occurred',
      }),
    );
    expect(screen.getByRole('button', { name: 'global.done' })).toBeTruthy();
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    const addressRead = deferred<string>();
    const addressReadCount = mockTaskAddress.mock.calls.length;
    mockTaskAddress.mockReturnValueOnce(addressRead.promise);
    fireEvent.click(done);
    fireEvent.click(done);
    expect(mockTaskAddress).toHaveBeenCalledTimes(addressReadCount + 1);
    await act(async () => addressRead.resolve('0xowner'));
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(mockTaskSuccess).toHaveBeenCalledTimes(1);
  });

  it('keeps only order recovery after the spender changes within the same owner', async () => {
    const onTaskRecoveryComplete = jest.fn();
    mockWaitStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'order-1',
    });
    mockAddOrder
      .mockResolvedValueOnce({
        localStatus: 'failed',
        remoteStatus: 'notAttempted',
      })
      .mockResolvedValue({ localStatus: 'saved', remoteStatus: 'synced' });
    const { screen, overrides } = await beginDirectApproval(async () => true);
    await submitConfirmation(0, 'approval-tx');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    await submitConfirmation(1, 'deposit-tx');
    const retry = await screen.findByRole('button', { name: 'global.retry' });
    screen.rerender(
      <StakeTaskHarness
        {...overrides}
        onTaskRecoveryComplete={onTaskRecoveryComplete}
        approveTarget={{
          ...overrides.approveTarget,
          spenderAddress: '0x2222222222222222222222222222222222222222',
        }}
      />,
    );
    await waitFor(() => expect(retry.hasAttribute('disabled')).toBe(false));
    fireEvent.click(retry);
    await waitFor(() => expect(mockAddOrder).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'global.retry' })).toBeNull(),
    );
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(mockTaskSuccess).not.toHaveBeenCalled();
    expect(onTaskRecoveryComplete).not.toHaveBeenCalled();
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '2',
    );
    fireEvent.click(screen.getByRole('button', { name: 'global.done' }));
    await waitFor(() =>
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        '',
      ),
    );
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(mockTaskSuccess).not.toHaveBeenCalled();
    expect(onTaskRecoveryComplete).toHaveBeenCalledTimes(1);
  });

  it.each([
    { outcome: 'failed', platform: 'web', completes: true },
    { outcome: 'succeeded', platform: 'web', completes: false },
    { outcome: 'failed', platform: 'native', completes: false },
    { outcome: 'succeeded', platform: 'native', completes: false },
  ] as const)(
    'recovers a recording that $outcome while the committed form is suspended on $platform',
    async ({ outcome, platform, completes }) => {
      let resolveRecording: (value: IOrderResult) => void = () => undefined;
      const pending = new Promise<IOrderResult>((resolve) => {
        resolveRecording = resolve;
      });
      mockAddOrder
        .mockReturnValueOnce(pending)
        .mockResolvedValue({ localStatus: 'saved', remoteStatus: 'synced' });
      mockWaitStatus.mockResolvedValue(EOnChainHistoryTxStatus.Success);
      mockBuildStake.mockResolvedValue({
        tx: { to: '0xvault', data: '0x' },
        orderId: 'order-1',
      });
      const overrides = directApprovalOverrides(async () => true);
      const never = new Promise<never>(() => undefined);
      function Block({ hidden }: { hidden: boolean }) {
        if (hidden) throw never;
        return null;
      }
      function Harness() {
        const [hidden, setHidden] = useState(false);
        return (
          <>
            <button type="button" onClick={() => setHidden(true)}>
              Hide task
            </button>
            <button type="button" onClick={() => setHidden(false)}>
              Show task
            </button>
            <Suspense fallback={<span>Task hidden</span>}>
              <StakeTaskHarness {...overrides} />
              <Block hidden={hidden} />
            </Suspense>
          </>
        );
      }
      platformEnv.isNative = platform === 'native';
      const screen = render(<Harness />);
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      const approve = await screen.findByRole('button', {
        name: 'earn.approve_deposit',
      });
      await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
      fireEvent.click(approve);
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      await submitConfirmation(0, 'approval-tx');
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
      await submitConfirmation(1, 'deposit-tx');
      await waitFor(() => expect(mockAddOrder).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole('button', { name: 'Hide task' }));
      expect(screen.getByText('Task hidden')).toBeTruthy();
      await act(async () => {
        resolveRecording(
          outcome === 'failed'
            ? { localStatus: 'failed', remoteStatus: 'notAttempted' }
            : { localStatus: 'saved', remoteStatus: 'synced' },
        );
        await pending;
      });
      fireEvent.click(screen.getByRole('button', { name: 'Show task' }));
      const button = await screen.findByRole('button', {
        name: outcome === 'failed' ? 'global.retry' : 'global.done',
      });
      expect(button.hasAttribute('disabled')).toBe(false);
      fireEvent.click(button);
      if (outcome === 'failed')
        await waitFor(() => expect(mockAddOrder).toHaveBeenCalledTimes(2));
      await waitFor(() =>
        expect(
          screen.queryByRole('button', {
            name: outcome === 'failed' ? 'global.retry' : 'global.done',
          }),
        ).toBeNull(),
      );
      expect(mockNavigate).toHaveBeenCalledTimes(2);
      if (completes) {
        // The desktop design reconnects the revealed form, so the deposit
        // whose recording it retried completes there
        expect(mockTaskSuccess).toHaveBeenCalledTimes(1);
        expect(mockTaskSuccess).toHaveBeenCalledWith([
          { decodedTx: { txid: 'deposit-tx' } },
        ]);
      } else {
        expect(mockTaskSuccess).not.toHaveBeenCalled();
      }
      expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
        outcome === 'succeeded' || completes ? '' : '2',
      );
    },
  );

  it('retries deposit validation after a confirmed approval without sending approval again', async () => {
    const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(receipt.promise);
    const { screen } = await beginDirectApproval(async () => true);

    mockCheck
      .mockResolvedValueOnce({
        code: 1,
        message: 'Temporarily unavailable',
        data: { alerts: [] },
      })
      .mockResolvedValue({ code: 0, message: '', data: { alerts: [] } });
    await submitConfirmation(0, 'approval-tx');
    await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Success));

    const retry = await screen.findByRole('button', { name: 'global.retry' });
    expect(retry.hasAttribute('disabled')).toBe(false);
    expect(screen.getByLabelText('amount').hasAttribute('disabled')).toBe(true);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockBuildStake).not.toHaveBeenCalled();

    fireEvent.click(retry);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    expect(mockNavigate.mock.calls[0][0].approvesInfo[0].amount).toBe('2');
    expect(mockBuildStake).toHaveBeenCalledTimes(1);
  });

  it('keeps deposit blocked through distinct validation failures until a fresh success', async () => {
    const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(receipt.promise);
    const { screen } = await beginDirectApproval(async () => true);
    mockCheck
      .mockResolvedValueOnce({
        code: 1,
        message: 'first error',
        data: { alerts: [] },
      })
      .mockResolvedValueOnce({
        code: 2,
        message: 'second error',
        data: { alerts: [] },
      })
      .mockResolvedValue({ code: 0, message: '', data: { alerts: [] } });
    await submitConfirmation(0, 'approval-tx');
    await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Success));
    const retry = await screen.findByRole('button', { name: 'global.retry' });
    expect(screen.getByText('first error')).toBeTruthy();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockBuildStake).not.toHaveBeenCalled();

    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByText('second error')).toBeTruthy());
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockBuildStake).not.toHaveBeenCalled();
    expect(retry.hasAttribute('disabled')).toBe(false);

    fireEvent.click(retry);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    expect(mockBuildStake).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('second error')).toBeNull();
  });

  it.each([false, true])(
    'rechecks the action guard after direct ERC20 approval and continues only when it returns %s',
    async (allowed) => {
      let guardAllows = true;
      const verify = jest.fn(async () => guardAllows);
      const pending = deferred<EOnChainHistoryTxStatus | undefined>();
      mockWaitStatus.mockReturnValue(pending.promise);
      await beginDirectApproval(verify);
      await submitConfirmation(0, 'approval-tx');
      verify.mockClear();
      guardAllows = allowed;
      await act(async () => pending.resolve(EOnChainHistoryTxStatus.Success));
      await waitFor(() => expect(verify).toHaveBeenCalled());
      if (allowed) {
        await waitFor(() => expect(mockBuildStake).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
      } else {
        expect(mockBuildStake).not.toHaveBeenCalled();
        expect(mockNavigate).toHaveBeenCalledTimes(1);
      }
    },
  );

  it('rechecks the guard after a delayed gas warning is confirmed', async () => {
    let allowed = true;
    const verify = jest.fn(async () => allowed);
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(pending.promise);
    mockEstimate.mockResolvedValue({
      coverFeeSeconds: 6 * 24 * 60 * 60,
      feeFiatValue: '1',
    });
    await beginDirectApproval(verify);
    await submitConfirmation(0, 'approval-tx');
    await act(async () => pending.resolve(EOnChainHistoryTxStatus.Success));
    await waitFor(() => expect(mockGasAlert).toHaveBeenCalled());
    verify.mockClear();
    allowed = false;
    await act(async () =>
      mockGasAlert.mock.calls[0][0].onConfirm({ close: async () => undefined }),
    );
    await waitFor(() => expect(verify).toHaveBeenCalled());
    expect(mockBuildStake).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('does not continue direct approval if the form becomes disabled during the guard recheck', async () => {
    const verify = jest.fn<Promise<boolean>, []>().mockResolvedValue(true);
    const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(receipt.promise);
    const { screen, overrides } = await beginDirectApproval(verify);
    await submitConfirmation(0, 'approval-tx');
    const pendingGuard = deferred<boolean>();
    verify.mockClear().mockReturnValueOnce(pendingGuard.promise);
    await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Success));
    await waitFor(() => expect(verify).toHaveBeenCalledTimes(1));
    screen.rerender(<StakeTaskHarness {...overrides} isDisabled />);
    await act(async () => pendingGuard.resolve(true));
    expect(mockBuildStake).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('does not continue direct approval when a refresh starts during the guard recheck', async () => {
    const verify = jest.fn<Promise<boolean>, []>().mockResolvedValue(true);
    const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(receipt.promise);
    const { screen, overrides } = await beginDirectApproval(verify);
    await submitConfirmation(0, 'approval-tx');
    const pendingGuard = deferred<boolean>();
    verify.mockClear().mockReturnValueOnce(pendingGuard.promise);
    await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Success));
    await waitFor(() => expect(verify).toHaveBeenCalledTimes(1));
    screen.rerender(<StakeTaskHarness {...overrides} isStakeAssetRefreshing />);
    await act(async () => pendingGuard.resolve(true));
    expect(mockBuildStake).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    screen.rerender(<StakeTaskHarness {...overrides} />);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
  });
  async function beginDirectUSDTWithPendingAllowance() {
    const screen = render(<StakeTaskHarness {...props} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(mockCheck).toHaveBeenCalled(), {
      timeout: 5000,
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), {
      timeout: 5000,
    });
    const pendingAllowance = deferred<{ allowanceParsed: string }>();
    mockAllowance.mockReturnValueOnce(pendingAllowance.promise);
    mockStakeTaskProgress.mockClear();
    fireEvent.click(button);
    await waitFor(() => expect(mockAllowance).toHaveBeenCalledTimes(1));
    await screen.findByTestId('task-progress');
    return { screen, pendingAllowance };
  }

  it('does not flash task steps when a direct WETH deposit is already approved', async () => {
    const weth = {
      ...token,
      symbol: 'WETH',
      address: EthereumWETH,
      decimals: 18,
    };
    if (!props.tokenInfo) throw new OneKeyLocalError('Missing token info');
    mockAllowanceState.value = '10';
    const pending = deferred<{ allowanceParsed: string }>();
    mockAllowance.mockReturnValueOnce(pending.promise);
    const screen = render(
      <StakeTaskHarness
        {...props}
        tokenInfo={{ ...props.tokenInfo, token: weth }}
        approveTarget={{ ...props.approveTarget, token: weth }}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '1' },
    });
    const deposit = await screen.findByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(deposit.hasAttribute('disabled')).toBe(false));
    expect(screen.queryByTestId('task-progress')).toBeNull();
    fireEvent.click(deposit);
    await waitFor(() => expect(mockAllowance).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('task-progress')).toBeNull();
    await act(async () => pending.resolve({ allowanceParsed: '10' }));
    await waitFor(() => expect(mockBuildStake).toHaveBeenCalled());
    expect(screen.queryByTestId('task-progress')).toBeNull();
  });

  it('does not show a revoke step while checking USDT allowance or after a zero allowance', async () => {
    const { pendingAllowance } = await beginDirectUSDTWithPendingAllowance();
    const revokeStep = expect.objectContaining({
      steps: expect.arrayContaining([
        expect.objectContaining({ id: 'resetApproval' }),
      ]),
    });
    expect(mockStakeTaskProgress).not.toHaveBeenCalledWith(revokeStep);
    expect(mockStakeTaskProgress).toHaveBeenLastCalledWith(
      expect.objectContaining({
        steps: [
          expect.objectContaining({ id: 'approve', status: 'current' }),
          expect.objectContaining({ id: 'deposit', status: 'waiting' }),
        ],
      }),
    );
    expect(mockDialog).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();

    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    await act(async () => pendingAllowance.resolve({ allowanceParsed: '0' }));
    await waitFor(() => expect(mockAssertEarnApproval).toHaveBeenCalled());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockStakeTaskProgress).not.toHaveBeenCalledWith(revokeStep);
    expect(mockDialog).not.toHaveBeenCalled();
    expect(mockNavigate.mock.calls[0][0].approvesInfo[0].amount).toBe('2');
  });

  it('does not sign when the registered deposit approval target fails validation', async () => {
    const { pendingAllowance } = await beginDirectUSDTWithPendingAllowance();
    mockAssertEarnApproval.mockRejectedValue(new Error('invalid target'));
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    await act(async () => pendingAllowance.resolve({ allowanceParsed: '0' }));
    await waitFor(() => expect(mockAssertEarnApproval).toHaveBeenCalled());
    await waitFor(() => expect(mockShowToastOfError).toHaveBeenCalled());
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('shows the revoke step only after a nonzero insufficient allowance is confirmed', async () => {
    const { pendingAllowance } = await beginDirectUSDTWithPendingAllowance();
    const revokeStep = expect.objectContaining({
      steps: expect.arrayContaining([
        expect.objectContaining({ id: 'resetApproval' }),
      ]),
    });
    expect(mockStakeTaskProgress).not.toHaveBeenCalledWith(revokeStep);
    await act(async () => pendingAllowance.resolve({ allowanceParsed: '1' }));
    await waitFor(() => expect(mockDialog).toHaveBeenCalledTimes(1));
    expect(mockStakeTaskProgress).toHaveBeenLastCalledWith(revokeStep);
    expect(mockNavigate).not.toHaveBeenCalled();
    await act(async () =>
      mockDialog.mock.calls[0][0].onConfirm({ close: async () => undefined }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockNavigate.mock.calls[0][0].approvesInfo[0].amount).toBe('0');
  });

  it('does not show a revoke step or send when the USDT allowance check fails', async () => {
    const { screen, pendingAllowance } =
      await beginDirectUSDTWithPendingAllowance();
    const revokeStep = expect.objectContaining({
      steps: expect.arrayContaining([
        expect.objectContaining({ id: 'resetApproval' }),
      ]),
    });
    await act(async () =>
      pendingAllowance.reject(new OneKeyLocalError('Allowance unavailable')),
    );
    await screen.findByRole('button', { name: 'earn.approve_deposit' });
    expect(mockStakeTaskProgress).not.toHaveBeenCalledWith(revokeStep);
    expect(mockDialog).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it.each([
    { platform: 'web', label: 'earn.approve_deposit' },
    { platform: 'native', label: 'earn.approve_deposit' },
  ] as const)(
    'does not start a new approval while the reset transaction is pending on $platform',
    async ({ platform, label }) => {
      platformEnv.isNative = platform === 'native';
      const pending = deferred<EOnChainHistoryTxStatus | undefined>();
      mockWaitStatus.mockReturnValue(pending.promise);
      const screen = await beginReset();
      await submitConfirmation(0, 'reset-tx');
      expect(mockWaitStatus).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      // Both designs name the whole task on its button (EARN-08)
      expect(
        screen.getByRole('button', { name: label }).hasAttribute('disabled'),
      ).toBe(true);
      await act(async () => pending.resolve(undefined));
      const retry = await screen.findByRole('button', {
        name: 'global.retry',
      });
      expect(retry.hasAttribute('disabled')).toBe(false);
      expect(mockNavigate).toHaveBeenCalledTimes(1);
    },
  );

  it('only starts the new approval after confirmation and a zero allowance', async () => {
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(pending.promise);
    await beginReset();
    await submitConfirmation(0, 'reset-tx');
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    await act(async () => pending.resolve(EOnChainHistoryTxStatus.Success));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    expect(mockNavigate.mock.calls[1][0].approvesInfo[0].amount).toBe('2');
  });

  it('keeps waiting when the confirmed reset has not yet produced a zero allowance', async () => {
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(pending.promise);
    await beginReset();
    await submitConfirmation(0, 'reset-tx');
    jest.useFakeTimers();
    try {
      await act(async () => pending.resolve(EOnChainHistoryTxStatus.Success));
      await act(async () => jest.advanceTimersByTimeAsync(2100));
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
      await act(async () => jest.advanceTimersByTimeAsync(2100));
      expect(mockNavigate).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('rechecks the action guard before starting the new approval', async () => {
    let allowed = true;
    const verify = jest.fn(async () => allowed);
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(pending.promise);
    await beginReset({
      actionGuard: {
        loading: false,
        blocked: false,
        verifyBeforeAction: verify,
      },
    });
    await submitConfirmation(0, 'reset-tx');
    const callsBeforeReceipt = verify.mock.calls.length;
    allowed = false;
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    await act(async () => pending.resolve(EOnChainHistoryTxStatus.Success));
    await waitFor(() =>
      expect(verify.mock.calls.length).toBeGreaterThan(callsBeforeReceipt),
    );
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('does not start another approval if the form becomes disabled', async () => {
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(pending.promise);
    const screen = await beginReset();
    await submitConfirmation(0, 'reset-tx');
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    screen.rerender(<StakeTaskHarness {...props} isDisabled />);
    await act(async () => pending.resolve(EOnChainHistoryTxStatus.Success));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('keeps the input and button text visible during a silent balance refresh', async () => {
    const screen = render(<StakeTaskHarness {...props} />);
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const button = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));

    screen.rerender(<StakeTaskHarness {...props} isStakeAssetRefreshing />);
    const input = screen.getByLabelText('amount') as HTMLInputElement;
    expect(input.value).toBe('2');
    expect(input.disabled).toBe(false);
    expect(button.textContent).toBe('earn.approve_deposit');
    expect(button.getAttribute('data-loading')).toBe('false');
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(mockNavigate).not.toHaveBeenCalled();

    screen.rerender(<StakeTaskHarness {...props} />);
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
  });

  it('does not continue an approval while assets are refreshing', async () => {
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(pending.promise);
    const screen = await beginReset();
    await submitConfirmation(0, 'reset-tx');
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    screen.rerender(<StakeTaskHarness {...props} isStakeAssetRefreshing />);
    await act(async () => pending.resolve(EOnChainHistoryTxStatus.Success));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    screen.rerender(<StakeTaskHarness {...props} />);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
  });

  it('does not reopen approval if the form becomes disabled while the account is loading', async () => {
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(pending.promise);
    const screen = await beginReset();
    await submitConfirmation(0, 'reset-tx');
    const pendingAccount = deferred<{ address: string }>();
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockAccount.mockReturnValueOnce(pendingAccount.promise);
    await act(async () => pending.resolve(EOnChainHistoryTxStatus.Success));
    await waitFor(() => expect(mockAccount).toHaveBeenCalledTimes(2));
    screen.rerender(<StakeTaskHarness {...props} isDisabled />);
    await act(async () => pendingAccount.resolve({ address: '0xowner' }));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it('does not start another approval if the balance becomes insufficient', async () => {
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(pending.promise);
    const screen = await beginReset();
    await submitConfirmation(0, 'reset-tx');
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    screen.rerender(<StakeTaskHarness {...props} balance="1" />);
    await act(async () => pending.resolve(EOnChainHistoryTxStatus.Success));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it.each([EOnChainHistoryTxStatus.Failed, undefined])(
    'does not continue when the reset transaction status is %s',
    async (status) => {
      mockWaitStatus.mockResolvedValue(status);
      const screen = await beginReset();
      await submitConfirmation(0, 'reset-tx');
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(mockToast).toHaveBeenCalledTimes(1));
      expect(mockWaitStatus).toHaveBeenCalledWith(
        expect.objectContaining({ txid: 'reset-tx' }),
      );
      expect(mockBuildStake).not.toHaveBeenCalled();
      if (status === undefined) {
        const retry = await screen.findByRole('button', {
          name: 'global.retry',
        });
        const queriesBeforeRetry = mockWaitStatus.mock.calls.length;
        fireEvent.click(retry);
        await waitFor(() =>
          expect(mockWaitStatus.mock.calls.length).toBeGreaterThan(
            queriesBeforeRetry,
          ),
        );
        await waitFor(() => expect(retry.hasAttribute('disabled')).toBe(false));
        for (const [query] of mockWaitStatus.mock.calls) {
          expect(query).toEqual(expect.objectContaining({ txid: 'reset-tx' }));
        }
        expect(mockNavigate).toHaveBeenCalledTimes(1);
        expect(mockBuildStake).not.toHaveBeenCalled();
      }
    },
  );

  it('ends a reset reported sent with no transaction id, and leaves it to be tried again', async () => {
    const screen = await beginReset();
    await act(async () => {
      const confirmation = mockNavigate.mock.calls[0][0];
      await confirmation.onBeforeSend?.();
      confirmation.onSuccess([]);
    });
    expect(mockWaitStatus).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    const approve = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
    expect(screen.queryByRole('button', { name: 'global.pending' })).toBeNull();
  });

  it('locks the amount during confirmation and stops when the account changes', async () => {
    const pending = deferred<EOnChainHistoryTxStatus | undefined>();
    mockWaitStatus.mockReturnValue(pending.promise);
    const screen = await beginReset();
    await submitConfirmation(0, 'reset-tx');
    expect(screen.getByLabelText('amount').hasAttribute('disabled')).toBe(true);
    screen.rerender(<StakeTaskHarness {...props} accountId="other" />);
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    await act(async () => pending.resolve(EOnChainHistoryTxStatus.Success));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });

  it.each(['abandoned', 'committed'] as const)(
    'handles a %s account change while the reset transaction is pending',
    async (change) => {
      const receipt = deferred<EOnChainHistoryTxStatus | undefined>();
      mockWaitStatus.mockReturnValue(receipt.promise);
      const onSuspended = jest.fn();
      const screen = render(
        <ConcurrentStakeHarness onSuspended={onSuspended} />,
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      const approve = await screen.findByRole('button', {
        name: 'earn.approve_deposit',
      });
      await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
      fireEvent.click(approve);
      await waitFor(() => expect(mockDialog).toHaveBeenCalledTimes(1));
      await act(async () =>
        mockDialog.mock.calls[0][0].onConfirm({ close: async () => undefined }),
      );
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
      await submitConfirmation(0, 'reset-tx');
      await waitFor(() => expect(mockWaitStatus).toHaveBeenCalled());

      fireEvent.click(screen.getByText('Suspend other account'));
      expect(onSuspended).toHaveBeenCalled();
      expect(screen.queryByText('Loading account')).toBeNull();
      expect(screen.getByTestId('committed-account').textContent).toBe(
        'account',
      );
      if (change === 'abandoned') {
        fireEvent.click(screen.getByText('Restore account'));
        expect(screen.getByTestId('committed-account').textContent).toBe(
          'account',
        );
      } else {
        fireEvent.click(screen.getByText('Commit other account'));
        expect(screen.getByTestId('committed-account').textContent).toBe(
          'other',
        );
      }

      mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
      await act(async () => receipt.resolve(EOnChainHistoryTxStatus.Success));
      if (change === 'abandoned') {
        await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
        expect(mockNavigate.mock.calls[1][0].approvesInfo[0].amount).toBe('2');
      } else {
        expect(mockNavigate).toHaveBeenCalledTimes(1);
      }
    },
  );

  // QA 050: the button went grey under a spinner and back with every digit.
  // It keeps its look now; what STK-07 holds is the send
  it('sends nothing from the keystroke until the new amount is checked, the button keeping its look (STK-07)', async () => {
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const onConfirmSpy = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        currentAllowance="5"
        onConfirmSpy={onConfirmSpy}
      />,
    );
    const input = screen.getByLabelText('amount');
    fireEvent.change(input, { target: { value: '2' } });
    const deposit = await screen.findByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(deposit.hasAttribute('disabled')).toBe(false));
    expect(mockCheck).toHaveBeenCalledTimes(1);

    const check = deferred<unknown>();
    mockCheck.mockReturnValueOnce(check.promise);
    fireEvent.change(input, { target: { value: '3' } });
    // Before the debounced check starts, and while it runs: the look it had,
    // and a press that waits
    expect(mockCheck).toHaveBeenCalledTimes(1);
    expect(deposit.hasAttribute('disabled')).toBe(false);
    fireEvent.click(deposit);
    expect(onConfirmSpy).not.toHaveBeenCalled();
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    expect(onConfirmSpy).not.toHaveBeenCalled();
    await act(async () =>
      check.resolve({ code: 0, message: '', data: { alerts: [] } }),
    );
    // The check passed for the amount pressed on: the press goes, once
    await waitFor(() => expect(onConfirmSpy).toHaveBeenCalledTimes(1));
    expect(onConfirmSpy.mock.calls[0][0].amount).toBe('3');
  });

  it('lets a waiting press go when the new amount fails its check (STK-07)', async () => {
    mockAllowanceState.value = '5';
    mockAllowance.mockResolvedValue({ allowanceParsed: '5' });
    const onConfirmSpy = jest.fn();
    const screen = render(
      <StakeTaskHarness
        {...props}
        currentAllowance="5"
        onConfirmSpy={onConfirmSpy}
      />,
    );
    const input = screen.getByLabelText('amount');
    fireEvent.change(input, { target: { value: '2' } });
    const deposit = await screen.findByRole('button', { name: 'earn.deposit' });
    await waitFor(() => expect(deposit.hasAttribute('disabled')).toBe(false));

    const check = deferred<unknown>();
    mockCheck.mockReturnValueOnce(check.promise);
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.click(deposit);
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(2));
    await act(async () =>
      check.resolve({ code: 1, message: 'Too much', data: { alerts: [] } }),
    );
    await waitFor(() => expect(deposit.hasAttribute('disabled')).toBe(true));
    expect(onConfirmSpy).not.toHaveBeenCalled();
  });

  it('leaves an amount unchecked, with a message, when its check cannot run (STK-07)', async () => {
    mockCheck.mockRejectedValueOnce(new OneKeyLocalError('network failure'));
    const nativeToken = {
      ...token,
      symbol: 'ETH',
      name: 'ETH',
      address: '',
      isNative: true,
      decimals: 18,
    };
    const wrappedToken = {
      ...token,
      symbol: 'WETH',
      name: 'WETH',
      address: EthereumWETH,
      decimals: 18,
    };
    const screen = render(
      <UniversalStake
        {...props}
        tokenSymbol="ETH"
        tokenInfo={{
          token: nativeToken,
          balanceParsed: '5',
          price: '1',
          accountId: 'account',
          networkId: 'evm--1',
          provider: 'etherfi',
          vault: '0xvault',
        }}
        approveType={undefined}
        approveTarget={{ ...props.approveTarget, token: nativeToken }}
        postWrapApproveTarget={{
          spenderAddress: '0x1111111111111111111111111111111111111111',
          token: wrappedToken,
        }}
        stakeType="wrap"
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const wrap = await screen.findByRole('button', {
      name: 'Limit.native_token_no_sell_wrap',
    });
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('global.an_error_occurred')).toBeTruthy();
    expect(wrap.hasAttribute('disabled')).toBe(true);
  });

  it('asks no fee for an amount the form will not send (WAYS-06)', async () => {
    mockAllowanceState.value = '10';
    mockAllowance.mockResolvedValue({ allowanceParsed: '10' });
    mockEstimate.mockResolvedValue({ feeFiatValue: '1' });
    const screen = render(
      <StakeTaskHarness {...props} currentAllowance="10" />,
    );
    const input = screen.getByLabelText('amount');
    // Over the balance of 5
    fireEvent.change(input, { target: { value: '6' } });
    await waitFor(() => expect(mockCheck).toHaveBeenCalledTimes(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(mockEstimate).not.toHaveBeenCalled();
    expect(screen.queryByTestId('estimated-fee')).toBeNull();

    fireEvent.change(input, { target: { value: '2' } });
    await waitFor(() => expect(mockEstimate).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('estimated-fee')).toBeTruthy();
  });

  // QA 054: landed from another protocol's form in the Earn window, the box
  // dimmed and lost its chips a second time while its own asset was read
  describe('the amount box after a switch of protocol', () => {
    afterEach(() => {
      mockAmountBoxCarry.current = null;
      jest.useRealTimers();
    });

    it('looks in use, with the balance it had, for the moment its asset is read', () => {
      jest.useFakeTimers();
      mockAmountBoxCarry.current = {
        box: {
          current: { title: 'Deposit', tokenSymbol: 'USDT', balance: '5' },
        },
        keepsToken: true,
      };
      const screen = render(
        <UniversalStake {...props} isDisabled balanceLoading />,
      );
      const input = () => screen.getByLabelText('amount') as HTMLInputElement;
      expect(input().disabled).toBe(true);
      expect(input().dataset.holdsLook).toBe('true');
      expect(input().dataset.balance).toBe('5');

      // A box still waiting after that takes its disabled look
      act(() => {
        jest.advanceTimersByTime(3000);
      });
      expect(input().disabled).toBe(true);
      expect(input().dataset.holdsLook).toBeUndefined();
      expect(input().dataset.balance).toBe('loading');
    });

    it('waits for its own balance when it pays with another token', () => {
      jest.useFakeTimers();
      mockAmountBoxCarry.current = {
        box: {
          current: { title: 'Deposit', tokenSymbol: 'USDC', balance: '9' },
        },
        keepsToken: false,
      };
      const screen = render(
        <UniversalStake {...props} isDisabled balanceLoading />,
      );
      const input = screen.getByLabelText('amount') as HTMLInputElement;
      expect(input.dataset.holdsLook).toBe('true');
      expect(input.dataset.balance).toBe('loading');
    });

    it('takes its disabled look at once with no box kept: a first open', () => {
      const screen = render(
        <UniversalStake {...props} isDisabled balanceLoading />,
      );
      const input = screen.getByLabelText('amount') as HTMLInputElement;
      expect(input.disabled).toBe(true);
      expect(input.dataset.holdsLook).toBeUndefined();
    });
  });

  it('names the deposit on its button while the asset loads (VAULT-12)', () => {
    const screen = render(<UniversalStake {...props} isStakeAssetLoading />);
    expect(screen.getByRole('button', { name: 'earn.deposit' })).toBeTruthy();
  });

  it('pins the fee row to the foot of the Earn window (GLOBAL-03)', async () => {
    mockAllowanceState.value = '10';
    mockAllowance.mockResolvedValue({ allowanceParsed: '10' });
    mockEstimate.mockResolvedValue({ feeFiatValue: '1' });
    const feeFollowsBeforeFooter = async (isCompact: boolean) => {
      const screen = render(
        <EarnFormCompactContext.Provider value={isCompact}>
          <StakeTaskHarness
            {...props}
            currentAllowance="10"
            isInModalContext
            beforeFooter={<div data-testid="before-footer" />}
          />
        </EarnFormCompactContext.Provider>,
      );
      fireEvent.change(screen.getByLabelText('amount'), {
        target: { value: '2' },
      });
      await screen.findByTestId('estimated-fee');
      // Both, in document order
      const order = Array.from(
        screen.container.querySelectorAll(
          '[data-testid="before-footer"], [data-testid="estimated-fee"]',
        ),
        (node) => node.getAttribute('data-testid'),
      );
      screen.unmount();
      return order.indexOf('estimated-fee') > order.indexOf('before-footer');
    };
    // The Earn window: under the form, over the ways and the button
    expect(await feeFollowsBeforeFooter(true)).toBe(true);
    // Elsewhere it stays among the form's figures
    expect(await feeFollowsBeforeFooter(false)).toBe(false);
  });

  it('runs the way picked from the button while the fee cannot be paid (WAYS-01)', () => {
    mockFeeShortfall.isFeeShort = true;
    Object.assign(mockWaysState, {
      visible: true,
      active: true,
      button: { label: 'Bridge' },
    });
    try {
      const screen = render(
        <UniversalStake {...props} currentAllowance="10" />,
      );
      expect(screen.getByTestId('earn-ways-row')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Bridge' }));
      expect(mockWaysState.run).toHaveBeenCalledTimes(1);

      // No way to run: the button stays off, as the fee cannot be paid
      mockWaysState.active = false;
      screen.rerender(<UniversalStake {...props} currentAllowance="10" />);
      const deposit = screen.getByRole('button', { name: 'earn.deposit' });
      expect(deposit.hasAttribute('disabled')).toBe(true);
    } finally {
      mockFeeShortfall.isFeeShort = false;
      Object.assign(mockWaysState, {
        visible: false,
        active: false,
        button: undefined,
      });
    }
  });

  it.each([
    { where: 'the window', isInModalContext: true },
    { where: 'the details page', isInModalContext: false },
  ])(
    'gives Receive a second button beside Buy in $where (12-10, OK-68939)',
    ({ isInModalContext }) => {
      const runWay = jest.fn(async (_key: string) => undefined);
      mockWaysState.run.mockClear();
      Object.assign(mockWaysState, {
        visible: true,
        active: true,
        purpose: 'balance',
        button: { label: 'Buy USDT' },
        secondary: { key: 'receive', label: 'Receive USDT' },
        runWay,
      });
      const draw = () => (
        <UniversalStake
          {...props}
          currentAllowance="10"
          isInModalContext={isInModalContext}
        />
      );
      try {
        const screen = render(draw());
        // Both footers pair Buy and Receive
        expect(mockWaysParams.pairOutsideWays).toBe(true);
        fireEvent.click(screen.getByRole('button', { name: 'Receive USDT' }));
        expect(runWay).toHaveBeenCalledWith('receive');
        expect(mockWaysState.run).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Buy USDT' }));
        expect(mockWaysState.run).toHaveBeenCalledTimes(1);
        // No second way: one button
        mockWaysState.secondary = undefined;
        screen.rerender(draw());
        expect(
          screen.queryByRole('button', { name: 'Receive USDT' }),
        ).toBeNull();
      } finally {
        mockWaysState.run.mockClear();
        Object.assign(mockWaysState, {
          visible: false,
          active: false,
          purpose: 'fee',
          button: undefined,
          secondary: undefined,
          runWay: undefined,
        });
      }
    },
  );

  // The phone design gets the same row (P499, P483) once its panel phase is
  // active; while the phase is off, native keeps TradeOrBuy instead
  it.each([
    { isPhoneSheet: true, showsWays: true },
    { isPhoneSheet: false, showsWays: false },
  ])(
    'runs the ways on native only when the phone panel phase is on: $isPhoneSheet',
    ({ isPhoneSheet, showsWays }) => {
      const initialNative = platformEnv.isNative;
      platformEnv.isNative = true;
      mockEarnPhoneSheet = isPhoneSheet;
      mockFeeShortfall.isFeeShort = true;
      mockWaysState.run.mockClear();
      Object.assign(mockWaysState, {
        visible: true,
        active: true,
        button: { label: 'Bridge' },
      });
      try {
        const screen = render(
          <UniversalStake {...props} currentAllowance="10" />,
        );
        expect(Boolean(screen.queryByTestId('earn-ways-row'))).toBe(showsWays);
        if (showsWays) {
          fireEvent.click(screen.getByRole('button', { name: 'Bridge' }));
          expect(mockWaysState.run).toHaveBeenCalledTimes(1);
        } else {
          expect(screen.queryByRole('button', { name: 'Bridge' })).toBeNull();
        }
      } finally {
        platformEnv.isNative = initialNative;
        mockEarnPhoneSheet = false;
        mockFeeShortfall.isFeeShort = false;
        mockWaysState.run.mockClear();
        Object.assign(mockWaysState, {
          visible: false,
          active: false,
          button: undefined,
        });
      }
    },
  );

  // OK-70031: up from the start, the keypad would hold the steps and the
  // button under it
  it('opens with the in-app keypad down, over the button only for the amount', () => {
    const initialNative = platformEnv.isNative;
    platformEnv.isNative = true;
    try {
      const screen = render(
        <UniversalStake {...props} currentAllowance="10" isInModalContext />,
      );
      const amount = screen.getByLabelText('amount');
      const cover = screen.getByTestId('keypad-cover');
      expect(amount.dataset.inAppKeypad).toBe('true');
      expect(cover.dataset.raised).toBe('false');
      fireEvent.focus(amount);
      expect(cover.dataset.raised).toBe('true');
      // An amount leaves the button where it was, under the keypad
      const button = within(cover).getByRole('button');
      fireEvent.change(amount, { target: { value: '1' } });
      expect(within(cover).getByRole('button')).toBe(button);
      expect(cover.dataset.raised).toBe('true');
      fireEvent.blur(amount);
      expect(cover.dataset.raised).toBe('false');
    } finally {
      platformEnv.isNative = initialNative;
    }
  });

  // P491: Details gives way to the keyboard, so the year's result stays in view
  it("folds the phone panel's Details away while the keyboard or the in-app keypad shows", () => {
    const initialNative = platformEnv.isNative;
    platformEnv.isNative = true;
    mockEarnPhoneSheet = true;
    try {
      const draw = () => (
        <EarnFormCompactContext.Provider value>
          <UniversalStake {...props} currentAllowance="10" isInModalContext />
        </EarnFormCompactContext.Provider>
      );
      const screen = render(draw());
      expect(screen.getByTestId('summary-part-result')).toBeTruthy();
      expect(screen.getByTestId('summary-part-details')).toBeTruthy();
      // OK-70031: Android reports no keyboard for the in-app keypad
      const amount = screen.getByLabelText('amount');
      fireEvent.focus(amount);
      expect(screen.getByTestId('summary-part-result')).toBeTruthy();
      expect(screen.queryByTestId('summary-part-details')).toBeNull();
      fireEvent.blur(amount);
      expect(screen.getByTestId('summary-part-details')).toBeTruthy();
      mockKeyboardShown = true;
      screen.rerender(draw());
      expect(screen.getByTestId('summary-part-result')).toBeTruthy();
      expect(screen.queryByTestId('summary-part-details')).toBeNull();
      // Elsewhere (the desktop design, the old phone form) it stays
      mockEarnPhoneSheet = false;
      screen.rerender(draw());
      expect(screen.getByTestId('summary-part-details')).toBeTruthy();
    } finally {
      platformEnv.isNative = initialNative;
      mockEarnPhoneSheet = false;
      mockKeyboardShown = false;
    }
  });

  it('retries a funded deposit through the page with its kept task (STK-06)', async () => {
    if (!props.tokenInfo || !props.protocolInfo)
      throw new OneKeyLocalError('Missing Spark fixture');
    const usdc = { ...token, symbol: 'USDC', name: 'USD Coin' };
    const sparkProps: ComponentProps<typeof UniversalStake> = {
      ...props,
      providerName: 'spark',
      preparationPolicy: undefined,
      currentAllowance: '0',
      tokenSymbol: 'USDC',
      tokenInfo: { ...props.tokenInfo, provider: 'spark', token: usdc },
      protocolInfo: { ...props.protocolInfo, provider: 'spark' },
      approveTarget: { ...props.approveTarget, token: usdc },
    };
    mockAllowanceState.value = '0';
    mockAllowance.mockResolvedValue({ allowanceParsed: '0' });
    mockBuildStake.mockResolvedValue({
      tx: { to: '0xvault', data: '0x' },
      orderId: 'spark-order',
    });
    const onConfirmSpy = jest.fn<void, [IEarnStakeConfirmParams]>();
    const screen = render(
      <StakeTaskHarness
        {...sparkProps}
        isFundedDeposit
        onConfirmSpy={onConfirmSpy}
      />,
    );
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const approve = await screen.findByRole('button', {
      name: 'earn.approve_deposit',
    });
    await waitFor(() => expect(approve.hasAttribute('disabled')).toBe(false));
    fireEvent.click(approve);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    mockAllowance
      .mockResolvedValueOnce({ allowanceParsed: '0' })
      .mockResolvedValue({ allowanceParsed: '2' });
    await submitConfirmation(0, 'spark-approval');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(2));
    expect(onConfirmSpy).toHaveBeenCalledTimes(1);
    expect(onConfirmSpy.mock.calls[0][0].resumeTaskState).toBeUndefined();
    await act(async () => mockNavigate.mock.calls[1][0].onCancel?.());

    const retry = await screen.findByRole('button', { name: 'global.retry' });
    await waitFor(() => expect(retry.hasAttribute('disabled')).toBe(false));
    fireEvent.click(retry);
    // Its spent confirmation released the funding: the page takes the same
    // task again through onConfirm
    await waitFor(() => expect(onConfirmSpy).toHaveBeenCalledTimes(2));
    expect(
      onConfirmSpy.mock.calls[1][0].resumeTaskState?.getTask().identity.amount,
    ).toBe('2');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(3));
    expect(
      mockNavigate.mock.calls.filter(
        ([confirmation]) => confirmation.approvesInfo,
      ),
    ).toHaveLength(1);
  });

  it('allows a status query while the action guard blocks the next transaction', async () => {
    const nativeToken = {
      ...token,
      symbol: 'ETH',
      address: '',
      isNative: true,
      decimals: 18,
    };
    const wrappedToken = {
      ...token,
      symbol: 'WETH',
      address: EthereumWETH,
      decimals: 18,
    };
    let task = createDepositTask({
      taskId: 'task',
      identity: {
        accountId: 'account',
        accountAddress: '0xowner',
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xvault',
        inputTokenAddress: '',
        depositTokenAddress: EthereumWETH,
        amount: '2',
        spenderAddress: '0x1111111111111111111111111111111111111111',
      },
      steps: [
        { id: 'wrap', kind: 'wrap' },
        { id: 'deposit', kind: 'deposit' },
      ],
    });
    const event = { taskId: 'task', stepId: 'wrap', attemptId: 'attempt' };
    task = reduceDepositTask(task, { ...event, type: 'start' });
    task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
    task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
    task = reduceDepositTask(task, { ...event, type: 'submitted', txid: 'tx' });
    task = reduceDepositTask(task, { ...event, type: 'cancel' });
    let notify: ((next: typeof task) => void) | undefined;
    const run = jest.fn().mockResolvedValue(undefined);
    const retryStatus = jest.fn(async () => {
      task = reduceDepositTask(task, { ...event, type: 'retryStatus' });
      task = reduceDepositTask(task, { ...event, type: 'confirmed' });
      task = reduceDepositTask(task, { ...event, type: 'verified' });
      notify?.(task);
    });
    const handle: IDepositTaskHandle = {
      getTask: () => task,
      run,
      retry: jest.fn(),
      retryStatus,
      cancel: jest.fn(),
      dispose: jest.fn(),
    };
    const onConfirm = jest.fn(async (params: IEarnStakeConfirmParams) => {
      notify = params.onDepositTaskChange;
      params.onDepositTaskReady?.(handle);
      notify?.(task);
      return false;
    });
    const verify = jest.fn().mockResolvedValue(true);
    const guardAction = jest.fn();
    const form = (blocked: boolean, unavailable = false) => (
      <UniversalStake
        {...props}
        tokenSymbol="ETH"
        tokenInfo={{
          token: nativeToken,
          balanceParsed: '5',
          price: '1',
          accountId: 'account',
          networkId: 'evm--1',
          provider: 'etherfi',
          vault: '0xvault',
        }}
        approveType={undefined}
        approveTarget={{ ...props.approveTarget, token: nativeToken }}
        postWrapApproveTarget={{
          spenderAddress: '0x1111111111111111111111111111111111111111',
          token: wrappedToken,
        }}
        stakeType="wrap"
        onConfirm={onConfirm}
        footerActionOverride={
          unavailable
            ? {
                text: 'Unavailable',
                disabled: true,
                onPress: guardAction,
                allowStatusQuery: true,
              }
            : undefined
        }
        actionGuard={{
          loading: false,
          blocked,
          verifyBeforeAction: verify,
          ...(blocked
            ? { action: { text: 'revoke', onPress: guardAction } }
            : {}),
        }}
      />
    );
    const screen = render(form(false));
    fireEvent.change(screen.getByLabelText('amount'), {
      target: { value: '2' },
    });
    const start = await screen.findByRole('button', {
      name: 'Limit.native_token_no_sell_wrap',
    });
    await waitFor(() => expect(mockCheck).toHaveBeenCalled());
    await waitFor(() => expect(start.hasAttribute('disabled')).toBe(false));
    fireEvent.click(start);
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    verify.mockClear();
    screen.rerender(form(true, true));

    const query = await screen.findByRole('button', { name: 'global.retry' });
    fireEvent.click(query);
    await waitFor(() => expect(retryStatus).toHaveBeenCalledTimes(1));
    expect(verify).not.toHaveBeenCalled();
    expect(guardAction).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(
      (await screen.findByRole('button', { name: 'Unavailable' })).hasAttribute(
        'disabled',
      ),
    ).toBe(true);
    screen.rerender(form(true));
    expect(await screen.findByRole('button', { name: 'revoke' })).toBeTruthy();

    verify.mockResolvedValue(false);
    screen.rerender(form(false));
    fireEvent.click(
      await screen.findByRole('button', { name: 'global.continue' }),
    );
    await waitFor(() => expect(verify).toHaveBeenCalledTimes(1));
    expect(run).not.toHaveBeenCalled();
  });

  // A wrap closed with nothing sent frees the form; one with a hash and no
  // result yet is kept, and the next press asks about that hash
  it.each([
    ['etherfi', true],
    ['etherfi', false],
    ['native', true],
    ['native', false],
  ])(
    'keeps an uncertain %s wrap only when it has a transaction id, and retries its status: %s',
    async (providerName, hasTxid) => {
      const nativeToken = {
        ...token,
        symbol: 'ETH',
        name: 'ETH',
        address: '',
        isNative: true,
        decimals: 18,
      };
      const wrappedToken = {
        ...token,
        symbol: 'WETH',
        name: 'WETH',
        address: EthereumWETH,
        decimals: 18,
      };
      let task = createDepositTask({
        taskId: 'task',
        identity: {
          accountId: 'account',
          accountAddress: '0xowner',
          networkId: 'evm--1',
          provider: providerName,
          vault: '0xvault',
          inputTokenAddress: '',
          depositTokenAddress: EthereumWETH,
          amount: '2',
          spenderAddress: '0x1111111111111111111111111111111111111111',
        },
        steps: [
          { id: 'wrap', kind: 'wrap' },
          { id: 'deposit', kind: 'deposit' },
        ],
      });
      const event = { taskId: 'task', stepId: 'wrap', attemptId: 'attempt' };
      task = reduceDepositTask(task, { ...event, type: 'start' });
      task = reduceDepositTask(task, { ...event, type: 'confirmationOpened' });
      task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
      if (hasTxid)
        task = reduceDepositTask(task, {
          ...event,
          type: 'submitted',
          txid: 'wrap-tx',
        });
      task = reduceDepositTask(task, { ...event, type: 'cancel' });
      const retryStatus = jest.fn().mockResolvedValue(undefined);
      const handle: IDepositTaskHandle = {
        getTask: () => task,
        run: jest.fn(),
        retry: jest.fn(),
        retryStatus,
        cancel: jest.fn(),
        dispose: jest.fn(),
      };
      const onConfirm = jest.fn(
        async ({
          onDepositTaskReady,
          onDepositTaskChange,
        }: IEarnStakeConfirmParams) => {
          onDepositTaskReady?.(handle);
          onDepositTaskChange?.(task);
          return false;
        },
      );
      const screen = render(
        <UniversalStake
          {...props}
          providerName={providerName}
          preparationPolicy={
            providerName === 'etherfi'
              ? 'confirm-setup-before-deposit'
              : undefined
          }
          balance="5"
          tokenSymbol="ETH"
          tokenInfo={{
            token: nativeToken,
            balanceParsed: '5',
            price: '1',
            accountId: 'account',
            networkId: 'evm--1',
            provider: providerName,
            vault: '0xvault',
          }}
          approveType={undefined}
          approveTarget={{ ...props.approveTarget, token: nativeToken }}
          postWrapApproveTarget={{
            spenderAddress: '0x1111111111111111111111111111111111111111',
            token: wrappedToken,
          }}
          stakeType="wrap"
          onConfirm={onConfirm}
        />,
      );
      const input = screen.getByLabelText('amount');
      fireEvent.change(input, { target: { value: '2' } });
      const button = await screen.findByRole('button', {
        name: 'Limit.native_token_no_sell_wrap',
      });
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      fireEvent.click(button);
      await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
      if (!hasTxid) {
        const wrap = await screen.findByRole('button', {
          name: 'Limit.native_token_no_sell_wrap',
        });
        await waitFor(() => expect(wrap.hasAttribute('disabled')).toBe(false));
        expect((input as HTMLInputElement).value).toBe('2');
        expect(input.hasAttribute('disabled')).toBe(false);
        expect(handle.dispose).toHaveBeenCalledTimes(1);
        expect(retryStatus).not.toHaveBeenCalled();
        return;
      }
      const taskButton = await screen.findByRole('button', {
        name: 'global.retry',
      });
      expect((input as HTMLInputElement).value).toBe('2');
      expect(input.hasAttribute('disabled')).toBe(true);
      expect(taskButton.hasAttribute('disabled')).toBe(false);
      fireEvent.click(taskButton);
      expect(retryStatus).toHaveBeenCalledTimes(1);
      expect(onConfirm).toHaveBeenCalledTimes(1);
      await act(async () => {
        task = reduceDepositTask(task, { ...event, type: 'retryStatus' });
        task = reduceDepositTask(task, { ...event, type: 'confirmed' });
        task = reduceDepositTask(task, { ...event, type: 'verified' });
        const depositEvent = {
          taskId: 'task',
          stepId: 'deposit',
          attemptId: 'deposit-attempt',
        };
        task = reduceDepositTask(task, { ...depositEvent, type: 'start' });
        task = reduceDepositTask(task, {
          ...depositEvent,
          type: 'confirmationOpened',
        });
        task = reduceDepositTask(task, {
          ...depositEvent,
          type: 'sendStarted',
        });
        task = reduceDepositTask(task, {
          ...depositEvent,
          type: 'submitted',
          txid: 'deposit-tx',
        });
        task = reduceDepositTask(task, { ...depositEvent, type: 'handoff' });
        task = {
          ...task,
          recording: { txid: 'deposit-tx', status: 'succeeded' },
        };
        onConfirm.mock.calls[0][0].onDepositTaskChange?.(task);
        await onConfirm.mock.calls[0][0].onDepositTaskSettled?.(
          'task',
          'deposit-tx',
        );
      });
      await waitFor(() => expect((input as HTMLInputElement).value).toBe(''));
      expect(input.hasAttribute('disabled')).toBe(false);
      expect(handle.dispose).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ['EtherFi submitted', 'etherfi', ['submitted'] as const, '2', 1, false],
    // Closed after its send started, with nothing sent: no toast
    [
      'EtherFi closed after its send started',
      'etherfi',
      ['closed'] as const,
      '2',
      0,
      false,
    ],
    [
      'EtherFi failed',
      'etherfi',
      ['submitted', 'failed'] as const,
      '2',
      0,
      false,
    ],
    ['EtherFi not submitted', 'etherfi', [] as const, '2', 0, false],
    [
      'EtherFi cancelled after wrap',
      'etherfi',
      ['submitted'] as const,
      '',
      1,
      true,
    ],
    ['Native submitted', 'native', ['submitted'] as const, '2', 1, false],
    [
      'Native closed after its send started',
      'native',
      ['closed'] as const,
      '2',
      0,
      false,
    ],
    [
      'Native failed',
      'native',
      ['submitted', 'failed'] as const,
      '2',
      0,
      false,
    ],
    ['Native not submitted', 'native', [] as const, '2', 0, false],
  ])(
    'handles the interrupted wrap amount when the state is %s',
    async (
      _label,
      providerName,
      states,
      expectedAmount,
      expectedToastCount,
      cancelledAfterWrap,
    ) => {
      const nativeToken = {
        ...token,
        symbol: 'ETH',
        name: 'ETH',
        address: '',
        isNative: true,
        decimals: 18,
      };
      const wrappedToken = {
        ...token,
        symbol: 'WETH',
        name: 'WETH',
        address: EthereumWETH,
        decimals: 18,
      };
      const onConfirm = jest.fn(async (params: IEarnStakeConfirmParams) => {
        expect(params.taskMode).toBe('deposit');
        expect(params.onDepositTaskReady).toEqual(expect.any(Function));
        expect(params.onDepositTaskChange).toEqual(expect.any(Function));
        if (providerName === 'native') {
          expect(params.prepareWrappedDeposit).toBeUndefined();
        } else {
          expect(params.prepareWrappedDeposit).toEqual(expect.any(Function));
        }
        if (states.length) {
          let task = createDepositTask({
            taskId: 'task',
            identity: {
              accountId: 'account',
              accountAddress: '0xowner',
              networkId: 'evm--1',
              provider: providerName,
              vault: '0xvault',
              inputTokenAddress: '',
              depositTokenAddress: EthereumWETH,
              amount: '2',
              spenderAddress: '0x1111111111111111111111111111111111111111',
            },
            steps: [
              { id: 'wrap', kind: 'wrap' },
              { id: 'approve', kind: 'approve' },
              { id: 'deposit', kind: 'deposit' },
            ],
          });
          const event = {
            taskId: 'task',
            stepId: 'wrap',
            attemptId: 'attempt',
          };
          task = reduceDepositTask(task, { ...event, type: 'start' });
          task = reduceDepositTask(task, {
            ...event,
            type: 'confirmationOpened',
          });
          task = reduceDepositTask(task, { ...event, type: 'sendStarted' });
          if (states[0] === 'submitted') {
            task = reduceDepositTask(task, {
              ...event,
              type: 'submitted',
              txid: 'wrap-tx',
            });
            if (states[1] === 'failed') {
              task = reduceDepositTask(task, { ...event, type: 'chainFailed' });
            } else {
              task = reduceDepositTask(task, { ...event, type: 'confirmed' });
              task = reduceDepositTask(task, { ...event, type: 'verified' });
            }
          } else {
            task = reduceDepositTask(task, { ...event, type: 'cancel' });
          }
          if (cancelledAfterWrap) {
            const approvalEvent = {
              taskId: 'task',
              stepId: 'approve',
              attemptId: 'approval-attempt',
            };
            task = reduceDepositTask(task, { ...approvalEvent, type: 'start' });
            task = reduceDepositTask(task, {
              ...approvalEvent,
              type: 'cancel',
            });
          }
          const handle: IDepositTaskHandle = {
            getTask: () => task,
            run: jest.fn(),
            retry: jest.fn(),
            retryStatus: jest.fn(),
            cancel: jest.fn(),
            dispose: jest.fn(),
            wasCancelled: () => Boolean(cancelledAfterWrap),
          };
          params.onDepositTaskReady?.(handle);
          params.onDepositTaskChange?.(task);
          expect(params.onWrapStateChange).toBeUndefined();
          expect(params.onStepChange).toBeUndefined();
        }
        return false;
      });
      const screen = render(
        <UniversalStake
          {...props}
          providerName={providerName}
          preparationPolicy={
            providerName === 'etherfi'
              ? 'confirm-setup-before-deposit'
              : undefined
          }
          balance="5"
          tokenSymbol="ETH"
          tokenInfo={{
            token: nativeToken,
            balanceParsed: '5',
            price: '1',
            accountId: 'account',
            networkId: 'evm--1',
            provider: providerName,
            vault: '0xvault',
          }}
          approveType={undefined}
          approveTarget={{ ...props.approveTarget, token: nativeToken }}
          postWrapApproveTarget={{
            spenderAddress: '0x1111111111111111111111111111111111111111',
            token: wrappedToken,
          }}
          stakeType="wrap"
          onConfirm={onConfirm}
        />,
      );
      const input = screen.getByLabelText('amount');
      fireEvent.change(input, { target: { value: '2' } });
      const button = await screen.findByRole('button', {
        name: 'Limit.native_token_no_sell_wrap',
      });
      await waitFor(() => expect(mockCheck).toHaveBeenCalled(), {
        timeout: 5000,
      });
      await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
      fireEvent.click(button);
      await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect((input as HTMLInputElement).value).toBe(expectedAmount),
      );
      expect(mockToast).toHaveBeenCalledTimes(expectedToastCount);
    },
  );
});
