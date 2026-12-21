/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockGetEarnAssetsList = jest.fn<Promise<unknown>, unknown[]>();
const mockProxyRpc = jest.fn<Promise<unknown[]>, [unknown]>();
const mockCheckAmount = jest.fn<Promise<unknown>, [unknown]>();
const mockEnsureRiskAccepted = jest.fn(async () => true);
const mockBorrowCheckAmount = jest.fn<Promise<unknown>, [unknown]>();
const mockToastError = jest.fn<void, [unknown]>();
const mockToastMessage = jest.fn<void, [unknown]>();
const mockIntl = { formatMessage: ({ id }: { id: string }) => id };
const mockUseEarnFunding = jest.fn<unknown, [unknown]>();
const mockReconcileDestination = jest.fn<Promise<unknown>, [unknown]>();
const mockRefreshFunding = jest.fn<Promise<unknown>, [string]>();
const mockReserveFunding = jest.fn<unknown, [unknown]>();
const mockReadHeldFunding = jest.fn<Promise<unknown>, [string]>();
const mockReadSwapBalance = jest.fn<Promise<string | undefined>, [unknown]>();
let mockTrackFormLifetime = false;
const mockFormMounted = jest.fn();
const mockFormUnmounted = jest.fn();
let mockPayHasError = false;
let mockPayLoaded = true;
let mockPayCanPickOther = true;
const mockPayRefresh = jest.fn(async () => undefined);
const mockRememberPickedPayToken = jest.fn();
let mockPayExternal = false;
let mockPayOwnerMissing = false;
let mockPayToken:
  | import('@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouter.utils').IEarnRouterPayToken
  | undefined;
let mockPayHeldTokens: import('@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouter.utils').IEarnRouterPayToken[] =
  [];
let mockAvailablePayTokens: typeof mockPayHeldTokens | undefined;
const mockSwapRender = jest.fn<
  void,
  [
    {
      isDisabled?: boolean;
      isPaymentIntentCurrent?: () => boolean;
      isPaymentSelectionBlocked?: boolean;
      onOpenPayWith?: () => void;
      beforeSwap?: (amount: string, quotedAmount?: string) => Promise<boolean>;
      beforeTransfer?: (
        amount: string,
        quotedAmount?: string,
      ) => Promise<boolean>;
      onSwapped: (result: {
        amount: string;
        balance?: string;
        fundingKey: string;
        fundingTxId: string;
        funding?: { kind: 'bridge' | 'swap'; actionLabel: string };
      }) => void;
    },
  ]
>();
const mockPayOwner = {
  token: 'external-owner',
  revision: '1',
  isCurrent: () => true,
  verifyCurrent: async () => true,
  subscribe: () => () => undefined,
};
let mockFormOwnerOverride: boolean | undefined;
const mockFormOwnerCurrent = () =>
  mockFormOwnerOverride ?? mockPayOwner.isCurrent();
const mockVerifyFormOwner = async () => mockFormOwnerCurrent();
const mockResolvePaySource = jest.fn<
  Promise<{ accountId: string } | undefined>,
  [unknown]
>();
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFundingRegistry',
  () => ({
    useEarnFunding: (scope: unknown) => mockUseEarnFunding(scope),
    refreshEarnFunding: (key: string) => mockRefreshFunding(key),
    readHeldEarnFunding: (key: string) => mockReadHeldFunding(key),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnFundingContinuation',
  () => ({
    reconcileEarnFundingContinuation: (params: unknown) =>
      mockReconcileDestination(params),
    reserveEarnFundingContinuation: (params: unknown) =>
      mockReserveFunding(params),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouterSwap',
  () => ({
    readEarnSwapBalance: (params: unknown) => mockReadSwapBalance(params),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnRouterPayWith',
  () => ({
    PAY_WITH_TRIGGER_TEST_ID: 'pay-with-trigger',
    refreshPickedPayToken: jest.fn(async () => undefined),
    rememberPickedPayToken: (...args: unknown[]) => {
      mockRememberPickedPayToken(...args);
    },
    usePayTokens: () => ({
      tokens: mockAvailablePayTokens ?? (mockPayToken ? [mockPayToken] : []),
      heldTokens: mockPayHeldTokens,
      canPickOtherTokens: mockPayCanPickOther,
      defaultToken: mockPayToken,
      isLoaded: mockPayLoaded,
      hasError: mockPayHasError,
      isExternalOwner: mockPayExternal,
      owner: mockPayExternal && !mockPayOwnerMissing ? mockPayOwner : undefined,
      refresh: mockPayRefresh,
    }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnRouterOffer',
  () => ({
    useEarnRouterOffers: () => ({ offers: [] }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/EarnRouterSwapDepositForm',
  () => ({
    EarnRouterSwapDepositForm: (
      props: Parameters<typeof mockSwapRender>[0],
    ) => {
      mockSwapRender(props);
      return null;
    },
  }),
);
const mockUsdRender = jest.fn<
  void,
  [
    IUSDaiFundingChecks & {
      isDisabled: boolean;
      payToken: NonNullable<typeof mockPayToken>;
    },
  ]
>();
jest.mock('../../../usdAiFunding/USDaiUsdcDepositForm', () => ({
  USDaiUsdcDepositForm: (props: Parameters<typeof mockUsdRender>[0]) => {
    mockUsdRender(props);
    return null;
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnPayWithPickerData',
  () => ({
    readPayWithPickerAccountAddress: jest.fn(),
    readPayWithPickerNetwork: jest.fn(),
    warmPayWithPickerTokens: jest.fn(),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable',
  () => ({
    buildKeyboardPressProps: () => ({}),
  }),
);
const mockFetchTokensDetails = jest.fn<Promise<unknown>, unknown[]>();
const mockRetainedAccountAddress = jest.fn<Promise<string>, []>();
const mockRetainedStakeForm = jest.fn<void, [unknown]>();
const mockBorrowSupplyScope = jest.fn();
const mockBorrowBorrow = jest.fn();
const mockBorrowBorrowScope = jest.fn();
const mockBorrowSupply = jest.fn<
  Promise<boolean>,
  [
    Parameters<
      ReturnType<
        typeof import('@onekeyhq/kit/src/views/Borrow/hooks/useUniversalBorrowHooks').useUniversalBorrowSupply
      >
    >[0],
  ]
>();
const mockBorrowConfirm = jest.fn<
  void,
  [
    | ((
        params: import('@onekeyhq/kit/src/views/Borrow/components/ManagePosition').IManagePositionConfirmParams,
      ) => Promise<boolean>)
    | undefined,
  ]
>();
const mockBorrowHandoff = jest.fn<
  void,
  [
    {
      autoSubmitKey?: number;
      autoSubmitAmount?: string;
      initialAmount?: string;
      preserveSubmittedAmount?: boolean;
      onAmountChange?: (amount: string) => void;
      onAutoSubmit?: () => void;
      accountAddress?: string;
      isDisabled?: boolean;
      ownerCapability?: {
        isCurrent: () => boolean;
        verifyCurrent: () => Promise<boolean>;
      };
      inputTitle?: string;
      actionLabel?: string;
    },
  ]
>();
let mockBorrowContext: import('../../../hooks/useBorrowApiParams').IBorrowApiContext =
  {
    isBorrow: false,
    isEarn: true,
  };
const mockHandleStake = jest.fn<
  Promise<boolean>,
  [
    Parameters<
      ReturnType<
        typeof import('../../../hooks/useUniversalHooks').useUniversalStake
      >
    >[0],
  ]
>();
const mockRemovePermitCache = jest.fn();
const mockWaitForTxFinalStatus = jest.fn<Promise<undefined>, [unknown]>();
const mockConfirmStake = jest.fn<
  void,
  [
    import('../../../earnDepositTask/types').IEarnStakeConfirmParams,
    (
      | ((
          params: import('../../../earnDepositTask/types').IEarnStakeConfirmParams,
        ) => Promise<boolean>)
      | undefined
    ),
  ]
>();
const mockStakeApproval = jest.fn<
  {
    approve?: { approveType: string; approveTarget: string };
    error: boolean;
    retry: () => void;
  },
  [unknown]
>();
const mockStakeRender = jest.fn<
  void,
  [
    {
      balance?: string;
      isBalanceVerified?: boolean;
      tokenSymbol?: string;
      isDisabled?: boolean;
      isStakeAssetLoading?: boolean;
      isStakeAssetRefreshing?: boolean;
      autoSubmitKey?: number;
      completedFunding?: { kind: 'bridge' | 'swap'; actionLabel: string };
      isAutoSubmitCurrent?: () => boolean;
      initialAmount?: string;
      onAmountChange?: (amount: string) => void;
    },
  ]
>();
const mockGetNetworkSafe = jest.fn<
  Promise<{ logoURI?: string } | undefined>,
  [unknown]
>(async () => undefined);
const mockPushModal = jest.fn<
  void,
  [
    unknown,
    {
      screen?: string;
      params: Record<string, unknown> & {
        onSelect: (
          asset:
            | import('@onekeyhq/shared/types/staking').IEarnTokenItem
            | import('@onekeyhq/shared/src/routes').IEarnPayWithToken,
        ) => void;
      };
    },
  ]
>();

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isWeb: true },
}));
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout')
  >('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout'),
  useIsEarnDesktopDesign: () => false,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner',
  () => ({
    useVerifiedExternalWalletOwner: () => ({
      isCurrent: mockFormOwnerCurrent,
      verifyCurrent: mockVerifyFormOwner,
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: (params: unknown) => mockWaitForTxFinalStatus(params),
}));
jest.mock('@onekeyhq/components', () => {
  const { useDeferredPromise } = jest.requireActual<
    typeof import('../../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../../components/src/hooks/useDeferredPromise');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
    Toast: {
      error: (params: unknown) => mockToastError(params),
      message: (params: unknown) => mockToastMessage(params),
    },
    Dialog: { show: jest.fn() },
    Spinner: () => <div data-testid="task-loading" />,
    YStack: ({
      children,
      testID,
    }: {
      children?: import('react').ReactNode;
      testID?: string;
    }) => <div data-testid={testID}>{children}</div>,
    XStack: ({ children }: { children?: import('react').ReactNode }) => (
      <div>{children}</div>
    ),
    SizableText: ({ children }: { children?: import('react').ReactNode }) => (
      <span>{children}</span>
    ),
    Button: ({
      children,
      onPress,
      testID,
      loading,
    }: {
      children?: import('react').ReactNode;
      onPress?: () => void;
      testID?: string;
      loading?: boolean;
    }) => (
      <button
        data-testid={testID}
        data-loading={loading ? 'true' : 'false'}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Notice: ({ action }: { action?: { onPrimaryPress?: () => void } }) => (
      <button data-testid="stake-assets-retry" onClick={action?.onPrimaryPress}>
        Retry
      </button>
    ),
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => mockIntl,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: () => mockRetainedAccountAddress(),
    },
    serviceNetwork: {
      getNetworkSafe: (params: unknown) => mockGetNetworkSafe(params),
    },
    serviceDApp: { proxyRPCCall: (params: unknown) => mockProxyRpc(params) },
    serviceStaking: {
      getEarnAssetsList: (...args: unknown[]) => mockGetEarnAssetsList(...args),
      checkAmount: (args: unknown) => mockCheckAmount(args),
      getBorrowCheckAmount: (args: unknown) => mockBorrowCheckAmount(args),
      getEarnAccount: (args: unknown) => mockResolvePaySource(args),
      fetchTokenAllowance: async () => ({ allowanceParsed: '0' }),
    },
    serviceToken: {
      fetchTokensDetails: (...args: unknown[]) =>
        mockFetchTokensDetails(...args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({
    pushModal: mockPushModal,
  }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/earn/actions', () => ({
  useEarnActions: () => ({
    current: { removePermitCache: mockRemovePermitCache },
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/borrowReserve.utils',
  () => ({
    buildAaveNativeGatewayReceiveToken: jest.fn(),
    resolveBorrowTokenApproveSpenderAddress: () => '',
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/borrowNativeReserve.utils',
  () => ({
    isUnsupportedAaveNativeReserve: () => false,
    shouldUseAaveNativeGateway: () => false,
  }),
);
jest.mock('@onekeyhq/kit/src/views/Borrow/components/ManagePosition', () => ({
  ManagePosition: ({
    onConfirm,
    autoSubmitKey,
    autoSubmitAmount,
    initialAmount,
    preserveSubmittedAmount,
    onAmountChange,
    onAutoSubmit,
    accountAddress,
    isDisabled,
    ownerCapability,
    inputTitle,
    actionLabel,
  }: {
    onConfirm?: (
      params: import('@onekeyhq/kit/src/views/Borrow/components/ManagePosition').IManagePositionConfirmParams,
    ) => Promise<boolean>;
    autoSubmitKey?: number;
    autoSubmitAmount?: string;
    initialAmount?: string;
    preserveSubmittedAmount?: boolean;
    onAmountChange?: (amount: string) => void;
    onAutoSubmit?: () => void;
    accountAddress?: string;
    isDisabled?: boolean;
    ownerCapability?: {
      isCurrent: () => boolean;
      verifyCurrent: () => Promise<boolean>;
    };
    inputTitle?: string;
    actionLabel?: string;
  }) => {
    mockBorrowConfirm(onConfirm);
    mockBorrowHandoff({
      autoSubmitKey,
      autoSubmitAmount,
      initialAmount,
      preserveSubmittedAmount,
      onAmountChange,
      onAutoSubmit,
      accountAddress,
      isDisabled,
      ownerCapability,
      inputTitle,
      actionLabel,
    });
    return null;
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/ManagePosition/borrowApproval.utils',
  () => ({
    buildBorrowTokenApproveTarget: jest.fn(),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/useUniversalBorrowHooks',
  () => ({
    useUniversalBorrowBorrow: (params: unknown) => {
      mockBorrowBorrowScope(params);
      return mockBorrowBorrow;
    },
    useUniversalBorrowSupply: (params: unknown) => {
      mockBorrowSupplyScope(params);
      return mockBorrowSupply;
    },
  }),
);
jest.mock('@onekeyhq/shared/src/utils/earnUtils', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual<
      typeof import('@onekeyhq/shared/src/utils/earnUtils')
    >('@onekeyhq/shared/src/utils/earnUtils').default,
    isEtherFiProvider: ({ providerName }: { providerName: string }) =>
      providerName.toLowerCase() === 'etherfi',
    isNativeProvider: ({ providerName }: { providerName: string }) =>
      providerName.toLowerCase() === 'native',
    isPendleProvider: ({ providerName }: { providerName: string }) =>
      providerName.toLowerCase() === 'pendle',
    getEarnProviderName: ({ providerName }: { providerName: string }) =>
      providerName,
    shouldSendEarnProtocolVault: () => true,
  },
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/utils/networkUtils')
  >('@onekeyhq/shared/src/utils/networkUtils');
  return {
    __esModule: true,
    default: { ...actual.default, isBTCNetwork: () => false },
  };
});
jest.mock('../../../hooks/useBorrowApiParams', () => ({
  useBorrowApiParams: () => mockBorrowContext,
}));
jest.mock('../../../hooks/useEtherFiStakeApproval', () => ({
  useEtherFiStakeApproval: (params: unknown) => mockStakeApproval(params),
}));
jest.mock('../../../hooks/useEtherFiLegacyActionGuard', () => ({
  useEtherFiLegacyActionGuard: () => undefined,
}));
jest.mock('../../../hooks/useFitModalHeight', () => ({
  easeModalHeightChanges: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/routes/lazyEarnPayWithTokenSelect', () => ({
  preloadEarnPayWithTokenSelect: jest.fn(async () => undefined),
}));
// The read-failed line's list frame (its ghost form, unused here) pulls in
// native animation modules Jest cannot load
jest.mock('@onekeyhq/kit/src/views/Earn/components/EarnListEmptyState', () => ({
  EarnEmptyFrame: () => null,
}));
jest.mock('../../../components/EarnRiskWarningDialog', () => ({
  useEarnRiskWarningGate: () => mockEnsureRiskAccepted,
}));
jest.mock('../../../hooks/useUniversalHooks', () => ({
  useUniversalStake: () => mockHandleStake,
}));
jest.mock('../../../components/UniversalStake', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const FormLifetimeProbe = () => {
    const [amount, setAmount] = React.useState('');
    React.useEffect(() => {
      mockFormMounted();
      return () => {
        mockFormUnmounted();
      };
    }, []);
    return (
      <input
        aria-label="retained amount"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
      />
    );
  };
  return {
    UniversalStake: ({
      tokenSymbol,
      tokenSelectorTriggerProps,
      isStakeAssetLoading,
      isStakeAssetRefreshing,
      isDisabled,
      isInModalContext,
      beforeFooter,
      balance,
      isBalanceVerified,
      onConfirm,
      retainedTask,
      autoSubmitKey,
      completedFunding,
      isAutoSubmitCurrent,
      initialAmount,
      onAmountChange,
    }: {
      retainedTask?:
        | import('../../../earnDepositTask/useRetainedDepositTask').IRetainedDepositTask
        | null;
      tokenSymbol?: string;
      tokenSelectorTriggerProps?: { onPress?: () => void };
      isStakeAssetLoading?: boolean;
      isStakeAssetRefreshing?: boolean;
      isDisabled?: boolean;
      isInModalContext?: boolean;
      beforeFooter?: import('react').ReactNode;
      balance?: string;
      isBalanceVerified?: boolean;
      autoSubmitKey?: number;
      completedFunding?: { kind: 'bridge' | 'swap'; actionLabel: string };
      isAutoSubmitCurrent?: () => boolean;
      initialAmount?: string;
      onAmountChange?: (amount: string) => void;
      onConfirm?: (
        params: import('../../../earnDepositTask/types').IEarnStakeConfirmParams,
      ) => Promise<boolean>;
    }) => {
      mockRetainedStakeForm(retainedTask);
      mockConfirmStake({ amount: '1' }, onConfirm);
      mockStakeRender({
        balance,
        isBalanceVerified,
        tokenSymbol,
        isDisabled,
        isStakeAssetLoading,
        isStakeAssetRefreshing,
        autoSubmitKey,
        completedFunding,
        isAutoSubmitCurrent,
        initialAmount,
        onAmountChange,
      });
      return (
        <div>
          {mockTrackFormLifetime ? <FormLifetimeProbe /> : null}
          {isStakeAssetLoading ? (
            <div data-testid="stake-skeleton" />
          ) : (
            <span data-testid="stake-form">{tokenSymbol}</span>
          )}
          <button
            data-testid={isInModalContext ? 'modal-confirm' : 'confirm'}
            disabled={isDisabled || isStakeAssetLoading}
          >
            Confirm
          </button>
          {tokenSelectorTriggerProps?.onPress ? (
            <button onClick={tokenSelectorTriggerProps.onPress}>
              Select token
            </button>
          ) : null}
          {beforeFooter}
        </div>
      );
    },
  };
});

import { Suspense, startTransition, useState } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import {
  ArbitrumPYUSD,
  ArbitrumSUSDai,
  ArbitrumUSDC,
  ArbitrumUSDai,
  EthereumUSDC,
  EthereumUSDT,
  EthereumWETH,
} from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes/modal';
import { EModalSwapRoutes } from '@onekeyhq/shared/src/routes/swap';
import type {
  IEarnAssetsList,
  IEarnTokenInfo,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';
import { EApproveType } from '@onekeyhq/shared/types/staking';
import {
  ESwapSource,
  ESwapTabSwitchType,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type { IToken } from '@onekeyhq/shared/types/token';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import { depositTaskRegistry } from '../../../earnDepositTask/registry';
import {
  createDepositTask,
  createDepositTaskState,
} from '../../../earnDepositTask/state';
import { getDepositTaskOwnerKey } from '../../../earnDepositTask/useRetainedDepositTask';

import { StakeSection } from './StakeSection';

import type { IStakeWorkflowHandoff } from '../../../earnDepositTask/types';
import type { IUSDaiFundingChecks } from '../../../usdAiFunding/types';

const weth = {
  address: EthereumWETH,
  symbol: 'WETH',
  name: 'WETH',
  isNative: false,
  networkId: 'evm--1',
  decimals: 18,
  logoURI: '',
} as IToken;
const eth = {
  ...weth,
  address: '',
  symbol: 'ETH',
  name: 'ETH',
  isNative: true,
};
const tokenInfo = {
  token: weth,
  balanceParsed: '1',
  price: '1',
} as IEarnTokenInfo;
const nativeProtocol: IProtocolInfo = {
  provider: 'native',
  providerDetail: { name: 'Native', logoURI: '' },
  networkId: 'evm--1',
  symbol: 'WETH',
  vault: 'vault',
  stakeTag: '',
};
const fundingAccount: NonNullable<IProtocolInfo['earnAccount']> = {
  accountId: 'account-1',
  networkId: 'evm--1',
  accountAddress: '0xowner',
  account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
};
const item = (info: IToken) => ({
  info,
  balance: '1',
  balanceParsed: '1',
  fiatValue: '1',
  price: '1',
  price24h: '1',
});

function renderStake(
  provider = nativeProtocol,
  onTaskRecoveryComplete?: () => void,
) {
  return render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={provider}
      onTaskRecoveryComplete={onTaskRecoveryComplete}
    />,
  );
}

beforeEach(() => {
  platformEnv.isNative = false;
  mockPayHasError = false;
  mockPayLoaded = true;
  mockPayCanPickOther = true;
  mockPayExternal = false;
  mockPayOwnerMissing = false;
  mockPayToken = undefined;
  mockPayHeldTokens = [];
  mockAvailablePayTokens = undefined;
  mockSwapRender.mockReset();
  mockUsdRender.mockReset();
  mockPayOwner.revision = '1';
  mockPayOwner.isCurrent = () => true;
  mockFormOwnerOverride = undefined;
  mockPayRefresh.mockClear();
  mockRememberPickedPayToken.mockReset();
  mockResolvePaySource.mockReset();
  mockUseEarnFunding.mockReset();
  mockReconcileDestination.mockReset();
  mockRefreshFunding.mockReset().mockResolvedValue(undefined);
  mockReadHeldFunding.mockReset().mockResolvedValue(undefined);
  mockToastMessage.mockReset();
  mockReserveFunding.mockReset();
  mockReadSwapBalance.mockReset().mockResolvedValue(undefined);
  mockTrackFormLifetime = false;
  mockFormMounted.mockClear();
  mockFormUnmounted.mockClear();
  mockProxyRpc.mockReset();
  mockRetainedAccountAddress.mockReset().mockResolvedValue('0xowner');
  mockRetainedStakeForm.mockReset();
  mockGetEarnAssetsList.mockReset();
  mockCheckAmount.mockReset();
  mockEnsureRiskAccepted.mockReset().mockResolvedValue(true);
  mockBorrowCheckAmount.mockReset();
  mockToastError.mockReset();
  mockFetchTokensDetails.mockReset();
  mockStakeApproval
    .mockReset()
    .mockReturnValue({ approve: undefined, error: false, retry: jest.fn() });
  mockPushModal.mockReset();
  mockGetNetworkSafe.mockReset().mockResolvedValue(undefined);
  mockStakeRender.mockReset();
  mockHandleStake.mockReset();
  mockRemovePermitCache.mockReset();
  mockWaitForTxFinalStatus.mockReset().mockResolvedValue(undefined);
  mockConfirmStake.mockReset();
  mockBorrowSupply.mockReset();
  mockBorrowConfirm.mockReset();
  mockBorrowHandoff.mockReset();
  mockBorrowContext = { isBorrow: false, isEarn: true };
});

it('defaults strictly to the target deposit token even when balance is 0 and other tokens are held', async () => {
  const other = {
    key: 'usdc',
    token: {
      ...weth,
      $key: 'usdc',
      name: 'USDC',
      networkId: 'evm--1',
      address: EthereumUSDC,
      symbol: 'USDC',
      decimals: 6,
    },
    accountId: 'account-1',
    networkId: 'evm--1',
    amount: '250',
    fiatValueUsd: '250',
    priceUsd: '1',
    isDepositToken: false,
  };
  mockPayToken = undefined;
  mockPayHeldTokens = [other];
  mockAvailablePayTokens = [other];
  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{
        ...tokenInfo,
        token: {
          ...tokenInfo.token,
          address: EthereumUSDT,
          symbol: 'USDT',
          name: 'USDT',
          decimals: 6,
        },
        balanceParsed: '0',
      }}
      protocolInfo={{
        ...nativeProtocol,
        provider: 'morpho',
        symbol: 'USDT',
        earnAccount: fundingAccount,
      }}
      payWith={{ acrossNetworks: true }}
    />,
  );
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('USDT'),
  );
  expect(mockSwapRender).not.toHaveBeenCalled();
  expect(mockStakeRender.mock.lastCall?.[0].isStakeAssetLoading).toBe(false);
});

it.each([
  {
    mode: 'same-chain SWAP',
    pickNetworkId: 'evm--1',
    address: EthereumUSDC,
    symbol: 'USDC',
    expectedTab: ESwapTabSwitchType.SWAP,
  },
  {
    mode: 'cross-chain BRIDGE',
    pickNetworkId: 'evm--42161',
    address: ArbitrumUSDC,
    symbol: 'USDC',
    expectedTab: ESwapTabSwitchType.BRIDGE,
  },
])(
  'opens standalone SwapModal for $mode without switching the Earn form or clearing typed amount',
  async ({ pickNetworkId, address, symbol, expectedTab }) => {
    mockGetNetworkSafe.mockImplementation(async (params: unknown) => {
      const net = (params as { networkId?: string })?.networkId;
      return { logoURI: `https://logo/${net}.png` };
    });
    const onSelectedKeyChange = jest.fn();
    const onAmountChange = jest.fn();
    const onRefreshTokenInfo = jest.fn();
    render(
      <StakeSection
        accountId="account-1"
        networkId="evm--1"
        tokenInfo={{
          ...tokenInfo,
          token: {
            ...tokenInfo.token,
            address: EthereumUSDT,
            symbol: 'USDT',
            name: 'USDT',
            decimals: 6,
          },
          balanceParsed: '0',
        }}
        protocolInfo={{
          ...nativeProtocol,
          provider: 'unitas',
          symbol: 'USDT',
        }}
        initialAmount="12.5"
        onAmountChange={onAmountChange}
        onRefreshTokenInfo={onRefreshTokenInfo}
        payWith={{
          acrossNetworks: true,
          onSelectedKeyChange,
        }}
      />,
    );
    await waitFor(() => expect(screen.getByText('Select token')).toBeTruthy());
    // Unrelated swap history update before opening SwapModal does not refresh
    act(() => {
      appEventBus.emit(EAppEventBusNames.SwapTxHistoryStatusUpdate, {
        status: ESwapTxHistoryStatus.SUCCESS,
      });
    });
    expect(onRefreshTokenInfo).not.toHaveBeenCalled();
    expect(mockPayRefresh).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Select token'));
    const pickerParams = mockPushModal.mock.calls[0]?.[1].params;
    expect(pickerParams?.selectedToken).toEqual({
      address: EthereumUSDT,
      isNative: false,
      networkId: 'evm--1',
      payWithAccountId: 'account-1',
    });
    await act(async () => {
      pickerParams?.onSelect({
        networkId: pickNetworkId,
        contractAddress: address,
        symbol,
        name: symbol,
        decimals: 6,
        isNative: false,
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockSwapRender).not.toHaveBeenCalled();
    expect(screen.getByTestId('stake-form').textContent).toBe('USDT');
    expect(onSelectedKeyChange).not.toHaveBeenCalled();
    expect(onAmountChange).not.toHaveBeenCalledWith('');

    expect(mockPushModal).toHaveBeenLastCalledWith(EModalRoutes.SwapModal, {
      screen: EModalSwapRoutes.SwapMainLand,
      params: expect.objectContaining({
        importNetworkId: pickNetworkId,
        swapTabSwitchType: expectedTab,
        swapSource: ESwapSource.EARN,
        importFromToken: expect.objectContaining({
          networkId: pickNetworkId,
          contractAddress: address,
          symbol,
        }),
        importToToken: expect.objectContaining({
          networkId: 'evm--1',
          contractAddress: EthereumUSDT,
          symbol: 'USDT',
        }),
      }),
    });
    const swapParams = mockPushModal.mock.lastCall?.[1].params as {
      closeModalAfterSwapBroadcast?: boolean;
      onSwapBroadcast?: () => void;
      onSwapModalClose?: () => void;
    };
    expect(swapParams.closeModalAfterSwapBroadcast).toBeUndefined();

    // onSwapBroadcast, onSwapModalClose, and SwapTxHistoryStatusUpdate all refresh target balances
    act(() => swapParams.onSwapBroadcast?.());
    expect(onRefreshTokenInfo).toHaveBeenCalledTimes(1);
    expect(mockPayRefresh).toHaveBeenCalledTimes(1);

    act(() => swapParams.onSwapModalClose?.());
    expect(onRefreshTokenInfo).toHaveBeenCalledTimes(2);
    expect(mockPayRefresh).toHaveBeenCalledTimes(2);

    act(() => {
      appEventBus.emit(EAppEventBusNames.SwapTxHistoryStatusUpdate, {
        status: ESwapTxHistoryStatus.SUCCESS,
      });
    });
    expect(onRefreshTokenInfo).toHaveBeenCalledTimes(3);
    expect(mockPayRefresh).toHaveBeenCalledTimes(3);
  },
);

it('targets the active in-place zap asset (WETH) when opening SwapModal and refreshes useStakeAssets on return', async () => {
  const ethEntry: IEarnTokenInfo = {
    ...tokenInfo,
    token: { ...tokenInfo.token, ...eth },
  };
  const wethPay = {
    key: 'weth-picked',
    token: { ...weth, $key: 'weth-picked' },
    accountId: 'account-1',
    networkId: 'evm--1',
    amount: '0.5',
    fiatValueUsd: '1500',
    priceUsd: '3000',
    isDepositToken: false,
  };
  mockPayHeldTokens = [wethPay];
  mockAvailablePayTokens = [wethPay];
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });

  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={ethEntry}
      protocolInfo={{ ...nativeProtocol, symbol: 'ETH' }}
      payWith={{
        acrossNetworks: true,
        selectedKey: wethPay.key,
        onSelectedKeyChange: jest.fn(),
      }}
    />,
  );

  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('WETH'),
  );
  const initialAssetReads = mockGetEarnAssetsList.mock.calls.length;

  fireEvent.click(screen.getByText('Select token'));
  const pickerParams = mockPushModal.mock.lastCall?.[1].params;
  await act(async () => {
    pickerParams?.onSelect({
      networkId: 'evm--1',
      contractAddress: EthereumUSDC,
      symbol: 'USDC',
      name: 'USDC',
      decimals: 6,
      isNative: false,
    });
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(mockPushModal).toHaveBeenLastCalledWith(EModalRoutes.SwapModal, {
    screen: EModalSwapRoutes.SwapMainLand,
    params: expect.objectContaining({
      importToToken: expect.objectContaining({
        networkId: 'evm--1',
        contractAddress: EthereumWETH,
        symbol: 'WETH',
        isNative: false,
      }),
    }),
  });
  const swapParams = mockPushModal.mock.lastCall?.[1].params as {
    onSwapModalClose?: () => void;
  };
  await act(async () => {
    swapParams.onSwapModalClose?.();
    await Promise.resolve();
  });
  expect(mockGetEarnAssetsList.mock.calls.length).toBeGreaterThan(
    initialAssetReads,
  );
});

it.each([
  { name: 'matching fixed balance', expected: true },
  { name: 'unverified balance', balanceVerified: false, expected: false },
  { name: 'invalid balance', balanceParsed: 'NaN', expected: false },
  { name: 'different account', tokenAccountId: 'other', expected: false },
  { name: 'different network', tokenNetworkId: 'evm--10', expected: false },
  {
    name: 'different token network',
    assetNetworkId: 'evm--10',
    expected: false,
  },
  { name: 'missing account address', accountAddress: '', expected: false },
  {
    name: 'current external owner',
    external: true,
    ownerCurrent: true,
    expected: true,
  },
  {
    name: 'expired external owner',
    external: true,
    ownerCurrent: false,
    expected: false,
  },
  { name: 'pay-with selection missing', payWith: true, expected: false },
  {
    name: 'matching pay-with token',
    payWith: true,
    hasPay: true,
    expected: true,
  },
  {
    name: 'same-symbol different contract',
    payWith: true,
    hasPay: true,
    payAddress: '0xother',
    expected: false,
  },
  {
    name: 'pay-with different account',
    payWith: true,
    hasPay: true,
    payAccount: 'other',
    expected: false,
  },
  {
    name: 'pay-with missing account',
    payWith: true,
    hasPay: true,
    omitPayAccount: true,
    expected: false,
  },
  {
    name: 'pay-with different network',
    payWith: true,
    hasPay: true,
    payNetwork: 'evm--10',
    expected: false,
  },
  { name: 'native', native: true, expected: false },
])('passes a trusted fixed balance only for $name', async (scenario) => {
  platformEnv.isNative = scenario.native ?? false;
  mockFormOwnerOverride = scenario.ownerCurrent;
  const accountId = scenario.external ? 'external--wc--test--0' : 'account-1';
  if (scenario.hasPay) {
    mockPayToken = {
      key: 'pay-token',
      token: {
        ...weth,
        address: scenario.payAddress ?? weth.address,
        $key: 'pay-token',
      },
      accountId: scenario.omitPayAccount
        ? undefined
        : (scenario.payAccount ?? accountId),
      networkId: scenario.payNetwork ?? 'evm--1',
      amount: '1',
      fiatValueUsd: '1',
      priceUsd: '1',
      isDepositToken: true,
    };
  }
  const earnAccount: NonNullable<IProtocolInfo['earnAccount']> = {
    accountId,
    networkId: 'evm--1',
    accountAddress: scenario.accountAddress ?? '0xowner',
    account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
  };
  const info: IEarnTokenInfo = {
    ...tokenInfo,
    accountId: scenario.tokenAccountId ?? accountId,
    networkId: scenario.tokenNetworkId ?? 'evm--1',
    balanceParsed: scenario.balanceParsed ?? '1',
    balanceVerified: scenario.balanceVerified ?? true,
    token: {
      ...tokenInfo.token,
      networkId: scenario.assetNetworkId ?? 'evm--1',
    },
  };
  render(
    <StakeSection
      accountId={accountId}
      networkId="evm--1"
      tokenInfo={info}
      protocolInfo={{ ...nativeProtocol, provider: 'spark', earnAccount }}
      payWith={scenario.payWith ? {} : undefined}
    />,
  );
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].isBalanceVerified).toBe(
      scenario.expected,
    ),
  );
});

it.each([undefined, 'USDT'])(
  'starts Unitas and Spark strictly on the deposit token over a larger holding elsewhere (preferred symbol %s)',
  async (preferSymbol) => {
    const usdt: IEarnTokenInfo['token'] = {
      address: EthereumUSDT,
      symbol: 'USDT',
      name: 'Tether',
      decimals: 6,
      uniqueKey: 'ethereum-usdt',
      networkId: 'evm--1',
      isNative: false,
      coingeckoId: 'tether',
      logoURI: '',
      totalSupply: '0',
      riskLevel: 0,
    };
    const deposit = {
      key: 'ethereum-usdt',
      token: { ...usdt, $key: 'ethereum-usdt' },
      networkId: 'evm--1',
      accountId: 'account-1',
      amount: '1',
      fiatValueUsd: '1',
      priceUsd: '1',
      isDepositToken: true,
    };
    const otherChain = {
      ...deposit,
      key: 'arbitrum-usdt',
      token: {
        ...usdt,
        $key: 'arbitrum-usdt',
        networkId: 'evm--42161',
        address: '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
      },
      networkId: 'evm--42161',
      amount: '20',
      fiatValueUsd: '20',
      isDepositToken: false,
    };
    mockPayToken = deposit;
    mockPayHeldTokens = [otherChain, deposit];
    mockAvailablePayTokens = mockPayHeldTokens;
    const onTokenChange = jest.fn();
    const onSelectedKeyChange = jest.fn();
    const form = (provider: string, selectedKey?: string) => (
      <StakeSection
        accountId="account-1"
        networkId={deposit.networkId}
        tokenInfo={{ ...tokenInfo, token: usdt }}
        protocolInfo={{ ...nativeProtocol, provider, symbol: usdt.symbol }}
        payWith={{
          acrossNetworks: true,
          preferSymbol,
          selectedKey,
          onSelectedKeyChange,
          onTokenChange,
        }}
      />
    );
    const view = render(form('unitas'));
    await waitFor(() =>
      expect(screen.getByTestId('stake-form').textContent).toBe('USDT'),
    );
    expect(mockSwapRender).not.toHaveBeenCalled();
    expect(onTokenChange).toHaveBeenLastCalledWith({
      symbol: 'USDT',
      networkId: deposit.networkId,
      isPicked: false,
    });

    await act(async () => view.rerender(form('unitas', deposit.key)));
    expect(onTokenChange).toHaveBeenLastCalledWith({
      symbol: 'USDT',
      networkId: deposit.networkId,
      isPicked: true,
    });

    // Passing a non-direct cross-chain key never forces embedded swap
    await act(async () => view.rerender(form('unitas', otherChain.key)));
    expect(mockSwapRender).not.toHaveBeenCalled();
    expect(screen.getByTestId('stake-form').textContent).toBe('USDT');

    await act(async () => view.rerender(form('spark')));
    expect(mockSwapRender).not.toHaveBeenCalled();
    expect(screen.getByTestId('stake-form').textContent).toBe('USDT');
  },
);

it('does not let an earlier network lookup open SwapModal after a later direct zap choice', async () => {
  mockPayExternal = true;
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  const pendingNetwork = Promise.withResolvers<
    { logoURI?: string } | undefined
  >();
  mockGetNetworkSafe.mockReturnValueOnce(pendingNetwork.promise);
  const selected = jest.fn();
  render(
    <StakeSection
      accountId="external--wc--test--0"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      payWith={{ acrossNetworks: true, onSelectedKeyChange: selected }}
    />,
  );
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('ETH'),
  );
  fireEvent.click(screen.getByText('Select token'));
  act(() => {
    mockPushModal.mock.calls[0]?.[1].params.onSelect({
      networkId: 'evm--8453',
      contractAddress: '0xfirst',
      symbol: 'FIRST',
      decimals: 18,
    });
  });
  await waitFor(() => expect(mockGetNetworkSafe).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByText('Select token'));
  act(() => {
    mockPushModal.mock.calls[1]?.[1].params.onSelect({
      networkId: 'evm--1',
      contractAddress: '',
      symbol: 'ETH',
      decimals: 18,
      isNative: true,
    });
  });
  expect(selected).toHaveBeenCalledTimes(1);
  const latest = selected.mock.calls[0]?.[0];
  await act(async () => {
    pendingNetwork.resolve({ logoURI: '' });
    await pendingNetwork.promise;
  });
  expect(
    mockPushModal.mock.calls.filter(
      (call) => call[0] === EModalRoutes.SwapModal,
    ),
  ).toHaveLength(0);
  expect(selected).toHaveBeenCalledTimes(1);
  expect(selected.mock.calls[0]?.[0]).toBe(latest);
});

it.each(['before selection', 'during lookup'] as const)(
  'ignores a pay-token selection when the form owner expires %s',
  async (scenario) => {
    mockPayExternal = true;
    mockFormOwnerOverride = true;
    mockGetEarnAssetsList.mockResolvedValue({
      assets: [item(eth), item(weth)],
    });
    const pendingNetwork = Promise.withResolvers<
      { logoURI?: string } | undefined
    >();
    if (scenario === 'during lookup') {
      mockGetNetworkSafe.mockReturnValueOnce(pendingNetwork.promise);
    }
    const selected = jest.fn();
    const onAmountChange = jest.fn();
    const makeView = () => (
      <StakeSection
        accountId="external--wc--test--0"
        networkId="evm--1"
        tokenInfo={tokenInfo}
        protocolInfo={nativeProtocol}
        payWith={{ acrossNetworks: true, onSelectedKeyChange: selected }}
        onAmountChange={onAmountChange}
      />
    );
    const view = render(makeView());
    await waitFor(() =>
      expect(screen.getByTestId('stake-form').textContent).toBe('ETH'),
    );
    fireEvent.click(screen.getByText('Select token'));
    const onSelect = mockPushModal.mock.calls[0]?.[1].params.onSelect;
    if (!onSelect) throw new OneKeyLocalError('Missing pay token selector');
    if (scenario === 'before selection') {
      mockFormOwnerOverride = false;
      view.rerender(makeView());
    }
    act(() => {
      onSelect(
        scenario === 'during lookup'
          ? {
              networkId: 'evm--8453',
              contractAddress: '0xfirst',
              symbol: 'FIRST',
              decimals: 18,
            }
          : {
              networkId: 'evm--1',
              contractAddress: '',
              symbol: 'ETH',
              decimals: 18,
              isNative: true,
            },
      );
    });
    if (scenario === 'during lookup') {
      await waitFor(() => expect(mockGetNetworkSafe).toHaveBeenCalledTimes(2));
      mockFormOwnerOverride = false;
      view.rerender(makeView());
      await act(async () => {
        pendingNetwork.resolve({ logoURI: '' });
        await pendingNetwork.promise;
      });
    }
    expect(
      mockPushModal.mock.calls.filter(
        (call) => call[0] === EModalRoutes.SwapModal,
      ),
    ).toHaveLength(0);
    expect(selected).not.toHaveBeenCalled();
    expect(onAmountChange).not.toHaveBeenCalled();
    mockFormOwnerOverride = true;
    view.rerender(makeView());
    fireEvent.click(screen.getByText('Select token'));
    act(() => {
      mockPushModal.mock.lastCall?.[1].params.onSelect({
        networkId: 'evm--1',
        contractAddress: '',
        symbol: 'ETH',
        decimals: 18,
        isNative: true,
      });
    });
    expect(selected).toHaveBeenCalledTimes(1);
    expect(onAmountChange).toHaveBeenCalledWith('');
  },
);

it('stops a token selection if its amount callback invalidates the form owner', async () => {
  mockPayExternal = true;
  mockFormOwnerOverride = true;
  mockPayToken = {
    key: 'deposit',
    token: { ...weth, $key: 'deposit' },
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: true,
  };
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  const selected = jest.fn();
  const onAmountChange = jest.fn((value: string) => {
    if (value === '') mockFormOwnerOverride = false;
  });
  const makeView = () => (
    <StakeSection
      accountId="external--wc--test--0"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      payWith={{ acrossNetworks: true, onSelectedKeyChange: selected }}
      offerSwitch={<span>offers</span>}
      onAmountChange={onAmountChange}
    />
  );
  const view = render(makeView());
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].onAmountChange).toBeDefined(),
  );
  act(() => mockStakeRender.mock.lastCall?.[0].onAmountChange?.('2'));
  view.rerender(makeView());
  fireEvent.click(screen.getByText('Select token'));
  act(() => {
    mockPushModal.mock.lastCall?.[1].params.onSelect({
      networkId: 'evm--1',
      contractAddress: '',
      symbol: 'ETH',
      decimals: 18,
      isNative: true,
    });
  });
  expect(onAmountChange).toHaveBeenLastCalledWith('');
  expect(selected).not.toHaveBeenCalled();
  mockFormOwnerOverride = true;
  view.rerender(makeView());
  expect(mockStakeRender.mock.lastCall?.[0].initialAmount).toBe('2');
});

it('stops a token selection if its cache listener invalidates the form owner', async () => {
  mockPayExternal = true;
  mockFormOwnerOverride = true;
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  mockRememberPickedPayToken.mockImplementation(() => {
    mockFormOwnerOverride = false;
  });
  const selected = jest.fn();
  const onAmountChange = jest.fn();
  render(
    <StakeSection
      accountId="external--wc--test--0"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      payWith={{ acrossNetworks: true, onSelectedKeyChange: selected }}
      onAmountChange={onAmountChange}
    />,
  );
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('ETH'),
  );
  fireEvent.click(screen.getByText('Select token'));
  act(() => {
    mockPushModal.mock.lastCall?.[1].params.onSelect({
      networkId: 'evm--1',
      contractAddress: '',
      symbol: 'ETH',
      decimals: 18,
      isNative: true,
    });
  });
  expect(mockRememberPickedPayToken).toHaveBeenCalledTimes(1);
  expect(onAmountChange).not.toHaveBeenCalled();
  expect(selected).not.toHaveBeenCalled();
});

it('shows a wallet retry instead of an endless pay-with placeholder', async () => {
  mockPayHasError = true;
  mockPayLoaded = false;
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  const makeView = () => (
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      payWith={{}}
    />
  );
  const view = render(makeView());
  fireEvent.click(screen.getByTestId('earn-deposit-wallet-retry'));
  await waitFor(() => expect(mockPayRefresh).toHaveBeenCalledTimes(1));
  mockPayHasError = false;
  mockPayLoaded = true;
  view.rerender(makeView());
  expect(screen.queryByTestId('earn-deposit-wallet-retry')).toBeNull();
});

it('gives the form way to the stand-in while the external wallet owner is confirmed again', async () => {
  mockTrackFormLifetime = true;
  mockPayExternal = true;
  mockPayToken = {
    key: 'deposit',
    token: { ...weth, $key: 'deposit' },
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: true,
  };
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(weth)] });
  const makeView = () => (
    <StakeSection
      accountId="external--wc--test--0"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      payWith={{}}
    />
  );
  const view = render(makeView());
  await waitFor(() =>
    expect((screen.getByTestId('confirm') as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  await screen.findByLabelText('retained amount');
  mockFormUnmounted.mockClear();
  // Only another owner, or none known yet, gets here: a network switch keeps
  // the owner as it is
  mockPayOwner.isCurrent = () => false;
  mockPayLoaded = false;
  view.rerender(makeView());
  expect(mockFormUnmounted).toHaveBeenCalled();
  mockPayOwner.isCurrent = () => true;
  mockPayLoaded = true;
  view.rerender(makeView());
  expect(await screen.findByLabelText('retained amount')).toBeTruthy();
});

it.each(['form', 'pay'] as const)(
  'does not carry a hidden external form callback when the %s owner is invalid',
  async (invalidOwner) => {
    mockPayExternal = true;
    mockPayToken = {
      key: 'deposit',
      token: { ...weth, $key: 'deposit' },
      networkId: 'evm--1',
      amount: '1',
      fiatValueUsd: '1',
      priceUsd: '1',
      isDepositToken: true,
    };
    mockGetEarnAssetsList.mockResolvedValue({ assets: [item(weth)] });
    const onAmountChange = jest.fn();
    const makeView = () => (
      <StakeSection
        accountId="external--wc--test--0"
        networkId="evm--1"
        tokenInfo={tokenInfo}
        protocolInfo={nativeProtocol}
        payWith={{}}
        offerSwitch={<span>offers</span>}
        onAmountChange={onAmountChange}
      />
    );
    const view = render(makeView());
    await waitFor(() =>
      expect(mockStakeRender.mock.lastCall?.[0].onAmountChange).toBeDefined(),
    );
    const previousOnAmountChange =
      mockStakeRender.mock.lastCall?.[0].onAmountChange;
    act(() => previousOnAmountChange?.('2'));
    mockFormOwnerOverride = invalidOwner !== 'form';
    mockPayOwner.isCurrent = () => invalidOwner !== 'pay';
    mockPayLoaded = false;
    view.rerender(makeView());
    act(() => previousOnAmountChange?.('999'));
    mockPayOwner.isCurrent = () => true;
    mockFormOwnerOverride = true;
    mockPayLoaded = true;
    view.rerender(makeView());
    expect(mockStakeRender.mock.lastCall?.[0].initialAmount).toBe('2');
    expect(onAmountChange).toHaveBeenLastCalledWith('2');
    const currentOnAmountChange =
      mockStakeRender.mock.lastCall?.[0].onAmountChange;
    act(() => currentOnAmountChange?.('3'));
    view.rerender(makeView());
    expect(mockStakeRender.mock.lastCall?.[0].initialAmount).toBe('3');
    expect(onAmountChange).toHaveBeenLastCalledWith('3');
  },
);

it('keeps amount edits when Pay with is not enabled', async () => {
  mockPayExternal = true;
  mockPayOwnerMissing = true;
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(weth)] });
  const onAmountChange = jest.fn();
  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      onAmountChange={onAmountChange}
    />,
  );
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].onAmountChange).toBeDefined(),
  );
  act(() => mockStakeRender.mock.lastCall?.[0].onAmountChange?.('2'));
  expect(onAmountChange).toHaveBeenCalledWith('2');
});

it('keeps an external stake form mounted but disables it while its owner is revalidated without Pay with', async () => {
  mockTrackFormLifetime = true;
  mockFormOwnerOverride = true;
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(weth)] });
  const makeView = () => (
    <StakeSection
      accountId="external--wc--test--0"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
    />
  );
  const view = render(makeView());
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].isDisabled).toBe(false),
  );
  const input = screen.getByLabelText('retained amount');
  mockFormUnmounted.mockClear();
  mockFormOwnerOverride = false;
  view.rerender(makeView());
  expect(mockStakeRender.mock.lastCall?.[0].isDisabled).toBe(true);
  expect(screen.getByLabelText('retained amount')).toBe(input);
  expect(mockFormUnmounted).not.toHaveBeenCalled();
  mockFormOwnerOverride = true;
  view.rerender(makeView());
  expect(mockStakeRender.mock.lastCall?.[0].isDisabled).toBe(false);
});

it('does not hold an external stake form on owner verification on native', async () => {
  platformEnv.isNative = true;
  mockFormOwnerOverride = false;
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(weth)] });
  render(
    <StakeSection
      accountId="external--wc--test--0"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
    />,
  );
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].isDisabled).toBe(false),
  );
});

it.each([0, -1])(
  'opens standalone SwapModal at target precision 0 and blocks invalid target precision %s',
  async (decimals) => {
    render(
      <StakeSection
        accountId="wallet-a"
        networkId="evm--1"
        tokenInfo={{ ...tokenInfo, token: { ...tokenInfo.token, decimals } }}
        protocolInfo={{ ...nativeProtocol, provider: 'morpho' }}
        payWith={{}}
      />,
    );
    await waitFor(() => expect(screen.getByText('Select token')).toBeTruthy());
    fireEvent.click(screen.getByText('Select token'));
    await act(async () => {
      mockPushModal.mock.lastCall?.[1].params.onSelect({
        networkId: 'evm--1',
        contractAddress: EthereumUSDC,
        symbol: 'USDC',
        decimals: 6,
        isNative: false,
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    if (decimals === 0) {
      expect(mockPushModal).toHaveBeenLastCalledWith(
        EModalRoutes.SwapModal,
        expect.objectContaining({
          screen: EModalSwapRoutes.SwapMainLand,
        }),
      );
      expect(mockToastError).not.toHaveBeenCalled();
    } else {
      expect(
        mockPushModal.mock.calls.filter(
          (call) => call[0] === EModalRoutes.SwapModal,
        ),
      ).toHaveLength(0);
      expect(mockToastError).toHaveBeenCalledTimes(1);
    }
    expect(mockSwapRender).not.toHaveBeenCalled();
    expect(mockBorrowSupply).not.toHaveBeenCalled();
  },
);

it('keeps the latest A reconciliation retryable when an earlier A request finishes', async () => {
  const requests: Array<() => void> = [];
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  mockUseEarnFunding.mockImplementation((key: unknown) =>
    key ? { status: 'submitted', txId: 'tx' } : undefined,
  );
  mockReconcileDestination.mockImplementation(
    () => new Promise<void>((resolve) => requests.push(resolve)),
  );
  const makeView = (address: string) => (
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={{
        ...nativeProtocol,
        earnAccount: {
          accountId: 'account-1',
          networkId: 'evm--1',
          accountAddress: address,
          account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
        },
      }}
      payWith={{}}
    />
  );
  const view = render(makeView('0xaaa'));
  await waitFor(() => expect(requests).toHaveLength(1));
  view.rerender(makeView('0xbbb'));
  await waitFor(() => expect(requests).toHaveLength(2));
  view.rerender(makeView('0xaaa'));
  await waitFor(() => expect(requests).toHaveLength(3));
  await act(async () => requests[0]?.());
  fireEvent.click(screen.getByTestId('stake-assets-retry'));
  expect(requests).toHaveLength(3);
  await act(async () => requests[2]?.());
  fireEvent.click(screen.getByTestId('stake-assets-retry'));
  await waitFor(() => expect(requests).toHaveLength(4));
  await act(async () => {
    requests[1]?.();
    requests[3]?.();
  });
});

describe('a destination claim', () => {
  const destinationView = () => (
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={{
        ...nativeProtocol,
        earnAccount: {
          accountId: 'account-1',
          networkId: 'evm--1',
          accountAddress: '0xaaa',
          account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
        },
      }}
      payWith={{}}
    />
  );
  it.each([true, false])(
    'holds an unresolved destination and refreshes only a known UUID (%s)',
    async (recoverable) => {
      mockGetEarnAssetsList.mockResolvedValue({
        assets: [item(eth), item(weth)],
      });
      const destinationRecovery = recoverable
        ? { uuid: 'destination-uuid' }
        : undefined;
      mockUseEarnFunding.mockImplementation((key: unknown) =>
        key ? { status: 'unknown', destinationRecovery } : undefined,
      );
      mockReconcileDestination.mockResolvedValue('pending');
      render(destinationView());
      const confirm = await screen.findByTestId('confirm');
      expect(confirm.hasAttribute('disabled')).toBe(true);
      if (recoverable) {
        expect(await screen.findByTestId('stake-assets-retry')).toBeTruthy();
        await waitFor(() =>
          expect(mockReconcileDestination).toHaveBeenCalled(),
        );
      } else {
        expect(screen.queryByTestId('stake-assets-retry')).toBeNull();
        expect(mockReconcileDestination).not.toHaveBeenCalled();
      }
    },
  );

  it('shows the out-of-sync notice for a submitted destination', async () => {
    mockGetEarnAssetsList.mockResolvedValue({
      assets: [item(eth), item(weth)],
    });
    mockUseEarnFunding.mockImplementation((key: unknown) =>
      key ? { status: 'submitted', txId: 'deposit-tx' } : undefined,
    );
    mockReconcileDestination.mockResolvedValue('pending');
    render(destinationView());
    expect(await screen.findByTestId('stake-assets-retry')).toBeTruthy();
  });
});

it('starts a new reconciliation after the external owner revision changes', async () => {
  mockPayExternal = true;
  const requests: Array<() => void> = [];
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  mockUseEarnFunding.mockImplementation((key: unknown) =>
    key ? { status: 'submitted', txId: 'tx' } : undefined,
  );
  mockReconcileDestination.mockImplementation(
    () => new Promise<void>((resolve) => requests.push(resolve)),
  );
  const makeView = () => (
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={{
        ...nativeProtocol,
        earnAccount: {
          accountId: 'account-1',
          networkId: 'evm--1',
          accountAddress: '0xaaa',
          account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
        },
      }}
      payWith={{}}
    />
  );
  const view = render(makeView());
  await waitFor(() => expect(requests).toHaveLength(1));
  mockPayOwner.revision = '2';
  view.rerender(makeView());
  await waitFor(() => expect(requests).toHaveLength(2));
  await act(async () => {
    requests[0]?.();
    requests[1]?.();
  });
});

// A lending market's own token is supplied: its box says so, in its button's
// own word (12-10): the server's for the market where it sends one, so the
// box and the button under it never say two things (12-11)
it.each([
  { serverWord: undefined, title: 'defi.supply' },
  { serverWord: 'Lend', title: 'Lend' },
])(
  "titles a lending market's amount box as its button ($title)",
  async ({ serverWord, title }) => {
    mockPayToken = {
      key: 'weth',
      token: { ...weth, $key: 'weth' },
      networkId: 'evm--1',
      amount: '1',
      fiatValueUsd: '1',
      priceUsd: '1',
      isDepositToken: true,
    };
    mockBorrowContext = {
      isBorrow: true,
      isEarn: false,
      borrowApiParams: {
        networkId: 'evm--1',
        accountId: 'account-1',
        provider: 'aave',
        marketAddress: '0xmarket',
        reserveAddress: '0xreserve',
        action: 'supply',
      },
    };
    render(
      <StakeSection
        accountId="account-1"
        networkId="evm--1"
        tokenInfo={tokenInfo}
        protocolInfo={{ ...nativeProtocol, provider: 'aave' }}
        useBorrowApi
        borrowMarketAddress="0xmarket"
        borrowReserveAddress="0xreserve"
        borrowAction="supply"
        borrowActionLabel={serverWord}
        payWith={{}}
      />,
    );
    await waitFor(() => expect(mockBorrowHandoff).toHaveBeenCalled());
    expect(mockBorrowHandoff.mock.lastCall?.[0].inputTitle).toBe(title);
    expect(mockBorrowHandoff.mock.lastCall?.[0].actionLabel).toBe(serverWord);
  },
);

it.each([true, false])(
  'restores a Spark deposit cancelled after approval only for its original fixed token: %s',
  async (matchingToken) => {
    const provider = { ...nativeProtocol, provider: 'spark' };
    const entryTokenInfo = {
      ...tokenInfo,
      accountId: 'account-1',
      networkId: 'evm--1',
      balanceParsed: '7',
    };
    const openPage = () =>
      render(
        <StakeSection
          accountId="account-1"
          networkId="evm--1"
          tokenInfo={entryTokenInfo}
          protocolInfo={provider}
        />,
      );
    const ownerKey = getDepositTaskOwnerKey({
      accountId: 'account-1',
      networkId: 'evm--1',
      provider: 'spark',
      vault: 'vault',
    });
    const state = createDepositTaskState(
      createDepositTask({
        taskId: 'spark-retained',
        identity: {
          accountId: 'account-1',
          accountAddress: '0xowner',
          networkId: 'evm--1',
          provider: 'spark',
          vault: 'vault',
          inputTokenAddress: matchingToken ? EthereumWETH : '0xother-token',
          depositTokenAddress: matchingToken ? EthereumWETH : '0xother-token',
          amount: '2',
          spenderAddress: '0xspender',
        },
        steps: [
          { id: 'approve', kind: 'approve' },
          { id: 'deposit', kind: 'deposit' },
        ],
      }),
    );
    const first = openPage();
    await screen.findByTestId('stake-form');
    const reservation = depositTaskRegistry.reserve(ownerKey, state);
    expect(reservation).toBeDefined();
    if (!reservation) throw new OneKeyLocalError('Missing test reservation');
    try {
      act(() => {
        const approve = {
          taskId: 'spark-retained',
          stepId: 'approve',
          attemptId: 'approve-1',
        };
        state.dispatch({ ...approve, type: 'start' });
        state.dispatch({ ...approve, type: 'confirmationOpened' });
        state.dispatch({ ...approve, type: 'sendStarted' });
        state.dispatch({ ...approve, type: 'submitted', txid: 'approval-tx' });
        state.dispatch({ ...approve, type: 'confirmed' });
        state.dispatch({ ...approve, type: 'verified' });
        const deposit = {
          taskId: 'spark-retained',
          stepId: 'deposit',
          attemptId: 'deposit-1',
        };
        state.dispatch({ ...deposit, type: 'start' });
        state.dispatch({ ...deposit, type: 'confirmationOpened' });
        state.dispatch({ ...deposit, type: 'cancel' });
      });
      expect(state.getTask().steps.map((step) => step.status.type)).toEqual([
        'succeeded',
        'cancelled',
      ]);
      first.unmount();
      mockRetainedStakeForm.mockClear();
      const second = openPage();
      if (matchingToken) {
        await waitFor(() =>
          expect(screen.getByTestId('stake-form').textContent).toBe('WETH'),
        );
        expect(mockRetainedStakeForm).toHaveBeenLastCalledWith(
          expect.objectContaining({ state, token: reservation }),
        );
        expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(
          false,
        );
        expect(screen.queryByText('global.pending')).toBeNull();
      } else {
        await screen.findByText('global.pending');
        expect(screen.queryByTestId('stake-form')).toBeNull();
        expect(mockRetainedStakeForm).not.toHaveBeenCalled();
      }
      expect(mockGetEarnAssetsList).not.toHaveBeenCalled();
      expect(mockFetchTokensDetails).not.toHaveBeenCalled();
      expect(depositTaskRegistry.find(ownerKey)?.state).toBe(state);
      second.unmount();
    } finally {
      first.unmount();
      depositTaskRegistry.release(ownerKey, reservation);
    }
  },
);

it('does not restore an abandoned EtherFi task in the manage form', async () => {
  const provider = { ...nativeProtocol, provider: 'etherfi' };
  const ownerKey = getDepositTaskOwnerKey({
    accountId: 'account-1',
    networkId: 'evm--1',
    provider: 'etherfi',
    vault: 'vault',
  });
  const state = createDepositTaskState(
    createDepositTask({
      taskId: 'manage-retained',
      identity: {
        accountId: 'account-1',
        accountAddress: '0xowner',
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: 'vault',
        inputTokenAddress: '',
        depositTokenAddress: EthereumWETH,
        amount: '2',
        spenderAddress: '0xspender',
      },
      steps: [
        { id: 'wrap', kind: 'wrap' },
        { id: 'deposit', kind: 'deposit' },
      ],
    }),
  );
  const reservation = depositTaskRegistry.reserve(ownerKey, state);
  expect(reservation).toBeDefined();
  if (!reservation) return;
  try {
    mockGetEarnAssetsList.mockResolvedValue({
      assets: [item(weth), item(eth)],
    });
    const view = renderStake(provider);
    await waitFor(() =>
      expect(screen.getByTestId('stake-form').textContent).toBe('WETH'),
    );
    expect(
      mockStakeRender.mock.calls.every(
        ([rendered]) => rendered.tokenSymbol === 'WETH',
      ),
    ).toBe(true);
    expect(mockRetainedStakeForm).toHaveBeenLastCalledWith(null);
    view.unmount();
  } finally {
    depositTaskRegistry.release(ownerKey, reservation);
  }
});

it('enables the ETH entry after independently loading wrapped metadata', async () => {
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth)] });
  mockFetchTokensDetails
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([{ info: weth }]);
  mockStakeApproval.mockReturnValue({
    approve: { approveType: 'legacy', approveTarget: '0xspender' },
    error: false,
    retry: jest.fn(),
  });
  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{
        ...tokenInfo,
        token: {
          ...eth,
          uniqueKey: 'eth',
          logoURI: '',
          totalSupply: '0',
          riskLevel: 0,
          coingeckoId: 'ethereum',
          networkId: 'evm--1',
        },
      }}
      protocolInfo={{ ...nativeProtocol, provider: 'etherfi', symbol: 'ETH' }}
    />,
  );
  const retry = await screen.findByTestId('stake-assets-retry');
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(true);
  fireEvent.click(retry);
  await waitFor(() =>
    expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(false),
  );
  expect(mockStakeApproval).toHaveBeenLastCalledWith(
    expect.objectContaining({ symbol: 'ETH', wrappedNative: true }),
  );
});

it('shows a skeleton until the asset list selects its first token', async () => {
  let resolveAssets: ((value: IEarnAssetsList) => void) | undefined;
  mockGetEarnAssetsList.mockReturnValue(
    new Promise<IEarnAssetsList>((resolve) => {
      resolveAssets = resolve;
    }),
  );
  renderStake();
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(1));
  expect(screen.getByTestId('stake-skeleton')).toBeTruthy();
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(true);
  expect(screen.queryByTestId('stake-form')).toBeNull();

  await act(async () => resolveAssets?.({ assets: [item(eth), item(weth)] }));
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('ETH'),
  );
  expect(screen.queryByTestId('stake-skeleton')).toBeNull();
});

it('falls back to the original token when the asset list is empty', async () => {
  mockGetEarnAssetsList.mockResolvedValue({ assets: [] });
  renderStake();
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('WETH'),
  );
  expect(screen.queryByTestId('stake-skeleton')).toBeNull();
});

it('keeps the Native direct WETH deposit enabled without requiring a wrap step', async () => {
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(weth), item(eth)] });
  renderStake();
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('WETH'),
  );
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(false);
  expect(screen.queryByTestId('stake-assets-retry')).toBeNull();
});

it('keeps the Native USDT deposit independent of WETH validation', async () => {
  const usdt = {
    ...weth,
    symbol: 'USDT',
    name: 'USDT',
    address: '0x1111111111111111111111111111111111111111',
    decimals: 6,
    uniqueKey: 'evm--1-usdt',
    networkId: 'evm--1',
    isNative: false,
    logoURI: '',
    riskLevel: 0,
    coingeckoId: 'tether',
    totalSupply: '0',
  };
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(usdt)] });
  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: usdt }}
      protocolInfo={{ ...nativeProtocol, symbol: 'USDT' }}
    />,
  );
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('USDT'),
  );
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(false);
  expect(screen.queryByTestId('stake-assets-retry')).toBeNull();
});

it('does not wait for an asset list for other providers', async () => {
  renderStake({ ...nativeProtocol, provider: 'aave' });
  expect(screen.getByTestId('stake-form').textContent).toBe('WETH');
  expect(screen.queryByTestId('stake-skeleton')).toBeNull();
  await act(async () => Promise.resolve());
  expect(mockGetEarnAssetsList).not.toHaveBeenCalled();
});

it('ignores an older account response after switching accounts', async () => {
  let resolveOld: ((value: IEarnAssetsList) => void) | undefined;
  let resolveNew: ((value: IEarnAssetsList) => void) | undefined;
  mockGetEarnAssetsList
    .mockReturnValueOnce(
      new Promise<IEarnAssetsList>((resolve) => {
        resolveOld = resolve;
      }),
    )
    .mockReturnValueOnce(
      new Promise<IEarnAssetsList>((resolve) => {
        resolveNew = resolve;
      }),
    );
  const view = renderStake();
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(1));

  view.rerender(
    <StakeSection
      accountId="account-2"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
    />,
  );
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(2));
  expect(screen.getByTestId('stake-skeleton')).toBeTruthy();
  expect(screen.queryByTestId('stake-form')).toBeNull();

  await act(async () => resolveNew?.({ assets: [item(eth), item(weth)] }));
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('ETH'),
  );
  await act(async () => resolveOld?.({ assets: [item(weth), item(eth)] }));
  expect(screen.getByTestId('stake-form').textContent).toBe('ETH');
});

it('disables the modal confirm action while selecting an asset', async () => {
  let resolveAssets: ((value: IEarnAssetsList) => void) | undefined;
  mockGetEarnAssetsList.mockReturnValue(
    new Promise<IEarnAssetsList>((resolve) => {
      resolveAssets = resolve;
    }),
  );
  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      isInModalContext
    />,
  );
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(1));
  expect(screen.getByTestId('stake-skeleton')).toBeTruthy();
  expect(screen.getByTestId('modal-confirm').hasAttribute('disabled')).toBe(
    true,
  );
  expect(screen.queryByTestId('stake-form')).toBeNull();
  await act(async () => resolveAssets?.({ assets: [item(eth), item(weth)] }));
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('ETH'),
  );
  expect(screen.getByTestId('modal-confirm').hasAttribute('disabled')).toBe(
    false,
  );
});

it('keeps Native ETH selected and disabled through an asset error, then recovers on retry', async () => {
  const wrongWeth = {
    ...weth,
    address: '0x1111111111111111111111111111111111111111',
  };
  let failRefresh: ((reason: Error) => void) | undefined;
  const refreshedEth = { ...item(eth), balance: '2', balanceParsed: '2' };
  mockGetEarnAssetsList
    .mockResolvedValueOnce({ assets: [item(eth), item(wrongWeth)] })
    .mockReturnValueOnce(
      new Promise<IEarnAssetsList>((_resolve, reject) => {
        failRefresh = reject;
      }),
    )
    .mockResolvedValueOnce({ assets: [refreshedEth, item(weth)] });
  renderStake();

  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('ETH'),
  );
  const retry = await screen.findByTestId('stake-assets-retry');
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(true);
  fireEvent.click(retry);
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(screen.queryByTestId('stake-assets-retry')).toBeNull(),
  );
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(true);
  await act(async () => failRefresh?.(new Error('temporary asset failure')));
  await waitFor(() =>
    expect(screen.getByTestId('stake-assets-retry')).toBeTruthy(),
  );
  expect(screen.getByTestId('stake-form').textContent).toBe('ETH');
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(true);

  mockStakeRender.mockClear();
  fireEvent.click(screen.getByTestId('stake-assets-retry'));
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(3));
  await waitFor(() =>
    expect(screen.queryByTestId('stake-assets-retry')).toBeNull(),
  );
  expect(screen.getByTestId('stake-form').textContent).toBe('ETH');
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(false);
  const enabledEthRenders = mockStakeRender.mock.calls
    .map(([props]) => props)
    .filter(
      (props) =>
        props.tokenSymbol === 'ETH' &&
        !props.isDisabled &&
        !props.isStakeAssetLoading,
    );
  expect(enabledEthRenders.length).toBeGreaterThan(0);
  expect(enabledEthRenders.every((props) => props.balance === '2')).toBe(true);
});

it('does not reuse a previous account result after switching away and back', async () => {
  let resolveOther: ((value: IEarnAssetsList) => void) | undefined;
  let resolveCurrent: ((value: IEarnAssetsList) => void) | undefined;
  mockGetEarnAssetsList
    .mockResolvedValueOnce({ assets: [item(eth), item(weth)] })
    .mockReturnValueOnce(
      new Promise<IEarnAssetsList>((resolve) => {
        resolveOther = resolve;
      }),
    )
    .mockReturnValueOnce(
      new Promise<IEarnAssetsList>((resolve) => {
        resolveCurrent = resolve;
      }),
    );
  const view = renderStake();
  await waitFor(() =>
    expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(false),
  );
  view.rerender(
    <StakeSection
      accountId="account-2"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
    />,
  );
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(2));
  view.rerender(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
    />,
  );
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(3));
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(true);
  await act(async () => resolveCurrent?.({ assets: [item(eth), item(weth)] }));
  await waitFor(() =>
    expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(false),
  );
  await act(async () => resolveOther?.({ assets: [item(weth), item(eth)] }));
  expect(screen.getByTestId('stake-form').textContent).toBe('ETH');
});

it('ignores a late first request when the account returns to the same scope', async () => {
  let resolveOld: ((value: IEarnAssetsList) => void) | undefined;
  let resolveOther: ((value: IEarnAssetsList) => void) | undefined;
  let resolveCurrent: ((value: IEarnAssetsList) => void) | undefined;
  mockGetEarnAssetsList
    .mockReturnValueOnce(
      new Promise<IEarnAssetsList>((resolve) => {
        resolveOld = resolve;
      }),
    )
    .mockReturnValueOnce(
      new Promise<IEarnAssetsList>((resolve) => {
        resolveOther = resolve;
      }),
    )
    .mockReturnValueOnce(
      new Promise<IEarnAssetsList>((resolve) => {
        resolveCurrent = resolve;
      }),
    );
  const view = renderStake();
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(1));
  view.rerender(
    <StakeSection
      accountId="account-2"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
    />,
  );
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(2));
  view.rerender(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
    />,
  );
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(3));
  await act(async () =>
    resolveCurrent?.({
      assets: [{ ...item(eth), balanceParsed: '2' }, item(weth)],
    }),
  );
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('ETH'),
  );
  await act(async () =>
    resolveOld?.({
      assets: [item(weth), { ...item(eth), balanceParsed: '9' }],
    }),
  );
  await act(async () => resolveOther?.({ assets: [item(weth), item(eth)] }));
  expect(screen.getByTestId('stake-form').textContent).toBe('ETH');
  expect(mockStakeRender.mock.calls.at(-1)?.[0].balance).toBe('2');
});

it.each([
  ['equivalent list asset', item({ ...weth })],
  [
    'newer snapshot of a list asset',
    { ...item({ ...weth }), balance: '2', balanceParsed: '2' },
  ],
  [
    'asset missing from the previous list',
    item({ ...weth, symbol: 'stETH', address: '0xsteth' }),
  ],
])(
  'shows a manually selected %s without returning to skeleton',
  async (_description, selected) => {
    mockGetEarnAssetsList.mockResolvedValue({
      assets: [item(eth), item(weth)],
    });
    renderStake();
    await waitFor(() =>
      expect(screen.getByTestId('stake-form').textContent).toBe('ETH'),
    );
    fireEvent.click(screen.getByText('Select token'));
    expect(mockPushModal).toHaveBeenCalledTimes(1);
    act(() => mockPushModal.mock.calls[0]?.[1].params.onSelect(selected));
    expect(screen.queryByTestId('stake-skeleton')).toBeNull();
    expect(screen.getByTestId('stake-form').textContent).toBe(
      selected.info.symbol,
    );
    expect(mockStakeRender.mock.calls.at(-1)?.[0].balance).toBe(
      selected.balanceParsed,
    );
  },
);

it('waits for EtherFi assets and selects the entry token from the current vault', async () => {
  let resolveAssets: ((value: IEarnAssetsList) => void) | undefined;
  mockGetEarnAssetsList.mockReturnValue(
    new Promise<IEarnAssetsList>((resolve) => {
      resolveAssets = resolve;
    }),
  );
  renderStake({ ...nativeProtocol, provider: 'etherfi' });
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(1));
  expect(mockGetEarnAssetsList).toHaveBeenCalledWith(
    expect.objectContaining({ provider: 'etherfi', vault: 'vault' }),
  );
  expect(screen.getByTestId('stake-skeleton')).toBeTruthy();
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(true);

  await act(async () => resolveAssets?.({ assets: [item(eth), item(weth)] }));
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('WETH'),
  );
  expect(screen.queryByTestId('stake-skeleton')).toBeNull();
});

it('refreshes the selected EtherFi asset after a matching transaction confirmation', async () => {
  const usdc = {
    ...tokenInfo.token,
    symbol: 'USDC',
    address: '0xusdc',
    decimals: 6,
  };
  const usdt = {
    ...tokenInfo.token,
    symbol: 'USDT',
    address: '0xusdt',
    decimals: 6,
  };
  const original = { ...item(usdc), balanceParsed: '24.271469' };
  const updated = { ...item(usdc), balanceParsed: '23.271469' };
  mockGetEarnAssetsList
    .mockResolvedValueOnce({ assets: [item(usdt), original] })
    .mockResolvedValueOnce({ assets: [item(usdt), original] })
    .mockResolvedValue({ assets: [item(usdt), updated] });
  const view = render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: usdt }}
      protocolInfo={{ ...nativeProtocol, provider: 'etherfi', symbol: 'USDT' }}
    />,
  );
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('USDT'),
  );
  fireEvent.click(screen.getByText('Select token'));
  act(() => mockPushModal.mock.calls[0]?.[1].params.onSelect(original));
  expect(mockStakeRender.mock.calls.at(-1)?.[0]).toEqual(
    expect.objectContaining({ tokenSymbol: 'USDC', balance: '24.271469' }),
  );

  jest.useFakeTimers();
  try {
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: 'deposit',
        status: EDecodedTxStatus.Confirmed,
      });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(2);
    expect(mockGetEarnAssetsList).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceRefresh: true, accountId: 'account-1' }),
    );
    expect(mockStakeRender.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ tokenSymbol: 'USDC', balance: '24.271469' }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(7000);
    });
    expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(3);
    expect(mockGetEarnAssetsList).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceRefresh: true, accountId: 'account-1' }),
    );
    expect(mockStakeRender.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ tokenSymbol: 'USDC', balance: '23.271469' }),
    );
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('ignores confirmation events for another account or network', async () => {
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(weth)] });
  const view = renderStake({ ...nativeProtocol, provider: 'etherfi' });
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('WETH'),
  );
  jest.useFakeTimers();
  try {
    act(() => {
      for (const [accountId, networkId] of [
        ['account-2', 'evm--1'],
        ['account-1', 'evm--10'],
      ]) {
        appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
          accountId,
          networkId,
          txid: 'unrelated',
          status: EDecodedTxStatus.Confirmed,
        });
      }
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('keeps the selected asset and form visible while the confirmed balance refresh is pending', async () => {
  const usdc = {
    ...tokenInfo.token,
    symbol: 'USDC',
    address: '0xusdc',
    decimals: 6,
  };
  const usdt = {
    ...tokenInfo.token,
    symbol: 'USDT',
    address: '0xusdt',
    decimals: 6,
  };
  const original = { ...item(usdc), balanceParsed: '24.271469' };
  let resolveRefresh: (value: IEarnAssetsList) => void = () => undefined;
  mockGetEarnAssetsList
    .mockResolvedValueOnce({ assets: [item(usdt), original] })
    .mockReturnValueOnce(
      new Promise<IEarnAssetsList>((resolve) => {
        resolveRefresh = resolve;
      }),
    );
  mockStakeApproval.mockReturnValue({
    approve: { approveType: 'legacy', approveTarget: '0xspender' },
    error: false,
    retry: jest.fn(),
  });
  const view = render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: usdt }}
      protocolInfo={{ ...nativeProtocol, provider: 'etherfi', symbol: 'USDT' }}
    />,
  );
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('USDT'),
  );
  fireEvent.click(screen.getByText('Select token'));
  act(() => mockPushModal.mock.calls[0]?.[1].params.onSelect(original));
  expect(mockStakeRender.mock.calls.at(-1)?.[0].balance).toBe('24.271469');

  jest.useFakeTimers();
  try {
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: 'deposit',
        status: EDecodedTxStatus.Confirmed,
      });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('stake-skeleton')).toBeNull();
    expect(screen.getByTestId('stake-form').textContent).toBe('USDC');
    expect(mockStakeRender.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        tokenSymbol: 'USDC',
        balance: '24.271469',
        isStakeAssetLoading: false,
        isStakeAssetRefreshing: true,
      }),
    );

    await act(async () => {
      resolveRefresh({
        assets: [item(usdt), { ...item(usdc), balanceParsed: '23.271469' }],
      });
    });
    expect(screen.getByTestId('stake-form').textContent).toBe('USDC');
    expect(mockStakeRender.mock.calls.at(-1)?.[0].balance).toBe('23.271469');
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('shows an error and disables EtherFi submission if a balance refresh fails', async () => {
  mockGetEarnAssetsList
    .mockResolvedValueOnce({ assets: [item(weth)] })
    .mockRejectedValueOnce(new Error('offline'));
  mockStakeApproval.mockReturnValue({
    approve: { approveType: 'legacy', approveTarget: '0xspender' },
    error: false,
    retry: jest.fn(),
  });
  const view = renderStake({ ...nativeProtocol, provider: 'etherfi' });
  await waitFor(() =>
    expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(false),
  );
  jest.useFakeTimers();
  try {
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: 'deposit',
        status: EDecodedTxStatus.Confirmed,
      });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByTestId('stake-assets-retry')).toBeTruthy();
    expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(true);
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('requests a fresh asset list when returning after a confirmation was missed', async () => {
  const usdc = {
    ...tokenInfo.token,
    symbol: 'USDC',
    address: '0xusdc',
    decimals: 6,
  };
  const original = { ...item(usdc), balanceParsed: '24.271469' };
  const updated = { ...item(usdc), balanceParsed: '23.271469' };
  mockGetEarnAssetsList
    .mockResolvedValueOnce({ assets: [original] })
    .mockResolvedValueOnce({ assets: [updated] });
  const props = {
    accountId: 'account-1',
    networkId: 'evm--1',
    tokenInfo: { ...tokenInfo, token: usdc },
    protocolInfo: { ...nativeProtocol, provider: 'etherfi', symbol: 'USDC' },
  };
  const first = render(<StakeSection {...props} />);
  await waitFor(() =>
    expect(mockStakeRender.mock.calls.at(-1)?.[0].balance).toBe('24.271469'),
  );
  first.unmount();
  act(() => {
    appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
      accountId: 'account-1',
      networkId: 'evm--1',
      txid: 'deposit',
      status: EDecodedTxStatus.Confirmed,
    });
  });
  render(<StakeSection {...props} />);
  await waitFor(() =>
    expect(mockStakeRender.mock.calls.at(-1)?.[0].balance).toBe('23.271469'),
  );
  expect(mockGetEarnAssetsList).toHaveBeenLastCalledWith(
    expect.objectContaining({ forceRefresh: true, accountId: 'account-1' }),
  );
});

it('tracks the submitted EtherFi transaction with its original account and network', async () => {
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(weth)] });
  mockStakeApproval.mockReturnValue({
    approve: { approveType: 'legacy', approveTarget: '0xspender' },
    error: false,
    retry: jest.fn(),
  });
  mockHandleStake.mockImplementation(async (params) => {
    await params.onSubmitted?.('deposit-tx');
    return true;
  });
  renderStake({ ...nativeProtocol, provider: 'etherfi' });
  await waitFor(() =>
    expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(false),
  );
  const onConfirm = mockConfirmStake.mock.calls.at(-1)?.[1];
  if (!onConfirm)
    throw new OneKeyLocalError('Stake confirmation is unavailable');
  await act(async () => {
    await onConfirm({ amount: '1', taskAccountAddress: '0xowner' });
  });
  expect(mockWaitForTxFinalStatus).toHaveBeenCalledWith(
    expect.objectContaining({
      accountId: 'account-1',
      networkId: 'evm--1',
      txid: 'deposit-tx',
      expectedAccountAddress: '0xowner',
      signal: expect.any(AbortSignal),
    }),
  );
});

it('uses the current campaign attribution when confirming a stake', async () => {
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(weth)] });
  mockStakeApproval.mockReturnValue({
    approve: { approveType: 'legacy', approveTarget: '0xspender' },
    error: false,
    retry: jest.fn(),
  });
  mockHandleStake.mockResolvedValue(true);
  const provider = { ...nativeProtocol, provider: 'etherfi' };
  const view = render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={provider}
      utm={{ utmSource: 'first' }}
    />,
  );
  await waitFor(() =>
    expect(view.getByTestId('confirm').hasAttribute('disabled')).toBe(false),
  );
  view.rerender(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={provider}
      utm={{ utmSource: 'second' }}
    />,
  );
  const onConfirm = mockConfirmStake.mock.calls.at(-1)?.[1];
  if (!onConfirm)
    throw new OneKeyLocalError('Stake confirmation is unavailable');
  await act(async () => {
    await onConfirm({ amount: '1', taskAccountAddress: '0xowner' });
  });
  expect(mockHandleStake).toHaveBeenCalledWith(
    expect.objectContaining({ utm: { utmSource: 'second' } }),
  );
});

it('does not apply a confirmation refresh to a different account', async () => {
  let resolveOld: (value: IEarnAssetsList) => void = () => undefined;
  mockGetEarnAssetsList
    .mockResolvedValueOnce({ assets: [item(weth)] })
    .mockReturnValueOnce(
      new Promise<IEarnAssetsList>((resolve) => {
        resolveOld = resolve;
      }),
    )
    .mockResolvedValue({ assets: [{ ...item(weth), balanceParsed: '8' }] });
  const provider = { ...nativeProtocol, provider: 'etherfi' };
  const view = renderStake(provider);
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('WETH'),
  );
  jest.useFakeTimers();
  try {
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: 'deposit',
        status: EDecodedTxStatus.Confirmed,
      });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(2);
    view.rerender(
      <StakeSection
        accountId="account-2"
        networkId="evm--1"
        tokenInfo={tokenInfo}
        protocolInfo={provider}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(3);
    await act(async () =>
      resolveOld({ assets: [{ ...item(weth), balanceParsed: '99' }] }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(7000);
    });
    expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(3);
    expect(mockStakeRender.mock.calls.at(-1)?.[0].balance).toBe('8');
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('keeps loaded assets when an account render is abandoned', async () => {
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  const suspended = new Promise<never>(() => undefined);
  let suspendedRenders = 0;
  let setAccount: (accountId: string) => void = () => undefined;
  let rerenderCurrent: () => void = () => undefined;
  const SuspendOtherAccount = ({ accountId }: { accountId: string }) => {
    if (accountId === 'account-2') {
      suspendedRenders += 1;
      throw suspended;
    }
    return null;
  };
  const Harness = () => {
    const [accountId, updateAccount] = useState('account-1');
    const [, updateTick] = useState(0);
    setAccount = updateAccount;
    rerenderCurrent = () => updateTick((tick) => tick + 1);
    return (
      <Suspense fallback={<span>Loading</span>}>
        <StakeSection
          accountId={accountId}
          networkId="evm--1"
          tokenInfo={tokenInfo}
          protocolInfo={nativeProtocol}
        />
        <SuspendOtherAccount accountId={accountId} />
      </Suspense>
    );
  };
  render(<Harness />);
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('ETH'),
  );
  act(() => startTransition(() => setAccount('account-2')));
  expect(suspendedRenders).toBeGreaterThan(0);
  act(() => setAccount('account-1'));
  act(() => rerenderCurrent());
  expect(screen.getByTestId('stake-form').textContent).toBe('ETH');
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(false);
  expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(1);
});

it('passes the resolved address only for the matching action account and network', () => {
  mockGetEarnAssetsList.mockResolvedValue({ assets: [] });
  const earnAccount: NonNullable<IProtocolInfo['earnAccount']> = {
    accountId: 'account-1',
    networkId: 'evm--1',
    accountAddress: '0xabc',
    account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
  };
  const { rerender } = renderStake({ ...nativeProtocol, earnAccount });
  const expected = {
    accountId: 'account-1',
    networkId: 'evm--1',
    accountAddress: '0xabc',
  };
  expect(mockBorrowSupplyScope).toHaveBeenLastCalledWith(expected);
  expect(mockBorrowBorrowScope).toHaveBeenLastCalledWith(expected);
  rerender(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={{
        ...nativeProtocol,
        earnAccount: { ...earnAccount, accountId: 'other' },
      }}
    />,
  );
  expect(mockBorrowSupplyScope).toHaveBeenLastCalledWith({
    ...expected,
    accountAddress: undefined,
  });
  expect(mockBorrowBorrowScope).toHaveBeenLastCalledWith({
    ...expected,
    accountAddress: undefined,
  });
});

it.each([true, false])(
  'preserves a newer cached Permit after submission with workflow=%s',
  async (hasWorkflow) => {
    let permitCache: string | undefined = 'old-signature';
    let finishRecording: () => void = () => undefined;
    const recording = new Promise<void>((resolve) => {
      finishRecording = resolve;
    });
    mockRemovePermitCache.mockImplementation(
      (params: { expectedSignature?: string }) => {
        if (
          params.expectedSignature === undefined ||
          params.expectedSignature === permitCache
        )
          permitCache = undefined;
      },
    );
    const handoff: IStakeWorkflowHandoff = {
      accountAddress: '0xowner',
      isResultCurrent: () => true,
      onSubmitted: () => {
        mockRemovePermitCache({ expectedSignature: 'old-signature' });
      },
      register: async () => true,
    };
    mockHandleStake.mockImplementation(async (params) => {
      params.workflowHandoff?.onSubmitted();
      await params.onSubmitted?.('stake-tx');
      await recording;
      params.onSuccess?.([]);
      return true;
    });
    mockGetEarnAssetsList.mockResolvedValue({ assets: [item(weth)] });
    renderStake({ ...nativeProtocol, provider: 'morpho' });
    await waitFor(() => expect(mockConfirmStake).toHaveBeenCalled());
    const onConfirm = mockConfirmStake.mock.calls.at(-1)?.[1];
    expect(onConfirm).toBeDefined();
    if (!onConfirm)
      throw new OneKeyLocalError('Stake confirmation is unavailable');
    let pending: Promise<boolean> | undefined;
    await act(async () => {
      pending = onConfirm({
        amount: '1',
        approveType: EApproveType.Permit,
        permitSignature: 'old-signature',
        ...(hasWorkflow ? { workflowHandoff: handoff } : undefined),
      });
      await Promise.resolve();
    });
    expect(mockHandleStake).toHaveBeenCalledTimes(1);
    expect(permitCache).toBeUndefined();
    permitCache = 'new-signature';
    await act(async () => {
      finishRecording();
      await pending;
    });
    expect(permitCache).toBe('new-signature');
    expect(mockRemovePermitCache).toHaveBeenCalledTimes(1);
  },
);

it.each(['succeeded', 'pending', 'remoteUnknown'] as const)(
  'shows the correct manage form after restoring a %s deposit recording',
  async (status) => {
    const provider = { ...nativeProtocol, provider: 'etherfi' };
    const ownerKey = getDepositTaskOwnerKey({
      accountId: 'account-1',
      networkId: 'evm--1',
      provider: 'etherfi',
      vault: 'vault',
    });
    const task = createDepositTask({
      taskId: `manage-${status}`,
      identity: {
        accountId: 'account-1',
        accountAddress: '0xowner',
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: 'vault',
        inputTokenAddress: '',
        depositTokenAddress: EthereumWETH,
        amount: '2',
        spenderAddress: '0xspender',
      },
      steps: [{ id: 'deposit', kind: 'deposit' }],
    });
    const state = createDepositTaskState({
      ...task,
      currentStepIndex: 1,
      steps: [
        {
          ...task.steps[0],
          attemptId: 'attempt',
          status: { type: 'handedOff', txid: 'tx' },
        },
      ],
      recording: { txid: 'tx', status },
    });
    const token = depositTaskRegistry.reserve(ownerKey, state);
    expect(token).toBeDefined();
    if (!token) return;
    const handle = {
      taskState: state,
      getTask: state.getTask,
      isExecutionCurrent: () => false,
      run: jest.fn(async () => undefined),
      retry: jest.fn(async () => undefined),
      retryStatus: jest.fn(async () => undefined),
      cancel: jest.fn(),
      dispose: jest.fn(),
      subscribeRecovery: jest.fn(() => () => undefined),
      retryDetachedRecording: jest.fn(async () => undefined),
    };
    expect(
      depositTaskRegistry.retainRecordingHandle(ownerKey, token, handle),
    ).toBe(true);
    expect(depositTaskRegistry.detach(ownerKey, token, handle)).toBe(true);
    try {
      mockStakeApproval.mockReturnValue({
        approve: { approveType: 'legacy', approveTarget: '0xspender' },
        error: false,
        retry: jest.fn(),
      });
      mockGetEarnAssetsList.mockResolvedValue({
        assets: [item(weth), item(eth)],
      });
      const onTaskRecoveryComplete = jest.fn();
      const view = renderStake(provider, onTaskRecoveryComplete);
      if (status === 'succeeded') {
        await waitFor(() =>
          expect(depositTaskRegistry.find(ownerKey)).toBeUndefined(),
        );
        await waitFor(() =>
          expect(screen.getByTestId('stake-form').textContent).toBe('WETH'),
        );
        expect(screen.queryByTestId('retained-task')).toBeNull();
        await waitFor(() =>
          expect(onTaskRecoveryComplete).toHaveBeenCalledTimes(1),
        );
      } else {
        await waitFor(() =>
          expect(mockRetainedStakeForm).toHaveBeenLastCalledWith(
            expect.objectContaining({ state }),
          ),
        );
        expect(screen.queryByTestId('recovery-blocked')).toBeNull();
        expect(screen.queryByTestId('retained-task')).toBeNull();
        expect(screen.getByTestId('stake-form').textContent).toBe('ETH');
        expect(depositTaskRegistry.find(ownerKey)?.state).toBe(state);
        expect(onTaskRecoveryComplete).not.toHaveBeenCalled();
      }
      view.unmount();
    } finally {
      depositTaskRegistry.release(ownerKey, token);
    }
  },
);

it('opens a fresh manage form after leaving an approved unsent deposit', async () => {
  const provider = { ...nativeProtocol, provider: 'etherfi' };
  const ownerKey = getDepositTaskOwnerKey({
    accountId: 'account-1',
    networkId: 'evm--1',
    provider: 'etherfi',
    vault: 'vault',
  });
  const task = createDepositTask({
    taskId: 'manage-approved-old',
    identity: {
      accountId: 'account-1',
      accountAddress: '0xowner',
      networkId: 'evm--1',
      provider: 'etherfi',
      vault: 'vault',
      inputTokenAddress: '',
      depositTokenAddress: EthereumWETH,
      amount: '2',
      spenderAddress: '0xspender',
    },
    steps: [
      { id: 'approve', kind: 'approve' },
      { id: 'deposit', kind: 'deposit' },
    ],
  });
  const state = createDepositTaskState({
    ...task,
    currentStepIndex: 1,
    steps: [
      {
        ...task.steps[0],
        attemptId: 'approve',
        status: { type: 'succeeded', txid: 'approval-tx' },
      },
      { ...task.steps[1], attemptId: 'deposit', status: { type: 'cancelled' } },
    ],
  });
  const token = depositTaskRegistry.reserve(ownerKey, state);
  expect(token).toBeDefined();
  if (!token) return;
  const handle = {
    taskState: state,
    getTask: state.getTask,
    isExecutionCurrent: () => false,
    run: jest.fn(async () => undefined),
    retry: jest.fn(async () => undefined),
    retryStatus: jest.fn(async () => undefined),
    cancel: jest.fn(),
    dispose: jest.fn(),
    subscribeRecovery: jest.fn(() => () => undefined),
    retryDetachedRecording: jest.fn(async () => undefined),
  };
  expect(
    depositTaskRegistry.retainRecordingHandle(ownerKey, token, handle),
  ).toBe(true);
  expect(depositTaskRegistry.detach(ownerKey, token, handle)).toBe(true);
  let freshToken: symbol | undefined;
  try {
    mockStakeApproval.mockReturnValue({
      approve: { approveType: 'legacy', approveTarget: '0xspender' },
      error: false,
      retry: jest.fn(),
    });
    mockGetEarnAssetsList.mockResolvedValue({
      assets: [item(weth), item(eth)],
    });
    const view = renderStake(provider);
    await waitFor(() =>
      expect(depositTaskRegistry.find(ownerKey)).toBeUndefined(),
    );
    await waitFor(() =>
      expect(screen.getByTestId('stake-form').textContent).toBe('WETH'),
    );
    expect(screen.queryByTestId('retained-task')).toBeNull();
    expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: 'Select token' })).toBeTruthy();
    const freshTask = createDepositTask({
      taskId: 'manage-new',
      identity: {
        ...task.identity,
        amount: '3',
        inputTokenAddress: EthereumWETH,
      },
      steps: [{ id: 'deposit', kind: 'deposit' }],
    });
    freshToken = depositTaskRegistry.reserve(
      ownerKey,
      createDepositTaskState(freshTask),
    );
    expect(freshToken).toBeDefined();
    view.unmount();
  } finally {
    depositTaskRegistry.release(ownerKey, freshToken ?? token);
  }
});

it('waits for EtherFi assets and selects the entry token from the current vault (release coverage)', async () => {
  let resolveAssets: ((value: IEarnAssetsList) => void) | undefined;
  mockGetEarnAssetsList.mockReturnValue(
    new Promise<IEarnAssetsList>((resolve) => {
      resolveAssets = resolve;
    }),
  );
  renderStake({ ...nativeProtocol, provider: 'etherfi' });
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(1));
  expect(mockGetEarnAssetsList).toHaveBeenCalledWith(
    expect.objectContaining({ provider: 'etherfi', vault: 'vault' }),
  );
  expect(screen.getByTestId('stake-skeleton')).toBeTruthy();
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(true);

  await act(async () => resolveAssets?.({ assets: [item(eth), item(weth)] }));
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('WETH'),
  );
  expect(screen.queryByTestId('stake-skeleton')).toBeNull();
});

it('keeps loaded assets when an account render is abandoned (release coverage)', async () => {
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  const suspended = new Promise<never>(() => undefined);
  let suspendedRenders = 0;
  let setAccount: (accountId: string) => void = () => undefined;
  let rerenderCurrent: () => void = () => undefined;
  const SuspendOtherAccount = ({ accountId }: { accountId: string }) => {
    if (accountId === 'account-2') {
      suspendedRenders += 1;
      throw suspended;
    }
    return null;
  };
  const Harness = () => {
    const [accountId, updateAccount] = useState('account-1');
    const [, updateTick] = useState(0);
    setAccount = updateAccount;
    rerenderCurrent = () => updateTick((tick) => tick + 1);
    return (
      <Suspense fallback={<span>Loading</span>}>
        <StakeSection
          accountId={accountId}
          networkId="evm--1"
          tokenInfo={tokenInfo}
          protocolInfo={nativeProtocol}
        />
        <SuspendOtherAccount accountId={accountId} />
      </Suspense>
    );
  };
  render(<Harness />);
  await waitFor(() =>
    expect(screen.getByTestId('stake-form').textContent).toBe('ETH'),
  );
  act(() => startTransition(() => setAccount('account-2')));
  expect(suspendedRenders).toBeGreaterThan(0);
  act(() => setAccount('account-1'));
  act(() => rerenderCurrent());
  expect(screen.getByTestId('stake-form').textContent).toBe('ETH');
  expect(screen.getByTestId('confirm').hasAttribute('disabled')).toBe(false);
  expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(1);
});

it.each(['fresh', 'empty', 'missing'] as const)(
  'uses the final deposit preparation for the receipt when rewards are %s',
  async (variant) => {
    const onSuccess = jest.fn();
    const preview = {
      label: 'Annual earnings',
      values: [{ main: '0.01 USDT' }],
    };
    const fresh = {
      label: 'Annual earnings',
      values: [{ main: '0.01088 USDT', suffix: '$0.01' }],
    };
    const finalOutcome = { fresh, empty: null, missing: undefined }[variant];
    mockHandleStake.mockImplementation(async (params) => {
      await params.directDepositTask?.prepareDeposit(
        new AbortController().signal,
      );
      params.onSuccess?.([]);
      return true;
    });
    render(
      <StakeSection
        accountId="account-1"
        networkId="evm--1"
        tokenInfo={tokenInfo}
        protocolInfo={{ ...nativeProtocol, provider: 'morpho' }}
        onSuccess={onSuccess}
      />,
    );
    await waitFor(() => expect(mockConfirmStake).toHaveBeenCalled());
    const onConfirm = mockConfirmStake.mock.calls.at(-1)?.[1];
    if (!onConfirm) throw new OneKeyLocalError('Missing deposit callback');
    await act(async () => {
      await onConfirm({
        amount: '1',
        taskAccountAddress: '0xowner',
        receiptOutcome: preview,
        directDepositTask: {
          token: tokenInfo.token,
          spenderAddress: '0xspender',
          requiresAllowanceReset: false,
          confirmReset: async () => true,
          prepareDeposit: async () => ({
            type: 'confirm',
            receiptOutcome: finalOutcome,
          }),
        },
      });
    });
    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        receiptOutcome:
          finalOutcome === undefined ? preview : (finalOutcome ?? undefined),
      }),
    );
  },
);

it('keeps deposit completion for a replayed payload', async () => {
  const onSuccess = jest.fn();
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(weth)] });
  mockHandleStake.mockResolvedValue(true);
  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={{ ...nativeProtocol, provider: 'morpho' }}
      onSuccess={onSuccess}
    />,
  );
  await waitFor(() => expect(mockConfirmStake).toHaveBeenCalled());
  const onConfirm = mockConfirmStake.mock.calls.at(-1)?.[1];
  if (!onConfirm) throw new OneKeyLocalError('Missing deposit callback');
  await act(async () => {
    await onConfirm({ amount: '1', taskAccountAddress: '0xowner' });
  });
  const onSubmitted = mockHandleStake.mock.calls.at(-1)?.[0].onSuccess;
  act(() => {
    onSubmitted?.([
      {
        signedTx: { txid: '0xold', isReplayedPayload: true },
        decodedTx: {
          status: EDecodedTxStatus.Pending,
          accountId: 'account-1',
          networkId: 'evm--1',
        },
      },
    ] as import('@onekeyhq/shared/types/tx').ISendTxOnSuccessData[]);
  });
  expect(onSuccess).toHaveBeenCalledWith(
    expect.objectContaining({ amount: '1' }),
  );
});

it('submits Aave supply with the frozen account and market', async () => {
  mockBorrowContext = {
    isBorrow: true,
    isEarn: false,
    borrowApiParams: {
      networkId: 'evm--1',
      accountId: 'account-1',
      provider: 'aave',
      marketAddress: '0xmarket',
      reserveAddress: '0xreserve',
      action: 'supply',
    },
  };
  mockBorrowSupply.mockResolvedValue(true);
  const earnAccount: NonNullable<IProtocolInfo['earnAccount']> = {
    accountId: 'account-1',
    networkId: 'evm--1',
    accountAddress: '0xowner',
    account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
  };
  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={{ ...nativeProtocol, provider: 'aave', earnAccount }}
      useBorrowApi
      borrowMarketAddress="0xmarket"
      borrowReserveAddress="0xreserve"
      borrowAction="supply"
    />,
  );
  await waitFor(() => expect(mockBorrowConfirm).toHaveBeenCalled());
  const onConfirm = mockBorrowConfirm.mock.calls.at(-1)?.[0];
  if (!onConfirm) throw new OneKeyLocalError('Missing supply callback');
  await act(async () => {
    await onConfirm({ amount: '1', accountAddress: '0xowner' });
  });
  const params = mockBorrowSupply.mock.calls.at(-1)?.[0];
  expect(params).toEqual(
    expect.objectContaining({
      provider: 'aave',
      marketAddress: '0xmarket',
      reserveAddress: '0xreserve',
    }),
  );
});

it('passes the external form owner capability into the supply transaction', async () => {
  const externalAccountId = 'external--wc--test--0';
  mockBorrowContext = {
    isBorrow: true,
    isEarn: false,
    borrowApiParams: {
      networkId: 'evm--1',
      accountId: externalAccountId,
      provider: 'aave',
      marketAddress: '0xmarket',
      reserveAddress: '0xreserve',
      action: 'supply',
    },
  };
  const pending = Promise.withResolvers<boolean>();
  mockBorrowSupply.mockReturnValue(pending.promise);
  const earnAccount: NonNullable<IProtocolInfo['earnAccount']> = {
    accountId: externalAccountId,
    networkId: 'evm--1',
    accountAddress: '0xowner',
    account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
  };
  render(
    <StakeSection
      accountId={externalAccountId}
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={{ ...nativeProtocol, provider: 'aave', earnAccount }}
      useBorrowApi
      borrowMarketAddress="0xmarket"
      borrowReserveAddress="0xreserve"
      borrowAction="supply"
    />,
  );
  await waitFor(() => expect(mockBorrowConfirm).toHaveBeenCalled());
  const onConfirm = mockBorrowConfirm.mock.lastCall?.[0];
  if (!onConfirm) throw new OneKeyLocalError('Missing supply callback');
  let intentCurrent = true;
  let submission: Promise<boolean> | undefined;
  await act(async () => {
    submission = onConfirm({
      amount: '1',
      accountAddress: '0xowner',
      isSubmitCurrent: () => intentCurrent,
    });
    await Promise.resolve();
  });
  const params = mockBorrowSupply.mock.lastCall?.[0];
  expect(params?.isActionCurrent?.()).toBe(true);
  intentCurrent = false;
  expect(params?.isActionCurrent?.()).toBe(false);
  intentCurrent = true;
  await act(async () => {
    pending.resolve(true);
    await submission;
  });
  intentCurrent = false;
  expect(params?.isActionCurrent?.()).toBe(true);
  mockPayOwner.isCurrent = () => false;
  expect(params?.isActionCurrent?.()).toBe(false);
});

it('blocks direct supply while the selected catalog offer is unavailable and restores it on recovery', () => {
  mockBorrowContext = {
    isBorrow: true,
    isEarn: false,
    borrowApiParams: {
      networkId: 'evm--1',
      accountId: 'account-1',
      provider: 'aave',
      marketAddress: '0xmarket',
      reserveAddress: '0xreserve',
      action: 'supply',
    },
  };
  const draw = (unavailable: boolean) => (
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={{ ...nativeProtocol, provider: 'aave' }}
      useBorrowApi
      borrowMarketAddress="0xmarket"
      borrowReserveAddress="0xreserve"
      borrowAction="supply"
      footerActionOverride={
        unavailable
          ? {
              text: 'Unavailable',
              onPress: jest.fn(),
              disabled: true,
              allowStatusQuery: true,
              isCatalogOfferUnavailable: true,
            }
          : undefined
      }
    />
  );
  const view = render(draw(false));
  expect(mockBorrowConfirm.mock.lastCall?.[0]).toEqual(expect.any(Function));
  view.rerender(draw(true));
  expect(mockBorrowHandoff.mock.lastCall?.[0].isDisabled).toBe(true);
  expect(mockBorrowConfirm.mock.lastCall?.[0]).toBeUndefined();
  view.rerender(draw(false));
  expect(mockBorrowHandoff.mock.lastCall?.[0].isDisabled).toBeFalsy();
  expect(mockBorrowConfirm.mock.lastCall?.[0]).toEqual(expect.any(Function));
});

// A loan's one-action window keeps the amount while the wallet is open:
// closed without signing, the supply form is as it was
it.each<[string, boolean]>([
  ['keeps', true],
  ['clears', false],
])(
  '%s the submitted supply amount (loan window: %s)',
  (_verb, isEarnLending) => {
    mockBorrowContext = {
      isBorrow: true,
      isEarn: false,
      borrowApiParams: {
        networkId: 'evm--1',
        accountId: 'account-1',
        provider: 'aave',
        marketAddress: '0xmarket',
        reserveAddress: '0xreserve',
        action: 'supply',
      },
    };
    render(
      <StakeSection
        accountId="account-1"
        networkId="evm--1"
        tokenInfo={tokenInfo}
        protocolInfo={{ ...nativeProtocol, provider: 'aave' }}
        useBorrowApi
        borrowMarketAddress="0xmarket"
        borrowReserveAddress="0xreserve"
        borrowAction="supply"
        isEarnLending={isEarnLending}
      />,
    );
    expect(mockBorrowHandoff.mock.lastCall?.[0].preserveSubmittedAmount).toBe(
      isEarnLending,
    );
  },
);

it('shows Pay with with no picker where only the deposit token pays', async () => {
  mockPayCanPickOther = false;
  mockPayToken = {
    key: 'eth',
    token: { ...eth, $key: 'eth' },
    accountId: 'hd-1--0',
    networkId: 'evm--1',
    amount: '5',
    fiatValueUsd: '5',
    priceUsd: '1',
    isDepositToken: true,
  };
  mockPayHeldTokens = [mockPayToken];
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  render(
    <StakeSection
      accountId="hd-1--0"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      payWith={{ acrossNetworks: true }}
    />,
  );
  await waitFor(() => expect(screen.getByTestId('stake-form')).toBeTruthy());
  expect(screen.queryByText('Select token')).toBeNull();
  expect(mockPushModal).not.toHaveBeenCalled();
});

it.each([true, false])(
  'binds the USD.AI USDC route to the current payer and forwards the action lock (%s)',
  async (locked) => {
    const networkId = 'evm--42161';
    const asset = {
      networkId,
      uniqueKey: `${networkId}--${ArbitrumUSDai}`,
      decimals: 18,
      isNative: false,
      logoURI: '',
      riskLevel: 0,
      coingeckoId: 'usdai',
      totalSupply: '1000',
      address: ArbitrumUSDai,
      symbol: 'USDai',
      name: 'USDai',
    };
    mockPayToken = {
      key: 'other',
      token: {
        ...weth,
        address: ArbitrumUSDC,
        symbol: 'USDC',
        networkId,
        decimals: 6,
        $key: 'other',
      },
      networkId,
      accountId: 'account-1',
      amount: '100',
      fiatValueUsd: '100',
      priceUsd: '1',
      isDepositToken: false,
    };
    mockPayHeldTokens = [mockPayToken];
    mockGetEarnAssetsList.mockResolvedValue({ assets: [item(asset)] });
    const earnAccount = {
      accountId: 'account-1',
      networkId,
      accountAddress: '0xowner',
      account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
    };
    render(
      <StakeSection
        accountId="account-1"
        networkId={networkId}
        tokenInfo={{ ...tokenInfo, token: asset }}
        protocolInfo={{
          ...nativeProtocol,
          networkId,
          provider: 'usdai',
          vault: ArbitrumSUSDai,
          symbol: 'USDai',
          earnAccount,
        }}
        footerActionOverride={
          locked
            ? { disabled: true, text: 'Deposit', onPress: jest.fn() }
            : undefined
        }
        payWith={{ selectedKey: 'usdai-usdc', onSelectedKeyChange: jest.fn() }}
      />,
    );
    await waitFor(() => expect(mockUsdRender).toHaveBeenCalled());
    const props = mockUsdRender.mock.lastCall?.[0];
    expect(Boolean(props?.isDisabled)).toBe(locked);
    expect(props?.beforeSwap).toEqual(expect.any(Function));
    expect(props?.payToken).toMatchObject({
      accountId: 'account-1',
      networkId,
      amount: '100',
    });
    if (!locked) {
      mockReadHeldFunding.mockResolvedValueOnce({ status: 'submitted' });
      expect(await props?.beforeSwap()).toBe(false);
      expect(await props?.beforeSwap()).toBe(true);
      expect(mockCheckAmount).not.toHaveBeenCalled();

      const common = {
        accountId: 'account-1',
        networkId,
        provider: 'usdai',
        protocolVault: ArbitrumSUSDai,
        symbol: 'USDai',
        action: 'stake',
      };
      const mint = {
        stakeType: 'mint',
        inputTokenAddress: ArbitrumPYUSD,
      } as const;
      const stake = {
        stakeType: 'normal',
        inputTokenAddress: ArbitrumUSDai,
      } as const;
      mockCheckAmount.mockResolvedValueOnce({ code: 0, data: { alerts: [] } });
      expect(await props?.validateStakeAmount('89.123456', mint)).toBe(true);
      mockCheckAmount.mockResolvedValueOnce({
        code: 0,
        data: { alerts: [{ text: { text: 'limit' } }] },
      });
      expect(
        await props?.validateStakeAmount('88.000000000000000001', stake),
      ).toBe(false);
      expect(mockCheckAmount).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          ...common,
          ...mint,
          amount: '89.123456',
        }),
      );
      expect(mockCheckAmount).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          ...common,
          ...stake,
          amount: '88.000000000000000001',
        }),
      );
      expect(mockToastError).toHaveBeenLastCalledWith({ title: 'limit' });
    }
  },
);

it.each([
  ['evm--42161', '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9', 'USDT'],
  ['evm--42161', '0x1111111111111111111111111111111111111111', 'USDC'],
  ['evm--1', ArbitrumUSDC, 'USDC'],
])(
  'prevents unchecked funding from %s %s (%s) for USD.AI',
  async (source, address, symbol) => {
    const networkId = 'evm--42161';
    const asset = {
      ...tokenInfo.token,
      networkId,
      address: ArbitrumUSDai,
      symbol: 'USDai',
      name: 'USDai',
      isNative: false,
      decimals: 18,
    };
    const deposit = {
      key: 'deposit',
      token: { ...asset, $key: 'deposit' },
      networkId,
      accountId: 'account-1',
      amount: '100',
      fiatValueUsd: '100',
      priceUsd: '1',
      isDepositToken: true,
    };
    const other = {
      ...deposit,
      key: 'other',
      networkId: source,
      token: {
        ...deposit.token,
        $key: 'other',
        networkId: source,
        address,
        symbol,
        decimals: 6,
      },
      isDepositToken: false,
    };
    mockPayToken = other;
    mockPayHeldTokens = [other, deposit];
    mockAvailablePayTokens = mockPayHeldTokens;
    mockGetEarnAssetsList.mockResolvedValue({ assets: [item(asset)] });
    const onSelectedKeyChange = jest.fn();
    const form = (selectedKey?: string) => (
      <StakeSection
        accountId="account-1"
        networkId={networkId}
        tokenInfo={{ ...tokenInfo, token: asset }}
        protocolInfo={{
          ...nativeProtocol,
          networkId,
          provider: 'usdai',
          vault: ArbitrumSUSDai,
          symbol: 'USDai',
        }}
        payWith={{ acrossNetworks: true, selectedKey, onSelectedKeyChange }}
      />
    );
    const view = render(form(other.key));
    await waitFor(() =>
      expect(screen.getByTestId('stake-form').textContent).toBe('USDai'),
    );
    expect(mockSwapRender).not.toHaveBeenCalled();
    expect(mockUsdRender).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Select token'));
    const params = mockPushModal.mock.lastCall?.[1].params;
    expect(params).toMatchObject({ usdAiOnly: true, acrossNetworks: false });
    await act(async () =>
      params?.onSelect({
        networkId: source,
        contractAddress: address,
        symbol,
        decimals: 6,
        isNative: false,
      }),
    );
    expect(onSelectedKeyChange).not.toHaveBeenCalled();
    expect(mockRememberPickedPayToken).not.toHaveBeenCalled();
    expect(
      mockPushModal.mock.calls.filter(
        (call) => call[0] === EModalRoutes.SwapModal,
      ),
    ).toHaveLength(0);
    await act(async () => view.rerender(form()));
    await waitFor(() =>
      expect(screen.getByTestId('stake-form').textContent).toBe('USDai'),
    );
  },
);
