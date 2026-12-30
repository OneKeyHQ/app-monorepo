/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import type { IProtocolSummary } from '@onekeyhq/shared/types/defi';
import type { IEarnRewardsPortfolioResponse } from '@onekeyhq/shared/types/staking';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import { EarnNavigation } from '../../../earnUtils';

import {
  EARN_PORTFOLIO_POSITIONS_FIXTURE,
  position,
  token,
} from './earnPositionModel.fixtures';
import { MyPortfolioPage } from './MyPortfolioPage';
import { useEarnPortfolioPositions } from './useEarnPortfolioPositions';
import { resetSentDepositsForTest } from './useSentDepositCards';

import type { IEarnPositionView } from './earnPositionModel';
import type { IStakePendingTx } from '../../../hooks/useStakingPendingTxs';

const mockRedeemOpening = jest.fn();
const mockNavigation = { pushModal: jest.fn() };
const mockNoTxs: IStakePendingTx[] = [];
let mockPendingTxs: IStakePendingTx[] = mockNoTxs;
// PHONE-BUILD-PLAN §4.6: the phases as dev settings set them, each one
// named, so the tests don't follow the release's defaults
let mockPortfolioPhaseOn = false;
let mockLedgerTotals: IEarnRewardsPortfolioResponse['totals'] | undefined;
let mockSheetsPhaseOn = false;
const mockGetProtocolDetailsV2 = jest.fn();
const mockGetEarnAccount = jest.fn();

jest.mock('../desktop/EarnPortfolioDesktopHeader', () => ({
  EarnPortfolioDesktopHeader: ({ phone }: { phone?: boolean }) => (
    <div>{phone ? 'phone header' : 'wide header'}</div>
  ),
  EarnPortfolioRewardsTabFigure: () => null,
}));
jest.mock('./PortfolioPhoneTop', () => ({
  PortfolioPhoneShares: ({ protocols }: { protocols: unknown[] }) => (
    <div>shares of {protocols.length}</div>
  ),
  PortfolioPhoneRewardsFigure: () => null,
}));
jest.mock('../../../components/EarnEmptyState', () => ({
  EarnEmptyState: ({ title }: { title: string }) => (
    <div>empty state: {title}</div>
  ),
}));

jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('../../../components/desktopHome/useEarnBorrowMarketList', () => ({
  useEarnBorrowMarketList: () => ({ markets: [], isReady: true }),
}));
jest.mock('../../../components/desktopHome/useEarnDesktopHomeData', () => ({
  useEarnDesktopAccountMarkets: () => ({ entries: [], isLoaded: true }),
}));
jest.mock('./useRepeatedProtocolNetworkNames', () => ({
  useRepeatedProtocolNetworkNames: () => new Map(),
}));
jest.mock('../EarnLendingActions', () => ({
  PortfolioLendingActionsProvider: ({ children }: PropsWithChildren) =>
    children,
}));
jest.mock('../desktop/DeFiAssetsDesktopTab', () => ({
  DeFiAssetsDesktopTab: () => null,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('@onekeyhq/components', () => {
  const Container = ({
    children,
    onPress,
  }: PropsWithChildren<{ onPress?: () => void }>) =>
    onPress ? (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ) : (
      <>{children}</>
    );
  return {
    ...jest.requireActual<typeof import('@onekeyhq/components')>(
      '@onekeyhq/components',
    ),
    Page: Object.assign(Container, { Header: () => null, Body: Container }),
    ScrollView: Container,
    Stack: Container,
    XStack: Container,
    YStack: Container,
    SizableText: Container,
    View: Container,
    // A group's fold: what it draws is the fold's own (EarnFormFold)
    HeightTransition: Container,
    Badge: Object.assign(Container, { Text: Container }),
    Empty: ({ title }: { title: string }) => <div>empty: {title}</div>,
    Icon: () => null,
    RefreshControl: () => null,
    Spinner: () => <div>loading</div>,
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { indexedAccount: { id: 'hd-1' } },
  }),
  useSelectedAccount: () => ({ selectedAccount: { indexedAccountId: 'hd-1' } }),
}));
jest.mock('../../../earnUtils', () => ({
  EarnNavigation: { pushToEarnProtocolDetails: jest.fn() },
}));
jest.mock('./useEarnPortfolioPositions', () => ({
  useEarnPortfolioPositions: jest.fn(),
}));
jest.mock('./useRewardsPortfolio', () => ({
  useRewardsPortfolio: () => ({ totals: mockLedgerTotals }),
}));
jest.mock('../../../hooks/useEarnServerOrderRefresh', () => ({
  useEarnServerOrderRefresh: jest.fn(),
}));
jest.mock('../../../hooks/useStakingPendingTxs', () => ({
  // The Earn instance passes a filter; the lending one reads its own tags
  useStakingPendingTxsByInfo: ({
    filter,
  }: {
    filter?: (tx: IStakePendingTx) => boolean;
  }) => ({
    filteredTxs: filter ? mockPendingTxs.filter(filter) : mockNoTxs,
  }),
}));
jest.mock('../../../hooks/useHeaderHeightCacheKey', () => ({
  useHeaderHeightCacheKey: jest.fn(),
}));
jest.mock('../../../hooks/useNativeStackHeaderHeightEstimate', () => ({
  useNativeStackHeaderHeightEstimate: jest.fn(),
}));
jest.mock('../../../hooks/useSettledHeaderHeight', () => ({
  useSettledHeaderHeight: () => ({ isSettled: true, paddingTop: 0 }),
}));
jest.mock('../../../components/PortfolioTabContent', () => ({
  PortfolioPendingTxsProvider: ({ children }: PropsWithChildren) => children,
}));
jest.mock('../../../components/NetworkFilterPill', () => ({
  NetworkFilterPill: () => null,
}));
jest.mock('../../../components/NetworkFilterControl', () => ({
  NetworkFilterControl: () => null,
}));
jest.mock('./PortfolioTotalsHeader', () => ({
  PortfolioTotalsHeader: ({
    rewardsFiatValue,
  }: {
    rewardsFiatValue?: string;
  }) => <span data-testid="rewards-total">{rewardsFiatValue}</span>,
}));
jest.mock('./UnderlineTabs', () => ({ UnderlineTabs: () => null }));
jest.mock('./RewardsTab', () => ({ RewardsTab: () => null }));
jest.mock('./EarnHoldingSections', () => ({
  // The rows as kind:amount symbol:status, and the holding's Withdraw
  EarnHoldingSections: ({
    position: holding,
    redeem,
  }: {
    position: IEarnPositionView;
    redeem?: { label: string; onPress: () => void | Promise<void> };
  }) => (
    <>
      <span>
        {holding.sections
          .flatMap((section) =>
            section.assets.map(
              (asset) =>
                `${section.kind}:${asset.amount} ${asset.symbol}:${
                  asset.status ?? ''
                }`,
            ),
          )
          .join(',')}
      </span>
      {redeem ? (
        <button
          type="button"
          onClick={() => {
            mockRedeemOpening(redeem.onPress());
          }}
        >
          redeem: {redeem.label}
        </button>
      ) : null}
    </>
  ),
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/DeFi/ProtocolValueCell', () => ({
  ProtocolValueCell: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/DeFi/DeFiPositionHealthFactorRow',
  () => ({ DeFiPositionHealthFactorRow: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingActivityIndicator',
  () => ({ PendingIndicator: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({ EarnText: () => null }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{}],
  useDevSettingsPersistAtom: () => [
    {
      enabled: true,
      settings: {
        earnPhonePhases: {
          portfolio: mockPortfolioPhaseOn,
          sheets: mockSheetsPhaseOn,
        },
      },
    },
  ],
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getProtocolDetailsV2: (...args: unknown[]): unknown =>
        mockGetProtocolDetailsV2(...args),
      getEarnAccount: (...args: unknown[]): unknown =>
        mockGetEarnAccount(...args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/views/Staking/utils/utils', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Staking/utils/utils')
  >('@onekeyhq/kit/src/views/Staking/utils/utils'),
  // What the order picker is handed, built from the detail it reads
  buildEarnProtocolInfo: () => ({ provider: 'everstake' }),
  buildEarnTokenInfo: () => ({ symbol: 'SOL' }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('../../../hooks/usePortfolioEarnings', () => ({
  usePortfolioEarnings: () => ({
    excludedProtocols: [],
    getPosition: () => undefined,
    refresh: async () => {},
  }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/pages/ManagePosition/hooks/useManagePage',
  () => ({ warmManagePageData: async () => undefined }),
);

const emptyDiscovery = {
  hasSettledRead: true,
  hasIncompletePrincipal: false,
  failures: undefined,
  results: {},
  requests: undefined,
  positionAssets: undefined,
};

// The page keeps an account's sent deposits for the runtime (PORT-08)
beforeEach(() => {
  resetSentDepositsForTest();
  mockLedgerTotals = undefined;
});

it('counts only claimable rewards when the ledger total stays the same', () => {
  // The Base fixture has pending KAT. Neither it nor pending ledger rewards count.
  jest.mocked(useEarnPortfolioPositions).mockReturnValue({
    ...emptyDiscovery,
    response: {
      positions: {
        'evm--8453': EARN_PORTFOLIO_POSITIONS_FIXTURE.positions['evm--8453'],
      },
      protocolSummaries: [],
      errors: [],
    },
    hasError: false,
    readOnlyPositions: new Set(),
    isLoading: false,
    refresh: jest.fn(),
  });
  mockLedgerTotals = { claimable: '0', pending: '0.08', rewards: '0.08' };
  const view = render(<MyPortfolioPage />);
  expect(screen.getByTestId('rewards-total').textContent).toBe('0');

  mockLedgerTotals = { claimable: '0.05', pending: '0.03', rewards: '0.08' };
  view.rerender(<MyPortfolioPage />);
  expect(screen.getByTestId('rewards-total').textContent).toBe('0.05');
});

it('opens a matured Pendle holding in its account-scoped portfolio detail tab', () => {
  const networkId = 'evm--1';
  const openDetails = jest.spyOn(EarnNavigation, 'pushToEarnProtocolDetails');
  jest.mocked(useEarnPortfolioPositions).mockReturnValue({
    ...emptyDiscovery,
    response: {
      positions: {
        [networkId]: EARN_PORTFOLIO_POSITIONS_FIXTURE.positions[networkId],
      },
      protocolSummaries:
        EARN_PORTFOLIO_POSITIONS_FIXTURE.protocolSummaries.filter((group) =>
          group.networkIds.includes(networkId),
        ),
      errors: [],
    },
    hasError: false,
    readOnlyPositions: new Set(),
    isLoading: false,
    refresh: jest.fn(),
  });

  render(<MyPortfolioPage />);
  expect(
    screen.queryByRole('button', { name: /PT-USDG-28MAY2026/ }),
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Pendle' }));
  fireEvent.click(screen.getByRole('button', { name: /PT-USDG-28MAY2026/ }));

  expect(openDetails).toHaveBeenCalledWith(mockNavigation, {
    networkId,
    provider: 'pendle',
    symbol: 'USDG',
    vault: '0xusdg',
    fromPortfolio: true,
    scrollToPortfolio: true,
  });
});

it.each([EEarnLabels.Stake, EEarnLabels.Buy])(
  'shows a first deposit sent and not read yet on a Pending card (D174, P406), %s',
  (label) => {
    mockPendingTxs = [
      {
        id: 'tx-1',
        decodedTx: {
          txid: '0xtx-1',
          owner: '0xowner',
          signer: '0xowner',
          actions: [],
          status: EDecodedTxStatus.Pending,
          networkId: 'evm--8453',
          accountId: 'hd-1--evm',
          extraInfo: null,
        },
        stakingInfo: {
          protocol: 'Morpho',
          label,
          tags: ['morpho-usdc'],
          send: {
            amount: '50',
            token: {
              decimals: 6,
              name: 'USD Coin',
              symbol: 'USDC',
              address: '0xusdc',
              isNative: false,
            },
          },
        },
      },
    ];
    jest.mocked(useEarnPortfolioPositions).mockReturnValue({
      ...emptyDiscovery,
      response: { positions: {}, protocolSummaries: [], errors: [] },
      hasError: false,
      readOnlyPositions: new Set(),
      isLoading: false,
      refresh: jest.fn(),
    });
    try {
      render(<MyPortfolioPage />);
      fireEvent.click(screen.getByRole('button', { name: 'Morpho' }));
      expect(screen.getByText('deposited:50 USDC:pending')).toBeTruthy();
    } finally {
      mockPendingTxs = mockNoTxs;
    }
  },
);

it('draws the phone design behind the portfolio phase (P150, P157)', () => {
  jest.mocked(useEarnPortfolioPositions).mockReturnValue({
    ...emptyDiscovery,
    response: { positions: {}, protocolSummaries: [], errors: [] },
    hasError: false,
    readOnlyPositions: new Set(),
    isLoading: false,
    refresh: jest.fn(),
  });
  const earlier = render(<MyPortfolioPage />);
  // Off, the earlier phone layout keeps the page
  expect(screen.queryByText('phone header')).toBeNull();
  expect(screen.getByText('empty: earn_no_assets_deposited')).toBeTruthy();
  expect(screen.queryByText(/^shares of/)).toBeNull();
  earlier.unmount();

  mockPortfolioPhaseOn = true;
  try {
    render(<MyPortfolioPage />);
    expect(screen.getByText('phone header')).toBeTruthy();
    // The bar stays, empty, over the list's own outlines
    expect(screen.getByText('shares of 0')).toBeTruthy();
    expect(
      screen.getByText('empty state: earn_portfolio_no_positions_yet__title'),
    ).toBeTruthy();
    expect(screen.queryByText(/^empty:/)).toBeNull();
  } finally {
    mockPortfolioPhaseOn = false;
  }
});

it('keeps the phone design cards opening in place with the phase on (P151)', () => {
  const networkId = 'evm--1';
  jest.mocked(useEarnPortfolioPositions).mockReturnValue({
    ...emptyDiscovery,
    response: {
      positions: {
        [networkId]: EARN_PORTFOLIO_POSITIONS_FIXTURE.positions[networkId],
      },
      protocolSummaries:
        EARN_PORTFOLIO_POSITIONS_FIXTURE.protocolSummaries.filter((group) =>
          group.networkIds.includes(networkId),
        ),
      errors: [],
    },
    hasError: false,
    readOnlyPositions: new Set(),
    isLoading: false,
    refresh: jest.fn(),
  });
  mockPortfolioPhaseOn = true;
  try {
    render(<MyPortfolioPage />);
    expect(screen.queryByText('shares of 0')).toBeNull();
    expect(screen.getByText(/^shares of [1-9]/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Pendle' }));
    expect(
      screen.getByRole('button', { name: /PT-USDG-28MAY2026/ }),
    ).toBeTruthy();
  } finally {
    mockPortfolioPhaseOn = false;
  }
});

describe("a per-stake provider's Withdraw on the apps (P252)", () => {
  const networkId = 'sol--101';
  const everstakeSol = position({
    networkId,
    chain: 'sol',
    protocol: 'everstake',
    protocolName: 'Everstake',
    category: 'staked',
    groupId: 'everstake:sol--101:SOL',
    name: 'Everstake SOL',
    assets: [token({ symbol: 'SOL', amount: '2', price: 110 })],
    // Its Redeem picks a stake rather than an amount
    earn: { redeem: { disabled: false, byOrder: true } },
  });
  const everstakeSummary: IProtocolSummary = {
    protocol: 'everstake',
    protocolName: 'Everstake',
    totalValue: 220,
    totalDebt: 0,
    totalReward: 0,
    netWorth: 220,
    networkIds: [networkId],
    positionCount: 1,
    positionIndices: [],
    protocolLogo: '',
    protocolUrl: '',
  };
  const isNativeBefore = platformEnv.isNative;
  // The StakingModal screens the page pushed, in order
  const openedScreens = () =>
    mockNavigation.pushModal.mock.calls
      .filter((call) => call[0] === EModalRoutes.StakingModal)
      .map((call) => (call[1] as { screen: EModalStakingRoutes }).screen);

  beforeEach(() => {
    platformEnv.isNative = true;
    mockNavigation.pushModal.mockClear();
    mockGetProtocolDetailsV2.mockReset().mockResolvedValue({ protocol: {} });
    mockGetEarnAccount.mockReset().mockResolvedValue({ accountId: 'sol-1' });
    jest.mocked(useEarnPortfolioPositions).mockReturnValue({
      ...emptyDiscovery,
      response: {
        positions: { [networkId]: [everstakeSol] },
        protocolSummaries: [everstakeSummary],
        errors: [],
      },
      hasError: false,
      readOnlyPositions: new Set(),
      isLoading: false,
      refresh: jest.fn(),
    });
  });
  afterEach(() => {
    platformEnv.isNative = isNativeBefore;
    mockSheetsPhaseOn = false;
  });

  const pressWithdraw = () => {
    render(<MyPortfolioPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Everstake' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'redeem: global.withdraw' }),
    );
  };

  it('opens the withdraw sheet on its stake list once the sheets phase is on', () => {
    mockSheetsPhaseOn = true;
    pressWithdraw();
    expect(mockNavigation.pushModal).toHaveBeenCalledWith(
      EModalRoutes.StakingModal,
      {
        screen: EModalStakingRoutes.ManagePosition,
        params: expect.objectContaining({
          networkId,
          provider: 'everstake',
          symbol: 'SOL',
          tokenImageUri: 'https://logo/SOL.png',
          tab: 'withdraw',
        }),
      },
    );
    // No detail read for an order picker it no longer opens
    expect(mockGetProtocolDetailsV2).not.toHaveBeenCalled();
    expect(openedScreens()).toEqual([EModalStakingRoutes.ManagePosition]);
  });

  it("keeps today's order picker with the phase off", async () => {
    pressWithdraw();
    // RowAction keeps the button busy until the order picker opens.
    expect(mockRedeemOpening).toHaveBeenLastCalledWith(expect.any(Promise));
    await waitFor(() =>
      expect(openedScreens()).toEqual([EModalStakingRoutes.WithdrawOptions]),
    );
    expect(mockGetProtocolDetailsV2).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId,
        provider: 'everstake',
        symbol: 'SOL',
      }),
    );
    expect(mockNavigation.pushModal).toHaveBeenCalledWith(
      EModalRoutes.StakingModal,
      {
        screen: EModalStakingRoutes.WithdrawOptions,
        params: expect.objectContaining({
          accountId: 'sol-1',
          networkId,
          provider: 'everstake',
          symbol: 'SOL',
        }),
      },
    );
  });
});
