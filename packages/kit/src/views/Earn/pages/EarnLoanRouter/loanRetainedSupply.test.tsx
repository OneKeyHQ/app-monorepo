/** @jest-environment jsdom */
/* eslint-disable import/first */

import { type ReactNode, StrictMode } from 'react';

import EarnLoanRouter from '.';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale/enum/translations';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalStakingRoutes } from '@onekeyhq/shared/src/routes';

import { readLoanMarketsSheet } from './phone/loanMarketsSheetStore';

import type { ILoanRouteFacts, ILoanRouterToken } from './loanRouter.utils';

const mockShowAccountSelector = jest.fn();
const mockCreateAddress = jest.fn(async () => ({ accounts: [{ id: 'new' }] }));
let mockAddressToCreate: ILoanRouteFacts['createAddress'];
const mockStart = jest.fn();
const mockRunParams = jest.fn();
const mockPayParams = jest.fn();
const mockAcknowledgeSupply = jest.fn(async () => false);
const mockSwap = jest.fn(async () => ({
  amount: '10',
  balance: '10',
  receipt: { scope: 'swap', txId: 'swap-tx' },
}));
const mockGetFunding = jest.fn<Promise<unknown>, [string]>();
const mockDialogShow = jest.fn<
  void,
  [
    {
      title?: string;
      description?: string;
      onConfirm?: () => Promise<void>;
      onClose?: () => void;
    },
  ]
>();
const mockReconcileFunding = jest.fn(async () => {});
const mockPushHistory = jest.fn();
const mockPushPositions = jest.fn();
const mockPushReserve = jest.fn();
let mockOpenReserve:
  | ((route: typeof mockRoute, side: 'supply' | 'borrow') => void)
  | undefined;
const mockPopToEarnHome = jest.fn<Promise<void>, unknown[]>(async () => {});
const mockRefreshPayTokens = jest.fn(async () => {});
const mockRefreshFacts = jest.fn(async () => {});
const mockOwnerVerify = jest.fn<Promise<boolean>, [() => boolean]>(
  async (current) => current(),
);
let mockPageFocused = true;
// The Loans phase as dev settings turn it on for QA
let mockLoansPhase = false;
const mockPush = jest.fn();
// The window's width: 1024 px and wider, and 768 px and wider
let mockGtLg = false;
let mockDesktopDesign = false;
let mockHeaderTitle: (() => ReactNode) | undefined;
let mockHeaderRight: (() => ReactNode) | undefined;
const mockPushModal = jest.fn<
  void,
  [
    unknown,
    { params: { onSelect: (pick: { kind: 'token'; symbol: string }) => void } },
  ]
>();
const mockLoanNavigation = {
  pushModal: mockPushModal,
  push: mockPush,
  pop: jest.fn(),
  popStack: jest.fn(),
  setOptions: jest.fn(),
  setParams: jest.fn(),
  addListener: jest.fn(() => () => undefined),
  isFocused: () => mockPageFocused,
};
let mockFactsRevision = 1;
let mockAccountId = 'account';
let mockExternalOwnerToken: string | undefined;
let mockExternalRevision = '0|0';
let mockSelectorStorageReady = true;
let mockMarketsLoaded = true;
let mockMissingReserves = false;
let mockReservesUnavailable = false;
let mockMorphoEntry: unknown;
let mockFactsLoaded = true;
let mockHasFailedRoutes = false;
let mockFactsCurrent = true;
let mockIdentityRevision = 0;
let mockAddressMatches = true;
const mockCheckAddress = jest.fn(async () => mockAddressMatches);
let mockHasFacts = true;
let mockHasAlternative = false;
let mockOpenedKey: string | undefined;
let mockEmptyPlan = false;
let mockDraftOwner:
  | { accountId?: string; indexedAccountId?: string; ownerToken?: string }
  | undefined;
const mockPayWith = {
  isLoaded: true,
  isQuoting: false,
  isSwapping: false,
  isBridging: false,
  isSwapRunning: false,
  isPayerSelectionPending: false,
  isPaymentSelectionCurrent: () => true,
  payToken: { amount: '100', token: { symbol: 'DAI', decimals: 18 } },
  payTokenFor: () => ({ networkId: 'evm--1', token: { symbol: 'ETH' } }),
  openPicker: jest.fn(),
  setPickedKey: jest.fn(),
  holdPayer: jest.fn(),
  swap: mockSwap,
  canSwap: true,
  payMax: '100',
  nativeReserveGas: undefined as number | undefined,
  isNativeReserveReady: true,
  isPayBalanceCurrent: jest.fn(() => true),
  estimatedSupply: '10',
  hasNoRoute: false,
  noRouteReason: undefined as string | undefined,
  hasFundedSwap: false,
  canReconcileFunding: false,
  isRecheckingFunding: false,
  reconcileFunding: mockReconcileFunding,
  fundingKey: '',
  fundedReceipt: undefined as { scope: string; txId: string } | undefined,
  wrappedFundingToken: undefined as ILoanRouterToken | undefined,
  keepWrappedPick: jest.fn(),
  refresh: mockRefreshPayTokens,
  isSwapFundingUnavailable: false,
  isStandaloneSwap: false,
  shownSupply: undefined as string | undefined,
  payTokens: [] as {
    key: string;
    networkId: string;
    amount: string;
    accountId?: string;
    token: {
      symbol: string;
      address?: string;
      isNative?: boolean;
      balanceMultiplier?: string;
    };
  }[],
};
const mockFundingSnapshot = jest.fn((scope: string) => {
  const receipt = mockPayWith.fundedReceipt;
  return receipt?.scope === scope
    ? { status: 'funded', txId: receipt.txId }
    : undefined;
});
type IGetMetrics = typeof import('./loanRouter.utils').getLoanRouteMetrics;
const defaultMetrics: IGetMetrics = () => ({
  maxLtv: 0.7,
  maxBorrow: 100,
  netApy: 1,
});
const mockMetrics = jest.fn(defaultMetrics);
const mockRun = {
  phase: 'idle',
  fundedSupplyAmount: '10' as string | undefined,
  isRunning: false,
  canReconcile: false,
  isRechecking: false,
  isClosingSupply: false,
  canAcknowledgeSupply: true,
  hasApprovalStep: false,
  start: mockStart,
  reset: jest.fn(),
  reconcile: jest.fn(async () => {}),
  acknowledgeDone: jest.fn(),
  acknowledgeFundedSupply: mockAcknowledgeSupply,
  pendingStep: undefined as string | undefined,
};
// The ways row's state, as useEarnWays would hand it over
type IMockWays = {
  visible: boolean;
  active: boolean;
  phase?: 'idle' | 'funding' | 'added';
  // What a whole payment across brought, once it landed
  landed?: string;
  landedOrderAmount?: string;
  button?: { label: string; loading: boolean; disabled: boolean };
  // Buy and Receive: the form's second button, the row hidden
  secondary?: { label: string; onPress: () => void };
  run: jest.Mock;
};
const mockWaysRun = jest.fn(async () => {});
let mockWays: IMockWays = { visible: false, active: false, run: mockWaysRun };
const mockWaysParams = jest.fn();
const mockFeeShortfallParams = jest.fn();
const mockGetBorrowEstimateFee = jest.fn(
  async (_params: unknown) => undefined as unknown,
);
let mockRunPromiseResult = false;
let mockFeeShort = false;
const mockRoute = {
  key: 'route',
  marketLabel: 'Aave',
  market: {
    provider: 'aave',
    networkId: 'evm--1',
    marketAddress: '0xmarket',
    name: 'Aave',
    logoURI: '',
    network: { networkId: 'evm--1', name: 'Ethereum', logoURI: 'eth.png' },
  },
  collateral: {
    address: '0xeth',
    symbol: 'ETH',
    decimals: 18,
    networkId: 'evm--1',
    reserveAddress: '0xeth',
    logoURI: '',
  },
  borrow: {
    borrowFactor: 1,
    address: '0xusd',
    symbol: 'USDC',
    decimals: 6,
    networkId: 'evm--1',
    reserveAddress: '0xusd',
    logoURI: '',
  },
};
let mockLtvBar:
  | {
      used: number;
      value: number;
      cap?: number;
      liquidation?: number;
      isPreview: boolean;
    }
  | undefined;
let mockFacts = {
  borrowableNow: undefined as number | undefined,
  liquidationLtv: undefined as number | undefined,
  eModeLabel: undefined as string | undefined,
  networkAccountId: 'account',
  accountAddress: '0xowner',
  hasAccount: true,
  collateralPrice: 100,
  borrowPrice: 1,
  collateralValue: 1000,
  debtValue: 100,
  collateralSupplied: 10,
  collateralAssets: [] as { symbol: string }[],
  debtAssets: [] as { symbol: string }[],
  maxLtv: 0.7,
  liquidity: 10_000,
  walletBalance: '100',
  wrappedWalletBalance: undefined as
    | { address: string; amount: string }
    | undefined,
  canBorrowHere: true,
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@react-navigation/core', () => ({
  ...jest.requireActual<typeof import('@react-navigation/core')>(
    '@react-navigation/core',
  ),
  useIsFocused: () => mockPageFocused,
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<typeof import('@react-navigation/native')>(
    '@react-navigation/native',
  ),
  useNavigation: () => mockLoanNavigation,
}));
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const View = ({
    children,
    testID,
    style,
  }: {
    children?: React.ReactNode;
    testID?: string;
    style?: { color?: string };
  }) =>
    React.createElement(
      'div',
      { 'data-testid': testID, 'data-color': style?.color },
      children,
    );
  const Page = Object.assign(View, {
    Header: ({
      headerTitle,
      headerRight,
    }: {
      headerTitle?: () => ReactNode;
      headerRight?: () => ReactNode;
    }) => {
      mockHeaderTitle = headerTitle;
      mockHeaderRight = headerRight;
      return null;
    },
    Body: View,
    Footer: View,
    FooterActions: ({
      onCancel,
      onConfirm,
      cancelButtonProps,
      confirmButtonProps,
    }: {
      onCancel?: () => void;
      onConfirm?: () => void;
      cancelButtonProps?: { testID?: string };
      confirmButtonProps?: { testID?: string };
    }) =>
      React.createElement(
        React.Fragment,
        null,
        React.createElement('button', {
          'data-testid': cancelButtonProps?.testID,
          onClick: onCancel,
        }),
        React.createElement('button', {
          'data-testid': confirmButtonProps?.testID,
          onClick: onConfirm,
        }),
      ),
  });
  const Button = ({
    children,
    onPress,
    disabled,
    testID,
  }: {
    children?: React.ReactNode;
    onPress?: () => void;
    disabled?: boolean;
    testID?: string;
  }) =>
    React.createElement(
      'button',
      { 'data-testid': testID, onClick: onPress, disabled },
      children,
    );
  return {
    Page,
    Badge: View,
    Button,
    Dialog: {
      show: (params: Parameters<typeof mockDialogShow>[0]) =>
        mockDialogShow(params),
    },
    HeightTransition: View,
    Icon: () => null,
    IconButton: ({
      testID,
      disabled,
      onPress,
    }: {
      testID?: string;
      disabled?: boolean;
      onPress?: () => void;
    }) =>
      React.createElement('button', {
        'data-testid': testID,
        'data-icon-button': 'true',
        onClick: onPress,
        disabled,
      }),
    ScrollView: View,
    SizableText: View,
    Skeleton: Object.assign(() => null, {
      BodyMd: () => null,
      HeadingXl: () =>
        React.createElement('span', {
          'data-testid': 'loan-figure-placeholder',
        }),
    }),
    Stack: View,
    XStack: View,
    YStack: View,
    useMedia: () => ({ gtLg: mockGtLg, gtMd: false }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getEarnFunding: (key: string) => mockGetFunding(key),
      getBorrowEstimateFee: (params: unknown) =>
        mockGetBorrowEstimateFee(params),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({
    children,
  }: {
    children: React.ReactNode;
  }) => children,
}));
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorTrigger',
  () => ({
    useAccountSelectorTrigger: () => ({
      showAccountSelector: mockShowAccountSelector,
    }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorCreateAddress',
  () => ({
    useAccountSelectorCreateAddress: () => ({
      createAddress: mockCreateAddress,
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: 'usd', symbol: '$' }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockLoanNavigation,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({
    params: {
      collateral: 'ETH',
      borrow: 'USDC',
      networkId: mockHasAlternative ? undefined : 'evm--1',
      routeKey: mockOpenedKey ?? (mockHasAlternative ? 'route' : undefined),
      collateralAmount: mockEmptyPlan ? undefined : '7',
      borrowAmount: mockEmptyPlan ? undefined : '2',
      draftOwner: mockDraftOwner,
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    fn: () => Promise<unknown>,
    _deps?: unknown,
    options?: { debounced?: number },
  ) => {
    if (mockRunPromiseResult && options?.debounced === 350) void fn();
    return { result: undefined };
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/earn', () => ({
  useEarnAtom: () => [{ availableAssetsByType: {} }],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useAccountSelectorStorageInitDoneAtom: () => [mockSelectorStorageReady],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { earn: 'earn' },
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  // The Loans phase on, with the phases it builds on, or off as for a
  // rollback: native and narrow web then keep the Loans window's form, which
  // these tests drive
  useDevSettingsPersistAtom: () => [
    mockLoansPhase
      ? {
          enabled: true,
          settings: {
            earnPhonePhases: { home: true, portfolio: true, loans: true },
          },
        }
      : { enabled: true, settings: { earnPhonePhases: { loans: false } } },
  ],
}));
jest.mock(
  '../../../Discovery/components/DiscoveryBrowserProviderMirror',
  () => ({
    DiscoveryBrowserProviderMirror: ({
      children,
    }: {
      children: React.ReactNode;
    }) => children,
  }),
);
jest.mock('../../EarnProviderMirror', () => ({
  EarnProviderMirror: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../../components/desktopHome/EarnAccountMarketsError', () => ({
  EarnAccountMarketsError: ({
    onRetry,
    title,
    testID = 'earn-account-markets-retry',
  }: {
    onRetry: () => Promise<void>;
    title?: string;
    testID?: string;
  }) => (
    <button
      type="button"
      data-testid={testID}
      onClick={() => {
        void onRetry();
      }}
    >
      {title ?? 'global.failed'}
    </button>
  ),
}));
jest.mock('../../components/EarnWaysRow', () => {
  const utils = jest.requireActual<
    typeof import('../../components/EarnWaysRow/earnWays.utils')
  >('../../components/EarnWaysRow/earnWays.utils');
  return {
    buildEarnBalanceNeed: utils.buildEarnBalanceNeed,
    buildEarnTransferNeed: utils.buildEarnTransferNeed,
    getEarnWaysSecondaryAction: (ways: IMockWays) => ways.secondary,
    isEarnTransferSent: () => false,
    isEarnWayShort: utils.isEarnWayShort,
    shouldEstimateEarnFee: utils.shouldEstimateEarnFee,
    showEarnErrorToast: jest.fn(),
    useEarnWays: (params: unknown) => {
      mockWaysParams(params);
      return mockWays;
    },
    useEarnFeeShortfall: (params: unknown) => {
      mockFeeShortfallParams(params);
      return {
        isFeeShort: mockFeeShort,
        need: undefined,
        feeShortfall: undefined,
        refresh: jest.fn(),
      };
    },
    useEarnFeeShortReason: () => (mockFeeShort ? 'Not enough ETH' : undefined),
    EarnWaysRow: ({
      ways,
      compact,
      reason,
    }: {
      ways: IMockWays;
      compact?: boolean;
      reason?: string;
    }) =>
      ways.visible && (!ways.secondary || (compact && reason)) ? (
        <div data-testid={compact ? 'earn-ways-row-compact' : 'earn-ways-row'}>
          {reason}
        </div>
      ) : null,
  };
});
jest.mock('../../../Staking/components/EarnFormFooter', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    EARN_FULL_WIDTH_BUTTONS: {},
    EARN_HALF_BUTTON: {},
    EarnFormActionPlacementContext: React.createContext('footer'),
    EarnFormFooter: ({
      confirmButtonProps,
      confirmText,
      extraContent,
      progress,
      secondaryAction,
    }: {
      confirmButtonProps: {
        onPress: () => void;
        disabled?: boolean;
        loading?: boolean;
        opacity?: number;
      };
      confirmText: string;
      extraContent?: ReactNode;
      progress?: ReactNode;
      secondaryAction?: { label: string; onPress: () => void };
    }) =>
      React.createElement(
        React.Fragment,
        null,
        extraContent
          ? React.createElement(
              'div',
              { 'data-testid': 'earn-form-footer-extra' },
              extraContent,
            )
          : null,
        progress,
        React.createElement(
          'button',
          {
            'data-testid': 'submit',
            'data-loading': confirmButtonProps.loading ? 'true' : undefined,
            'data-opacity': confirmButtonProps.opacity,
            onClick: confirmButtonProps.onPress,
            disabled: confirmButtonProps.disabled,
          },
          confirmText,
        ),
        // Beside the main button; after it here, so what stands over the
        // buttons stays the main one's previous sibling
        secondaryAction
          ? React.createElement(
              'button',
              {
                'data-testid': 'earn-form-secondary-action',
                onClick: secondaryAction.onPress,
              },
              secondaryAction.label,
            )
          : null,
      ),
  };
});
jest.mock('../../../Staking/components/EarnRiskWarningDialog', () => ({
  useEarnRiskWarningGate: () => async () => true,
}));
jest.mock('../../../Staking/components/StakeProgress', () => ({
  StakeProgress: ({
    currentStep,
    step1Label,
    step2Label,
    step3LabelId,
    isRunning,
  }: {
    currentStep: number;
    step1Label: string;
    step2Label: string;
    step3LabelId?: string;
    isRunning?: boolean;
  }) => (
    <div
      data-testid="loan-steps"
      data-step={currentStep}
      data-running={isRunning ? 'true' : 'false'}
    >
      {[step1Label, step2Label, step3LabelId].filter(Boolean).join('|')}
    </div>
  ),
}));
jest.mock('../../../Staking/components/StakingAmountInput', () => ({
  StakingAmountInput: ({
    title,
    inputProps,
    value,
    disabled,
    onChange,
    balanceProps,
    bottomContent,
    hideStages,
    enableMaxAmount,
    tokenSelectorTriggerProps,
  }: {
    title?: string;
    inputProps: { testID: string };
    value?: string;
    disabled?: boolean;
    onChange: (value: string) => void;
    balanceProps?: { onPress?: () => void; value?: string };
    bottomContent?: ReactNode;
    hideStages?: boolean;
    enableMaxAmount?: boolean;
    tokenSelectorTriggerProps?: {
      onPress?: () => void;
      testID?: string;
      disabled?: boolean;
      selectedNetworkImageUri?: string;
      selectedTokenSymbol?: string;
    };
  }) => (
    <>
      <span data-testid={`${inputProps.testID}-title`}>{title}</span>
      {!hideStages ? <span>25%</span> : null}
      {enableMaxAmount ? <span>Max</span> : null}
      <input
        data-testid={inputProps.testID}
        value={value ?? ''}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      <span data-testid={`${inputProps.testID}-balance`}>
        {balanceProps?.value}
      </span>
      {tokenSelectorTriggerProps?.testID ? (
        <button
          type="button"
          aria-label="Select payment token"
          data-testid={tokenSelectorTriggerProps.testID}
          data-network={tokenSelectorTriggerProps.selectedNetworkImageUri}
          data-symbol={tokenSelectorTriggerProps.selectedTokenSymbol}
          disabled={tokenSelectorTriggerProps.disabled}
          onClick={tokenSelectorTriggerProps.onPress}
        />
      ) : null}
      <button
        type="button"
        aria-label="Max"
        data-testid={`${inputProps.testID}-max`}
        disabled={!balanceProps?.onPress}
        onClick={balanceProps?.onPress}
      />
      {bottomContent}
    </>
  ),
}));
jest.mock('../../../Staking/components/StakingAmountResultLine', () => ({
  StakingAmountResultLine: ({
    testID,
    value,
  }: {
    testID: string;
    value?: string;
  }) => <span data-testid={testID}>{value}</span>,
}));
jest.mock('../../../Staking/components/UniversalStake/EarnFormSummary', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    EarnFormCompactContext: React.createContext(false),
    EarnFormRow: ({ testID, value }: { testID?: string; value?: ReactNode }) =>
      React.createElement('div', { 'data-testid': testID }, value),
  };
});
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    payWith: 'Pay with',
    switchAccount: 'Switch account',
    loanNotLent: (symbol: string, eMode?: string) =>
      eMode
        ? `Cannot borrow ${symbol} in ${eMode} E-Mode`
        : `Cannot borrow ${symbol}`,
    loanLiquidity: (amount: string) => `Liquidity left ${amount}`,
    loanMaxLtv: (limit: string, projected?: string) =>
      projected
        ? `Projected ${projected}, maximum ${limit}`
        : `Maximum LTV ${limit}`,
    supplyAndBorrow: 'Supply and Borrow',
    swapSupplyAndBorrow: 'Swap Supply Borrow',
    bridgeSupplyAndBorrow: 'Bridge Supply Borrow',
    loanSupplied: () => 'Supplied',
    loanDone: () => 'Done',
    loanLtv: 'LTV',
    loanMaxShort: (ltv: string) => `Max ${ltv}`,
    loadFailed: 'Unable to load',
    loanCurrentLtv: 'Current LTV',
    loanPosition: 'Position',
    loanPoolInfo: 'Pool',
    loanNetApyHeader: () => 'Net APY',
    swapAnd: (action: string) => `Swap and ${action}`,
    bridgeAnd: (action: string) => `Bridge and ${action}`,
    loanNoMarket: () => 'No market',
    loanDataUnavailable: 'Unavailable',
    noFundsOnNetwork: (network: string) => `No funds on ${network}`,
    youSupply: 'You supply',
  }),
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('../../components/desktopHome/EarnHeaderPick', () => ({
  EARN_HEADER_PICK_STYLE: {},
  EarnHeaderOffersSide: ({
    network,
    children,
  }: {
    network?: ReactNode;
    children?: ReactNode;
  }) => (
    <>
      {network}
      {children}
    </>
  ),
}));
jest.mock('../../components/desktopHome/EarnLoanAssetLogos', () => ({
  EarnLoanAssetLogos: () => null,
}));
jest.mock('../../components/desktopHome/useEarnDesktopHomeData', () => ({
  useEarnDesktopMarkets: () => ({
    isPublicMarketCurrent: () => !mockReservesUnavailable,
    markets: [
      {
        market: mockRoute.market,
        reserves: mockMissingReserves ? undefined : {},
        reservesUnavailable: mockReservesUnavailable,
      },
      ...(mockMorphoEntry ? [mockMorphoEntry] : []),
    ],
    isLoaded: mockMarketsLoaded,
  }),
  useEarnDesktopWalletHoldings: () => ({ networkGroups: [] }),
}));
jest.mock('../../hooks/useVerifiedExternalWalletOwner', () => ({
  useVerifiedExternalWalletOwner: () => {
    const token = mockExternalOwnerToken;
    const revision = mockExternalRevision;
    const isCurrent = () =>
      Boolean(
        token &&
        token === mockExternalOwnerToken &&
        revision === mockExternalRevision,
      );
    return {
      ownerToken: token,
      sharedRevision: revision,
      validationRevision: revision,
      isReady: Boolean(token),
      isCurrent,
      verifyCurrent: () => mockOwnerVerify(isCurrent),
      subscribe: () => () => undefined,
      retry: async () => false,
    };
  },
}));
jest.mock('../../hooks/useEarnSelectorRevision', () => ({
  useEarnSelectorRevision: () => ({
    version: 0,
    isAligned: true,
    isCurrent: () => true,
    isOwnerCurrent: () => true,
    isSelectionCurrent: () => true,
  }),
}));
// A narrow window, as useMedia says
jest.mock('../../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../../hooks/useEarnLayout')>(
    '../../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => mockDesktopDesign,
}));
jest.mock('../../earnWindowReturn', () => ({
  leaveEarnWindowFor: jest.fn(),
  useEarnWindowScope: () => undefined,
}));
jest.mock('../../../Borrow/borrowUtils', () => ({
  BorrowNavigation: {
    pushToBorrowHistory: (...args: unknown[]): unknown =>
      mockPushHistory(...args),
    pushToBorrowReserveDetails: (...args: unknown[]): unknown =>
      mockPushReserve(...args),
  },
}));
jest.mock('../../earnUtils', () => ({
  EarnNavigation: {
    pushToEarnPositions: (...args: unknown[]): unknown =>
      mockPushPositions(...args),
    popToEarnHome: (...args: unknown[]) => mockPopToEarnHome(...args),
  },
}));
jest.mock('../EarnRouter/EarnDepositDone', () => ({
  EarnDoneHeader: ({ line }: { line?: string }) =>
    line ? <div data-testid="earn-loan-done-line">{line}</div> : null,
  formatDoneAmount: () => '10 ETH',
}));
jest.mock('../EarnRouter/earnFundingRegistry', () => ({
  ...jest.requireActual<typeof import('../EarnRouter/earnFundingRegistry')>(
    '../EarnRouter/earnFundingRegistry',
  ),
  getEarnFunding: (scope: string) => mockFundingSnapshot(scope),
}));
jest.mock('./LoanLegends', () => ({
  LoanHealthLegend: () => null,
  LoanLegendLabel: () => null,
  LoanLtvLegend: () => null,
}));
jest.mock('./LoanLtvBar', () => ({ LoanLtvBar: () => null }));
jest.mock('../EarnRouter/EarnOfferOptionCard', () => ({
  OfferMark: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('./LoanRouterParts', () => ({
  LoanMarketLinks: () => null,
  LoanPairTitle: (
    props: import('react').ComponentProps<
      typeof import('./LoanRouterParts').LoanPairTitle
    >,
  ) => {
    const { LoanPairTitle } =
      jest.requireActual<typeof import('./LoanRouterParts')>(
        './LoanRouterParts',
      );
    return <LoanPairTitle {...props} />;
  },
  LoanPickBar: ({
    supply,
  }: {
    supply: {
      testID: string;
      pick: { symbol?: string };
      disabled?: boolean;
      locked?: boolean;
      onPress: () => void;
    };
  }) => (
    <button
      type="button"
      data-testid={supply.testID}
      data-locked={supply.locked ? 'true' : undefined}
      data-dimmed={supply.disabled ? 'true' : undefined}
      disabled={supply.disabled || supply.locked}
      onClick={supply.onPress}
    >
      {supply.pick.symbol}
    </button>
  ),
  LoanPickNetwork: ({
    locked,
    onSelect,
  }: {
    locked?: boolean;
    onSelect: (networkId?: string) => void;
  }) => (
    <>
      <button
        type="button"
        aria-label="Base"
        data-testid="earn-loan-pick-network-base"
        disabled={locked}
        onClick={() => onSelect('evm--8453')}
      />
      <button
        type="button"
        aria-label="Ethereum"
        data-testid="earn-loan-pick-network-ethereum"
        disabled={locked}
        onClick={() => onSelect('evm--1')}
      />
    </>
  ),
  LoanRouteList: ({
    items,
    isSettled,
    onOpenReserve,
    onSelect,
  }: {
    items: { route: { key: string }; isBlocked: boolean; payPath?: string }[];
    isSettled: boolean;
    onSelect: (key: string) => void;
    onOpenReserve?: (
      route: typeof mockRoute,
      side: 'supply' | 'borrow',
    ) => void;
  }) => {
    mockOpenReserve = onOpenReserve;
    return (
      <button
        type="button"
        data-testid="loan-route-list"
        data-pay-path={items[0]?.payPath}
        aria-label="Choose market"
        disabled={!isSettled || !items.length || items[0].isBlocked}
        onClick={() => onSelect(items[0].route.key)}
      />
    );
  },
  formatLoanFiat: (value: number) => String(value),
  formatLoanLtv: () => '',
  formatLoanPercent: () => '',
  getLoanBlockText: (
    params: Parameters<typeof import('./LoanRouterParts').getLoanBlockText>[0],
  ) =>
    jest
      .requireActual<typeof import('./LoanRouterParts')>('./LoanRouterParts')
      .getLoanBlockText(params),
  isLendingClosed: (
    block: Parameters<typeof import('./LoanRouterParts').isLendingClosed>[0],
  ) =>
    jest
      .requireActual<typeof import('./LoanRouterParts')>('./LoanRouterParts')
      .isLendingClosed(block),
  isLoanLoss: () => false,
  isLoanGain: () => false,
  // Which market the check goes to is the page's own rule: it runs as written
  pickUsableLoanItem: (
    ...args: Parameters<typeof import('./LoanRouterParts').pickUsableLoanItem>
  ) =>
    jest
      .requireActual<typeof import('./LoanRouterParts')>('./LoanRouterParts')
      .pickUsableLoanItem(...args),
}));
jest.mock('./phone/LoansSheetPhoneLayout', () => ({
  LoanPhoneMarketCard: ({
    item,
    disabled,
    onPress,
  }: {
    item?: { route: { key: string } };
    disabled?: boolean;
    onPress: () => void;
  }) => (
    <button
      type="button"
      data-testid="earn-loan-phone-market"
      disabled={disabled}
      onClick={onPress}
    >
      {item?.route.key}
    </button>
  ),
  LoansSheetPhoneLayout: ({ form }: { form: ReactNode }) => (
    <div data-testid="earn-loan-phone-form">{form}</div>
  ),
}));
jest.mock('./loanToneColors', () => ({
  useLoanToneColors: () => ({
    text: { success: 'green', caution: 'yellow', critical: 'red' },
    fill: { success: '', caution: '', critical: '' },
    note: '',
  }),
}));
jest.mock('./useLoanRouterRun', () => ({
  useLoanRouterRun: (params: unknown) => {
    mockRunParams(params);
    return mockRun;
  },
}));
jest.mock('./useLoanRouterFacts', () => ({
  useLoanRouterAccount: () => ({
    accountId: mockAccountId,
    indexedAccountId: mockAddressToCreate?.indexedAccountId,
  }),
  useLoanRouterFacts: () => {
    const revision = mockIdentityRevision;
    const byRoute = new Map<string, Partial<ILoanRouteFacts>>(
      mockHasFacts
        ? [['route', { ...mockFacts, createAddress: mockAddressToCreate }]]
        : [],
    );
    if (mockHasAlternative) {
      byRoute.set('other', {
        ...mockFacts,
        hasAccount: true,
        canBorrowHere: true,
        networkAccountId: 'other-account',
        accountAddress: '0xother',
        liquidationLtv: 0.8,
        createAddress: undefined,
      });
    }
    return {
      byRoute,
      trackingByRoute: new Map([['route', mockFacts]]),
      isLoaded: mockFactsLoaded,
      isRoutePending: (key: string) =>
        !byRoute.has(key) && !mockHasFailedRoutes,
      hasFailedRoutes: mockHasFailedRoutes,
      factsRevision: mockFactsRevision,
      nextFactsRevision: () => mockFactsRevision + 1,
      isFactsCurrent: () =>
        mockFactsCurrent && revision === mockIdentityRevision,
      refresh: mockRefreshFacts,
    };
  },
}));
jest.mock('@onekeyhq/kit/src/views/Earn/tasks/taskAccount', () => ({
  isTaskAccountCurrent: () => mockCheckAddress(),
  isTaskAccountAddress: (
    { accountAddress }: { accountAddress: string },
    address: string,
  ) => accountAddress.toLowerCase() === address.toLowerCase(),
}));
jest.mock('./useLoanPayWith', () => ({
  useLoanPayWith: (params: unknown) => {
    mockPayParams(params);
    return mockPayWith;
  },
}));
jest.mock('./loanRouter.utils', () => ({
  ...jest.requireActual<typeof import('./loanRouter.utils')>(
    './loanRouter.utils',
  ),
  buildLoanRoutesForPicks: (
    params: Parameters<
      typeof import('./loanRouter.utils').buildLoanRoutesForPicks
    >[0],
  ) => {
    if (mockMissingReserves)
      return jest
        .requireActual<typeof import('./loanRouter.utils')>(
          './loanRouter.utils',
        )
        .buildLoanRoutesForPicks(params);
    return mockHasAlternative
      ? [
          mockRoute,
          {
            ...mockRoute,
            key: 'other',
            market: { ...mockRoute.market, networkId: 'evm--8453' },
          },
        ]
      : [mockRoute];
  },
  buildLoanSelectTokens: () => [],
  getLoanRouteMetrics: (params: Parameters<IGetMetrics>[0]) =>
    mockMetrics(params),
  rankLoanRoutes: (items: unknown[]) => items,
  getLoanLtvBar: () => mockLtvBar,
  listLoanSelectNetworks: () => [],
}));

const PLATFORM_ROWS = [
  { platform: 'web', isNative: false },
  { platform: 'native', isNative: true },
] as const;

// Reports the page's loan run as done, as the run hook would
function completeLoan({
  borrowAmount = '2',
  supplied = true,
}: { borrowAmount?: string; supplied?: boolean } = {}) {
  const params = mockRunParams.mock.lastCall?.[0] as {
    onDone: (done: unknown) => void;
  };
  act(() =>
    params.onDone({
      plan: {
        route: mockRoute,
        networkAccountId: 'account',
        accountAddress: '0xowner',
        collateralAmount: '10',
        borrowAmount,
      },
      supplied,
    }),
  );
}

beforeEach(() => {
  mockShowAccountSelector.mockClear();
  mockCreateAddress.mockClear();
  mockAddressToCreate = undefined;
  mockStart.mockClear();
  mockRunParams.mockClear();
  mockPayParams.mockClear();
  mockMetrics.mockClear();
  mockAcknowledgeSupply.mockClear();
  mockRun.phase = 'idle';
  mockRun.fundedSupplyAmount = '10';
  mockRun.isRunning = false;
  mockRun.canReconcile = false;
  mockRun.reconcile.mockClear();
  mockReconcileFunding.mockClear();
  mockDialogShow.mockClear();
  mockPushHistory.mockClear();
  mockPushPositions.mockClear();
  mockPushReserve.mockClear();
  mockOpenReserve = undefined;
  mockPopToEarnHome.mockClear();
  mockLoanNavigation.pop.mockClear();
  mockLoanNavigation.popStack.mockClear();
  mockRun.pendingStep = undefined;
  mockPayWith.hasFundedSwap = false;
  mockPayWith.isQuoting = false;
  mockPayWith.isSwapRunning = false;
  mockPayWith.isSwapFundingUnavailable = false;
  mockPayWith.isStandaloneSwap = false;
  mockPayWith.shownSupply = undefined;
  mockPayWith.canReconcileFunding = false;
  mockPayWith.payTokens = [];
  mockWays = { visible: false, active: false, run: mockWaysRun };
  mockWaysRun.mockClear();
  mockWaysParams.mockClear();
  mockFeeShortfallParams.mockClear();
  mockGetBorrowEstimateFee.mockReset().mockResolvedValue(undefined);
  mockRunPromiseResult = false;
  mockFeeShort = false;
  mockPayWith.isSwapping = false;
  mockPayWith.isBridging = false;
  mockPayWith.estimatedSupply = '10';
  mockPayWith.hasNoRoute = false;
  mockPayWith.noRouteReason = undefined;
  mockPayWith.nativeReserveGas = undefined;
  mockPayWith.isNativeReserveReady = true;
  mockPayWith.payToken = {
    amount: '100',
    token: { symbol: 'DAI', decimals: 18 },
  };
  mockPayWith.isPayBalanceCurrent.mockReset().mockReturnValue(true);
  mockPayWith.wrappedFundingToken = undefined;
  mockPayWith.fundingKey = '';
  mockPayWith.fundedReceipt = undefined;
  mockRefreshPayTokens.mockClear();
  mockRefreshFacts.mockClear();
  mockPushModal.mockClear();
  mockFundingSnapshot.mockClear();
  mockPayWith.keepWrappedPick.mockClear();
  mockSwap.mockReset();
  mockSwap.mockImplementation(async () => {
    const receipt = { scope: 'swap', txId: 'swap-tx' };
    mockPayWith.fundingKey = receipt.scope;
    mockPayWith.fundedReceipt = receipt;
    return { amount: '10', balance: '10', receipt };
  });
  mockGetFunding.mockReset();
  mockGetFunding.mockResolvedValue(null);
  mockFactsRevision = 1;
  mockAccountId = 'account';
  mockOwnerVerify.mockReset().mockImplementation(async (current) => current());
  platformEnv.isNative = false;
  mockExternalOwnerToken = undefined;
  mockExternalRevision = '0|0';
  mockSelectorStorageReady = true;
  mockPageFocused = true;
  mockLoansPhase = false;
  mockPush.mockClear();
  mockGtLg = false;
  mockDesktopDesign = false;
  mockMarketsLoaded = true;
  mockMissingReserves = false;
  mockReservesUnavailable = false;
  mockMorphoEntry = undefined;
  mockFactsLoaded = true;
  mockHasFailedRoutes = false;
  mockFactsCurrent = true;
  mockIdentityRevision = 0;
  mockAddressMatches = true;
  mockHasFacts = true;
  mockHasAlternative = false;
  mockOpenedKey = undefined;
  mockEmptyPlan = false;
  mockDraftOwner = undefined;
  mockFacts = {
    ...mockFacts,
    maxLtv: 0.7,
    eModeLabel: undefined,
    hasAccount: true,
    canBorrowHere: true,
    borrowableNow: undefined,
    liquidationLtv: undefined,
    walletBalance: '100',
    wrappedWalletBalance: undefined,
    networkAccountId: 'account',
    accountAddress: '0xowner',
    collateralValue: 1000,
    debtValue: 100,
    collateralAssets: [],
    debtAssets: [],
  };
  mockLtvBar = undefined;
});

it('keeps loan amounts apart when one external account switches addresses', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockAccountId = 'external--wc--loan-test--0';
  mockExternalOwnerToken = 'owner-a';
  const view = render(<EarnLoanRouter />);
  const input = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  fireEvent.change(input, { target: { value: '10' } });
  mockExternalOwnerToken = 'owner-b';
  view.rerender(<EarnLoanRouter />);
  expect(input.value).toBe('');
  fireEvent.change(input, { target: { value: '3' } });
  mockExternalOwnerToken = 'owner-a';
  view.rerender(<EarnLoanRouter />);
  expect(input.value).toBe('10');
});

it.each(PLATFORM_ROWS)(
  'waits for a current market response on a cold selector click and opens after failed reserves recover on $platform',
  async ({ isNative }) => {
    platformEnv.isNative = isNative;
    mockMarketsLoaded = false;
    mockRun.fundedSupplyAmount = undefined;
    const view = render(<EarnLoanRouter />);
    fireEvent.click(screen.getByTestId('earn-loan-collateral-pick'));
    expect(mockPushModal).not.toHaveBeenCalled();
    mockMarketsLoaded = true;
    mockReservesUnavailable = true;
    view.rerender(<EarnLoanRouter />);
    expect(mockPushModal).not.toHaveBeenCalled();
    mockReservesUnavailable = false;
    view.rerender(<EarnLoanRouter />);
    await waitFor(() => expect(mockPushModal).toHaveBeenCalledTimes(1));
    expect(mockPushModal.mock.calls[0]?.[1].params).toMatchObject({
      purpose: 'loanSupply',
      tokens: [],
    });
  },
);

it('ignores an asset selector callback captured before an external owner switch', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockAccountId = 'external--wc--loan-test--0';
  mockExternalOwnerToken = 'owner-a';
  render(<EarnLoanRouter />);
  const input = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  fireEvent.change(input, { target: { value: '10' } });
  fireEvent.click(screen.getByTestId('earn-loan-collateral-pick'));
  await waitFor(() => expect(mockPushModal).toHaveBeenCalledTimes(1));
  const onSelect = mockPushModal.mock.calls[0]?.[1].params.onSelect;
  mockExternalOwnerToken = 'owner-b';
  mockExternalRevision = '1|0';
  act(() => onSelect?.({ kind: 'token', symbol: 'BTC' }));
  expect(input.value).toBe('10');
  expect(screen.getByTestId('earn-loan-collateral-pick').textContent).toBe(
    'ETH',
  );
});

it('opens at most one asset selector while owner verification is pending', async () => {
  mockAccountId = 'external--wc--loan-test--0';
  mockExternalOwnerToken = 'owner-a';
  const pending = Promise.withResolvers<boolean>();
  mockOwnerVerify.mockReturnValueOnce(pending.promise);
  render(<EarnLoanRouter />);
  fireEvent.click(screen.getByTestId('earn-loan-collateral-pick'));
  fireEvent.click(screen.getByTestId('earn-loan-collateral-pick'));
  expect(mockOwnerVerify).toHaveBeenCalledTimes(1);
  await act(async () => {
    pending.resolve(true);
    await pending.promise;
  });
  expect(mockPushModal).toHaveBeenCalledTimes(1);
});

it('does not open an asset selector after the Loan page loses focus', async () => {
  mockAccountId = 'external--wc--loan-test--0';
  mockExternalOwnerToken = 'owner-a';
  const pending = Promise.withResolvers<boolean>();
  mockOwnerVerify.mockReturnValueOnce(pending.promise);
  render(<EarnLoanRouter />);
  fireEvent.click(screen.getByTestId('earn-loan-collateral-pick'));
  mockPageFocused = false;
  await act(async () => {
    pending.resolve(true);
    await pending.promise;
  });
  expect(mockPushModal).not.toHaveBeenCalled();
});

// The native owner hook has no token to wait for: an external account's form
// opens as an internal account's does
it('opens the form for an external account on native without owner verification', async () => {
  platformEnv.isNative = true;
  mockRun.fundedSupplyAmount = undefined;
  mockAccountId = 'external--wc--loan-test--0';
  render(<EarnLoanRouter />);
  await waitFor(() =>
    expect(
      (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
        .value,
    ).toBe('7'),
  );
});

it('waits for selector storage on native too', async () => {
  platformEnv.isNative = true;
  mockRun.fundedSupplyAmount = undefined;
  mockSelectorStorageReady = false;
  const view = render(<EarnLoanRouter />);
  expect(screen.queryByTestId('earn-loan-collateral-input')).toBeNull();
  mockSelectorStorageReady = true;
  view.rerender(<EarnLoanRouter />);
  await waitFor(() =>
    expect(
      (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
        .value,
    ).toBe('7'),
  );
});

it('initializes a fresh external draft after the owner is verified', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockAccountId = 'external--wc--loan-test--0';
  const view = render(<EarnLoanRouter />);
  expect(screen.queryByTestId('earn-loan-collateral-input')).toBeNull();
  mockExternalOwnerToken = 'owner-a';
  view.rerender(<EarnLoanRouter />);
  await waitFor(() =>
    expect(
      (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
        .value,
    ).toBe('7'),
  );
});

it('keeps a fresh route while selector storage hydrates before an external owner', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockSelectorStorageReady = false;
  mockAccountId = '';
  const view = render(<EarnLoanRouter />);
  expect(screen.queryByTestId('earn-loan-collateral-input')).toBeNull();
  mockSelectorStorageReady = true;
  mockAccountId = 'external--wc--loan-test--0';
  view.rerender(<EarnLoanRouter />);
  expect(screen.queryByTestId('earn-loan-collateral-input')).toBeNull();
  mockExternalOwnerToken = 'owner-a';
  view.rerender(<EarnLoanRouter />);
  await waitFor(() =>
    expect(
      (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
        .value,
    ).toBe('7'),
  );
});

it('does not initialize the earlier draft if the external identity changes before verification', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockAccountId = 'external--wc--loan-test--0';
  const view = render(<EarnLoanRouter />);
  mockExternalRevision = '1|0';
  mockExternalOwnerToken = 'owner-b';
  view.rerender(<EarnLoanRouter />);
  await waitFor(() =>
    expect(
      (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
        .value,
    ).toBe(''),
  );
});

it('restores an external return draft for its owner and starts another owner fresh', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockAccountId = 'external--wc--loan-test--0';
  mockDraftOwner = { accountId: mockAccountId, ownerToken: 'owner-a' };
  mockExternalOwnerToken = 'owner-a';
  const view = render(<EarnLoanRouter />);
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .value,
  ).toBe('7');
  mockExternalOwnerToken = 'owner-b';
  view.rerender(<EarnLoanRouter />);
  expect(screen.queryByTestId('earn-loan-draft-back')).toBeNull();
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .value,
  ).toBe('');
  mockExternalOwnerToken = 'owner-a';
  view.rerender(<EarnLoanRouter />);
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .value,
  ).toBe('7');
});

it('starts an external return draft with no owner token on a fresh form', () => {
  mockAccountId = 'external--wc--loan-test--0';
  mockDraftOwner = { accountId: mockAccountId };
  mockExternalOwnerToken = 'owner-a';
  render(<EarnLoanRouter />);
  expect(screen.queryByTestId('earn-loan-draft-back')).toBeNull();
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .value,
  ).toBe('');
});

it('keeps each wallet draft paired with the asset it was entered for', () => {
  mockRun.fundedSupplyAmount = undefined;
  const view = render(<EarnLoanRouter />);
  const input = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  fireEvent.change(input, { target: { value: '10' } });
  mockAccountId = 'B';
  mockFacts = { ...mockFacts, networkAccountId: 'B' };
  view.rerender(<EarnLoanRouter />);
  fireEvent.click(screen.getByTestId('earn-loan-collateral-pick'));
  const onSelect = mockPushModal.mock.calls.at(-1)?.[1].params.onSelect;
  expect(onSelect).toBeDefined();
  act(() => onSelect?.({ kind: 'token', symbol: 'BTC' }));
  expect(screen.getByTestId('earn-loan-collateral-pick').textContent).toBe(
    'BTC',
  );
  fireEvent.change(input, { target: { value: '3' } });
  mockAccountId = 'account';
  mockFacts = { ...mockFacts, networkAccountId: 'account' };
  view.rerender(<EarnLoanRouter />);
  expect(screen.getByTestId('earn-loan-collateral-pick').textContent).toBe(
    'ETH',
  );
  expect(input.value).toBe('10');
});

it('restores a returned draft only for its owner after the selector resolves', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockAccountId = '';
  mockDraftOwner = { accountId: 'account' };
  const view = render(<EarnLoanRouter />);
  const collateral = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  expect(collateral.value).toBe('');
  mockAccountId = 'B';
  mockFacts = { ...mockFacts, networkAccountId: 'B' };
  view.rerender(<EarnLoanRouter />);
  expect(collateral.value).toBe('');
  mockAccountId = 'account';
  mockFacts = { ...mockFacts, networkAccountId: 'account' };
  view.rerender(<EarnLoanRouter />);
  expect(collateral.value).toBe('7');
  expect(
    (screen.getByTestId('earn-loan-borrow-input') as HTMLInputElement).value,
  ).toBe('2');
});

it('keeps a guest draft when the user connects a wallet from the form', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockAccountId = '';
  const view = render(<EarnLoanRouter />);
  const collateral = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  fireEvent.change(collateral, { target: { value: '4' } });
  fireEvent.click(screen.getByTestId('submit'));
  mockAccountId = 'account';
  mockFacts = { ...mockFacts, networkAccountId: 'account' };
  view.rerender(<EarnLoanRouter />);
  await waitFor(() => expect(collateral.value).toBe('4'));
  expect(
    (screen.getByTestId('earn-loan-borrow-input') as HTMLInputElement).value,
  ).toBe('2');
});

it('does not migrate a guest draft after cancelling the account selector', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockAccountId = '';
  const view = render(<EarnLoanRouter />);
  const input = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  fireEvent.change(input, { target: { value: '4' } });
  fireEvent.click(screen.getByTestId('submit'));
  mockPageFocused = false;
  view.rerender(<EarnLoanRouter />);
  mockPageFocused = true;
  view.rerender(<EarnLoanRouter />);
  mockAccountId = 'external--wc--loan-test--0';
  mockExternalOwnerToken = 'owner-a';
  view.rerender(<EarnLoanRouter />);
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .value,
  ).toBe('');
});

it('does not migrate a guest draft to a different external owner while verification is pending', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockAccountId = '';
  const view = render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '4' },
  });
  fireEvent.click(screen.getByTestId('submit'));
  mockAccountId = 'external--wc--loan-test--0';
  view.rerender(<EarnLoanRouter />);
  mockExternalRevision = '1|0';
  mockExternalOwnerToken = 'owner-b';
  view.rerender(<EarnLoanRouter />);
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .value,
  ).toBe('');
});

it('does not submit against a market snapshot while its list is unavailable', () => {
  const view = render(<EarnLoanRouter />);
  const submit = screen.getByTestId('submit') as HTMLButtonElement;
  expect(submit.disabled).toBe(false);
  mockMarketsLoaded = false;
  view.rerender(<EarnLoanRouter />);
  expect(submit.disabled).toBe(true);
  fireEvent.click(submit);
  expect(mockStart).not.toHaveBeenCalled();
  mockMarketsLoaded = true;
  view.rerender(<EarnLoanRouter />);
  expect(submit.disabled).toBe(false);
});

it.each(PLATFORM_ROWS)(
  'enables a selected market on the render that restores its reserves on $platform',
  ({ isNative }) => {
    platformEnv.isNative = isNative;
    mockReservesUnavailable = true;
    const view = render(<EarnLoanRouter />);
    const submit = screen.getByTestId('submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    mockReservesUnavailable = false;
    view.rerender(<EarnLoanRouter />);
    expect(submit.disabled).toBe(false);
  },
);

it('rejects a press after facts are invalidated before React rerenders', () => {
  render(<EarnLoanRouter />);
  const submit = screen.getByTestId('submit') as HTMLButtonElement;
  expect(submit.disabled).toBe(false);
  mockFactsCurrent = false;
  fireEvent.click(submit);
  expect(mockStart).not.toHaveBeenCalled();
});

it('keeps the active transaction owner while account facts are revalidated', () => {
  mockRun.isRunning = true;
  const view = render(<EarnLoanRouter />);
  mockFactsCurrent = false;
  mockHasFacts = false;
  view.rerender(<EarnLoanRouter />);
  expect(mockRunParams).toHaveBeenLastCalledWith(
    expect.objectContaining({
      networkAccountId: 'account',
      expectedAccountAddress: '0xowner',
    }),
  );
  expect(mockPayParams).toHaveBeenLastCalledWith(
    expect.objectContaining({
      networkAccountId: 'account',
      expectedAccountAddress: '0xowner',
      areFactsCurrent: false,
    }),
  );
  expect(mockStart).not.toHaveBeenCalled();
});

it.each([
  { supplied: false, borrowAmount: '2', title: 'global.borrowUSDC' },
  { supplied: true, borrowAmount: '0', title: 'defi.supplyETH' },
  {
    supplied: true,
    borrowAmount: '2',
    title: 'defi.supplyETHglobal.borrowUSDC',
  },
])(
  'titles the completed loan by the submitted operations ($title)',
  ({ supplied, borrowAmount, title }) => {
    render(<EarnLoanRouter />);
    completeLoan({ borrowAmount, supplied });
    expect(screen.getByTestId('earn-loan-done')).toBeTruthy();
    const view = render(<>{mockHeaderTitle?.()}</>);
    expect(view.container.textContent).toBe(title);
  },
);

it('hides an already completed receipt until its owner is verified again', () => {
  const view = render(<EarnLoanRouter />);
  completeLoan();
  expect(screen.getByTestId('earn-loan-done')).toBeTruthy();
  mockFactsCurrent = false;
  view.rerender(<EarnLoanRouter />);
  expect(screen.queryByTestId('earn-loan-done')).toBeNull();
  mockFactsCurrent = true;
  mockFacts = { ...mockFacts, accountAddress: '0xother' };
  view.rerender(<EarnLoanRouter />);
  expect(screen.queryByTestId('earn-loan-done')).toBeNull();
  mockFacts = { ...mockFacts, accountAddress: '0xowner' };
  view.rerender(<EarnLoanRouter />);
  expect(screen.getByTestId('earn-loan-done')).toBeTruthy();
});

// One done page on every platform (12-06): the receipt rows, no summary line
it.each(PLATFORM_ROWS)(
  'shows the loan receipt on every platform ($platform)',
  ({ isNative }) => {
    platformEnv.isNative = isNative;
    render(<EarnLoanRouter />);
    completeLoan();
    expect(screen.getByTestId('earn-loan-done')).toBeTruthy();
    expect(screen.getByTestId('earn-loan-done-receipt')).toBeTruthy();
    expect(screen.queryByTestId('earn-loan-done-line')).toBeNull();
  },
);

it('does not start a swap if the displayed address is no longer current', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  mockAddressMatches = false;
  render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '10' },
  });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockRefreshFacts).toHaveBeenCalled());
  expect(mockSwap).not.toHaveBeenCalled();
  expect(mockStart).not.toHaveBeenCalled();
});

// Native before the Loans phase has no ways row to run the bridge step, so
// it isn't offered there (LOANS-01)
it('shows the cross-chain loan action as unavailable on native before the Loans phase, until the payer changes', () => {
  platformEnv.isNative = true;
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  mockPayWith.isBridging = true;
  const view = render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '10' },
  });
  const submit = screen.getByTestId<HTMLButtonElement>('submit');
  // With nothing held on the market's network the line under Pay with says
  // why
  expect(submit.textContent).toBe('global.not_available');
  expect(screen.getByTestId('earn-loan-no-funds').textContent).toBe(
    'No funds on Ethereum',
  );
  expect(submit.disabled).toBe(true);
  fireEvent.click(submit);
  expect(mockSwap).not.toHaveBeenCalled();
  expect(mockStart).not.toHaveBeenCalled();
  // Something held there: Pay with can switch to it, so no line
  mockPayWith.payTokens = [
    {
      key: 'evm--1|USDC',
      networkId: 'evm--1',
      amount: '5',
      token: { symbol: 'USDC' },
    },
  ];
  view.rerender(<EarnLoanRouter />);
  expect(screen.queryByTestId('earn-loan-no-funds')).toBeNull();
  expect(submit.textContent).toBe('global.not_available');
  // Pay with stays open to switch
  expect(
    screen.getByTestId<HTMLInputElement>('earn-loan-collateral-input').disabled,
  ).toBe(false);
  mockPayWith.isBridging = false;
  view.rerender(<EarnLoanRouter />);
  expect(submit.textContent).toBe('Swap Supply Borrow');
  expect(submit.disabled).toBe(false);
});

// Where the ways run (the D design, and the phone sheet with the Loans phase
// on), Pay with on another network pays the whole amount (12-10): the ways
// send all of it across first, the button naming every step; the press then
// supplies what landed (PHONE-BUILD-PLAN Phase 5, the two-step table)
it('runs a cross-chain loan in two steps, the whole amount across from the ways first (12-10)', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  mockPayWith.isBridging = true;
  mockPayWith.fundingKey = 'bridge';
  // The collateral's own coin from another network
  mockPayWith.payToken = {
    amount: '100',
    token: { symbol: 'ETH', decimals: 18 },
  };
  mockPayWith.holdPayer.mockClear();
  const view = render(<EarnLoanRouter />);
  const input = screen.getByTestId<HTMLInputElement>(
    'earn-loan-collateral-input',
  );
  fireEvent.change(input, { target: { value: '10' } });
  const submit = screen.getByTestId<HTMLButtonElement>('submit');
  expect(submit.textContent).toBe('Bridge Supply Borrow');
  expect(submit.disabled).toBe(true);
  expect(screen.queryByTestId('earn-loan-no-funds')).toBeNull();
  // All of it, from Pay with's pick, exactly as typed, to land on the
  // market's network whatever it holds there
  expect(mockWaysParams.mock.lastCall?.[0]).toMatchObject({
    enabled: true,
    purpose: 'balance',
    need: { networkId: 'evm--1', amount: '10', held: '0' },
    transfer: {
      source: mockPayWith.payToken,
      fromAmount: '10',
      scope: 'bridge',
    },
  });
  fireEvent.click(submit);
  expect(mockSwap).not.toHaveBeenCalled();
  expect(mockStart).not.toHaveBeenCalled();
  // The way takes the button under the plan's words and sends the payment,
  // Pay with held where it is meanwhile
  mockWays = {
    visible: true,
    active: true,
    phase: 'idle',
    button: { label: 'Bridge ETH', loading: false, disabled: false },
    run: mockWaysRun,
  };
  view.rerender(<EarnLoanRouter />);
  expect(submit.textContent).toBe('Bridge Supply Borrow');
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);
  expect(mockPayWith.holdPayer).toHaveBeenCalledTimes(1);
  expect(mockWaysRun).toHaveBeenCalledTimes(1);
  expect(mockSwap).not.toHaveBeenCalled();
  expect(mockStart).not.toHaveBeenCalled();
  // On its way the ways say where it is; the amount and Pay with hold
  mockWays = {
    ...mockWays,
    phase: 'funding',
    button: { label: 'Bridging', loading: true, disabled: false },
  };
  view.rerender(<EarnLoanRouter />);
  expect(submit.textContent).toBe('Bridging');
  expect(input.disabled).toBe(true);
  expect(
    screen.getByTestId<HTMLButtonElement>('earn-loan-pay-with-trigger')
      .disabled,
  ).toBe(true);
});

it.each([
  { landed: '9.8', handed: '9.8', title: 'what landed' },
  { landed: '12', handed: '10', title: 'no more than was sent' },
])(
  "hands a cross-chain loan over to the market's network with $title, once (12-10)",
  ({ landed, handed }) => {
    mockRun.fundedSupplyAmount = undefined;
    mockPayWith.isSwapping = true;
    mockPayWith.isBridging = true;
    mockPayWith.fundingKey = 'bridge';
    mockPayWith.payToken = {
      amount: '100',
      token: { symbol: 'ETH', decimals: 18 },
    };
    mockPayWith.payTokens = [
      {
        key: 'evm--1|ETH',
        networkId: 'evm--1',
        amount: landed,
        token: { symbol: 'ETH' },
      },
    ];
    mockPayWith.setPickedKey.mockClear();
    const view = render(<EarnLoanRouter />);
    const input = screen.getByTestId<HTMLInputElement>(
      'earn-loan-collateral-input',
    );
    fireEvent.change(input, { target: { value: '10' } });
    // It landed: the ways say so with what came, then Pay with takes it
    mockWays = {
      visible: false,
      active: true,
      phase: 'added',
      landed,
      button: { label: 'Added', loading: false, disabled: false },
      run: mockWaysRun,
    };
    view.rerender(<EarnLoanRouter />);
    const submit = screen.getByTestId<HTMLButtonElement>('submit');
    expect(submit.textContent).toBe('Added');
    expect(mockPayWith.setPickedKey).not.toHaveBeenCalled();
    mockWays = {
      visible: false,
      active: false,
      phase: 'idle',
      landed,
      run: mockWaysRun,
    };
    view.rerender(<EarnLoanRouter />);
    expect(mockPayWith.setPickedKey).toHaveBeenCalledTimes(1);
    expect(mockPayWith.setPickedKey).toHaveBeenCalledWith('evm--1|ETH');
    expect(input.value).toBe(handed);
    view.rerender(<EarnLoanRouter />);
    expect(mockPayWith.setPickedKey).toHaveBeenCalledTimes(1);
  },
);

it('keeps a swap handoff scoped to its exact account and receipt', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  mockPayWith.fundingKey = 'scope-A';
  mockFacts = { ...mockFacts, walletBalance: '0' };
  let finish: (value: Awaited<ReturnType<typeof mockSwap>>) => void = () =>
    undefined;
  mockSwap.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(<EarnLoanRouter />);
  const input = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  fireEvent.change(input, { target: { value: '10' } });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(1));
  mockMarketsLoaded = false;
  view.rerender(<EarnLoanRouter />);
  mockPayWith.fundedReceipt = { scope: 'scope-A', txId: 'tx-A' };
  finish({
    amount: '10',
    balance: '10',
    receipt: { scope: 'scope-A', txId: 'tx-A' },
  });
  await waitFor(() => expect(mockRefreshFacts).toHaveBeenCalled());
  fireEvent.change(input, { target: { value: '5' } });
  expect(input.value).toBe('5');
  mockAccountId = 'B';
  mockFacts = { ...mockFacts, networkAccountId: 'B', walletBalance: '0' };
  mockPayWith.fundingKey = 'scope-B';
  mockPayWith.fundedReceipt = undefined;
  mockMarketsLoaded = true;
  view.rerender(<EarnLoanRouter />);
  expect(input.value).toBe('');
  expect(
    screen.getByTestId('earn-loan-collateral-input-balance').textContent,
  ).not.toBe('10');
  expect(mockStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('submit'));
  expect(mockStart).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '3' } });
  expect(input.value).toBe('3');
  mockPayWith.openPicker.mockImplementationOnce(
    (onPicked: (isNewToken: boolean) => void) => onPicked(true),
  );
  fireEvent.click(screen.getByTestId('earn-loan-pay-with-trigger'));
  mockAccountId = 'account';
  mockFacts = { ...mockFacts, networkAccountId: 'account' };
  mockPayWith.fundingKey = 'scope-A';
  mockPayWith.fundedReceipt = { scope: 'scope-A', txId: 'different' };
  view.rerender(<EarnLoanRouter />);
  expect(mockStart).not.toHaveBeenCalled();
  expect(input.value).toBe('');
  mockPayWith.fundedReceipt = { scope: 'scope-B', txId: 'tx-A' };
  view.rerender(<EarnLoanRouter />);
  expect(mockStart).not.toHaveBeenCalled();
  expect(input.value).toBe('');
  mockPayWith.fundedReceipt = { scope: 'scope-A', txId: 'tx-A' };
  view.rerender(<EarnLoanRouter />);
  await waitFor(() => expect(input.value).toBe('5'));
  expect(mockStart).not.toHaveBeenCalled();
  mockFundingSnapshot.mockReturnValueOnce(undefined);
  fireEvent.click(screen.getByTestId('submit'));
  expect(mockStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('submit'));
  expect(mockStart).toHaveBeenCalledTimes(1);
  expect(mockStart).toHaveBeenCalledWith(
    expect.objectContaining({
      collateralAmount: '5',
      fundingSource: { scope: 'scope-A', txId: 'tx-A' },
    }),
    expect.any(Function),
  );
});

it('continues a funded swap after the market list is verified again', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  let finish: (value: Awaited<ReturnType<typeof mockSwap>>) => void = () =>
    undefined;
  mockSwap.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '10' },
  });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(1));
  mockMarketsLoaded = false;
  view.rerender(<EarnLoanRouter />);
  mockPayWith.fundingKey = 'swap';
  mockPayWith.fundedReceipt = { scope: 'swap', txId: 'swap-tx' };
  finish({
    amount: '10',
    balance: '10',
    receipt: { scope: 'swap', txId: 'swap-tx' },
  });
  await waitFor(() => expect(mockRefreshFacts).toHaveBeenCalled());
  expect(mockStart).not.toHaveBeenCalled();
  mockFactsLoaded = false;
  mockHasFacts = false;
  mockMarketsLoaded = true;
  view.rerender(<EarnLoanRouter />);
  expect(mockStart).not.toHaveBeenCalled();
  mockFactsLoaded = true;
  mockHasFacts = true;
  view.rerender(<EarnLoanRouter />);
  await waitFor(() =>
    expect(mockStart).toHaveBeenCalledWith(
      expect.objectContaining({ collateralAmount: '10' }),
      expect.any(Function),
    ),
  );
});

it('retains a landed swap but requires a new press after the account version changes', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof mockSwap>>>();
  mockSwap.mockReturnValueOnce(pending.promise);
  const view = render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '10' },
  });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(1));
  mockMarketsLoaded = false;
  view.rerender(<EarnLoanRouter />);
  mockPayWith.fundingKey = 'swap';
  mockPayWith.fundedReceipt = { scope: 'swap', txId: 'swap-tx' };
  await act(async () => {
    pending.resolve({
      amount: '10',
      balance: '10',
      receipt: { scope: 'swap', txId: 'swap-tx' },
    });
    await pending.promise;
  });
  expect(mockStart).not.toHaveBeenCalled();
  mockIdentityRevision += 2;
  mockMarketsLoaded = true;
  view.rerender(<EarnLoanRouter />);
  expect(mockStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('submit'));
  expect(mockStart).toHaveBeenCalledWith(
    expect.objectContaining({
      fundingSource: { scope: 'swap', txId: 'swap-tx' },
    }),
    expect.any(Function),
  );
});

it('requires a new press if the user edits a funded handoff while markets reload', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  let finish: (value: Awaited<ReturnType<typeof mockSwap>>) => void = () =>
    undefined;
  mockSwap.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(<EarnLoanRouter />);
  const input = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  fireEvent.change(input, { target: { value: '10' } });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(1));
  mockMarketsLoaded = false;
  mockPayWith.fundingKey = 'swap';
  mockPayWith.fundedReceipt = { scope: 'swap', txId: 'swap-tx' };
  view.rerender(<EarnLoanRouter />);
  finish({
    amount: '10',
    balance: '10',
    receipt: { scope: 'swap', txId: 'swap-tx' },
  });
  await waitFor(() => expect(mockRefreshFacts).toHaveBeenCalled());
  fireEvent.change(input, { target: { value: '5' } });
  mockMarketsLoaded = true;
  view.rerender(<EarnLoanRouter />);
  expect(mockStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('submit'));
  expect(mockStart).toHaveBeenCalledWith(
    expect.objectContaining({
      collateralAmount: '5',
      fundingSource: { scope: 'swap', txId: 'swap-tx' },
    }),
    expect.any(Function),
  );
});

it('keeps the submitted amount visible while the source is consumed and borrowing runs', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  const view = render(<EarnLoanRouter />);
  const input = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  fireEvent.change(input, { target: { value: '10' } });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockStart).toHaveBeenCalledTimes(1));
  mockRun.phase = 'borrowing';
  mockRun.isRunning = true;
  mockPayWith.fundedReceipt = undefined;
  // The visible position can still predate the confirmed supply.
  mockFacts.borrowableNow = 0;
  mockFacts.liquidationLtv = 0.8;
  const { getLoanRouteMetrics } =
    jest.requireActual<typeof import('./loanRouter.utils')>(
      './loanRouter.utils',
    );
  mockMetrics.mockImplementation(getLoanRouteMetrics);
  try {
    view.rerender(<EarnLoanRouter />);
    expect(input.value).toBe('10');
    expect(input.disabled).toBe(true);
    expect(screen.queryByText(/maximum|Maximum LTV/)).toBeNull();
    expect(mockStart).toHaveBeenCalledTimes(1);
  } finally {
    mockMetrics.mockImplementation(defaultMetrics);
  }
});

it('waits for refreshed market facts after completing retained supply', async () => {
  const view = render(<EarnLoanRouter />);
  mockAcknowledgeSupply.mockImplementationOnce(async () => {
    mockRun.fundedSupplyAmount = undefined;
    return true;
  });
  fireEvent.click(screen.getByTestId('loan-acknowledge-supply'));
  await waitFor(() => expect(mockAcknowledgeSupply).toHaveBeenCalledTimes(1));
  view.rerender(<EarnLoanRouter />);
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .disabled,
  ).toBe(true);
  // The read Done started is on its way: nothing over the button asks for
  // another (G5.19)
  expect(screen.queryByTestId('loan-refresh-transaction')).toBeNull();
  expect(screen.queryByTestId('loan-refresh-positions')).toBeNull();
  expect(mockRefreshFacts).toHaveBeenCalledTimes(1);
  // A read that failed offers its Retry in the markets column
  mockHasFailedRoutes = true;
  view.rerender(<EarnLoanRouter />);
  expect(screen.queryByTestId('loan-refresh-transaction')).toBeNull();
  fireEvent.click(screen.getByTestId('loan-refresh-positions'));
  expect(mockRefreshFacts).toHaveBeenCalledTimes(2);
  mockHasFailedRoutes = false;
  mockFacts = { ...mockFacts, walletBalance: '0' };
  mockFactsRevision += 1;
  view.rerender(<EarnLoanRouter />);
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .disabled,
  ).toBe(false);
});

it('does not treat facts returned while Done is pending as a post-Done refresh', async () => {
  let finish: ((closed: boolean) => void) | undefined;
  mockAcknowledgeSupply.mockImplementationOnce(
    () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(<EarnLoanRouter />);
  fireEvent.click(screen.getByTestId('loan-acknowledge-supply'));
  mockFacts = { ...mockFacts, walletBalance: '80' };
  mockFactsRevision = 2;
  view.rerender(<EarnLoanRouter />);
  mockRun.fundedSupplyAmount = undefined;
  finish?.(true);
  await waitFor(() =>
    expect(
      (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
        .disabled,
    ).toBe(true),
  );
  mockFacts = { ...mockFacts, walletBalance: '0' };
  mockFactsRevision = 3;
  view.rerender(<EarnLoanRouter />);
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .disabled,
  ).toBe(false);
});

it.each(PLATFORM_ROWS)(
  'refreshes the exact WETH balance before opening Max and supply again on $platform',
  async ({ isNative }) => {
    platformEnv.isNative = isNative;
    const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
    mockPayWith.payToken = {
      amount: '100',
      token: { symbol: 'WETH', decimals: 18 },
    };
    mockPayWith.wrappedFundingToken = {
      ...mockRoute.collateral,
      address: wethAddress,
      reserveAddress: wethAddress,
      symbol: 'WETH',
      name: 'Wrapped Ether',
    };
    // Over the WETH balance the button stays, off; off native the ways
    // take the shortfall over it (D441)
    const expectOverBalance = (shortfall: string) => {
      expect(screen.getByTestId<HTMLButtonElement>('submit').disabled).toBe(
        true,
      );
      const ways = mockWaysParams.mock.lastCall?.[0] as {
        enabled?: boolean;
        purpose: string;
        need?: unknown;
      };
      if (isNative) {
        expect(ways.enabled).toBe(false);
        return;
      }
      expect(ways).toMatchObject({
        enabled: true,
        purpose: 'balance',
        need: {
          amount: shortfall,
          networkId: 'evm--1',
          accountId: 'account',
          token: expect.objectContaining({ symbol: 'WETH' }),
        },
      });
    };
    mockAcknowledgeSupply.mockImplementationOnce(async () => {
      mockRun.fundedSupplyAmount = undefined;
      return true;
    });
    const view = render(<EarnLoanRouter />);
    fireEvent.click(screen.getByTestId('loan-acknowledge-supply'));
    await waitFor(() => expect(mockRefreshFacts).toHaveBeenCalledTimes(1));
    expect(mockRefreshPayTokens).toHaveBeenCalledTimes(1);
    expect(mockPayWith.keepWrappedPick).toHaveBeenCalledTimes(1);

    mockFactsRevision += 1;
    view.rerender(<EarnLoanRouter />);
    const collateral = screen.getByTestId(
      'earn-loan-collateral-input',
    ) as HTMLInputElement;
    expect(collateral.disabled).toBe(true);
    const max = screen.getByTestId(
      'earn-loan-collateral-input-max',
    ) as HTMLButtonElement;
    expect(max.disabled).toBe(true);

    // The wrapped balance the supply spent, read back: one Refresh
    const refresh = screen.getByTestId('loan-refresh-transaction');
    expect(refresh.textContent).toBe('global.refresh');
    fireEvent.click(refresh);
    expect(mockRefreshFacts).toHaveBeenCalledTimes(2);
    mockFacts = {
      ...mockFacts,
      wrappedWalletBalance: { address: wethAddress, amount: '3.5' },
    };
    mockFactsRevision += 1;
    view.rerender(<EarnLoanRouter />);
    await waitFor(() => expect(collateral.disabled).toBe(false));
    fireEvent.change(collateral, { target: { value: '4' } });
    expectOverBalance('0.5');
    fireEvent.click(max);
    expect(collateral.value).toBe('3.5');
    fireEvent.click(screen.getByTestId('submit'));
    await waitFor(() =>
      expect(mockStart).toHaveBeenCalledWith(
        expect.objectContaining({
          collateralAmount: '3.5',
          supplyToken: expect.objectContaining({ address: wethAddress }),
        }),
        expect.any(Function),
      ),
    );

    mockFacts = {
      ...mockFacts,
      wrappedWalletBalance: { address: wethAddress, amount: '0' },
    };
    mockFactsRevision += 1;
    view.rerender(<EarnLoanRouter />);
    expectOverBalance('3.5');
    fireEvent.click(max);
    expect(collateral.value).toBe('0');
  },
);

it('returns to the selected swap path after completing a supplied handoff', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  const view = render(<EarnLoanRouter />);
  const collateral = screen.getByTestId('earn-loan-collateral-input');
  fireEvent.change(collateral, { target: { value: '10' } });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(1));
  mockRun.fundedSupplyAmount = '10';
  mockPayWith.fundedReceipt = undefined;
  view.rerender(<EarnLoanRouter />);
  mockAcknowledgeSupply.mockImplementationOnce(async () => {
    mockRun.fundedSupplyAmount = undefined;
    mockFacts = { ...mockFacts, walletBalance: '0' };
    return true;
  });
  fireEvent.click(screen.getByTestId('loan-acknowledge-supply'));
  await waitFor(() => expect(mockAcknowledgeSupply).toHaveBeenCalledTimes(1));
  mockFactsRevision += 1;
  view.rerender(<EarnLoanRouter />);
  await waitFor(() =>
    expect((collateral as HTMLInputElement).disabled).toBe(false),
  );
  fireEvent.change(collateral, { target: { value: '5' } });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(2));
});

it('retains an unconsumed swap handoff when a different supply is completed', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  const view = render(<EarnLoanRouter />);
  const collateral = screen.getByTestId('earn-loan-collateral-input');
  fireEvent.change(collateral, { target: { value: '10' } });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(1));
  mockRun.fundedSupplyAmount = '10';
  view.rerender(<EarnLoanRouter />);
  mockGetFunding.mockResolvedValue({
    status: 'funded',
    txId: 'swap-tx',
    receivedAmount: '10',
  });
  mockAcknowledgeSupply.mockImplementationOnce(async () => {
    mockRun.fundedSupplyAmount = undefined;
    return true;
  });
  fireEvent.click(screen.getByTestId('loan-acknowledge-supply'));
  await waitFor(() => expect(mockAcknowledgeSupply).toHaveBeenCalledTimes(1));
  mockFactsRevision += 1;
  view.rerender(<EarnLoanRouter />);
  fireEvent.change(collateral, { target: { value: '5' } });
  fireEvent.click(screen.getByTestId('submit'));
  expect(mockSwap).toHaveBeenCalledTimes(1);
  expect(mockStart).toHaveBeenCalledWith(
    expect.objectContaining({ collateralAmount: '5' }),
    expect.any(Function),
  );
});

it('keeps a handoff locked until its receipt can be read after Done', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  const view = render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '10' },
  });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(1));
  mockRun.fundedSupplyAmount = '10';
  view.rerender(<EarnLoanRouter />);
  mockGetFunding
    .mockRejectedValueOnce(new Error('storage unavailable'))
    .mockResolvedValueOnce(null);
  mockAcknowledgeSupply.mockImplementationOnce(async () => {
    mockRun.fundedSupplyAmount = undefined;
    return true;
  });
  fireEvent.click(screen.getByTestId('loan-acknowledge-supply'));
  await waitFor(() => expect(mockGetFunding).toHaveBeenCalledTimes(1));
  mockFactsRevision += 1;
  view.rerender(<EarnLoanRouter />);
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .disabled,
  ).toBe(true);
  // The receipt Done let go of, read back by the one Refresh (G5.19)
  fireEvent.click(screen.getByTestId('loan-refresh-transaction'));
  await waitFor(() =>
    expect(
      (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
        .disabled,
    ).toBe(false),
  );
});

it('does not apply an old receipt-read failure to a newly selected account', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  const view = render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '10' },
  });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(1));
  mockRun.fundedSupplyAmount = '10';
  view.rerender(<EarnLoanRouter />);
  mockGetFunding.mockRejectedValueOnce(new Error('storage unavailable'));
  mockAcknowledgeSupply.mockImplementationOnce(async () => {
    mockRun.fundedSupplyAmount = undefined;
    return true;
  });
  fireEvent.click(screen.getByTestId('loan-acknowledge-supply'));
  await waitFor(() => expect(mockGetFunding).toHaveBeenCalledTimes(1));
  view.rerender(<EarnLoanRouter />);
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .disabled,
  ).toBe(true);
  mockAccountId = 'other';
  mockFacts = { ...mockFacts, networkAccountId: 'other' };
  view.rerender(<EarnLoanRouter />);
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .disabled,
  ).toBe(false);
});

it('ignores an older receipt read after a newer retry has completed', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  const view = render(<EarnLoanRouter />);
  const collateral = screen.getByTestId('earn-loan-collateral-input');
  fireEvent.change(collateral, { target: { value: '10' } });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(1));
  mockRun.fundedSupplyAmount = '10';
  view.rerender(<EarnLoanRouter />);
  let finish: ((value: unknown) => void) | undefined;
  mockGetFunding
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce(null);
  mockAcknowledgeSupply.mockImplementationOnce(async () => {
    mockRun.fundedSupplyAmount = undefined;
    return true;
  });
  fireEvent.click(screen.getByTestId('loan-acknowledge-supply'));
  await waitFor(() => expect(mockGetFunding).toHaveBeenCalledTimes(1));
  mockFactsRevision += 1;
  view.rerender(<EarnLoanRouter />);
  fireEvent.click(screen.getByTestId('loan-refresh-transaction'));
  await waitFor(() =>
    expect((collateral as HTMLInputElement).disabled).toBe(false),
  );
  finish?.({ status: 'funded', txId: 'swap-tx', receivedAmount: '10' });
  await waitFor(() => expect(mockGetFunding).toHaveBeenCalledTimes(2));
  fireEvent.change(collateral, { target: { value: '5' } });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(2));
});

it('previews and submits a retained supply continuation as borrow only', () => {
  const view = render(
    <StrictMode>
      <EarnLoanRouter />
    </StrictMode>,
  );
  const collateral = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  expect(collateral.disabled).toBe(true);
  expect(collateral.value).toBe('');
  fireEvent.change(collateral, { target: { value: '5' } });
  expect(collateral.value).toBe('');
  expect(mockMetrics).toHaveBeenLastCalledWith(
    expect.objectContaining({ collateralAmount: '', borrowAmount: '2' }),
  );
  fireEvent.click(screen.getByTestId('submit'));
  expect(mockStart).toHaveBeenCalledWith(
    expect.objectContaining({ collateralAmount: '0', borrowAmount: '2' }),
    expect.any(Function),
  );
  fireEvent.click(screen.getByTestId('loan-acknowledge-supply'));
  expect(mockAcknowledgeSupply).toHaveBeenCalledTimes(1);
  view.unmount();
});

it('lets the user reduce a retained loan only within refreshed borrowing power', () => {
  mockDesktopDesign = true;
  mockFacts = { ...mockFacts, borrowableNow: 0 };
  const { getLoanRouteMetrics } =
    jest.requireActual<typeof import('./loanRouter.utils')>(
      './loanRouter.utils',
    );
  mockMetrics.mockImplementation(getLoanRouteMetrics);
  try {
    const view = render(<EarnLoanRouter />);
    const submit = screen.getByTestId<HTMLButtonElement>('submit');
    const borrow = screen.getByTestId<HTMLInputElement>(
      'earn-loan-borrow-input',
    );
    fireEvent.change(borrow, { target: { value: '0.7462' } });
    expect(borrow.disabled).toBe(false);
    expect(borrow.value).toBe('0.7462');
    expect(submit.disabled).toBe(true);

    mockFacts = { ...mockFacts, borrowableNow: 0.6 };
    view.rerender(<EarnLoanRouter />);
    expect(submit.disabled).toBe(true);
    fireEvent.change(borrow, { target: { value: '0.5' } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    expect(mockStart).toHaveBeenCalledWith(
      expect.objectContaining({ collateralAmount: '0', borrowAmount: '0.5' }),
      expect.any(Function),
    );
    expect(mockSwap).not.toHaveBeenCalled();
  } finally {
    mockMetrics.mockImplementation(defaultMetrics);
  }
});

it('clears a newly retained supply before publishing its preview and restores editing when it clears', () => {
  mockRun.fundedSupplyAmount = undefined;
  const view = render(
    <StrictMode>
      <EarnLoanRouter />
    </StrictMode>,
  );
  const collateral = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  expect(collateral.disabled).toBe(false);
  fireEvent.change(collateral, { target: { value: '5' } });
  expect(collateral.value).toBe('5');
  mockRun.fundedSupplyAmount = '10';
  view.rerender(
    <StrictMode>
      <EarnLoanRouter />
    </StrictMode>,
  );
  expect(collateral.disabled).toBe(true);
  expect(collateral.value).toBe('');
  expect(mockMetrics).toHaveBeenLastCalledWith(
    expect.objectContaining({ collateralAmount: '' }),
  );
  mockRun.fundedSupplyAmount = undefined;
  view.rerender(
    <StrictMode>
      <EarnLoanRouter />
    </StrictMode>,
  );
  expect(collateral.disabled).toBe(false);
  fireEvent.change(collateral, { target: { value: '3' } });
  expect(collateral.value).toBe('3');
});

it('preserves the in-flight collateral amount while the borrow step is running', () => {
  mockRun.phase = 'borrowing';
  mockRun.isRunning = true;
  render(
    <StrictMode>
      <EarnLoanRouter />
    </StrictMode>,
  );
  const collateral = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  expect(collateral.disabled).toBe(true);
  expect(collateral.value).toBe('7');
  expect(mockMetrics).toHaveBeenLastCalledWith(
    expect.objectContaining({ collateralAmount: '7' }),
  );
});

// The ways row (WAYS-01, D441): what the box is short of, over a button
// that runs the way picked
it('offers the ways for the collateral short of the box, and runs the one picked', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockFacts.walletBalance = '0.1';
  const view = render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '1' },
  });
  expect(mockWaysParams.mock.lastCall?.[0]).toMatchObject({
    enabled: true,
    purpose: 'balance',
    need: {
      amount: '0.9',
      held: '0.1',
      networkId: 'evm--1',
      accountId: 'account',
      token: expect.objectContaining({ symbol: 'ETH', isNative: false }),
    },
  });
  const submit = screen.getByTestId<HTMLButtonElement>('submit');
  expect(submit.disabled).toBe(true);
  expect(submit.textContent).toBe('earn.insufficient_balance');

  mockWays = {
    visible: true,
    active: true,
    button: { label: 'Bridge 0.9 ETH', loading: false, disabled: false },
    run: mockWaysRun,
  };
  view.rerender(<EarnLoanRouter />);
  expect(screen.getByTestId('earn-ways-row')).toBeTruthy();
  expect(submit.textContent).toBe('Bridge 0.9 ETH');
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);
  expect(mockWaysRun).toHaveBeenCalledTimes(1);
  expect(mockStart).not.toHaveBeenCalled();

  // Facts read for another revision: nothing to offer until they're current
  mockFactsCurrent = false;
  view.rerender(<EarnLoanRouter />);
  expect(mockWaysParams.mock.lastCall?.[0]).toMatchObject({ enabled: false });
});

it('says a fee the account cannot pay on the fee line, and holds the button', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockFeeShort = true;
  mockWays = { visible: true, active: false, run: mockWaysRun };
  render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '1' },
  });
  expect(screen.getByTestId('earn-ways-row-compact').textContent).toBe(
    'Not enough ETH',
  );
  expect(screen.queryByTestId('earn-ways-row')).toBeNull();
  expect(mockWaysParams.mock.lastCall?.[0]).toMatchObject({ purpose: 'fee' });
  expect(screen.getByTestId<HTMLButtonElement>('submit').disabled).toBe(true);
});

// Native keeps its own forms for this
it('keeps the ways off on native', () => {
  platformEnv.isNative = true;
  mockRun.fundedSupplyAmount = undefined;
  mockFacts.walletBalance = '0.1';
  mockWays = { visible: true, active: true, run: mockWaysRun };
  render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '1' },
  });
  expect(mockWaysParams.mock.lastCall?.[0]).toMatchObject({ enabled: false });
  expect(screen.queryByTestId('earn-ways-row')).toBeNull();
  expect(screen.getByTestId<HTMLButtonElement>('submit').disabled).toBe(true);
});

// The phone design's panel (P430, P432): the market the form is on is one
// card, whose press pushes the Markets page; the page lists what the form
// publishes while it is up
it('opens the Markets page from the phone panel’s market card, the page following the form until it closes', () => {
  platformEnv.isNative = true;
  mockLoansPhase = true;
  const view = render(<EarnLoanRouter />);
  expect(screen.getByTestId('earn-loan-phone-form')).toBeTruthy();
  expect(screen.queryByTestId('loan-route-list')).toBeNull();
  const card = screen.getByTestId<HTMLButtonElement>('earn-loan-phone-market');
  expect(card.textContent).toBe('route');
  expect(card.disabled).toBe(false);
  fireEvent.click(card);
  expect(mockPush).toHaveBeenCalledWith(EModalStakingRoutes.EarnLoanMarkets, {
    sheetId: expect.any(String),
  });
  const { sheetId } = mockPush.mock.lastCall?.[1] as { sheetId: string };
  const sheet = readLoanMarketsSheet(sheetId);
  expect(sheet?.items.map((item) => item.route.key)).toEqual(['route']);
  expect(sheet?.selectedKey).toBe('route');
  expect(sheet?.disabled).toBe(false);
  // The form closed: the page over it has nothing to list and leaves
  view.unmount();
  expect(readLoanMarketsSheet(sheetId)).toBeUndefined();
});

it('keeps the market list of the form before the Loans phase on native', () => {
  platformEnv.isNative = true;
  render(<EarnLoanRouter />);
  expect(screen.getByTestId('loan-route-list')).toBeTruthy();
  expect(screen.queryByTestId('earn-loan-phone-market')).toBeNull();
});

it('holds the phone panel’s market while a press runs', () => {
  platformEnv.isNative = true;
  mockLoansPhase = true;
  mockRun.phase = 'borrowing';
  mockRun.isRunning = true;
  render(<EarnLoanRouter />);
  const card = screen.getByTestId<HTMLButtonElement>('earn-loan-phone-market');
  expect(card.disabled).toBe(true);
  fireEvent.click(card);
  expect(mockPush).not.toHaveBeenCalled();
});

it('locks the collateral selector while the loan is executing', () => {
  mockRun.phase = 'borrowing';
  mockRun.isRunning = true;
  render(<EarnLoanRouter />);
  const pick = screen.getByTestId('earn-loan-collateral-pick');
  expect(pick.hasAttribute('disabled')).toBe(true);
  fireEvent.click(pick);
  expect(mockPushModal).not.toHaveBeenCalled();
});

// The title bar's History, as its header renders it now
const readHistoryClock = () => {
  const { container } = render(<>{mockHeaderRight?.()}</>);
  return within(container).getByTestId<HTMLButtonElement>('earn-loan-history');
};

it('keeps the title bar History closed while a press runs, and open otherwise', async () => {
  const view = render(<EarnLoanRouter />);
  const submit = screen.getByTestId<HTMLButtonElement>('submit');
  expect(submit.disabled).toBe(false);
  // A running press keeps History closed
  mockRun.phase = 'borrowing';
  mockRun.isRunning = true;
  view.rerender(<EarnLoanRouter />);
  expect(readHistoryClock().disabled).toBe(true);

  mockRun.isRunning = false;
  mockRun.phase = 'idle';
  view.rerender(<EarnLoanRouter />);
  const clock = readHistoryClock();
  expect(clock.disabled).toBe(false);
  fireEvent.click(clock);
  expect(mockPushHistory).toHaveBeenCalledWith(
    mockLoanNavigation,
    expect.objectContaining({ accountId: 'account', networkId: 'evm--1' }),
  );
  // No notice holds the form for a send whose result is not known
  expect(screen.queryByTestId('loan-blocked')).toBeNull();
  expect(submit.disabled).toBe(false);
});

it('explains a restricted loan at the borrow input while a supply alone remains available', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockDesktopDesign = true;
  mockPayWith.isSwapping = true;
  mockFacts = {
    ...mockFacts,
    canBorrowHere: false,
    eModeLabel: 'ETH correlated',
  };
  const { getLoanRouteMetrics } =
    jest.requireActual<typeof import('./loanRouter.utils')>(
      './loanRouter.utils',
    );
  mockMetrics.mockImplementation(getLoanRouteMetrics);
  try {
    render(<EarnLoanRouter />);
    const submit = screen.getByTestId<HTMLButtonElement>('submit');
    const borrow = screen.getByTestId('earn-loan-borrow-input');
    fireEvent.change(borrow, { target: { value: '' } });
    fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
      target: { value: '0.00007571' },
    });
    expect(submit.disabled).toBe(false);
    expect(
      screen.getByText('Cannot borrow USDC in ETH correlated E-Mode'),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('earn-loan-switch-borrow-asset'));
    await waitFor(() => expect(mockPushModal).toHaveBeenCalledTimes(1));
    expect(mockPushModal.mock.calls[0]?.[1].params).toMatchObject({
      purpose: 'loanBorrow',
    });
    fireEvent.change(borrow, { target: { value: '1' } });
    expect(submit.disabled).toBe(true);
    expect(
      screen.getByText('Cannot borrow USDC in ETH correlated E-Mode'),
    ).toBeTruthy();
    expect(mockSwap).not.toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();
    fireEvent.change(borrow, { target: { value: '' } });
    expect(
      screen.getByText('Cannot borrow USDC in ETH correlated E-Mode'),
    ).toBeTruthy();
    expect(submit.disabled).toBe(false);

    // Narrow non-phone-sheet viewports also surface the inline borrow reason
    mockDesktopDesign = false;
    mockLoansPhase = false;
    render(<EarnLoanRouter />);
    expect(
      screen.getAllByText('Cannot borrow USDC in ETH correlated E-Mode').length,
    ).toBeGreaterThan(1);
  } finally {
    mockMetrics.mockImplementation(defaultMetrics);
  }
});

it.each([
  { debtValue: 0, health: '–' },
  { debtValue: 0.2, health: '1.80' },
])(
  'keeps current figures for a closed loan with debt $debtValue and restores the supply preview when cleared',
  ({ debtValue, health }) => {
    mockRun.fundedSupplyAmount = undefined;
    mockDesktopDesign = true;
    mockEmptyPlan = true;
    mockPayWith.isSwapping = true;
    mockPayWith.estimatedSupply = '0.001873';
    mockPayWith.payToken = {
      amount: '0.00007571',
      token: { symbol: 'WBTC', decimals: 8 },
    };
    const original = mockFacts;
    const position = {
      ...mockFacts,
      canBorrowHere: false,
      eModeLabel: 'ETH correlated',
      collateralPrice: 1900,
      collateralValue: 0.44,
      debtValue,
      weightedCollateral: 0.36,
      debt: debtValue,
      liquidationLtv: 0.95,
      borrowableNow: 0,
    };
    mockFacts = position;
    const { getLoanRouteMetrics } =
      jest.requireActual<typeof import('./loanRouter.utils')>(
        './loanRouter.utils',
      );
    mockMetrics.mockImplementation(getLoanRouteMetrics);
    try {
      render(<EarnLoanRouter />);
      const borrow = screen.getByTestId('earn-loan-borrow-input');
      const submit = screen.getByTestId<HTMLButtonElement>('submit');
      fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
        target: { value: '0.00007571' },
      });
      const collateral = screen.getByTestId('earn-loan-position-collateral');
      const debt = screen.getByTestId('earn-loan-position-borrowed');
      const supplyPreview = collateral.textContent;
      expect(supplyPreview).not.toBe('0.44');
      expect(submit.disabled).toBe(false);
      fireEvent.change(borrow, { target: { value: '1' } });
      expect(submit.disabled).toBe(true);
      expect(screen.getByTestId('earn-loan-health').textContent).toBe(health);
      expect(collateral.textContent).toBe('0.44');
      expect(debt.textContent).toBe(String(debtValue));
      fireEvent.change(borrow, { target: { value: '' } });
      expect(collateral.textContent).toBe(supplyPreview);
      expect(submit.disabled).toBe(false);
    } finally {
      mockFacts = original;
      mockMetrics.mockImplementation(defaultMetrics);
    }
  },
);

it.each([
  { liquidity: 0.5, amount: '1', reason: /Liquidity left/ },
  {
    liquidity: 1000,
    amount: '100',
    reason: /^Projected 100\.00%, maximum 70\.00%$/,
  },
  { liquidity: 1000, amount: '70.000001', reason: /^Maximum LTV 70\.00%$/ },
])(
  'explains the blocking amount inline and clears it on correction ($amount)',
  ({ liquidity, amount, reason }) => {
    mockRun.fundedSupplyAmount = undefined;
    mockDesktopDesign = true;
    mockPayWith.isSwapping = true;
    mockPayWith.estimatedSupply = '1';
    mockPayWith.isQuoting = true;
    const original = mockFacts;
    mockFacts = {
      ...mockFacts,
      liquidity,
      debtValue: 0,
      collateralValue: 0,
      borrowableNow: 0,
      liquidationLtv: 0.8,
    };
    const { getLoanRouteMetrics } =
      jest.requireActual<typeof import('./loanRouter.utils')>(
        './loanRouter.utils',
      );
    mockMetrics.mockImplementation(getLoanRouteMetrics);
    try {
      const view = render(<EarnLoanRouter />);
      const borrow = screen.getByTestId('earn-loan-borrow-input');
      const submit = screen.getByTestId<HTMLButtonElement>('submit');
      fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
        target: { value: '1' },
      });
      fireEvent.change(borrow, { target: { value: amount } });
      expect(screen.queryByText(reason)).toBeNull();
      mockPayWith.isQuoting = false;
      view.rerender(<EarnLoanRouter />);
      expect(submit.disabled).toBe(true);
      expect(screen.getByText(reason)).toBeTruthy();
      expect(screen.queryByTestId('earn-loan-switch-borrow-asset')).toBeNull();
      mockPayWith.hasFundedSwap = true;
      mockPayWith.isQuoting = true;
      view.rerender(<EarnLoanRouter />);
      expect(screen.queryByText(reason)).toBeNull();
      mockPayWith.isQuoting = false;
      view.rerender(<EarnLoanRouter />);
      expect(screen.queryByText(reason)).toBeNull();
      mockPayWith.hasFundedSwap = false;
      fireEvent.change(borrow, { target: { value: '0.4' } });
      expect(screen.queryByText(reason)).toBeNull();
      expect(submit.disabled).toBe(false);
    } finally {
      mockFacts = original;
      mockMetrics.mockImplementation(defaultMetrics);
    }
  },
);

it('shows an explicit reason under Pay with when a swap-funded loan has no route', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  mockPayWith.estimatedSupply = undefined as unknown as string;
  mockPayWith.hasNoRoute = true;
  render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '0.1' },
  });
  expect(screen.getByTestId('earn-loan-swap-no-route').textContent).toBe(
    'swap_page.alert.no_provider_supports_trade',
  );
  expect(screen.getByTestId<HTMLButtonElement>('submit').disabled).toBe(true);
});

it('reserves native gas principal and estimates gateway fee when paying native ETH into a WETH route', async () => {
  mockRunPromiseResult = true;
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.payToken = {
    amount: '1',
    token: { symbol: 'ETH', decimals: 18 },
  };
  mockPayWith.nativeReserveGas = 0.002;
  mockPayWith.isNativeReserveReady = true;
  mockPayWith.wrappedFundingToken = {
    ...mockRoute.collateral,
    address: '',
    reserveAddress: '',
    symbol: 'ETH',
    name: 'Ether',
  };
  mockFacts = {
    ...mockFacts,
    wrappedWalletBalance: { address: '', amount: '1' },
  };
  render(<EarnLoanRouter />);
  const collateral = screen.getByTestId(
    'earn-loan-collateral-input',
  ) as HTMLInputElement;
  fireEvent.click(screen.getByTestId('earn-loan-collateral-input-max'));
  expect(collateral.value).toBe('0.996');
  fireEvent.change(collateral, {
    target: { value: '0.4' },
  });
  expect(mockFeeShortfallParams).toHaveBeenLastCalledWith(
    expect.objectContaining({
      enabled: true,
      reservedNativeAmount: '0.4',
    }),
  );
  await waitFor(() =>
    expect(mockGetBorrowEstimateFee).toHaveBeenCalledWith(
      expect.objectContaining({
        reserveAddress: '',
        action: 'supply',
        amount: '0.4',
      }),
    ),
  );
});

it('opens a reserve page with nothing typed here carried to it (LEND-CR-1)', () => {
  render(<EarnLoanRouter />);
  act(() => mockOpenReserve?.(mockRoute, 'borrow'));
  act(() => mockOpenReserve?.(mockRoute, 'supply'));
  expect(mockPushReserve).toHaveBeenCalledTimes(2);
  const [borrow, supply] = mockPushReserve.mock.calls.map(
    ([, params]) => params as Record<string, unknown>,
  );
  expect(borrow).toMatchObject({
    tab: 'borrow',
    symbol: 'USDC',
    reserveAddress: '0xusd',
    marketAddress: '0xmarket',
  });
  expect(supply).toMatchObject({ tab: 'supply', marketAddress: '0xmarket' });
  // The reserve page holds no form (12-04), so the 7 ETH and 2 USDC stay here
  expect(borrow).not.toHaveProperty('amount');
  expect(supply).not.toHaveProperty('amount');
});

it('offers to turn the collateral on where its switch is off', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockMetrics.mockImplementation((params) => ({
    ...defaultMetrics(params),
    block: { kind: 'collateralOff' },
  }));
  try {
    render(<EarnLoanRouter />);
    expect(screen.getByTestId<HTMLButtonElement>('submit').disabled).toBe(true);
    fireEvent.click(screen.getByTestId('loan-enable-collateral'));
    expect(mockPushPositions).toHaveBeenCalledWith(
      mockLoanNavigation,
      expect.objectContaining({ focusMarket: expect.any(String) }),
    );
  } finally {
    mockMetrics.mockImplementation(defaultMetrics);
  }
});

// ---------- From the press: the steps, and nothing else over the button ----------

it('shows the first step from the press while the run prepares (K1)', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockRun.phase = 'preparing';
  mockRun.isRunning = true;
  render(<EarnLoanRouter />);
  const steps = screen.getByTestId('loan-steps');
  expect(steps.getAttribute('data-step')).toBe('1');
  expect(steps.getAttribute('data-running')).toBe('true');
  expect(screen.queryByTestId('loan-pending-history')).toBeNull();
  // History waits in the title bar until the run is over (G5.21)
  expect(readHistoryClock().disabled).toBe(true);
});

it('shows the step a send found on opening stands at (K1)', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockRun.isRunning = true;
  mockRun.pendingStep = 'borrow';
  render(<EarnLoanRouter />);
  const steps = screen.getByTestId('loan-steps');
  expect(steps.textContent).toBe('defi.supply|global.borrow');
  expect(steps.getAttribute('data-step')).toBe('2');
  expect(screen.queryByTestId('loan-acknowledge-supply')).toBeNull();
});

it.each(['landing', 'borrowing'])(
  'shows only the steps over the button while %s (LOANS-10)',
  (phase) => {
    mockRun.phase = phase;
    mockRun.isRunning = true;
    render(<EarnLoanRouter />);
    expect(screen.getByTestId('loan-steps').getAttribute('data-running')).toBe(
      'true',
    );
    expect(screen.queryByTestId('loan-recovered-supply')).toBeNull();
    expect(screen.queryByTestId('loan-acknowledge-supply')).toBeNull();
    expect(screen.queryByText('Supplied')).toBeNull();
  },
);

it('says a supply whose loan waits for the press once, with its Done (LOANS-11, GLOBAL-13)', () => {
  mockRun.phase = 'borrowReady';
  render(<EarnLoanRouter />);
  // Supply done, Borrow next, and the button reads Borrow
  const steps = screen.getByTestId('loan-steps');
  expect(steps.getAttribute('data-step')).toBe('2');
  expect(steps.getAttribute('data-running')).toBe('false');
  expect(screen.getAllByText('Supplied')).toHaveLength(1);
  expect(
    within(screen.getByTestId('loan-recovered-supply')).getByTestId(
      'loan-acknowledge-supply',
    ),
  ).toBeTruthy();
  expect(screen.getByTestId('submit').textContent).toBe(
    ETranslations.global_borrow,
  );
});

it.each([
  { phase: 'idle', isRunning: false, funded: undefined },
  { phase: 'supplying', isRunning: true, funded: undefined },
  { phase: 'borrowReady', isRunning: false, funded: '10' },
])(
  'titles the box by the pick in every state ($phase, LOANS-13)',
  ({ phase, isRunning, funded }) => {
    mockRun.phase = phase;
    mockRun.isRunning = isRunning;
    mockRun.fundedSupplyAmount = funded;
    // The collateral itself is supplied
    const { unmount } = render(<EarnLoanRouter />);
    expect(
      screen.getByTestId('earn-loan-collateral-input-title').textContent,
    ).toBe(ETranslations.defi_supply);
    unmount();
    // Another token is paid
    mockPayWith.isSwapping = true;
    render(<EarnLoanRouter />);
    expect(
      screen.getByTestId('earn-loan-collateral-input-title').textContent,
    ).toBe(ETranslations.global_pay);
  },
);

it('spins the button from the press and holds the picks at their full look (LOANS-17, LOANS-23)', async () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  let finish:
    | ((value: Awaited<ReturnType<typeof mockSwap>>) => void)
    | undefined;
  mockSwap.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '10' },
  });
  fireEvent.click(screen.getByTestId('submit'));
  await waitFor(() => expect(mockSwap).toHaveBeenCalledTimes(1));
  const submit = screen.getByTestId('submit');
  expect(submit.getAttribute('data-loading')).toBe('true');
  expect(submit.getAttribute('data-opacity')).toBe('1');
  expect(
    screen.getByTestId<HTMLInputElement>('earn-loan-collateral-input').disabled,
  ).toBe(true);
  const pick = screen.getByTestId<HTMLButtonElement>(
    'earn-loan-collateral-pick',
  );
  expect(pick.disabled).toBe(true);
  expect(pick.getAttribute('data-locked')).toBe('true');
  expect(pick.getAttribute('data-dimmed')).toBeNull();
  // The swap's step shows from the press (K1)
  expect(screen.getByTestId('loan-steps').getAttribute('data-running')).toBe(
    'true',
  );
  await act(async () => {
    finish?.({
      amount: '10',
      balance: '10',
      receipt: { scope: 'swap', txId: 'swap-tx' },
    });
  });
});

it('takes no more decimals than the token has, and cuts to a new market (LOANS-24)', () => {
  mockRun.fundedSupplyAmount = undefined;
  const view = render(<EarnLoanRouter />);
  const borrow = screen.getByTestId<HTMLInputElement>('earn-loan-borrow-input');
  fireEvent.change(borrow, { target: { value: '1.123456' } });
  expect(borrow.value).toBe('1.123456');
  // USDC takes 6 decimals: a seventh is turned down
  fireEvent.change(borrow, { target: { value: '1.1234567' } });
  expect(borrow.value).toBe('1.123456');
  // A market whose loan token takes 2 cuts what is typed down to them
  mockRoute.borrow.decimals = 2;
  try {
    view.rerender(<EarnLoanRouter />);
    expect(borrow.value).toBe('1.12');
  } finally {
    mockRoute.borrow.decimals = 6;
  }
});

it('keeps the clock in the title bar but on the done view, open once the account and market are known (LOANS-16)', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockHasFacts = false;
  const view = render(<EarnLoanRouter />);
  // While the account's figures load: there, off
  expect(readHistoryClock().disabled).toBe(true);
  mockHasFacts = true;
  view.rerender(<EarnLoanRouter />);
  // Open whether or not the market has history: one with none opens its
  // empty list
  const clock = readHistoryClock();
  expect(clock.disabled).toBe(false);
  fireEvent.click(clock);
  expect(mockPushHistory).toHaveBeenCalledTimes(1);
  completeLoan();
  expect(mockHeaderRight).toBeUndefined();
});

it.each(PLATFORM_ROWS)(
  'shows History by its clock alone off native, at every width ($platform, LOANS-15)',
  ({ isNative }) => {
    platformEnv.isNative = isNative;
    render(<EarnLoanRouter />);
    const clock = readHistoryClock();
    expect(clock.getAttribute('data-icon-button')).toBe(
      isNative ? null : 'true',
    );
    expect(clock.textContent).toBe(
      isNative ? ETranslations.global_history : '',
    );
  },
);

it.each([
  { width: '768 to 1023 px', desktopDesign: true, underBoxes: true },
  { width: 'under 768 px', desktopDesign: false, underBoxes: false },
])(
  'places the markets for the window width ($width, LOANS-15)',
  ({ desktopDesign, underBoxes }) => {
    mockDesktopDesign = desktopDesign;
    render(<EarnLoanRouter />);
    const list = screen.getByTestId('loan-route-list');
    const result = screen.getByTestId('earn-loan-result');
    const borrow = screen.getByTestId('earn-loan-borrow-input');
    expect(
      Boolean(
        borrow.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    // Under the boxes, before what the amounts make; else after it
    expect(
      Boolean(
        list.compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(underBoxes);
  },
);

it.each(PLATFORM_ROWS)(
  'leaves the done view for where the window was opened, or the portfolio ($platform)',
  async ({ isNative }) => {
    platformEnv.isNative = isNative;
    mockRun.acknowledgeDone.mockImplementation(async () => true);
    try {
      const done = render(<EarnLoanRouter />);
      completeLoan();
      fireEvent.click(screen.getByTestId('earn-loan-done-finish'));
      await waitFor(() =>
        expect(mockLoanNavigation.pop).toHaveBeenCalledTimes(1),
      );
      expect(mockLoanNavigation.popStack).not.toHaveBeenCalled();
      done.unmount();

      mockLoanNavigation.pop.mockClear();
      render(<EarnLoanRouter />);
      completeLoan();
      fireEvent.click(screen.getByTestId('earn-loan-done-portfolio'));
      if (isNative) {
        await waitFor(() =>
          expect(mockPushPositions).toHaveBeenCalledWith(mockLoanNavigation),
        );
        expect(mockLoanNavigation.popStack).toHaveBeenCalledTimes(1);
        expect(mockPopToEarnHome).not.toHaveBeenCalled();
      } else {
        await waitFor(() =>
          expect(mockPopToEarnHome).toHaveBeenCalledWith(mockLoanNavigation, {
            tab: 'portfolio',
          }),
        );
        expect(mockLoanNavigation.pop).toHaveBeenCalledTimes(1);
        expect(mockLoanNavigation.popStack).not.toHaveBeenCalled();
      }
    } finally {
      mockRun.acknowledgeDone.mockReset();
    }
  },
);

it('turns down a same-network swap whose output its receipt cannot prove (EARN-02)', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  mockPayWith.isSwapFundingUnavailable = true;
  render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '10' },
  });
  const submit = screen.getByTestId<HTMLButtonElement>('submit');
  expect(submit.textContent).toBe(ETranslations.global_not_available);
  expect(submit.disabled).toBe(true);
  expect(screen.getByTestId('earn-loan-swap-no-route').textContent).toBe(
    ETranslations.swap_page_alert_no_provider_supports_trade,
  );
  // Still shows the unavailable explanation when the picked pay balance is 0 or short
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '99999' },
  });
  expect(submit.textContent).toBe(ETranslations.global_not_available);
  expect(screen.getByTestId('earn-loan-swap-no-route').textContent).toBe(
    ETranslations.swap_page_alert_no_provider_supports_trade,
  );
  fireEvent.click(submit);
  expect(mockSwap).not.toHaveBeenCalled();
  expect(screen.queryByTestId('loan-steps')).toBeNull();
  // Nothing to offer the ways for either
  expect(mockWaysParams.mock.lastCall?.[0]).toMatchObject({ enabled: false });
});

function landStandaloneSwap(manualLoan = false, priceUsd?: string) {
  if (manualLoan) {
    mockMetrics.mockImplementation(
      jest.requireActual<typeof import('./loanRouter.utils')>(
        './loanRouter.utils',
      ).getLoanRouteMetrics,
    );
    mockFacts = {
      ...mockFacts,
      borrowableNow: 0,
      collateralValue: 0,
      debtValue: 0,
      liquidationLtv: 0.8,
    };
  }
  mockOpenedKey = 'route';
  mockPayWith.fundingKey = 'same-network';
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  mockPayWith.isBridging = false;
  mockPayWith.isStandaloneSwap = true;
  mockPayWith.isSwapFundingUnavailable = false;
  mockPayWith.estimatedSupply = '2.41';
  mockPayWith.shownSupply = '2.41';
  mockPayWith.payToken = {
    amount: '0.2649',
    token: { symbol: 'SOL', decimals: 9 },
  };
  mockPayWith.payTokens = [
    {
      key: 'evm--1|SPOOF_ETH',
      networkId: 'evm--1',
      amount: '99',
      token: { symbol: 'ETH', address: '0xspoof', isNative: false },
    },
    {
      key: 'evm--1|VERIFIED_ETH',
      networkId: 'evm--1',
      amount: '2.41',
      token: { symbol: 'ETH', address: '0xeth', isNative: false },
    },
  ];
  mockPayWith.holdPayer.mockClear();
  mockPayWith.setPickedKey.mockClear();
  const view = render(<EarnLoanRouter />);
  const input = screen.getByTestId<HTMLInputElement>(
    'earn-loan-collateral-input',
  );
  fireEvent.change(input, { target: { value: '0.03901829' } });
  expect(
    screen.getByTestId('earn-loan-swap-supply-amount').textContent,
  ).toContain('2.41');
  expect(screen.queryByTestId('earn-loan-swap-no-route')).toBeNull();

  mockWays = {
    visible: true,
    active: true,
    phase: 'idle',
    button: { label: 'Get ETH', loading: false, disabled: false },
    run: mockWaysRun,
  };
  view.rerender(<EarnLoanRouter />);
  if (manualLoan)
    fireEvent.change(screen.getByTestId('earn-loan-borrow-input'), {
      target: { value: '1' },
    });
  const submit = screen.getByTestId<HTMLButtonElement>('submit');
  expect(submit.textContent).toBe('Swap Supply Borrow');
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);
  expect(mockPayWith.holdPayer).toHaveBeenCalledTimes(1);
  expect(mockWaysRun).toHaveBeenCalledTimes(1);
  expect(mockSwap).not.toHaveBeenCalled();

  mockWays = {
    ...mockWays,
    phase: 'funding',
    button: { label: 'Swapping', loading: true, disabled: false },
  };
  view.rerender(<EarnLoanRouter />);
  expect(submit.textContent).toBe('Swapping');
  expect(
    screen.getByTestId<HTMLInputElement>('earn-loan-borrow-input').disabled,
  ).toBe(true);
  expect(screen.getByTestId('loan-steps').textContent).toContain(
    ETranslations.global_swap,
  );
  expect(screen.getByTestId('loan-steps').textContent).not.toContain(
    ETranslations.swap_page_bridge,
  );

  // Fresh quote at send time (via onQuote) delivers 2.45; then the full paying
  // balance empties to 0 under a non-USD currency (clearing estimatedSupply
  // and lacking USD prices), while landingNeed stays defined and hands over
  // the full 2.45 execution amount without clipping
  mockPayWith.estimatedSupply = '2.45';
  view.rerender(<EarnLoanRouter />);
  mockPayWith.payToken = {
    amount: '0',
    ...(priceUsd ? { priceUsd } : {}),
    token: { symbol: 'SOL', decimals: 9 },
  };
  mockPayWith.estimatedSupply = '';
  if (manualLoan) {
    view.rerender(<EarnLoanRouter />);
    expect(mockWaysParams.mock.lastCall?.[0]).toMatchObject({
      enabled: true,
      transfer: { scope: 'same-network' },
    });
  }
  mockWays = {
    visible: false,
    active: true,
    phase: 'added',
    landed: '2.45',
    landedOrderAmount: '2.45',
    button: { label: 'Added', loading: false, disabled: false },
    run: mockWaysRun,
  };
  view.rerender(<EarnLoanRouter />);
  expect(mockWaysParams.mock.lastCall?.[0]?.need).toMatchObject({
    networkId: 'evm--1',
  });
  const finish = () => {
    mockWays = {
      visible: false,
      active: false,
      phase: 'idle',
      landed: '2.45',
      run: mockWaysRun,
    };
    view.rerender(<EarnLoanRouter />);
  };
  return { view, input, finish, submit };
}

it('keeps the confirmed output when a full-balance swap loses its live quote (OK-69814)', () => {
  // 0.03901829 SOL at 6000 / 100 gives 2.3410974, below the actual fill.
  const { input, finish } = landStandaloneSwap(false, '6000');
  finish();
  expect(input.value).toBe('2.45');
});

it('hands a standalone swap over to the exact contract balance (OK-69814)', () => {
  landStandaloneSwap().finish();
  expect(mockPayWith.setPickedKey).toHaveBeenCalledWith('evm--1|VERIFIED_ETH');
  expect(
    screen.getByTestId<HTMLInputElement>('earn-loan-collateral-input').value,
  ).toBe('2.45');
});

it('waits for the original market and payer after the added interval (OK-69814)', () => {
  const { view, finish, submit } = landStandaloneSwap();
  mockMissingReserves = true;
  mockPayWith.fundingKey = '';
  view.rerender(<EarnLoanRouter />);
  expect(mockPayParams.mock.lastCall?.[0]).toMatchObject({ route: undefined });
  finish();
  expect(submit.disabled).toBe(true);
  expect(mockPayWith.setPickedKey).not.toHaveBeenCalled();
  mockMissingReserves = false;
  view.rerender(<EarnLoanRouter />);
  expect(mockPayWith.setPickedKey).not.toHaveBeenCalled();
  mockPayWith.fundingKey = 'same-network';
  view.rerender(<EarnLoanRouter />);
  expect(
    screen.getByTestId<HTMLInputElement>('earn-loan-collateral-input').value,
  ).toBe('2.45');
  view.rerender(<EarnLoanRouter />);
  expect(mockPayWith.setPickedKey).toHaveBeenCalledTimes(1);
  expect(mockPayWith.setPickedKey).toHaveBeenCalledWith('evm--1|VERIFIED_ETH');
  expect(mockWaysRun).toHaveBeenCalledTimes(1);
  expect(mockStart).not.toHaveBeenCalled();
});

it('does not hand an added amount to a different funding account (OK-69814)', () => {
  const { view, finish } = landStandaloneSwap();
  mockPayWith.fundingKey = 'different-address';
  view.rerender(<EarnLoanRouter />);
  finish();
  mockPayWith.fundingKey = 'same-network';
  view.rerender(<EarnLoanRouter />);
  expect(mockPayWith.setPickedKey).not.toHaveBeenCalled();
  expect(mockStart).not.toHaveBeenCalled();
});

it('waits for an exact destination holding before handing over once (OK-69814)', () => {
  const { view, finish } = landStandaloneSwap();
  const holdings = mockPayWith.payTokens;
  mockPayWith.payTokens = holdings.slice(0, 1);
  finish();
  expect(mockPayWith.setPickedKey).not.toHaveBeenCalled();
  mockPayWith.payTokens = holdings;
  view.rerender(<EarnLoanRouter />);
  expect(mockPayWith.setPickedKey).toHaveBeenCalledTimes(1);
  expect(mockPayWith.setPickedKey).toHaveBeenCalledWith('evm--1|VERIFIED_ETH');
  expect(mockStart).not.toHaveBeenCalled();
});

it('keeps the desktop header stable on blur and updates it again on focus', () => {
  mockGtLg = true;
  mockDesktopDesign = true;
  const view = render(<EarnLoanRouter />);
  const title = mockHeaderTitle;
  const right = mockHeaderRight;
  expect(title).toBeDefined();
  expect(right).toBeDefined();
  expect(readHistoryClock().disabled).toBe(false);

  mockPageFocused = false;
  mockRun.phase = 'borrowing';
  mockRun.isRunning = true;
  view.rerender(<EarnLoanRouter />);
  expect(mockHeaderTitle).toBe(title);
  expect(mockHeaderRight).toBe(right);

  mockPageFocused = true;
  view.rerender(<EarnLoanRouter />);
  expect(readHistoryClock().disabled).toBe(true);
});

it('keeps the amounts and Pay with across a network filter, and the market where it stays (LOANS-21)', () => {
  mockGtLg = true;
  mockRun.fundedSupplyAmount = undefined;
  render(<EarnLoanRouter />);
  const collateral = screen.getByTestId<HTMLInputElement>(
    'earn-loan-collateral-input',
  );
  const borrow = screen.getByTestId<HTMLInputElement>('earn-loan-borrow-input');
  fireEvent.change(collateral, { target: { value: '1' } });
  fireEvent.change(borrow, { target: { value: '20' } });
  mockPayWith.setPickedKey.mockClear();
  const header = render(<>{mockHeaderRight?.()}</>);
  fireEvent.click(
    within(header.container).getByTestId('earn-loan-pick-network-ethereum'),
  );
  header.unmount();
  expect(collateral.value).toBe('1');
  expect(borrow.value).toBe('20');
  expect(mockPayWith.setPickedKey).not.toHaveBeenCalled();
  // Filtered out, the market goes; what is typed stays
  const other = render(<>{mockHeaderRight?.()}</>);
  fireEvent.click(
    within(other.container).getByTestId('earn-loan-pick-network-base'),
  );
  other.unmount();
  expect(collateral.value).toBe('1');
  expect(borrow.value).toBe('20');
  expect(mockPayWith.setPickedKey).not.toHaveBeenCalled();
});

it('badges the health factor a loan leaves only where it is at risk (LOANS-12)', () => {
  mockRun.fundedSupplyAmount = undefined;
  const healthy = (params: Parameters<IGetMetrics>[0]) => ({
    ...defaultMetrics(params),
    healthFactor: 2.4,
  });
  mockMetrics.mockImplementation(healthy);
  try {
    const view = render(<EarnLoanRouter />);
    fireEvent.change(screen.getByTestId('earn-loan-borrow-input'), {
      target: { value: '20' },
    });
    expect(
      screen.queryByText(ETranslations.perp_portfolio_health_status_moderate),
    ).toBeNull();
    mockMetrics.mockImplementation((params) => ({
      ...defaultMetrics(params),
      healthFactor: 1.3,
    }));
    view.rerender(<EarnLoanRouter />);
    expect(
      screen.getByText(ETranslations.perp_portfolio_health_status_moderate),
    ).toBeTruthy();
  } finally {
    mockMetrics.mockImplementation(defaultMetrics);
  }
});

// What the footer holds right over the button (no steps run in these),
// in order
const overButtonIds = () => {
  const extra = screen.getByTestId('submit').previousElementSibling;
  if (extra?.getAttribute('data-testid') !== 'earn-form-footer-extra') {
    return [];
  }
  return Array.from(extra.querySelectorAll('[data-testid]')).map((node) =>
    node.getAttribute('data-testid'),
  );
};
const LIQUIDATION = 'earn-loan-liquidation';

// The price that would liquidate the loan is the one figure to read before
// the press: one row right over the button in every layout, and no longer
// under Your position (12-10)
it.each([
  { layout: 'one column', isNative: false, gtLg: false, loansPhase: false },
  {
    layout: 'beside the markets',
    isNative: false,
    gtLg: true,
    loansPhase: false,
  },
  { layout: 'the phone panel', isNative: true, gtLg: false, loansPhase: true },
])(
  'puts the liquidation price right over the button ($layout)',
  ({ isNative, gtLg, loansPhase }) => {
    platformEnv.isNative = isNative;
    mockGtLg = gtLg;
    mockLoansPhase = loansPhase;
    mockRun.fundedSupplyAmount = undefined;
    render(<EarnLoanRouter />);
    expect(overButtonIds()).toEqual([LIQUIDATION]);
    expect(screen.getAllByTestId(LIQUIDATION)).toHaveLength(1);
    expect(
      within(screen.getByTestId('earn-loan-position')).queryByTestId(
        LIQUIDATION,
      ),
    ).toBeNull();
  },
);

// A single pair's liquidation price holds only for that pair: a position
// holding other assets gives none. With no position the plan's own stands
// there; none while the market's figures load (LOANS-18)
it('gives the liquidation price only where it holds (LOANS-18)', () => {
  mockRun.fundedSupplyAmount = undefined;
  const view = render(<EarnLoanRouter />);
  expect(overButtonIds()).toEqual([LIQUIDATION]);

  mockFacts = { ...mockFacts, collateralAssets: [{ symbol: 'OTHER' }] };
  view.rerender(<EarnLoanRouter />);
  expect(screen.getByTestId('earn-loan-position')).toBeTruthy();
  expect(screen.queryByTestId(LIQUIDATION)).toBeNull();

  mockFacts = {
    ...mockFacts,
    collateralAssets: [],
    collateralValue: 0,
    debtValue: 0,
  };
  view.rerender(<EarnLoanRouter />);
  expect(screen.queryByTestId('earn-loan-position')).toBeNull();
  expect(overButtonIds()).toEqual([LIQUIDATION]);
  expect(screen.getAllByTestId(LIQUIDATION)).toHaveLength(1);

  mockHasFacts = false;
  view.rerender(<EarnLoanRouter />);
  expect(screen.queryByTestId(LIQUIDATION)).toBeNull();
});

// The ways row picks what the button runs, so it keeps next to the button;
// the liquidation price stands over it
it('keeps the ways row between the liquidation price and the button', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockFacts.walletBalance = '0.1';
  mockWays = {
    visible: true,
    active: true,
    button: { label: 'Bridge 0.9 ETH', loading: false, disabled: false },
    run: mockWaysRun,
  };
  render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '1' },
  });
  expect(overButtonIds()).toEqual([LIQUIDATION, 'earn-ways-row']);
});

// Where the only ways are Buy and Receive the row hides: Buy is the button,
// Receive the footer's second one, the price still over them
it('hands the footer Receive beside Buy, the ways row hidden', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockFacts.walletBalance = '0.1';
  const onReceive = jest.fn();
  mockWays = {
    visible: true,
    active: true,
    button: { label: 'Buy ETH', loading: false, disabled: false },
    secondary: { label: 'Receive ETH', onPress: onReceive },
    run: mockWaysRun,
  };
  render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '1' },
  });
  expect(overButtonIds()).toEqual([LIQUIDATION]);
  expect(screen.getByTestId('submit').textContent).toBe('Buy ETH');
  const receive = screen.getByTestId('earn-form-secondary-action');
  expect(receive.textContent).toBe('Receive ETH');
  fireEvent.click(receive);
  expect(onReceive).toHaveBeenCalledTimes(1);
  expect(mockWaysRun).not.toHaveBeenCalled();
});

describe('a connected wallet with no account on the market network', () => {
  beforeEach(() => {
    mockRun.fundedSupplyAmount = undefined;
    mockFacts = {
      ...mockFacts,
      hasAccount: false,
      accountAddress: '',
      networkAccountId: '',
      collateralValue: 0,
      debtValue: 0,
      walletBalance: '',
    };
  });

  it('lets the user pick an alternative to switch accounts without starting a loan', () => {
    mockOpenedKey = 'missing';
    mockDesktopDesign = true;
    render(<EarnLoanRouter />);
    const submit = screen.getByTestId<HTMLButtonElement>('submit');
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByTestId('loan-route-list'));
    expect(screen.getByTestId('submit').textContent).toBe('Switch account');
    expect(
      screen.getByTestId<HTMLInputElement>('earn-loan-collateral-input')
        .disabled,
    ).toBe(true);
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('keeps an explicitly opened market when another network offers the same pair', () => {
    mockHasAlternative = true;
    const view = render(<EarnLoanRouter />);
    expect(screen.getByTestId('submit').textContent).toBe('Switch account');
    fireEvent.click(screen.getByTestId('submit'));
    // Another EVM-only account still needs the same network, even though
    // a second market would let it borrow the same token immediately.
    mockAccountId = 'B';
    view.rerender(<EarnLoanRouter />);
    expect(screen.getByTestId('submit').textContent).toBe('Switch account');
  });

  it('opens the supply asset picker instead of funding an unavailable market', async () => {
    mockDesktopDesign = true;
    render(<EarnLoanRouter />);
    fireEvent.click(screen.getByTestId('earn-loan-pay-with-trigger'));
    await waitFor(() => expect(mockPushModal).toHaveBeenCalledTimes(1));
    expect(mockPushModal.mock.calls[0]?.[1].params).toMatchObject({
      purpose: 'loanSupply',
    });
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('offers account selection without showing bridge funds or empty figures', () => {
    mockPayWith.isSwapping = true;
    mockPayWith.isBridging = true;
    render(<EarnLoanRouter />);
    const submit = screen.getByTestId('submit');
    expect(submit.textContent).toBe('Switch account');
    for (const id of [
      'earn-loan-ltv',
      'earn-loan-result',
      'earn-loan-liquidation',
    ]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(screen.queryByText('25%')).toBeNull();
    expect(screen.queryByText('Max')).toBeNull();
    expect(
      screen.getByTestId('earn-loan-collateral-input-title').textContent,
    ).toBe(ETranslations.defi_supply);
    expect(
      screen.getByTestId('earn-loan-collateral-input-balance').textContent,
    ).toBe('');
    fireEvent.click(submit);
    expect(mockShowAccountSelector).toHaveBeenCalledTimes(1);
    expect(mockCreateAddress).not.toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();
    expect(mockSwap).not.toHaveBeenCalled();
  });

  it('can switch accounts while the public market list refreshes', () => {
    const view = render(<EarnLoanRouter />);
    mockMarketsLoaded = false;
    view.rerender(<EarnLoanRouter />);
    fireEvent.click(screen.getByTestId('submit'));
    expect(mockShowAccountSelector).toHaveBeenCalledTimes(1);
    expect(mockCreateAddress).not.toHaveBeenCalled();
  });

  it('ignores the old action if the wallet changed before the press', () => {
    render(<EarnLoanRouter />);
    mockIdentityRevision += 1;
    fireEvent.click(screen.getByTestId('submit'));
    expect(mockShowAccountSelector).not.toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('keeps the market token and hides a previous payment draft', () => {
    mockFacts.hasAccount = true;
    mockPayWith.isSwapping = true;
    const view = render(<EarnLoanRouter />);
    const input = screen.getByTestId<HTMLInputElement>(
      'earn-loan-collateral-input',
    );
    fireEvent.change(input, { target: { value: '10' } });
    const borrow = screen.getByTestId<HTMLInputElement>(
      'earn-loan-borrow-input',
    );
    fireEvent.change(borrow, { target: { value: '1' } });
    expect(borrow.value).toBe('1');
    const token = screen.getByTestId('earn-loan-pay-with-trigger');
    expect(token.dataset.symbol).toBe('DAI');
    mockFacts.hasAccount = false;
    view.rerender(<EarnLoanRouter />);
    expect(token.dataset.symbol).toBe('ETH');
    expect(token.dataset.network).toBe('eth.png');
    expect(input.value).toBe('');
    expect(borrow.value).toBe('');
    expect(screen.queryByTestId('earn-loan-swap-supply-amount')).toBeNull();
  });

  it('creates the missing address on the indexed account and refreshes its facts', async () => {
    mockAccountId = '';
    mockAddressToCreate = {
      walletId: 'hd-1',
      indexedAccountId: 'hd-1--0',
      networkId: 'evm--1',
      deriveType: 'default',
    };
    render(<EarnLoanRouter />);
    const submit = screen.getByTestId('submit');
    expect(submit.textContent).toBe(ETranslations.global_create_address);
    act(() => {
      fireEvent.click(submit);
      fireEvent.click(submit);
    });
    await waitFor(() => expect(mockRefreshFacts).toHaveBeenCalledTimes(1));
    expect(mockCreateAddress).toHaveBeenCalledTimes(1);
    expect(mockCreateAddress).toHaveBeenCalledWith({
      num: 0,
      account: mockAddressToCreate,
      selectAfterCreate: false,
    });
    expect(mockShowAccountSelector).not.toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();
  });
});

// With no wallet the window still reads the markets: the price stays over
// the button that connects one
it('keeps the liquidation price over Connect wallet', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockAccountId = '';
  mockFacts = { ...mockFacts, collateralValue: 0, debtValue: 0 };
  render(<EarnLoanRouter />);
  expect(screen.getByTestId('submit').textContent).toBe(
    ETranslations.global_connect_wallet,
  );
  expect(overButtonIds()).toEqual([LIQUIDATION]);
});

// Past Max LTV the figure turns red with the bar, even where the health
// factor the bar leaves reads only caution (LOANS-20)
it('reads the LTV red past Max LTV, whatever tone the health factor gives (LOANS-20)', () => {
  mockRun.fundedSupplyAmount = undefined;
  // The figure is the one part of the LTV row that takes a tone
  const ltvTone = () =>
    screen
      .getByTestId('earn-loan-ltv')
      .querySelector('[data-color]')
      ?.getAttribute('data-color');
  // 0.9 / 0.75: a health factor of 1.2 (caution), over the 70% cap
  mockLtvBar = {
    used: 0.1,
    value: 0.75,
    cap: 0.7,
    liquidation: 0.9,
    isPreview: false,
  };
  const view = render(<EarnLoanRouter />);
  expect(ltvTone()).toBe('red');
  // At the cap, not past it: the health factor's tone (0.9 / 0.7)
  mockLtvBar = { ...mockLtvBar, value: 0.7 };
  view.rerender(<EarnLoanRouter />);
  expect(ltvTone()).toBe('yellow');
  // Well under it: healthy (0.9 / 0.5)
  mockLtvBar = { ...mockLtvBar, value: 0.5 };
  view.rerender(<EarnLoanRouter />);
  expect(ltvTone()).toBe('green');
});

it('replaces pending market figures with Retry after a failed read', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockHasFacts = false;
  mockFactsLoaded = false;
  const view = render(<EarnLoanRouter />);
  expect(
    screen.getAllByTestId('loan-figure-placeholder').length,
  ).toBeGreaterThan(0);
  mockHasFailedRoutes = true;
  mockFactsLoaded = true;
  view.rerender(<EarnLoanRouter />);
  expect(screen.queryAllByTestId('loan-figure-placeholder')).toHaveLength(0);
  fireEvent.click(screen.getByTestId('loan-refresh-positions'));
  expect(mockRefreshFacts).toHaveBeenCalledTimes(1);
});

// A read that failed says what it couldn't load, with its Retry (GLOBAL-08)
it('names a failed read of the markets, with its Retry (GLOBAL-08)', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockHasFailedRoutes = true;
  render(<EarnLoanRouter />);
  const retry = screen.getByTestId('loan-refresh-positions');
  expect(retry.textContent).toBe('Unable to load');
  fireEvent.click(retry);
  expect(mockRefreshFacts).toHaveBeenCalledTimes(1);
});

it.each(PLATFORM_ROWS)(
  'does not fund a different market when the opened row is missing on $platform',
  ({ isNative }) => {
    platformEnv.isNative = isNative;
    mockDesktopDesign = !isNative;
    mockLoansPhase = isNative;
    mockFacts = { ...mockFacts, maxLtv: 0.4, collateralValue: 0, debtValue: 0 };
    mockOpenedKey = 'aave:evm--42161:0xarb|0xeth|0xusd';
    mockRun.fundedSupplyAmount = undefined;
    const view = render(<EarnLoanRouter />);
    expect(mockPayParams.mock.lastCall?.[0]).toMatchObject({
      route: undefined,
    });
    expect(mockRunParams.mock.lastCall?.[0]).toMatchObject({
      route: undefined,
    });
    expect(screen.getByTestId('loan-route-list')).toBeTruthy();
    expect(screen.queryByTestId('earn-loan-phone-market')).toBeNull();
    expect(screen.getByTestId<HTMLButtonElement>('submit').disabled).toBe(true);
    const supply = screen.getByTestId<HTMLInputElement>(
      'earn-loan-collateral-input',
    );
    expect(supply.disabled).toBe(true);
    expect(supply.value).toBe('');
    expect(
      screen.getByTestId<HTMLInputElement>('earn-loan-borrow-input').disabled,
    ).toBe(true);
    expect(
      screen.getByTestId('earn-loan-market-unavailable').textContent,
    ).toContain('Unavailable');
    const market = screen.getByTestId<HTMLButtonElement>('loan-route-list');
    expect(market.disabled).toBe(false);
    fireEvent.click(market);
    expect(mockPayParams.mock.lastCall?.[0]).toMatchObject({
      route: { key: 'route' },
    });
    expect(supply.disabled).toBe(false);
    expect(supply.value).toBe('');
    expect(
      screen.getByTestId<HTMLInputElement>('earn-loan-borrow-input').value,
    ).toBe('');
    expect(mockStart).not.toHaveBeenCalled();
    mockAccountId = 'B';
    view.rerender(<EarnLoanRouter />);
    expect(mockPayParams.mock.lastCall?.[0]).toMatchObject({
      route: undefined,
    });
  },
);

it.each([true, false])(
  'keeps and explains a restricted market when another can lend (empty plan: %s)',
  (empty) => {
    mockEmptyPlan = empty;
    mockHasAlternative = true;
    mockRun.fundedSupplyAmount = undefined;
    mockDesktopDesign = true;
    mockFacts.canBorrowHere = false;
    const { getLoanRouteMetrics } =
      jest.requireActual<typeof import('./loanRouter.utils')>(
        './loanRouter.utils',
      );
    mockMetrics.mockImplementation(getLoanRouteMetrics);
    try {
      render(<EarnLoanRouter />);
      expect(mockRunParams.mock.lastCall?.[0]).toMatchObject({
        route: { key: 'route' },
      });
      expect(screen.getByTestId<HTMLButtonElement>('submit').disabled).toBe(
        true,
      );
      expect(screen.getByText('Cannot borrow USDC')).toBeTruthy();
      expect(mockStart).not.toHaveBeenCalled();
    } finally {
      mockMetrics.mockImplementation(defaultMetrics);
    }
  },
);

it('reports a missing native reserves response as a read failure until the next poll', () => {
  platformEnv.isNative = true;
  mockLoansPhase = true;
  mockOpenedKey = 'aave:evm--1:0xmarket|0xmissing|0xusd';
  mockMissingReserves = true;
  mockRun.fundedSupplyAmount = undefined;
  const view = render(<EarnLoanRouter />);
  const notice = () =>
    screen.getByTestId('earn-loan-market-unavailable').textContent;
  expect(notice()).toContain('Unable to load');
  expect(screen.queryByTestId('loan-route-list')).toBeNull();
  mockMissingReserves = false;
  view.rerender(<EarnLoanRouter />);
  expect(notice()).toContain('Unavailable');
  expect(mockRunParams.mock.lastCall?.[0]).toMatchObject({ route: undefined });
});

it("says a Morpho row's pair is unavailable, not unread, once it isn't lent", () => {
  mockRun.fundedSupplyAmount = undefined;
  mockOpenedKey = 'morpho-market:evm--1:0xpair|0xeth|0xusdc';
  const token = (symbol: string) => ({
    symbol,
    logoURI: '',
    reserveAddress: `0x${symbol.toLowerCase()}`,
  });
  mockMorphoEntry = {
    market: {
      ...mockRoute.market,
      provider: 'morpho-market',
      marketAddress: '0xmorpho',
      name: 'Morpho Market',
    },
    reserves: {
      pairs: [
        {
          marketAddress: '0xpair',
          marketName: 'ETH / USDC · 86%',
          collateral: token('ETH'),
          loan: token('USDC'),
          canSupply: true,
          canBorrow: false,
          borrowApy: '4',
          liquidationLtv: '86',
        },
      ],
    },
  };
  render(<EarnLoanRouter />);
  expect(screen.getByTestId('earn-loan-market-unavailable').textContent).toBe(
    'Morpho · ETH / USDC · Unavailable',
  );
});

it('restores the same market draft when the opened row returns without a switch', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockOpenedKey = 'other';
  const view = render(<EarnLoanRouter />);
  const amount = (side: string) =>
    screen.getByTestId<HTMLInputElement>(`earn-loan-${side}-input`).value;
  expect(amount('borrow')).toBe('');
  mockHasAlternative = true;
  view.rerender(<EarnLoanRouter />);
  expect(amount('borrow')).toBe('2');
  expect(amount('collateral')).toBe('7');
  expect(mockRunParams.mock.lastCall?.[0]).toMatchObject({
    route: { key: 'other' },
  });
});

it('does not carry a hidden payment amount into a different token on recovery', () => {
  mockRun.fundedSupplyAmount = undefined;
  mockOpenedKey = 'other';
  mockHasAlternative = true;
  mockPayWith.isSwapping = true;
  const view = render(<EarnLoanRouter />);
  const supply = screen.getByTestId<HTMLInputElement>(
    'earn-loan-collateral-input',
  );
  expect(supply.value).toBe('7');
  mockHasAlternative = false;
  mockPayWith.isSwapping = false;
  view.rerender(<EarnLoanRouter />);
  expect(supply.value).toBe('');
  mockHasAlternative = true;
  view.rerender(<EarnLoanRouter />);
  expect(supply.disabled).toBe(false);
  expect(supply.value).toBe('');
});

it('rechecks a stale market balance after the payment lands (OK-69814)', () => {
  mockFacts.walletBalance = '0';
  const { finish, view, submit } = landStandaloneSwap();
  mockRefreshFacts.mockClear();
  finish();
  expect(mockRefreshFacts).toHaveBeenCalledTimes(1);
  mockPayWith.isSwapping = false;
  mockPayWith.isStandaloneSwap = false;
  view.rerender(<EarnLoanRouter />);
  expect(submit.disabled).toBe(true);
  expect(mockWaysParams.mock.lastCall?.[0]).toMatchObject({ enabled: false });
  mockFacts.walletBalance = '2.45';
  mockFactsRevision += 1;
  view.rerender(<EarnLoanRouter />);
  expect(submit.disabled).toBe(false);
});
it('keeps tracking a sent payment when the preview no longer backs a typed loan (OK-69814)', () => {
  try {
    landStandaloneSwap(true).finish();
  } finally {
    mockMetrics.mockImplementation(defaultMetrics);
  }
  expect(mockPayWith.setPickedKey).toHaveBeenCalledWith('evm--1|VERIFIED_ETH');
});

it('reports an unavailable owner check without starting the swap (OK-69814)', async () => {
  const log = jest.spyOn(defaultLogger.staking.page, 'workflowDiagnostic');
  try {
    const failure = new Error('synthetic account failure');
    mockRun.fundedSupplyAmount = undefined;
    mockPayWith.isSwapping = true;
    mockCheckAddress.mockRejectedValueOnce(failure);
    render(<EarnLoanRouter />);
    fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
      target: { value: '10' },
    });
    fireEvent.click(screen.getByTestId('submit'));
    await waitFor(() => expect(mockRefreshFacts).toHaveBeenCalled());
    expect(mockSwap).not.toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      {
        flow: 'borrow',
        step: 'verifyLoanPayment',
        reason: 'accountReadFailed',
      },
      failure,
    );
  } finally {
    log.mockRestore();
  }
});

it('reports a failed market reread and keeps stale balances blocked (OK-69814)', async () => {
  const log = jest.spyOn(defaultLogger.staking.page, 'workflowDiagnostic');
  try {
    const failure = new Error('synthetic balance failure');
    mockFacts.walletBalance = '0';
    const { finish, view, submit } = landStandaloneSwap();
    mockRefreshFacts.mockRejectedValueOnce(failure);
    finish();
    mockPayWith.isSwapping = false;
    mockPayWith.isStandaloneSwap = false;
    view.rerender(<EarnLoanRouter />);
    expect(submit.disabled).toBe(true);
    await waitFor(() =>
      expect(log).toHaveBeenCalledWith(
        {
          flow: 'borrow',
          step: 'refreshLoanAfterPayment',
          reason: 'refreshFailed',
        },
        failure,
      ),
    );
  } finally {
    log.mockRestore();
  }
});

it('uses the selected account’s exact collateral multiplier on the market card (OK-69814)', () => {
  const originalAddress = mockRoute.collateral.address;
  const address = '0x0000000000000000000000000000000000000012';
  mockRoute.collateral.address = address;
  const holding = (accountId: string, balanceMultiplier: string) => ({
    accountId,
    networkId: 'evm--1',
    key: accountId,
    amount: '3',
    token: { address, symbol: 'ETH', isNative: false, balanceMultiplier },
  });
  try {
    mockRun.fundedSupplyAmount = undefined;
    mockPayWith.payTokens = [
      holding('other-account', '1'),
      holding('account', '1.25'),
    ];
    const view = render(<EarnLoanRouter />);
    expect(
      screen.getByTestId('loan-route-list').dataset.payPath,
    ).toBeUndefined();
    mockPayWith.payTokens = [
      holding('other-account', '1.25'),
      holding('account', '1'),
    ];
    view.rerender(<EarnLoanRouter />);
    expect(screen.getByTestId('loan-route-list').dataset.payPath).toBe('swap');
  } finally {
    mockRoute.collateral.address = originalAddress;
  }
});
