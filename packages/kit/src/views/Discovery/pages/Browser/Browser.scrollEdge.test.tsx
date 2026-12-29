/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { act, render, waitFor } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';

import Browser from './Browser.native';

let mockRouteParams: { defaultTab?: ETranslations } | undefined;
let mockSelectedBrowserTab: ETranslations | undefined =
  ETranslations.global_market;
const mockSetSelectedBrowserTab = jest.fn();
const mockSwitchTab = jest.fn();
const mockTabs: { id: string }[] = [];
const mockActions = { setDisplayHomePage: jest.fn(), closeWebTab: jest.fn() };
let mockOuterTransitionChange: ((transitioning: boolean) => void) | undefined;
let mockVisiblePagesChange: ((pages: number[]) => void) | undefined;
const mockPlatformEnv = platformEnv;
let mockDisplayHomePage = true;
let mockActiveTab: { id: string; canGoBack: boolean } | undefined;
let mockBackPress: (() => boolean) | undefined;
const mockGoBackInTab = jest.fn();

jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('react-freeze', () => ({
  Freeze: ({ children }: PropsWithChildren) => children,
}));
jest.mock('react-native', () => ({
  BackHandler: {
    addEventListener: (_name: string, onBackPress: () => boolean) => {
      mockBackPress = onBackPress;
      return { remove: jest.fn() };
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
  const Wrapper = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Page: Object.assign(Wrapper, { Body: Wrapper }),
    Stack: Wrapper,
    XStack: Wrapper,
    YStack: Wrapper,
    Icon: () => null,
    isLiquidGlassAvailable: () => true,
    useOnRouterChange: jest.fn(),
    useSafeAreaInsets: () => ({ top: 0 }),
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  isNativeIOS: true,
  isNativeAndroid: false,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [
    { selectedBrowserTab: mockSelectedBrowserTab },
  ],
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceSetting: {
    setSelectedBrowserTab: (...args: unknown[]) => {
      mockSetSelectedBrowserTab(...args);
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  switchTab: (...args: unknown[]) => {
    mockSwitchTab(...args);
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useListenTabFocusState', () => jest.fn());
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/discovery', () => ({
  useBrowserTabActions: () => ({ current: mockActions }),
}));
jest.mock('@onekeyhq/kit/src/views/Discovery/hooks/useTakeScreenshot', () => ({
  useTakeScreenshot: () => jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    SwitchDiscoveryTabInNative: 'SwitchDiscoveryTabInNative',
  },
  appEventBus: { on: jest.fn(), off: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    discovery: { browser: { exploreTabView: jest.fn() } },
    market: { navigation: { discoveryDefaultTabParam: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/debug/debugUtils', () => ({
  useDebugComponentRemountLog: jest.fn(),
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
jest.mock('../../../Earn/EarnHome', () => ({
  EarnHomeWithProvider: ({
    showContent,
    bannerAutoPlayEnabled,
  }: {
    showContent?: boolean;
    bannerAutoPlayEnabled?: boolean;
  }) => (
    <span
      data-testid="earn-home"
      data-show-content={String(showContent)}
      data-banner-autoplay={String(bannerAutoPlayEnabled)}
    />
  ),
}));
jest.mock('../../components/OuterTabPagerView', () => ({
  OuterTabPagerView: ({
    selectedHeaderTab,
    earnContent,
    browserContent,
    onTransitioningChange,
    onVisiblePagesChange,
    showDiscoveryPage,
  }: {
    selectedHeaderTab: ETranslations;
    showDiscoveryPage: boolean;
    earnContent: React.ReactNode;
    browserContent: React.ReactNode;
    onTransitioningChange?: (transitioning: boolean) => void;
    onVisiblePagesChange?: (pages: number[]) => void;
  }) => {
    mockOuterTransitionChange = onTransitioningChange;
    mockVisiblePagesChange = onVisiblePagesChange;
    return (
      <div
        data-testid="outer-pager"
        data-selected-tab={selectedHeaderTab}
        data-scroll-enabled={String(showDiscoveryPage)}
      >
        {earnContent}
        {browserContent}
      </div>
    );
  },
}));
jest.mock('../../components/HandleData/HandleRebuildBrowserTabData', () => ({
  HandleRebuildBrowserData: () => null,
}));
jest.mock('../../components/HeaderRightToolBar', () => () => null);
jest.mock(
  '../../components/MobileBrowser/MobileBrowserBottomBar',
  () => () => null,
);
jest.mock(
  '../../components/MobileBrowser/MobileBrowserHeader',
  () => () => null,
);
jest.mock('../../hooks/useDAppNotifyChanges', () => ({
  useDAppNotifyChanges: jest.fn(),
}));
jest.mock('../../hooks/useMobileBrowserChromeAnimation', () => () => ({
  expandBrowserChrome: jest.fn(),
}));
jest.mock('../../hooks/useWebTabs', () => ({
  useWebTabs: () => ({ tabs: mockTabs }),
  useActiveTabId: () => ({ activeTabId: mockActiveTab?.id }),
  useWebTabDataById: () => ({ tab: mockActiveTab }),
  useDisplayHomePageFlag: () => ({ displayHomePage: mockDisplayHomePage }),
}));
jest.mock('../../utils/explorerUtils', () => ({
  dismissWebviewKeyboard: jest.fn(),
  goBackInTab: (id: string) => {
    mockGoBackInTab(id);
  },
  webviewRefs: { 'test-tab': { innerRef: {} } },
}));
jest.mock('../../utils/screenshot', () => ({
  checkAndCreateFolder: jest.fn(),
}));
jest.mock('../../utils/tabBarUtils', () => ({
  showTabBar: jest.fn(),
  useNotifyTabBarDisplay: jest.fn(),
}));
jest.mock('../Dashboard/DashboardContent', () => () => (
  <span data-testid="browser-dashboard" />
));
jest.mock('./MobileBrowserContent', () => () => (
  <span data-testid="browser-web-page" />
));
jest.mock('./WithBrowserProvider', () => ({
  withBrowserProvider: (component: unknown) => component,
}));
jest.mock('./exploreTabUtils', () => ({
  getExploreTabName: () => 'browser',
  getExploreUniversalSearchTabRoute: () => undefined,
}));

describe('Browser.native Explore tab migration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = undefined;
    mockSelectedBrowserTab = ETranslations.global_market;
    mockPlatformEnv.isNativeIOS = true;
    mockPlatformEnv.isNativeAndroid = false;
    mockDisplayHomePage = true;
    mockTabs.length = 0;
    mockActiveTab = undefined;
  });

  it('goes back in the web tab on Android, and home when no page is left', async () => {
    // Which handler the page uses is decided when its module loads.
    const react = jest.requireActual<typeof import('react')>('react');
    let AndroidBrowser = Browser;
    jest.isolateModules(() => {
      jest.doMock('react', () => react);
      Object.assign(jest.requireMock('@onekeyhq/shared/src/platformEnv'), {
        isNativeIOS: false,
        isNativeAndroid: true,
      });
      AndroidBrowser =
        jest.requireActual<typeof import('./Browser.native')>(
          './Browser.native',
        ).default;
    });
    jest.dontMock('react');
    mockDisplayHomePage = false;
    mockSelectedBrowserTab = ETranslations.global_browser;
    mockTabs.push({ id: 'test-tab' });

    const pressBack = (id: string, canGoBack: boolean) => {
      mockActiveTab = { id, canGoBack };
      const { unmount } = render(<AndroidBrowser />);
      expect(mockBackPress?.()).toBe(true);
      unmount();
    };

    pressBack('test-tab', true);
    expect(mockGoBackInTab.mock.calls).toEqual([['test-tab']]);
    pressBack('test-tab', false);
    await waitFor(() =>
      expect(mockActions.setDisplayHomePage.mock.calls).toEqual([[true]]),
    );
    // Opened again after a restart, and the web view is not there yet.
    pressBack('saved-tab', true);
    await waitFor(() =>
      expect(mockActions.setDisplayHomePage.mock.calls).toEqual([
        [true],
        [true],
      ]),
    );
    expect(mockGoBackInTab).toHaveBeenCalledTimes(1);
    expect(mockActions.closeWebTab).not.toHaveBeenCalled();
  });

  it.each([
    ['inside', 'Android', true],
    ['outside', 'iOS', false],
  ])('mounts web pages %s the pager on %s', (_, platform, isInside) => {
    mockPlatformEnv.isNativeIOS = platform === 'iOS';
    mockPlatformEnv.isNativeAndroid = platform === 'Android';
    mockDisplayHomePage = false;
    mockSelectedBrowserTab = ETranslations.global_browser;
    mockTabs.push({ id: 'test-tab' });
    const screen = render(<Browser />);
    const pager = screen.getByTestId('outer-pager');
    expect(pager.getAttribute('data-scroll-enabled')).toBe('false');
    expect(pager.contains(screen.getByTestId('browser-web-page'))).toBe(
      isInside,
    );
  });

  it('normalizes persisted global_market tab to global_browser on mount', () => {
    const screen = render(<Browser />);
    expect(
      screen.getByTestId('outer-pager').getAttribute('data-selected-tab'),
    ).toBe(ETranslations.global_browser);
    expect(mockSetSelectedBrowserTab).toHaveBeenCalledWith(
      ETranslations.global_browser,
    );
  });

  it('redirects defaultTab=global_market route param to the standalone Market tab', () => {
    mockSelectedBrowserTab = ETranslations.global_earn;
    mockRouteParams = { defaultTab: ETranslations.global_market };
    render(<Browser />);
    expect(mockSwitchTab).toHaveBeenCalledWith(ETabRoutes.Market);
  });

  it('pauses the Earn banner during a swipe and restores permission when it settles', () => {
    mockSelectedBrowserTab = ETranslations.global_earn;
    const screen = render(<Browser />);
    act(() => mockVisiblePagesChange?.([0]));
    expect(
      screen.getByTestId('earn-home').getAttribute('data-banner-autoplay'),
    ).toBe('true');
    act(() => mockOuterTransitionChange?.(true));
    expect(
      screen.getByTestId('earn-home').getAttribute('data-banner-autoplay'),
    ).toBe('false');
    act(() => mockOuterTransitionChange?.(false));
    expect(
      screen.getByTestId('earn-home').getAttribute('data-banner-autoplay'),
    ).toBe('true');
    act(() => mockOuterTransitionChange?.(true));
    act(() => {
      mockVisiblePagesChange?.([1]);
      mockOuterTransitionChange?.(false);
    });
    // The persisted selected tab can still lag behind the pager's actual page.
    expect(
      screen.getByTestId('earn-home').getAttribute('data-banner-autoplay'),
    ).toBe('false');
    screen.unmount();
    mockSelectedBrowserTab = ETranslations.global_browser;
    const browserScreen = render(<Browser />);
    expect(
      browserScreen.getByTestId('earn-home').getAttribute('data-show-content'),
    ).toBe('false');
  });
});
