/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import { rootNavigationRef, switchTabAsync } from '@onekeyhq/components';
import { handleDeepLinkUrl } from '@onekeyhq/kit/src/routes/config/deeplink';
import { HandleRebuildBrowserData } from '@onekeyhq/kit/src/views/Discovery/components/HandleData/HandleRebuildBrowserTabData';
import type {
  IBrowserBookmark,
  IBrowserHistory,
  IOnWebviewNavigationFnParams,
  IWebTab,
} from '@onekeyhq/kit/src/views/Discovery/types';
import { jotaiDefaultStore } from '@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore';
import { isWalletSecretSearchInput } from '@onekeyhq/kit-bg/src/utils/walletSecretSearchUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EValidateUrlEnum } from '@onekeyhq/shared/types/dappConnection';

import {
  lastNavigationFlags,
  useBrowserAction,
  useBrowserHistoryAction,
  useBrowserTabActions,
} from './actions';
import {
  ProviderJotaiContextDiscovery,
  activeTabIdAtom,
  browserDataReadyAtom,
  browserDataReadyWaiterAtom,
  displayHomePageAtom,
  useActiveTabIdAtom,
  useBrowserDataReadyAtom,
  useDisplayHomePageAtom,
  useWebTabsAtom,
  webTabsAtom,
  webTabsMapAtom,
} from './atoms';

const mockGetBrowserTabsRawData = jest.fn(
  async (): Promise<{ tabs: IWebTab[] }> => ({ tabs: [] }),
);
const mockSetBrowserTabsRawData = jest.fn();
const mockGetBrowserBookmarksRawData = jest.fn(
  async (): Promise<{ data: IBrowserBookmark[] }> => ({ data: [] }),
);
const mockAddBrowserHistoryEntries = jest.fn(
  async (_entries: IBrowserHistory[]) => true,
);
const mockSetBrowserHistoryRawData = jest.fn(
  async (payload: { data: IBrowserHistory[] }) => payload,
);
const mockSetBrowserClosedTabsRawData = jest.fn();
const mockCrossWebviewLoadUrl = jest.fn();
const mockFetchDiscoveryHomePageData = jest.fn(async () => ({
  banners: [],
  categories: [],
  trending: [],
}));
const mockGetDiscoveryBookmarkData = jest.fn(
  async (_options?: unknown): Promise<IBrowserBookmark[]> => [],
);
const mockSwrCacheSet = jest.fn<void, [string, unknown]>();
// The background check, run in place. The fixtures are public test vectors:
// the BIP39 phrase of all-zero entropy, and private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `${'0'.repeat(63)}1`;
const mockIsWalletSecretSearchInput = jest.fn(async (input: string) =>
  isWalletSecretSearchInput(input),
);

jest.mock('@onekeyhq/components', () => ({
  Toast: {
    message: jest.fn(),
  },
  rootNavigationRef: {
    current: {
      getRootState: jest.fn(),
    },
  },
  switchTabAsync: jest.fn(async () => undefined),
  isNativeTablet: () => false,
}));

const mockSwitchTabAsync = switchTabAsync as jest.MockedFunction<
  typeof switchTabAsync
>;
const mockRootNavigationRef = rootNavigationRef as typeof rootNavigationRef & {
  current: {
    getRootState: jest.Mock;
  };
};
const mockHandleDeepLinkUrl = handleDeepLinkUrl as jest.MockedFunction<
  typeof handleDeepLinkUrl
>;

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDesktop: false,
    isNative: true,
    isNativeAndroid: false,
    isNativeIOS: false,
    isJest: true,
  },
}));

jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => ({
  swrCacheUtils: {
    set: (key: string, data: unknown) => {
      mockSwrCacheSet(key, data);
    },
  },
  swrKeys: {
    discoveryHomePageData: () => 'discovery-home-page-data',
    discoveryHomeBookmarks: () => 'discovery-home-bookmarks',
  },
}));

// `actions.ts` registers an AppState 'change' listener at module load to flush
// the debounced tab-persist on background/inactive. jsdom doesn't ship a usable
// AppState, so stub the minimal surface the listener touches.
jest.mock('react-native', () => ({
  AppState: {
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

// `buildWebTabs` now persists tab snapshots via a lodash debounce wrapper
// (500ms trailing / 2s maxWait). The atom state still updates synchronously,
// but the mocked `setRawData` would fire after the assertions complete and
// observe a stale state. Replace `debounce` with a passthrough so persistence
// stays synchronous within `act()` — every other lodash export is untouched.
//
// WARNING: This mock applies to EVERY test in this file. Any future test
// added here that depends on real `debounce` (trailing/maxWait timing,
// `.flush()` queuing semantics, etc.) must either `jest.unmock('lodash')`
// or override `debounce` per-test — otherwise it will silently misbehave.
jest.mock('lodash', () => {
  const actualLodash = jest.requireActual<Record<string, unknown>>('lodash');
  return {
    ...actualLodash,
    debounce: (fn: (...args: unknown[]) => unknown) => {
      const wrapper = (...args: unknown[]) => fn(...args);
      wrapper.flush = () => undefined;
      wrapper.cancel = () => undefined;
      return wrapper;
    },
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    simpleDb: {
      browserTabs: {
        getRawData: () => mockGetBrowserTabsRawData(),
        setRawData: (payload: unknown) => {
          mockSetBrowserTabsRawData(payload);
        },
      },
      browserHistory: {
        getRawData: jest.fn(async () => ({ data: [] })),
        get addEntries() {
          return mockAddBrowserHistoryEntries;
        },
        get setRawData() {
          return mockSetBrowserHistoryRawData;
        },
      },
      browserBookmarks: {
        getRawData: () => mockGetBrowserBookmarksRawData(),
      },
      browserClosedTabs: {
        setRawData: (payload: unknown) => {
          mockSetBrowserClosedTabsRawData(payload);
        },
      },
    },
    serviceDiscovery: {
      buildWebsiteIconUrl: jest.fn(async () => ''),
      fetchDiscoveryHomePageData: () => mockFetchDiscoveryHomePageData(),
      getBookmarkData: (options: unknown) =>
        mockGetDiscoveryBookmarkData(options),
      isWalletSecretSearchInput: (input: string) =>
        mockIsWalletSecretSearchInput(input),
    },
    serviceSetting: { setSelectedBrowserTab: jest.fn(async () => undefined) },
  },
}));

jest.mock('@onekeyhq/kit/src/routes/config/deeplink', () => ({
  handleDeepLinkUrl: jest.fn(),
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    usePromiseResult: (fn: () => unknown) => {
      React.useEffect(() => {
        void fn();
      }, [fn]);
    },
  };
});

jest.mock('@onekeyhq/kit/src/views/Discovery/utils/explorerUtils', () => ({
  browserTypeHandler: 'MultiTabBrowser',
  crossWebviewLoadUrl: (payload: unknown) => {
    mockCrossWebviewLoadUrl(payload);
  },
  injectToPauseWebsocket: '',
  injectToResumeWebsocket: '',
  webviewRefs: {},
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  devSettingsPersistAtom: {
    atom: jest.fn(),
  },
  settingsPersistAtom: {
    atom: jest.fn(),
  },
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore', () => ({
  jotaiDefaultStore: {
    get: jest.fn(() => ({})),
  },
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  clearPendingDiscoveryUrl: jest.fn(),
  openUrlInApp: jest.fn(),
}));

const tabsFixture: IWebTab[] = [
  {
    id: 'tab-1',
    url: 'https://previous.example',
    title: 'Previous',
    isActive: true,
    timestamp: 1,
  },
  {
    id: 'tab-2',
    url: 'https://current.example',
    title: 'Current',
    isActive: false,
    timestamp: 2,
  },
];

function createWrapper({
  tabs: tabsValue = tabsFixture,
  activeTabId = 'tab-1',
  displayHomePage = true,
  browserDataReady = true,
  browserDataReadyWaiter,
}: {
  tabs?: IWebTab[];
  activeTabId?: string | null;
  displayHomePage?: boolean;
  browserDataReady?: boolean;
  browserDataReadyWaiter?: {
    promise: Promise<void>;
    resolve: () => void;
    startedAt: number;
  } | null;
} = {}) {
  const tabs = tabsValue.map((tab) => ({ ...tab }));
  const store = createStore();
  store.set(browserDataReadyAtom(), browserDataReady);
  if (browserDataReadyWaiter !== undefined) {
    store.set(browserDataReadyWaiterAtom(), browserDataReadyWaiter);
  }
  store.set(activeTabIdAtom(), activeTabId);
  store.set(displayHomePageAtom(), displayHomePage);
  store.set(webTabsAtom(), {
    keys: tabs.map((tab) => tab.id),
    tabs,
  });
  store.set(
    webTabsMapAtom(),
    Object.fromEntries(tabs.map((tab) => [tab.id, tab])),
  );

  return function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <ProviderJotaiContextDiscovery store={store}>
        {children}
      </ProviderJotaiContextDiscovery>
    );
  };
}

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(times = 5) {
  let promise = Promise.resolve();
  for (let i = 0; i < times; i += 1) {
    promise = promise.then(() => undefined);
  }
  await promise;
}

function getBookmarkCacheWrites() {
  return mockSwrCacheSet.mock.calls
    .filter(([key]) => key === 'discovery-home-bookmarks')
    .map(([, data]) => data);
}

function resetPlatformEnvMock() {
  Object.assign(platformEnv, {
    isDesktop: false,
    isNative: true,
    isNativeAndroid: false,
    isNativeIOS: false,
    isJest: true,
  });
}

describe('useBrowserTabActions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (jotaiDefaultStore.get as jest.Mock).mockReturnValue({});
    resetPlatformEnvMock();
  });

  afterEach(() => {
    resetPlatformEnvMock();
  });

  it('persists active tab flags when switching to an existing tab', () => {
    const { result } = renderHook(
      () => {
        const actions = useBrowserTabActions().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [displayHomePage] = useDisplayHomePageAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          displayHomePage,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );

    expect(result.current.activeTabId).toBe('tab-1');
    expect(
      result.current.tabs.find((tab) => tab.id === 'tab-1')?.isActive,
    ).toBe(true);

    act(() => {
      result.current.actions.setCurrentWebTab('tab-2');
    });

    expect(result.current.activeTabId).toBe('tab-2');
    expect(result.current.displayHomePage).toBe(false);
    expect(
      result.current.tabs.find((tab) => tab.id === 'tab-1')?.isActive,
    ).toBe(false);
    expect(
      result.current.tabs.find((tab) => tab.id === 'tab-2')?.isActive,
    ).toBe(true);
    expect(mockSetBrowserTabsRawData).toHaveBeenLastCalledWith({
      tabs: [
        expect.objectContaining({
          id: 'tab-1',
          isActive: false,
        }),
        expect.objectContaining({
          id: 'tab-2',
          isActive: true,
        }),
      ],
    });
  });

  it('keeps a desktop home tab in place when it opens its first page and still allows drag sorting', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });

    const { result } = renderHook(
      () => {
        const tabActions = useBrowserTabActions().current;
        const browserActions = useBrowserAction().current;
        const [webTabs] = useWebTabsAtom();

        return {
          browserActions,
          tabActions,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [
            {
              id: 'tab-1',
              url: 'https://previous.example',
              title: 'Previous',
              timestamp: 100,
            },
            {
              id: 'home-tab',
              url: '',
              title: 'Start Tab',
              timestamp: 200,
              type: 'home',
              isActive: true,
            },
            {
              id: 'tab-2',
              url: 'https://next.example',
              title: 'Next',
              timestamp: 300,
            },
          ],
          activeTabId: 'home-tab',
          displayHomePage: false,
        }),
      },
    );

    await act(async () => {
      await result.current.browserActions.gotoSite({
        id: 'home-tab',
        url: 'https://bookmark.example',
        title: 'Bookmark',
      });
    });

    expect(result.current.tabs.map((tab) => tab.id)).toEqual([
      'tab-1',
      'home-tab',
      'tab-2',
    ]);
    expect(result.current.tabs.find((tab) => tab.id === 'home-tab')).toEqual(
      expect.objectContaining({
        timestamp: 200,
        type: 'normal',
        url: 'https://bookmark.example',
      }),
    );

    act(() => {
      result.current.tabActions.setTabsByIds({
        pinnedTabs: [],
        unpinnedTabs: [
          { id: 'tab-1', timestamp: 100 },
          { id: 'tab-2', timestamp: 300 },
          { id: 'home-tab', timestamp: 302 },
        ],
      });
    });

    expect(result.current.tabs.map((tab) => tab.id)).toEqual([
      'tab-1',
      'tab-2',
      'home-tab',
    ]);
  });

  it('does not activate a new desktop home tab when the current tab is already home', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });

    const { result } = renderHook(
      () => {
        const actions = useBrowserTabActions().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [
            {
              id: 'home-tab',
              url: '',
              title: 'Start Tab',
              timestamp: 100,
              type: 'home',
              isActive: true,
            },
          ],
          activeTabId: 'home-tab',
          displayHomePage: false,
        }),
      },
    );

    await act(async () => {
      result.current.actions.addBrowserHomeTab();
      await Promise.resolve();
      await Promise.resolve();
    });

    const homeTabs = result.current.tabs.filter((tab) => tab.type === 'home');
    expect(homeTabs).toHaveLength(2);
    expect(result.current.activeTabId).toBe('home-tab');
    expect(result.current.tabs.find((tab) => tab.id === 'home-tab')).toEqual(
      expect.objectContaining({
        isActive: true,
      }),
    );
    expect(homeTabs.find((tab) => tab.id !== 'home-tab')?.isActive).toBe(false);
    expect(mockFetchDiscoveryHomePageData).toHaveBeenCalledTimes(1);
    expect(mockGetDiscoveryBookmarkData).toHaveBeenCalledWith({
      generateIcon: true,
      sliceCount: 14,
    });
    expect(mockSwrCacheSet).toHaveBeenCalledWith(
      'discovery-home-page-data',
      expect.objectContaining({
        trending: [],
      }),
    );
    expect(mockSwrCacheSet).toHaveBeenCalledWith(
      'discovery-home-bookmarks',
      [],
    );
  });

  it('only writes the latest discovery home bookmarks prefetch to cache', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });
    const firstPrefetch = createDeferred<IBrowserBookmark[]>();
    const secondPrefetch = createDeferred<IBrowserBookmark[]>();
    mockGetDiscoveryBookmarkData
      .mockImplementationOnce(() => firstPrefetch.promise)
      .mockImplementationOnce(() => secondPrefetch.promise);

    const { result } = renderHook(
      () => ({
        actions: useBrowserTabActions().current,
      }),
      {
        wrapper: createWrapper({
          tabs: [
            {
              id: 'home-tab',
              url: '',
              title: 'Start Tab',
              timestamp: 100,
              type: 'home',
              isActive: true,
            },
          ],
          activeTabId: 'home-tab',
          displayHomePage: false,
        }),
      },
    );

    act(() => {
      result.current.actions.addBrowserHomeTab();
      result.current.actions.addBrowserHomeTab();
    });

    const staleBookmarks = [
      {
        title: 'Stale',
        url: 'https://stale.example',
        logo: undefined,
        sortIndex: 0,
      },
    ];
    await act(async () => {
      firstPrefetch.resolve(staleBookmarks);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getBookmarkCacheWrites()).toEqual([]);

    const latestBookmarks = [
      {
        title: 'Latest',
        url: 'https://latest.example',
        logo: undefined,
        sortIndex: 0,
      },
    ];
    await act(async () => {
      secondPrefetch.resolve(latestBookmarks);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getBookmarkCacheWrites()).toEqual([latestBookmarks]);
  });

  it('does not write bookmark prefetch cache after a bookmark refresh event', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });
    const bookmarkPrefetch = createDeferred<IBrowserBookmark[]>();
    mockGetDiscoveryBookmarkData.mockImplementationOnce(
      () => bookmarkPrefetch.promise,
    );

    const { result } = renderHook(
      () => ({
        actions: useBrowserTabActions().current,
      }),
      {
        wrapper: createWrapper({
          tabs: [
            {
              id: 'home-tab',
              url: '',
              title: 'Start Tab',
              timestamp: 100,
              type: 'home',
              isActive: true,
            },
          ],
          activeTabId: 'home-tab',
          displayHomePage: false,
        }),
      },
    );

    act(() => {
      result.current.actions.addBrowserHomeTab();
      appEventBus.emit(EAppEventBusNames.RefreshBookmarkList, undefined);
    });

    await act(async () => {
      bookmarkPrefetch.resolve([
        {
          title: 'Stale',
          url: 'https://stale.example',
          logo: undefined,
          sortIndex: 0,
        },
      ]);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getBookmarkCacheWrites()).toEqual([]);
  });

  it('does not write bookmark prefetch cache after a bookmark prefetch invalidation event', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });
    const bookmarkPrefetch = createDeferred<IBrowserBookmark[]>();
    mockGetDiscoveryBookmarkData.mockImplementationOnce(
      () => bookmarkPrefetch.promise,
    );

    const { result } = renderHook(
      () => ({
        actions: useBrowserTabActions().current,
      }),
      {
        wrapper: createWrapper({
          tabs: [
            {
              id: 'home-tab',
              url: '',
              title: 'Start Tab',
              timestamp: 100,
              type: 'home',
              isActive: true,
            },
          ],
          activeTabId: 'home-tab',
          displayHomePage: false,
        }),
      },
    );

    act(() => {
      result.current.actions.addBrowserHomeTab();
      appEventBus.emit(
        EAppEventBusNames.InvalidateDiscoveryHomeBookmarksPrefetch,
        undefined,
      );
    });

    await act(async () => {
      bookmarkPrefetch.resolve([
        {
          title: 'Stale',
          url: 'https://stale.example',
          logo: undefined,
          sortIndex: 0,
        },
      ]);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getBookmarkCacheWrites()).toEqual([]);
  });

  it('selects a replacement tab after closing the current tab outside native', () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });
    jest.useFakeTimers();
    try {
      const { result } = renderHook(
        () => {
          const actions = useBrowserTabActions().current;
          const [activeTabId] = useActiveTabIdAtom();
          const [webTabs] = useWebTabsAtom();

          return {
            actions,
            activeTabId,
            tabs: webTabs.tabs,
          };
        },
        {
          wrapper: createWrapper(),
        },
      );

      act(() => {
        result.current.actions.setCurrentWebTab('tab-2');
      });

      act(() => {
        result.current.actions.closeWebTab({
          tabId: 'tab-2',
          entry: 'Menu',
        });
      });
      act(() => {
        jest.advanceTimersByTime(100);
      });

      expect(result.current.activeTabId).toBe('tab-1');
      expect(result.current.tabs).toEqual([
        expect.objectContaining({
          id: 'tab-1',
          isActive: true,
        }),
      ]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('closes unpinned desktop tabs without waiting for a failing history write', async () => {
    Object.assign(platformEnv, { isDesktop: true, isNative: false });
    jest.useFakeTimers();
    try {
      const historyWrite = createDeferred<boolean>();
      mockAddBrowserHistoryEntries.mockReturnValueOnce(historyWrite.promise);
      const pinnedTab = {
        id: 'pinned',
        url: 'https://pinned.example',
        title: 'Pinned',
        isPinned: true,
        timestamp: 0,
      };
      const { result } = renderHook(
        () => {
          const [activeTabId] = useActiveTabIdAtom();
          const [webTabs] = useWebTabsAtom();
          return {
            actions: useBrowserTabActions().current,
            activeTabId,
            tabs: webTabs.tabs,
          };
        },
        { wrapper: createWrapper({ tabs: [pinnedTab, ...tabsFixture] }) },
      );

      let completion!: Promise<void>;
      act(() => {
        completion = result.current.actions.closeAllWebTabs();
      });

      const activePinnedTab = { ...pinnedTab, isActive: true };
      expect(result.current.activeTabId).toBe('pinned');
      expect(result.current.tabs).toEqual([activePinnedTab]);
      expect(mockSetBrowserTabsRawData).toHaveBeenLastCalledWith({
        tabs: [activePinnedTab],
      });
      expect(mockAddBrowserHistoryEntries).toHaveBeenCalledTimes(1);
      const [entries] = mockAddBrowserHistoryEntries.mock.calls[0];
      expect(entries.map(({ url }) => url)).toEqual(
        tabsFixture.map(({ url }) => url),
      );
      expect(
        mockAddBrowserHistoryEntries.mock.invocationCallOrder[0],
      ).toBeLessThan(mockSetBrowserTabsRawData.mock.invocationCallOrder[0]);

      await act(async () => {
        historyWrite.reject(
          new DOMException('Write rejected', 'QuotaExceededError'),
        );
        await completion;
      });

      expect(mockAddBrowserHistoryEntries).toHaveBeenCalledTimes(1);
      expect(result.current.tabs).toEqual([activePinnedTab]);
      act(() => {
        jest.advanceTimersByTime(50);
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('closes the browser instead of revealing an adjacent tab on native', () => {
    const { result } = renderHook(
      () => {
        const actions = useBrowserTabActions().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [displayHomePage] = useDisplayHomePageAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          displayHomePage,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );

    act(() => {
      result.current.actions.setCurrentWebTab('tab-2');
    });

    act(() => {
      result.current.actions.closeWebTab({
        tabId: 'tab-2',
        entry: 'Menu',
      });
    });

    expect(result.current.activeTabId).toBe('');
    expect(result.current.displayHomePage).toBe(true);
    expect(result.current.tabs).toEqual([
      expect.objectContaining({
        id: 'tab-1',
        isActive: false,
      }),
    ]);
  });

  it('keeps native browser closed when closing an inactive tab without an active tab', () => {
    const { result } = renderHook(
      () => {
        const actions = useBrowserTabActions().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [displayHomePage] = useDisplayHomePageAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          displayHomePage,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [
            {
              id: 'tab-1',
              url: 'https://previous.example',
              title: 'Previous',
              isActive: false,
              timestamp: 1,
            },
            {
              id: 'tab-2',
              url: 'https://current.example',
              title: 'Current',
              isActive: true,
              timestamp: 2,
            },
            {
              id: 'tab-3',
              url: 'https://next.example',
              title: 'Next',
              isActive: false,
              timestamp: 3,
            },
          ],
          activeTabId: 'tab-2',
          displayHomePage: false,
        }),
      },
    );

    act(() => {
      result.current.actions.closeWebTab({
        tabId: 'tab-2',
        entry: 'Menu',
      });
    });

    expect(result.current.activeTabId).toBe('');
    expect(result.current.displayHomePage).toBe(true);

    act(() => {
      result.current.actions.closeWebTab({
        tabId: 'tab-1',
        entry: 'Menu',
      });
    });

    expect(result.current.activeTabId).toBe('');
    expect(result.current.displayHomePage).toBe(true);
    expect(result.current.tabs).toEqual([
      expect.objectContaining({
        id: 'tab-3',
        isActive: false,
      }),
    ]);
  });

  it('allows local webview URLs only when the developer setting is enabled', () => {
    const { result } = renderHook(() => useBrowserAction().current, {
      wrapper: createWrapper(),
    });

    [
      'http://localhost:3000',
      'http://127.0.0.1:8888',
      'http://127。0。0。1:8888',
      'https://127.0.0.1:3000/',
      'https://127。0。0。1:3000/',
      'http://10.0.0.1:3000',
      'http://192.168.0.1',
      'http://169.254.169.254/latest/meta-data',
    ].forEach((url) => {
      expect(
        result.current.validateWebviewSrc({
          url,
          isTopFrame: true,
        }),
      ).toBe(EValidateUrlEnum.NotSupportProtocol);
    });

    (jotaiDefaultStore.get as jest.Mock).mockReturnValue({
      enabled: true,
      settings: {
        allowLocalhostUrlInDAppBrowser: true,
      },
    });

    [
      'http://localhost:3000',
      'http://127.0.0.1:8888',
      'http://127。0。0。1:8888',
      'https://127.0.0.1:3000/',
      'https://127。0。0。1:3000/',
      'http://10.0.0.1:3000',
      'http://192.168.0.1',
      'http://169.254.169.254/latest/meta-data',
    ].forEach((url) => {
      expect(
        result.current.validateWebviewSrc({
          url,
          isTopFrame: true,
        }),
      ).toBe(EValidateUrlEnum.Valid);
    });
  });

  it('allows public HTTP IP webview URLs without allowing HTTP domains', () => {
    const { result } = renderHook(() => useBrowserAction().current, {
      wrapper: createWrapper(),
    });

    ['http://6.6.6.6', 'http://6.6.6.6:8080/path'].forEach((url) => {
      expect(
        result.current.validateWebviewSrc({
          url,
          isTopFrame: true,
        }),
      ).toBe(EValidateUrlEnum.Valid);
    });

    expect(
      result.current.validateWebviewSrc({
        url: 'http://example.com',
        isTopFrame: true,
      }),
    ).toBe(EValidateUrlEnum.NotSupportProtocol);
  });

  it('does not reload when native WebView reports an equivalent root URL with a trailing slash', () => {
    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [
            {
              id: 'tab-1',
              url: 'https://app.osmosis.zone',
              title: 'Osmosis',
              isActive: true,
              timestamp: 1,
            },
          ],
          displayHomePage: false,
        }),
      },
    );

    act(() => {
      result.current.actions.onNavigation({
        id: 'tab-1',
        url: 'https://app.osmosis.zone/',
        title: 'Osmosis',
        loading: true,
        canGoBack: false,
        canGoForward: false,
      });
    });

    expect(mockCrossWebviewLoadUrl).not.toHaveBeenCalled();
    expect(result.current.tabs.find((tab) => tab.id === 'tab-1')).toEqual(
      expect.objectContaining({
        url: 'https://app.osmosis.zone',
        displayUrl: 'https://app.osmosis.zone/',
        loading: true,
      }),
    );
  });

  // Android reports a page once the web view has opened it. Loading it again
  // adds it to the history twice, so that one back stays on the same page.
  describe('when the web view reports a page it has opened by itself', () => {
    const renderTab = ({ isHomeShown = false } = {}) => {
      const { result } = renderHook(
        () => {
          const [webTabs] = useWebTabsAtom();
          return {
            actions: useBrowserAction().current,
            tabActions: useBrowserTabActions().current,
            tab: webTabs.tabs.find(({ id }) => id === 'tab-1'),
            isHomeShown: useDisplayHomePageAtom()[0],
          };
        },
        { wrapper: createWrapper({ displayHomePage: isHomeShown }) },
      );
      const report = async (
        urls: string | string[],
        params: Partial<IOnWebviewNavigationFnParams> = {},
      ) => {
        await act(async () => {
          for (const url of [urls].flat()) {
            result.current.actions.onNavigation({
              id: 'tab-1',
              url,
              title: 'dApp',
              loading: true,
              canGoBack: true,
              canGoForward: false,
              ...params,
            });
          }
          await flushMicrotasks(20);
        });
      };
      return { result, report };
    };

    beforeEach(() => {
      Object.assign(platformEnv, { isNativeAndroid: true });
      delete lastNavigationFlags['tab-1'];
    });

    it.each([
      ['https://dapp.example/docs/', 'https://dapp.example/docs'],
      [
        'https://dapp.example/login?to=app',
        'https://dapp.example/login?to=app',
      ],
      // The app would turn these three into a web search.
      ['https://my_dapp.example/docs', 'https://my_dapp.example/docs'],
      ['blob:https://dapp.example/1', 'https://previous.example'],
      ['about:blank', 'https://previous.example'],
    ])('does not load %s again on Android', async (url, tabUrl) => {
      const { result, report } = renderTab();
      await report(url);

      expect(mockCrossWebviewLoadUrl).not.toHaveBeenCalled();
      expect(result.current.tab).toEqual(
        expect.objectContaining({
          url: tabUrl,
          displayUrl: url,
          canGoBack: true,
        }),
      );
    });

    it('does not show the page again after the user has left it', async () => {
      const { result, report } = renderTab({ isHomeShown: true });
      await report('https://dapp.example/slow');

      expect(result.current.isHomeShown).toBe(true);
    });

    it('knows after two quick backs that there is no page left', async () => {
      const { result, report } = renderTab();
      await report('https://dapp.example/second');
      await report('https://dapp.example/first', { canGoBack: false });

      expect(result.current.tab).toEqual(
        expect.objectContaining({
          url: 'https://dapp.example/first',
          canGoBack: false,
        }),
      );
    });

    it('stays with the page after a link and a quick back', async () => {
      const { result, report } = renderTab();
      await report(['https://dapp.example/docs', 'https://previous.example/']);

      expect(result.current.tab?.url).toBe('https://previous.example');
    });

    it('drops a search that is in the short check before it opens', async () => {
      const { result, report } = renderTab();
      let answerCheck: (isWithheld: boolean) => void = () => {};
      mockIsWalletSecretSearchInput.mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            answerCheck = resolve;
          }),
      );
      const text = 'how to stake eth';
      const searched = result.current.actions.gotoSite({
        id: 'tab-1',
        url: text,
        title: text,
      });
      await report('https://dapp.example/first');
      await act(async () => answerCheck(false));

      expect(await searched).toBe(false);
      expect(result.current.tab?.url).toBe('https://dapp.example/first');
    });

    it('keeps the address, title and icon for the tab and the recent pages', async () => {
      const page = {
        url: 'https://dapp.example/docs',
        title: 'Docs',
        favicon: 'https://dapp.example/icon.png',
      };
      const bookmark = { ...page, logo: undefined, sortIndex: undefined };
      mockGetBrowserBookmarksRawData.mockResolvedValueOnce({
        data: [bookmark],
      });
      const { result, report } = renderTab();
      await report(page.url, page);

      expect(result.current.tab).toEqual(
        expect.objectContaining({ ...page, isBookmark: true }),
      );
      await act(async () => {
        result.current.tabActions.closeWebTab({
          tabId: 'tab-1',
          entry: 'Menu',
        });
        await flushMicrotasks(20);
      });
      expect(mockAddBrowserHistoryEntries).toHaveBeenCalledWith([
        expect.objectContaining({
          url: page.url,
          title: page.title,
          logo: page.favicon,
        }),
      ]);
    });

    it.each(['http://dapp.example/docs', 'https://192.168.1.1/admin'])(
      'still blocks %s',
      async (url) => {
        const handlePhishingUrl = jest.fn();
        const { result, report } = renderTab();
        await report(url, { handlePhishingUrl });

        expect(handlePhishingUrl).toHaveBeenCalledWith(url);
        expect(result.current.tab).toEqual(tabsFixture[0]);
      },
    );

    it.each([
      'wc://example?uri=wc%3A1',
      'onekey-wallet://url_account?address=1',
      'https://app.onekey.so/r/ABC123/app/perp',
    ])('still leaves the browser with %s', async (url) => {
      const { result, report } = renderTab();
      await report(url);

      expect(mockHandleDeepLinkUrl).toHaveBeenCalledWith({ url });
      expect(result.current.tab).toEqual(tabsFixture[0]);
    });

    // The page is not open yet when these two report it. Desktop reports it as
    // "in place", because its web view opens the page by itself.
    it.each([
      {
        platform: 'iOS',
        env: { isNativeIOS: true },
        tabUrl: 'https://dapp.example/docs',
        isLoadedAndShown: true,
      },
      {
        platform: 'desktop',
        env: { isNative: false, isDesktop: true },
        tabUrl: 'https://dapp.example/docs/',
        isInPlace: true,
        isLoadedAndShown: false,
      },
    ])(
      'handles one page in 500 ms on $platform as before',
      async ({ env, tabUrl, isInPlace, isLoadedAndShown }) => {
        Object.assign(platformEnv, { isNativeAndroid: false, ...env });
        const { result, report } = renderTab({ isHomeShown: true });
        await report('https://dapp.example/docs/', { isInPlace });
        await report('https://dapp.example/next/', { isInPlace });

        expect(result.current.tab?.url).toBe(tabUrl);
        expect(result.current.isHomeShown).toBe(!isLoadedAndShown);
        expect(mockCrossWebviewLoadUrl.mock.calls).toEqual(
          isLoadedAndShown ? [[{ url: tabUrl, tabId: 'tab-1' }]] : [],
        );
      },
    );
  });

  it('does not reload desktop navigation when load validation keeps the current URL', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });

    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [
            {
              id: 'tab-1',
              url: 'https://app.osmosis.zone',
              title: 'Osmosis',
              isActive: true,
              timestamp: 1,
            },
          ],
          displayHomePage: false,
        }),
      },
    );

    await act(async () => {
      result.current.actions.onNavigation({
        id: 'tab-1',
        url: 'https://app.osmosis.zone/',
        title: 'Osmosis',
        loading: true,
        canGoBack: false,
        canGoForward: false,
      });
      await Promise.resolve();
    });

    expect(mockCrossWebviewLoadUrl).not.toHaveBeenCalled();
    expect(result.current.tabs.find((tab) => tab.id === 'tab-1')).toEqual(
      expect.objectContaining({
        url: 'https://app.osmosis.zone',
        displayUrl: 'https://app.osmosis.zone/',
        loading: true,
      }),
    );
  });

  it('treats OneKey referral landing URLs as app routes in the browser', async () => {
    const referralUrl = 'https://app.onekey.so/r/R7EKUT/app/perps';
    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );

    expect(
      result.current.actions.validateWebviewSrc({
        url: referralUrl,
        isTopFrame: true,
      }),
    ).toBe(EValidateUrlEnum.ValidDeeplink);

    let opened!: boolean | void;
    await act(async () => {
      opened = await result.current.actions.gotoSite({
        id: 'tab-1',
        url: referralUrl,
        title: 'Referral',
      });
    });

    expect(opened).toBe(false);
    expect(mockHandleDeepLinkUrl).toHaveBeenCalledWith({ url: referralUrl });
    expect(mockCrossWebviewLoadUrl).not.toHaveBeenCalled();
    expect(result.current.tabs.find((tab) => tab.id === 'tab-1')).toEqual(
      expect.objectContaining({
        url: 'https://previous.example',
      }),
    );
  });

  it('does not switch to the browser when opening a OneKey referral landing URL', () => {
    const referralUrl = 'https://onekey.so/r/R7EKUT';
    mockRootNavigationRef.current.getRootState.mockReturnValue({
      index: 0,
      routes: [
        {
          name: ERootRoutes.Main,
          state: {
            index: 0,
            routes: [{ name: ETabRoutes.Home }],
          },
        },
      ],
    });

    const { result } = renderHook(() => useBrowserAction().current, {
      wrapper: createWrapper(),
    });

    act(() => {
      expect(
        result.current.handleOpenWebSite({
          webSite: {
            title: 'Referral',
            url: referralUrl,
            logo: undefined,
            sortIndex: undefined,
          },
        }),
      ).toBeUndefined();
    });

    expect(mockHandleDeepLinkUrl).toHaveBeenCalledWith({ url: referralUrl });
    expect(mockSwitchTabAsync).not.toHaveBeenCalled();
  });

  it('keeps blocked localhost gotoSite in the browser so the block page is shown', async () => {
    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );

    let opened!: boolean | void;
    await act(async () => {
      opened = await result.current.actions.gotoSite({
        id: 'tab-1',
        url: '127。0。0。1:8888',
        title: '127。0。0。1:8888',
      });
    });

    expect(opened).toBe(true);
    expect(
      result.current.tabs.some((tab) => tab.url === 'http://127.0.0.1:8888'),
    ).toBe(true);
    expect(mockCrossWebviewLoadUrl).not.toHaveBeenCalled();
    expect(
      result.current.tabs.some((tab) => tab.url.includes('google.com/search')),
    ).toBe(false);
  });

  it('opens no web search for text that is a wallet credential', async () => {
    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );
    const tabsBefore = result.current.tabs;

    let opened!: boolean | void;
    await act(async () => {
      opened = await result.current.actions.gotoSite({
        id: 'tab-1',
        url: TEST_MNEMONIC,
        title: TEST_MNEMONIC,
      });
    });

    expect(opened).toBe(false);
    expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(TEST_MNEMONIC);
    expect(result.current.tabs).toEqual(tabsBefore);
    expect(mockCrossWebviewLoadUrl).not.toHaveBeenCalled();
  });

  it('still opens a web search for ordinary text', async () => {
    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );

    let opened!: boolean | void;
    await act(async () => {
      opened = await result.current.actions.gotoSite({
        id: 'tab-1',
        url: 'how to stake eth',
        title: 'how to stake eth',
      });
    });

    expect(opened).toBe(true);
    expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(
      'how to stake eth',
    );
    expect(mockCrossWebviewLoadUrl).toHaveBeenCalledWith({
      url: 'https://www.google.com/search?q=how%20to%20stake%20eth',
      tabId: 'tab-1',
    });
  });

  it('drops a web search whose check answers after the tab opened something else', async () => {
    const { result } = renderHook(() => useBrowserAction().current, {
      wrapper: createWrapper(),
    });
    let answerCheck: (isWalletSecret: boolean) => void = () => {};
    mockIsWalletSecretSearchInput.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          answerCheck = resolve;
        }),
    );
    const url = 'https://example.com/page';

    let searched!: Promise<boolean | void>;
    await act(async () => {
      searched = result.current.gotoSite({
        id: 'tab-1',
        url: 'how to stake eth',
        title: 'how to stake eth',
      });
      await result.current.gotoSite({ id: 'tab-1', url, title: 'Example' });
    });
    let opened!: boolean | void;
    await act(async () => {
      answerCheck(false);
      opened = await searched;
    });

    expect(opened).toBe(false);
    expect(mockCrossWebviewLoadUrl).toHaveBeenCalledTimes(1);
    expect(mockCrossWebviewLoadUrl).toHaveBeenCalledWith({
      url,
      tabId: 'tab-1',
    });
  });

  it.each([
    `localhost: ${TEST_MNEMONIC}`,
    `http://localhost/${TEST_HEX_KEY}`,
    `localhost:3000/tx/0x${TEST_HEX_KEY}`,
  ])(
    'opens nothing for localhost input that holds a wallet credential: %s',
    async (url) => {
      const { result } = renderHook(
        () => {
          const actions = useBrowserAction().current;
          const [webTabs] = useWebTabsAtom();

          return {
            actions,
            tabs: webTabs.tabs,
          };
        },
        {
          wrapper: createWrapper(),
        },
      );
      const tabsBefore = result.current.tabs;

      let opened!: boolean | void;
      await act(async () => {
        opened = await result.current.actions.gotoSite({
          id: 'tab-1',
          url,
          title: url,
        });
      });

      expect(opened).toBe(false);
      expect(result.current.tabs).toEqual(tabsBefore);
      expect(mockCrossWebviewLoadUrl).not.toHaveBeenCalled();
      expect(mockSetBrowserTabsRawData).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['localhost:3000', 'http://localhost:3000'],
    ['localhost: how to stake eth', 'http://localhost: how to stake eth'],
  ])(
    'still opens localhost input without a credential as before: %s',
    async (url, tabUrl) => {
      const { result } = renderHook(
        () => {
          const actions = useBrowserAction().current;
          const [webTabs] = useWebTabsAtom();

          return {
            actions,
            tabs: webTabs.tabs,
          };
        },
        {
          wrapper: createWrapper(),
        },
      );

      let opened!: boolean | void;
      await act(async () => {
        opened = await result.current.actions.gotoSite({
          id: 'tab-1',
          url,
          title: url,
        });
      });

      // Blocked, as the developer setting is off: the tab shows the block
      // page.
      expect(opened).toBe(true);
      expect(result.current.tabs.some((tab) => tab.url === tabUrl)).toBe(true);
      expect(mockCrossWebviewLoadUrl).not.toHaveBeenCalled();
      expect(
        result.current.tabs.some((tab) =>
          tab.url.includes('google.com/search'),
        ),
      ).toBe(false);
    },
  );

  it('lets the tab follow a localhost navigation the page reports', async () => {
    // Local pages load only with the developer setting on.
    (jotaiDefaultStore.get as jest.Mock).mockReturnValue({
      enabled: true,
      settings: {
        allowLocalhostUrlInDAppBrowser: true,
      },
    });
    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [
            {
              id: 'local-tab',
              url: 'http://localhost:3000/',
              title: 'Local',
              isActive: true,
              timestamp: 1,
            },
          ],
          activeTabId: 'local-tab',
          displayHomePage: false,
        }),
      },
    );
    // A public transaction hash in the query has the shape of a private key.
    const url = `http://localhost:3000/tx?hash=0x${TEST_HEX_KEY}`;

    await act(async () => {
      result.current.actions.onNavigation({
        id: 'local-tab',
        url,
        title: 'Local',
        loading: true,
        canGoBack: true,
        canGoForward: false,
      });
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });

    expect(mockIsWalletSecretSearchInput).not.toHaveBeenCalled();
    expect(result.current.tabs.find((tab) => tab.id === 'local-tab')).toEqual(
      expect.objectContaining({ url }),
    );
  });

  // A bookmark, a history entry or a page's new-tab request opens with the
  // link flag, typed or submitted text without it.
  it.each([
    ['opens a localhost link with a transaction hash as before', true],
    ['opens nothing for the same text typed', undefined],
  ])('%s', async (_, isLinkOpen) => {
    // Local pages load only with the developer setting on.
    (jotaiDefaultStore.get as jest.Mock).mockReturnValue({
      enabled: true,
      settings: {
        allowLocalhostUrlInDAppBrowser: true,
      },
    });
    mockRootNavigationRef.current.getRootState.mockReturnValue({
      index: 0,
      routes: [
        {
          name: ERootRoutes.Main,
          state: { index: 0, routes: [{ name: ETabRoutes.Discovery }] },
        },
      ],
    });
    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [webTabs] = useWebTabsAtom();
        return { actions, tabs: webTabs.tabs };
      },
      { wrapper: createWrapper() },
    );
    const url = `http://localhost:3000/tx/0x${TEST_HEX_KEY}`;

    let opened!: boolean | void;
    await act(async () => {
      opened = await result.current.actions.handleOpenWebSiteAndWait({
        webSite: { url, title: url, logo: undefined, sortIndex: undefined },
        isLinkOpen,
      });
    });

    if (isLinkOpen) {
      expect(opened).toBe(true);
      expect(mockIsWalletSecretSearchInput).not.toHaveBeenCalled();
      expect(result.current.tabs.filter((tab) => tab.url === url)).toHaveLength(
        1,
      );
    } else {
      expect(opened).toBe(false);
      expect(mockIsWalletSecretSearchInput).toHaveBeenCalledWith(url);
      expect(result.current.tabs.some((tab) => tab.url === url)).toBe(false);
    }
  });

  it('opens a URL without asking whether it is a wallet credential', async () => {
    const { result } = renderHook(() => useBrowserAction().current, {
      wrapper: createWrapper(),
    });
    // A transaction hash in a URL has the shape of a private key.
    const url = `https://example.com/tx?hash=0x${'0'.repeat(63)}1`;

    let opened!: boolean | void;
    await act(async () => {
      opened = await result.current.gotoSite({
        id: 'tab-1',
        url,
        title: 'Example',
      });
    });

    expect(opened).toBe(true);
    expect(mockIsWalletSecretSearchInput).not.toHaveBeenCalled();
    expect(mockCrossWebviewLoadUrl).toHaveBeenCalledWith({
      url,
      tabId: 'tab-1',
    });
  });

  it('cancels the desktop notification tab switch when blocked during browser startup', async () => {
    Object.assign(platformEnv, { isDesktop: true, isNative: false });
    mockRootNavigationRef.current.getRootState.mockReturnValue({
      index: 0,
      routes: [{ name: ERootRoutes.Main }],
    });
    const loading = createDeferred<{ tabs: IWebTab[] }>();
    mockGetBrowserTabsRawData.mockReturnValueOnce(loading.promise);
    const { result } = renderHook(() => useBrowserAction().current, {
      wrapper: createWrapper({
        tabs: [],
        activeTabId: null,
        browserDataReady: false,
      }),
    });
    let allowed = true;
    await act(async () => {
      const opening = result.current.handleOpenWebSiteAndWait({
        webSite: {
          url: 'https://example.com/',
          title: 'Example',
          logo: undefined,
          sortIndex: undefined,
        },
        shouldReturnToOrigin: false,
        shouldContinue: () => allowed,
      });
      await flushMicrotasks();
      expect(mockGetBrowserTabsRawData).toHaveBeenCalled();
      allowed = false;
      loading.resolve({ tabs: [] });
      await expect(opening).resolves.toBe(false);
    });
    expect(mockSwitchTabAsync).not.toHaveBeenCalled();
  });

  it('hydrates browser tab data before opening a desktop search result from cold start', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });
    mockRootNavigationRef.current.getRootState.mockReturnValue({
      index: 0,
      routes: [
        {
          name: ERootRoutes.Main,
          state: {
            index: 0,
            routes: [{ name: ETabRoutes.Discovery }],
          },
        },
      ],
    });

    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [displayHomePage] = useDisplayHomePageAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          displayHomePage,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [],
          activeTabId: null,
          browserDataReady: false,
        }),
      },
    );
    const emitSpy = jest.spyOn(appEventBus, 'emit');

    await act(async () => {
      result.current.actions.handleOpenWebSite({
        webSite: {
          title: 'Example',
          url: 'https://example.com/',
          logo: undefined,
          sortIndex: undefined,
        },
      });
      await flushMicrotasks(10);
    });

    expect(mockGetBrowserTabsRawData).toHaveBeenCalledTimes(1);
    expect(mockSwitchTabAsync).toHaveBeenCalledWith(ETabRoutes.MultiTabBrowser);
    expect(
      emitSpy.mock.calls.some(
        ([eventName]) =>
          eventName === EAppEventBusNames.ClearSavedBrowserActiveTab,
      ),
    ).toBe(true);
    expect(result.current.displayHomePage).toBe(false);
    expect(
      result.current.tabs.find((tab) => tab.id === result.current.activeTabId),
    ).toEqual(
      expect.objectContaining({
        url: 'https://example.com',
        isActive: true,
      }),
    );
  });

  it('opens a desktop search result when stored browser tabs fail to hydrate', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });
    mockGetBrowserTabsRawData.mockRejectedValueOnce(new Error('read failed'));
    mockRootNavigationRef.current.getRootState.mockReturnValue({
      index: 0,
      routes: [
        {
          name: ERootRoutes.Main,
          state: {
            index: 0,
            routes: [{ name: ETabRoutes.Discovery }],
          },
        },
      ],
    });

    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [displayHomePage] = useDisplayHomePageAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          displayHomePage,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [],
          activeTabId: null,
          browserDataReady: false,
        }),
      },
    );

    await act(async () => {
      result.current.actions.handleOpenWebSite({
        webSite: {
          title: 'Example',
          url: 'https://example.com/',
          logo: undefined,
          sortIndex: undefined,
        },
      });
      await flushMicrotasks(10);
    });

    expect(mockGetBrowserTabsRawData).toHaveBeenCalledTimes(1);
    expect(mockSwitchTabAsync).toHaveBeenCalledWith(ETabRoutes.MultiTabBrowser);
    expect(result.current.displayHomePage).toBe(false);
    expect(
      result.current.tabs.find((tab) => tab.id === result.current.activeTabId),
    ).toEqual(
      expect.objectContaining({
        url: 'https://example.com',
        isActive: true,
      }),
    );
    expect(
      mockSetBrowserTabsRawData.mock.calls.some(
        ([payload]) => (payload as { tabs: IWebTab[] }).tabs.length === 0,
      ),
    ).toBe(false);
  });

  it('recovers a timed-out desktop browser data waiter before opening a search result', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });
    mockRootNavigationRef.current.getRootState.mockReturnValue({
      index: 0,
      routes: [
        {
          name: ERootRoutes.Main,
          state: {
            index: 0,
            routes: [{ name: ETabRoutes.Discovery }],
          },
        },
      ],
    });

    const staleReady = createDeferred<void>();
    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [],
          activeTabId: null,
          browserDataReady: false,
          browserDataReadyWaiter: {
            promise: staleReady.promise,
            resolve: () => staleReady.resolve(),
            startedAt: 0,
          },
        }),
      },
    );

    await act(async () => {
      result.current.actions.handleOpenWebSite({
        webSite: {
          title: 'Example',
          url: 'https://example.com/',
          logo: undefined,
          sortIndex: undefined,
        },
      });
      await flushMicrotasks(10);
    });

    expect(mockGetBrowserTabsRawData).toHaveBeenCalledTimes(1);
    expect(mockSwitchTabAsync).toHaveBeenCalledWith(ETabRoutes.MultiTabBrowser);
    expect(
      result.current.tabs.find((tab) => tab.id === result.current.activeTabId),
    ).toEqual(
      expect.objectContaining({
        url: 'https://example.com',
        isActive: true,
      }),
    );
  });

  it('does not let an in-flight ensure hydration overwrite tabs after browser data becomes ready', async () => {
    const activeDappTab: IWebTab = {
      id: 'dapp-tab',
      url: 'https://app.uniswap.org',
      title: 'Uniswap',
      isActive: true,
      timestamp: 10,
    };
    const staleRead = createDeferred<{ tabs: IWebTab[] }>();
    mockGetBrowserTabsRawData.mockReturnValueOnce(staleRead.promise);
    const { result } = renderHook(
      () => {
        const actions = useBrowserTabActions().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: tabsFixture,
          activeTabId: 'tab-1',
          browserDataReady: false,
        }),
      },
    );

    let hydrationResultPromise: Promise<boolean> | undefined;
    await act(async () => {
      hydrationResultPromise = result.current.actions.ensureBrowserDataReady();
      await flushMicrotasks(2);
    });
    expect(mockGetBrowserTabsRawData).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.actions.setBrowserDataReady();
      result.current.actions.addWebTab(activeDappTab);
      await flushMicrotasks(5);
    });
    const persistCallsAfterDappOpen =
      mockSetBrowserTabsRawData.mock.calls.length;

    let hydrationResult = false;
    await act(async () => {
      staleRead.resolve({ tabs: tabsFixture });
      hydrationResult = Boolean(await hydrationResultPromise);
      await flushMicrotasks(10);
    });

    expect(hydrationResult).toBe(true);
    expect(mockSetBrowserTabsRawData).toHaveBeenCalledTimes(
      persistCallsAfterDappOpen,
    );
    expect(result.current.activeTabId).toBe(activeDappTab.id);
    expect(result.current.tabs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: activeDappTab.id,
          url: activeDappTab.url,
          isActive: true,
        }),
      ]),
    );
  });

  it('treats a stored tabs read failure as empty browser data hydration', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });
    mockGetBrowserTabsRawData.mockRejectedValueOnce(new Error('read failed'));
    const { result } = renderHook(
      () => {
        const actions = useBrowserTabActions().current;
        const [browserDataReady] = useBrowserDataReadyAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          browserDataReady,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [],
          activeTabId: null,
          browserDataReady: false,
        }),
      },
    );

    let hydrationResult = false;
    await act(async () => {
      hydrationResult = await result.current.actions.ensureBrowserDataReady();
      await flushMicrotasks(5);
    });

    expect(hydrationResult).toBe(true);
    expect(result.current.browserDataReady).toBe(true);
    expect(result.current.tabs).toEqual([]);
    expect(mockGetBrowserTabsRawData).toHaveBeenCalledTimes(1);
    expect(mockSetBrowserTabsRawData).not.toHaveBeenCalled();
  });

  it('hydrates stored browser tabs without persisting the stored snapshot', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });
    mockGetBrowserTabsRawData.mockResolvedValueOnce({ tabs: tabsFixture });
    const { result } = renderHook(
      () => {
        const actions = useBrowserTabActions().current;
        const [browserDataReady] = useBrowserDataReadyAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          browserDataReady,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [],
          activeTabId: null,
          browserDataReady: false,
        }),
      },
    );

    let hydrationResult = false;
    await act(async () => {
      hydrationResult = await result.current.actions.ensureBrowserDataReady();
      await flushMicrotasks(5);
    });

    expect(hydrationResult).toBe(true);
    expect(result.current.browserDataReady).toBe(true);
    expect(result.current.tabs.map((tab) => tab.id)).toEqual([
      'tab-1',
      'tab-2',
    ]);
    expect(mockGetBrowserTabsRawData).toHaveBeenCalledTimes(1);
    expect(mockSetBrowserTabsRawData).not.toHaveBeenCalled();
  });

  it('does not overwrite ready browser tabs with a stale stored snapshot when the desktop browser page mounts', async () => {
    const activeDappTab: IWebTab = {
      id: 'dapp-tab',
      url: 'https://app.uniswap.org',
      title: 'Uniswap',
      isActive: true,
      timestamp: 10,
    };
    mockGetBrowserTabsRawData.mockResolvedValueOnce({ tabs: tabsFixture });
    const Wrapper = createWrapper({
      tabs: [activeDappTab],
      activeTabId: activeDappTab.id,
      displayHomePage: false,
      browserDataReady: true,
    });

    render(<HandleRebuildBrowserData />, { wrapper: Wrapper });
    await act(async () => {
      await flushMicrotasks(10);
    });

    const { result } = renderHook(
      () => {
        const [activeTabId] = useActiveTabIdAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          activeTabId,
          tabs: webTabs.tabs,
        };
      },
      { wrapper: Wrapper },
    );

    expect(mockGetBrowserTabsRawData).not.toHaveBeenCalled();
    expect(result.current.activeTabId).toBe(activeDappTab.id);
    expect(result.current.tabs).toEqual([
      expect.objectContaining({
        id: activeDappTab.id,
        url: activeDappTab.url,
        isActive: true,
      }),
    ]);
  });

  it('does not let an in-flight rebuild overwrite tabs after browser data becomes ready', async () => {
    const activeDappTab: IWebTab = {
      id: 'dapp-tab',
      url: 'https://app.uniswap.org',
      title: 'Uniswap',
      isActive: true,
      timestamp: 10,
    };
    const staleRead = createDeferred<{ tabs: IWebTab[] }>();
    mockGetBrowserTabsRawData.mockReturnValueOnce(staleRead.promise);
    const Wrapper = createWrapper({
      tabs: tabsFixture,
      activeTabId: 'tab-1',
      displayHomePage: true,
      browserDataReady: false,
    });

    render(<HandleRebuildBrowserData />, { wrapper: Wrapper });
    const { result } = renderHook(
      () => {
        const actions = useBrowserTabActions().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          tabs: webTabs.tabs,
        };
      },
      { wrapper: Wrapper },
    );

    await act(async () => {
      await flushMicrotasks(2);
    });
    expect(mockGetBrowserTabsRawData).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.actions.setBrowserDataReady();
      result.current.actions.addWebTab(activeDappTab);
      await flushMicrotasks(5);
    });
    const persistCallsAfterDappOpen =
      mockSetBrowserTabsRawData.mock.calls.length;

    await act(async () => {
      staleRead.resolve({ tabs: tabsFixture });
      await flushMicrotasks(10);
    });

    expect(mockSetBrowserTabsRawData).toHaveBeenCalledTimes(
      persistCallsAfterDappOpen,
    );
    expect(result.current.activeTabId).toBe(activeDappTab.id);
    expect(result.current.tabs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: activeDappTab.id,
          url: activeDappTab.url,
          isActive: true,
        }),
      ]),
    );
  });

  it('hydrates browser tab data before opening a native search result from cold start', async () => {
    mockRootNavigationRef.current.getRootState.mockReturnValue({
      index: 0,
      routes: [
        {
          name: ERootRoutes.Main,
          state: {
            index: 0,
            routes: [{ name: ETabRoutes.Home }],
          },
        },
      ],
    });

    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [displayHomePage] = useDisplayHomePageAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          displayHomePage,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [],
          activeTabId: null,
          browserDataReady: false,
        }),
      },
    );
    const emitSpy = jest.spyOn(appEventBus, 'emit');

    await act(async () => {
      result.current.actions.handleOpenWebSite({
        webSite: {
          title: 'Example',
          url: 'https://example.com/',
          logo: undefined,
          sortIndex: undefined,
        },
      });
      await flushMicrotasks(10);
    });

    expect(mockSwitchTabAsync).toHaveBeenCalledWith(ETabRoutes.Discovery);
    expect(
      emitSpy.mock.calls.some(
        ([eventName]) =>
          eventName === EAppEventBusNames.SwitchDiscoveryTabInNative,
      ),
    ).toBe(true);
    expect(mockGetBrowserTabsRawData).toHaveBeenCalledTimes(1);
    expect(result.current.displayHomePage).toBe(false);
    expect(
      result.current.tabs.find((tab) => tab.id === result.current.activeTabId),
    ).toEqual(
      expect.objectContaining({
        url: 'https://example.com',
        isActive: true,
      }),
    );
  });

  it('reports a failed notification DApp tab switch and opens the DApp once on retry', async () => {
    const failure = new Error('Synthetic tab switch failure');
    mockSwitchTabAsync.mockRejectedValueOnce(failure);
    mockRootNavigationRef.current.getRootState.mockReturnValue({
      index: 0,
      routes: [
        {
          name: ERootRoutes.Main,
          state: { index: 0, routes: [{ name: ETabRoutes.Home }] },
        },
      ],
    });
    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [webTabs] = useWebTabsAtom();
        return { actions, tabs: webTabs.tabs };
      },
      { wrapper: createWrapper() },
    );
    const open = () =>
      result.current.actions.handleOpenWebSiteAndWait({
        webSite: {
          url: 'https://example.com',
          title: 'Example',
          logo: undefined,
          sortIndex: undefined,
        },
      });
    const opened = () =>
      result.current.tabs.filter((tab) => tab.url === 'https://example.com');

    await act(async () => {
      await expect(open()).rejects.toBe(failure);
    });
    expect(opened()).toHaveLength(0);
    await act(async () => {
      await expect(open()).resolves.toBe(true);
    });
    expect(opened()).toHaveLength(1);
  });

  it('logs legacy website navigation failures while keeping the caller synchronous', async () => {
    mockSwitchTabAsync.mockRejectedValueOnce(new Error('Synthetic failure'));
    mockRootNavigationRef.current.getRootState.mockReturnValue({
      index: 0,
      routes: [
        {
          name: ERootRoutes.Main,
          state: { index: 0, routes: [{ name: ETabRoutes.Home }] },
        },
      ],
    });
    const { result } = renderHook(() => useBrowserAction().current, {
      wrapper: createWrapper(),
    });
    const logError = jest.spyOn(defaultLogger.app.error, 'log');

    try {
      await act(async () => {
        expect(
          result.current.handleOpenWebSite({
            webSite: {
              url: 'https://example.com',
              title: 'Example',
              logo: undefined,
              sortIndex: undefined,
            },
          }),
        ).toBeUndefined();
      });
      expect(logError).toHaveBeenCalledWith('Failed to open website');
    } finally {
      logError.mockRestore();
    }
  });

  it('opens a native search result when stored browser tabs fail to hydrate', async () => {
    mockGetBrowserTabsRawData.mockRejectedValueOnce(new Error('read failed'));
    mockRootNavigationRef.current.getRootState.mockReturnValue({
      index: 0,
      routes: [
        {
          name: ERootRoutes.Main,
          state: {
            index: 0,
            routes: [{ name: ETabRoutes.Home }],
          },
        },
      ],
    });

    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [displayHomePage] = useDisplayHomePageAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          displayHomePage,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper({
          tabs: [],
          activeTabId: null,
          browserDataReady: false,
        }),
      },
    );
    const emitSpy = jest.spyOn(appEventBus, 'emit');

    await act(async () => {
      result.current.actions.handleOpenWebSite({
        webSite: {
          title: 'Example',
          url: 'https://example.com/',
          logo: undefined,
          sortIndex: undefined,
        },
      });
      await flushMicrotasks(10);
    });

    expect(mockSwitchTabAsync).toHaveBeenCalledWith(ETabRoutes.Discovery);
    expect(
      emitSpy.mock.calls.some(
        ([eventName]) =>
          eventName === EAppEventBusNames.SwitchDiscoveryTabInNative,
      ),
    ).toBe(true);
    expect(mockGetBrowserTabsRawData).toHaveBeenCalledTimes(1);
    expect(result.current.displayHomePage).toBe(false);
    expect(
      result.current.tabs.find((tab) => tab.id === result.current.activeTabId),
    ).toEqual(
      expect.objectContaining({
        url: 'https://example.com',
        isActive: true,
      }),
    );
    expect(
      mockSetBrowserTabsRawData.mock.calls.some(
        ([payload]) => (payload as { tabs: IWebTab[] }).tabs.length === 0,
      ),
    ).toBe(false);
  });

  it('creates the desktop destination tab before switching to MultiTabBrowser', async () => {
    Object.assign(platformEnv, {
      isDesktop: true,
      isNative: false,
      isNativeAndroid: false,
      isNativeIOS: false,
    });
    mockRootNavigationRef.current.getRootState.mockReturnValue({
      index: 0,
      routes: [
        {
          name: ERootRoutes.Main,
          state: {
            index: 0,
            routes: [{ name: ETabRoutes.Discovery }],
          },
        },
      ],
    });

    const { result } = renderHook(
      () => {
        const actions = useBrowserAction().current;
        const [activeTabId] = useActiveTabIdAtom();
        const [webTabs] = useWebTabsAtom();

        return {
          actions,
          activeTabId,
          tabs: webTabs.tabs,
        };
      },
      {
        wrapper: createWrapper(),
      },
    );
    const emitSpy = jest.spyOn(appEventBus, 'emit');

    await act(async () => {
      result.current.actions.handleOpenWebSite({
        webSite: {
          title: 'Example',
          url: 'https://example.com/',
          logo: undefined,
          sortIndex: undefined,
        },
      });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    const switchOrder = mockSwitchTabAsync.mock.invocationCallOrder[0];
    const activeDestinationTabSaveOrder =
      mockSetBrowserTabsRawData.mock.invocationCallOrder.find(
        (_, callIndex) => {
          const payload = mockSetBrowserTabsRawData.mock.calls[
            callIndex
          ]?.[0] as { tabs?: IWebTab[] } | undefined;
          return payload?.tabs?.some(
            (tab) => tab.url === 'https://example.com' && tab.isActive,
          );
        },
      );

    expect(mockSwitchTabAsync).toHaveBeenCalledWith(ETabRoutes.MultiTabBrowser);
    const clearSavedActiveTabOrder = emitSpy.mock.invocationCallOrder.find(
      (_, callIndex) =>
        emitSpy.mock.calls[callIndex]?.[0] ===
        EAppEventBusNames.ClearSavedBrowserActiveTab,
    );
    expect(clearSavedActiveTabOrder).toBeDefined();
    expect(activeDestinationTabSaveOrder).toBeDefined();
    expect(activeDestinationTabSaveOrder).toBeLessThan(switchOrder);
    expect(clearSavedActiveTabOrder).toBeLessThan(switchOrder);
    expect(result.current.activeTabId).not.toBe('tab-1');
    expect(
      result.current.tabs.find((tab) => tab.id === result.current.activeTabId),
    ).toEqual(expect.objectContaining({ url: 'https://example.com' }));
  });
});

it('waits for the history clear write before reporting a committed deletion', async () => {
  const write = createDeferred<{ data: [] }>();
  mockSetBrowserHistoryRawData.mockReturnValueOnce(write.promise);
  const { result } = renderHook(() => useBrowserHistoryAction().current, {
    wrapper: createWrapper(),
  });
  const completed = jest.fn();
  const clear = result.current.removeAllBrowserHistory().then(completed);
  await flushMicrotasks();
  expect(mockSetBrowserHistoryRawData).toHaveBeenLastCalledWith({ data: [] });
  expect(completed).not.toHaveBeenCalled();
  write.resolve({ data: [] });
  await clear;
  expect(completed).toHaveBeenCalledWith(true);
});
