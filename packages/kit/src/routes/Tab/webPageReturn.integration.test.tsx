/** @jest-environment jsdom */
import type { PropsWithChildren, ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';
import { createStore } from 'jotai';

import { isNativeTablet } from '@onekeyhq/components';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  ERootRoutes,
  ETabDiscoveryRoutes,
  ETabHomeRoutes,
  ETabMarketRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';

import { useNotificationDappNavigation } from '../../provider/Container/NotificationHandlerContainer/NotificationDappNavigation';
import {
  useBrowserAction,
  useBrowserTabActions,
} from '../../states/jotai/contexts/discovery/actions';
import {
  ProviderJotaiContextDiscovery,
  activeTabIdAtom,
  browserDataReadyAtom,
  displayHomePageAtom,
  webTabsAtom,
} from '../../states/jotai/contexts/discovery/atoms';
import { MaximumNumberOfTabs } from '../../views/Discovery/config/Discovery.constants';
import Browser from '../../views/Discovery/pages/Browser/Browser.native';
import MobileTabListModal from '../../views/Discovery/pages/MobileTabListModal';

import {
  createPhoneNavigation,
  getShownPages,
  openOverlay,
  phoneNavigationRef,
  tapBottomBar,
} from './phoneNavigation.test-utils';

import type useAppNavigation from '../../hooks/useAppNavigation';
import type { IWebTab } from '../../views/Discovery/types';

let mockCloseButton: (() => void) | undefined;
let mockMinimize: (() => void) | undefined;
let mockCloseInTabList: ((webTabId: string) => void) | undefined;
const mockBackListeners = new Set<() => boolean>();
let actions: ReturnType<typeof useBrowserAction>['current'] | undefined;
let tabActions: ReturnType<typeof useBrowserTabActions>['current'] | undefined;
let openFromNotification: ((url: string) => void) | undefined;
let overlay: 'search' | 'tabList' = 'search';
let store: ReturnType<typeof createStore>;
let homeFlashes = 0;

const mockNavigationRef = phoneNavigationRef;

jest.mock('@react-navigation/native', () =>
  jest.requireActual<object>('@react-navigation/core'),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeAndroid: true },
}));
jest.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: () => undefined }) },
  BackHandler: {
    addEventListener: (_: string, listener: () => boolean) => {
      mockBackListeners.add(listener);
      return { remove: () => mockBackListeners.delete(listener) };
    },
  },
  StyleSheet: { create: (styles: object) => styles },
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: ({ children }: PropsWithChildren) => <div>{children}</div> },
  useSharedValue: (value: number) => ({ value }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    ...jest
      .requireActual<typeof import('./phoneNavigation.test-utils')>(
        './phoneNavigation.test-utils',
      )
      .mockPhoneComponents(),
    Toast: { message: jest.fn() },
    Page: Object.assign(Box, { Header: () => null, Body: Box, Footer: Box }),
    Stack: Box,
    XStack: Box,
    YStack: Box,
    IconButton: () => null,
    Button: (props: { testID: string; onPress: () => void }) => (
      <button
        aria-label={props.testID}
        data-testid={props.testID}
        onClick={props.onPress}
      />
    ),
    ListView: (props: {
      data: unknown[];
      renderItem: (info: { item: unknown }) => ReactNode;
    }) =>
      props.data.map((item, index) => (
        <div key={index}>{props.renderItem({ item })}</div>
      )),
    isLiquidGlassAvailable: () => false,
    useClipboard: () => ({ copyText: jest.fn() }),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
  };
});
jest.mock(
  '../../../../components/src/hocs/Provider/hooks/useAppearanceTheme',
  () => ({}),
);
jest.mock(
  '../../../../components/src/hocs/Provider/hooks/useProviderValue',
  () => ({}),
);
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    simpleDb: {
      browserTabs: { setRawData: jest.fn() },
      browserHistory: { addEntries: jest.fn(async () => true) },
      browserBookmarks: { getRawData: jest.fn(async () => ({ data: [] })) },
      browserClosedTabs: { setRawData: jest.fn() },
    },
    serviceDiscovery: { buildWebsiteIconUrl: jest.fn(async () => '') },
    serviceSetting: { setSelectedBrowserTab: jest.fn(async () => undefined) },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  devSettingsPersistAtom: { atom: jest.fn() },
  settingsPersistAtom: { atom: jest.fn() },
  useSettingsPersistAtom: () => [{}],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore', () => ({
  jotaiDefaultStore: { get: () => ({}) },
}));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { formatMessage: ({ id }: { id: string }) => id } },
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  clearPendingDiscoveryUrl: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/routes/config/deeplink', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pop: () => mockNavigationRef.goBack(),
}));
jest.mock('@onekeyhq/kit/src/views/Discovery/hooks/useTakeScreenshot', () => ({
  useTakeScreenshot: () => async () => true,
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: PropsWithChildren) => children,
}));
jest.mock('@onekeyhq/kit/src/components/LazyPageContainer', () => ({
  LazyPageContainer: ({ children }: PropsWithChildren) => children,
}));
jest.mock('@onekeyhq/kit/src/components/TabPageHeader', () => ({
  TabPageHeader: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/TabPageHeader/LegacyUniversalSearchInput',
  () => ({ LegacyUniversalSearchInput: () => null }),
);
jest.mock(
  '../../views/Discovery/components/DiscoveryBrowserProviderMirror',
  () => ({}),
);
jest.mock('../../views/Earn/EarnHome', () => ({
  EarnHomeWithProvider: () => null,
}));
jest.mock('../../views/Discovery/utils/explorerUtils', () => ({
  browserTypeHandler: 'MultiTabBrowser',
  crossWebviewLoadUrl: jest.fn(),
  dismissWebviewKeyboard: jest.fn(),
  webviewRefs: {},
}));
jest.mock('../../views/Discovery/config/TabList.constants', () => ({}));
jest.mock('../../views/Discovery/utils/screenshot', () => ({
  checkAndCreateFolder: jest.fn(),
}));
jest.mock('../../views/Discovery/utils/tabBarUtils', () => ({
  showTabBar: jest.fn(),
  useNotifyTabBarDisplay: jest.fn(),
}));
jest.mock('../../views/Discovery/hooks/useBrowserOptionsAction', () => () => ({
  handleShareUrl: jest.fn(),
  handleRenameTab: jest.fn(),
}));
jest.mock('../../views/Discovery/hooks/useDAppNotifyChanges', () => ({
  useDAppNotifyChanges: jest.fn(),
}));
jest.mock(
  '../../views/Discovery/hooks/useMobileBrowserChromeAnimation',
  () => () => ({ expandBrowserChrome: jest.fn() }),
);
jest.mock(
  '../../views/Discovery/components/HandleData/HandleRebuildBrowserTabData',
  () => ({ HandleRebuildBrowserData: () => null }),
);
jest.mock('../../views/Discovery/components/OuterTabPagerView', () => ({
  OuterTabPagerView: (props: { browserContent: ReactNode }) =>
    props.browserContent,
}));
jest.mock(
  '../../views/Discovery/components/MobileBrowser/MobileBrowserHeader',
  () => (props: { onCloseTab: () => void }) => {
    mockCloseButton = props.onCloseTab;
    return null;
  },
);
jest.mock(
  '../../views/Discovery/components/MobileBrowser/MobileBrowserBottomBar',
  () => (props: { onMinimize: () => void }) => {
    mockMinimize = props.onMinimize;
    return null;
  },
);
jest.mock(
  '../../views/Discovery/components/MobileTabListItem',
  () => (props: { onCloseItem: (webTabId: string) => void }) => {
    mockCloseInTabList = props.onCloseItem;
    return null;
  },
);
jest.mock(
  '../../views/Discovery/components/MobileTabListItem/MobileTabListPinnedItem',
  () => () => null,
);
jest.mock(
  '../../views/Discovery/pages/Dashboard/DashboardContent',
  () => () => null,
);
jest.mock(
  '../../views/Discovery/pages/Browser/MobileBrowserContent',
  () => (props: { id: string; isBrowserContentVisible: boolean }) =>
    props.isBrowserContentVisible ? <span data-testid="web-page" /> : null,
);
jest.mock('../../views/Discovery/pages/Browser/WithBrowserProvider', () => ({
  withBrowserProvider: (component: unknown) => component,
}));

// Stands for the app's containers: they stay mounted whatever page is shown.
function AppContainer() {
  actions = useBrowserAction().current;
  tabActions = useBrowserTabActions().current;
  openFromNotification = useNotificationDappNavigation(
    {} as ReturnType<typeof useAppNavigation>,
  );
  return null;
}

const PhoneNavigation = createPhoneNavigation({
  tabs: [
    {
      name: ETabRoutes.Home,
      routes: [
        { name: ETabHomeRoutes.TabHome },
        { name: ETabMarketRoutes.MarketDetailV2 },
      ],
    },
    {
      name: ETabRoutes.Market,
      routes: [{ name: ETabMarketRoutes.TabMarket }],
    },
    {
      name: ETabRoutes.Discovery,
      routes: [{ name: ETabDiscoveryRoutes.TabDiscovery, component: Browser }],
    },
  ],
  modal: function Overlay() {
    return overlay === 'tabList' ? <MobileTabListModal /> : null;
  },
});

const run = (step: () => void) =>
  act(async () => {
    step();
    await jest.advanceTimersByTimeAsync(500);
  });

const dapp = {
  webSite: {
    url: 'https://dapp.example',
    title: 'dApp',
    logo: undefined,
    sortIndex: undefined,
  },
  isLinkOpen: true,
};

async function openDapp(params?: { useCurrentWindow: true; tabId: string }) {
  overlay = 'search';
  openOverlay();
  await run(() => actions?.handleOpenWebSite({ ...dapp, ...params }));
}

function openTabList() {
  overlay = 'tabList';
  openOverlay();
}

const getActiveWebTab = () => store.get(activeTabIdAtom()) ?? '';
const getWebTabs = () => store.get(webTabsAtom()).tabs;
const isOnDiscover = () => getShownPages().tab === ETabRoutes.Discovery;
const isPageShown = () =>
  isOnDiscover() && screen.queryAllByTestId('web-page').length > 0;
const isHomeShown = () => isOnDiscover() && store.get(displayHomePageAtom());

const WALLET_HOME = {
  overlay: undefined,
  tab: ETabRoutes.Home,
  pages: [ETabHomeRoutes.TabHome],
};
const DISCOVER_HOME = {
  overlay: undefined,
  tab: ETabRoutes.Discovery,
  pages: [ETabDiscoveryRoutes.TabDiscovery],
};

const pressClose = () => run(() => mockCloseButton?.());

describe('a dApp opened on a phone', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    store = createStore();
    store.set(browserDataReadyAtom(), true);
    render(
      <ProviderJotaiContextDiscovery store={store}>
        <AppContainer />
        <PhoneNavigation />
      </ProviderJotaiContextDiscovery>,
    );
    // The app preloads the tabs, so each has its home page.
    tapBottomBar(ETabRoutes.Market);
    tapBottomBar(ETabRoutes.Discovery);
    tapBottomBar(ETabRoutes.Home);

    homeFlashes = 0;
    const countHome = () => {
      if (isHomeShown()) homeFlashes += 1;
    };
    store.sub(displayHomePageAtom(), countHome);
    phoneNavigationRef.addListener('state', countHome);
  });
  afterEach(() => {
    jest.mocked(isNativeTablet).mockReturnValue(false);
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  describe('goes back to the tab it was opened from', () => {
    it.each([
      ['its close button', pressClose, 0],
      ['minimizing it', () => run(() => mockMinimize?.()), 1],
      [
        'the Android back key',
        () => run(() => [...mockBackListeners].at(-1)?.()),
        1,
      ],
      [
        'the app, for a risky page',
        () =>
          run(() =>
            appEventBus.emit(
              EAppEventBusNames.CloseCurrentBrowserTab,
              undefined,
            ),
          ),
        0,
      ],
      [
        'its cross in the tab list',
        async () => {
          openTabList();
          await run(() => mockCloseInTabList?.(getActiveWebTab()));
        },
        0,
      ],
      [
        'closing all tabs',
        async () => {
          openTabList();
          await run(() =>
            screen.getByTestId('tab-list-modal-close-all').click(),
          );
        },
        0,
      ],
    ])('when closed by %s', async (_, close, webTabsLeft) => {
      await openDapp();
      expect(isPageShown()).toBe(true);

      await close();
      expect(getShownPages()).toEqual(WALLET_HOME);
      expect(getWebTabs()).toHaveLength(webTabsLeft);
      expect(homeFlashes).toBe(0);

      tapBottomBar(ETabRoutes.Discovery);
      expect(isHomeShown()).toBe(true);
    });

    it('with the pages of that tab as they were', async () => {
      act(() =>
        phoneNavigationRef.navigate(ERootRoutes.Main, {
          screen: ETabRoutes.Home,
          params: { screen: ETabMarketRoutes.MarketDetailV2 },
        }),
      );
      const detail = getShownPages();
      expect(detail.pages).toHaveLength(2);
      await openDapp();
      await pressClose();
      expect(getShownPages()).toEqual(detail);
    });

    it('after another website was opened in the same web tab', async () => {
      await openDapp();
      await openDapp({ useCurrentWindow: true, tabId: getActiveWebTab() });
      expect(isPageShown()).toBe(true);
      expect(getWebTabs()).toHaveLength(1);
      await pressClose();
      expect(getShownPages()).toEqual(WALLET_HOME);
    });
  });

  it.each<[string, () => Promise<void>, number]>([
    [
      'it was opened there',
      async () => {
        tapBottomBar(ETabRoutes.Discovery);
        await openDapp();
      },
      0,
    ],
    [
      'a notification opened it',
      () => run(() => openFromNotification?.('https://dapp.example')),
      0,
    ],
    [
      'the user has been on another tab in between',
      async () => {
        await openDapp();
        tapBottomBar(ETabRoutes.Market);
        tapBottomBar(ETabRoutes.Discovery);
      },
      0,
    ],
    [
      'the page opened another web tab',
      async () => {
        await openDapp();
        await run(() => {
          void actions?.gotoSite({ url: 'https://new.example' });
        });
      },
      1,
    ],
    [
      'the user has been on the home of Discover in between',
      async () => {
        await openDapp();
        const webTabId = getActiveWebTab();
        await run(() =>
          appEventBus.emit(EAppEventBusNames.SwitchDiscoveryTabInNative, {
            tab: ETranslations.global_earn,
          }),
        );
        await run(() => {
          tabActions?.setCurrentWebTab(webTabId);
          tabActions?.setDisplayHomePage(false);
        });
      },
      0,
    ],
    [
      'it was opened on a tablet',
      async () => {
        jest.mocked(isNativeTablet).mockReturnValue(true);
        await openDapp();
      },
      0,
    ],
  ])('stays on Discover when closed if %s', async (_, open, webTabsLeft) => {
    await open();
    expect(isPageShown()).toBe(true);

    await pressClose();
    expect(getShownPages()).toEqual(DISCOVER_HOME);
    expect(getWebTabs()).toHaveLength(webTabsLeft);
    expect(isHomeShown()).toBe(true);
  });

  it('is not opened over the tab limit, and the user stays where they are', async () => {
    const tabs = Array.from({ length: MaximumNumberOfTabs }, (_, index) => ({
      id: `tab-${index}`,
      url: 'https://open.example',
    })) as unknown as IWebTab[];
    act(() => store.set(webTabsAtom(), { keys: [], tabs }));
    await openDapp();
    expect(getShownPages()).toEqual(WALLET_HOME);
    expect(getWebTabs()).toHaveLength(MaximumNumberOfTabs);
  });
});
