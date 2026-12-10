/**
 * @jest-environment jsdom
 */

import { StackRouter, TabRouter } from '@react-navigation/routers';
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
  ExportAddressesModal: { networkId: string };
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

  it('ignores a background tab push while an unmounted MarketModal is opening', () => {
    const { result } = renderHook(() =>
      useAppNavigation<IPageNavigationProp<ITestParamList>>(),
    );

    act(() => {
      result.current.push('MobilePerpMarket');
    });

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('ignores a background tab push when a mounted MarketModal does not own the target', () => {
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

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('ignores a background Market tab push when UniversalSearch modal is open on top of Main', () => {
    // Build real nested React Navigation router states (Root > Main > Market & Root > Modal > UniversalSearch).
    const rootRouter = StackRouter({});
    const mainTabRouter = TabRouter({});
    const marketStackRouter = StackRouter({});
    const modalRootRouter = StackRouter({});
    const searchStackRouter = StackRouter({});

    const marketState = marketStackRouter.getInitialState({
      routeNames: [ETabMarketRoutes.TabMarket, ETabMarketRoutes.MarketDetailV2],
      routeParamList: {},
      routeGetIdList: {},
    });
    const tabState = mainTabRouter.getInitialState({
      routeNames: ['Market', 'Perp'],
      routeParamList: {},
      routeGetIdList: {},
    });
    const searchState = searchStackRouter.getInitialState({
      routeNames: ['UniversalSearch', 'MarketDetail'],
      routeParamList: {},
      routeGetIdList: {},
    });
    const modalChildState = modalRootRouter.getInitialState({
      routeNames: [EModalRoutes.UniversalSearchModal],
      routeParamList: {},
      routeGetIdList: {},
    });
    const rootInit = rootRouter.getInitialState({
      routeNames: [ERootRoutes.Main, ERootRoutes.Modal],
      routeParamList: {},
      routeGetIdList: {},
    });
    const rootWithModal = rootRouter.getStateForAction(
      rootInit,
      {
        type: 'PUSH',
        payload: {
          name: ERootRoutes.Modal,
          params: { screen: EModalRoutes.UniversalSearchModal },
        },
      },
      {
        routeNames: [ERootRoutes.Main, ERootRoutes.Modal],
        routeParamList: {},
        routeGetIdList: {},
      },
    );
    expect(rootWithModal).not.toBeNull();
    if (!rootWithModal) {
      return;
    }

    mockCurrentNavState = marketState;
    mockParentState = tabState;
    mockRootState = {
      index: rootWithModal.index ?? rootWithModal.routes.length - 1,
      routes: rootWithModal.routes.map((route) => {
        const baseRoute = {
          key: route.key ?? route.name,
          name: route.name,
          params: route.params as Record<string, unknown> | undefined,
        };
        return route.name === ERootRoutes.Modal
          ? {
              ...baseRoute,
              state: {
                index: modalChildState.index,
                routes: modalChildState.routes.map((child) => ({
                  key: child.key,
                  name: child.name,
                  state: {
                    index: searchState.index,
                    routeNames: searchState.routeNames,
                    routes: searchState.routes.map((r) => ({
                      key: r.key,
                      name: r.name,
                    })),
                  },
                })),
              },
            }
          : baseRoute;
      }),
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

    // Must not call navigate on the background Market stack (which would focus Main
    // and pop the active UniversalSearch modal off the root stack).
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockRootState.routes.map((r) => r.name)).toEqual([
      ERootRoutes.Main,
      ERootRoutes.Modal,
    ]);
  });

  it('ignores a background Market tab push into MarketModal even when route names overlap', () => {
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

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('still allows pushing inside the same active modal stack', () => {
    mockCurrentNavState = {
      index: 0,
      routes: [{ name: 'SendDataInput' }],
      routeNames: ['SendDataInput', 'SendConfirm'],
    };
    mockParentState = {
      index: 0,
      routes: [{ name: EModalRoutes.SendModal }],
    };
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
    expect(mockNavigate).toHaveBeenCalledWith('SendConfirm', { amount: '1' });
  });

  it('allows pushing inside a sibling modal stack navigated from Prime when modalRoute.params.screen is stale', () => {
    mockCurrentNavState = {
      index: 0,
      routes: [{ name: 'BulkCopyAddressesModal' }],
      routeNames: ['BulkCopyAddressesModal', 'ExportAddressesModal'],
    };
    mockParentState = {
      index: 1,
      routes: [
        { name: EModalRoutes.PrimeModal },
        { name: EModalRoutes.BulkCopyAddressesModal },
      ],
    };
    mockRootState = {
      index: 1,
      routes: [
        { key: 'main-1', name: ERootRoutes.Main },
        {
          key: 'modal-prime-1',
          name: ERootRoutes.Modal,
          params: {
            screen: EModalRoutes.PrimeModal,
          },
          state: {
            index: 1,
            routes: [
              {
                key: 'prime-modal-1',
                name: EModalRoutes.PrimeModal,
              },
              {
                key: 'bulk-copy-modal-1',
                name: EModalRoutes.BulkCopyAddressesModal,
                state: {
                  index: 0,
                  routeNames: [
                    'BulkCopyAddressesModal',
                    'ExportAddressesModal',
                  ],
                  routes: [
                    {
                      key: 'bulk-copy-1',
                      name: 'BulkCopyAddressesModal',
                    },
                  ],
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
      result.current.push('ExportAddressesModal', { networkId: 'evm--1' });
    });

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('ExportAddressesModal', {
      networkId: 'evm--1',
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

  it('ignores an unknown route when a mounted modal is active', () => {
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

    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
