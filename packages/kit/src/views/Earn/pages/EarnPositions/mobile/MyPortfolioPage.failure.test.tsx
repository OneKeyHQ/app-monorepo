/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';

import { position } from './earnPositionModel.fixtures';
import { MyPortfolioPage } from './MyPortfolioPage';

let mockPositionsError = true;
let mockPositionsLoading = false;
let mockHomeEarnings24h: string | undefined;
let mockLendingError = false;
let mockMarketListError = false;
let mockMarketGeneration = 1;
let mockHasPosition = false;
let mockRewardsError = false;
let mockRewardsLoaded = false;
let mockLedgerValue = '0';
let mockProtocolRewards = 0;
let mockRewardGroup = false;
const mockRefreshPositions = jest.fn(async () => {});
const mockRefreshLending = jest.fn(async () => {});
const mockRetryMarketList = jest.fn(async () => {});
const mockAccountMarketsArgs = jest.fn();
const mockIsMarketGenerationCurrent = jest.fn(() => true);
const mockRefreshRewards = jest.fn(async () => {});
const mockEmpty = { positions: {}, protocolSummaries: [], errors: [] };
let mockPositionsResponse: IEarnPortfolioPositionsResponse = mockEmpty;
const mockEntries: never[] = [];

jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true, isNative: false, isNativeIOS: false },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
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
  default: {},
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
  '@onekeyhq/kit/src/views/Staking/components/UniversalWithdraw/warmWithdrawWaysOut',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/views/Staking/utils/utils', () => ({
  isBorrowTag: () => false,
}));
jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => ({
  __esModule: true,
  default: { getTimeDurationMs: () => 3000 },
}));
jest.mock('../../../components/desktopHome/earnNetWorthStore', () => ({
  getHomeNetWorthAccountKey: () => 'scope',
  useHomeNetWorthFigures: () =>
    mockHomeEarnings24h === undefined
      ? undefined
      : { earnings24h: mockHomeEarnings24h },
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
      hasSettled: true,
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
    netWorth,
    earnings24h,
    partialValueLabel,
    refreshButton,
  }: {
    netWorth?: string;
    earnings24h?: string;
    partialValueLabel?: string;
    refreshButton?: ReactNode;
  }) => (
    <div>
      {netWorth === undefined
        ? 'net worth unavailable'
        : `net worth ${netWorth}`}
      {earnings24h !== undefined && (
        <span>estimated earnings {earnings24h}</span>
      )}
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
jest.mock('./DeFiAssetsTab', () => ({ DeFiAssetsTab: () => null }));
jest.mock('./earnLendingPositions', () => ({
  ...jest.requireActual<typeof import('./earnLendingPositions')>(
    './earnLendingPositions',
  ),
  withLendingMarketPositions: ({ response }: { response: unknown }) => response,
  lendingPendingAccountTargets: () => [],
  isLendingPendingHistoryAvailable: () => true,
}));
jest.mock('./earnPositionModel', () => ({
  buildEarnPortfolioView: () => ({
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
  }),
  countEarnPositionsByNetwork: () => (mockHasPosition ? { 'evm--1': 1 } : {}),
  filterEarnProtocolsByNetworks: (protocols: unknown) => protocols,
  buildEarnClaimableRewardGroups: () => [],
  buildEarnPendingRewardGroups: () => [],
  sumEarnClaimableRewards: () => mockProtocolRewards,
  sumEarnPendingRewards: () => 0,
}));
jest.mock('./myPortfolio.utils', () => ({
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
          totals: { claimable: '0', pending: '0', rewards: mockLedgerValue },
          groups: [],
        }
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
  platformEnv.isDesktop = true;
  mockPositionsError = true;
  mockPositionsLoading = false;
  mockLendingError = false;
  mockMarketListError = false;
  mockMarketGeneration = 1;
  mockHasPosition = false;
  mockRewardsError = false;
  mockRewardsLoaded = false;
  mockLedgerValue = '0';
  mockProtocolRewards = 0;
  mockRewardGroup = false;
  mockRefreshPositions.mockClear();
  mockRefreshLending.mockClear();
  mockRetryMarketList.mockClear();
  mockAccountMarketsArgs.mockClear();
  mockRefreshRewards.mockClear();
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
  platformEnv.isDesktop = false;
  render(<MyPortfolioPage tableLayout />);
  expect(screen.getByText('network filter')).toBeTruthy();
});

it('does not add the desktop positions failure state to the non-desktop page', () => {
  platformEnv.isDesktop = false;
  render(<MyPortfolioPage tableLayout />);
  expect(screen.queryByText('global.failed')).toBeNull();
  expect(screen.getByText(/empty:/)).toBeTruthy();
});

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
  expect(screen.getByText('global.failed')).toBeTruthy();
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
  expect(screen.queryByText('global.failed')).toBeNull();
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

it('keeps successful cards and shares a pending retry of both failed sources', async () => {
  const pending = Promise.withResolvers<void>();
  mockRefreshPositions.mockReturnValueOnce(pending.promise);
  mockHasPosition = true;
  mockLendingError = true;
  render(<MyPortfolioPage tableLayout />);
  expect(screen.getByText('Aave')).toBeTruthy();
  expect(screen.queryByText('global.failed')).toBeNull();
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
  expect(screen.queryByText('global.failed')).toBeNull();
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
  expect(screen.getByText('global.failed')).toBeTruthy();
  expect(screen.queryByText('rewards figure')).toBeNull();
  expect(screen.queryByText(/empty:/)).toBeNull();
  fireEvent.click(screen.getByText('global.retry'));
  expect(mockRefreshRewards).toHaveBeenCalledTimes(1);
  mockRewardsError = false;
  mockRewardsLoaded = true;
  rerender(<MyPortfolioPage tableLayout tabRequest={tabRequest} />);
  expect(screen.queryByText('global.failed')).toBeNull();
  expect(screen.getByText('rewards figure')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'global.pending' }));
  expect(screen.getByText('Available reward')).toBeTruthy();
});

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
