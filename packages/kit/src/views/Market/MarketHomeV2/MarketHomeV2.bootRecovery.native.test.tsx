/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render } from '@testing-library/react';

import type { IBootRecoveryLayoutEvent } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import { MarketTestIDs } from '../testIDs';

import { MarketHomeV2 } from './MarketHomeV2';

const mockState: {
  platformOS: 'ios' | 'android';
  isFocused: boolean;
  navFocused: boolean;
  routeName: string;
  isBannerPending: boolean;
  lazyContainerMounted: boolean;
  windowControlsOffset: number;
  travelModeProfileKind: 'standard' | 'travel-mode';
  nativeModules: { OneKeyBootRecovery?: Record<string, jest.Mock> };
  appStateListeners: Set<(state: string) => void>;
  navListeners: {
    focus: Set<() => void>;
    blur: Set<() => void>;
  };
  outerMarketPageOnLayout:
    | ((event: IBootRecoveryLayoutEvent) => void)
    | undefined;
  lastMarketPageOnLayout:
    | ((event: IBootRecoveryLayoutEvent) => void)
    | undefined;
  lastPageReportIOSBootRecoveryReady: boolean | undefined;
} = {
  platformOS: 'ios',
  isFocused: true,
  navFocused: true,
  routeName: ETabMarketRoutes.TabMarket,
  isBannerPending: false,
  lazyContainerMounted: true,
  windowControlsOffset: 0,
  travelModeProfileKind: 'standard',
  nativeModules: {},
  appStateListeners: new Set(),
  navListeners: {
    focus: new Set(),
    blur: new Set(),
  },
  outerMarketPageOnLayout: undefined,
  lastMarketPageOnLayout: undefined,
  lastPageReportIOSBootRecoveryReady: undefined,
};

function emitNavEvent(type: 'focus' | 'blur') {
  mockState.navFocused = type === 'focus';
  Array.from(mockState.navListeners[type]).forEach((cb) => cb());
}

const mockAddAppStateListener = jest.fn(
  (_event: string, listener: (state: string) => void) => {
    mockState.appStateListeners.add(listener);
    return {
      remove: jest.fn(() => {
        mockState.appStateListeners.delete(listener);
      }),
    };
  },
);

jest.mock('@react-navigation/native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    NavigationContext: React.createContext({
      isFocused: () => mockState.navFocused,
      addListener: (type: 'focus' | 'blur', callback: () => void) => {
        mockState.navListeners[type].add(callback);
        return () => {
          mockState.navListeners[type].delete(callback);
        };
      },
    }),
    useRoute: () => ({ name: mockState.routeName }),
  };
});

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyfe/react-native-device-utils', () => ({
  ReactNativeDeviceUtils: {
    markBootSuccess: jest.fn(),
    setConsecutiveBootFailCount: jest.fn(),
    getAndClearRecoveryAction: jest.fn(async () => ''),
  },
}));

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockState.platformOS;
    },
  },
  NativeModules: {
    get OneKeyBootRecovery() {
      return mockState.nativeModules.OneKeyBootRecovery;
    },
  },
  AppState: {
    addEventListener: (event: string, listener: (state: string) => void) =>
      mockAddAppStateListener(event, listener),
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: true,
    get isNativeIOS() {
      return mockState.platformOS === 'ios';
    },
    get isNativeAndroid() {
      return mockState.platformOS === 'android';
    },
  },
}));

jest.mock('@onekeyhq/shared/src/modules/BootRecovery', () =>
  jest.requireActual<
    typeof import('@onekeyhq/shared/src/modules/BootRecovery/index.native')
  >('@onekeyhq/shared/src/modules/BootRecovery/index.native'),
);

jest.mock(
  '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout',
  () =>
    jest.requireActual<
      typeof import('@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout.native')
    >(
      '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout.native',
    ),
);

jest.mock('@onekeyhq/components', () => ({
  DelayedFreeze: ({ children }: { children?: ReactNode }) => children,
  Page: Object.assign(
    ({
      children,
      reportIOSBootRecoveryReady,
    }: {
      children?: ReactNode;
      reportIOSBootRecoveryReady?: boolean;
    }) => {
      mockState.lastPageReportIOSBootRecoveryReady = reportIOSBootRecoveryReady;
      return <div data-testid="market-page-wrapper">{children}</div>;
    },
    {
      Header: () => null,
      Body: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    },
  ),
  YStack: ({
    children,
    testID,
    onLayout,
  }: {
    children?: ReactNode;
    testID?: string;
    onLayout?: (event: IBootRecoveryLayoutEvent) => void;
  }) => {
    if (testID === MarketTestIDs.marketPage) {
      mockState.outerMarketPageOnLayout = onLayout;
    } else if (onLayout) {
      mockState.lastMarketPageOnLayout = onLayout;
    }
    return <div data-testid={testID}>{children}</div>;
  },
  useMedia: () => ({ gtMd: true }),
  useSafeAreaInsets: () => ({ top: 20, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  getRootRoutersLength: () => 1,
  useRouteIsFocused: () => mockState.isFocused,
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { marketWatchList: 'marketWatchList' },
  useMarketSelectedTabAtom: () => [{ activeTabIndex: 0 }, jest.fn()],
}));

jest.mock('@onekeyhq/shared/src/config/networkIds', () => ({
  getNetworkIdsMap: () => ({}),
}));

jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: new Proxy({}, { get: (_t, key: string) => key }),
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    market: { navigation: { selectCategory: jest.fn() } },
  },
}));

jest.mock('@onekeyhq/shared/src/modules/WindowControlsInsets', () => ({
  useWindowControlsLeadingOffset: () => mockState.windowControlsOffset,
}));

const mockGetRuntimeEnvironmentSync = jest.fn(() => ({
  profile: { kind: mockState.travelModeProfileKind },
}));

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironmentSync: () => mockGetRuntimeEnvironmentSync(),
  },
}));

jest.mock('@onekeyhq/shared/src/performance/init', () => ({
  debugLandingLog: jest.fn(),
}));

jest.mock('../../../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) =>
    children,
}));

jest.mock('../../../components/LazyPageContainer', () => ({
  LazyPageContainer: ({ children }: { children?: ReactNode }) =>
    mockState.lazyContainerMounted ? children : null,
}));

jest.mock('../../../components/TabPageHeader', () => ({
  TabPageHeader: () => null,
}));

jest.mock('../../../components/TabPageHeader/headerLayout', () => ({
  HEADER_SEARCH_BAR_HEIGHT: 44,
  getFoldableIPhoneHeaderTop: () => 0,
}));

jest.mock(
  '../../../components/TabPageHeader/LegacyUniversalSearchInput',
  () => ({
    LegacyUniversalSearchInput: () => (
      <div data-testid="market-legacy-universal-search-input" />
    ),
  }),
);

jest.mock('../../../states/jotai/contexts/marketV2', () => ({
  useWatchListV2Actions: () => ({
    current: {
      syncWatchList: jest.fn(),
      refreshWatchListV2: jest.fn(),
    },
  }),
}));

jest.mock('../hooks', () => ({
  useMarketBasicConfig: () => ({
    formattedMinLiquidity: undefined,
    spotCategories: [],
    stockCategories: [],
    assetCategories: [],
    networkList: [],
    isLoading: false,
  }),
}));

jest.mock('../hooks/marketNetworkUtils', () => ({
  resolveMarketHomeNetworkSelection: () => undefined,
}));

jest.mock('../hooks/useMarketEnterAnalytics', () => ({
  useMarketHomePageEnterAnalytics: jest.fn(),
  useMarketHomeViewAnalytics: jest.fn(),
}));

jest.mock('../MarketWatchListProviderMirrorV2', () => ({
  MarketWatchListProviderMirrorV2: ({ children }: { children?: ReactNode }) =>
    children,
}));

jest.mock('../utils/marketHomeTokenListSeed', () => ({
  preloadMarketHomeTokenListSeed: jest.fn(),
}));

jest.mock('../utils/marketPerf', () => ({
  markMarketPerf: jest.fn(),
}));

jest.mock('../utils/marketReactPerf', () => ({
  useMarketRenderCommitProbe: jest.fn(),
}));

jest.mock('./components/MarketBanner/MarketBannerList', () => ({
  MarketBannerProvider: ({ children }: { children?: ReactNode }) => children,
  useMarketBannerState: () => ({
    banners: [],
    isLoading: mockState.isBannerPending,
  }),
}));

jest.mock('./components/MarketHomeLoadingFallback', () => ({
  MarketHomeLoadingFallback: () => null,
}));

jest.mock('./hooks', () => ({
  useNetworkAnalytics: () => ({ handleNetworkChange: jest.fn() }),
  useTabAnalytics: () => ({ handleTabChange: jest.fn() }),
}));

jest.mock('./hooks/useMarketHomeSelection', () => ({
  useMarketHomeSelection: (_key: string, defaultValue: unknown) => [
    defaultValue,
    jest.fn(),
  ],
}));

jest.mock('./layouts/DesktopLayout', () => ({
  DesktopLayout: () => <div data-testid="market-desktop-layout" />,
}));

jest.mock('./layouts/MobileLayout', () => ({
  MobileLayout: () => <div data-testid="market-mobile-layout" />,
}));

jest.mock('./layouts/marketTabSelectionGuards', () => ({
  shouldRestoreSpotCategoryFromAtom: () => false,
}));

jest.mock('./layouts/mobileLayoutUtils', () => ({
  MARKET_MOBILE_SEARCH_HEADER_HEIGHT: 44,
}));

describe('MarketHomeV2 iPad tab-layout iOS boot recovery readiness', () => {
  beforeEach(() => {
    mockState.platformOS = 'ios';
    mockState.isFocused = true;
    mockState.navFocused = true;
    mockState.routeName = ETabMarketRoutes.TabMarket;
    mockState.isBannerPending = false;
    mockState.lazyContainerMounted = true;
    mockState.windowControlsOffset = 0;
    mockState.travelModeProfileKind = 'standard';
    mockState.nativeModules = {};
    mockState.appStateListeners.clear();
    mockState.navListeners.focus.clear();
    mockState.navListeners.blur.clear();
    mockState.outerMarketPageOnLayout = undefined;
    mockState.lastMarketPageOnLayout = undefined;
    mockState.lastPageReportIOSBootRecoveryReady = undefined;
    mockAddAppStateListener.mockClear();
    mockGetRuntimeEnvironmentSync.mockClear();
  });

  it('reports readiness for focused iPad Market list on positive layout and revokes when hidden or replaced by detail', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 9),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    const { rerender, unmount } = render(<MarketHomeV2 isInTabLayout />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(typeof mockState.lastMarketPageOnLayout).toBe('function');

    // Zero-size layout must not report ready.
    act(() => {
      mockState.lastMarketPageOnLayout?.({
        nativeEvent: { layout: { width: 0, height: 0 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Positive layout reports MarketHomeTabLayout ready.
    act(() => {
      mockState.lastMarketPageOnLayout?.({
        nativeEvent: { layout: { width: 420, height: 800 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const token = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      9,
      'MarketHomeTabLayout',
      true,
      token,
    );

    // Detail replaces list route -> revokes synchronously.
    mockState.routeName = ETabMarketRoutes.MarketDetailV2;
    rerender(<MarketHomeV2 isInTabLayout />);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(1);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(9, token);

    // Returning to focused TabMarket re-reports readiness.
    mockState.routeName = ETabMarketRoutes.TabMarket;
    rerender(<MarketHomeV2 isInTabLayout />);
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const nextToken = iosMod.markMainUIReadyWithToken.mock.calls[1][3];

    // Losing focus (hidden tab / banner over list) revokes synchronously.
    mockState.isFocused = false;
    rerender(<MarketHomeV2 isInTabLayout />);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(2);
    expect(iosMod.revokeMainUIReady).toHaveBeenLastCalledWith(9, nextToken);

    unmount();
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledTimes(2);
    expect(mockState.appStateListeners.size).toBe(0);
  });

  it('does not attach readiness when unfocused or on Android', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn(async () => true),
      revokeMainUIReady: jest.fn(async () => true),
      getRuntimeGeneration: jest.fn(async () => 4),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    // Unfocused iPad Market route: layout does not report ready.
    mockState.isFocused = false;
    const unfocused = render(<MarketHomeV2 isInTabLayout />);
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      mockState.lastMarketPageOnLayout?.({
        nativeEvent: { layout: { width: 420, height: 800 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
    unfocused.unmount();

    // Android (both tab-layout and phone) does not attach iOS boot recovery.
    mockState.isFocused = true;
    mockState.platformOS = 'android';
    mockState.lastMarketPageOnLayout = undefined;
    mockGetRuntimeEnvironmentSync.mockClear();
    const androidTab = render(<MarketHomeV2 isInTabLayout />);
    expect(mockState.lastMarketPageOnLayout).toBeUndefined();
    expect(mockGetRuntimeEnvironmentSync).not.toHaveBeenCalled();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
    androidTab.unmount();

    render(<MarketHomeV2 />);
    expect(mockState.lastMarketPageOnLayout).toBeUndefined();
    expect(mockGetRuntimeEnvironmentSync).not.toHaveBeenCalled();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();
  });

  it('opts outer Page out on iPhone and reports readiness only on mounted actionable search or loaded content', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 15),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    // Loading with LazyPageContainer unmounted: outer Page opts out, no readiness handler attached.
    mockState.isBannerPending = true;
    mockState.lazyContainerMounted = false;
    const { rerender, unmount, queryByTestId } = render(<MarketHomeV2 />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockState.lastPageReportIOSBootRecoveryReady).toBe(false);
    expect(queryByTestId('market-legacy-universal-search-input')).toBeNull();
    expect(mockState.lastMarketPageOnLayout).toBeUndefined();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Mounted collapsible search row during loading reports on positive layout.
    mockState.lazyContainerMounted = true;
    rerender(<MarketHomeV2 />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      queryByTestId('market-legacy-universal-search-input'),
    ).not.toBeNull();
    expect(typeof mockState.lastMarketPageOnLayout).toBe('function');
    act(() => {
      mockState.lastMarketPageOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 44 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const searchToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      15,
      'BasicPage',
      true,
      searchToken,
    );

    // Travel Mode disables search, so loading search row revokes and does not report.
    mockState.travelModeProfileKind = 'travel-mode';
    mockState.lastMarketPageOnLayout = undefined;
    rerender(<MarketHomeV2 />);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(15, searchToken);
    expect(mockState.lastMarketPageOnLayout).toBeUndefined();

    // Once loaded content mounts in Travel Mode, positive layout reports ready; blur revokes.
    mockState.isBannerPending = false;
    rerender(<MarketHomeV2 />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(typeof mockState.lastMarketPageOnLayout).toBe('function');
    act(() => {
      mockState.lastMarketPageOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const contentToken = iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenLastCalledWith(
      15,
      'BasicPage',
      true,
      contentToken,
    );

    mockState.isFocused = false;
    rerender(<MarketHomeV2 />);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(15, contentToken);

    unmount();
  });

  it('reports readiness on visible loading search row (collapsible and pinned) and stays unready without mounted actionable search', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 11),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    // Loading with LazyPageContainer unmounted (no search mounted): outer shell & spacer have no onLayout.
    mockState.isBannerPending = true;
    mockState.lazyContainerMounted = false;
    const { rerender, unmount, queryByTestId } = render(
      <MarketHomeV2 isInTabLayout />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(queryByTestId('market-legacy-universal-search-input')).toBeNull();
    expect(mockState.outerMarketPageOnLayout).toBeUndefined();
    expect(mockState.lastMarketPageOnLayout).toBeUndefined();
    expect(iosMod.markMainUIReadyWithToken).not.toHaveBeenCalled();

    // Once LazyPageContainer mounts the collapsible search row while still loading, positive layout reports ready.
    mockState.lazyContainerMounted = true;
    rerender(<MarketHomeV2 isInTabLayout />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      queryByTestId('market-legacy-universal-search-input'),
    ).not.toBeNull();
    expect(mockState.outerMarketPageOnLayout).toBeUndefined();
    expect(typeof mockState.lastMarketPageOnLayout).toBe('function');
    act(() => {
      mockState.lastMarketPageOnLayout?.({
        nativeEvent: { layout: { width: 420, height: 44 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const collapsibleToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledWith(
      11,
      'MarketHomeTabLayout',
      true,
      collapsibleToken,
    );

    // Covered by detail route revokes loading-search readiness synchronously.
    mockState.routeName = ETabMarketRoutes.MarketDetailV2;
    rerender(<MarketHomeV2 isInTabLayout />);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(11, collapsibleToken);

    // Pinned search row beside iPad window controls also signals while loading.
    mockState.routeName = ETabMarketRoutes.TabMarket;
    mockState.windowControlsOffset = 68;
    mockState.lazyContainerMounted = false;
    mockState.lastMarketPageOnLayout = undefined;
    rerender(<MarketHomeV2 isInTabLayout />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      queryByTestId('market-legacy-universal-search-input'),
    ).not.toBeNull();
    expect(typeof mockState.lastMarketPageOnLayout).toBe('function');
    act(() => {
      mockState.lastMarketPageOnLayout?.({
        nativeEvent: { layout: { width: 420, height: 52 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const pinnedToken = iosMod.markMainUIReadyWithToken.mock.calls[1][3];

    // Travel Mode disables Market search, so loading search row does not report ready.
    mockState.travelModeProfileKind = 'travel-mode';
    mockState.lastMarketPageOnLayout = undefined;
    rerender(<MarketHomeV2 isInTabLayout />);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(11, pinnedToken);
    expect(mockState.lastMarketPageOnLayout).toBeUndefined();

    // Once loaded content mounts in Travel Mode, loaded wrapper reports readiness.
    mockState.isBannerPending = false;
    mockState.lazyContainerMounted = true;
    rerender(<MarketHomeV2 isInTabLayout />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(typeof mockState.lastMarketPageOnLayout).toBe('function');
    act(() => {
      mockState.lastMarketPageOnLayout?.({
        nativeEvent: { layout: { width: 420, height: 800 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(3);

    unmount();
  });

  it('revokes synchronously on navigation blur without rerender while React focus state stays true and re-reports on focus', async () => {
    const iosMod = {
      markMainUIReady: jest.fn(async () => true),
      markMainUIReadyWithToken: jest.fn<
        Promise<boolean>,
        [number, string, boolean, string]
      >(async () => true),
      revokeMainUIReady: jest.fn<Promise<boolean>, [number, string]>(
        async () => true,
      ),
      getRuntimeGeneration: jest.fn(async () => 21),
    };
    mockState.nativeModules = { OneKeyBootRecovery: iosMod };

    // 1) Collapsible search header (iPhone loading): blur revokes without rerender, focus re-reports.
    mockState.isBannerPending = true;
    mockState.lazyContainerMounted = true;
    mockState.windowControlsOffset = 0;
    const collapsible = render(<MarketHomeV2 />);
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      mockState.lastMarketPageOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 44 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(1);
    const collapsibleToken = iosMod.markMainUIReadyWithToken.mock.calls[0][3];

    // Native stack blur under freezeOnBlur: no rerender, mockState.isFocused stays true.
    emitNavEvent('blur');
    expect(mockState.isFocused).toBe(true);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(21, collapsibleToken);

    // Refocus mints a fresh token without requiring a React commit.
    emitNavEvent('focus');
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(2);
    const collapsibleRefocusedToken =
      iosMod.markMainUIReadyWithToken.mock.calls[1][3];
    expect(collapsibleRefocusedToken).not.toBe(collapsibleToken);
    collapsible.unmount();

    // 2) Loaded content (iPhone, Travel Mode so only MarketHomeReadiness is active):
    mockState.isBannerPending = false;
    mockState.travelModeProfileKind = 'travel-mode';
    mockState.lastMarketPageOnLayout = undefined;
    const loaded = render(<MarketHomeV2 />);
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      mockState.lastMarketPageOnLayout?.({
        nativeEvent: { layout: { width: 390, height: 844 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(3);
    const loadedToken = iosMod.markMainUIReadyWithToken.mock.calls[2][3];

    emitNavEvent('blur');
    expect(mockState.isFocused).toBe(true);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(21, loadedToken);

    emitNavEvent('focus');
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(4);
    const loadedRefocusedToken =
      iosMod.markMainUIReadyWithToken.mock.calls[3][3];
    expect(loadedRefocusedToken).not.toBe(loadedToken);
    loaded.unmount();

    // 3) Pinned search header (iPad window controls offset > 0, loading):
    mockState.isBannerPending = true;
    mockState.lazyContainerMounted = false;
    mockState.travelModeProfileKind = 'standard';
    mockState.windowControlsOffset = 68;
    mockState.lastMarketPageOnLayout = undefined;
    const pinned = render(<MarketHomeV2 isInTabLayout />);
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      mockState.lastMarketPageOnLayout?.({
        nativeEvent: { layout: { width: 420, height: 52 } },
      });
    });
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(5);
    const pinnedToken = iosMod.markMainUIReadyWithToken.mock.calls[4][3];

    emitNavEvent('blur');
    expect(mockState.isFocused).toBe(true);
    expect(iosMod.revokeMainUIReady).toHaveBeenCalledWith(21, pinnedToken);

    emitNavEvent('focus');
    expect(iosMod.markMainUIReadyWithToken).toHaveBeenCalledTimes(6);
    const pinnedRefocusedToken =
      iosMod.markMainUIReadyWithToken.mock.calls[5][3];
    expect(pinnedRefocusedToken).not.toBe(pinnedToken);
    pinned.unmount();
  });
});
