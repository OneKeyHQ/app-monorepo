/** @jest-environment jsdom */

import { createRef } from 'react';
import type { PropsWithChildren } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { ITradingTabsProps } from '@onekeyhq/kit/src/components/MobileTradingTabBar';
import { ETabName } from '@onekeyhq/kit/src/components/tradingTabNames';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import SwapProTabListContainer, {
  type ISelectOrderTab,
} from './SwapProTabListContainer';

let mockTab = ESwapTabSwitchType.SWAP;
let mockNetworks: Partial<ISwapNetwork>[] = [];
let mockPositions: Partial<ISwapToken>[] = [];

jest.mock('@onekeyhq/components', () => {
  const Stack = ({
    children,
    display,
  }: PropsWithChildren<{ display?: string }>) => (
    <div hidden={display === 'none'}>{children}</div>
  );
  return { XStack: Stack, YStack: Stack, Skeleton: () => null };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeIOS: true },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { swap: { swapTwap: { swapTwapOrderAction: jest.fn() } } },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTypeSwitchAtom: () => [mockTab],
  useSwapNetworksAtom: () => [mockNetworks],
}));
jest.mock('../../hooks/useSwapPro', () => ({
  useSwapProSupportNetworksTokenList: () => ({
    positionTokenList: mockPositions,
  }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/components/MobileTradingTabBar', () => ({
  useMobileTradingTabs: (initialTab: string) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const [activeTab, setActiveTab] = React.useState(initialTab);
    return { activeTab, setActiveTab, pagerProps: {} };
  },
}));
jest.mock('@onekeyhq/kit/src/components/TradingTabs', () => ({
  TradingTabs: ({
    tabs,
    activeTab,
    onTabChange,
    children,
  }: ITradingTabsProps<string>) =>
    tabs.map((tab) => (
      <div key={tab}>
        <button
          type="button"
          aria-pressed={tab === activeTab}
          onClick={() => onTabChange(tab)}
        >
          {tab}
        </button>
        {children(tab, tab === activeTab)}
      </div>
    )),
}));
jest.mock('./LimitOrderList', () => ({
  __esModule: true,
  default: ({ type, inline }: { type: string; inline?: boolean }) => (
    <div data-inline={inline}>{`limit orders: ${type}`}</div>
  ),
}));
jest.mock('./SwapMarketHistoryList', () => ({
  __esModule: true,
  default: ({
    onLimitOrderPress,
    clearScope,
  }: {
    onLimitOrderPress?: unknown;
    clearScope?: string;
  }) => (
    <div>
      {onLimitOrderPress ? 'mixed history' : 'trade history'}
      <b>{`clear: ${clearScope ?? 'none'}`}</b>
    </div>
  ),
}));
jest.mock('./SwapProPositionsList', () => ({
  __esModule: true,
  default: ({ positionTokenList }: { positionTokenList: ISwapToken[] }) => (
    <div>{`positions: ${positionTokenList.map((t) => t.symbol).join(',')}`}</div>
  ),
}));

function list(showLimitOrders?: boolean) {
  return (
    <SwapProTabListContainer
      onTokenPress={jest.fn()}
      onOpenOrdersClick={jest.fn()}
      supportNetworksList={[]}
      supportNetworksReady
      showLimitOrders={showLimitOrders}
    />
  );
}

const tabNames = () =>
  screen.getAllByRole('button').map((button) => button.textContent);
const selectedTab = () =>
  screen.getByRole('button', { pressed: true }).textContent;

describe('SwapProTabListContainer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockTab = ESwapTabSwitchType.SWAP;
    mockNetworks = [];
    mockPositions = [];
  });
  afterEach(() => jest.useRealTimers());

  it('lists limit orders beside the trades whatever the order type', () => {
    const view = render(list(true));
    act(() => jest.advanceTimersByTime(200));
    expect(tabNames()).toEqual([
      'Positions',
      'SwapProOpenOrders',
      'SwapOrderHistory',
    ]);
    expect(screen.getByText('limit orders: open').dataset.inline).toBe('true');
    expect(screen.queryByText('mixed history')).not.toBeNull();
    expect(screen.queryByText('clear: swap')).not.toBeNull();

    // Turning from Limit to Market keeps the tab the orders are read in.
    mockTab = ESwapTabSwitchType.LIMIT;
    view.rerender(list(true));
    fireEvent.click(screen.getByText('SwapProOpenOrders'));
    mockTab = ESwapTabSwitchType.SWAP;
    view.rerender(list(true));
    expect(selectedTab()).toBe('SwapProOpenOrders');
  });

  it('keeps limit orders to the Limit form without showLimitOrders', () => {
    const view = render(list());
    act(() => jest.advanceTimersByTime(200));
    expect(tabNames()).toEqual(['Positions', 'SwapOrderHistory']);
    expect(screen.queryByText('trade history')).not.toBeNull();

    mockTab = ESwapTabSwitchType.LIMIT;
    view.rerender(list());
    act(() => {
      appEventBus.emit(EAppEventBusNames.SwapLimitOrderBuildSuccess, undefined);
    });
    expect(selectedTab()).toBe('SwapProOpenOrders');
    expect(screen.getByText('limit orders: open').dataset.inline).toBe('true');

    mockTab = ESwapTabSwitchType.SWAP;
    view.rerender(list());
    expect(selectedTab()).toBe('Positions');
  });

  it.each([
    { source: 'an empty list', networks: [] },
    {
      source: 'a cache without TWAP flags',
      networks: [{ networkId: 'evm--1' }],
    },
  ])(
    'keeps TWAP positions visible with $source until support is known',
    ({ networks }) => {
      mockTab = ESwapTabSwitchType.TWAP;
      mockPositions = [{ networkId: 'evm--1', symbol: 'ETH' }];
      mockNetworks = networks;
      const view = render(list());
      expect(screen.queryByText('positions: ETH')).not.toBeNull();

      mockNetworks = [{ networkId: 'evm--1', supportTwap: false }];
      view.rerender(list());
      expect(screen.queryByText('positions: ETH')).toBeNull();
    },
  );

  it('returns to the mobile TWAP history tab on Done', () => {
    mockTab = ESwapTabSwitchType.TWAP;
    const orderTabRef = createRef<ISelectOrderTab>();
    render(
      <SwapProTabListContainer
        onTokenPress={jest.fn()}
        supportNetworksList={[]}
        supportNetworksReady
        orderTabRef={orderTabRef}
        customOpenOrdersContent={<span>open</span>}
        customOrderHistoryContent={<span>history</span>}
      />,
    );
    fireEvent.click(screen.getByText('SwapProOpenOrders'));
    expect(selectedTab()).toBe('SwapProOpenOrders');
    act(() => {
      orderTabRef.current?.(ETabName.SwapOrderHistory);
    });
    expect(selectedTab()).toBe('SwapOrderHistory');
  });

  it('reports only actual TWAP order tab changes', () => {
    const log = jest.spyOn(defaultLogger.swap.swapTwap, 'swapTwapOrderAction');
    mockTab = ESwapTabSwitchType.TWAP;
    render(list(true));
    act(() => jest.advanceTimersByTime(200));
    for (const tab of [
      'SwapProOpenOrders',
      'SwapProOpenOrders',
      'SwapOrderHistory',
      'Positions',
    ]) {
      fireEvent.click(screen.getByText(tab));
    }
    expect(log.mock.calls.map(([event]) => event)).toEqual(
      ['open', 'history', 'positions'].map((tab) => ({
        action: 'switchTab',
        source: 'native',
        tab,
      })),
    );
  });

  it('lists only positions TWAP can sell', () => {
    mockNetworks = [
      { networkId: 'evm--42161', supportTwap: true },
      { networkId: 'btc--0', supportTwap: false },
      { networkId: 'evm--56' },
    ];
    mockPositions = [
      { networkId: 'btc--0', symbol: 'BTC' },
      { networkId: 'evm--42161', symbol: 'ETH' },
      { networkId: 'evm--56', symbol: 'USDT' },
    ];
    const view = render(list());
    act(() => jest.advanceTimersByTime(200));
    expect(screen.queryByText('positions: BTC,ETH,USDT')).not.toBeNull();

    mockTab = ESwapTabSwitchType.TWAP;
    view.rerender(list());
    expect(screen.queryByText('positions: ETH')).not.toBeNull();
  });
});
