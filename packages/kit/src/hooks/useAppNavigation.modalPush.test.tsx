/**
 * @jest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';

import type { IPageNavigationProp } from '@onekeyhq/components/src/layouts/Navigation';
import {
  EModalRoutes,
  ERootRoutes,
  ETabMarketRoutes,
} from '@onekeyhq/shared/src/routes';

type ITestParamList = {
  MobilePerpMarket: undefined;
  [ETabMarketRoutes.MarketDetailV2]: { network: string; tokenAddress: string };
  SendConfirm: { amount: string };
  NonExistentRoute: undefined;
};

const mockNavigate = jest.fn();
let mockCurrentNavState: {
  index: number;
  routes: unknown[];
  routeNames?: string[];
} = {
  index: 0,
  routes: [],
  routeNames: [],
};
let mockParentState:
  | { index: number; routes: Array<{ name: string }> }
  | undefined = {
  index: 0,
  routes: [{ name: 'Perp' }],
};
let mockRootState: {
  index: number;
  routes: Array<{
    key: string;
    name: string;
    params?: Record<string, unknown>;
    state?: {
      index: number;
      routes: Array<{
        key: string;
        name: string;
        state?: {
          index: number;
          routeNames?: string[];
          routes: Array<{ key: string; name: string }>;
        };
      }>;
    };
  }>;
} = {
  index: 0,
  routes: [],
};

jest.mock('@react-navigation/core', () => ({
  useNavigation: () => ({
    navigate: (...args: unknown[]) => {
      mockNavigate(...args);
    },
    getParent: () =>
      mockParentState
        ? {
            getState: () => mockParentState,
          }
        : undefined,
    getState: () => mockCurrentNavState,
  }),
}));

jest.mock('@onekeyhq/components', () => ({
  closeAllTooltips: jest.fn(),
  useSplitMainView: () => false,
  Page: {
    Header: {
      usePageHeaderReloadOptions: () => ({
        reload: (options: unknown) => options,
      }),
    },
  },
  rootNavigationRef: {
    current: {
      getState: () => mockRootState,
    },
  },
  tabletMainViewNavigationRef: { current: null },
  popToMainRoute: jest.fn(),
  popToTabRootScreen: jest.fn(),
  resetAboveMainRoute: jest.fn(),
  switchTab: jest.fn(),
  switchTabAsync: jest.fn(),
}));

// eslint-disable-next-line import/first
import useAppNavigation from './useAppNavigation';

describe('useAppNavigation push with an active modal route', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    mockCurrentNavState = {
      index: 0,
      routes: [{ name: 'TabPerp' }],
      routeNames: ['TabPerp', 'MobilePerpMarket'],
    };
    mockParentState = {
      index: 0,
      routes: [{ name: 'Perp' }],
    };
    mockRootState = {
      index: 1,
      routes: [
        { key: 'main-1', name: ERootRoutes.Main },
        {
          key: 'modal-1',
          name: ERootRoutes.Modal,
          params: {
            screen: EModalRoutes.MarketModal,
            params: {
              screen: 'MarketChartSettings',
              params: { showChartType: true },
            },
          },
        },
      ],
    };
  });

  it('does not overwrite an unhydrated MarketModal when a tab screen pushes its own route', () => {
    const { result } = renderHook(() =>
      useAppNavigation<IPageNavigationProp<ITestParamList>>(),
    );

    act(() => {
      result.current.push('MobilePerpMarket');
    });

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('MobilePerpMarket');
  });

  it('does not redirect a tab route into a mounted MarketModal that does not own it', () => {
    mockRootState.routes[1].state = {
      index: 0,
      routes: [
        {
          key: 'market-modal-1',
          name: EModalRoutes.MarketModal,
          state: {
            index: 0,
            routeNames: ['MarketDetailV2', 'MarketChartSettings'],
            routes: [{ key: 'settings-1', name: 'MarketChartSettings' }],
          },
        },
      ],
    };

    const { result } = renderHook(() =>
      useAppNavigation<IPageNavigationProp<ITestParamList>>(),
    );

    act(() => {
      result.current.push('MobilePerpMarket');
    });

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('MobilePerpMarket');
  });

  it('does not hijack a Market tab push into MarketModal when route names overlap', () => {
    mockCurrentNavState = {
      index: 0,
      routes: [{ name: ETabMarketRoutes.TabMarket }],
      routeNames: [ETabMarketRoutes.TabMarket, ETabMarketRoutes.MarketDetailV2],
    };
    mockParentState = {
      index: 0,
      routes: [{ name: 'Market' }],
    };
    mockRootState.routes[1].state = {
      index: 0,
      routes: [
        {
          key: 'market-modal-1',
          name: EModalRoutes.MarketModal,
          state: {
            index: 0,
            routeNames: ['MarketDetailV2', 'MarketChartSettings'],
            routes: [{ key: 'settings-1', name: 'MarketChartSettings' }],
          },
        },
      ],
    };

    const { result } = renderHook(() =>
      useAppNavigation<IPageNavigationProp<ITestParamList>>(),
    );

    act(() => {
      result.current.push(ETabMarketRoutes.MarketDetailV2, {
        network: 'eth',
        tokenAddress: '0x123',
      });
    });

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith(ETabMarketRoutes.MarketDetailV2, {
      network: 'eth',
      tokenAddress: '0x123',
    });
  });

  it('still redirects into the active modal when the caller cannot handle the route and the mounted modal owns it', () => {
    mockCurrentNavState = {
      index: 0,
      routes: [{ name: ERootRoutes.Main }],
      routeNames: [ERootRoutes.Main, ERootRoutes.Modal],
    };
    mockParentState = undefined;
    mockRootState = {
      index: 1,
      routes: [
        { key: 'main-1', name: ERootRoutes.Main },
        {
          key: 'modal-2',
          name: ERootRoutes.Modal,
          params: {
            screen: EModalRoutes.SendModal,
          },
          state: {
            index: 0,
            routes: [
              {
                key: 'send-modal-1',
                name: EModalRoutes.SendModal,
                state: {
                  index: 0,
                  routeNames: ['SendDataInput', 'SendConfirm'],
                  routes: [{ key: 'send-input-1', name: 'SendDataInput' }],
                },
              },
            ],
          },
        },
      ],
    };

    const { result } = renderHook(() =>
      useAppNavigation<IPageNavigationProp<ITestParamList>>(),
    );

    act(() => {
      result.current.push('SendConfirm', { amount: '1' });
    });

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith(ERootRoutes.Modal, {
      screen: EModalRoutes.SendModal,
      params: {
        screen: 'SendConfirm',
        params: { amount: '1' },
      },
    });
  });

  it('does not redirect an unknown route into a mounted modal', () => {
    mockCurrentNavState = {
      index: 0,
      routes: [{ name: ERootRoutes.Main }],
      routeNames: [ERootRoutes.Main, ERootRoutes.Modal],
    };
    mockRootState.routes[1].state = {
      index: 0,
      routes: [
        {
          key: 'market-modal-1',
          name: EModalRoutes.MarketModal,
          state: {
            index: 0,
            routeNames: ['MarketDetailV2', 'MarketChartSettings'],
            routes: [{ key: 'settings-1', name: 'MarketChartSettings' }],
          },
        },
      ],
    };

    const { result } = renderHook(() =>
      useAppNavigation<IPageNavigationProp<ITestParamList>>(),
    );

    act(() => {
      result.current.push('NonExistentRoute');
    });

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('NonExistentRoute');
  });
});
