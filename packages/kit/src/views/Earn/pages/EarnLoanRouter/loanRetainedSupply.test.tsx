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
} from '@testing-library/react';

import type { ILoanRouterToken } from './loanRouter.utils';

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
const mockRefreshPayTokens = jest.fn(async () => {});
const mockRefreshFacts = jest.fn(async () => {});
const mockOwnerVerify = jest.fn<Promise<boolean>, [() => boolean]>(
  async (current) => current(),
);
let mockPageFocused = true;
let mockHeaderTitle: (() => ReactNode) | undefined;
const mockPushModal = jest.fn<
  void,
  [
    unknown,
    { params: { onSelect: (pick: { kind: 'token'; symbol: string }) => void } },
  ]
>();
const mockLoanNavigation = {
  pushModal: mockPushModal,
  setOptions: jest.fn(),
  setParams: jest.fn(),
  addListener: jest.fn(() => () => undefined),
  isFocused: () => mockPageFocused,
};
let mockFactsRevision = 1;
let mockAccountId = 'account';
let mockIsDesktop = false;
let mockExternalOwnerToken: string | undefined;
let mockExternalRevision = '0|0';
let mockSelectorStorageReady = true;
let mockMarketsLoaded = true;
let mockReservesUnavailable = false;
let mockFactsLoaded = true;
let mockHasFailedRoutes = false;
let mockFactsCurrent = true;
let mockIdentityRevision = 0;
let mockAddressMatches = true;
let mockHasFacts = true;
let mockDraftOwner:
  | { accountId?: string; indexedAccountId?: string; ownerToken?: string }
  | undefined;
const mockPayWith = {
  isLoaded: true,
  isSwapping: false,
  isBridging: false,
  isSwapRunning: false,
  isPayerSelectionPending: false,
  isPaymentSelectionCurrent: () => true,
  payToken: { amount: '100', token: { symbol: 'DAI', decimals: 18 } },
  payTokenFor: () => ({ networkId: 'evm--1', token: { symbol: 'ETH' } }),
  openPicker: jest.fn(),
  setPickedKey: jest.fn(),
  swap: mockSwap,
  canSwap: true,
  payMax: '100',
  isPayBalanceCurrent: jest.fn(() => true),
  estimatedSupply: '10',
  hasFundedSwap: false,
  fundingKey: '',
  fundedReceipt: undefined as { scope: string; txId: string } | undefined,
  wrappedFundingToken: undefined as ILoanRouterToken | undefined,
  keepWrappedPick: jest.fn(),
  refresh: mockRefreshPayTokens,
};
const mockFundingSnapshot = jest.fn((scope: string) => {
  const receipt = mockPayWith.fundedReceipt;
  return receipt?.scope === scope
    ? { status: 'funded', txId: receipt.txId }
    : undefined;
});
const mockMetrics = jest.fn((_params: unknown) => ({
  maxLtv: 0.7,
  maxBorrow: 100,
  netApy: 1,
}));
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
  reconcile: jest.fn(),
  acknowledgeDone: jest.fn(),
  acknowledgeFundedSupply: mockAcknowledgeSupply,
};
const mockRoute = {
  key: 'route',
  marketLabel: 'Aave',
  market: {
    provider: 'aave',
    networkId: 'evm--1',
    marketAddress: '0xmarket',
    name: 'Aave',
    logoURI: '',
    network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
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
    address: '0xusd',
    symbol: 'USDC',
    decimals: 6,
    networkId: 'evm--1',
    reserveAddress: '0xusd',
    logoURI: '',
  },
};
let mockFacts = {
  networkAccountId: 'account',
  accountAddress: '0xowner',
  hasAccount: true,
  collateralPrice: 100,
  borrowPrice: 1,
  collateralValue: 1000,
  debtValue: 100,
  collateralSupplied: 10,
  collateralAssets: [],
  debtAssets: [],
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
  }: {
    children?: React.ReactNode;
    testID?: string;
  }) => React.createElement('div', { 'data-testid': testID }, children);
  const Page = Object.assign(View, {
    Header: ({ headerTitle }: { headerTitle?: () => ReactNode }) => {
      mockHeaderTitle = headerTitle;
      return null;
    },
    Body: View,
    Footer: View,
    FooterActions: () => null,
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
    HeightTransition: View,
    Icon: () => null,
    IconButton: () => null,
    ScrollView: View,
    SizableText: View,
    Skeleton: Object.assign(() => null, {
      BodyMd: () => null,
      HeadingXl: () => null,
    }),
    Stack: View,
    XStack: View,
    YStack: View,
    useMedia: () => ({ gtLg: false, gtMd: false }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: { getEarnFunding: (key: string) => mockGetFunding(key) },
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
    useAccountSelectorTrigger: () => ({ showAccountSelector: jest.fn() }),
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
      networkId: 'evm--1',
      collateralAmount: '7',
      borrowAmount: '2',
      draftOwner: mockDraftOwner,
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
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
jest.mock(
  '../../../Borrow/components/ManagePosition/modules/EarnAddFunds',
  () => ({
    EarnAddFunds: ({
      accountId,
      networkId,
      token,
      shortfall,
    }: {
      accountId: string;
      networkId: string;
      token: { symbol: string };
      shortfall: string;
    }) => (
      <button type="button" data-testid="loan-add-funds">
        {[accountId, networkId, token.symbol, shortfall].join('|')}
      </button>
    ),
  }),
);
jest.mock('../../../Staking/components/EarnFormFooter', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    EARN_FULL_WIDTH_BUTTONS: {},
    EARN_HALF_BUTTON: {},
    EarnFormActionPlacementContext: React.createContext('footer'),
    EarnFormFooter: ({
      confirmButtonProps,
      confirmText,
    }: {
      confirmButtonProps: { onPress: () => void; disabled?: boolean };
      confirmText: string;
    }) =>
      React.createElement(
        'button',
        {
          'data-testid': 'submit',
          onClick: confirmButtonProps.onPress,
          disabled: confirmButtonProps.disabled,
        },
        confirmText,
      ),
  };
});
jest.mock('../../../Staking/components/EarnRiskWarningDialog', () => ({
  useEarnRiskWarningGate: () => async () => true,
}));
jest.mock('../../../Staking/components/StakeProgress', () => ({
  StakeProgress: () => null,
}));
jest.mock('../../../Staking/components/StakingAmountInput', () => ({
  StakingAmountInput: ({
    inputProps,
    value,
    disabled,
    onChange,
    balanceProps,
    tokenSelectorTriggerProps,
  }: {
    inputProps: { testID: string };
    value?: string;
    disabled?: boolean;
    onChange: (value: string) => void;
    balanceProps?: { onPress?: () => void; value?: string };
    tokenSelectorTriggerProps?: { onPress?: () => void; testID?: string };
  }) => (
    <>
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
    </>
  ),
}));
jest.mock('../../../Staking/components/StakingAmountResultLine', () => ({
  StakingAmountResultLine: () => null,
}));
jest.mock('../../../Staking/components/UniversalStake/EarnFormSummary', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    EarnFormCompactContext: React.createContext(false),
    EarnFormRow: () => null,
  };
});
jest.mock('../../components/desktopHome/earnDesktopHomeCopy', () => ({
  useEarnDesktopHomeCopy: () => ({
    payWith: 'Pay with',
    supplyAndBorrow: 'Supply and Borrow',
    swapSupplyAndBorrow: 'Swap Supply Borrow',
    loanBridgeSupplyAndBorrow: 'Bridge Supply Borrow',
    loanSupplied: () => 'Supplied',
    loanDone: () => 'Done',
    loanLtv: 'LTV',
    loanCurrentLtv: 'Current LTV',
    loanPosition: 'Position',
    loanPoolInfo: 'Pool',
    loanNetApyHeader: () => 'Net APY',
    swapAnd: (action: string) => `Swap and ${action}`,
    bridgeAnd: (action: string) => `Bridge and ${action}`,
    loanNoMarket: () => 'No market',
    youSupply: 'You supply',
  }),
}));
jest.mock('../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('../../components/desktopHome/EarnHeaderPick', () => ({
  EARN_HEADER_PICK_STYLE: {},
  EarnHeaderOffersSide: () => null,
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
        reserves: {},
        reservesUnavailable: mockReservesUnavailable,
      },
    ],
    isLoaded: mockMarketsLoaded,
  }),
  useEarnDesktopWalletHoldings: () => ({ networkGroups: [] }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/platformEnv')
  >('@onekeyhq/shared/src/platformEnv');
  return {
    __esModule: true,
    default: {
      ...actual.default,
      get isDesktop() {
        return mockIsDesktop;
      },
    },
  };
});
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
jest.mock('../../earnWindowReturn', () => ({
  leaveEarnWindowFor: jest.fn(),
  useEarnWindowScope: () => undefined,
}));
jest.mock('../../../Borrow/borrowUtils', () => ({ BorrowNavigation: {} }));
jest.mock('../../earnUtils', () => ({ EarnNavigation: {} }));
jest.mock('../EarnRouter/EarnDepositDone', () => ({
  EarnDoneHeader: () => null,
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
      onPress: () => void;
    };
  }) => (
    <button
      type="button"
      data-testid={supply.testID}
      disabled={supply.disabled}
      onClick={supply.onPress}
    >
      {supply.pick.symbol}
    </button>
  ),
  LoanPickNetwork: () => null,
  LoanRouteList: () => null,
  formatLoanFiat: () => '',
  formatLoanLtv: () => '',
  formatLoanPercent: () => '',
  getLoanBlockText: () => undefined,
  isLendingClosed: () => false,
  isLoanLoss: () => false,
}));
jest.mock('./loanToneColors', () => ({
  useLoanToneColors: () => ({
    text: { success: '', caution: '', critical: '' },
    fill: { success: '', caution: '', critical: '' },
    note: '',
  }),
}));
jest.mock('./useLoanModalHeight', () => ({
  useLoanModalHeight: () => undefined,
}));
jest.mock('./useLoanRouterRun', () => ({
  useLoanRouterRun: (params: unknown) => {
    mockRunParams(params);
    return mockRun;
  },
}));
jest.mock('./useLoanRouterFacts', () => ({
  useLoanRouterAccount: () => ({ accountId: mockAccountId }),
  useLoanRouterFacts: () => {
    const revision = mockIdentityRevision;
    return {
      byRoute: new Map(mockHasFacts ? [['route', mockFacts]] : []),
      trackingByRoute: new Map([['route', mockFacts]]),
      isLoaded: mockFactsLoaded,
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
  isTaskAccountCurrent: async () => mockAddressMatches,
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
  buildLoanRoutesForPicks: () => [mockRoute],
  buildLoanSelectTokens: () => [],
  getLoanCardMetrics: () => ({}),
  getLoanRouteMetrics: (params: unknown) => mockMetrics(params),
  rankLoanRoutes: (items: unknown[]) => items,
  getLoanLtvBar: () => undefined,
  listLoanSelectNetworks: () => [],
}));

beforeEach(() => {
  mockStart.mockClear();
  mockRunParams.mockClear();
  mockPayParams.mockClear();
  mockMetrics.mockClear();
  mockAcknowledgeSupply.mockClear();
  mockRun.phase = 'idle';
  mockRun.fundedSupplyAmount = '10';
  mockRun.isRunning = false;
  mockPayWith.isSwapping = false;
  mockPayWith.isBridging = false;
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
  mockIsDesktop = false;
  mockExternalOwnerToken = undefined;
  mockExternalRevision = '0|0';
  mockSelectorStorageReady = true;
  mockPageFocused = true;
  mockMarketsLoaded = true;
  mockReservesUnavailable = false;
  mockFactsLoaded = true;
  mockHasFailedRoutes = false;
  mockFactsCurrent = true;
  mockIdentityRevision = 0;
  mockAddressMatches = true;
  mockHasFacts = true;
  mockDraftOwner = undefined;
  mockFacts = {
    ...mockFacts,
    walletBalance: '100',
    wrappedWalletBalance: undefined,
    networkAccountId: 'account',
    accountAddress: '0xowner',
  };
});

it('keeps loan amounts apart when one external account switches addresses', () => {
  mockIsDesktop = true;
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

it('waits for a current market response on a cold selector click and opens after failed reserves recover', async () => {
  mockIsDesktop = true;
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
});

it('ignores an asset selector callback captured before an external owner switch', async () => {
  mockIsDesktop = true;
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
  mockIsDesktop = true;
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
  mockIsDesktop = true;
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

it('initializes a fresh external draft after the owner is verified', async () => {
  mockIsDesktop = true;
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
  mockIsDesktop = true;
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
  mockIsDesktop = true;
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

it('restores an external return draft only for its verified original owner', () => {
  mockIsDesktop = true;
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
  expect(screen.getByTestId('earn-loan-draft-back')).toBeTruthy();
  expect(screen.queryByTestId('earn-loan-collateral-input')).toBeNull();
  mockExternalOwnerToken = 'owner-a';
  view.rerender(<EarnLoanRouter />);
  expect(
    (screen.getByTestId('earn-loan-collateral-input') as HTMLInputElement)
      .value,
  ).toBe('7');
});

it('rejects an external return draft without an owner token', () => {
  mockIsDesktop = true;
  mockAccountId = 'external--wc--loan-test--0';
  mockDraftOwner = { accountId: mockAccountId };
  mockExternalOwnerToken = 'owner-a';
  render(<EarnLoanRouter />);
  expect(screen.getByTestId('earn-loan-draft-back')).toBeTruthy();
  expect(screen.queryByTestId('earn-loan-collateral-input')).toBeNull();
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
  mockIsDesktop = true;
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
  mockIsDesktop = true;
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

it('enables a selected desktop market on the render that restores its reserves', () => {
  mockIsDesktop = true;
  mockReservesUnavailable = true;
  const view = render(<EarnLoanRouter />);
  const submit = screen.getByTestId('submit') as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  mockReservesUnavailable = false;
  view.rerender(<EarnLoanRouter />);
  expect(submit.disabled).toBe(false);
});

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
    mockIsDesktop = true;
    render(<EarnLoanRouter />);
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
    expect(screen.getByTestId('earn-loan-done')).toBeTruthy();
    const view = render(<>{mockHeaderTitle?.()}</>);
    expect(view.container.textContent).toBe(title);
  },
);

it('hides an already completed receipt until its owner is verified again', () => {
  const view = render(<EarnLoanRouter />);
  const props = mockRunParams.mock.lastCall?.[0] as {
    onDone: (done: unknown) => void;
  };
  act(() =>
    props.onDone({
      plan: {
        route: mockRoute,
        networkAccountId: 'account',
        accountAddress: '0xowner',
        collateralAmount: '10',
        borrowAmount: '2',
      },
      supplied: true,
    }),
  );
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

it('shows the cross-chain loan action as unavailable until the payer changes', () => {
  mockIsDesktop = true;
  mockRun.fundedSupplyAmount = undefined;
  mockPayWith.isSwapping = true;
  mockPayWith.isBridging = true;
  const view = render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '10' },
  });
  const submit = screen.getByTestId<HTMLButtonElement>('submit');
  expect(submit.textContent).toBe('global.not_available');
  expect(submit.disabled).toBe(true);
  fireEvent.click(submit);
  expect(mockSwap).not.toHaveBeenCalled();
  expect(mockStart).not.toHaveBeenCalled();
  mockPayWith.isBridging = false;
  view.rerender(<EarnLoanRouter />);
  expect(submit.textContent).toBe('Swap Supply Borrow');
  expect(submit.disabled).toBe(false);
});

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
  view.rerender(<EarnLoanRouter />);
  expect(input.value).toBe('10');
  expect(input.disabled).toBe(true);
  expect(mockStart).toHaveBeenCalledTimes(1);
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
  expect(screen.getByTestId('loan-refresh-positions').textContent).toBe(
    'global.refresh',
  );
  mockHasFailedRoutes = true;
  view.rerender(<EarnLoanRouter />);
  expect(screen.getByTestId('loan-refresh-positions').textContent).toBe(
    'global.failed · global.refresh',
  );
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

it('refreshes the exact WETH balance before opening Max and supply again', async () => {
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  mockPayWith.wrappedFundingToken = {
    ...mockRoute.collateral,
    address: wethAddress,
    reserveAddress: wethAddress,
    symbol: 'WETH',
    name: 'Wrapped Ether',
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

  const refresh = screen.getByTestId('loan-refresh-positions');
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
  expect((screen.getByTestId('submit') as HTMLButtonElement).disabled).toBe(
    true,
  );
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
  expect((screen.getByTestId('submit') as HTMLButtonElement).disabled).toBe(
    true,
  );
  fireEvent.click(max);
  expect(collateral.value).toBe('0');
});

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
  fireEvent.click(screen.getByTestId('loan-refresh-positions'));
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
  fireEvent.click(screen.getByTestId('loan-refresh-positions'));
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

it('offers collateral funding only for the current direct payer and amount', () => {
  mockIsDesktop = true;
  mockRun.fundedSupplyAmount = undefined;
  mockFacts.walletBalance = '0.1';
  const view = render(<EarnLoanRouter />);
  fireEvent.change(screen.getByTestId('earn-loan-collateral-input'), {
    target: { value: '1' },
  });
  expect(screen.getByTestId('loan-add-funds').textContent).toBe(
    'account|evm--1|ETH|0.9',
  );
  mockFactsCurrent = false;
  view.rerender(<EarnLoanRouter />);
  expect(screen.queryByTestId('loan-add-funds')).toBeNull();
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
