/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { buildEarnPortfolioView } from './earnPositionModel';
import { position } from './earnPositionModel.fixtures';
import { MyPortfolioPage } from './MyPortfolioPage';

let mockPositionsError = true;
let mockPositionsLoading = false;
let mockHomeEarnings24h: string | undefined;
let mockLendingError = false;
let mockMarketListError = false;
let mockMarketGeneration = 1;
let mockLendingSettled = true;
let mockLendingRefreshPending = false;
let mockHasPosition = false;
let mockRewardsError = false;
let mockRewardsLoaded = false;
let mockLedgerValue = '0';
let mockProtocolRewards = 0;
let mockRewardGroup = false;
const mockRefreshPositions = jest.fn(async () => {});
const mockBatchRewards = jest.fn(async () => ({ items: [], errors: [] }));
const mockRefreshLending = jest.fn(async () => {});
const mockRetryMarketList = jest.fn(async () => {});
const mockAccountMarketsArgs = jest.fn();
const mockLendingPositionsArgs = jest.fn();
const mockIsMarketGenerationCurrent = jest.fn(() => true);
const mockRefreshRewards = jest.fn(async () => {});
const mockEmpty = { positions: {}, protocolSummaries: [], errors: [] };
let mockPositionsResponse: IEarnPortfolioPositionsResponse = mockEmpty;
const mockEntries: never[] = [];
const mockEarningsArgs = jest.fn();
const mockRefreshTotalEarned = jest.fn(async () => {});
let mockTotalEarned: { value: string } | undefined;
const mockWarmManagePage = jest.fn(async (_params: unknown) => undefined);
const mockGetEarnAccount = jest.fn();
let mockDeFiAssetsTabProps:
  | {
      focusCardRequest?: { cardKeys: string[]; at: number };
      isNetworkFiltered?: boolean;
      onWarmRedeem?: (target: {
        networkId: string;
        provider: string;
        symbol: string;
        vault?: string;
      }) => void;
    }
  | undefined;
let mockHomeNetWorth: string | undefined;
// PHONE-BUILD-PLAN §4.6: off as this release ships, on as dev settings set it
let mockPortfolioPhaseOn = false;

jest.mock('../../../earnPhoneRollout', () => ({
  useEarnPhonePhase: (phase: string) =>
    phase === 'portfolio' && mockPortfolioPhaseOn,
}));
jest.mock('./PortfolioPhoneTop', () => ({
  PortfolioPhoneRewardsFigure: ({
    value,
    isLoading,
    showInfo,
  }: {
    value: string;
    isLoading: boolean;
    showInfo: boolean;
  }) =>
    isLoading ? null : (
      <div>
        <span>phone rewards figure</span>
        <span>{value}</span>
        {showInfo ? <span>rewards info</span> : null}
      </div>
    ),
  PortfolioPhoneShares: () => null,
}));

jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isNativeIOS: false },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  const Stack = ({
    children,
    onPress,
  }: {
    children?: ReactNode;
    onPress?: () => void;
  }) =>
    onPress ? (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ) : (
      <div>{children}</div>
    );
  return {
    IconButton: ({
      'aria-label': label,
      onPress,
    }: {
      'aria-label': string;
      onPress: () => void;
    }) => (
      <button type="button" onClick={onPress}>
        {label}
      </button>
    ),
    Page: Object.assign(Box, { Header: Box, Body: Box }),
    ScrollView: Box,
    XStack: Box,
    YStack: Box,
    Stack,
    RefreshControl: Box,
    Empty: ({ title }: { title: string }) => <div>empty: {title}</div>,
    Spinner: () => <div>loading</div>,
    SizableText: Box,
    Skeleton: Box,
    Button: ({
      children,
      onPress,
    }: {
      children: ReactNode;
      onPress: () => void;
    }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getEarnAccount: (params: unknown): unknown => mockGetEarnAccount(params),
      getBorrowRewardsBatch: () => mockBatchRewards(),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: 'usd', symbol: '$' }),
}));
jest.mock('@onekeyhq/kit/src/components/DeFi/ProtocolValueCell', () => ({
  ProtocolValueCell: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: false }],
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip',
  () => ({
    EarnTooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
      <>{renderTrigger}</>
    ),
  }),
);
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: { id: 'acc', indexedAccountId: 'idx' },
      indexedAccount: { id: 'idx' },
    },
  }),
  useSelectedAccount: () => ({ selectedAccount: { indexedAccountId: 'idx' } }),
}));
jest.mock('@onekeyhq/kit/src/views/Borrow/hooks/useBorrowMarkets', () => ({
  useBorrowMarkets: () => ({ markets: [], isLoading: false }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/pages/ManagePosition/hooks/useManagePage',
  () => ({
    warmManagePageData: (params: unknown) => mockWarmManagePage(params),
  }),
);
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('../../../hooks/usePortfolioEarnings', () => ({
  usePortfolioEarnings: (args: unknown) => {
    mockEarningsArgs(args);
    return {
      account: mockTotalEarned,
      excludedProtocols: [],
      getPosition: () => undefined,
      refresh: mockRefreshTotalEarned,
    };
  },
}));
jest.mock('../../../components/EarnTotalEarned/EarnAccountTotalEarned', () => ({
  EarnAccountTotalEarnedLine: ({
    totalEarned,
    paused,
  }: {
    totalEarned: { value: string };
    paused?: boolean;
  }) => (
    <span>
      total earned line {totalEarned.value} paused={String(paused)}
    </span>
  ),
}));
jest.mock('@onekeyhq/kit/src/views/Staking/utils/utils', () => ({
  createEarnActionScopeGuard: jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Staking/utils/utils')
  >('@onekeyhq/kit/src/views/Staking/utils/utils').createEarnActionScopeGuard,
  isBorrowTag: () => false,
}));
jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: { getTimeDurationMs: () => 3000 },
}));
jest.mock('../../../components/desktopHome/earnNetWorthStore', () => ({
  getHomeNetWorthAccountKey: () => 'scope',
  useHomeNetWorthFigures: () =>
    mockHomeEarnings24h === undefined && mockHomeNetWorth === undefined
      ? undefined
      : { earnings24h: mockHomeEarnings24h, value: mockHomeNetWorth },
}));
jest.mock('../../../components/desktopHome/useEarnBorrowMarketList', () => ({
  useEarnBorrowMarketList: () => ({
    markets: [],
    isReady: !mockMarketListError,
    hasError: mockMarketListError,
    retry: mockRetryMarketList,
    generation: mockMarketGeneration,
    isGenerationCurrent: mockIsMarketGenerationCurrent,
  }),
}));
jest.mock('../../../components/desktopHome/useEarnDesktopHomeData', () => ({
  useEarnDesktopAccountMarkets: (args: unknown) => {
    mockAccountMarketsArgs(args);
    return {
      entries: mockEntries,
      accountScope: 'scope',
      isLoaded: !mockLendingError,
      hasSettled: mockLendingSettled,
      isRefreshPending: mockLendingRefreshPending,
      hasError: mockLendingError,
      refresh: mockRefreshLending,
    };
  },
}));
jest.mock('../../../components/NetworkFilterPill', () => ({
  NetworkFilterPill: () => null,
}));
jest.mock('../../../components/NetworkFilterControl', () => ({
  NetworkFilterControl: ({
    onSelectionChange,
  }: {
    onSelectionChange: (ids: string[]) => void;
  }) => (
    <button type="button" onClick={() => onSelectionChange(['evm--1'])}>
      network filter
    </button>
  ),
}));
jest.mock('../../../components/PortfolioTabContent', () => ({
  PortfolioPendingTxsProvider: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));
jest.mock('../../../components/desktopHome/earnDesktopPressable', () => ({
  buildKeyboardPressProps: () => ({}),
}));
jest.mock('../../../earnUtils', () => ({ EarnNavigation: {} }));
jest.mock('../../../hooks/useEarnServerOrderRefresh', () => ({
  useEarnServerOrderRefresh: () => {},
}));
jest.mock('../../../hooks/useHeaderHeightCacheKey', () => ({
  useHeaderHeightCacheKey: () => '',
}));
jest.mock('../../../hooks/useNativeStackHeaderHeightEstimate', () => ({
  useNativeStackHeaderHeightEstimate: () => 0,
}));
jest.mock('../../../hooks/useSettledHeaderHeight', () => ({
  useSettledHeaderHeight: () => ({ paddingTop: 0, isSettled: true }),
}));
jest.mock('../../../hooks/useStakingPendingTxs', () => ({
  STAKING_TX_SETTLE_DELAY_MS: 0,
  useStakingPendingTxsByInfo: () => ({ filteredTxs: [] }),
}));
jest.mock('../desktop/EarnPortfolioDesktopHeader', () => ({
  EarnPortfolioDesktopHeader: ({
    phone,
    netWorth,
    earnings24h,
    totalEarned,
    isTotalEarnedPaused,
    partialValueLabel,
    refreshButton,
  }: {
    phone?: boolean;
    netWorth?: string;
    earnings24h?: string;
    totalEarned?: { value: string };
    isTotalEarnedPaused?: boolean;
    partialValueLabel?: string;
    refreshButton?: ReactNode;
  }) => (
    <div>
      {phone ? <span>phone header</span> : null}
      {netWorth === undefined
        ? 'net worth unavailable'
        : `net worth ${netWorth}`}
      {earnings24h !== undefined && (
        <span>estimated earnings {earnings24h}</span>
      )}
      {totalEarned ? (
        <span>
          total earned {totalEarned.value} paused=
          {String(isTotalEarnedPaused)}
        </span>
      ) : null}
      {partialValueLabel && <span>{partialValueLabel}</span>}
      {refreshButton}
    </div>
  ),
  EarnPortfolioRewardsTabFigure: ({
    value,
    isLoading,
    partialValueLabel,
  }: {
    value: string;
    isLoading: boolean;
    partialValueLabel?: string;
  }) =>
    isLoading ? null : (
      <div>
        <span>rewards figure</span>
        <span>{value}</span>
        <span>{partialValueLabel}</span>
      </div>
    ),
}));
jest.mock('../EarnLendingActions', () => ({
  PortfolioLendingActionsProvider: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));
jest.mock('./DeFiAssetsTab', () => ({
  DeFiAssetsTab: (props: typeof mockDeFiAssetsTabProps) => {
    mockDeFiAssetsTabProps = props;
    return null;
  },
}));
jest.mock('./earnLendingPositions', () => ({
  ...jest.requireActual<typeof import('./earnLendingPositions')>(
    './earnLendingPositions',
  ),
  withLendingMarketPositions: (args: { response: unknown }) => {
    mockLendingPositionsArgs(args);
    return args.response;
  },
  lendingPendingAccountTargets: () => [],
  isLendingPendingHistoryAvailable: () => true,
}));
jest.mock('./earnPositionModel', () => ({
  buildEarnPortfolioView: jest.fn(() => ({
    totalValue: mockHasPosition ? 1 : 0,
    principalValue: {
      value: mockHasPosition ? 1 : 0,
      hasAvailableValue: mockHasPosition,
      hasUnavailableValue: false,
    },
    protocols: mockHasPosition
      ? [
          {
            key: 'aave',
            name: 'Aave',
            protocol: 'aave',
            networkId: 'evm--1',
            value: {
              value: 1,
              hasAvailableValue: true,
              hasUnavailableValue: false,
            },
            positions: [],
          },
        ]
      : [],
  })),
  countEarnPositionsByNetwork: () => (mockHasPosition ? { 'evm--1': 1 } : {}),
  filterEarnProtocolsByNetworks: (protocols: unknown) => protocols,
  buildEarnClaimableRewardGroups: () => [],
  buildEarnPendingRewardGroups: () => [],
  sumEarnClaimableRewards: () => mockProtocolRewards,
}));
jest.mock('./myPortfolio.utils', () => ({
  prioritizeAtRiskPositions: jest.requireActual<
    typeof import('./myPortfolio.utils')
  >('./myPortfolio.utils').prioritizeAtRiskPositions,
  failedLendingMarketKeys: () => new Set(),
  isFailedLendingMarketPosition: () => false,
  markFailedLendingCards: (protocols: unknown) => protocols,
  positionPendingTag: () => 'pending-tag',
  findLendingMarketCardKey: () => undefined,
  sumRewardsHeaderFiat: ({
    ledgerRewardsFiatValue,
    positionRewardsValue,
  }: {
    ledgerRewardsFiatValue?: string;
    positionRewardsValue: number;
  }) => String(Number(ledgerRewardsFiatValue ?? 0) + positionRewardsValue),
  mergeRewardGroups: () =>
    mockRewardGroup
      ? [
          {
            key: 'reward',
            name: 'Available reward',
            provider: 'morpho',
            networkId: 'evm--1',
            value: { value: 1, hasAvailableValue: true },
            positionRows: [],
            ledgerItems: [],
          },
        ]
      : [],
  buildClaimSourceCandidates: () => [],
  buildNetworkInfoMap: () => new Map(),
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline',
  () => ({
    DottedUnderlineText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
  }),
);
jest.mock('./ClaimableRewardRow', () => ({
  rewardTableColumns: () => [],
  RewardTableHeader: () => null,
}));
jest.mock('./LedgerRewardCard', () => ({ ledgerRewardTableColumns: () => [] }));
jest.mock('./RewardsLedgerList', () => ({
  RewardsLedgerList: () => <div>ledger rows</div>,
}));
jest.mock('./UnderlineTabs', () => ({
  UnderlineTabs: ({
    tabs,
  }: {
    tabs: { key: string; figure?: ReactNode }[];
  }) => (
    <div>
      {tabs.map((tab) => (
        <span key={tab.key}>{tab.figure}</span>
      ))}
    </div>
  ),
}));
jest.mock('./useEarnPortfolioPositions', () => ({
  useEarnPortfolioPositions: () => ({
    response: mockPositionsResponse,
    readOnlyPositions: new Set(),
    isLoading: mockPositionsLoading,
    hasError: mockPositionsError,
    refresh: mockRefreshPositions,
  }),
}));
jest.mock('./useRewardsPortfolio', () => ({
  useRewardsPortfolio: ({ stage }: { stage: string }) => ({
    rewards: mockRewardsLoaded
      ? {
          stage,
          asOf: 1,
          totals: {
            claimable: mockLedgerValue,
            pending: '0',
            rewards: mockLedgerValue,
          },
          groups: [],
        }
      : undefined,
    // The wallet's totals: the page reads them here, whatever the stage
    totals: mockRewardsLoaded
      ? { claimable: mockLedgerValue, pending: '0', rewards: mockLedgerValue }
      : undefined,
    isLoading: false,
    isWaitingForFirstRead: false,
    hasError: mockRewardsError,
    isLoadingMore: false,
    hasMore: false,
    loadMore: jest.fn(),
    refresh: mockRefreshRewards,
  }),
}));
jest.mock('./GroupRow', () => ({
  GroupRow: ({ name, children }: { name: string; children?: ReactNode }) => (
    <div>
      {name}
      {children}
    </div>
  ),
  useGroupExpansion: () => ({
    isExpanded: () => true,
    open: () => undefined,
    toggle: () => undefined,
  }),
}));
jest.mock('./useRepeatedProtocolNetworkNames', () => ({
  useRepeatedProtocolNetworkNames: () => new Map(),
}));
jest.mock('../useCardFocus', () => ({
  useCardFocus: () => ({
    flashKeys: new Set(),
    registerAnchor: () => undefined,
    scrollToCards: () => undefined,
    flashCards: () => undefined,
  }),
  useFocusRequestOnce: () => undefined,
}));
jest.mock('../desktop/EarnPortfolioOverview', () => ({
  EarnPortfolioOverview: () => <div>total overview</div>,
}));
jest.mock('../desktop/EarnPositionDesktopBlock', () => ({
  EarnPositionDesktopBlock: () => null,
}));

beforeEach(() => {
  mockPositionsResponse = mockEmpty;
  mockHomeEarnings24h = undefined;
  mockHomeNetWorth = undefined;
  mockPortfolioPhaseOn = false;
  platformEnv.isNative = false;
  platformEnv.isDesktop = false;
  mockPositionsError = true;
  mockPositionsLoading = false;
  mockLendingError = false;
  mockMarketListError = false;
  mockMarketGeneration = 1;
  mockLendingSettled = true;
  mockLendingRefreshPending = false;
  mockHasPosition = false;
  mockRewardsError = false;
  mockRewardsLoaded = false;
  mockLedgerValue = '0';
  mockProtocolRewards = 0;
  mockRewardGroup = false;
  mockRefreshPositions.mockClear();
  mockBatchRewards.mockClear();
  mockRefreshLending.mockClear();
  mockRetryMarketList.mockClear();
  mockAccountMarketsArgs.mockClear();
  mockLendingPositionsArgs.mockClear();
  mockRefreshRewards.mockClear();
  mockEarningsArgs.mockClear();
  mockRefreshTotalEarned.mockClear();
  mockTotalEarned = undefined;
  mockWarmManagePage.mockClear();
  mockGetEarnAccount.mockClear();
  mockDeFiAssetsTabProps = undefined;
});

it('shows current portfolio daily earnings on a direct desktop entry without a home snapshot', () => {
  mockPositionsError = false;
  mockHasPosition = true;
  const investment = position({
    networkId: 'evm--1',
    chain: 'evm',
    protocol: 'etherfi',
    protocolName: 'ether.fi',
    category: 'yield',
    groupId: 'vault',
    name: 'liquidUSD',
    earn: { symbol: 'liquidUSD' },
  });
  investment.earn.investment.earnings24hFiatValue = '0.004';
  mockPositionsResponse = {
    ...mockEmpty,
    positions: {
      'evm--1': [investment, { ...investment, groupId: 'withdrawal' }],
    },
  };
  const page = render(<MyPortfolioPage tableLayout />);
  expect(screen.getByText('estimated earnings 0.004')).toBeTruthy();
  mockPositionsError = true;
  page.rerender(<MyPortfolioPage tableLayout />);
  expect(screen.queryByText('estimated earnings 0.004')).toBeNull();
  mockHomeEarnings24h = '0.002';
  page.rerender(<MyPortfolioPage tableLayout />);
  expect(screen.getByText('estimated earnings 0.002')).toBeTruthy();
  mockPositionsError = false;
  page.rerender(<MyPortfolioPage tableLayout />);
  expect(screen.getByText('estimated earnings 0.004')).toBeTruthy();
});

it('keeps the desktop estimate and refresh when a different vault fails inside a successful response', async () => {
  mockPositionsError = false;
  mockHasPosition = true;
  const live = position({
    networkId: 'evm--1',
    chain: 'evm',
    protocol: 'etherfi',
    protocolName: 'ether.fi',
    category: 'yield',
    groupId: 'vault',
    name: 'liquidUSD',
    earn: { symbol: 'liquidUSD' },
  });
  live.earn.investment.earnings24hFiatValue = '0.004';
  mockPositionsResponse = {
    ...mockEmpty,
    positions: { 'evm--1': [live] },
    errors: [{ symbol: 'USDe', vault: '0x9d39', errorCode: 'INTERNAL_ERROR' }],
  };
  mockBatchRewards.mockRejectedValueOnce(new Error('unavailable'));
  render(<MyPortfolioPage tableLayout desktopReads />);
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.queryByText('referral_perks_load_failed__msg')).toBeNull();
  expect(screen.getByText('estimated earnings 0.004')).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByText('global.refresh'));
  });
  expect(mockBatchRewards).toHaveBeenCalledTimes(2);
  expect(mockRefreshPositions).toHaveBeenCalledWith(undefined);
});

it('sends completed positions to the wide table before the final channel settles and batches rewards once', async () => {
  mockPositionsError = false;
  mockPositionsLoading = true;
  mockPositionsResponse = {
    ...mockEmpty,
    positions: {
      'evm--1': [
        position({
          networkId: 'evm--1',
          chain: 'evm',
          protocol: 'morpho',
          protocolName: 'Morpho',
          category: 'yield',
          groupId: 'vault',
          name: 'USDC',
        }),
      ],
    },
  };
  const page = render(<MyPortfolioPage tableLayout desktopReads />);
  await act(async () => {
    await Promise.resolve();
  });
  expect(buildEarnPortfolioView).toHaveBeenLastCalledWith(
    expect.objectContaining({ response: mockPositionsResponse }),
  );
  mockPositionsLoading = false;
  page.rerender(<MyPortfolioPage tableLayout desktopReads />);
  expect(mockBatchRewards).toHaveBeenCalledTimes(1);
});

it('hides the empty desktop filter and keeps the selected network recoverable', () => {
  mockPositionsError = false;
  mockPositionsLoading = true;
  const view = render(<MyPortfolioPage tableLayout />);
  expect(screen.queryByText('network filter')).toBeNull();
  mockPositionsLoading = false;
  view.rerender(<MyPortfolioPage tableLayout />);
  expect(screen.queryByText('network filter')).toBeNull();
  mockHasPosition = true;
  view.rerender(<MyPortfolioPage tableLayout />);
  fireEvent.click(screen.getByText('network filter'));
  mockHasPosition = false;
  mockPositionsLoading = true;
  view.rerender(<MyPortfolioPage tableLayout />);
  expect(screen.getByText('network filter')).toBeTruthy();
  view.unmount();

  mockHasPosition = true;
  const cached = render(<MyPortfolioPage tableLayout />);
  expect(screen.getByText('network filter')).toBeTruthy();
  cached.unmount();
  mockHasPosition = false;
  // Every non-native platform hides it; native keeps it
  const web = render(<MyPortfolioPage tableLayout />);
  expect(screen.queryByText('network filter')).toBeNull();
  web.unmount();
  platformEnv.isNative = true;
  render(<MyPortfolioPage tableLayout />);
  expect(screen.getByText('network filter')).toBeTruthy();
});

it.each([
  { platform: 'web', isNative: false, tableLayout: true },
  { platform: 'native', isNative: true, tableLayout: true },
  { platform: 'native', isNative: true, tableLayout: false },
])(
  'shows the positions failure state on $platform, table=$tableLayout',
  ({ isNative, tableLayout }) => {
    platformEnv.isNative = isNative;
    render(<MyPortfolioPage tableLayout={tableLayout} />);
    expect(screen.getByText('referral_perks_load_failed__msg')).toBeTruthy();
    expect(screen.queryByText(/empty:/)).toBeNull();
    fireEvent.click(screen.getByText('global.retry'));
    expect(mockRefreshPositions).toHaveBeenCalledWith({ failedOnly: true });
  },
);

it('clears the selected network from the desktop empty state', () => {
  mockPositionsError = false;
  mockHasPosition = true;
  const view = render(<MyPortfolioPage tableLayout />);
  fireEvent.click(screen.getByText('network filter'));
  mockHasPosition = false;
  view.rerender(<MyPortfolioPage tableLayout />);
  expect(screen.queryByText(/empty:/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'global.clear' }));
  expect(
    screen.getByText('earn_portfolio_no_positions_yet__title'),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'global.clear' })).toBeNull();
});

it('shows a retry instead of a false empty portfolio and retries only the failed source', () => {
  const { rerender } = render(<MyPortfolioPage tableLayout />);
  expect(screen.getByText('referral_perks_load_failed__msg')).toBeTruthy();
  expect(screen.queryByText(/empty:/)).toBeNull();
  expect(
    screen.queryByText('earn_portfolio_no_positions_yet__title'),
  ).toBeNull();
  expect(screen.getByText('net worth unavailable')).toBeTruthy();
  expect(screen.queryByText('rewards figure')).toBeNull();
  fireEvent.click(screen.getByText('global.retry'));
  expect(mockRefreshPositions).toHaveBeenCalledTimes(1);
  expect(mockRefreshLending).not.toHaveBeenCalled();
  expect(mockRefreshRewards).not.toHaveBeenCalled();
  mockPositionsError = false;
  rerender(<MyPortfolioPage tableLayout />);
  expect(
    screen.getByText('earn_portfolio_no_positions_yet__title'),
  ).toBeTruthy();
  expect(screen.queryByText('referral_perks_load_failed__msg')).toBeNull();
});

// QA 041: one source failing while the others still loaded, or the flag the
// last visit left, read "Failed, Retry" over the spinner, and the page
// righted itself seconds later with nothing retried
it('says nothing has failed while the first load is still on its way, and says it once the load has settled', () => {
  mockPositionsLoading = true;
  const { rerender } = render(<MyPortfolioPage tableLayout />);
  expect(screen.queryByText('referral_perks_load_failed__msg')).toBeNull();
  expect(screen.queryByText('net worth unavailable')).toBeNull();
  mockPositionsLoading = false;
  rerender(<MyPortfolioPage tableLayout />);
  expect(screen.getByText('referral_perks_load_failed__msg')).toBeTruthy();
  expect(screen.getByText('net worth unavailable')).toBeTruthy();
});

it('retries a failed market list instead of reporting an empty portfolio', () => {
  mockPositionsError = false;
  mockMarketListError = true;
  render(<MyPortfolioPage tableLayout />);
  expect(screen.queryByText(/empty:/)).toBeNull();
  fireEvent.click(screen.getByText('global.retry'));
  expect(mockRetryMarketList).toHaveBeenCalledTimes(1);
  expect(mockRefreshLending).not.toHaveBeenCalled();
});

it('passes the current market generation and guard to the account reader', () => {
  mockPositionsError = false;
  mockMarketGeneration = 7;
  render(<MyPortfolioPage tableLayout />);
  expect(mockAccountMarketsArgs).toHaveBeenLastCalledWith(
    expect.objectContaining({
      listGeneration: 7,
      isListGenerationCurrent: mockIsMarketGenerationCurrent,
    }),
  );
});

// OK-69316
it("offers Supply on the lending rows in the desktop app alone, once the page's own read is in", () => {
  mockPositionsError = false;
  const page = render(<MyPortfolioPage tableLayout />);
  const lastSupply = () =>
    (
      mockLendingPositionsArgs.mock.lastCall?.[0] as {
        supply?: { isCurrent: boolean };
      }
    ).supply;
  expect(lastSupply()).toBeUndefined();
  page.unmount();

  platformEnv.isDesktop = true;
  mockLendingSettled = false;
  const desktop = render(<MyPortfolioPage tableLayout />);
  expect(lastSupply()).toEqual({ isCurrent: false });
  mockLendingSettled = true;
  desktop.rerender(<MyPortfolioPage tableLayout />);
  expect(lastSupply()).toEqual({ isCurrent: true });

  // Closing a lending window refreshes the same account and markets.
  mockLendingRefreshPending = true;
  desktop.rerender(<MyPortfolioPage tableLayout />);
  expect(lastSupply()).toEqual({ isCurrent: false });
  mockLendingRefreshPending = false;
  desktop.rerender(<MyPortfolioPage tableLayout />);
  expect(lastSupply()).toEqual({ isCurrent: true });
});

it('keeps successful cards and shares a pending retry of both failed sources', async () => {
  const pending = Promise.withResolvers<void>();
  mockRefreshPositions.mockReturnValueOnce(pending.promise);
  mockHasPosition = true;
  mockLendingError = true;
  render(<MyPortfolioPage tableLayout />);
  expect(screen.getByText('Aave')).toBeTruthy();
  expect(screen.queryByText('referral_perks_load_failed__msg')).toBeNull();
  expect(screen.queryByText('global.retry')).toBeNull();
  expect(screen.queryByText('total overview')).toBeNull();
  expect(screen.getByText('net worth 1')).toBeTruthy();
  expect(screen.queryByText('subsidy_records_partial__msg')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'global.refresh' }));
  expect(mockRefreshPositions).toHaveBeenCalledTimes(1);
  expect(mockRefreshPositions).toHaveBeenCalledWith({ failedOnly: true });
  expect(mockRefreshLending).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'global.refresh' }));
  expect(mockRefreshPositions).toHaveBeenCalledTimes(1);
  expect(mockRefreshLending).toHaveBeenCalledTimes(1);
  await act(async () => {
    pending.resolve();
    await pending.promise;
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'global.refresh' }));
  });
  expect(mockRefreshPositions).toHaveBeenCalledTimes(2);
  expect(mockRefreshLending).toHaveBeenCalledTimes(2);
});

it('keeps partial positions recoverable beside the total on narrow desktop', async () => {
  mockHasPosition = true;
  render(<MyPortfolioPage tableLayout={false} />);
  expect(screen.queryByText('referral_perks_load_failed__msg')).toBeNull();
  expect(screen.queryByText('global.retry')).toBeNull();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'global.refresh' }));
  });
  expect(mockRefreshPositions).toHaveBeenCalledWith({ failedOnly: true });
  expect(mockRefreshLending).not.toHaveBeenCalled();
  expect(mockRefreshRewards).not.toHaveBeenCalled();
});

it('keeps available rewards during a ledger failure and switches stage after retry', () => {
  mockPositionsError = false;
  mockRewardsError = true;
  mockRewardGroup = true;
  const tabRequest = { tab: 'rewards' as const, at: 1 };
  const { rerender } = render(
    <MyPortfolioPage tableLayout tabRequest={tabRequest} />,
  );
  expect(screen.getByText('Available reward')).toBeTruthy();
  expect(screen.getByText('referral_perks_load_failed__msg')).toBeTruthy();
  expect(screen.queryByText('rewards figure')).toBeNull();
  expect(screen.queryByText(/empty:/)).toBeNull();
  fireEvent.click(screen.getByText('global.retry'));
  expect(mockRefreshRewards).toHaveBeenCalledTimes(1);
  mockRewardsError = false;
  mockRewardsLoaded = true;
  rerender(<MyPortfolioPage tableLayout tabRequest={tabRequest} />);
  expect(screen.queryByText('referral_perks_load_failed__msg')).toBeNull();
  expect(screen.getByText('rewards figure')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'global.pending' }));
  expect(screen.getByText('Available reward')).toBeTruthy();
});

it('shows the ledger failure and its retry on native', () => {
  platformEnv.isNative = true;
  mockPositionsError = false;
  mockRewardsError = true;
  render(
    <MyPortfolioPage
      tableLayout={false}
      tabRequest={{ tab: 'rewards' as const, at: 1 }}
    />,
  );
  expect(screen.getByText('referral_perks_load_failed__msg')).toBeTruthy();
  expect(screen.queryByText(/empty:/)).toBeNull();
  fireEvent.click(screen.getByText('global.retry'));
  expect(mockRefreshRewards).toHaveBeenCalledTimes(1);
});

it.each([
  { platform: 'native', isNative: true },
  { platform: 'narrow web', isNative: false },
])(
  'keeps the phone header rewards skeleton while reading and shows a dash once a read fails, on $platform',
  ({ isNative }) => {
    const rewardsSkeleton = 'earn-my-portfolio-rewards-skeleton';
    platformEnv.isNative = isNative;
    mockPositionsError = false;
    mockPositionsLoading = true;
    const { rerender } = render(<MyPortfolioPage tableLayout={false} />);
    expect(screen.getByTestId(rewardsSkeleton)).toBeTruthy();
    // Nothing stands in for the unread figure: no false 0, no dash
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.queryByText('—')).toBeNull();
    mockPositionsLoading = false;
    mockRewardsError = true;
    rerender(<MyPortfolioPage tableLayout={false} />);
    expect(screen.queryByTestId(rewardsSkeleton)).toBeNull();
    expect(screen.getByText('—')).toBeTruthy();
    mockRewardsError = false;
    mockRewardsLoaded = true;
    mockLedgerValue = '4';
    rerender(<MyPortfolioPage tableLayout={false} />);
    expect(screen.queryByTestId(rewardsSkeleton)).toBeNull();
    expect(screen.queryByText('—')).toBeNull();
    expect(screen.getByText('4')).toBeTruthy();
  },
);

it.each([true, false])(
  'shows only successful source rewards when the other total cannot be read, table=%s',
  (tableLayout) => {
    mockRewardsLoaded = true;
    mockLedgerValue = '7';
    const { rerender } = render(<MyPortfolioPage tableLayout={tableLayout} />);
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.queryByText('subsidy_records_partial__msg')).toBeNull();
    mockPositionsError = false;
    mockRewardsError = true;
    mockProtocolRewards = 3;
    rerender(<MyPortfolioPage tableLayout={tableLayout} />);
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.queryByText('7')).toBeNull();
    mockRewardsError = false;
    rerender(<MyPortfolioPage tableLayout={tableLayout} />);
    expect(screen.getByText('10')).toBeTruthy();
    expect(screen.queryByText('subsidy_records_partial__msg')).toBeNull();
  },
);

it.each([true, false])(
  'reads Total earned for the networks the page is filtered to and shows it once every position is counted, table=%s',
  (tableLayout) => {
    mockPositionsError = false;
    mockHasPosition = true;
    mockPortfolioPhaseOn = !tableLayout;
    const view = render(<MyPortfolioPage tableLayout={tableLayout} />);
    expect(screen.queryByText(/^total earned/)).toBeNull();
    expect(mockEarningsArgs).toHaveBeenLastCalledWith({
      accountId: 'acc',
      networkId: getNetworkIdsMap().onekeyall,
      indexedAccountId: 'idx',
      networkIds: [],
      // The figures are cached per account, never shared with another
      accountScope: expect.any(String),
      enabled: true,
    });
    if (tableLayout) {
      fireEvent.click(screen.getByText('network filter'));
      expect(mockEarningsArgs).toHaveBeenLastCalledWith(
        expect.objectContaining({ networkIds: ['evm--1'] }),
      );
    }
    mockTotalEarned = { value: '12.5' };
    view.rerender(<MyPortfolioPage tableLayout={tableLayout} />);
    expect(screen.getByText('total earned 12.5 paused=false')).toBeTruthy();
  },
);

it('asks for Total earned again with the page refresh', async () => {
  mockPositionsError = false;
  mockHasPosition = true;
  render(<MyPortfolioPage tableLayout />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'global.refresh' }));
  });
  expect(mockRefreshPositions).toHaveBeenCalledTimes(1);
  expect(mockRefreshTotalEarned).toHaveBeenCalledTimes(1);
});

it('reads ahead the manage page a Withdraw opens, once per holding, and reads no account itself (WD-19)', () => {
  mockPositionsError = false;
  mockHasPosition = true;
  render(<MyPortfolioPage tableLayout={false} />);
  const target = {
    networkId: 'evm--1',
    provider: 'morpho',
    symbol: 'USDC',
    vault: '0xvault',
  };
  mockDeFiAssetsTabProps?.onWarmRedeem?.(target);
  mockDeFiAssetsTabProps?.onWarmRedeem?.(target);
  expect(mockWarmManagePage).toHaveBeenCalledTimes(1);
  expect(mockWarmManagePage).toHaveBeenCalledWith({
    accountId: '',
    indexedAccountId: 'idx',
    networkId: 'evm--1',
    symbol: 'USDC',
    provider: 'morpho',
    vault: '0xvault',
  });
  mockDeFiAssetsTabProps?.onWarmRedeem?.({ ...target, vault: '0xother' });
  expect(mockWarmManagePage).toHaveBeenCalledTimes(2);
  expect(mockGetEarnAccount).not.toHaveBeenCalled();
});

it('reads the lending markets on native only once the portfolio phase is on (§2.2)', () => {
  platformEnv.isNative = true;
  mockPositionsError = false;
  const view = render(<MyPortfolioPage tableLayout={false} />);
  // The apps' earlier layout keeps the positions API's list
  expect(mockAccountMarketsArgs).toHaveBeenLastCalledWith(
    expect.objectContaining({ isActive: false, isListReady: true }),
  );
  view.unmount();
  mockPortfolioPhaseOn = true;
  render(<MyPortfolioPage tableLayout={false} />);
  expect(mockAccountMarketsArgs).toHaveBeenLastCalledWith(
    expect.objectContaining({ isActive: true }),
  );
});

it.each([
  { platform: 'native', isNative: true },
  { platform: 'narrow web', isNative: false },
])(
  'draws the phone design top behind the portfolio phase on $platform (P150, P159)',
  ({ isNative }) => {
    platformEnv.isNative = isNative;
    mockPositionsError = false;
    mockHasPosition = true;
    mockRewardsLoaded = true;
    mockLedgerValue = '4';
    const earlier = render(<MyPortfolioPage tableLayout={false} />);
    // Off, the earlier phone header keeps the page
    expect(screen.queryByText('phone header')).toBeNull();
    expect(screen.queryByText('phone rewards figure')).toBeNull();
    earlier.unmount();

    mockPortfolioPhaseOn = true;
    render(<MyPortfolioPage tableLayout={false} />);
    expect(screen.getByText('phone header')).toBeTruthy();
    expect(screen.getByText('net worth 1')).toBeTruthy();
    // Rewards states its figure in its tab; its note only on its own tab
    expect(screen.getByText('phone rewards figure')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.queryByText('rewards info')).toBeNull();
    // The apps refresh with a pull; elsewhere the button stays (12-06 Q8)
    expect(
      screen.queryByRole('button', { name: 'global.refresh' }) !== null,
    ).toBe(!isNative);
  },
);

it('states the home figures and the positions earnings on native with the phase on (§2.2)', () => {
  platformEnv.isNative = true;
  mockPortfolioPhaseOn = true;
  mockPositionsError = false;
  mockHasPosition = true;
  mockHomeNetWorth = '5';
  mockHomeEarnings24h = '0.002';
  const investment = position({
    networkId: 'evm--1',
    chain: 'evm',
    protocol: 'etherfi',
    protocolName: 'ether.fi',
    category: 'yield',
    groupId: 'vault',
    name: 'liquidUSD',
    earn: { symbol: 'liquidUSD' },
  });
  investment.earn.investment.earnings24hFiatValue = '0.004';
  mockPositionsResponse = {
    ...mockEmpty,
    positions: { 'evm--1': [investment] },
  };
  render(<MyPortfolioPage tableLayout={false} />);
  // The same Net Worth as the home's, the day's earnings from the positions
  expect(screen.getByText('net worth 5')).toBeTruthy();
  expect(screen.getByText('estimated earnings 0.004')).toBeTruthy();
});

it('opens the cards a focus request names on native only with the phase on', () => {
  platformEnv.isNative = true;
  mockPositionsError = false;
  mockHasPosition = true;
  const focusRequest = { protocols: ['aave'], at: 3 };
  const earlier = render(
    <MyPortfolioPage tableLayout={false} focusRequest={focusRequest} />,
  );
  expect(mockDeFiAssetsTabProps?.focusCardRequest).toBeUndefined();
  earlier.unmount();
  mockPortfolioPhaseOn = true;
  render(<MyPortfolioPage tableLayout={false} focusRequest={focusRequest} />);
  expect(mockDeFiAssetsTabProps?.focusCardRequest).toEqual({
    cardKeys: ['aave'],
    at: 3,
  });
});

it('opens the cards a focus request names on narrow web whatever the phase', () => {
  mockPositionsError = false;
  mockHasPosition = true;
  render(
    <MyPortfolioPage
      tableLayout={false}
      focusRequest={{ protocols: ['aave'], at: 4 }}
    />,
  );
  expect(mockDeFiAssetsTabProps?.focusCardRequest).toEqual({
    cardKeys: ['aave'],
    at: 4,
  });
});

it('enables Total earned only on wide non-native tableLayout or when the portfolio phone phase is on', () => {
  mockPositionsError = false;
  mockEarningsArgs.mockClear();

  // Narrow web (< 768 px) with portfolio phase off
  platformEnv.isNative = false;
  const narrowWeb = render(<MyPortfolioPage tableLayout={false} />);
  expect(mockEarningsArgs).toHaveBeenLastCalledWith(
    expect.objectContaining({ enabled: false }),
  );
  narrowWeb.unmount();

  // Native iPad (tableLayout=true, isNative=true) with portfolio phase off
  platformEnv.isNative = true;
  const iPadOff = render(<MyPortfolioPage tableLayout />);
  expect(mockEarningsArgs).toHaveBeenLastCalledWith(
    expect.objectContaining({ enabled: false }),
  );
  iPadOff.unmount();

  // Wide desktop/web (tableLayout=true, isNative=false)
  platformEnv.isNative = false;
  const wideDesktop = render(<MyPortfolioPage tableLayout />);
  expect(mockEarningsArgs).toHaveBeenLastCalledWith(
    expect.objectContaining({ enabled: true }),
  );
  wideDesktop.unmount();

  // Native phone with portfolio phase on
  platformEnv.isNative = true;
  mockPortfolioPhaseOn = true;
  render(<MyPortfolioPage tableLayout={false} />);
  expect(mockEarningsArgs).toHaveBeenLastCalledWith(
    expect.objectContaining({ enabled: true }),
  );
});
