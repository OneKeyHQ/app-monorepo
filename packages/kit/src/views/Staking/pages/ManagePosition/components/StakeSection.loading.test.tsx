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
let mockPayFreshLoaded: boolean | undefined;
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
      fundingAssetGuard?: { available: boolean; isCurrent: () => boolean };
      isPaymentSelectionBlocked?: boolean;
      depositToken?: {
        symbol: string;
        address: string;
        decimals: number;
        isNative?: boolean;
      };
      summaryRequest?: unknown;
      onOpenPayWith?: () => void;
      beforeSwap?: (amount: string, quotedAmount?: string) => Promise<boolean>;
      beforeTransfer?: (
        amount: string,
        quotedAmount?: string,
      ) => Promise<boolean>;
      onTransferHold?: (
        payToken:
          | import('@onekeyhq/kit/src/views/Earn/pages/EarnRouter/earnRouter.utils').IEarnRouterPayToken
          | undefined,
      ) => void;
      onSwapHold?: (isHeld: boolean) => void;
      onAmountChange?: (value: string) => void;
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
      isFreshLoaded: mockPayFreshLoaded ?? mockPayLoaded,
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
const mockPushModal = jest.fn<
  void,
  [
    unknown,
    {
      params: {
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
    serviceNetwork: { getNetworkSafe: jest.fn(async () => undefined) },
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
  default: () => ({ pushModal: mockPushModal }),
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
  BinanceSmartChainUSDT,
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
import type {
  IEarnAssetsList,
  IEarnTokenInfo,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';
import { EApproveType } from '@onekeyhq/shared/types/staking';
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
  mockPayFreshLoaded = undefined;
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

async function renderVaultFunding(
  protocol: Partial<IProtocolInfo> = {},
  bridge = false,
  destination = { networkId: 'evm--1', address: EthereumUSDT, decimals: 6 },
) {
  const networkId = bridge ? 'evm--42161' : 'evm--1';
  mockPayToken = {
    key: 'usdc',
    token: {
      ...weth,
      $key: 'usdc',
      name: 'USDC',
      networkId,
      address: bridge ? ArbitrumUSDC : EthereumUSDC,
      symbol: 'USDC',
      decimals: 6,
    },
    accountId: 'account-1',
    networkId,
    amount: '10',
    fiatValueUsd: '10',
    priceUsd: '1',
    isDepositToken: false,
  };
  mockCheckAmount.mockResolvedValue({
    code: 70_006,
    message: 'Insufficient USDT',
  });
  render(
    <StakeSection
      accountId="account-1"
      networkId={destination.networkId}
      tokenInfo={{
        ...tokenInfo,
        token: {
          ...tokenInfo.token,
          address: destination.address,
          symbol: 'USDT',
          name: 'USDT',
          decimals: destination.decimals,
        },
        balanceParsed: '0.5',
      }}
      protocolInfo={{
        ...nativeProtocol,
        provider: 'morpho',
        symbol: 'USDT',
        earnAccount: { ...fundingAccount, networkId: destination.networkId },
        ...protocol,
      }}
      payWith={{ acrossNetworks: bridge }}
    />,
  );
  await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
  return mockSwapRender.mock.lastCall?.[0];
}

it.each(['beforeSwap', 'beforeTransfer'] as const)(
  'defers the Morpho destination balance check until USDT arrives (%s)',
  async (stage) => {
    const form = await renderVaultFunding({}, stage === 'beforeTransfer');
    expect(form).not.toHaveProperty('transferLimits.minimumDeposit');
    expect(await form?.[stage]?.('5.009604')).toBe(true);
    expect(mockEnsureRiskAccepted).toHaveBeenCalledTimes(1);
    expect(mockCheckAmount).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'morpho',
        amount: '5.009604',
        protocolVault: 'vault',
      }),
    );
    expect(mockToastError).not.toHaveBeenCalled();
    mockEnsureRiskAccepted.mockResolvedValueOnce(false);
    expect(await form?.[stage]?.('5.009604')).toBe(false);
  },
);

it('still blocks a duplicate Morpho order before the swap', async () => {
  const form = await renderVaultFunding();
  mockReadHeldFunding.mockResolvedValue({
    status: 'submitted',
    txId: 'deposit-tx',
  });
  expect(await form?.beforeSwap?.('5.009604')).toBe(false);
  expect(mockEnsureRiskAccepted).not.toHaveBeenCalled();
  expect(mockCheckAmount).not.toHaveBeenCalled();
});

it('checks the spendable Morpho amount at the same precision as the preview', async () => {
  const form = await renderVaultFunding({ protocolInputDecimals: 4 });
  expect(await form?.beforeSwap?.('5.009604')).toBe(true);
  expect(await form?.beforeSwap?.('0.000099')).toBe(false);
  expect(mockCheckAmount).toHaveBeenCalledTimes(1);
  expect(mockCheckAmount).toHaveBeenCalledWith(
    expect.objectContaining({ amount: '5.0096' }),
  );
});

it.each(['0', '-1', 'NaN', 'Infinity', '0.0000001'])(
  'blocks an invalid Morpho funding amount %s before exchanging',
  async (amount) => {
    const form = await renderVaultFunding();
    expect(await form?.beforeSwap?.(amount)).toBe(false);
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(mockCheckAmount).not.toHaveBeenCalled();
  },
);

it.each([{ vault: '' }, { remainingCap: '0' }])(
  'blocks funding an unavailable Morpho vault %j',
  async (protocol) => {
    const form = await renderVaultFunding(protocol);
    expect(await form?.beforeSwap?.('5.009604')).toBe(false);
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(mockCheckAmount).not.toHaveBeenCalled();
  },
);

it.each(['beforeSwap', 'beforeTransfer'] as const)(
  'checks the positive Morpho cap against the quote as well as its minimum (%s)',
  async (stage) => {
    const form = await renderVaultFunding(
      { remainingCap: '5.009604' },
      stage === 'beforeTransfer',
    );
    expect(await form?.[stage]?.('5', '5.009604')).toBe(true);
    expect(await form?.[stage]?.('5', '5.009605')).toBe(false);
    expect(await form?.[stage]?.('5.009605')).toBe(false);
    expect(mockCheckAmount).toHaveBeenCalledTimes(1);
  },
);

it.each(['morpho', 'spark'])(
  'keeps %s alerts, other failures and network errors blocking before funding',
  async (provider) => {
    const form = await renderVaultFunding({ provider });
    for (const response of [
      { code: 70_018, message: 'unavailable' },
      { code: 0, data: { alerts: [{ text: { text: 'warning' } }] } },
      { code: 70_006, data: { alerts: [{}] } },
      { code: 70_006, data: { alerts: {} } },
      { code: '70006' },
    ]) {
      mockCheckAmount.mockResolvedValueOnce(response);
      expect(await form?.beforeSwap?.('5')).toBe(false);
    }
    mockCheckAmount.mockRejectedValueOnce(new Error('offline'));
    expect(await form?.beforeSwap?.('5')).toBe(false);
    expect(mockProxyRpc).not.toHaveBeenCalled();
  },
);

const sparkOwner = '0x1111111111111111111111111111111111111111';
const sparkVault = '0x2222222222222222222222222222222222222222';
const sparkFunding = {
  provider: 'spark',
  vault: sparkVault,
  earnAccount: { ...fundingAccount, accountAddress: sparkOwner },
};
const depositLimit = (value: number) =>
  `0x${value.toString(16).padStart(64, '0')}`;
const unitasVault = '0xe9e8573bb351da16c6ee7ddac0cbc70b7f9784ae';
const unitasDestination = {
  networkId: 'evm--56',
  address: BinanceSmartChainUSDT,
  decimals: 18,
};
it.each([false, true])(
  'shares the Unitas deposit limits only with desktop transfers (native=%s)',
  async (native) => {
    platformEnv.isNative = native;
    const form = await renderVaultFunding(
      {
        provider: 'unitas',
        vault: unitasVault,
        protocolInputDecimals: 6,
        remainingCap: '1.3',
      },
      true,
      unitasDestination,
    );
    expect(form).toHaveProperty(
      'transferLimits',
      native
        ? undefined
        : {
            minimumDeposit: '1',
            precision: 6,
            remainingCap: '1.3',
          },
    );
  },
);

it('checks the Unitas vault before bridging to a wallet short of destination USDT', async () => {
  const form = await renderVaultFunding(
    { provider: 'unitas', vault: unitasVault },
    true,
    unitasDestination,
  );
  mockProxyRpc.mockResolvedValueOnce([depositLimit(0)]);
  expect(await form?.beforeTransfer?.('1.05435', '1.065')).toBe(true);
  expect(mockCheckAmount).toHaveBeenCalledWith(
    expect.objectContaining({
      amount: '1.065',
      symbol: 'USDT',
      provider: 'unitas',
      networkId: 'evm--56',
    }),
  );
  expect(mockProxyRpc).toHaveBeenCalledWith(
    expect.objectContaining({
      networkId: 'evm--56',
      request: expect.objectContaining({
        method: 'eth_call',
        params: [{ to: unitasVault, data: '0x5c975abb' }, 'latest'],
      }),
    }),
  );
  mockProxyRpc.mockResolvedValueOnce([depositLimit(0)]);
  expect(await form?.beforeTransfer?.('', '1.065')).toBe(true);
  mockProxyRpc.mockResolvedValueOnce([depositLimit(0)]);
  expect(await form?.beforeTransfer?.('0', '1.065')).toBe(true);
  mockProxyRpc.mockResolvedValueOnce([depositLimit(0)]);
  expect(
    await form?.beforeTransfer?.(
      '13.415885858048146358',
      '13.415885858048146358',
    ),
  ).toBe(true);
  expect(await form?.beforeTransfer?.('')).toBe(false);
  expect(await form?.beforeTransfer?.('0')).toBe(false);
  expect(await form?.beforeTransfer?.('', '0.85')).toBe(false);
  expect(await form?.beforeTransfer?.('0.999999', '1.065')).toBe(false);
  expect(await form?.beforeSwap?.('1.05')).toBe(false);
  for (const result of [depositLimit(1), '0x0', '0x']) {
    mockProxyRpc.mockResolvedValueOnce([result]);
    expect(await form?.beforeTransfer?.('1.05')).toBe(false);
  }
  mockProxyRpc.mockRejectedValueOnce(new Error('offline'));
  expect(await form?.beforeTransfer?.('1.05')).toBe(false);
  mockCheckAmount.mockResolvedValueOnce({
    code: 70_006,
    data: { alerts: [{ text: { text: 'paused' } }] },
  });
  expect(await form?.beforeTransfer?.('1.05')).toBe(false);
  mockCheckAmount.mockResolvedValueOnce({ code: 70_044 });
  expect(await form?.beforeTransfer?.('1.05')).toBe(false);
});

it.each([
  { vault: '0x0000000000000000000000000000000000000001' },
  { vault: unitasVault, remainingCap: '1.06' },
])(
  'does not fund an unsupported or over-cap Unitas vault %j',
  async (protocol) => {
    const form = await renderVaultFunding(
      { provider: 'unitas', ...protocol },
      true,
      unitasDestination,
    );
    expect(await form?.beforeTransfer?.('1.05', '1.065')).toBe(false);
    expect(mockProxyRpc).not.toHaveBeenCalled();
  },
);

it.each([
  { ...unitasDestination, networkId: 'evm--1' },
  { ...unitasDestination, address: EthereumUSDT },
  { ...unitasDestination, decimals: 6 },
])('does not defer a mismatched Unitas destination %j', async (destination) => {
  const form = await renderVaultFunding(
    { provider: 'unitas', vault: unitasVault },
    true,
    destination,
  );
  expect(await form?.beforeTransfer?.('1.05')).toBe(false);
  expect(mockProxyRpc).not.toHaveBeenCalled();
});

it.each(['beforeSwap', 'beforeTransfer'] as const)(
  'verifies the Spark account limit before deferring destination balance (%s)',
  async (stage) => {
    const form = await renderVaultFunding(
      sparkFunding,
      stage === 'beforeTransfer',
    );
    mockProxyRpc.mockResolvedValueOnce([depositLimit(5_009_604)]);
    expect(await form?.[stage]?.('5', '5.009604')).toBe(true);
    expect(mockProxyRpc).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: 'evm--1',
        request: expect.objectContaining({
          method: 'eth_call',
          params: [
            {
              to: sparkVault,
              data: `0x402d267d${sparkOwner.slice(2).padStart(64, '0')}`,
            },
            'latest',
          ],
        }),
      }),
    );
    mockProxyRpc.mockResolvedValueOnce([`0x${'f'.repeat(64)}`]);
    expect(await form?.[stage]?.('5')).toBe(true);
    for (const result of [
      depositLimit(5_009_603),
      depositLimit(0),
      '0xff',
      undefined,
    ]) {
      mockProxyRpc.mockResolvedValueOnce([result]);
      expect(await form?.[stage]?.('5', '5.009604')).toBe(false);
    }
    mockProxyRpc.mockRejectedValueOnce(new Error('offline'));
    expect(await form?.[stage]?.('5')).toBe(false);
  },
);

it('keeps the existing Morpho preflight on native', async () => {
  platformEnv.isNative = true;
  const form = await renderVaultFunding();
  expect(await form?.beforeSwap?.('5.009604')).toBe(false);
  expect(mockCheckAmount).toHaveBeenCalledWith(
    expect.objectContaining({
      provider: 'morpho',
      symbol: 'USDT',
      amount: '5.009604',
    }),
  );
});

it.each([
  {
    name: 'insufficient destination balance on Spark',
    response: { code: 70_006, message: 'Insufficient balance' },
    expected: false,
  },
  {
    name: 'empty failure message',
    response: { code: 70_018, message: '' },
    expected: false,
  },
  {
    name: 'failure with empty fallback translation',
    response: { code: 70_018, message: '' },
    emptyTranslation: true,
    expected: false,
  },
  {
    name: 'null failure message',
    response: { code: 1, message: null },
    expected: false,
  },
  { name: 'null code', response: { code: null, message: '' }, expected: false },
  { name: 'empty code', response: { code: '', message: '' }, expected: false },
  {
    name: 'object failure message',
    response: { code: 1, message: { error: 'bad' } },
    expected: false,
  },
  {
    name: 'numeric success',
    response: { code: 0, message: '' },
    expected: true,
  },
  {
    name: 'string success',
    response: { code: '0', message: '' },
    expected: true,
  },
  {
    name: 'success with warning',
    response: {
      code: 0,
      message: '',
      data: { alerts: [{ text: { text: 'warning' } }] },
    },
    expected: false,
  },
  {
    name: 'warning without text',
    response: { code: 0, data: { alerts: [{}] } },
    expected: false,
  },
  {
    name: 'invalid warnings',
    response: { code: 0, data: { alerts: {} } },
    expected: false,
  },
  {
    name: 'borrow failed without message',
    borrow: true,
    response: { code: 1, message: '' },
    expected: false,
  },
  {
    name: 'borrow missing result',
    borrow: true,
    response: { code: 0, message: '', data: {} },
    expected: false,
  },
  {
    name: 'borrow success',
    borrow: true,
    response: { code: 0, message: '', data: { result: true } },
    expected: true,
  },
  {
    name: 'borrow success with warning',
    borrow: true,
    response: {
      code: 0,
      message: '',
      data: { result: true, alerts: [{ text: { text: 'warning' } }] },
    },
    expected: true,
  },
  {
    name: 'empty failure message on native',
    native: true,
    response: { code: 70_018, message: '' },
    expected: false,
  },
  {
    name: 'null code on native',
    native: true,
    response: { code: null, message: '' },
    expected: false,
  },
  {
    name: 'string success on native',
    native: true,
    response: { code: '0', message: '' },
    expected: true,
  },
  {
    name: 'borrow missing result on native',
    native: true,
    borrow: true,
    response: { code: 0, message: '', data: {} },
    expected: false,
  },
])('validates the swap destination for $name', async (scenario) => {
  platformEnv.isNative = scenario.native ?? false;
  mockPayToken = {
    key: 'other',
    token: { ...weth, address: '0xother', symbol: 'OTHER', $key: 'other' },
    accountId: 'account-1',
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: false,
  };
  if (scenario.borrow) {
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
    mockBorrowCheckAmount.mockResolvedValue(scenario.response);
  } else {
    mockCheckAmount.mockResolvedValue(scenario.response);
  }
  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={{
        ...nativeProtocol,
        provider: scenario.borrow ? 'aave' : 'spark',
        earnAccount: fundingAccount,
      }}
      payWith={{}}
    />,
  );
  await waitFor(() =>
    expect(mockSwapRender.mock.lastCall?.[0].beforeSwap).toBeDefined(),
  );
  const beforeSwap = mockSwapRender.mock.lastCall?.[0].beforeSwap;
  const originalFormatMessage = mockIntl.formatMessage;
  if (scenario.emptyTranslation) mockIntl.formatMessage = () => '';
  try {
    expect(await beforeSwap?.('1')).toBe(scenario.expected);
    expect(mockToastError).toHaveBeenCalledTimes(scenario.expected ? 0 : 1);
  } finally {
    mockIntl.formatMessage = originalFormatMessage;
  }
});

it.each([
  { claim: 'no claim', held: undefined, expected: true },
  {
    claim: 'a claim with no hash',
    held: { status: 'unknown' },
    expected: false,
  },
  {
    claim: 'a deposit on its way',
    held: { status: 'submitted', txId: 'deposit-tx' },
    expected: false,
  },
])(
  'reads the swap destination as the form does ($claim)',
  async ({ held, expected }) => {
    mockPayToken = {
      key: 'other',
      token: { ...weth, address: '0xother', symbol: 'OTHER', $key: 'other' },
      accountId: 'account-1',
      networkId: 'evm--1',
      amount: '1',
      fiatValueUsd: '1',
      priceUsd: '1',
      isDepositToken: false,
    };
    mockCheckAmount.mockResolvedValue({ code: 0, message: '' });
    mockRefreshFunding.mockResolvedValue({ status: 'unknown' });
    mockReadHeldFunding.mockResolvedValue(held);
    render(
      <StakeSection
        accountId="account-1"
        networkId="evm--1"
        tokenInfo={tokenInfo}
        protocolInfo={{
          ...nativeProtocol,
          provider: 'spark',
          earnAccount: {
            accountId: 'account-1',
            networkId: 'evm--1',
            accountAddress: '0xowner',
            account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
          },
        }}
        payWith={{}}
      />,
    );
    await waitFor(() =>
      expect(mockSwapRender.mock.lastCall?.[0].beforeSwap).toBeDefined(),
    );
    const beforeSwap = mockSwapRender.mock.lastCall?.[0].beforeSwap;
    expect(await beforeSwap?.('1')).toBe(expected);
    expect(mockReadHeldFunding).toHaveBeenCalledTimes(1);
    expect(mockToastError).not.toHaveBeenCalled();
    expect(mockToastMessage).toHaveBeenCalledTimes(expected ? 0 : 1);
    expect(mockCheckAmount).toHaveBeenCalledTimes(expected ? 1 : 0);
    const beforeTransfer = mockSwapRender.mock.lastCall?.[0].beforeTransfer;
    expect(await beforeTransfer?.('1')).toBe(true);
    expect(mockReadHeldFunding).toHaveBeenCalledTimes(1);
    expect(mockCheckAmount).toHaveBeenCalledTimes(expected ? 2 : 1);
  },
);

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
  // Unitas starts where any offer does (12-10): it runs the deposit itself,
  // and another token pays in two steps, so it keeps no default of its own
  'starts Unitas where any offer starts and keeps an explicit pick (preferred symbol %s)',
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
    mockPayToken = otherChain;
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
    // Pay with's own default, the larger holding on another network: the
    // payment goes across first, as for any offer
    await waitFor(() =>
      expect(mockSwapRender).toHaveBeenLastCalledWith(
        expect.objectContaining({
          payNetworkId: otherChain.networkId,
          supportsSwapFunding: false,
        }),
      ),
    );
    expect(onTokenChange).toHaveBeenLastCalledWith({
      symbol: 'USDT',
      networkId: otherChain.networkId,
      address: otherChain.token.address,
      isNative: Boolean(otherChain.token.isNative),
      isPicked: false,
    });
    expect(screen.queryByTestId('stake-form')).toBeNull();

    // The token on the deposit's own network, picked: deposited directly
    await act(async () => view.rerender(form('unitas', deposit.key)));
    expect(onTokenChange).toHaveBeenLastCalledWith({
      symbol: 'USDT',
      networkId: deposit.networkId,
      address: deposit.token.address,
      isNative: Boolean(deposit.token.isNative),
      isPicked: true,
    });
    await waitFor(() =>
      expect(screen.getByTestId('stake-form').textContent).toBe('USDT'),
    );

    await act(async () => view.rerender(form('unitas', otherChain.key)));
    expect(mockSwapRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payNetworkId: otherChain.networkId,
        supportsSwapFunding: false,
      }),
    );

    await act(async () => view.rerender(form('spark')));
    expect(mockSwapRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payNetworkId: otherChain.networkId,
        supportsSwapFunding: true,
      }),
    );
  },
);

it('does not let an earlier source-account lookup replace a later pay-token choice', async () => {
  mockPayExternal = true;
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  const pending = Promise.withResolvers<{ accountId: string } | undefined>();
  mockResolvePaySource.mockReturnValueOnce(pending.promise);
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
  await waitFor(() => expect(screen.getByText('Select token')).toBeTruthy());
  fireEvent.click(screen.getByText('Select token'));
  act(() => {
    mockPushModal.mock.calls[0]?.[1].params.onSelect({
      networkId: 'evm--8453',
      contractAddress: '0xfirst',
      symbol: 'FIRST',
      decimals: 18,
    });
  });
  await waitFor(() => expect(mockResolvePaySource).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByText('Select token'));
  act(() => {
    mockPushModal.mock.calls[1]?.[1].params.onSelect({
      networkId: 'evm--1',
      contractAddress: '0xsecond',
      symbol: 'SECOND',
      decimals: 18,
    });
  });
  expect(selected).toHaveBeenCalledTimes(1);
  const latest = selected.mock.calls[0]?.[0];
  await act(async () => {
    pending.resolve({ accountId: 'external--wc--test--0' });
    await pending.promise;
  });
  expect(selected).toHaveBeenCalledTimes(1);
  expect(selected.mock.calls[0]?.[0]).toBe(latest);
});

it('does not re-enable the old deposit intent after the new payer lookup fails', async () => {
  mockPayExternal = true;
  mockFormOwnerOverride = true;
  const accountId = 'external--wc--test--0';
  mockPayToken = {
    key: 'old-pay',
    token: { ...weth, address: '0xold', symbol: 'OLD', $key: 'old-pay' },
    accountId,
    networkId: 'evm--1',
    amount: '5',
    fiatValueUsd: '5',
    priceUsd: '1',
    isDepositToken: false,
  };
  mockPayHeldTokens = [mockPayToken];
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  const source = Promise.withResolvers<{ accountId: string } | undefined>();
  mockResolvePaySource.mockReturnValueOnce(source.promise);
  render(
    <StakeSection
      accountId={accountId}
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      initialAmount="5"
      payWith={{ acrossNetworks: true }}
    />,
  );
  await waitFor(() =>
    expect(mockSwapRender.mock.lastCall?.[0].isPaymentIntentCurrent?.()).toBe(
      true,
    ),
  );
  const previous = mockSwapRender.mock.lastCall?.[0];
  act(() => previous?.onOpenPayWith?.());
  act(() =>
    mockPushModal.mock.lastCall?.[1].params.onSelect({
      networkId: 'evm--8453',
      contractAddress: '0xnew',
      symbol: 'NEW',
      decimals: 18,
    }),
  );
  expect(previous?.isPaymentIntentCurrent?.()).toBe(false);
  expect(mockSwapRender.mock.lastCall?.[0].isPaymentSelectionBlocked).toBe(
    true,
  );
  await waitFor(() => expect(mockResolvePaySource).toHaveBeenCalledTimes(1));
  await act(async () => source.resolve(undefined));
  const blocked = mockSwapRender.mock.lastCall?.[0];
  expect(blocked?.isPaymentSelectionBlocked).toBe(true);
  expect(blocked?.isPaymentIntentCurrent?.()).toBe(false);

  act(() => blocked?.onOpenPayWith?.());
  await act(async () =>
    mockPushModal.mock.lastCall?.[1].params.onSelect({
      payWithAccountId: accountId,
      networkId: 'evm--1',
      contractAddress: '0xold',
      symbol: 'OLD',
      decimals: 18,
    }),
  );
  expect(mockSwapRender.mock.lastCall?.[0].isPaymentIntentCurrent?.()).toBe(
    true,
  );
  expect(previous?.isPaymentIntentCurrent?.()).toBe(false);
});

it.each(['before selection', 'during lookup'] as const)(
  'ignores a pay-token selection when the form owner expires %s',
  async (scenario) => {
    mockPayExternal = true;
    mockFormOwnerOverride = true;
    mockGetEarnAssetsList.mockResolvedValue({
      assets: [item(eth), item(weth)],
    });
    const pending = Promise.withResolvers<{ accountId: string } | undefined>();
    mockResolvePaySource.mockReturnValueOnce(pending.promise);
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
    await waitFor(() => expect(screen.getByText('Select token')).toBeTruthy());
    fireEvent.click(screen.getByText('Select token'));
    const onSelect = mockPushModal.mock.calls[0]?.[1].params.onSelect;
    if (!onSelect) throw new OneKeyLocalError('Missing pay token selector');
    if (scenario === 'before selection') {
      mockFormOwnerOverride = false;
      view.rerender(makeView());
    }
    act(() => {
      onSelect({
        networkId: scenario === 'during lookup' ? 'evm--8453' : 'evm--1',
        contractAddress: '0xfirst',
        symbol: 'FIRST',
        decimals: 18,
      });
    });
    if (scenario === 'during lookup') {
      await waitFor(() =>
        expect(mockResolvePaySource).toHaveBeenCalledTimes(1),
      );
      mockFormOwnerOverride = false;
      view.rerender(makeView());
      await act(async () => {
        pending.resolve({ accountId: 'external--wc--test--0' });
        await pending.promise;
      });
    }
    expect(selected).not.toHaveBeenCalled();
    expect(onAmountChange).not.toHaveBeenCalled();
    mockFormOwnerOverride = true;
    view.rerender(makeView());
    fireEvent.click(screen.getByText('Select token'));
    act(() => {
      mockPushModal.mock.lastCall?.[1].params.onSelect({
        networkId: 'evm--1',
        contractAddress: '0xsecond',
        symbol: 'SECOND',
        decimals: 18,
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
      contractAddress: '0xsecond',
      symbol: 'SECOND',
      decimals: 18,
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
  await waitFor(() => expect(screen.getByText('Select token')).toBeTruthy());
  fireEvent.click(screen.getByText('Select token'));
  act(() => {
    mockPushModal.mock.lastCall?.[1].params.onSelect({
      networkId: 'evm--1',
      contractAddress: '0xsecond',
      symbol: 'SECOND',
      decimals: 18,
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
  mockPayFreshLoaded = undefined;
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
  'keeps a selected swap away from the direct form at target precision %s',
  async (decimals) => {
    mockPayToken = {
      key: 'other',
      token: { ...weth, address: '0xother', $key: 'other' },
      networkId: 'evm--1',
      amount: '1',
      fiatValueUsd: '1',
      priceUsd: '1',
      isDepositToken: false,
    };
    mockGetEarnAssetsList.mockResolvedValue({
      assets: [item(eth), item(weth)],
    });
    const retry = jest.fn();
    render(
      <StakeSection
        accountId="wallet-a"
        networkId="evm--1"
        tokenInfo={{ ...tokenInfo, token: { ...tokenInfo.token, decimals } }}
        protocolInfo={nativeProtocol}
        payWith={{}}
        onRefreshTokenInfo={retry}
      />,
    );
    if (decimals === 0) {
      await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
    } else {
      fireEvent.click(await screen.findByTestId('stake-assets-retry'));
      expect(retry).toHaveBeenCalledTimes(1);
      expect(mockSwapRender).not.toHaveBeenCalled();
    }
    expect(mockBorrowSupply).not.toHaveBeenCalled();
  },
);

it('disables the external swap form while its form owner is revalidated', async () => {
  mockPayExternal = true;
  mockFormOwnerOverride = true;
  mockPayToken = {
    key: 'other',
    token: { ...weth, address: '0xother', symbol: 'OTHER', $key: 'other' },
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: false,
  };
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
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
    expect(mockSwapRender.mock.lastCall?.[0].isDisabled).toBe(false),
  );
  mockFormOwnerOverride = false;
  view.rerender(makeView());
  expect(mockSwapRender.mock.lastCall?.[0].isDisabled).toBe(true);
  mockFormOwnerOverride = true;
  view.rerender(makeView());
  expect(mockSwapRender.mock.lastCall?.[0].isDisabled).toBe(false);
});

it('keeps a completed swap handoff while the external form owner is revalidated', async () => {
  mockPayExternal = true;
  mockFormOwnerOverride = true;
  mockStakeApproval.mockReturnValue({
    approve: { approveType: 'legacy', approveTarget: '0xspender' },
    error: false,
    retry: jest.fn(),
  });
  mockPayToken = {
    key: 'other',
    token: { ...weth, address: '0xother', symbol: 'OTHER', $key: 'other' },
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: false,
  };
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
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
  await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
  const onSwapped = mockSwapRender.mock.lastCall?.[0].onSwapped;
  mockFormOwnerOverride = false;
  view.rerender(makeView());
  act(() => {
    onSwapped?.({
      amount: '0.5',
      balance: '0.5',
      fundingKey: 'funding-a',
      fundingTxId: 'tx-a',
    });
  });
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].balance).toBe('0.5'),
  );
  expect(mockStakeRender.mock.lastCall?.[0].isDisabled).toBe(true);
  expect(mockStakeRender.mock.lastCall?.[0].isAutoSubmitCurrent?.()).toBe(
    false,
  );
  mockPayToken = {
    key: 'deposit',
    token: { ...weth, $key: 'deposit' },
    networkId: 'evm--1',
    amount: '0.5',
    fiatValueUsd: '0.5',
    priceUsd: '1',
    isDepositToken: true,
  };
  mockFormOwnerOverride = true;
  view.rerender(makeView());
  expect(mockStakeRender.mock.lastCall?.[0].balance).toBe('0.5');
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].isDisabled).toBe(false),
  );
});

it('waits for the external form owner before selecting a landed swap token', async () => {
  mockPayExternal = true;
  mockFormOwnerOverride = true;
  mockPayToken = {
    key: 'other',
    token: { ...weth, address: '0xother', symbol: 'OTHER', $key: 'other' },
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: false,
  };
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  const selected = jest.fn();
  const makeView = () => (
    <StakeSection
      accountId="external--wc--test--0"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      payWith={{ onSelectedKeyChange: selected }}
    />
  );
  const view = render(makeView());
  await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
  const onSwapped = mockSwapRender.mock.lastCall?.[0].onSwapped;
  mockFormOwnerOverride = false;
  view.rerender(makeView());
  act(() => {
    onSwapped?.({
      amount: '0.5',
      balance: '0.5',
      fundingKey: 'funding-a',
      fundingTxId: 'tx-a',
    });
  });
  mockPayHeldTokens = [
    {
      key: 'deposit',
      token: { ...weth, $key: 'deposit' },
      networkId: 'evm--1',
      amount: '0.5',
      fiatValueUsd: '0.5',
      priceUsd: '1',
      isDepositToken: true,
    },
  ];
  view.rerender(makeView());
  expect(selected).not.toHaveBeenCalled();
  mockFormOwnerOverride = true;
  view.rerender(makeView());
  await waitFor(() => expect(selected).toHaveBeenCalledWith('deposit'));
});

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

it('retains a landed handoff but removes automatic submission after owner revalidation', async () => {
  mockPayExternal = true;
  mockPayToken = {
    key: 'other',
    token: { ...weth, address: '0xother', symbol: 'OTHER', $key: 'other' },
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: false,
  };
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
  await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
  act(() => {
    mockSwapRender.mock.lastCall?.[0].onSwapped({
      amount: '0.5',
      balance: '0.5',
      fundingKey: 'funding-a',
      fundingTxId: 'tx-a',
      funding: { kind: 'bridge', actionLabel: 'Deposit' },
    });
  });
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].balance).toBe('0.5'),
  );
  expect(mockStakeRender.mock.lastCall?.[0].autoSubmitKey).toEqual(
    expect.any(Number),
  );
  expect(mockStakeRender.mock.lastCall?.[0].completedFunding).toEqual({
    kind: 'bridge',
    actionLabel: 'Deposit',
  });
  mockPayOwner.revision = '2';
  view.rerender(makeView());
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].autoSubmitKey).toBeUndefined(),
  );
  expect(mockStakeRender.mock.lastCall?.[0].balance).toBe('0.5');
  expect(mockStakeRender.mock.lastCall?.[0].completedFunding).toBeUndefined();
});

it('invalidates a handoff capability when its owner or funding intent changes', async () => {
  mockPayExternal = true;
  mockPayToken = {
    key: 'other',
    token: { ...weth, address: '0xother', symbol: 'OTHER', $key: 'other' },
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: false,
  };
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      payWith={{}}
    />,
  );
  await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
  const onSwapped = mockSwapRender.mock.lastCall?.[0].onSwapped;
  act(() => {
    onSwapped?.({
      amount: '0.5',
      balance: '0.5',
      fundingKey: 'funding-a',
      fundingTxId: 'tx-a',
    });
  });
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].autoSubmitKey).toEqual(
      expect.any(Number),
    ),
  );
  const original = mockStakeRender.mock.lastCall?.[0].isAutoSubmitCurrent;
  expect(original?.()).toBe(true);
  mockPayOwner.isCurrent = () => false;
  expect(original?.()).toBe(false);
  mockPayOwner.isCurrent = () => true;
  act(() => {
    onSwapped?.({
      amount: '0.5',
      balance: '0.5',
      fundingKey: 'funding-b',
      fundingTxId: 'tx-b',
    });
    expect(original?.()).toBe(false);
  });
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].isAutoSubmitCurrent?.()).toBe(
      true,
    ),
  );
});

it('rechecks a landed handoff before automatic submission on native, without the funding step', async () => {
  platformEnv.isNative = true;
  mockPayToken = {
    key: 'other',
    token: { ...weth, address: '0xother', symbol: 'OTHER', $key: 'other' },
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: false,
  };
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(eth), item(weth)] });
  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={nativeProtocol}
      payWith={{}}
    />,
  );
  await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
  const onSwapped = mockSwapRender.mock.lastCall?.[0].onSwapped;
  act(() => {
    onSwapped?.({
      amount: '0.5',
      balance: '0.5',
      fundingKey: 'funding-a',
      fundingTxId: 'tx-a',
      funding: { kind: 'bridge', actionLabel: 'Deposit' },
    });
  });
  await waitFor(() =>
    expect(mockStakeRender.mock.lastCall?.[0].autoSubmitKey).toEqual(
      expect.any(Number),
    ),
  );
  expect(mockStakeRender.mock.lastCall?.[0].completedFunding).toBeUndefined();
  const original = mockStakeRender.mock.lastCall?.[0].isAutoSubmitCurrent;
  expect(original?.()).toBe(true);
  act(() => {
    onSwapped?.({
      amount: '0.5',
      balance: '0.5',
      fundingKey: 'funding-b',
      fundingTxId: 'tx-b',
    });
    expect(original?.()).toBe(false);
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

it('keeps the supply callback stable when only the handoff auto-submit is consumed', async () => {
  const externalAccountId = 'external--wc--test--0';
  mockPayExternal = true;
  mockPayToken = {
    key: 'other',
    token: { ...weth, address: '0xother', symbol: 'OTHER', $key: 'other' },
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: false,
  };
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
  const earnAccount: NonNullable<IProtocolInfo['earnAccount']> = {
    accountId: externalAccountId,
    networkId: 'evm--1',
    accountAddress: '0xowner',
    account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
  };
  const protocolInfo = { ...nativeProtocol, provider: 'aave', earnAccount };
  const makeView = () => (
    <StakeSection
      accountId={externalAccountId}
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={protocolInfo}
      useBorrowApi
      borrowMarketAddress="0xmarket"
      borrowReserveAddress="0xreserve"
      borrowAction="supply"
      payWith={{}}
    />
  );
  const view = render(makeView());
  await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
  act(() => {
    mockSwapRender.mock.lastCall?.[0].onSwapped({
      amount: '0.5',
      balance: '0.5',
      fundingKey: 'funding-a',
      fundingTxId: 'tx-a',
    });
  });
  await waitFor(() =>
    expect(mockBorrowHandoff.mock.lastCall?.[0].autoSubmitKey).toEqual(
      expect.any(Number),
    ),
  );
  const originalConfirm = mockBorrowConfirm.mock.lastCall?.[0];
  expect(originalConfirm).toBeDefined();
  expect(mockBorrowHandoff.mock.lastCall?.[0].accountAddress).toBe('0xowner');
  expect(mockBorrowHandoff.mock.lastCall?.[0].preserveSubmittedAmount).toBe(
    true,
  );
  expect(
    mockBorrowHandoff.mock.lastCall?.[0].ownerCapability?.isCurrent(),
  ).toBe(true);
  act(() => mockBorrowHandoff.mock.lastCall?.[0].onAutoSubmit?.());
  await waitFor(() =>
    expect(mockBorrowHandoff.mock.lastCall?.[0].autoSubmitKey).toBeUndefined(),
  );
  expect(mockBorrowConfirm.mock.lastCall?.[0]).toBe(originalConfirm);
  mockPayOwner.revision = '2';
  view.rerender(makeView());
  expect(mockBorrowConfirm.mock.lastCall?.[0]).not.toBe(originalConfirm);
  mockPayOwner.isCurrent = () => false;
  view.rerender(makeView());
  expect(mockBorrowHandoff.mock.lastCall?.[0].isDisabled).toBe(true);
  expect(
    mockBorrowHandoff.mock.lastCall?.[0].ownerCapability?.isCurrent(),
  ).toBe(false);
});

it('does not re-arm a newer handoff when an older consumption callback arrives late', async () => {
  const externalAccountId = 'external--wc--test--0';
  mockPayExternal = true;
  mockPayToken = {
    key: 'other',
    token: { ...weth, address: '0xother', symbol: 'OTHER', $key: 'other' },
    networkId: 'evm--1',
    amount: '1',
    fiatValueUsd: '1',
    priceUsd: '1',
    isDepositToken: false,
  };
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
  const earnAccount: NonNullable<IProtocolInfo['earnAccount']> = {
    accountId: externalAccountId,
    networkId: 'evm--1',
    accountAddress: '0xowner',
    account: {} as NonNullable<IProtocolInfo['earnAccount']>['account'],
  };
  const reentry: {
    onSwapped?: Parameters<typeof mockSwapRender>[0]['onSwapped'];
  } = {};
  let reenter = false;
  let expireOwner = false;
  const makeView = () => (
    <StakeSection
      accountId={externalAccountId}
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={{ ...nativeProtocol, provider: 'aave', earnAccount }}
      useBorrowApi
      borrowMarketAddress="0xmarket"
      borrowReserveAddress="0xreserve"
      borrowAction="supply"
      payWith={{}}
      onAmountChange={(value) => {
        if (expireOwner && value === '0.6')
          mockPayOwner.isCurrent = () => false;
        if (reenter && value === '0.3') {
          reenter = false;
          reentry.onSwapped?.({
            amount: '0.2',
            fundingKey: 'funding-d',
            fundingTxId: 'tx-d',
          });
        }
      }}
    />
  );
  const view = render(makeView());
  await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
  const onSwapped = mockSwapRender.mock.lastCall?.[0].onSwapped;
  if (!onSwapped) throw new OneKeyLocalError('Missing swap callback');
  reentry.onSwapped = onSwapped;
  const swapAtSameTime = (params: Parameters<typeof onSwapped>[0]) => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(42);
    try {
      act(() => onSwapped(params));
    } finally {
      clock.mockRestore();
    }
  };
  swapAtSameTime({
    amount: '0.5',
    fundingKey: 'funding-a',
    fundingTxId: 'tx-a',
  });
  await waitFor(() =>
    expect(mockBorrowHandoff.mock.lastCall?.[0].autoSubmitKey).toEqual(
      expect.any(Number),
    ),
  );
  const consumeA = mockBorrowHandoff.mock.lastCall?.[0].onAutoSubmit;
  const firstKey = mockBorrowHandoff.mock.lastCall?.[0].autoSubmitKey;
  if (!consumeA) throw new OneKeyLocalError('Missing first handoff callback');
  swapAtSameTime({
    amount: '0.4',
    fundingKey: 'funding-b',
    fundingTxId: 'tx-b',
  });
  await waitFor(() =>
    expect(mockBorrowHandoff.mock.lastCall?.[0].onAutoSubmit).not.toBe(
      consumeA,
    ),
  );
  const consumeB = mockBorrowHandoff.mock.lastCall?.[0].onAutoSubmit;
  expect(mockBorrowHandoff.mock.lastCall?.[0].autoSubmitKey).not.toBe(firstKey);
  if (!consumeB) throw new OneKeyLocalError('Missing second handoff callback');
  act(() => consumeB());
  await waitFor(() =>
    expect(mockBorrowHandoff.mock.lastCall?.[0].autoSubmitKey).toBeUndefined(),
  );
  act(() => consumeA());
  expect(mockBorrowHandoff.mock.lastCall?.[0].autoSubmitKey).toBeUndefined();
  reenter = true;
  act(() => {
    onSwapped({ amount: '0.3', fundingKey: 'funding-c', fundingTxId: 'tx-c' });
  });
  expect(mockBorrowHandoff.mock.lastCall?.[0].autoSubmitAmount).toBe('0.2');
  expireOwner = true;
  act(() => {
    onSwapped({ amount: '0.6', fundingKey: 'funding-e', fundingTxId: 'tx-e' });
  });
  mockPayOwner.isCurrent = () => true;
  view.rerender(makeView());
  expect(mockBorrowHandoff.mock.lastCall?.[0].autoSubmitAmount).toBe('0.2');
  expect(mockBorrowHandoff.mock.lastCall?.[0].initialAmount).toBe('0.2');
});

it.each(['unchanged', 'edited', 'preparation-edited'] as const)(
  'checks a landed supply amount through the funding guard: %s',
  async (scenario) => {
    const externalAccountId = 'external--wc--test--0';
    mockPayExternal = true;
    mockPayToken = {
      key: 'other',
      token: { ...weth, address: '0xother', symbol: 'OTHER', $key: 'other' },
      networkId: 'evm--1',
      amount: '1',
      fiatValueUsd: '1',
      priceUsd: '1',
      isDepositToken: false,
    };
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
    mockRefreshFunding.mockImplementation(async (key) =>
      key === 'funding-a'
        ? { status: 'funded', txId: 'tx-a', receivedAmount: '0.5' }
        : undefined,
    );
    mockReadSwapBalance.mockResolvedValue('0.5');
    const beforeSend = jest.fn(async () => undefined);
    mockReserveFunding.mockReturnValue({
      beforeSend,
      onNotStarted: jest.fn(async () => undefined),
      onSafeCancel: jest.fn(async () => undefined),
      onAccepted: jest.fn(async () => undefined),
    });
    mockBorrowSupply.mockResolvedValue(true);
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
        payWith={{}}
      />,
    );
    await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
    act(() => {
      mockSwapRender.mock.lastCall?.[0].onSwapped({
        amount: '0.5',
        balance: '0.5',
        fundingKey: 'funding-a',
        fundingTxId: 'tx-a',
      });
    });
    await waitFor(() =>
      expect(mockBorrowHandoff.mock.lastCall?.[0].preserveSubmittedAmount).toBe(
        true,
      ),
    );
    const onConfirm = mockBorrowConfirm.mock.lastCall?.[0];
    if (!onConfirm) throw new OneKeyLocalError('Missing supply callback');
    if (scenario === 'preparation-edited') {
      const balance = Promise.withResolvers<string | undefined>();
      mockReadSwapBalance.mockReturnValueOnce(balance.promise);
      const submission = onConfirm({
        amount: '0.5',
        accountAddress: '0xowner',
      });
      await waitFor(() => expect(mockReadSwapBalance).toHaveBeenCalled());
      act(() => mockBorrowHandoff.mock.lastCall?.[0].onAmountChange?.('0.4'));
      await act(async () => {
        balance.resolve('0.5');
        expect(await submission).toBe(false);
      });
      expect(mockReserveFunding).not.toHaveBeenCalled();
      expect(mockBorrowSupply).not.toHaveBeenCalled();
      return;
    }
    await act(async () => {
      expect(
        await onConfirm({ amount: '0.5', accountAddress: '0xowner' }),
      ).toBe(true);
    });
    const fundingGuard = mockBorrowSupply.mock.lastCall?.[0].fundingGuard;
    if (!fundingGuard) throw new OneKeyLocalError('Missing funding guard');
    if (scenario === 'unchanged') {
      await expect(fundingGuard.beforeSend()).resolves.toBeUndefined();
    } else {
      const claim = Promise.withResolvers<undefined>();
      beforeSend.mockReturnValueOnce(claim.promise);
      const sending = fundingGuard.beforeSend();
      await waitFor(() => expect(beforeSend).toHaveBeenCalledTimes(1));
      act(() => mockBorrowHandoff.mock.lastCall?.[0].onAmountChange?.('0.4'));
      claim.resolve(undefined);
      await expect(sending).rejects.toThrow('Earn funding scope changed');
    }
    expect(beforeSend).toHaveBeenCalledTimes(1);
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
    await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
    expect(mockUsdRender).not.toHaveBeenCalled();
    expect(mockSwapRender).toHaveBeenLastCalledWith(
      expect.objectContaining({ supportsSwapFunding: false }),
    );
    act(() => mockSwapRender.mock.lastCall?.[0].onOpenPayWith?.());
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
    await act(async () => view.rerender(form()));
    await waitFor(() =>
      expect(screen.getByTestId('stake-form').textContent).toBe('USDai'),
    );
  },
);

async function installEtherFiVaultRpcMock(options?: {
  tellerPaused?: boolean;
  allowDeposits?: boolean;
  rate?: string;
  decimals?: number;
}) {
  const { Interface } = await import('@ethersproject/abi');
  const tellerIface = new Interface([
    'function isPaused() view returns (bool)',
    'function shareLockPeriod() view returns (uint256)',
    'function assetData(address asset) view returns (bool allowDeposits, bool allowWithdraws, uint16 sharePremium)',
  ]);
  const referIface = new Interface([
    'function paused() view returns (bool)',
    'function tellerWhiteList(address teller) view returns (bool)',
  ]);
  const legacyAccountantIface = new Interface([
    'function getRateInQuoteSafe(address quote) view returns (uint256)',
    'function accountantState() view returns (address payoutAddress, uint128 feesOwedInBase, uint128 totalSharesLastUpdate, uint96 exchangeRate, uint16 allowedExchangeRateChangeUpper, uint16 allowedExchangeRateChangeLower, uint64 lastUpdateTimestamp, bool isPaused, uint32 minimumUpdateDelayInSeconds, uint16 managementFee)',
  ]);
  const perfAccountantIface = new Interface([
    'function getRateInQuoteSafe(address quote) view returns (uint256)',
    'function accountantState() view returns (address payoutAddress, uint96 highwaterMark, uint128 feesOwedInBase, uint128 totalSharesLastUpdate, uint96 exchangeRate, uint16 allowedExchangeRateChangeUpper, uint16 allowedExchangeRateChangeLower, uint64 lastUpdateTimestamp, bool isPaused, uint24 minimumUpdateDelayInSeconds, uint16 platformFee, uint16 performanceFee)',
  ]);
  const erc20Iface = new Interface([
    'function decimals() view returns (uint8)',
  ]);
  const zeroAddr = '0x0000000000000000000000000000000000000001';

  mockProxyRpc.mockImplementation(async (rawParams: unknown) => {
    const req = (
      rawParams as {
        request?: { params?: Array<{ to?: string; data?: string }> };
      }
    )?.request?.params?.[0];
    const to = (req?.to ?? '').toLowerCase();
    const selector = (req?.data ?? '').slice(0, 10);
    if (selector === tellerIface.getSighash('isPaused')) {
      return [
        tellerIface.encodeFunctionResult('isPaused', [
          Boolean(options?.tellerPaused),
        ]),
      ];
    }
    if (selector === tellerIface.getSighash('shareLockPeriod')) {
      return [tellerIface.encodeFunctionResult('shareLockPeriod', [0])];
    }
    if (selector === tellerIface.getSighash('assetData')) {
      return [
        tellerIface.encodeFunctionResult('assetData', [
          options?.allowDeposits ?? true,
          true,
          0,
        ]),
      ];
    }
    if (selector === referIface.getSighash('paused')) {
      return [referIface.encodeFunctionResult('paused', [false])];
    }
    if (selector === referIface.getSighash('tellerWhiteList')) {
      return [referIface.encodeFunctionResult('tellerWhiteList', [true])];
    }
    if (selector === legacyAccountantIface.getSighash('getRateInQuoteSafe')) {
      const defaultRate =
        to === '0xea23ac6d7d11f6b181d6b98174d334478adae6b0'
          ? '100000000'
          : '1000000000000000000';
      return [
        legacyAccountantIface.encodeFunctionResult('getRateInQuoteSafe', [
          options?.rate ?? defaultRate,
        ]),
      ];
    }
    if (selector === legacyAccountantIface.getSighash('accountantState')) {
      if (to === '0xea23ac6d7d11f6b181d6b98174d334478adae6b0') {
        return [
          perfAccountantIface.encodeFunctionResult('accountantState', [
            zeroAddr,
            0,
            0,
            0,
            '100000000',
            10_000,
            9000,
            1,
            false,
            0,
            0,
            0,
          ]),
        ];
      }
      return [
        legacyAccountantIface.encodeFunctionResult('accountantState', [
          zeroAddr,
          0,
          0,
          '1000000000000000000',
          10_000,
          9000,
          1,
          false,
          0,
          0,
        ]),
      ];
    }
    if (selector === erc20Iface.getSighash('decimals')) {
      const defaultDecimals =
        to === '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf' ? 8 : 18;
      return [
        erc20Iface.encodeFunctionResult('decimals', [
          options?.decimals ?? defaultDecimals,
        ]),
      ];
    }
    return ['0x'];
  });
}

async function renderLiquidBtcBridge() {
  await installEtherFiVaultRpcMock();
  const cbBtc = {
    ...tokenInfo.token,
    symbol: 'cbBTC',
    address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf',
    decimals: 8,
    isNative: false,
  };
  const solPay = {
    key: 'sol--101|native',
    networkId: 'sol--101',
    accountId: 'sol-account',
    amount: '0.8732',
    fiatValueUsd: '140',
    priceUsd: '160',
    isDepositToken: false,
    token: {
      $key: 'sol',
      networkId: 'sol--101',
      address: '',
      symbol: 'SOL',
      name: 'Solana',
      decimals: 9,
      isNative: true,
    },
  };
  mockPayToken = solPay;
  mockPayHeldTokens = [solPay];
  mockAvailablePayTokens = [solPay];
  mockGetEarnAssetsList.mockResolvedValue({ assets: [item(cbBtc)] });

  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, balanceParsed: '0', token: cbBtc }}
      protocolInfo={{
        ...nativeProtocol,
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0x5f46d540b6ed704c3c8789105f30e075aa900726',
        symbol: 'cbBTC',
      }}
      payWith={{ acrossNetworks: true }}
    />,
  );

  await waitFor(() => expect(mockSwapRender).toHaveBeenCalled());
  return mockSwapRender.mock.lastCall?.[0];
}

it('invalidates a pending SOL to cbBTC bridge when the vault removes and restores cbBTC (OK-70842)', async () => {
  const initial = await renderLiquidBtcBridge();
  mockCheckAmount.mockResolvedValue({ code: 70_006, message: '认购余额不足' });
  const otherAsset = item({
    ...tokenInfo.token,
    symbol: 'WBTC',
    address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
    decimals: 8,
  });
  mockGetEarnAssetsList.mockResolvedValueOnce({ assets: [otherAsset] });
  jest.useFakeTimers();
  try {
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: '0xother',
        status: EDecodedTxStatus.Confirmed,
      });
    });
    await act(async () => jest.advanceTimersByTimeAsync(3000));
    expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(2);
    expect(initial?.isPaymentIntentCurrent?.()).toBe(true);
    await expect(
      initial?.beforeTransfer?.('0.00105', '0.001066'),
    ).resolves.toBe(false);
    expect(mockProxyRpc).not.toHaveBeenCalled();
    expect(initial?.fundingAssetGuard?.isCurrent()).toBe(false);
    expect(mockSwapRender.mock.lastCall?.[0].fundingAssetGuard?.available).toBe(
      false,
    );

    await act(async () => jest.advanceTimersByTimeAsync(7000));
    expect(mockGetEarnAssetsList).toHaveBeenCalledTimes(3);
    expect(initial?.fundingAssetGuard?.isCurrent()).toBe(false);
    const restored = mockSwapRender.mock.lastCall?.[0];
    expect(restored?.fundingAssetGuard?.isCurrent()).toBe(true);
    await expect(
      restored?.beforeTransfer?.('0.00105', '0.001066'),
    ).resolves.toBe(true);
  } finally {
    jest.useRealTimers();
  }
});

it('defers 70006 balance failure during cross-chain pre-funding for ether.fi Liquid BTC only when on-chain BoringVault checks pass (OK-70842)', async () => {
  const swapProps = await renderLiquidBtcBridge();
  mockCheckAmount.mockResolvedValueOnce({
    code: 70_006,
    message: '认购余额不足',
  });
  await expect(
    swapProps?.beforeTransfer?.('0.00105', '0.001066'),
  ).resolves.toBe(true);
  expect(mockToastError).not.toHaveBeenCalled();

  await installEtherFiVaultRpcMock({ tellerPaused: true });
  mockCheckAmount.mockResolvedValueOnce({
    code: 70_006,
    message: '认购余额不足',
  });
  await expect(
    swapProps?.beforeTransfer?.('0.00105', '0.001066'),
  ).resolves.toBe(false);
  expect(mockToastError).toHaveBeenLastCalledWith({
    title: 'defi_action_unavailable__msg',
  });

  await installEtherFiVaultRpcMock({ rate: '200000000' });
  mockCheckAmount.mockResolvedValueOnce({
    code: 70_006,
    message: '认购余额不足',
  });
  // P1-01 boundary: quoted estimate 4 atomic units (minimumMintRaw=1) passes alone,
  // while guaranteed minimum 3 atomic units (minimumMintRaw=0) must block!
  await expect(
    swapProps?.beforeTransfer?.('0.00000003', '0.00000004'),
  ).resolves.toBe(false);
  expect(mockToastError).toHaveBeenLastCalledWith({
    title: 'swap_page.alert.minimum_amount',
  });

  // Even when destination wallet already holds >= toAmount (so server checkAmount succeeds with code=0),
  // a sub-minimum guaranteed minToAmount (3 atomic units -> minimumMintRaw=0) must STILL block!
  mockToastError.mockClear();
  mockCheckAmount.mockResolvedValueOnce({
    code: 0,
    message: '',
    data: { alerts: [] },
  });
  await expect(
    swapProps?.beforeTransfer?.('0.00000003', '0.00000004'),
  ).resolves.toBe(false);
  expect(mockToastError).toHaveBeenLastCalledWith({
    title: 'swap_page.alert.minimum_amount',
  });

  mockToastError.mockClear();
  mockCheckAmount.mockResolvedValueOnce({
    code: 70_006,
    message: '认购余额不足',
  });
  await expect(
    swapProps?.beforeTransfer?.('0.00000004', '0.00000004'),
  ).resolves.toBe(true);
  expect(mockToastError).not.toHaveBeenCalled();

  await installEtherFiVaultRpcMock();
  mockCheckAmount.mockResolvedValueOnce({
    code: 70_099,
    message: 'vault paused',
  });
  await expect(
    swapProps?.beforeTransfer?.('0.00105', '0.001066'),
  ).resolves.toBe(false);
  expect(mockToastError).toHaveBeenLastCalledWith({ title: 'vault paused' });
});

it('routes same-chain ERC-20 swaps into ether.fi Liquid ETH through canonical WETH only when asset-list permits WETH and recovers WETH funding records (OK-70843)', async () => {
  await installEtherFiVaultRpcMock();
  const nativeEth = {
    ...tokenInfo.token,
    symbol: 'ETH',
    address: '',
    decimals: 18,
    isNative: true,
  };
  const canonicalWeth = {
    ...tokenInfo.token,
    symbol: 'WETH',
    address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    decimals: 18,
    isNative: false,
  };
  const sUsde = {
    key: 'evm--1|susde',
    networkId: 'evm--1',
    accountId: 'account-1',
    amount: '0.1913',
    fiatValueUsd: '0.24',
    priceUsd: '1.25',
    isDepositToken: false,
    token: {
      $key: 'susde',
      networkId: 'evm--1',
      address: '0x9D39A5DE30e57443BfF2A8307A4256c8797A3497',
      symbol: 'sUSDe',
      name: 'Staked USDe',
      decimals: 18,
      isNative: false,
    },
  };
  mockPayToken = sUsde;
  mockPayHeldTokens = [sUsde];
  mockAvailablePayTokens = [sUsde];
  mockGetEarnAssetsList.mockResolvedValue({
    assets: [item(nativeEth), item(canonicalWeth)],
  });

  const view = render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: nativeEth }}
      protocolInfo={{
        ...nativeProtocol,
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xf0bb20865277abd641a307eCe5Ee04E79073416C',
        symbol: 'ETH',
        earnAccount: {
          ...fundingAccount,
          accountId: 'account-1',
          networkId: 'evm--1',
        },
      }}
      payWith={{ acrossNetworks: true }}
    />,
  );

  await waitFor(() =>
    expect(mockSwapRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        depositToken: expect.objectContaining({
          symbol: 'WETH',
          address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
          decimals: 18,
          isNative: false,
        }),
        summaryRequest: expect.objectContaining({
          kind: 'staking',
          provider: 'etherfi',
          symbol: 'WETH',
          inputTokenAddress: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
        }),
      }),
    ),
  );

  mockCheckAmount.mockResolvedValueOnce({
    code: 70_006,
    message: '认购余额不足',
  });
  const swapProps = mockSwapRender.mock.lastCall?.[0];
  await expect(swapProps?.beforeSwap?.('0.01', '0.0101')).resolves.toBe(true);
  expect(mockCheckAmount).toHaveBeenLastCalledWith(
    expect.objectContaining({
      provider: 'etherfi',
      symbol: 'WETH',
      inputTokenAddress: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    }),
  );

  // Mobile native WETH swap pre-funding also defers 70006 when BoringVault checks pass
  platformEnv.isNative = true;
  view.rerender(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: nativeEth }}
      protocolInfo={{
        ...nativeProtocol,
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xf0bb20865277abd641a307eCe5Ee04E79073416C',
        symbol: 'ETH',
        earnAccount: {
          ...fundingAccount,
          accountId: 'account-1',
          networkId: 'evm--1',
        },
      }}
      payWith={{ acrossNetworks: true }}
    />,
  );
  mockCheckAmount.mockResolvedValueOnce({
    code: 70_006,
    message: '认购余额不足',
  });
  const mobileSwapProps = mockSwapRender.mock.lastCall?.[0];
  await expect(mobileSwapProps?.beforeSwap?.('0.01', '0.0101')).resolves.toBe(
    true,
  );
  platformEnv.isNative = false;
  view.unmount();

  // P1-02: When /v1/asset-list omits WETH, do NOT fabricate WETH routing
  mockSwapRender.mockReset();
  mockGetEarnAssetsList.mockResolvedValue({
    assets: [item(nativeEth)],
  });
  const withoutWeth = render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: nativeEth }}
      protocolInfo={{
        ...nativeProtocol,
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xf0bb20865277abd641a307eCe5Ee04E79073416C',
        symbol: 'ETH',
        earnAccount: {
          ...fundingAccount,
          accountId: 'account-1',
          networkId: 'evm--1',
        },
      }}
      payWith={{ acrossNetworks: true }}
    />,
  );
  await waitFor(() => expect(mockGetEarnAssetsList).toHaveBeenCalled());
  for (const [renderedProps] of mockSwapRender.mock.calls) {
    expect(renderedProps.depositToken?.symbol).not.toBe('WETH');
  }
  withoutWeth.unmount();

  // P1-03: Cold-start reopen on native ETH detects unresolved WETH funding record and blocks duplicate deposit
  const ethPay = {
    key: 'evm--1|eth',
    networkId: 'evm--1',
    accountId: 'account-1',
    amount: '1.5',
    fiatValueUsd: '3600',
    priceUsd: '2400',
    isDepositToken: true,
    token: {
      $key: 'eth',
      networkId: 'evm--1',
      address: '',
      symbol: 'ETH',
      name: 'Ether',
      decimals: 18,
      isNative: true,
    },
  };
  mockPayToken = ethPay;
  mockPayHeldTokens = [ethPay];
  mockAvailablePayTokens = [ethPay];
  mockGetEarnAssetsList.mockResolvedValue({
    assets: [item(nativeEth), item(canonicalWeth)],
  });
  mockUseEarnFunding.mockImplementation((scope: unknown) =>
    typeof scope === 'string' &&
    scope.toLowerCase().includes('0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2')
      ? { status: 'submitted', txId: '0xpending-weth-deposit' }
      : undefined,
  );
  const coldEthView = render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: nativeEth }}
      protocolInfo={{
        ...nativeProtocol,
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xf0bb20865277abd641a307eCe5Ee04E79073416C',
        symbol: 'ETH',
        earnAccount: {
          ...fundingAccount,
          accountId: 'account-1',
          networkId: 'evm--1',
        },
      }}
      payWith={{ acrossNetworks: true }}
    />,
  );
  await waitFor(() =>
    expect(mockReconcileDestination).toHaveBeenCalledWith(
      expect.objectContaining({
        depositKey: expect.stringMatching(
          /c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2/i,
        ),
      }),
    ),
  );
  expect(mockStakeRender).toHaveBeenLastCalledWith(
    expect.objectContaining({
      isDisabled: true,
    }),
  );
  coldEthView.unmount();

  // P1-03b: Re-entering via WETH entry while paying with ETH (or ETH entry when /v1/asset-list omits WETH) STILL recovers WETH record
  mockReconcileDestination.mockClear();
  mockStakeRender.mockClear();
  mockGetEarnAssetsList.mockResolvedValue({
    assets: [item(nativeEth)],
  });
  const coldWethView = render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: canonicalWeth }}
      protocolInfo={{
        ...nativeProtocol,
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xf0bb20865277abd641a307eCe5Ee04E79073416C',
        symbol: 'WETH',
        earnAccount: {
          ...fundingAccount,
          accountId: 'account-1',
          networkId: 'evm--1',
        },
      }}
      payWith={{ acrossNetworks: true }}
    />,
  );
  await waitFor(() =>
    expect(mockReconcileDestination).toHaveBeenCalledWith(
      expect.objectContaining({
        depositKey: expect.stringMatching(
          /c02aaa39b223fe8d0a0e5c4f27ead9083c756cc2/i,
        ),
      }),
    ),
  );
  expect(mockStakeRender).toHaveBeenLastCalledWith(
    expect.objectContaining({
      isDisabled: true,
    }),
  );
  coldWethView.unmount();

  // P2-R5-01: Completed sUSDe -> WETH swap handoff survives transient 3s stake-assets refresh failure and recovers on 10s refresh
  mockUseEarnFunding.mockReturnValue(undefined);
  mockReconcileDestination.mockClear();
  mockStakeRender.mockClear();
  mockSwapRender.mockClear();
  mockStakeApproval.mockReturnValue({
    approve: {
      approveType: EApproveType.Legacy,
      approveTarget: '0xf0bb20865277abd641a307eCe5Ee04E79073416C',
    },
    error: false,
    retry: jest.fn(),
  });
  mockPayToken = sUsde;
  mockPayHeldTokens = [sUsde];
  mockAvailablePayTokens = [sUsde];
  mockGetEarnAssetsList.mockResolvedValue({
    assets: [item(nativeEth), item(canonicalWeth)],
  });
  const handoffRecoveryView = render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: nativeEth }}
      protocolInfo={{
        ...nativeProtocol,
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xf0bb20865277abd641a307eCe5Ee04E79073416C',
        symbol: 'ETH',
        earnAccount: {
          ...fundingAccount,
          accountId: 'account-1',
          networkId: 'evm--1',
        },
      }}
      payWith={{ acrossNetworks: true }}
    />,
  );
  await waitFor(() =>
    expect(mockSwapRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        depositToken: expect.objectContaining({ symbol: 'WETH' }),
      }),
    ),
  );
  const swapFormProps =
    mockSwapRender.mock.calls[mockSwapRender.mock.calls.length - 1]?.[0];
  await act(async () => {
    swapFormProps?.onSwapped({
      amount: '0.0123',
      balance: '0.0123',
      fundingKey: 'swap-weth-1',
      fundingTxId: '0xswap-weth-1',
      funding: { kind: 'swap', actionLabel: 'Swap' },
    });
  });
  await waitFor(() =>
    expect(mockStakeRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tokenSymbol: 'WETH',
        isDisabled: false,
        initialAmount: '0.0123',
        autoSubmitKey: 1,
        completedFunding: { kind: 'swap', actionLabel: 'Swap' },
      }),
    ),
  );

  // Emit LocalPendingTxConfirmed: 3s refresh fails transiently, 10s refresh succeeds
  jest.useFakeTimers();
  try {
    mockGetEarnAssetsList
      .mockRejectedValueOnce(new OneKeyLocalError('transient 3s error'))
      .mockResolvedValueOnce({
        assets: [item(nativeEth), item(canonicalWeth)],
      });
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: '0xswap-weth-1',
        status: EDecodedTxStatus.Confirmed,
      });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(mockStakeRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tokenSymbol: 'WETH',
        isDisabled: true,
        initialAmount: '0.0123',
        autoSubmitKey: undefined,
        completedFunding: { kind: 'swap', actionLabel: 'Swap' },
      }),
    );

    await act(async () => {
      await jest.advanceTimersByTimeAsync(7000);
    });
    expect(mockStakeRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tokenSymbol: 'WETH',
        isDisabled: false,
        initialAmount: '0.0123',
        autoSubmitKey: 1,
        completedFunding: { kind: 'swap', actionLabel: 'Swap' },
      }),
    );

    // P2-R6-02: If a subsequent successful /v1/asset-list refresh omits WETH (returning only ETH),
    // the form stays pinned to WETH, disabled, with autoSubmitKey withheld until WETH returns
    mockGetEarnAssetsList
      .mockResolvedValueOnce({ assets: [item(nativeEth)] })
      .mockResolvedValueOnce({
        assets: [item(nativeEth), item(canonicalWeth)],
      });
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: '0xswap-weth-2',
        status: EDecodedTxStatus.Confirmed,
      });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(mockStakeRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tokenSymbol: 'WETH',
        isDisabled: true,
        initialAmount: '0.0123',
        autoSubmitKey: undefined,
        completedFunding: { kind: 'swap', actionLabel: 'Swap' },
      }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(7000);
    });
    expect(mockStakeRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tokenSymbol: 'WETH',
        isDisabled: false,
        initialAmount: '0.0123',
        autoSubmitKey: 1,
        completedFunding: { kind: 'swap', actionLabel: 'Swap' },
      }),
    );
  } finally {
    handoffRecoveryView.unmount();
    jest.useRealTimers();
  }

  // P2-R6-01: While swap confirmation modal is still open (before Done / onSwapped),
  // transient 3s asset refresh failure and 10s recovery keep EarnRouterSwapDepositForm mounted on WETH
  mockStakeRender.mockClear();
  mockSwapRender.mockClear();
  mockGetEarnAssetsList.mockResolvedValue({
    assets: [item(nativeEth), item(canonicalWeth)],
  });
  const preDoneView = render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: nativeEth }}
      protocolInfo={{
        ...nativeProtocol,
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xf0bb20865277abd641a307eCe5Ee04E79073416C',
        symbol: 'ETH',
        earnAccount: {
          ...fundingAccount,
          accountId: 'account-1',
          networkId: 'evm--1',
        },
      }}
      payWith={{ acrossNetworks: true }}
    />,
  );
  await waitFor(() =>
    expect(mockSwapRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        depositToken: expect.objectContaining({ symbol: 'WETH' }),
      }),
    ),
  );
  mockStakeRender.mockClear();
  const preDoneCallsBefore = mockSwapRender.mock.calls.length;
  jest.useFakeTimers();
  try {
    const preDoneInitialSwapProps =
      mockSwapRender.mock.calls[mockSwapRender.mock.calls.length - 1]?.[0];
    expect(preDoneInitialSwapProps?.fundingAssetGuard?.isCurrent()).toBe(true);
    act(() => {
      preDoneInitialSwapProps?.onSwapHold?.(true);
    });
    // P2-R6-01 + P2-R7-01: Both transient error AND temporary WETH omission while swap is held before Done preserve WETH target
    mockGetEarnAssetsList
      .mockRejectedValueOnce(new OneKeyLocalError('pre-done 3s error'))
      .mockResolvedValueOnce({
        assets: [item(nativeEth)],
      });
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: '0xswap-pre-done',
        status: EDecodedTxStatus.Confirmed,
      });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(mockStakeRender).not.toHaveBeenCalled();
    for (const [rendered] of mockSwapRender.mock.calls.slice(
      preDoneCallsBefore,
    )) {
      expect(rendered.depositToken?.symbol).toBe('WETH');
    }
    await act(async () => {
      await jest.advanceTimersByTimeAsync(7000);
    });
    for (const [rendered] of mockSwapRender.mock.calls.slice(
      preDoneCallsBefore,
    )) {
      expect(rendered.depositToken?.symbol).toBe('WETH');
    }
    expect(preDoneInitialSwapProps?.fundingAssetGuard?.isCurrent()).toBe(false);
    expect(mockSwapRender.mock.lastCall?.[0].fundingAssetGuard?.available).toBe(
      false,
    );
    expect(
      mockSwapRender.mock.lastCall?.[0].fundingAssetGuard?.isCurrent(),
    ).toBe(false);
    mockGetEarnAssetsList.mockResolvedValueOnce({
      assets: [item(nativeEth), item(canonicalWeth)],
    });
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: '0xswap-pre-done-recover',
        status: EDecodedTxStatus.Confirmed,
      });
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    const activeSwapProps =
      mockSwapRender.mock.calls[mockSwapRender.mock.calls.length - 1]?.[0];
    expect(activeSwapProps?.depositToken?.symbol).toBe('WETH');
    expect(preDoneInitialSwapProps?.fundingAssetGuard?.isCurrent()).toBe(false);
    expect(activeSwapProps?.fundingAssetGuard?.isCurrent()).toBe(true);
    await act(async () => {
      activeSwapProps?.onSwapped({
        amount: '0.025',
        balance: '0.025',
        fundingKey: 'swap-pre-done-key',
        fundingTxId: '0xswap-pre-done',
        funding: { kind: 'swap', actionLabel: 'Swap' },
      });
      activeSwapProps?.onSwapHold?.(false);
    });
    expect(mockStakeRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tokenSymbol: 'WETH',
        isDisabled: false,
        initialAmount: '0.025',
        autoSubmitKey: 1,
        completedFunding: { kind: 'swap', actionLabel: 'Swap' },
      }),
    );
  } finally {
    preDoneView.unmount();
    jest.useRealTimers();
  }

  // P2-R9-02 & P2-R9-03: Direct WETH / weETH deposits on ether.fi stay on direct stake form across 3s refresh failure (showing disabled + Retry without WETH->WETH self-swap) and report directPayInputs
  const weEthToken = {
    ...nativeEth,
    address: '0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee',
    symbol: 'weETH',
    name: 'Wrapped eETH',
    decimals: 18,
    networkId: 'evm--1',
    isNative: false,
  };
  const directWethPayToken: typeof sUsde = {
    ...sUsde,
    key: 'evm--1|0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2',
    networkId: 'evm--1',
    accountId: 'account-1',
    amount: '1.5',
    fiatValueUsd: '3600',
    priceUsd: '2400',
    isDepositToken: false,
    token: { ...canonicalWeth, $key: 'weth' },
  };
  mockPayToken = directWethPayToken;
  mockPayHeldTokens = [directWethPayToken];
  mockAvailablePayTokens = [directWethPayToken];
  mockStakeRender.mockClear();
  mockSwapRender.mockClear();
  const onTokenChange = jest.fn();
  mockGetEarnAssetsList.mockResolvedValue({
    assets: [item(nativeEth), item(canonicalWeth), item(weEthToken)],
  });
  const directWethView = render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: nativeEth }}
      protocolInfo={{
        ...nativeProtocol,
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xf0bb20865277abd641a307eCe5Ee04E79073416C',
        symbol: 'ETH',
        earnAccount: {
          ...fundingAccount,
          accountId: 'account-1',
          networkId: 'evm--1',
        },
      }}
      payWith={{ acrossNetworks: true, onTokenChange }}
    />,
  );
  await waitFor(() =>
    expect(mockStakeRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tokenSymbol: 'WETH',
        isDisabled: false,
      }),
    ),
  );
  expect(mockSwapRender).not.toHaveBeenCalled();
  expect(onTokenChange).toHaveBeenLastCalledWith(
    expect.objectContaining({
      symbol: 'WETH',
      directPayInputs: expect.arrayContaining([
        expect.objectContaining({
          address: '0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee',
        }),
      ]),
    }),
  );

  jest.useFakeTimers();
  try {
    mockSwapRender.mockClear();
    mockGetEarnAssetsList
      .mockRejectedValueOnce(
        new OneKeyLocalError('3s direct weth refresh error'),
      )
      .mockResolvedValueOnce({
        assets: [item(nativeEth), item(canonicalWeth), item(weEthToken)],
      });
    act(() => {
      appEventBus.emit(EAppEventBusNames.LocalPendingTxConfirmed, {
        accountId: 'account-1',
        networkId: 'evm--1',
        txid: '0xdirect-weth-refresh',
        status: EDecodedTxStatus.Confirmed,
      });
    });
    // At t = 3s: refresh fails -> must stay on direct WETH stake form (zero WETH->WETH Swap), disabled with Retry button visible
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(mockSwapRender).not.toHaveBeenCalled();
    expect(screen.getByTestId('stake-assets-retry')).toBeTruthy();
    expect(mockStakeRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tokenSymbol: 'WETH',
        isDisabled: true,
      }),
    );

    // At t = 10s: refresh succeeds -> direct WETH stake re-enables and Retry clears
    await act(async () => {
      await jest.advanceTimersByTimeAsync(7000);
    });
    expect(mockSwapRender).not.toHaveBeenCalled();
    expect(screen.queryByTestId('stake-assets-retry')).toBeNull();
    expect(mockStakeRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tokenSymbol: 'WETH',
        isDisabled: false,
      }),
    );
  } finally {
    directWethView.unmount();
    jest.useRealTimers();
  }

  // P2-R9-01: StakeSection clears incompatible initialAmount when initialAmountPaySymbol ('USDC') differs from actual default payToken ('ETH')
  const ethDefaultPayToken: typeof sUsde = {
    ...sUsde,
    key: 'evm--1|native',
    networkId: 'evm--1',
    accountId: 'account-1',
    amount: '1',
    fiatValueUsd: '2400',
    priceUsd: '2400',
    isDepositToken: false,
    token: { ...nativeEth, $key: 'eth' },
  };
  mockPayToken = ethDefaultPayToken;
  mockPayHeldTokens = [ethDefaultPayToken];
  mockAvailablePayTokens = [ethDefaultPayToken];
  mockSwapRender.mockClear();
  const onIncompatibleAmountClear = jest.fn();
  const usdcToken = {
    ...nativeEth,
    address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 6,
    networkId: 'evm--1',
    isNative: false,
  };
  const incompatiblePayView = render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      initialAmount="0.125"
      onAmountChange={onIncompatibleAmountClear}
      tokenInfo={{ ...tokenInfo, token: usdcToken }}
      protocolInfo={{
        ...nativeProtocol,
        networkId: 'evm--1',
        provider: 'morpho',
        vault: '0x9999999999999999999999999999999999999999',
        symbol: 'USDC',
        earnAccount: {
          ...fundingAccount,
          accountId: 'account-1',
          networkId: 'evm--1',
        },
      }}
      payWith={{ acrossNetworks: true, initialAmountPaySymbol: 'USDC' }}
    />,
  );
  expect(mockSwapRender).toHaveBeenLastCalledWith(
    expect.objectContaining({
      initialAmount: undefined,
    }),
  );
  expect(onIncompatibleAmountClear).toHaveBeenCalledWith('');
  incompatiblePayView.unmount();

  // P1-R10-01: Typing 32 sUSDe, completing swap into 0.0123 WETH, and wallet refresh switching payToken to WETH preserves initialAmount='0.0123' and autoSubmitKey=1
  mockPayToken = sUsde;
  mockPayHeldTokens = [sUsde];
  mockAvailablePayTokens = [sUsde];
  mockStakeRender.mockClear();
  mockSwapRender.mockClear();
  mockGetEarnAssetsList.mockResolvedValue({
    assets: [item(nativeEth), item(canonicalWeth)],
  });
  let controlledPayKey: string | undefined = sUsde.key;
  const onHandoffAmount = jest.fn();
  const onHandoffTokenChange = jest.fn();
  const drawSwapToWethHandoff = () => (
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      offerSwitch={<div />}
      tokenInfo={{ ...tokenInfo, token: nativeEth }}
      protocolInfo={{
        ...nativeProtocol,
        networkId: 'evm--1',
        provider: 'etherfi',
        vault: '0xf0bb20865277abd641a307eCe5Ee04E79073416C',
        symbol: 'ETH',
        earnAccount: {
          ...fundingAccount,
          accountId: 'account-1',
          networkId: 'evm--1',
        },
      }}
      payWith={{
        acrossNetworks: true,
        selectedKey: controlledPayKey,
        onHandoffAmount,
        onTokenChange: onHandoffTokenChange,
        onSelectedKeyChange: (nextKey) => {
          controlledPayKey = nextKey;
        },
      }}
    />
  );
  const swapToWethHandoffView = render(drawSwapToWethHandoff());
  await waitFor(() =>
    expect(mockSwapRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        depositToken: expect.objectContaining({ symbol: 'WETH' }),
      }),
    ),
  );
  const typedSwapProps =
    mockSwapRender.mock.calls[mockSwapRender.mock.calls.length - 1]?.[0];
  act(() => {
    typedSwapProps?.onAmountChange?.('32');
    typedSwapProps?.onTransferHold?.(sUsde);
  });
  expect(onHandoffTokenChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ symbol: 'sUSDe', isHeld: true }),
  );
  // P1-R12-01: Wallet refreshes and removes sUSDe BEFORE user clicks Done on swap confirmation
  mockStakeRender.mockClear();
  onHandoffTokenChange.mockClear();
  mockPayToken = ethDefaultPayToken;
  mockPayHeldTokens = [ethDefaultPayToken, directWethPayToken];
  mockAvailablePayTokens = [ethDefaultPayToken, directWethPayToken];
  swapToWethHandoffView.rerender(drawSwapToWethHandoff());
  expect(mockStakeRender).not.toHaveBeenCalled();
  for (const [reported] of onHandoffTokenChange.mock.calls) {
    expect(reported).toMatchObject({ symbol: 'sUSDe', isPicked: true });
  }
  onHandoffTokenChange.mockClear();
  const activeSwapProps =
    mockSwapRender.mock.calls[mockSwapRender.mock.calls.length - 1]?.[0];
  await act(async () => {
    activeSwapProps?.onSwapped({
      amount: '0.0123',
      balance: '0.0123',
      fundingKey: 'swap-r10-weth',
      fundingTxId: '0xswap-r10-weth',
      funding: { kind: 'swap', actionLabel: 'Swap' },
    });
  });
  expect(onHandoffAmount).toHaveBeenCalledWith(
    expect.objectContaining({
      amount: '0.0123',
      symbol: 'WETH',
      payKey: directWethPayToken.key,
    }),
  );
  // Child EarnStakeForm echoes initialAmount on mount without corrupting WETH handoff
  const mountedStakeProps =
    mockStakeRender.mock.calls[mockStakeRender.mock.calls.length - 1]?.[0];
  act(() => {
    mountedStakeProps?.onAmountChange?.('0.0123');
  });
  mockPayToken = directWethPayToken;
  swapToWethHandoffView.rerender(drawSwapToWethHandoff());
  expect(controlledPayKey).toBe(directWethPayToken.key);
  for (const [reported] of onHandoffTokenChange.mock.calls) {
    expect(reported).toMatchObject({ symbol: 'WETH', isPicked: true });
  }
  expect(mockStakeRender).toHaveBeenLastCalledWith(
    expect.objectContaining({
      tokenSymbol: 'WETH',
      initialAmount: '0.0123',
      autoSubmitKey: 1,
      isDisabled: false,
    }),
  );
  // P2-R13-02: Even if wallet still only lists sUSDe during active WETH handoff, opening Pay with selects WETH and picking sUSDe exits handoff back to sUSDe swap form
  mockPayCanPickOther = true;
  mockPayToken = sUsde;
  mockPayHeldTokens = [sUsde];
  mockAvailablePayTokens = [sUsde];
  controlledPayKey = undefined;
  mockPushModal.mockClear();
  swapToWethHandoffView.rerender(drawSwapToWethHandoff());
  fireEvent.click(screen.getByRole('button', { name: 'Select token' }));
  expect(mockPushModal).toHaveBeenCalledTimes(1);
  const pickerModalParams = mockPushModal.mock.calls[0]?.[1]?.params as {
    selectedToken?: {
      address?: string;
      isNative?: boolean;
      networkId?: string;
    };
    onSelect: (
      token: import('@onekeyhq/shared/src/routes').IEarnPayWithToken,
    ) => void;
  };
  expect(pickerModalParams.selectedToken).toMatchObject({
    address: canonicalWeth.address,
    isNative: false,
    networkId: 'evm--1',
  });
  mockSwapRender.mockClear();
  await act(async () => {
    pickerModalParams.onSelect({
      symbol: sUsde.token.symbol,
      name: sUsde.token.name,
      networkId: 'evm--1',
      contractAddress: sUsde.token.address,
      decimals: sUsde.token.decimals,
      logoURI: '',
      isNative: false,
      payWithAccountId: 'account-1',
    });
  });
  expect(controlledPayKey).toBe(sUsde.key);
  expect(mockSwapRender).toHaveBeenCalled();
  swapToWethHandoffView.unmount();

  // P2-R18-02 (120.1s expired first-frame cache): stale localDB ETH snapshot (isLoaded=true, isFreshLoaded=false) must NOT wipe restored '5' USDT draft before fresh ETH+USDT balances confirm
  const ethStalePayToken = {
    key: 'evm--1|eth',
    token: {
      $key: 'evm--1|eth',
      symbol: 'ETH',
      name: 'Ethereum',
      address: '',
      decimals: 18,
      isNative: true,
      networkId: 'evm--1',
    },
    networkId: 'evm--1',
    accountId: 'account-1',
    amount: '0.0005',
    fiatValueUsd: '1',
    priceUsd: '2000',
    isDepositToken: false,
  };
  const usdtFreshPayToken = {
    key: 'evm--1|usdt',
    token: {
      $key: 'evm--1|usdt',
      symbol: 'USDT',
      name: 'Tether USD',
      address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
      decimals: 6,
      isNative: false,
      networkId: 'evm--1',
    },
    networkId: 'evm--1',
    accountId: 'account-1',
    amount: '10',
    fiatValueUsd: '10',
    priceUsd: '1',
    isDepositToken: false,
  };
  const usdcVaultToken = {
    ...tokenInfo.token,
    $key: 'evm--1|usdc',
    symbol: 'USDC',
    name: 'USD Coin',
    address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    decimals: 6,
    isNative: false,
    networkId: 'evm--1',
  };
  const onRestoredAmountSpy = jest.fn<void, [string]>();
  mockPayLoaded = true;
  mockPayFreshLoaded = false;
  mockPayCanPickOther = true;
  mockPayToken = ethStalePayToken;
  mockPayHeldTokens = [ethStalePayToken];
  mockAvailablePayTokens = [ethStalePayToken];
  const drawStaleRestore = (initialAmountPayAsset?: string) => (
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: usdcVaultToken }}
      protocolInfo={{
        ...nativeProtocol,
        provider: 'Morpho',
        symbol: 'USDC',
        vault: '0x7777777777777777777777777777777777777777',
      }}
      initialAmount="5.00"
      onAmountChange={onRestoredAmountSpy}
      payWith={{
        acrossNetworks: true,
        initialAmountPaySymbol: 'USDT',
        initialAmountPayAsset,
      }}
    />
  );
  const staleRestoreView = render(drawStaleRestore());
  // Simulate mount echo from EarnRouterSwapDepositForm while stale ETH cache is displayed
  act(() => {
    const lastProps =
      mockSwapRender.mock.calls[mockSwapRender.mock.calls.length - 1]?.[0];
    expect(lastProps?.isPaymentSelectionBlocked).toBe(true);
    lastProps?.onAmountChange?.('5');
  });
  expect(mockSwapRender.mock.lastCall?.[0]?.isPaymentSelectionBlocked).toBe(
    true,
  );
  expect(onRestoredAmountSpy).not.toHaveBeenCalledWith('');

  // Fresh balances return ($1 ETH + $10 USDT, isFreshLoaded=true): switches to USDT and keeps '5'
  mockPayFreshLoaded = true;
  mockPayToken = usdtFreshPayToken;
  mockPayHeldTokens = [usdtFreshPayToken, ethStalePayToken];
  mockAvailablePayTokens = [usdtFreshPayToken, ethStalePayToken];
  staleRestoreView.rerender(drawStaleRestore());
  const finalSwapProps =
    mockSwapRender.mock.calls[mockSwapRender.mock.calls.length - 1]?.[0];
  expect(finalSwapProps?.isPaymentSelectionBlocked).toBe(false);
  expect(finalSwapProps?.isDisabled).toBe(false);
  expect(onRestoredAmountSpy).not.toHaveBeenCalledWith('');
  staleRestoreView.unmount();
  for (const source of [
    'evm--42161|0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
    'evm--1|0x7777777777777777777777777777777777777777',
  ]) {
    const changedAsset = render(drawStaleRestore(source));
    expect(onRestoredAmountSpy).toHaveBeenCalledWith('');
    changedAsset.unmount();
    onRestoredAmountSpy.mockClear();
  }

  // R20-01: Direct Stake / Aave Supply provisional USDC cache while '5' USDT draft is pending confirmation disables direct stake & blocks onConfirm
  mockPayLoaded = true;
  mockPayFreshLoaded = false;
  mockPayToken = undefined;
  mockPayHeldTokens = [];
  mockAvailablePayTokens = [];
  mockStakeRender.mockClear();
  const directGuardView = render(drawStaleRestore());
  expect(mockStakeRender).toHaveBeenLastCalledWith(
    expect.objectContaining({
      isDisabled: true,
    }),
  );
  directGuardView.unmount();

  // R20-02: Real user edit ('1') while provisional cache shows USDT tags '1' as USDT (never old ETH draft), so fresh ETH arrival clears '1' instead of unlocking '1 ETH'
  const onEditDuringPendingSpy = jest.fn<void, [string]>();
  mockPayLoaded = true;
  mockPayFreshLoaded = false;
  mockPayToken = usdtFreshPayToken;
  mockPayHeldTokens = [usdtFreshPayToken];
  mockAvailablePayTokens = [usdtFreshPayToken];
  const drawReverseControl = () => (
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{ ...tokenInfo, token: usdcVaultToken }}
      protocolInfo={{
        ...nativeProtocol,
        provider: 'Morpho',
        symbol: 'USDC',
        vault: '0x7777777777777777777777777777777777777777',
      }}
      initialAmount="5"
      onAmountChange={onEditDuringPendingSpy}
      payWith={{
        acrossNetworks: true,
        initialAmountPaySymbol: 'ETH',
      }}
    />
  );
  const reverseControlView = render(drawReverseControl());
  const pendingSwapProps =
    mockSwapRender.mock.calls[mockSwapRender.mock.calls.length - 1]?.[0];
  expect(pendingSwapProps?.isDisabled).toBe(true);
  act(() => {
    pendingSwapProps?.onAmountChange?.('1');
  });
  mockPayFreshLoaded = true;
  mockPayToken = ethStalePayToken;
  mockPayHeldTokens = [ethStalePayToken];
  mockAvailablePayTokens = [ethStalePayToken];
  reverseControlView.rerender(drawReverseControl());
  expect(onEditDuringPendingSpy).toHaveBeenLastCalledWith('');
  reverseControlView.unmount();
});

it('reports a direct payment asset only after an empty wallet has been confirmed', () => {
  const onTokenChange = jest.fn();
  mockAvailablePayTokens = [];
  const draw = () => (
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={{ ...nativeProtocol, provider: 'Morpho' }}
      payWith={{ acrossNetworks: true, onTokenChange }}
    />
  );
  mockPayFreshLoaded = false;
  const view = render(draw());
  expect(onTokenChange.mock.lastCall?.[1]).toBeUndefined();
  mockPayFreshLoaded = true;
  view.rerender(draw());
  expect(onTokenChange).toHaveBeenLastCalledWith(
    undefined,
    `evm--1|${EthereumWETH.toLowerCase()}`,
  );
  mockPayHasError = true;
  view.rerender(draw());
  expect(onTokenChange.mock.lastCall?.[1]).toBeUndefined();
});

it('does not publish the page token as a direct source after the vault asset request fails', async () => {
  mockGetEarnAssetsList.mockRejectedValueOnce(
    new OneKeyLocalError('asset request failed'),
  );
  const onTokenChange = jest.fn();
  render(
    <StakeSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={{
        ...tokenInfo,
        token: {
          ...eth,
          networkId: 'evm--1',
          uniqueKey: 'evm--1|',
          coingeckoId: 'ethereum',
          logoURI: '',
          totalSupply: '0',
          riskLevel: 0,
        },
      }}
      protocolInfo={{
        ...nativeProtocol,
        provider: 'etherfi',
        vault: '0xf0bb20865277abd641a307ece5ee04e79073416c',
        symbol: 'ETH',
      }}
      payWith={{ acrossNetworks: true, onTokenChange }}
    />,
  );
  await screen.findByTestId('stake-assets-retry');
  expect(onTokenChange.mock.lastCall?.[1]).toBeUndefined();
});
