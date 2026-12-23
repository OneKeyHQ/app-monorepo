/** @jest-environment jsdom */
// Where a user lands who opens a pair from another tab and closes it again. The
// routers are React Navigation's own, and so are the app's functions that switch
// tabs, close overlays and open modals.

import type { ComponentType } from 'react';
import { useEffect, useRef } from 'react';

import {
  BaseNavigationContainer,
  StackRouter,
  TabRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useNavigationBuilder,
} from '@react-navigation/core';
import { act, render } from '@testing-library/react';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { EPerpPageEnterSource } from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import {
  EModalRoutes,
  ERootRoutes,
  ETabHomeRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

import {
  exitPerpPairModal,
  getIsPerpPairOverOtherTab,
  mountPerpTab,
  openPerpPairFromModal,
} from '../../Perp/PerpTabLayout/perpTabLayoutState';
import { usePerpsNavigation } from '../hooks/usePerpsNavigation';

import type { ParamListBase, TabNavigationState } from '@react-navigation/core';

type IBuilderProps = Parameters<typeof useNavigationBuilder>[1];
type INavigator =
  typeof import('../../../../../components/src/layouts/Navigation/Navigator/NavigationContainer');
type IOpenPerps = ReturnType<typeof usePerpsNavigation>['navigateToPerpsAsync'];

const mockNavigationRef = createNavigationContainerRef<ParamListBase>();
const mockSetPendingInstrument = jest.fn<Promise<void>, []>();
let mockIsSimpleMode = true;
let mockIsTablet = false;

jest.mock('@react-navigation/native', () =>
  jest.requireActual<object>('@react-navigation/core'),
);
jest.mock('@onekeyhq/components', () => {
  const navigator = () => {
    const actual = jest.requireActual<INavigator>(
      '../../../../../components/src/layouts/Navigation/Navigator/NavigationContainer',
    );
    Object.assign(actual.rootNavigationRef, { current: mockNavigationRef });
    return actual;
  };
  return {
    Page: { Header: { usePageHeaderReloadOptions: () => ({}) } },
    Toast: { error: jest.fn() },
    closeAllTooltips: jest.fn(),
    getIsInPageTwoColumn: () => false,
    isNativeTablet: () => mockIsTablet,
    get rootNavigationRef() {
      return { current: mockNavigationRef };
    },
    resetAboveMainRoute: () => navigator().resetAboveMainRoute(),
    switchTab: (...args: Parameters<INavigator['switchTab']>) =>
      navigator().switchTab(...args),
    switchTabAsync: (...args: Parameters<INavigator['switchTabAsync']>) =>
      navigator().switchTabAsync(...args),
  };
});
jest.mock(
  '../../../../../components/src/hocs/Provider/hooks/useAppearanceTheme',
  () => ({}),
);
jest.mock(
  '../../../../../components/src/hocs/Provider/hooks/useProviderValue',
  () => ({}),
);
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      error: { log: jest.fn() },
      router: { switchTab: jest.fn(), switchTabDone: jest.fn() },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/utils/onboardingEntryGate', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/usePerpTabConfig', () => ({
  usePerpTabConfig: () => ({ perpDisabled: false, perpTabShowWeb: false }),
}));
jest.mock('@onekeyhq/kit/src/routes/LazyRootNavigators', () => ({
  preloadModalNavigator: () => Promise.resolve(),
}));
jest.mock('@onekeyhq/kit/src/views/Perp/router/simplePerpPages', () => ({
  MobilePerpSimpleMarketPage: { preload: () => Promise.resolve() },
}));
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/utils/perpsTradingUiMode',
  () => ({ isPerpsSimpleModeEnabled: async () => mockIsSimpleMode }),
);
jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/actions',
  () => ({ capturePerpsInstrumentChangeGuard: () => () => true }),
);
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      setPendingInitialTradeInstrument: () => mockSetPendingInstrument(),
      clearPendingInitialTradeInstrument: async () => undefined,
      changeActiveAsset: async () => undefined,
      getActiveTradeInstrumentTarget: async () => ({
        mode: 'perp',
        perpAsset: { coin: 'ETH' },
      }),
    },
  },
}));

function TestStack(props: IBuilderProps) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    StackRouter,
    props,
  );
  return (
    <NavigationContent>
      {state.routes.map(({ key }) => (
        <div key={key}>{descriptors[key].render()}</div>
      ))}
    </NavigationContent>
  );
}

// Tabs mount on their first visit, or when they are preloaded, as in the app.
function TestTabs(props: IBuilderProps) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    TabRouter,
    props,
  );
  const { preloadedRouteKeys } = state as TabNavigationState<ParamListBase>;
  const mounted = useRef(new Set<string>());
  [state.routes[state.index].key, ...preloadedRouteKeys].forEach((key) =>
    mounted.current.add(key),
  );
  return (
    <NavigationContent>
      {state.routes
        .filter(({ key }) => mounted.current.has(key))
        .map(({ key }) => (
          <div key={key}>{descriptors[key].render()}</div>
        ))}
    </NavigationContent>
  );
}

type ITestNavigator = Record<'Navigator' | 'Screen', ComponentType<any>>;
const Stack = createNavigatorFactory(TestStack)() as ITestNavigator;
const Tabs = createNavigatorFactory(TestTabs)() as ITestNavigator;

const createStack = (pages: Record<string, ComponentType>) =>
  function PageStack() {
    return (
      <Stack.Navigator>
        {Object.entries(pages).map(([name, component]) => (
          <Stack.Screen key={name} name={name} component={component} />
        ))}
      </Stack.Navigator>
    );
  };

let openPerps: IOpenPerps;
let pair: ReturnType<typeof useAppNavigation>;
const createEntryPage = (source?: EPerpPageEnterSource) =>
  function EntryPage() {
    const { navigateToPerpsAsync } = usePerpsNavigation(source);
    useEffect(() => {
      openPerps = navigateToPerpsAsync;
    }, [navigateToPerpsAsync]);
    return null;
  };
function PairPage() {
  const navigation = useAppNavigation();
  useEffect(() => {
    pair = navigation;
    mountPerpTab();
  }, [navigation]);
  return null;
}
const EmptyPage = () => null;

const MARKET_HOME = createEntryPage();
const TOKEN_PAGE = createEntryPage(EPerpPageEnterSource.MarketBanner);
const SEARCH_PAGE = createEntryPage(EPerpPageEnterSource.UniversalSearch);
const NOTIFICATIONS = createEntryPage(EPerpPageEnterSource.Notification);

const TAB_PAGES = {
  [ETabRoutes.Home]: createStack({ [ETabHomeRoutes.TabHome]: EmptyPage }),
  [ETabRoutes.Market]: createStack({
    [ETabMarketRoutes.TabMarket]: MARKET_HOME,
    [ETabMarketRoutes.MarketDetailV2]: TOKEN_PAGE,
  }),
  [ETabRoutes.Perp]: createStack({ [ETabRoutes.Perp]: EmptyPage }),
};
const renderTabs = () => (
  <Tabs.Navigator>
    {Object.entries(TAB_PAGES).map(([name, component]) => (
      <Tabs.Screen key={name} name={name} component={component} />
    ))}
  </Tabs.Navigator>
);
const MODAL_PAGES = createStack({
  [EModalRoutes.UniversalSearchModal]: SEARCH_PAGE,
  [EModalRoutes.NotificationsModal]: NOTIFICATIONS,
  [EModalRoutes.PerpModal]: createStack({
    [EModalPerpRoutes.MobilePerpSimpleMarket]: PairPage,
    [EModalPerpRoutes.MobilePerpSimpleOrder]: PairPage,
  }),
});

function getShown() {
  const { routes, index } = mockNavigationRef.getRootState();
  const tabs = routes.find(({ name }) => name === ERootRoutes.Main)?.state;
  const tab = tabs?.routes[tabs.index ?? 0];
  return {
    tab: tab?.name,
    pages: tab?.state?.routes.map(({ name }) => name),
    overlay:
      routes[index].name === ERootRoutes.Main
        ? undefined
        : mockNavigationRef.getCurrentRoute(),
  };
}

// Every tab the user gets to see, in the order of their appearance.
let shownTabs: (string | undefined)[] = [];
// What the live data of Perps, which listens to the root state, was last told.
let isPerpsInUse = false;
function tapBottomBar(tab: ETabRoutes) {
  act(() => mockNavigationRef.navigate(ERootRoutes.Main, { screen: tab }));
  shownTabs = [tab];
}
const openTokenPage = () =>
  act(() =>
    mockNavigationRef.navigate(ERootRoutes.Main, {
      screen: ETabRoutes.Market,
      params: { screen: ETabMarketRoutes.MarketDetailV2 },
    }),
  );
const openModal = (screen: EModalRoutes) =>
  act(() => mockNavigationRef.navigate(ERootRoutes.Modal, { screen }));
const settle = () => act(() => jest.advanceTimersByTimeAsync(2000));
async function openPair(coin: string, options?: { dismissOverlays: boolean }) {
  act(() => {
    void openPerps(coin, options);
  });
  await settle();
}

const HOME_TAB = {
  tab: ETabRoutes.Home,
  pages: [ETabHomeRoutes.TabHome],
  overlay: undefined,
};
const MARKET_TAB = {
  tab: ETabRoutes.Market,
  pages: [ETabMarketRoutes.TabMarket],
  overlay: undefined,
};
const TOKEN = {
  ...MARKET_TAB,
  pages: [ETabMarketRoutes.TabMarket, ETabMarketRoutes.MarketDetailV2],
};
const PERPS_TAB = {
  tab: ETabRoutes.Perp,
  pages: [ETabRoutes.Perp],
  overlay: undefined,
};
const pairOf = (coin: string) =>
  expect.objectContaining({
    name: EModalPerpRoutes.MobilePerpSimpleMarket,
    params: expect.objectContaining({ coin }) as object,
  }) as object;

beforeEach(() => {
  jest.useFakeTimers();
  mockIsSimpleMode = true;
  mockIsTablet = false;
  mockSetPendingInstrument.mockReset().mockResolvedValue(undefined);
  render(
    <BaseNavigationContainer
      ref={mockNavigationRef}
      onStateChange={() => {
        const { tab } = getShown();
        if (shownTabs.at(-1) !== tab) shownTabs.push(tab);
        isPerpsInUse = getIsPerpPairOverOtherTab();
      }}
    >
      <Stack.Navigator>
        <Stack.Screen name={ERootRoutes.Main}>{renderTabs}</Stack.Screen>
        <Stack.Screen name={ERootRoutes.Modal} component={MODAL_PAGES} />
      </Stack.Navigator>
    </BaseNavigationContainer>,
  );
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('a pair of the simple mode on a phone', () => {
  it.each([
    {
      from: 'the search on the wallet',
      enter: () => {
        tapBottomBar(ETabRoutes.Home);
        openModal(EModalRoutes.UniversalSearchModal);
      },
      options: { dismissOverlays: true },
      origin: HOME_TAB,
    },
    {
      from: 'the search on Market',
      enter: () => {
        tapBottomBar(ETabRoutes.Market);
        openTokenPage();
        openModal(EModalRoutes.UniversalSearchModal);
      },
      options: { dismissOverlays: true },
      origin: TOKEN,
    },
    {
      from: 'the list on Market',
      enter: () => tapBottomBar(ETabRoutes.Market),
      origin: MARKET_TAB,
    },
    {
      from: 'a token page',
      enter: () => {
        tapBottomBar(ETabRoutes.Market);
        openTokenPage();
      },
      origin: TOKEN,
    },
  ])('returns to $from', async ({ enter, options, origin }) => {
    enter();
    await openPair('ETH', options);
    expect(getShown()).toEqual({ ...origin, overlay: pairOf('ETH') });
    expect(isPerpsInUse).toBe(true);

    // Its close button, and the app itself after an order.
    act(() => pair.popStack());
    await settle();
    expect(getShown()).toEqual(origin);
    expect(isPerpsInUse).toBe(false);

    // The gesture that pulls it down, and the back key of Android.
    enter();
    await openPair('ETH', options);
    act(() => mockNavigationRef.goBack());
    await settle();
    expect(getShown()).toEqual(origin);
    expect(isPerpsInUse).toBe(false);
    expect(shownTabs).toEqual([origin.tab]);
  });

  it('returns step by step after another pair was picked in it', async () => {
    tapBottomBar(ETabRoutes.Market);
    openTokenPage();
    await openPair('ETH');
    act(() => openPerpPairFromModal(pair, { coin: 'BTC' }));
    expect(getShown()).toEqual({ ...TOKEN, overlay: pairOf('BTC') });

    act(() => mockNavigationRef.goBack());
    expect(getShown()).toEqual(TOKEN);
    act(() => mockNavigationRef.goBack());
    await settle();
    expect(getShown()).toEqual(MARKET_TAB);
  });

  it('leaves the user on the tab they tap', async () => {
    const pending = Promise.withResolvers<void>();
    mockSetPendingInstrument.mockReturnValueOnce(pending.promise);
    tapBottomBar(ETabRoutes.Market);
    await openPair('ETH');
    tapBottomBar(ETabRoutes.Home);
    await act(async () => pending.resolve());
    await settle();
    expect(getShown()).toEqual(HOME_TAB);

    tapBottomBar(ETabRoutes.Market);
    await openPair('ETH');
    act(() => mockNavigationRef.goBack());
    tapBottomBar(ETabRoutes.Home);
    await settle();
    expect(getShown()).toEqual(HOME_TAB);
  });

  it('mounts the Perps tab behind it for its live data', async () => {
    const getPerpTab = () =>
      mockNavigationRef
        .getRootState()
        .routes[0].state?.routes.find(({ name }) => name === ETabRoutes.Perp);
    tapBottomBar(ETabRoutes.Market);
    expect(getPerpTab()?.state).toBeUndefined();
    await openPair('ETH');
    expect(getPerpTab()?.state).toBeDefined();
    expect(getShown()).toEqual({ ...MARKET_TAB, overlay: pairOf('ETH') });
    expect(shownTabs).toEqual([ETabRoutes.Market]);
  });

  it('goes on in the Perps tab when the simple mode is left in it', async () => {
    tapBottomBar(ETabRoutes.Market);
    await openPair('ETH');
    act(() => exitPerpPairModal(pair.popStack));
    await settle();
    expect(getShown()).toEqual(PERPS_TAB);
  });

  it('stays on the tab they tap while the simple mode is left', async () => {
    tapBottomBar(ETabRoutes.Market);
    await openPair('ETH');
    act(() => exitPerpPairModal(pair.popStack));
    tapBottomBar(ETabRoutes.Home);
    await settle();
    expect(getShown()).toEqual(HOME_TAB);
  });
});

describe('the Perps tab comes up first, as before', () => {
  it('for a tablet, which shows a pair in that tab', async () => {
    mockIsTablet = true;
    tapBottomBar(ETabRoutes.Market);
    await openPair('ETH');
    expect(getShown()).toEqual({ ...PERPS_TAB, overlay: pairOf('ETH') });
  });

  it('for a notification, which comes from no page', async () => {
    tapBottomBar(ETabRoutes.Home);
    openModal(EModalRoutes.NotificationsModal);
    await openPair('ETH', { dismissOverlays: true });
    expect(getShown()).toEqual({ ...PERPS_TAB, overlay: pairOf('ETH') });
    act(() => mockNavigationRef.goBack());
    expect(getShown()).toEqual(PERPS_TAB);
  });

  it('for the professional mode, which has no page for a pair', async () => {
    mockIsSimpleMode = false;
    tapBottomBar(ETabRoutes.Market);
    await openPair('ETH');
    expect(getShown()).toEqual(PERPS_TAB);
  });
});
