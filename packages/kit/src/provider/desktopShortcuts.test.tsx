/** @jest-environment jsdom */
// What the shortcuts of the desktop app do, from the message of the main
// process to the page the person ends up on. The routers and their guards are
// React Navigation's own, the overlay store is the real one, and so are the
// hooks that answer the keys.

import type { ComponentType } from 'react';
import { useRef, useState } from 'react';

import { overlayStore } from '@onekeyfe/react-native-native-overlay';
import {
  BaseNavigationContainer,
  StackRouter,
  TabRouter,
  createNavigatorFactory,
  useIsFocused,
  useNavigation,
  useNavigationBuilder,
  usePreventRemove,
} from '@react-navigation/core';
import { act, render } from '@testing-library/react';
import { isEqual } from 'lodash';

import type { IDialogShowProps } from '@onekeyhq/components/src/composite/Dialog/type';
import { ipcMessageKeys } from '@onekeyhq/desktop/app/config';
import {
  EMarketHomeEntrySource,
  resetMarketHomeEntryState,
  takeMarketHomeEntry,
} from '@onekeyhq/shared/src/logger/scopes/market/marketHomeEntry';
import {
  EAccountManagerStacksRoutes,
  EChainSelectorPages,
  EDiscoveryModalRoutes,
  EFullScreenPushRoutes,
  EModalRoutes,
  EModalSettingRoutes,
  EOnboardingV2Routes,
  ERootRoutes,
  ETabDiscoveryRoutes,
  ETabHomeRoutes,
  ETabRoutes,
  EWebViewRoutes,
} from '@onekeyhq/shared/src/routes';
import { EModalBulkExportHistoryRoutes } from '@onekeyhq/shared/src/routes/bulkExportHistory';
import { EUniversalSearchPages } from '@onekeyhq/shared/src/routes/universalSearch';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import useAppNavigation from '../hooks/useAppNavigation';
import { useGlobalShortcuts } from '../hooks/useGlobalShortcuts.desktop';
import { useShortcutsOnRouteFocused } from '../hooks/useShortcutsOnRouteFocused.desktop';
import { useDiscoveryShortcuts } from '../views/Discovery/hooks/useShortcuts.desktop';
import { SUPPORT_PANEL_ID } from '../views/Intercom/client/supportPanel';
import { usePerpPageShortcuts } from '../views/PerpTrade/pages/PageWebviewPerpTrade';

import { useDesktopEvents } from './Bootstrap';

type IBuilderProps = Parameters<typeof useNavigationBuilder>[1];
type INavigator =
  typeof import('../../../components/src/layouts/Navigation/Navigator/NavigationContainer');
type IShortcutHooks =
  typeof import('../../../components/src/hooks/useShortcuts');

// Every effect that is not a route, in the order it happened.
let mockEffects: string[] = [];
function mockDo(effect: string) {
  return () => {
    mockEffects.push(effect);
  };
}
const mockForms: unknown[] = [];
// The browser tab in front shows a site, or a new tab page.
let mockIsSiteShown = true;
const mockDialogs: IDialogShowProps[] = [];

jest.mock('@react-navigation/native', () =>
  jest.requireActual<object>('@react-navigation/core'),
);
jest.mock('@onekeyhq/components', () => {
  const navigator = () =>
    jest.requireActual<INavigator>(
      '../../../components/src/layouts/Navigation/Navigator/NavigationContainer',
    );
  const hooks = () =>
    jest.requireActual<IShortcutHooks>(
      '../../../components/src/hooks/useShortcuts',
    );
  const actual: Record<string, unknown> = {
    Dialog: { show: (props: IDialogShowProps) => mockDialogs.push(props) },
    Page: { Header: { usePageHeaderReloadOptions: () => ({}) } },
    closeAllTooltips: () => undefined,
    getFormInstances: () => mockForms,
    getLastBrowserRoute: () => 'MultiTabBrowser',
    useClipboard: () => ({ copyText: mockDo('copy URL') }),
  };
  return new Proxy(actual, {
    get: (target, name: string) =>
      target[name] ??
      navigator()[name as keyof INavigator] ??
      hooks()[name as keyof IShortcutHooks],
  });
});
jest.mock(
  '../../../components/src/hocs/Provider/hooks/useAppearanceTheme',
  () => ({}),
);
jest.mock(
  '../../../components/src/hocs/Provider/hooks/useProviderValue',
  () => ({}),
);
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: { formatMessage: ({ id }: { id: string }) => id },
    onLocaleChange: () => undefined,
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true, isDev: false },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { router: { switchTab: jest.fn(), switchTabDone: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    CreateNewBrowserTab: 'new browser tab',
    ShowFindInWebPage: 'find in page',
  },
  appEventBus: { emit: (event: string) => mockDo(event)() },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/perps', () => ({
  perpsCommonConfigPersistAtom: {
    get: async () => ({ perpConfigLoaded: true, perpConfigCommon: {} }),
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  useAppIsLockedAtom: () => [false],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserTabActions: () => ({
    current: { closeWebTab: mockDo('close browser tab') },
  }),
}));
jest.mock('../views/Discovery/hooks/useWebTabs', () => ({
  useActiveTabId: () => ({ activeTabId: 'tab-1' }),
  useWebTabs: () => ({
    tabs: [{ id: 'tab-1', url: 'https://example.com' }],
  }),
}));
jest.mock('../views/Discovery/utils/explorerUtils', () => ({
  webviewRefs: {
    'tab-1': {
      innerRef: {
        getClientRects: () => (mockIsSiteShown ? [{}] : []),
        getURL: () => 'https://example.com',
        goBack: mockDo('site back'),
        goForward: mockDo('site forward'),
        reload: () => mockIsSiteShown && mockDo('reload site')(),
      },
    },
  },
}));
jest.mock('../utils/onboardingEntryGate', () => ({}));
// Jest looks for the plain file, the desktop app for this one.
jest.mock(
  './runShortcut',
  () => jest.requireActual<object>('./runShortcut.desktop'),
  { virtual: true },
);

// What else Bootstrap and the web Perps page load, none of it for a shortcut.
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/onboarding', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/prime', () => ({}));
jest.mock('@onekeyhq/kit/src/views/Intercom/client', () => ({}));
jest.mock('@onekeyhq/shared/src/appUpdate', () => ({}));
jest.mock('@onekeyhq/shared/src/errors/utils/errorToastUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () => ({}));
jest.mock('@onekeyhq/shared/src/modules/NetworkThrottle', () => ({}));
jest.mock('@onekeyhq/shared/src/performance', () => ({}));
jest.mock(
  '@onekeyhq/shared/src/performance/collectors/jsBlockCollector',
  () => ({}),
);
jest.mock('@onekeyhq/shared/src/performance/enabled', () => ({}));
jest.mock(
  '@onekeyhq/shared/src/storage/instance/devSettingSyncStorageInstance',
  () => ({}),
);
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/resetUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/utils/debug/debugUtils', () => ({}));
jest.mock('../background/instance/backgroundApiProxy', () => ({}));
jest.mock('../components/AccountSelector', () => ({}));
jest.mock('../components/AccountSelector/AccountSelectorProvider', () => ({}));
jest.mock('../components/AppUpdate', () => ({}));
jest.mock('../components/AppUpdate/useDesktopUpdateMenu', () => ({
  useDesktopUpdateMenu: () => () => undefined,
}));
jest.mock('../components/MultipleClickStack', () => ({}));
jest.mock('../components/TabPageHeader', () => ({}));
jest.mock('../hooks/useHandleAppStateActive', () => ({}));
jest.mock('../hooks/useOnLock', () => ({
  useOnLock: () => () => undefined,
}));
jest.mock('../hooks/usePerpFeatureGuard', () => ({}));
jest.mock('../hooks/usePromiseResult', () => ({}));
jest.mock('../hooks/useRunAfterTokensDone', () => ({}));
jest.mock('../hooks/useTrayDataProvider', () => ({}));
jest.mock(
  '../states/jotai/contexts/tokenList/cells/ownerCacheInvalidation',
  () => ({ registerHomeTokenListOwnerCacheInvalidation: () => undefined }),
);
jest.mock('../utils/swrCacheMutationInvalidation', () => ({
  registerSwrCacheMutationInvalidation: () => undefined,
}));
jest.mock('../views/Discovery/components/HeaderRightToolBar', () => ({}));
jest.mock('../views/Perp/pages/ExtPerp', () => ({}));
jest.mock('../views/PerpTrade/components/WebviewPerpTradeWebView', () => ({}));
jest.mock('../views/Swap/utils/swapTokenSelectorCacheInvalidation', () => ({
  registerSwapTokenSelectorCacheInvalidation: () => undefined,
}));
jest.mock('./preloadComponents', () => ({}));
jest.mock('./showAboutDialog', () => ({}));
jest.mock('./useIPadMainMenu', () => ({}));

const { RouterEventProvider, rootNavigationRef } =
  jest.requireActual<INavigator>(
    '../../../components/src/layouts/Navigation/Navigator/NavigationContainer',
  );
const { shortcutBlocker, useShortcuts } = jest.requireActual<IShortcutHooks>(
  '../../../components/src/hooks/useShortcuts',
);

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

// The column of the browser in the side bar.
const BROWSER: string[] = [ETabRoutes.Discovery, ETabRoutes.MultiTabBrowser];
function BrowserColumn() {
  useDiscoveryShortcuts();
  useShortcuts(undefined, (event) => {
    if (event === EShortcutEvents.ReOpenLastClosedTab) mockDo('last tab')();
  });
  return null;
}

// A tab stays mounted once it was visited, as in the app.
function TestTabs(props: IBuilderProps) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    TabRouter,
    props,
  );
  const visited = useRef(new Set<string>());
  visited.current.add(state.routes[state.index].key);
  return (
    <NavigationContent>
      {BROWSER.includes(state.routes[state.index].name) ? (
        <BrowserColumn />
      ) : null}
      {state.routes
        .filter(({ key }) => visited.current.has(key))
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

const EmptyPage = () => null;

function useAccountSelector(scene: string) {
  const navigation = useAppNavigation();
  useShortcutsOnRouteFocused(EShortcutEvents.AccountSelector, () => {
    mockDo(`accounts of ${scene}`)();
    navigation.pushModal(EModalRoutes.AccountManagerStacks, {
      screen: EAccountManagerStacksRoutes.AccountSelectorStack,
    });
  });
}

function HomePage() {
  const navigation = useAppNavigation();
  useAccountSelector('the wallet');
  useShortcutsOnRouteFocused(EShortcutEvents.NetworkSelector, () => {
    navigation.pushModal(EModalRoutes.ChainSelectorModal, {
      screen: EChainSelectorPages.UnifiedNetworkSelector,
    });
  });
  useShortcutsOnRouteFocused(
    EShortcutEvents.CopyAddressOrUrl,
    mockDo('copy address'),
  );
  return null;
}

function OtherSelector() {
  useAccountSelector('the rewards');
  return null;
}
function ReferPage() {
  useAccountSelector('the header');
  return <OtherSelector />;
}

// The start page of the browser, also on a new tab. Its search field takes the
// focus only while the page is in front. The others stay mounted.
function StartPage() {
  const isInFront = useRef(false);
  isInFront.current = useIsFocused();
  useShortcuts(EShortcutEvents.NewTab, () => {
    setTimeout(() => isInFront.current && mockDo('search field')(), 200);
  });
  return null;
}

function BrowserPage() {
  useShortcutsOnRouteFocused(
    EShortcutEvents.AddOrRemoveBookmark,
    mockDo('bookmark'),
  );
  useShortcutsOnRouteFocused(EShortcutEvents.PinOrUnpinTab, mockDo('pin'));
  useShortcutsOnRouteFocused(
    EShortcutEvents.ChangeCurrentTabUrl,
    mockDo('address field'),
  );
  return mockIsSiteShown ? null : <StartPage />;
}

function WebPerpsPage() {
  const webviewRef = useRef({ reload: mockDo('reload site') } as never);
  usePerpPageShortcuts({ webviewRef });
  return null;
}

function TaskListPage() {
  useAccountSelector('the task list');
  return null;
}

// A page that asks before it lets itself be closed.
let isGuarded = false;
let leavePage: (() => void) | undefined;
let askedToLeave = 0;
function GuardedPage() {
  const navigation = useNavigation();
  const [isOn, setIsOn] = useState(isGuarded);
  usePreventRemove(isOn, ({ data }) => {
    askedToLeave += 1;
    leavePage = () => {
      setIsOn(false);
      navigation.dispatch(data.action);
    };
  });
  return null;
}

const TAB_PAGES = {
  [ETabRoutes.Home]: createStack({ [ETabHomeRoutes.TabHome]: HomePage }),
  [ETabRoutes.Market]: EmptyPage,
  [ETabRoutes.Swap]: EmptyPage,
  [ETabRoutes.Perp]: EmptyPage,
  [ETabRoutes.Earn]: EmptyPage,
  [ETabRoutes.ReferFriends]: createStack({ Refer: ReferPage }),
  [ETabRoutes.DeviceManagement]: EmptyPage,
  [ETabRoutes.Discovery]: StartPage,
  [ETabRoutes.MultiTabBrowser]: createStack({
    [ETabDiscoveryRoutes.TabDiscovery]: BrowserPage,
  }),
  [ETabRoutes.WebviewPerpTrade]: WebPerpsPage,
};
function MainPage() {
  useGlobalShortcuts();
  return (
    <Tabs.Navigator>
      {Object.entries(TAB_PAGES).map(([name, component]) => (
        <Tabs.Screen key={name} name={name} component={component} />
      ))}
    </Tabs.Navigator>
  );
}
const MODAL_PAGES = createStack({
  [EModalRoutes.SendModal]: createStack({
    First: EmptyPage,
    Second: GuardedPage,
  }),
  [EModalRoutes.SettingModal]: createStack({
    [EModalSettingRoutes.SettingListModal]: EmptyPage,
    [EModalSettingRoutes.SettingCurrencyModal]: EmptyPage,
  }),
  [EModalRoutes.UniversalSearchModal]: createStack({
    [EUniversalSearchPages.UniversalSearch]: EmptyPage,
  }),
  [EModalRoutes.DiscoveryModal]: createStack({
    [EDiscoveryModalRoutes.SearchModal]: EmptyPage,
    [EDiscoveryModalRoutes.HistoryListModal]: EmptyPage,
    [EDiscoveryModalRoutes.BookmarkListModal]: EmptyPage,
  }),
  [EModalRoutes.AccountManagerStacks]: createStack({
    [EAccountManagerStacksRoutes.AccountSelectorStack]: EmptyPage,
    [EAccountManagerStacksRoutes.BatchCreateAccountForm]: EmptyPage,
  }),
  [EModalRoutes.ChainSelectorModal]: createStack({
    [EChainSelectorPages.UnifiedNetworkSelector]: EmptyPage,
  }),
  [EModalRoutes.BulkExportHistoryModal]: createStack({
    [EModalBulkExportHistoryRoutes.BulkExportHistoryTaskList]: TaskListPage,
  }),
});
function DesktopEvents() {
  useDesktopEvents();
  return null;
}

type IRouteState = {
  index?: number;
  routes: { name: string; state?: IRouteState }[];
};
const getPath = (route?: IRouteState['routes'][number]): string[] =>
  route
    ? [route.name, ...getPath(route.state?.routes[route.state.index ?? 0])]
    : [];

// The tab in front or behind, and the page of every window above it.
function getShown() {
  const [main, ...windows] = (
    rootNavigationRef.current?.getRootState() as IRouteState
  ).routes;
  return {
    tab: getPath(main)[1],
    windows: windows.map((route) => getPath(route).at(-1)),
  };
}

type IListener = (...args: unknown[]) => void;
const listeners = new Map<string, Set<IListener>>();
const listen = (channel: string, listener: IListener) => {
  const all = listeners.get(channel) ?? new Set<IListener>();
  listeners.set(channel, all.add(listener));
  return () => all.delete(listener);
};
// Every state the person got to see since the last press.
let seen: ReturnType<typeof getShown>[] = [];
const settle = () => act(() => jest.advanceTimersByTimeAsync(1000));
async function send(channel: string, ...args: unknown[]) {
  // One task of its own for each message.
  await act(async () => {
    [...(listeners.get(channel) ?? [])].forEach((listener) =>
      listener(...args),
    );
  });
}
async function press(...keys: EShortcutEvents[]) {
  seen = [];
  for (const key of keys) {
    await send(ipcMessageKeys.APP_SHORTCUT, key);
  }
  await settle();
}
async function pressSettings({ isWindowVisible = true } = {}) {
  seen = [];
  await send(ipcMessageKeys.APP_OPEN_SETTINGS, isWindowVisible);
  await settle();
}

const goTo = (tab: ETabRoutes) =>
  act(() =>
    rootNavigationRef.current?.navigate(
      ERootRoutes.Main,
      { screen: tab },
      { pop: true },
    ),
  );
const open = (route: ERootRoutes, screen: string, page?: string) =>
  act(() =>
    rootNavigationRef.current?.navigate(route, {
      screen,
      params: { screen: page },
    }),
  );
// A window with a second page in it, as one gets by going on in the first.
function openModal() {
  open(ERootRoutes.Modal, EModalRoutes.SendModal, 'First');
  open(ERootRoutes.Modal, EModalRoutes.SendModal, 'Second');
}
const MODAL = ['Second'];

const uncovers: (() => void)[] = [];
function showOverlay(...request: Parameters<typeof overlayStore.request>) {
  const { id } = overlayStore.request(...request);
  uncovers.push(() => overlayStore.finalize(id));
}
const uncover = () => uncovers.splice(0).forEach((remove) => remove());

// A. They lead somewhere.
const TAB_KEYS: [EShortcutEvents, ETabRoutes][] = [
  [EShortcutEvents.TabWallet, ETabRoutes.Home],
  [EShortcutEvents.TabMarket, ETabRoutes.Market],
  [EShortcutEvents.TabSwap, ETabRoutes.Swap],
  [EShortcutEvents.TabPerps, ETabRoutes.Perp],
  [EShortcutEvents.TabEarn, ETabRoutes.Earn],
  [EShortcutEvents.TabReferAFriend, ETabRoutes.ReferFriends],
  [EShortcutEvents.TabBrowser, ETabRoutes.MultiTabBrowser],
  [EShortcutEvents.TabMyOneKey, ETabRoutes.DeviceManagement],
];
const WINDOW_KEYS: [EShortcutEvents, string, ETabRoutes][] = [
  [
    EShortcutEvents.UniversalSearch,
    EUniversalSearchPages.UniversalSearch,
    ETabRoutes.Home,
  ],
  [
    EShortcutEvents.ViewHistory,
    EDiscoveryModalRoutes.HistoryListModal,
    ETabRoutes.MultiTabBrowser,
  ],
  [
    EShortcutEvents.ViewBookmark,
    EDiscoveryModalRoutes.BookmarkListModal,
    ETabRoutes.Discovery,
  ],
  [
    EShortcutEvents.AccountSelector,
    EAccountManagerStacksRoutes.AccountSelectorStack,
    ETabRoutes.Home,
  ],
  [
    EShortcutEvents.NetworkSelector,
    EChainSelectorPages.UnifiedNetworkSelector,
    ETabRoutes.Home,
  ],
];
// B. They only do something to the page in front.
const SITE_KEYS: [EShortcutEvents, string][] = [
  [EShortcutEvents.GoBackHistory, 'site back'],
  [EShortcutEvents.GoForwardHistory, 'site forward'],
  [EShortcutEvents.SearchInPage, 'find in page'],
  [EShortcutEvents.CopyAddressOrUrl, 'copy URL'],
  [EShortcutEvents.AddOrRemoveBookmark, 'bookmark'],
  [EShortcutEvents.PinOrUnpinTab, 'pin'],
  [EShortcutEvents.ChangeCurrentTabUrl, 'address field'],
];
const ALL_KEYS = Object.values(EShortcutEvents);

beforeEach(async () => {
  jest.useFakeTimers();
  listeners.clear();
  mockEffects = [];
  mockForms.length = 0;
  mockDialogs.length = 0;
  mockIsSiteShown = true;
  isGuarded = false;
  leavePage = undefined;
  askedToLeave = 0;
  resetMarketHomeEntryState();
  Object.assign(globalThis, {
    desktopApi: { on: listen, addIpcEventListener: listen },
    desktopApiProxy: {
      system: {
        quitApp: mockDo('quit app'),
        reload: mockDo('reload app'),
      },
    },
  });
  const routerEvents: Parameters<typeof RouterEventProvider>[0]['value'] = {
    current: [],
  };
  render(
    <RouterEventProvider value={routerEvents}>
      <BaseNavigationContainer
        ref={rootNavigationRef}
        onStateChange={(state) => {
          if (!isEqual(seen.at(-1), getShown())) seen.push(getShown());
          routerEvents.current.forEach((listener) => listener?.(state));
        }}
      >
        <Stack.Navigator>
          <Stack.Screen name={ERootRoutes.Main} component={MainPage} />
          <Stack.Screen name={ERootRoutes.Modal} component={MODAL_PAGES} />
          <Stack.Screen
            name={ERootRoutes.FullScreenPush}
            component={createStack({
              [EFullScreenPushRoutes.ActionCenter]: EmptyPage,
            })}
          />
          <Stack.Screen
            name={ERootRoutes.Onboarding}
            component={createStack({
              [EOnboardingV2Routes.OnboardingV2]: EmptyPage,
            })}
          />
          <Stack.Screen
            name={ERootRoutes.WebView}
            component={createStack({ [EWebViewRoutes.WebView]: EmptyPage })}
          />
        </Stack.Navigator>
        <DesktopEvents />
      </BaseNavigationContainer>
    </RouterEventProvider>,
  );
  // pushModal remembers the stack it used last, which was one of the test before.
  await press(EShortcutEvents.UniversalSearch);
  goTo(ETabRoutes.Home);
});
afterEach(() => {
  uncover();
  document.body.innerHTML = '';
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('nothing is open', () => {
  it.each(TAB_KEYS)('%s goes to its tab', async (key, tab) => {
    goTo(
      tab === ETabRoutes.Home ? ETabRoutes.MultiTabBrowser : ETabRoutes.Home,
    );
    await press(key);
    expect(seen).toEqual([{ tab, windows: [] }]);
  });

  it.each(WINDOW_KEYS)('%s opens its window', async (key, page, tab) => {
    goTo(tab);
    await press(key);
    expect(seen).toEqual([{ tab, windows: [page] }]);
  });

  it.each([
    ...SITE_KEYS,
    [EShortcutEvents.Refresh, 'reload site'],
    [EShortcutEvents.CloseTab, 'close browser tab'],
  ])('%s acts once on the site in front', async (key, effect) => {
    goTo(ETabRoutes.MultiTabBrowser);
    await press(key as EShortcutEvents);
    expect(mockEffects).toEqual([effect]);
  });

  it('Cmd+T reaches the start page in front, and no hidden one', async () => {
    goTo(ETabRoutes.Discovery);
    await press(EShortcutEvents.NewTab);
    goTo(ETabRoutes.Home);
    await press(EShortcutEvents.NewTab);
    expect(mockEffects).toEqual(['search field']);
    mockIsSiteShown = false;
    goTo(ETabRoutes.MultiTabBrowser);
    await press(EShortcutEvents.NewTab);
    expect(mockEffects).toEqual(['search field', 'search field']);
  });

  it('opens a new browser tab, and copies the address of the wallet', async () => {
    await press(EShortcutEvents.CopyAddressOrUrl);
    await press(EShortcutEvents.NewTab2);
    expect(mockEffects).toEqual(['copy address', 'new browser tab']);
    expect(getShown().tab).toBe(ETabRoutes.MultiTabBrowser);
  });
});

describe.each([
  ['a modal', openModal, MODAL],
  [
    'a full page',
    () => open(ERootRoutes.FullScreenPush, EFullScreenPushRoutes.ActionCenter),
    [EFullScreenPushRoutes.ActionCenter],
  ],
  [
    'the onboarding',
    () => open(ERootRoutes.Onboarding, EOnboardingV2Routes.OnboardingV2),
    [EOnboardingV2Routes.OnboardingV2],
  ],
  [
    'the web view page',
    () => open(ERootRoutes.WebView, EWebViewRoutes.WebView),
    [EWebViewRoutes.WebView],
  ],
])('%s is open', (_name, openWindow, windows) => {
  it.each(TAB_KEYS)('%s closes it and goes, in one step', async (key, tab) => {
    goTo(
      tab === ETabRoutes.Home ? ETabRoutes.MultiTabBrowser : ETabRoutes.Home,
    );
    openWindow();
    await press(key);
    // Perps looks up its page first, so its tab follows a moment later.
    expect(seen.at(-1)).toEqual({ tab, windows: [] });
    expect(seen).toHaveLength(key === EShortcutEvents.TabPerps ? 2 : 1);
  });

  it.each(WINDOW_KEYS)(
    '%s closes it and opens its own',
    async (key, page, tab) => {
      goTo(tab);
      openWindow();
      await press(key);
      expect(seen).toEqual([{ tab, windows: [page] }]);
    },
  );

  it('closes it for a new browser tab', async () => {
    openWindow();
    await press(EShortcutEvents.NewTab2);
    expect(getShown()).toEqual({
      tab: ETabRoutes.MultiTabBrowser,
      windows: [],
    });
    expect(mockEffects).toEqual(['new browser tab']);
  });

  it('keeps it when the key is for the page behind', async () => {
    openWindow();
    await press(EShortcutEvents.CopyAddressOrUrl);
    goTo(ETabRoutes.MultiTabBrowser);
    openWindow();
    for (const [key] of SITE_KEYS) {
      await press(key);
    }
    expect(mockEffects).toEqual([]);
    expect(getShown()).toEqual({ tab: ETabRoutes.MultiTabBrowser, windows });
  });

  it('keeps it when the page behind has no selector', async () => {
    goTo(ETabRoutes.Market);
    openWindow();
    await press(EShortcutEvents.AccountSelector);
    await press(EShortcutEvents.NetworkSelector);
    await press(EShortcutEvents.TabDeveloper);
    expect(getShown()).toEqual({ tab: ETabRoutes.Market, windows });
  });

  it('keeps it when nothing would follow', async () => {
    // The start page of the browser stays mounted behind the wallet.
    goTo(ETabRoutes.Discovery);
    goTo(ETabRoutes.Home);
    openWindow();
    await press(EShortcutEvents.NewTab);
    await press(EShortcutEvents.ReOpenLastClosedTab);
    await press(EShortcutEvents.ViewHistory);
    await press(EShortcutEvents.ViewBookmark);
    expect(getShown()).toEqual({ tab: ETabRoutes.Home, windows });

    // A site has no search field, and a new tab page no site.
    goTo(ETabRoutes.MultiTabBrowser);
    openWindow();
    await press(EShortcutEvents.NewTab);
    mockIsSiteShown = false;
    await press(EShortcutEvents.Refresh);
    expect(getShown()).toEqual({ tab: ETabRoutes.MultiTabBrowser, windows });
    expect(mockEffects).toEqual([]);
  });

  it('is all that Cmd+W closes over a site, and Cmd+R reloads the site', async () => {
    goTo(ETabRoutes.MultiTabBrowser);
    openWindow();
    await press(EShortcutEvents.CloseTab);
    expect(getShown()).toEqual({
      tab: ETabRoutes.MultiTabBrowser,
      windows: [],
    });
    expect(mockEffects).toEqual([]);

    openWindow();
    await press(EShortcutEvents.Refresh);
    goTo(ETabRoutes.WebviewPerpTrade);
    openWindow();
    await press(EShortcutEvents.Refresh);
    expect(getShown()).toEqual({
      tab: ETabRoutes.WebviewPerpTrade,
      windows: [],
    });
    expect(mockEffects).toEqual(['reload site', 'reload site']);
  });

  it('closes for the start page of the browser, and for the last closed tab', async () => {
    mockIsSiteShown = false;
    for (const tab of BROWSER) {
      goTo(tab as ETabRoutes);
      openWindow();
      await press(EShortcutEvents.NewTab);
      expect(getShown()).toEqual({ tab, windows: [] });
      openWindow();
      await press(EShortcutEvents.ReOpenLastClosedTab);
      expect(getShown()).toEqual({ tab, windows: [] });
    }
    expect(mockEffects).toEqual([
      'search field',
      'last tab',
      'search field',
      'last tab',
    ]);
  });

  it('closes for the settings', async () => {
    openWindow();
    await pressSettings();
    expect(getShown().windows).toEqual([EModalSettingRoutes.SettingListModal]);
  });
});

describe.each([
  ['a dialog', () => showOverlay({ level: 'modal' })],
  ['a password prompt', () => showOverlay({ level: 'secure' })],
  ['the lock screen', () => showOverlay({ level: 'lock' })],
  [
    'the window of a hardware wallet',
    () => void uncovers.push(shortcutBlocker.acquire()),
  ],
])('%s is in front', (_name, cover) => {
  it.each([ETabRoutes.Home, ETabRoutes.MultiTabBrowser])(
    'nothing happens on %s, with and without a modal under it',
    async (tab) => {
      goTo(tab);
      const forTheApp =
        tab === ETabRoutes.Home
          ? [EShortcutEvents.Refresh, EShortcutEvents.CloseTab]
          : [];
      const keys = ALL_KEYS.filter((key) => !forTheApp.includes(key));
      for (const windows of [[], MODAL]) {
        if (windows.length) openModal();
        cover();
        for (const key of keys) {
          await press(key);
        }
        await pressSettings();
        expect(mockEffects).toEqual([]);
        expect(getShown()).toEqual({ tab, windows });
        uncover();
      }
      await press(EShortcutEvents.TabMarket);
      expect(getShown()).toEqual({ tab: ETabRoutes.Market, windows: [] });
    },
  );
});

it('hides and reloads the app itself in every state, once', async () => {
  // The web Perps page was opened before and stays mounted.
  goTo(ETabRoutes.WebviewPerpTrade);
  goTo(ETabRoutes.Home);
  const pressBoth = async () => {
    mockEffects = [];
    await press(EShortcutEvents.CloseTab);
    await press(EShortcutEvents.Refresh);
    return mockEffects;
  };
  const both = ['quit app', 'reload app'];
  expect(await pressBoth()).toEqual(both);
  showOverlay({ level: 'lock' });
  expect(await pressBoth()).toEqual(both);
  uncover();
  openModal();
  expect(await pressBoth()).toEqual(both);
  expect(getShown().windows).toEqual(MODAL);
});

describe('a page that asks before it closes', () => {
  beforeEach(() => {
    isGuarded = true;
    openModal();
  });

  it('stays, is asked once, and ends the shortcut', async () => {
    for (const key of [
      EShortcutEvents.TabMarket,
      EShortcutEvents.UniversalSearch,
      EShortcutEvents.NewTab2,
    ]) {
      askedToLeave = 0;
      await press(key);
      expect(askedToLeave).toBe(1);
      expect(getShown()).toEqual({ tab: ETabRoutes.Home, windows: MODAL });
    }
    expect(mockEffects).toEqual([]);
  });

  it('closes with all its pages when the person lets it go, and no more', async () => {
    await press(EShortcutEvents.TabMarket);
    act(() => leavePage?.());
    await settle();
    expect(getShown()).toEqual({ tab: ETabRoutes.Home, windows: [] });
  });
});

describe('a form in the window was changed', () => {
  beforeEach(() => {
    openModal();
    mockForms.push({
      formState: { defaultValues: { amount: '' } },
      getValues: () => ({ amount: '1' }),
    });
  });

  it.each([
    [EShortcutEvents.TabMarket, { tab: ETabRoutes.Market, windows: [] }],
    [
      EShortcutEvents.UniversalSearch,
      {
        tab: ETabRoutes.Home,
        windows: [EUniversalSearchPages.UniversalSearch],
      },
    ],
  ])('%s asks once and goes on after the answer', async (key, shown) => {
    await press(key);
    expect(mockDialogs).toHaveLength(1);
    expect(getShown()).toEqual({ tab: ETabRoutes.Home, windows: MODAL });
    act(() => void mockDialogs[0].onConfirm?.({} as never));
    await settle();
    expect(getShown()).toEqual(shown);
  });

  it('is asked about for Cmd+W over a site too', async () => {
    goTo(ETabRoutes.MultiTabBrowser);
    openModal();
    await press(EShortcutEvents.CloseTab);
    expect(mockDialogs).toHaveLength(1);
    expect(getShown().windows).toEqual(MODAL);
  });

  it('is not asked about by a key that closes nothing', async () => {
    await press(EShortcutEvents.CopyAddressOrUrl);
    expect(mockDialogs).toHaveLength(0);
  });
});

describe('who answers', () => {
  it('a page in a window answers its own keys there', async () => {
    open(
      ERootRoutes.Modal,
      EModalRoutes.BulkExportHistoryModal,
      EModalBulkExportHistoryRoutes.BulkExportHistoryTaskList,
    );
    await press(EShortcutEvents.AccountSelector);
    expect(mockEffects).toEqual(['accounts of the task list']);
    expect(getShown().windows).toEqual([
      EModalBulkExportHistoryRoutes.BulkExportHistoryTaskList,
      EAccountManagerStacksRoutes.AccountSelectorStack,
    ]);
  });

  it('one of two selectors on a page answers', async () => {
    goTo(ETabRoutes.ReferFriends);
    await press(EShortcutEvents.AccountSelector);
    expect(mockEffects).toHaveLength(1);
    expect(getShown().windows).toHaveLength(1);
  });

  it.each(WINDOW_KEYS)(
    '%s leaves its own window alone',
    async (key, _, tab) => {
      goTo(tab);
      await press(key);
      const { windows } = getShown();
      const { key: routeKey } =
        rootNavigationRef.current?.getRootState().routes.at(-1) ?? {};
      await press(key);
      expect(getShown().windows).toEqual(windows);
      expect(rootNavigationRef.current?.getRootState().routes.at(-1)?.key).toBe(
        routeKey,
      );
    },
  );

  it('a key opens its page anew from another page of the same window', async () => {
    await press(EShortcutEvents.AccountSelector);
    open(
      ERootRoutes.Modal,
      EModalRoutes.AccountManagerStacks,
      EAccountManagerStacksRoutes.BatchCreateAccountForm,
    );
    expect(getShown().windows).toEqual([
      EAccountManagerStacksRoutes.BatchCreateAccountForm,
    ]);
    await press(EShortcutEvents.AccountSelector);
    expect(getShown().windows).toEqual([
      EAccountManagerStacksRoutes.AccountSelectorStack,
    ]);
  });

  it('the settings open once the window whose page opened one last is gone', async () => {
    open(
      ERootRoutes.Modal,
      EModalRoutes.BulkExportHistoryModal,
      EModalBulkExportHistoryRoutes.BulkExportHistoryTaskList,
    );
    await press(EShortcutEvents.AccountSelector);
    await pressSettings();
    expect(getShown().windows).toEqual([EModalSettingRoutes.SettingListModal]);
  });

  it('the settings close when their key is pressed again', async () => {
    await pressSettings();
    open(
      ERootRoutes.Modal,
      EModalRoutes.SettingModal,
      EModalSettingRoutes.SettingCurrencyModal,
    );
    await pressSettings();
    expect(getShown().windows).toEqual([]);

    // Shown again with the window that was hidden.
    await pressSettings();
    await pressSettings({ isWindowVisible: false });
    expect(getShown().windows).toEqual([EModalSettingRoutes.SettingListModal]);
  });

  it('no page does while the person types in the support panel beside it', async () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div id="${SUPPORT_PANEL_ID}"><textarea></textarea></div>`,
    );
    document.querySelector('textarea')?.focus();
    openModal();
    await press(EShortcutEvents.AccountSelector);
    expect(getShown().windows).toEqual(MODAL);
    goTo(ETabRoutes.MultiTabBrowser);
    for (const key of [
      ...SITE_KEYS.map(([siteKey]) => siteKey),
      EShortcutEvents.Refresh,
      EShortcutEvents.CloseTab,
    ]) {
      await press(key);
    }
    expect(mockEffects).toEqual([]);
    // Those of the app work from everywhere.
    await press(EShortcutEvents.ViewHistory);
    expect(getShown().windows).toEqual([
      EDiscoveryModalRoutes.HistoryListModal,
    ]);
  });
});

describe('what does not hold a shortcut back', () => {
  it.each([
    [
      'a popover beside its button',
      { level: 'modal' as const, blocking: false },
    ],
    [
      'the dialog of a page that lies under the modal',
      {
        level: 'modal' as const,
        scope: 'page' as const,
        hostKey: 'home',
        ownerKey: 'home',
      },
    ],
  ])('%s', async (_name, request) => {
    overlayStore.setPageVisible('home', false);
    showOverlay(request);
    await press(EShortcutEvents.TabMarket);
    expect(getShown().tab).toBe(ETabRoutes.Market);
    overlayStore.setPageVisible('home', true);
  });

  it('a dialog in the separate chart window', async () => {
    const chartWindow = document.implementation.createHTMLDocument();
    showOverlay({ level: 'modal' }, { getHostDocument: () => chartWindow });
    await press(EShortcutEvents.TabMarket);
    expect(getShown().tab).toBe(ETabRoutes.Market);
  });
});

it('follows keys that come right after each other', async () => {
  openModal();
  await press(EShortcutEvents.TabMarket, EShortcutEvents.TabSwap);
  expect(getShown()).toEqual({ tab: ETabRoutes.Swap, windows: [] });
  goTo(ETabRoutes.MultiTabBrowser);
  await press(EShortcutEvents.UniversalSearch, EShortcutEvents.UniversalSearch);
  expect(getShown().windows).toEqual([EUniversalSearchPages.UniversalSearch]);
  await press(EShortcutEvents.ViewHistory, EShortcutEvents.TabEarn);
  expect(getShown()).toEqual({ tab: ETabRoutes.Earn, windows: [] });
});

it('counts Cmd+2 as an entry to Market only when it leads there', async () => {
  openModal();
  await press(EShortcutEvents.TabMarket);
  expect(takeMarketHomeEntry()).toBe(EMarketHomeEntrySource.Shortcut);
  openModal();
  await press(EShortcutEvents.TabMarket);
  expect(getShown()).toEqual({ tab: ETabRoutes.Market, windows: [] });
  expect(takeMarketHomeEntry()).toBeUndefined();
});
