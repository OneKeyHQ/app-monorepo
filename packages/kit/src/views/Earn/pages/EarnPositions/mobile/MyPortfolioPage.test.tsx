/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EarnNavigation } from '../../../earnUtils';

import { EARN_PORTFOLIO_POSITIONS_FIXTURE } from './earnPositionModel.fixtures';
import { MyPortfolioPage } from './MyPortfolioPage';
import { useEarnPortfolioPositions } from './useEarnPortfolioPositions';

const mockNavigation = { pushModal: jest.fn() };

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
    Accordion: Object.assign(
      ({ value, children }: PropsWithChildren<{ value: string }>) =>
        value ? children : null,
      { Item: Container, Content: Container, HeightAnimator: Container },
    ),
    Badge: Object.assign(Container, { Text: Container }),
    Icon: () => null,
    RefreshControl: () => null,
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
jest.mock('./useRewardsPortfolio', () => ({ useRewardsPortfolio: () => ({}) }));
jest.mock('../../../hooks/useEarnServerOrderRefresh', () => ({
  useEarnServerOrderRefresh: jest.fn(),
}));
jest.mock('../../../hooks/useStakingPendingTxs', () => ({
  useStakingPendingTxsByInfo: () => ({}),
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
  PortfolioTotalsHeader: () => null,
}));
jest.mock('./UnderlineTabs', () => ({ UnderlineTabs: () => null }));
jest.mock('./RewardsTab', () => ({ RewardsTab: () => null }));
jest.mock('./EarnHoldingSections', () => ({ EarnHoldingSections: () => null }));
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
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  default: {},
}));

it('opens a matured Pendle holding in its account-scoped portfolio detail tab', () => {
  const networkId = 'evm--1';
  const openDetails = jest.spyOn(EarnNavigation, 'pushToEarnProtocolDetails');
  jest.mocked(useEarnPortfolioPositions).mockReturnValue({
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
