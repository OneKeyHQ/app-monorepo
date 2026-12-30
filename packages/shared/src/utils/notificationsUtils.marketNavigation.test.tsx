/** @jest-environment jsdom */
import type { ComponentType } from 'react';

import {
  BaseNavigationContainer,
  type NavigationState,
  type ParamListBase,
  StackRouter,
  TabRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useNavigationBuilder,
} from '@react-navigation/core';
import { act, render } from '@testing-library/react';

import appGlobals from '../appGlobals';
import { OneKeyLocalError } from '../errors';
import { ETranslations } from '../locale';
import platformEnv from '../platformEnv';
import {
  ERootRoutes,
  ETabDiscoveryRoutes,
  ETabMarketRoutes,
  ETabRoutes,
  ETabSwapRoutes,
  type ITabSwapParamList,
} from '../routes';

import {
  navigateToNotificationDetailByLocalParams,
  retireSwapTabPrefill,
} from './notificationsUtils';
import { isSwapTabPrefillRetired } from './swapEntryUtils';
import timerUtils from './timerUtils';

jest.mock('@react-navigation/native', () => {
  const core = jest.requireActual<typeof import('@react-navigation/core')>(
    '@react-navigation/core',
  );
  return {
    CommonActions: core.CommonActions,
    StackActions: core.StackActions,
  };
});

jest.mock('../eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    SwitchDiscoveryTabInNative: 'SwitchDiscoveryTabInNative',
    ShowNotificationPageNavigation: 'ShowNotificationPageNavigation',
  },
  appEventBus: {
    emit: jest.fn(),
    on: jest.fn(),
  },
}));

jest.mock('./openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));

jest.mock('./timerUtils', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual<typeof import('./timerUtils')>('./timerUtils')
      .default,
    wait: jest.fn(async () => undefined),
  },
}));

// Exercise React Navigation's real nested Tab/Stack routers so nested params
// (e.g. `pop`) are resolved by useNavigationBuilder, not copied by the test.
function TestStack(props: Parameters<typeof useNavigationBuilder>[1]) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    StackRouter,
    props,
  );
  return (
    <NavigationContent>
      {state.routes.map((route) => (
        <div key={route.key}>{descriptors[route.key].render()}</div>
      ))}
    </NavigationContent>
  );
}

function TestTabs(props: Parameters<typeof useNavigationBuilder>[1]) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    TabRouter,
    props,
  );
  return (
    <NavigationContent>
      {state.routes.map((route) => (
        <div key={route.key}>{descriptors[route.key].render()}</div>
      ))}
    </NavigationContent>
  );
}

type ITestNavigator = {
  Navigator: ComponentType<{ children: React.ReactNode }>;
  Screen: ComponentType<{ name: string; component: ComponentType }>;
};

const RootStack = createNavigatorFactory(TestStack)() as ITestNavigator;
const MainTabs = createNavigatorFactory(TestTabs)() as ITestNavigator;
const MarketStack = createNavigatorFactory(TestStack)() as ITestNavigator;
const DiscoveryStack = createNavigatorFactory(TestStack)() as ITestNavigator;
const SwapStack = createNavigatorFactory(TestStack)() as ITestNavigator;

function EmptyScreen() {
  return null;
}

function MarketStackScreen() {
  return (
    <MarketStack.Navigator>
      <MarketStack.Screen
        name={ETabMarketRoutes.TabMarket}
        component={EmptyScreen}
      />
      <MarketStack.Screen
        name={ETabMarketRoutes.MarketDetailV2}
        component={EmptyScreen}
      />
      <MarketStack.Screen
        name={ETabMarketRoutes.MarketBannerDetail}
        component={EmptyScreen}
      />
    </MarketStack.Navigator>
  );
}

function DiscoveryStackScreen() {
  return (
    <DiscoveryStack.Navigator>
      <DiscoveryStack.Screen
        name={ETabDiscoveryRoutes.TabDiscovery}
        component={EmptyScreen}
      />
    </DiscoveryStack.Navigator>
  );
}

function SwapStackScreen() {
  return (
    <SwapStack.Navigator>
      <SwapStack.Screen name={ETabSwapRoutes.TabSwap} component={EmptyScreen} />
    </SwapStack.Navigator>
  );
}

function MainTabsScreen() {
  return (
    <MainTabs.Navigator>
      <MainTabs.Screen name={ETabRoutes.Home} component={EmptyScreen} />
      <MainTabs.Screen name={ETabRoutes.Market} component={MarketStackScreen} />
      <MainTabs.Screen
        name={ETabRoutes.Discovery}
        component={DiscoveryStackScreen}
      />
      <MainTabs.Screen name={ETabRoutes.Swap} component={SwapStackScreen} />
    </MainTabs.Navigator>
  );
}

function findNestedState(
  state: NavigationState | undefined,
  routeName: string,
): NavigationState | undefined {
  if (!state) return undefined;
  for (const route of state.routes) {
    const child = route.state as NavigationState | undefined;
    if (route.name === routeName) return child;
    const found = findNestedState(child, routeName);
    if (found) return found;
  }
  return undefined;
}

const swapNotificationParams = {
  tab: 'swap',
  importNetworkId: 'evm--1',
  importFromToken: {
    networkId: 'evm--1',
    contractAddress: '0xdac17f958d2ee523a2206206994597c13d831ec7',
    symbol: 'USDT',
    decimals: 6,
  },
  importToToken: {
    networkId: 'evm--1',
    contractAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    symbol: 'USDC',
    decimals: 6,
  },
};

function renderSwapNotificationNavigator() {
  const ref = createNavigationContainerRef<ParamListBase>();
  render(
    <BaseNavigationContainer ref={ref}>
      <RootStack.Navigator>
        <RootStack.Screen name={ERootRoutes.Main} component={MainTabsScreen} />
        <RootStack.Screen name={ERootRoutes.Modal} component={EmptyScreen} />
      </RootStack.Navigator>
    </BaseNavigationContainer>,
  );
  appGlobals.$navigationRef = { current: ref };

  const deliver = (params: Record<string, unknown>) =>
    navigateToNotificationDetailByLocalParams({
      payload: {
        screen: ERootRoutes.Main,
        params: {
          screen: ETabRoutes.Swap,
          params: { screen: ETabSwapRoutes.TabSwap, params },
        },
      },
      localParams: {},
      getEarnAccount: jest.fn(async () => null),
    });

  return {
    deliver,
    async navigate(params: Record<string, unknown>) {
      await act(async () => {
        await deliver(params);
      });
    },
    getCurrentRoute: () => ref.getCurrentRoute(),
    getSwapPrefill: () =>
      (
        ref.getCurrentRoute()?.params as
          | ITabSwapParamList[ETabSwapRoutes.TabSwap]
          | undefined
      )?.swapPrefill,
    getRootState: () => ref.getRootState(),
    openModal: () => ref.navigate(ERootRoutes.Modal),
  };
}

describe('notify through real nested navigators', () => {
  const originalNavigationRef = appGlobals.$navigationRef;
  const originalIsNative = platformEnv.isNative;

  beforeEach(() => {
    platformEnv.isNative = true;
  });

  afterEach(() => {
    platformEnv.isNative = originalIsNative;
    appGlobals.$navigationRef = originalNavigationRef;
  });

  it.each([
    [ETabMarketRoutes.MarketDetailV2, { marketTokenId: 'bitcoin' }] as const,
    [ETabMarketRoutes.MarketBannerDetail, { tokenListId: 'banner-1' }] as const,
  ])(
    'pops an existing %s route on the Market stack back to TabMarket',
    async (activeDetailRoute, activeDetailParams) => {
      const ref = createNavigationContainerRef<ParamListBase>();
      render(
        <BaseNavigationContainer
          ref={ref}
          initialState={{
            index: 0,
            routes: [
              {
                name: ERootRoutes.Main,
                state: {
                  index: 1,
                  routes: [
                    { name: ETabRoutes.Home },
                    {
                      name: ETabRoutes.Market,
                      state: {
                        index: 1,
                        routes: [
                          { name: ETabMarketRoutes.TabMarket },
                          {
                            name: activeDetailRoute,
                            params: activeDetailParams,
                          },
                        ],
                      },
                    },
                    { name: ETabRoutes.Discovery },
                  ],
                },
              },
            ],
          }}
        >
          <RootStack.Navigator>
            <RootStack.Screen
              name={ERootRoutes.Main}
              component={MainTabsScreen}
            />
          </RootStack.Navigator>
        </BaseNavigationContainer>,
      );
      appGlobals.$navigationRef = { current: ref } as never;

      expect(
        findNestedState(ref.getRootState(), ETabRoutes.Market)?.routes.map(
          (route) => route.name,
        ),
      ).toEqual([ETabMarketRoutes.TabMarket, activeDetailRoute]);

      await act(async () => {
        await navigateToNotificationDetailByLocalParams({
          payload: {
            screen: ERootRoutes.Main,
            params: {
              screen: ETabRoutes.Discovery,
              params: {
                screen: ETabDiscoveryRoutes.TabDiscovery,
                params: { defaultTab: ETranslations.global_market },
              },
            },
          },
          localParams: {},
          getEarnAccount: jest.fn(async () => null),
        });
      });

      const rootState = ref.getRootState();
      const mainState = findNestedState(rootState, ERootRoutes.Main);
      expect(mainState?.routes[mainState.index]?.name).toBe(ETabRoutes.Market);
      const marketState = findNestedState(rootState, ETabRoutes.Market);
      expect(marketState?.routes.map((route) => route.name)).toEqual([
        ETabMarketRoutes.TabMarket,
      ]);
      expect(marketState?.index).toBe(0);
    },
  );

  it('delivers a fresh identity-only Swap prefill on each delivery of the same page payload', async () => {
    const navigation = renderSwapNotificationNavigator();
    const externalRequestId = 'external';
    const params = {
      ...swapNotificationParams,
      fromAmount: '100',
      swapPrefill: { requestId: externalRequestId },
    };

    await navigation.navigate(params);

    const firstRoute = navigation.getCurrentRoute();
    const firstParams = firstRoute?.params as
      | ITabSwapParamList[ETabSwapRoutes.TabSwap]
      | undefined;
    expect(firstRoute?.name).toBe(ETabSwapRoutes.TabSwap);
    expect(firstParams).toStrictEqual({
      tab: 'swap',
      swapTabNavigationId: firstParams?.swapPrefill?.requestId,
      swapPrefill: {
        requestId: expect.any(String),
        fromToken: {
          networkId: 'evm--1',
          contractAddress:
            swapNotificationParams.importFromToken.contractAddress,
          isNative: false,
        },
        toToken: {
          networkId: 'evm--1',
          contractAddress: swapNotificationParams.importToToken.contractAddress,
          isNative: false,
        },
      },
    });
    expect(firstParams?.swapPrefill?.requestId).not.toBe(externalRequestId);

    await navigation.navigate(params);

    const secondRoute = navigation.getCurrentRoute();
    const secondParams = secondRoute?.params as
      | ITabSwapParamList[ETabSwapRoutes.TabSwap]
      | undefined;
    expect(secondRoute?.key).toBe(firstRoute?.key);
    expect(secondParams).toStrictEqual({
      tab: 'swap',
      swapTabNavigationId: secondParams?.swapPrefill?.requestId,
      swapPrefill: {
        ...firstParams?.swapPrefill,
        requestId: expect.any(String),
      },
    });
    expect(secondParams?.swapPrefill?.requestId).not.toBe(
      firstParams?.swapPrefill?.requestId,
    );
  });

  it('gives each tab-only notification a new intent after clearing a prefill', async () => {
    const navigation = renderSwapNotificationNavigator();
    await navigation.navigate(swapNotificationParams);
    const pairPrefill = navigation.getSwapPrefill();
    if (!pairPrefill) {
      throw new OneKeyLocalError('The first notification did not prefill');
    }
    const pairRoute = navigation.getCurrentRoute();
    expect(pairRoute?.params).toMatchObject({
      swapTabNavigationId: pairPrefill.requestId,
    });

    await act(async () => retireSwapTabPrefill(pairPrefill));
    expect(navigation.getCurrentRoute()?.params).toMatchObject({
      tab: 'swap',
      swapPrefill: undefined,
      swapTabNavigationId: pairPrefill.requestId,
    });

    await navigation.navigate({ tab: 'swap', swapTabNavigationId: 'external' });
    const firstTabOnly = navigation.getCurrentRoute();
    expect(firstTabOnly?.key).toBe(pairRoute?.key);
    expect(firstTabOnly?.params).toStrictEqual({
      tab: 'swap',
      swapPrefill: undefined,
      swapTabNavigationId: expect.any(String),
    });
    expect(firstTabOnly?.params).not.toMatchObject({
      swapTabNavigationId: pairPrefill.requestId,
    });
    expect(firstTabOnly?.params).not.toMatchObject({
      swapTabNavigationId: 'external',
    });

    await navigation.navigate({ tab: 'swap' });
    expect(navigation.getCurrentRoute()?.params).not.toEqual(
      firstTabOnly?.params,
    );
  });

  it('retires a pending prefill when a newer tab-only notification arrives', async () => {
    const navigation = renderSwapNotificationNavigator();
    await navigation.navigate(swapNotificationParams);
    const pending = navigation.getSwapPrefill();
    if (!pending) {
      throw new OneKeyLocalError('The first notification did not prefill');
    }

    await navigation.navigate({ tab: 'stock' });
    expect(isSwapTabPrefillRetired(pending)).toBe(true);
    expect(navigation.getCurrentRoute()?.params).toStrictEqual({
      tab: 'stock',
      swapPrefill: undefined,
      swapTabNavigationId: expect.any(String),
    });
  });

  it('retires only the matching prefill', async () => {
    const navigation = renderSwapNotificationNavigator();
    await navigation.navigate(swapNotificationParams);
    const pending = navigation.getSwapPrefill();
    if (!pending) {
      throw new OneKeyLocalError('The first notification did not prefill');
    }
    await navigation.navigate(swapNotificationParams);
    const refreshed = navigation.getSwapPrefill();
    if (!refreshed) {
      throw new OneKeyLocalError('The second notification did not prefill');
    }

    await act(async () => retireSwapTabPrefill(pending));
    expect(isSwapTabPrefillRetired(refreshed)).toBe(false);
    expect(navigation.getSwapPrefill()).toBe(refreshed);
  });

  it('keeps the newer Swap tap when the earlier tap is waiting for a modal to close', async () => {
    const navigation = renderSwapNotificationNavigator();
    await act(async () => navigation.openModal());
    expect(navigation.getCurrentRoute()?.name).toBe(ERootRoutes.Modal);

    let finishDismiss = () => {};
    const dismiss = new Promise<void>((resolve) => {
      finishDismiss = resolve;
    });
    jest.mocked(timerUtils.wait).mockImplementationOnce(async (ms) => {
      expect(ms).toBe(100);
      await dismiss;
    });

    let earlierNavigation: ReturnType<typeof navigation.deliver> | undefined;
    await act(async () => {
      earlierNavigation = navigation.deliver(swapNotificationParams);
    });
    expect(navigation.getRootState().routes.map(({ name }) => name)).toEqual([
      ERootRoutes.Main,
    ]);

    const newerParams = {
      ...swapNotificationParams,
      importFromToken: swapNotificationParams.importToToken,
      importToToken: swapNotificationParams.importFromToken,
    };
    await navigation.navigate(newerParams);
    const newerRoute = navigation.getCurrentRoute();
    expect(newerRoute?.params).toMatchObject({
      swapPrefill: {
        fromToken: {
          contractAddress: newerParams.importFromToken.contractAddress,
        },
      },
    });

    await act(async () => {
      finishDismiss();
      await earlierNavigation;
    });

    expect(navigation.getCurrentRoute()?.params).toStrictEqual(
      newerRoute?.params,
    );
  });

  it.each([
    ['tab-only', { tab: 'stock' }],
    [
      'inconsistent network',
      { ...swapNotificationParams, importNetworkId: 'evm--56' },
    ],
    [
      'missing destination',
      { ...swapNotificationParams, importToToken: undefined },
    ],
  ])(
    'continues navigation with %s without reusing the previous pair',
    async (_case, params) => {
      const navigation = renderSwapNotificationNavigator();

      await navigation.navigate(swapNotificationParams);
      await navigation.navigate(params);

      const route = navigation.getCurrentRoute();
      expect(route?.name).toBe(ETabSwapRoutes.TabSwap);
      expect(route?.params).toStrictEqual({
        tab: params.tab,
        swapPrefill: undefined,
        swapTabNavigationId: expect.any(String),
      });
    },
  );
});
