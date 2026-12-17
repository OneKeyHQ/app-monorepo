/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

import SwapProTabListContainer from './SwapProTabListContainer';

let mockTab = ESwapTabSwitchType.SWAP;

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
  default: { isNative: true },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({ defaultLogger: {} }));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapProEnableCurrentSymbolAtom: () => [false],
  useSwapProSelectTokenAtom: () => [undefined],
  useSwapSelectFromTokenAtom: () => [undefined],
  useSwapSelectToTokenAtom: () => [undefined],
  useSwapTypeSwitchAtom: () => [mockTab],
}));
jest.mock('../../hooks/useSwapPro', () => ({
  useSwapProSupportNetworksTokenList: () => ({ positionTokenList: [] }),
}));
jest.mock('../../../Perp/layouts/PerpMobileLayout', () => ({
  ETabName: {
    Positions: 'Positions',
    SwapProOpenOrders: 'SwapProOpenOrders',
    SwapOrderHistory: 'SwapOrderHistory',
  },
  TabBarItem: ({
    name,
    isFocused,
    onPress,
  }: {
    name: string;
    isFocused: boolean;
    onPress: (name: string) => void;
  }) => (
    <button
      type="button"
      aria-pressed={isFocused}
      onClick={() => onPress(name)}
    >
      {name}
    </button>
  ),
}));
jest.mock('./LimitOrderList', () => ({
  __esModule: true,
  default: ({ type }: { type: string }) => <div>{`limit orders: ${type}`}</div>,
}));
jest.mock('./SwapHistoryClearButton', () => () => null);
jest.mock('./SwapMarketHistoryList', () => ({
  __esModule: true,
  default: ({ onLimitOrderPress }: { onLimitOrderPress?: unknown }) => (
    <div>{onLimitOrderPress ? 'mixed history' : 'trade history'}</div>
  ),
}));
jest.mock('./SwapProCurrentSymbolEnable', () => () => null);
jest.mock('./SwapProPositionsList', () => () => null);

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
    jest.useFakeTimers();
    mockTab = ESwapTabSwitchType.SWAP;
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
    expect(screen.queryByText('limit orders: open')).not.toBeNull();
    expect(screen.queryByText('mixed history')).not.toBeNull();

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

    mockTab = ESwapTabSwitchType.SWAP;
    view.rerender(list());
    expect(selectedTab()).toBe('Positions');
  });
});
