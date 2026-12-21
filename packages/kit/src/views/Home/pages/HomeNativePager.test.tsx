import * as React from 'react';
import { createRef } from 'react';

import { act, render } from '@testing-library/react-native';
import * as jsxRuntime from 'react/jsx-runtime';

import type { ITabContainerRef } from '@onekeyhq/components';
import { useAppPager } from '@onekeyhq/kit/src/components/AppPager/context';
import { isValidSnapshotCacheKey } from '@onekeyhq/shared/src/storage/SnapshotCache/createSnapshotCacheSync';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EHomeWalletTab } from '@onekeyhq/shared/types/wallet';

import { SpotlightScrollStateContext } from '../../../components/Spotlight/SpotlightScrollStateContext';

import { beginHomeHeaderMotion } from './homeHeaderMotion';
import { HomeNativePager } from './HomeNativePager.native';
import { HOME_PAGE_CONTENT_MAX_WIDTH } from './homePageContentMaxWidth';

import type { ISpotlightScrollState } from '../../../components/Spotlight/SpotlightScrollStateContext';
import type { LayoutChangeEvent } from 'react-native';

let mockRenderParentHeader = false;
const mockWindowDimensions = {
  width: 400,
  height: 850,
  scale: 3,
  fontScale: 1,
};
let mockRtl = false;
let mockRenderPageDescendants = false;
let mockMountedPageLifecycle = false;
let mockReadyWithMapping = false;
let mockEmitCapabilityOnMount = false;
let mockParentComponentLookup: ((key: PropertyKey) => unknown) | undefined;
const mockControllerInputs: Array<
  Parameters<
    typeof import('@onekeyhq/kit/src/components/AppPager/useAppPagerController').useAppPagerController
  >[0]
> = [];
jest.mock('@onekeyhq/kit/src/components/AppPager/useAppPagerController', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit/src/components/AppPager/useAppPagerController')
  >('@onekeyhq/kit/src/components/AppPager/useAppPagerController');
  return {
    useAppPagerController: (
      input: Parameters<typeof actual.useAppPagerController>[0],
    ) => {
      mockControllerInputs.push(input);
      return actual.useAppPagerController(input);
    },
  };
});
const mockSetPage = jest.fn();
const mockScrollToPageTop = jest.fn();
const mockNativeHostSessions: object[] = [];
const mockSetPageWithoutAnimation = jest.fn();
const mockHeaderHeightCommits: number[] = [];
const mockNativeEvents: {
  onScrollEdgeCapability?: (event: {
    nativeEvent: { available: boolean };
  }) => void;
  onMountedPagesChanged?: (event: { pageKeys: readonly string[] }) => void;
  onCollapsibleStateChanged?: (event: {
    nativeEvent: {
      position: number;
      pageKey: string;
      headerOffset: number;
      headerSettledAtTop: boolean;
    };
  }) => void;
  headerHeight?: number;
  header?: React.ReactElement<{ onLayout: (event: LayoutChangeEvent) => void }>;
  stickyHeaderHeight?: number;
  stickyHeader?: React.ReactElement<{
    children?: React.ReactNode;
    onLayout: (event: LayoutChangeEvent) => void;
  }>;
  topOverlay?: React.ReactNode;
  topOverlayHeightHint?: number;
  onPageScroll?: (event: {
    nativeEvent: { position: number; offset: number };
  }) => void;
  onPageSelected?: (event: { nativeEvent: { position: number } }) => void;
  onPageScrollStateChanged?: (event: {
    nativeEvent: { pageScrollState: 'idle' | 'dragging' | 'settling' };
  }) => void;
} = {};

jest.mock('react-native', () => {
  const native =
    jest.requireActual<typeof import('react-native')>('react-native');
  const react = jest.requireActual<typeof import('react')>('react');
  // The root Jest config also discovers the CLI shim, which has no View host.
  const View = ({
    children,
    ...props
  }: React.ComponentPropsWithRef<typeof native.View>) =>
    react.createElement('View', props, children);
  return new Proxy(native, {
    get: (target, key): unknown => {
      if (key === 'View') return View;
      if (key === 'useWindowDimensions') return () => mockWindowDimensions;
      if (key === 'I18nManager') return { isRTL: mockRtl };
      return Reflect.get(target, key);
    },
  });
});

jest.mock(
  '@onekeyhq/components',
  () =>
    new Proxy(
      {
        useTheme: () => ({ bgApp: { val: '#ffffff' } }),
        useThemeName: () => 'light',
      },
      {
        get: (target, key): unknown =>
          mockParentComponentLookup?.(key) ?? Reflect.get(target, key),
      },
    ),
);
jest.mock('./perpsChainTrace', () => ({ debugPerpsChain: jest.fn() }));
jest.mock('../components/HistoryFilter', () => ({
  HistoryFilterAppliedRow: () => null,
  HistoryFilterBar: () => null,
  HistoryFilterProvider: ({ children }: { children: React.ReactNode }) =>
    children,
}));
jest.mock('react-native-pager-view', () => ({
  ScrollEdgeEffect: { Hard: 'hard', Soft: 'soft' },
  CollapsiblePagerView: ({
    ref,
    ...events
  }: {
    ref: React.Ref<unknown>;
    children?: React.ReactNode;
  } & typeof mockNativeEvents) => {
    Object.assign(mockNativeEvents, events);
    const { useImperativeHandle, useLayoutEffect, useRef } =
      jest.requireActual<typeof import('react')>('react');
    const mountSignature = useRef('');
    const hostSession = useRef({});
    useLayoutEffect(() => {
      mockNativeHostSessions.push(hostSession.current);
    }, []);
    useLayoutEffect(() => {
      if (mockEmitCapabilityOnMount) {
        events.onScrollEdgeCapability?.({ nativeEvent: { available: true } });
      }
      if (events.headerHeight !== undefined) {
        mockHeaderHeightCommits.push(events.headerHeight);
      }
      if (mockMountedPageLifecycle) {
        const pageKeys = React.Children.toArray(events.children).map((child) =>
          String((child as React.ReactElement).key),
        );
        const signature = JSON.stringify(pageKeys);
        if (signature !== mountSignature.current) {
          mountSignature.current = signature;
          events.onMountedPagesChanged?.({ pageKeys });
          if (mockReadyWithMapping)
            events.onCollapsibleStateChanged?.({
              nativeEvent: {
                position: 0,
                pageKey: pageKeys[0],
                headerOffset: 0,
                headerSettledAtTop: true,
              },
            });
        }
      }
    });
    useImperativeHandle(ref, () => ({
      setPage: mockSetPage,
      setPageWithoutAnimation: mockSetPageWithoutAnimation,
      scrollToPageTop: mockScrollToPageTop,
    }));
    if (mockRenderPageDescendants)
      return (
        <>
          {events.header}
          {events.children}
        </>
      );
    return mockRenderParentHeader ? (
      <>
        {events.header}
        {events.topOverlay}
      </>
    ) : null;
  },
}));
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  return { useSharedValue: (value: unknown) => useRef({ value }).current };
});

const headerTestProps = {
  tabs: [{ id: EHomeWalletTab.Portfolio, name: 'Spot', component: null }],
  renderHeader: () => null,
  renderTabBar: () => null,
  onTabChange: jest.fn(),
};
const headerLayoutEvent = (height: number): LayoutChangeEvent =>
  ({
    nativeEvent: { layout: { x: 0, y: 0, width: 400, height } },
  }) as LayoutChangeEvent;

it('uses the hard edge for the fixed Home header', () => {
  const screen = render(
    <HomeNativePager
      {...headerTestProps}
      topOverlay={<React.Fragment />}
      topOverlayHeightHint={162}
    />,
  );
  expect(mockNativeEvents).toHaveProperty('topScrollEdgeEffect', 'hard');
  expect(mockNativeEvents).toHaveProperty('topOverlayHeightHint', 162);
  screen.rerender(<HomeNativePager {...headerTestProps} />);
  expect(mockNativeEvents).toHaveProperty('topScrollEdgeEffect', undefined);
});

it('replays a capability received before the parent layout effect and clears it on unmount', () => {
  mockEmitCapabilityOnMount = true;
  const onTopScrollEdgeCapability = jest.fn();
  const screen = render(
    <HomeNativePager
      {...headerTestProps}
      onTopScrollEdgeCapability={onTopScrollEdgeCapability}
    />,
  );
  mockEmitCapabilityOnMount = false;
  expect(onTopScrollEdgeCapability).toHaveBeenCalledWith(true);
  screen.unmount();
  expect(onTopScrollEdgeCapability).toHaveBeenLastCalledWith(false);
});

it('keeps the capability available after StrictMode effect reconnection', () => {
  mockEmitCapabilityOnMount = true;
  const onTopScrollEdgeCapability = jest.fn();
  const screen = render(
    <React.StrictMode>
      <HomeNativePager
        {...headerTestProps}
        onTopScrollEdgeCapability={onTopScrollEdgeCapability}
      />
    </React.StrictMode>,
  );
  mockEmitCapabilityOnMount = false;
  expect(onTopScrollEdgeCapability).toHaveBeenCalledTimes(3);
  expect(onTopScrollEdgeCapability).toHaveBeenNthCalledWith(1, true);
  expect(onTopScrollEdgeCapability).toHaveBeenNthCalledWith(2, false);
  expect(onTopScrollEdgeCapability).toHaveBeenNthCalledWith(3, true);
  screen.unmount();
});

it('replays inherited capability through StrictMode and clears it before a native receipt', () => {
  const onTopScrollEdgeCapability = jest.fn();
  const screen = render(
    <React.StrictMode>
      <HomeNativePager
        {...headerTestProps}
        topEdgeActive
        onTopScrollEdgeCapability={onTopScrollEdgeCapability}
      />
    </React.StrictMode>,
  );
  expect(onTopScrollEdgeCapability.mock.calls).toEqual([
    [true],
    [false],
    [true],
  ]);
  screen.unmount();
  expect(onTopScrollEdgeCapability).toHaveBeenLastCalledWith(false);
});

it('ignores a stale native callback after same-owner remount', () => {
  const onTopScrollEdgeCapability = jest.fn();
  const first = render(
    <HomeNativePager
      {...headerTestProps}
      onTopScrollEdgeCapability={onTopScrollEdgeCapability}
    />,
  );
  const oldHandler = mockNativeEvents.onScrollEdgeCapability;
  act(() => oldHandler?.({ nativeEvent: { available: true } }));
  first.unmount();
  const second = render(
    <HomeNativePager
      {...headerTestProps}
      onTopScrollEdgeCapability={onTopScrollEdgeCapability}
    />,
  );
  const callsBeforeStaleEvent = onTopScrollEdgeCapability.mock.calls.length;
  act(() => oldHandler?.({ nativeEvent: { available: true } }));
  expect(onTopScrollEdgeCapability).toHaveBeenCalledTimes(
    callsBeforeStaleEvent,
  );
  act(() =>
    mockNativeEvents.onScrollEdgeCapability?.({
      nativeEvent: { available: true },
    }),
  );
  expect(onTopScrollEdgeCapability).toHaveBeenLastCalledWith(true);
  second.unmount();
});

it('does not let an old owner callback overwrite a replacement instance', () => {
  const oldOwner = jest.fn();
  const newOwner = jest.fn();
  const first = render(
    <HomeNativePager
      {...headerTestProps}
      onTopScrollEdgeCapability={oldOwner}
    />,
  );
  const oldHandler = mockNativeEvents.onScrollEdgeCapability;
  act(() => oldHandler?.({ nativeEvent: { available: true } }));
  first.unmount();
  const second = render(
    <HomeNativePager
      {...headerTestProps}
      onTopScrollEdgeCapability={newOwner}
    />,
  );
  act(() =>
    mockNativeEvents.onScrollEdgeCapability?.({
      nativeEvent: { available: true },
    }),
  );
  const oldOwnerCallsBeforeStaleEvent = oldOwner.mock.calls.length;
  act(() => oldHandler?.({ nativeEvent: { available: true } }));
  expect(oldOwner).toHaveBeenCalledTimes(oldOwnerCallsBeforeStaleEvent);
  expect(newOwner).toHaveBeenCalledTimes(1);
  expect(newOwner).toHaveBeenLastCalledWith(true);
  second.unmount();
});

it('does not report an unmount when the callback prop changes', () => {
  const firstCallback = jest.fn();
  const nextCallback = jest.fn();
  const screen = render(
    <HomeNativePager
      {...headerTestProps}
      onTopScrollEdgeCapability={firstCallback}
    />,
  );
  act(() =>
    mockNativeEvents.onScrollEdgeCapability?.({
      nativeEvent: { available: true },
    }),
  );
  screen.rerender(
    <HomeNativePager
      {...headerTestProps}
      onTopScrollEdgeCapability={nextCallback}
    />,
  );
  expect(nextCallback).not.toHaveBeenCalled();
  screen.unmount();
  expect(nextCallback).toHaveBeenCalledWith(false);
});

it.each([292, 236, undefined])(
  'starts with header hint %s or the default height',
  (headerHeightHint) => {
    render(
      <HomeNativePager
        {...headerTestProps}
        headerHeightHint={headerHeightHint}
      />,
    );
    expect(mockNativeEvents.headerHeight).toBe(headerHeightHint ?? 182);
  },
);

it('corrects the hint with layout and retains measurement for a stable hint', () => {
  mockHeaderHeightCommits.length = 0;
  const { rerender } = render(
    <HomeNativePager {...headerTestProps} headerHeightHint={292} />,
  );
  act(() => mockNativeEvents.header?.props.onLayout(headerLayoutEvent(301.2)));
  expect(mockNativeEvents.headerHeight).toBe(302);
  rerender(<HomeNativePager {...headerTestProps} headerHeightHint={292} />);
  expect(mockNativeEvents.headerHeight).toBe(302);

  rerender(<HomeNativePager {...headerTestProps} headerHeightHint={240} />);
  expect(mockNativeEvents.headerHeight).toBe(240);
  act(() => mockNativeEvents.header?.props.onLayout(headerLayoutEvent(248.5)));
  expect(mockNativeEvents.headerHeight).toBe(249);
  rerender(<HomeNativePager {...headerTestProps} />);
  expect(mockNativeEvents.headerHeight).toBe(182);
  expect(mockHeaderHeightCommits).toEqual([292, 302, 302, 240, 249, 182]);
});

it('rejects stale header layouts for a different identity with the same numeric hint', () => {
  const screen = render(
    <HomeNativePager
      {...headerTestProps}
      headerHeightHint={292}
      headerLayoutKey="ordinary"
    />,
  );
  const stale = mockNativeEvents.header?.props.onLayout;
  screen.rerender(
    <HomeNativePager
      {...headerTestProps}
      headerHeightHint={292}
      headerLayoutKey="watch"
    />,
  );
  act(() => stale?.(headerLayoutEvent(370)));
  expect(mockNativeEvents.headerHeight).toBe(292);
  act(() => mockNativeEvents.header?.props.onLayout(headerLayoutEvent(300)));
  expect(mockNativeEvents.headerHeight).toBe(300);
});

it('keeps the measured height when the variant changes during a header motion', () => {
  let endMotion: (() => void) | undefined;
  try {
    const screen = render(
      <HomeNativePager
        {...headerTestProps}
        headerHeightHint={292}
        headerLayoutKey="banner"
      />,
    );
    act(() => {
      endMotion = beginHomeHeaderMotion();
    });
    // The last banner folds away and the pager follows the header.
    act(() => mockNativeEvents.header?.props.onLayout(headerLayoutEvent(201)));
    expect(mockNativeEvents.headerHeight).toBe(201);
    // The variant changes as the fold ends; the settled header sends no
    // layout, so the plain variant's fallback hint must not replace it.
    screen.rerender(
      <HomeNativePager
        {...headerTestProps}
        headerHeightHint={182}
        headerLayoutKey="plain"
      />,
    );
    expect(mockNativeEvents.headerHeight).toBe(201);
    act(() => endMotion?.());
    expect(mockNativeEvents.headerHeight).toBe(201);
    // Outside a motion a new variant still starts from its hint.
    screen.rerender(
      <HomeNativePager
        {...headerTestProps}
        headerHeightHint={240}
        headerLayoutKey="other"
      />,
    );
    expect(mockNativeEvents.headerHeight).toBe(240);
  } finally {
    act(() => endMotion?.());
  }
});

it('snapshots sticky layout before queued state updates read a pooled event', () => {
  render(<HomeNativePager {...headerTestProps} />);
  const onLayout = mockNativeEvents.stickyHeader?.props.onLayout;
  const pooledEvent = headerLayoutEvent(49.2);
  act(() => {
    onLayout?.(headerLayoutEvent(48));
    onLayout?.(pooledEvent);
    Object.defineProperty(pooledEvent, 'nativeEvent', { value: null });
  });
  expect(mockNativeEvents.stickyHeaderHeight).toBe(50);
});

it('resets A -> B -> A without a B measurement and ignores stale layouts', () => {
  mockHeaderHeightCommits.length = 0;
  const { rerender } = render(
    <HomeNativePager {...headerTestProps} headerHeightHint={292} />,
  );
  const oldAOnLayout = mockNativeEvents.header?.props.onLayout;
  act(() => oldAOnLayout?.(headerLayoutEvent(310)));
  expect(mockNativeEvents.headerHeight).toBe(310);

  rerender(<HomeNativePager {...headerTestProps} headerHeightHint={240} />);
  expect(mockNativeEvents.headerHeight).toBe(240);
  const oldBOnLayout = mockNativeEvents.header?.props.onLayout;
  act(() => oldAOnLayout?.(headerLayoutEvent(320)));
  expect(mockNativeEvents.headerHeight).toBe(240);

  rerender(<HomeNativePager {...headerTestProps} headerHeightHint={292} />);
  expect(mockNativeEvents.headerHeight).toBe(292);
  act(() => {
    oldAOnLayout?.(headerLayoutEvent(320));
    oldBOnLayout?.(headerLayoutEvent(250));
  });
  expect(mockNativeEvents.headerHeight).toBe(292);
  act(() => mockNativeEvents.header?.props.onLayout(headerLayoutEvent(304)));
  expect(mockNativeEvents.headerHeight).toBe(304);
  expect(mockHeaderHeightCommits).toEqual([292, 310, 240, 292, 304]);
});

it.each([
  ['Spot', 'Perps', 1, true],
  ['Spot', 'History', 3, false],
  ['History', 'NFT', 2, true],
  ['History', 'Spot', 0, false],
] as const)(
  'switches from %s to %s with the default distance policy',
  (initialTabName, targetName, targetIndex, animated) => {
    mockSetPage.mockClear();
    mockSetPageWithoutAnimation.mockClear();
    const ref = createRef<ITabContainerRef>();
    render(
      <HomeNativePager
        ref={ref}
        tabs={[
          { id: EHomeWalletTab.Portfolio, name: 'Spot', component: null },
          { id: EHomeWalletTab.Perps, name: 'Perps', component: null },
          { id: EHomeWalletTab.NFT, name: 'NFT', component: null },
          { id: EHomeWalletTab.History, name: 'History', component: null },
        ]}
        initialTabName={initialTabName}
        renderHeader={() => null}
        renderTabBar={() => null}
        onTabChange={jest.fn()}
      />,
    );
    act(() => ref.current?.jumpToTab(targetName));
    expect(
      animated ? mockSetPage : mockSetPageWithoutAnimation,
    ).toHaveBeenCalledWith(targetIndex);
    expect(
      animated ? mockSetPageWithoutAnimation : mockSetPage,
    ).not.toHaveBeenCalled();
  },
);

it.each([
  ['Spot', 0, EHomeWalletTab.Perps, 0.2],
  ['Perps', 1, EHomeWalletTab.Portfolio, 0.8],
] as const)(
  'prepares a swipe from %s without changing focus when cancelled',
  (initialTabName, initialIndex, targetId, progress) => {
    const ref = createRef<ITabContainerRef>();
    const onTabPrepare = jest.fn();
    const onTabChange = jest.fn();
    render(
      <HomeNativePager
        ref={ref}
        tabs={[
          { id: EHomeWalletTab.Portfolio, name: 'Spot', component: null },
          { id: EHomeWalletTab.Perps, name: 'Perps', component: null },
        ]}
        initialTabName={initialTabName}
        renderHeader={() => null}
        renderTabBar={() => null}
        onTabChange={onTabChange}
        onTabPrepare={onTabPrepare}
      />,
    );
    const scroll = () =>
      mockNativeEvents.onPageScroll?.({
        nativeEvent: { position: 0, offset: progress },
      });
    act(scroll);
    expect(onTabPrepare).not.toHaveBeenCalled();
    act(() => {
      mockNativeEvents.onPageScrollStateChanged?.({
        nativeEvent: { pageScrollState: 'dragging' },
      });
      scroll();
      scroll();
    });
    expect(onTabPrepare).toHaveBeenCalledTimes(1);
    expect(onTabPrepare).toHaveBeenCalledWith({ tabId: targetId });
    expect(ref.current?.getCurrentIndex()).toBe(initialIndex);
    expect(ref.current?.getFocusedTab()).toBe(initialTabName);
    expect(onTabChange).not.toHaveBeenCalled();
    act(() => {
      mockNativeEvents.onPageScrollStateChanged?.({
        nativeEvent: { pageScrollState: 'idle' },
      });
      scroll();
    });
    expect(onTabPrepare).toHaveBeenCalledTimes(1);
    expect(ref.current?.getFocusedTab()).toBe(initialTabName);
    expect(onTabChange).not.toHaveBeenCalled();
    const targetIndex = initialIndex === 0 ? 1 : 0;
    act(() => {
      mockNativeEvents.onPageSelected?.({
        nativeEvent: { position: targetIndex },
      });
    });
    expect(ref.current?.getCurrentIndex()).toBe(targetIndex);
    expect(onTabChange).toHaveBeenCalledTimes(1);
  },
);

it('normalizes a removed selected key and does not reactivate it when restored', () => {
  const onTabChange = jest.fn();
  let focusedName = '';
  const spot = { id: EHomeWalletTab.Portfolio, name: 'Spot', component: null };
  const nft = { id: EHomeWalletTab.NFT, name: 'NFT', component: null };
  const common = {
    initialTabName: 'NFT',
    renderHeader: () => null,
    renderTabBar: ({ focusedTab }: { focusedTab: { value: string } }) => {
      focusedName = focusedTab.value;
      return null;
    },
    onTabChange,
  };
  const { rerender } = render(
    <HomeNativePager {...common} tabs={[spot, nft]} />,
  );
  rerender(<HomeNativePager {...common} tabs={[spot]} />);
  expect(onTabChange).toHaveBeenCalledTimes(1);
  expect(onTabChange).toHaveBeenLastCalledWith({ tabName: 'Spot' });
  rerender(<HomeNativePager {...common} tabs={[spot, nft]} />);
  expect(onTabChange).toHaveBeenCalledTimes(1);
  expect(focusedName).toBe('Spot');
});

it('ignores queued scroll progress after restoring a reordered tab', () => {
  const spot = { id: EHomeWalletTab.Portfolio, name: 'Spot', component: null };
  const perps = { id: EHomeWalletTab.Perps, name: 'Perps', component: null };
  const history = {
    id: EHomeWalletTab.History,
    name: 'History',
    component: null,
  };
  let indexDecimal: { value: number } | undefined;
  const common = {
    initialTabName: 'History',
    renderHeader: () => null,
    renderTabBar: (props: { indexDecimal?: { value: number } }) => {
      indexDecimal = props.indexDecimal;
      return null;
    },
    onTabChange: jest.fn(),
  };
  const { rerender } = render(
    <HomeNativePager {...common} tabs={[spot, perps, history]} />,
  );
  rerender(<HomeNativePager {...common} tabs={[spot, history]} />);
  expect(indexDecimal?.value).toBe(1);
  act(() => {
    mockNativeEvents.onPageScroll?.({
      nativeEvent: { position: 2, offset: 0 },
    });
  });
  expect(indexDecimal?.value).toBe(1);
  act(() => {
    mockNativeEvents.onPageScrollStateChanged?.({
      nativeEvent: { pageScrollState: 'dragging' },
    });
    mockNativeEvents.onPageScroll?.({
      nativeEvent: { position: 0, offset: 0.5 },
    });
  });
  expect(indexDecimal?.value).toBe(0.5);
});

it.each([
  ['Spot', 'History', 0, 3],
  ['History', 'Spot', 3, 0],
] as const)(
  'keeps %s to %s immediate selection aligned without a native scroll event',
  (initialTabName, targetName, initialIndex, targetIndex) => {
    const ref = createRef<ITabContainerRef>();
    let tabBarState:
      | { indexDecimal?: { value: number }; focusedTab: { value: string } }
      | undefined;
    render(
      <HomeNativePager
        ref={ref}
        tabs={[
          { id: EHomeWalletTab.Portfolio, name: 'Spot', component: null },
          { id: EHomeWalletTab.Perps, name: 'Perps', component: null },
          { id: EHomeWalletTab.NFT, name: 'NFT', component: null },
          { id: EHomeWalletTab.History, name: 'History', component: null },
        ]}
        initialTabName={initialTabName}
        renderHeader={() => null}
        renderTabBar={(props) => {
          tabBarState = props;
          return null;
        }}
        onTabChange={jest.fn()}
      />,
    );
    act(() => ref.current?.jumpToTab(targetName));
    expect(tabBarState?.indexDecimal?.value).toBe(targetIndex);
    act(() => {
      mockNativeEvents.onPageSelected?.({
        nativeEvent: { position: targetIndex },
      });
      // A queued progress event from the previous page must not undo the jump.
      mockNativeEvents.onPageScroll?.({
        nativeEvent: { position: initialIndex, offset: 0 },
      });
    });
    expect(tabBarState?.indexDecimal?.value).toBe(targetIndex);
    expect(tabBarState?.focusedTab.value).toBe(targetName);
    expect(ref.current?.getCurrentIndex()).toBe(targetIndex);

    act(() => {
      mockNativeEvents.onPageScrollStateChanged?.({
        nativeEvent: { pageScrollState: 'dragging' },
      });
      mockNativeEvents.onPageScroll?.({
        nativeEvent: { position: 1, offset: 0.4 },
      });
    });
    expect(tabBarState?.indexDecimal?.value).toBe(1.4);

    act(() => ref.current?.jumpToTab(initialTabName));
    act(() => {
      mockNativeEvents.onPageSelected?.({
        nativeEvent: { position: initialIndex },
      });
    });
    const adjacentIndex = initialIndex === 0 ? 1 : 2;
    act(() => ref.current?.setIndex(adjacentIndex));
    expect(tabBarState?.indexDecimal?.value).toBe(initialIndex);
    act(() => {
      mockNativeEvents.onPageScroll?.({
        nativeEvent: { position: 1, offset: 0.6 },
      });
    });
    expect(tabBarState?.indexDecimal?.value).toBe(1.6);
  },
);

// First-frame hint for the phone home header: this suite's safe-area top (24)
// plus the one 56 header row.
const INITIAL_FIXED_HEADER_HINT = 24 + 56;

describe('HomePageView complete header authority', () => {
  let HomePage: typeof import('./HomePageView').HomePageView;
  let PageContentContainer: typeof import('@onekeyhq/components/src/layouts/Page/PageContentContainer').PageContentContainer;
  const measurements: ((
    x: number,
    y: number,
    width: number,
    height: number,
  ) => void)[] = [];
  const fixedMeasurements: (typeof measurements)[number][] = [];
  let onFullLayout: ((event: LayoutChangeEvent) => void) | undefined;
  let onFixedLayout: ((event: LayoutChangeEvent) => void) | undefined;
  const cache = new Map<string, number>();
  let locale = 'en-US';
  let internetReachable = true;
  let walletType = 'hd';
  let contentVariant = 'banner';
  const noop = () => undefined;
  const host = (name: string) => {
    const Stub = ({ children, ...props }: { children?: React.ReactNode }) =>
      React.createElement(name, props, children);
    Stub.displayName = name;
    return Stub;
  };

  const awareScrollView = host('AwareScrollView');
  const parentTabPageHeader = host('ParentTabPageHeader');
  const parentPlatform = {
    isNative: true,
    isNativeAndroid: true,
    isNativeIOS: false,
    isNativeIOS26Plus: false,
  };
  let smallScreen = true;
  let externalPerps = false;
  const switchTab = jest.fn();
  let walletBackedUp = true;
  let accountId = 'test-account';
  let validationRequired = false;
  let softwareAccountDisabled = false;
  let activeAccountReady = true;
  let hasNoUsableWallet = false;
  let walletListResult:
    | { wallets: { id: string; isMocked?: boolean; deprecated?: boolean }[] }
    | undefined;
  let runtimeProfileKind: 'normal' | 'travel-mode' = 'normal';
  let lastPageBootRecoveryVisible: boolean | undefined;
  let refreshModule: typeof import('../components/PullToRefresh');

  beforeAll(() => {
    // Keep React shared with the renderer while isolating the parent module's
    // business providers. Header callbacks and the native pager stay real.
    jest.isolateModules(() => {
      jest.doMock('react', () => React);
      jest.doMock('react/jsx-runtime', () => jsxRuntime);
      const { useIOSBootRecoveryMainUIVisibility } = jest.requireActual<
        typeof import('@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext')
      >(
        '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext',
      );
      const generic = new Proxy(
        {},
        { get: (_target, key) => host(String(key)) },
      );
      const components = new Proxy(
        {
          useTabContainerWidth: () => mockWindowDimensions.width,
          Stack: ({
            children,
            ...props
          }: React.ComponentPropsWithRef<
            typeof import('react-native').View
          >) => {
            if (props.ref && props.onLayout) onFullLayout = props.onLayout;
            return React.createElement('View', props, children);
          },
          YStack: ({
            children,
            ...props
          }: React.ComponentPropsWithRef<
            typeof import('react-native').View
          >) => {
            if (props.onLayout) onFixedLayout = props.onLayout;
            return React.createElement('View', props, children);
          },
          useNetInfo: () => ({ isInternetReachable: internetReachable }),
          fs: (value: number) => value,
          s: (value: number) => value,
          useSafeAreaInsets: () => ({ top: 24, left: 0, right: 0, bottom: 0 }),
          Page: Object.assign(
            ({ children, ...props }: { children?: React.ReactNode }) => {
              lastPageBootRecoveryVisible =
                useIOSBootRecoveryMainUIVisibility();
              return React.createElement('Page', props, children);
            },
            {
              Body: host('Page.Body'),
              Container: (
                props: React.ComponentProps<typeof PageContentContainer>,
              ) => React.createElement(PageContentContainer, props),
            },
          ),
          Keyboard: { AwareScrollView: awareScrollView },
          Icon: Object.assign(host('Icon'), { prefetch: noop }),
          useScrollContentTabBarOffset: () => 48,
          useMedia: () => ({ md: smallScreen }),
          useTheme: () => ({
            bgApp: { val: '#ffffff' },
            text: { val: '#111111' },
            textSubdued: { val: '#666666' },
            textInverse: { val: '#ffffff' },
            bgPrimary: { val: '#000000' },
            iconSubdued: { val: '#666666' },
            bgStrong: { val: '#dddddd' },
            bgHover: { val: '#eeeeee' },
            bgActive: { val: '#cccccc' },
          }),
          useThemeName: () => 'light',
          useFocusedTab: () => 'spot',
          useTabSceneWindow: () => mockWindowDimensions,
          useTabsScrollToTop: () => noop,
        },
        {
          get: (target, key): unknown =>
            Reflect.get(target, key) ?? Reflect.get(generic, key),
        },
      );
      mockParentComponentLookup = (key): unknown =>
        Reflect.get(components, key);
      const mocks: Record<string, unknown> = {
        '@onekeyhq/components': components,
        '@onekeyhq/components/src/utils/scale': {
          fs: (value: number) => value,
          s: (value: number) => value,
        },
        '@react-navigation/core': { useFocusEffect: noop },
        'react-intl': {
          useIntl: () => ({
            locale,
            formatMessage: ({ id }: { id: string }) => id,
          }),
        },
        '@onekeyhq/shared/src/config/presetNetworks': {
          getNetworksSupportBulkRevokeApproval: () => ({}),
        },
        '@onekeyhq/shared/src/consts/dbConsts': {
          WALLET_TYPE_HD: 'hd',
          WALLET_TYPE_WATCHING: 'watch',
        },
        '@onekeyhq/shared/src/platformEnv': {
          default: parentPlatform,
          __esModule: true,
        },
        '@onekeyhq/shared/src/locale': {
          ETranslations: new Proxy({}, { get: (_target, key) => key }),
        },
        '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource': {
          setPerpPageEnterSource: noop,
          EPerpPageEnterSource: { Home: 'Home' },
        },
        '@onekeyhq/shared/src/routes': {
          ETabRoutes: { Home: 'Home', WebviewPerpTrade: 'WebviewPerpTrade' },
        },
        '@onekeyhq/shared/types/wallet': { EHomeWalletTab },
        '@onekeyhq/shared/src/eventBus/appEventBus': {
          EAppEventBusNames: {},
          appEventBus: { on: noop, off: noop },
        },
        '@onekeyhq/shared/src/storage/uiSnapshotCaches': {
          homeHeaderLayoutCache: {
            get: (key: string) =>
              isValidSnapshotCacheKey(key) && cache.has(key)
                ? { data: cache.get(key) }
                : undefined,
            set: (key: string, value: number) => {
              if (isValidSnapshotCacheKey(key)) cache.set(key, value);
            },
          },
        },
        '@onekeyhq/shared/src/travelMode': {
          travelModeManager: {
            getRuntimeEnvironmentSync: () => ({
              profile: { kind: runtimeProfileKind },
            }),
          },
        },
        '@onekeyhq/shared/src/utils/accountUtils': {
          default: {
            hasNoUsableWallet: () => hasNoUsableWallet,
            isWalletDeprecatedOrMocked: () => false,
            isHdWallet: () => true,
          },
          __esModule: true,
        },
        '../../../hooks/useAppNavigation': {
          default: () => ({ switchTab }),
          __esModule: true,
        },
        '../../../hooks/usePromiseResult': {
          usePromiseResult: () => ({ result: walletListResult, run: noop }),
        },
        '../../../hooks/useRunAfterTokensDone': {
          runAfterTokensDone: () => noop,
        },
        '../../../hooks/useShortcutsOnRouteFocused': {
          useShortcutsOnRouteFocused: noop,
        },
        '../../../states/jotai/contexts/accountSelector': {
          useActiveAccount: () => ({
            activeAccount: {
              ready: activeAccountReady,
              wallet: {
                id: walletType,
                type: walletType,
                backuped: walletBackedUp,
              },
              account: { id: accountId },
              network: { id: 'test-network' },
              vaultSettings: { validationRequired, softwareAccountDisabled },
            },
          }),
          useAccountSelectorStorageInitDoneAtom: () => [true],
          useIsAccountSelectorActiveAccountInitDone: () => true,
          useIsAccountSelectorSyncLoading: () => false,
        },
        '../../../states/jotai/contexts/accountOverview': {
          buildOverviewOwnerKey: () => 'test-owner',
          useAccountOverviewActions: () => ({
            current: { updateApprovalsInfo: noop },
          }),
        },
        '../../../components/AccountSelector/hooks/useUnifiedNetworkSelectorTrigger':
          { useUnifiedNetworkSelectorTrigger: () => ({}) },
        '../hooks/useHomeMoneroAccountCreation': {
          useHomeMoneroAccountCreation: () => ({
            enableAfterCreate: false,
            onCreateDone: noop,
          }),
        },
        '../hooks/useHomeWalletTabSupport': {
          useHomeWalletTabSupport: () => ({
            isPerpsSupported: externalPerps,
            perpTabShowWeb: externalPerps,
          }),
        },
        '../components/HomeStickyHeaderContext': {
          HomeStickyHeaderContext: React.createContext({}),
        },
        './homePageNoWalletContent': jest.requireActual(
          './homePageNoWalletContent',
        ),
        './homeTabFreeze': {
          useHomeTabFreeze: () => false,
          useHomeTabOwnerThaw: () => false,
          isHomeTabActive: () => true,
        },
        './HomeHeaderContainer': {
          useHomeHeaderLayout: () => ({
            wallet: {
              id: walletType,
              type: walletType,
              backuped: walletBackedUp,
            },
            isWalletNotBackedUp: !walletBackedUp,
            homeBalanceState: contentVariant === 'banner' ? 'positive' : 'zero',
            shouldShowBanner: contentVariant === 'banner',
            nativeMinHeight: contentVariant === 'banner' ? 292 : 182,
            variant: `home:${contentVariant}`,
          }),
          HomeHeaderContainer: () => null,
        },
        './HomeNativePager': { HomeNativePager },
        '../components/HomeTokenListProvider/HomeTokenListProviderMirror': {
          HomeTokenListProviderMirror: ({
            children,
          }: {
            children?: React.ReactNode;
          }) => children,
        },
        '../../../components/TabPageHeader': {
          TabPageHeader: parentTabPageHeader,
        },
        '../../../components/AccountSelector/hooks/useWalletLocalSecretEnvelopePreflight':
          {
            getActiveWalletLocalSecretEnvelopeCredentialId: () => undefined,
          },
        '../../../components/AccountSelector/WalletLocalSecretEnvelopeStatus': {
          WalletLocalSecretEnvelopeStatus: () => null,
        },
        '../../../components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard':
          {
            useWalletLocalSecretEnvelopeIssue: () => undefined,
          },
        './WalletContentWithAuth': {
          __esModule: true,
          default: ({ children }: { children?: React.ReactNode }) =>
            validationRequired ? null : children,
        },
      };
      const boundaries = [
        '@react-navigation/core',
        'axios',
        'react-intl',
        '@onekeyhq/components',
        '@onekeyhq/components/src/composite/TabBar',
        '@onekeyhq/components/src/utils/scale',
        '@onekeyhq/shared/src/config/presetNetworks',
        '@onekeyhq/shared/src/consts/dbConsts',
        '@onekeyhq/shared/src/eventBus/appEventBus',
        '@onekeyhq/shared/src/locale',
        '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource',
        '@onekeyhq/shared/src/platformEnv',
        '@onekeyhq/shared/src/routes',
        '@onekeyhq/shared/src/shortcuts/shortcuts.enum',
        '@onekeyhq/shared/src/storage/uiSnapshotCaches',
        '@onekeyhq/shared/src/travelMode',
        '@onekeyhq/shared/src/utils/accountUtils',
        '@onekeyhq/shared/src/utils/networkUtils',
        '@onekeyhq/shared/types/wallet',
        '../../../background/instance/backgroundApiProxy',
        '../../../components/AccountSelector/hooks/useUnifiedNetworkSelectorTrigger',
        '../../../components/AccountSelector/hooks/useWalletLocalSecretEnvelopePreflight',
        '../../../components/AccountSelector/WalletLocalSecretEnvelopeStatus',
        '../../../components/Empty',
        '../../../components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
        '../../../components/NetworkAlert',
        '../../../components/NotificationEnableAlert',
        '../../../components/NotificationPermissionRecoveryAlert',
        '../../../components/OsEndOfSupportAlert',
        '../../../components/TabPageHeader',
        '../../../components/WatchOnlyAlert',
        '../../../components/WebDapp/WebDappEmptyView',
        '../../../hooks/useAppNavigation',
        '../../../hooks/usePromiseResult',
        '../../../hooks/useRunAfterTokensDone',
        '../../../hooks/useShortcutsOnRouteFocused',
        '../../../states/jotai/contexts/accountOverview',
        '../../../states/jotai/contexts/accountSelector',
        '../../../utils/deferHeavyWork',
        '../../Staking/components/ProtocolDetails/NetworkUnsupportedWarning',
        '../components/HomeHeaderGesture',
        '../components/HomeStickyHeaderContext',
        '../components/HomeSupportedWallet',
        '../components/NotBakcedUp',
        '../components/PullToRefresh',
        '../hooks/useHomeMoneroAccountCreation',
        '../hooks/useHomeWalletTabSupport',
        '../testIDs',
        './DeFiContainer',
        './HomeHeaderContainer',
        './HomeNativePager',
        '../components/HomeTokenListProvider/HomeTokenListProviderMirror',
        '../components/HomeTradePanel',
        './homePageNoWalletContent',
        './homeTabFreeze',
        './NFTListContainer',
        './perpsChainTrace',
        './PortfolioContainer',
        './TabHeaderSettings',
        './TxHistoryContainer',
        './WalletContentWithAuth',
      ];
      for (const id of boundaries)
        jest.doMock(
          id,
          () =>
            mocks[id] ??
            new Proxy(
              { __esModule: true, default: host(id) },
              {
                get: (target, key): unknown =>
                  Reflect.get(target, key) ?? Reflect.get(generic, key),
              },
            ),
        );
      jest.doMock('../components/PullToRefresh', () => {
        refreshModule = jest.requireActual<
          typeof import('../components/PullToRefresh')
        >('../components/PullToRefresh');
        return refreshModule;
      });
      jest.doMock('../../../../../components/src/primitives', () => ({
        Stack: components.Stack,
      }));
      PageContentContainer = jest.requireActual<
        typeof import('@onekeyhq/components/src/layouts/Page/PageContentContainer')
      >(
        '../../../../../components/src/layouts/Page/PageContentContainer',
      ).PageContentContainer;
      HomePage =
        jest.requireActual<typeof import('./HomePageView')>(
          './HomePageView',
        ).HomePageView;
    });
  });
  beforeEach(() => {
    mockRenderParentHeader = true;
    Object.assign(parentPlatform, {
      isNative: true,
      isNativeAndroid: true,
      isNativeIOS: false,
      isNativeIOS26Plus: false,
    });
    walletBackedUp = true;
    smallScreen = true;
    externalPerps = false;
    switchTab.mockClear();
    accountId = 'test-account';
    validationRequired = false;
    softwareAccountDisabled = false;
    activeAccountReady = true;
    hasNoUsableWallet = false;
    walletListResult = undefined;
    runtimeProfileKind = 'normal';
    lastPageBootRecoveryVisible = undefined;
    measurements.length = 0;
    fixedMeasurements.length = 0;
    onFullLayout = undefined;
    onFixedLayout = undefined;
    cache.clear();
    locale = 'en-US';
    internetReachable = true;
    walletType = 'hd';
    contentVariant = 'banner';
    Object.assign(mockWindowDimensions, {
      width: 400,
      height: 850,
      scale: 3,
      fontScale: 1,
    });
    mockRtl = false;
  });
  afterEach(() => {
    mockRenderParentHeader = false;
    mockMountedPageLifecycle = false;
    mockReadyWithMapping = false;
  });
  const renderParent = () =>
    render(
      React.createElement(HomePage, {
        sceneName: EAccountSelectorSceneName.home,
      }),
      {
        createNodeMock: (element) => {
          const callbacks =
            (element.props as { onLayout?: (event: LayoutChangeEvent) => void })
              .onLayout === onFixedLayout
              ? fixedMeasurements
              : measurements;
          return {
            measure: (callback: (typeof measurements)[number]) =>
              callbacks.push(callback),
          };
        },
      },
    );

  // The sticky header content is the native-tab-bar spacer followed by the
  // settings panel, wrapped by the pager in its own measured view.
  const stickyContentChildren = () => {
    const rendered = mockNativeEvents.stickyHeader?.props.children as
      | React.ReactElement<{ children?: React.ReactNode }>
      | undefined;
    return React.Children.toArray(
      React.isValidElement(rendered) && rendered.type === React.Fragment
        ? rendered.props.children
        : rendered,
    );
  };
  const nativeToolbarOf = () => {
    const settings = stickyContentChildren().find(
      (child) =>
        (child as React.ReactElement<{ nativeToolbar?: unknown }>).props
          ?.nativeToolbar,
    ) as
      | React.ReactElement<{
          nativeToolbar: {
            press?: { key: string };
            pressConsumed?: boolean;
            onPressConsumed?: (event: {
              key: string;
              anchorRect: {
                x: number;
                y: number;
                width: number;
                height: number;
              };
            }) => void;
          };
        }>
      | undefined;
    return settings?.props.nativeToolbar;
  };

  it.each(['ios', 'android', 'web'] as const)(
    'uses the native refresh control for an unbacked wallet on %s',
    (platform) => {
      Object.assign(parentPlatform, {
        isNative: platform !== 'web',
        isNativeAndroid: platform === 'android',
        isNativeIOS: platform === 'ios',
      });
      walletBackedUp = false;
      const screen = renderParent();
      const scroll = screen.UNSAFE_getByType(awareScrollView);
      expect(scroll.props.nestedScrollEnabled).toBe(platform === 'android');
      if (platform === 'web') {
        expect(scroll.props.refreshControl).toBeUndefined();
      } else {
        expect(scroll.props.refreshControl).toBeDefined();
        expect(scroll.props.refreshControl.type).toBe(
          refreshModule.PullToRefresh,
        );
        expect(scroll.props.refreshControl.props.onRefresh).toBe(
          refreshModule.onHomePageRefresh,
        );
      }
    },
  );

  it.each(['ios', 'android'] as const)(
    'keeps the native pager for a backed wallet on %s',
    (platform) => {
      Object.assign(parentPlatform, {
        isNative: true,
        isNativeAndroid: platform === 'android',
        isNativeIOS: platform === 'ios',
      });
      const screen = renderParent();
      expect(screen.UNSAFE_queryByType(awareScrollView)).toBeNull();
      expect(screen.UNSAFE_getByType(HomeNativePager)).toBeTruthy();
    },
  );

  it.each(['wide-web', 'wide-native'] as const)(
    'draws centered pill tabs through the pager tab bar on %s',
    (layout) => {
      parentPlatform.isNative = layout === 'wide-native';
      smallScreen = false;
      const screen = renderParent();
      const props = screen.UNSAFE_getByType(HomeNativePager)
        .props as React.ComponentProps<typeof HomeNativePager>;
      expect(props.nativeTabBar?.controlled).toBe(true);
      expect(props.nativeTabBar?.style?.variant).toBe('pill');
      expect(props.nativeTabBar?.style?.contentMaxWidth).toBe(
        HOME_PAGE_CONTENT_MAX_WIDTH,
      );
      expect(props.nativeTabBar?.style?.indicatorAnimationEnabled).toBe(false);
      expect(props.nativeTabBar?.items.map((item) => item.key)).toEqual(
        props.tabs.map((tab) => tab.id),
      );
    },
  );

  it.each([true, false])(
    'keeps text tabs on small screens (native: %s)',
    (isNative) => {
      parentPlatform.isNative = isNative;
      smallScreen = true;
      const screen = renderParent();
      const props = screen.UNSAFE_getByType(HomeNativePager)
        .props as React.ComponentProps<typeof HomeNativePager>;
      expect(props.nativeTabBar?.style?.variant).toBe('text');
      expect(props.nativeTabBar?.style?.contentMaxWidth).toBeUndefined();
    },
  );

  it('routes text tabs by stable key through the existing pager command', () => {
    const screen = renderParent();
    const props = screen.UNSAFE_getByType(HomeNativePager)
      .props as React.ComponentProps<typeof HomeNativePager>;
    const historyIndex = props.tabs.findIndex(
      (tab) => tab.id === EHomeWalletTab.History,
    );
    expect(props.nativeTabBar?.controlled).toBe(true);
    expect(props.nativeTabBar?.items.map((item) => item.key)).toEqual(
      props.tabs.map((tab) => tab.id),
    );
    mockSetPage.mockClear();
    act(() =>
      props.onNativeTabPress?.({
        nativeEvent: { position: 99, key: EHomeWalletTab.History },
      } as Parameters<NonNullable<typeof props.onNativeTabPress>>[0]),
    );
    expect(mockSetPage).toHaveBeenCalledTimes(1);
    expect(mockSetPage).toHaveBeenCalledWith(historyIndex);
    expect(
      screen.UNSAFE_getByType(HomeNativePager).props.nativeTabBar.selectedKey,
    ).toBe(EHomeWalletTab.History);
    act(() =>
      mockNativeEvents.onPageSelected?.({
        nativeEvent: { position: historyIndex },
      }),
    );
    expect(screen.UNSAFE_getByType(HomeNativePager).props.initialTabName).toBe(
      props.tabs[historyIndex].name,
    );
    mockSetPage.mockClear();
    act(() =>
      props.onNativeTabPress?.({
        nativeEvent: { position: 0, key: 'removed-tab' },
      } as Parameters<NonNullable<typeof props.onNativeTabPress>>[0]),
    );
    expect(mockSetPage).not.toHaveBeenCalled();
  });

  it('keeps toolbar settings aligned with React selection when animation focus is stale', () => {
    const screen = renderParent();
    const props = () =>
      screen.UNSAFE_getByType(HomeNativePager).props as React.ComponentProps<
        typeof HomeNativePager
      >;
    const name = (key: EHomeWalletTab) =>
      props().tabs.find((tab) => tab.id === key)!.name;
    const settingsName = (staleName: string) => {
      const rendered = props().renderTabBar({
        focusedTab: {
          value: staleName,
          get: () => staleName,
          set: jest.fn(),
          addListener: jest.fn(),
          removeListener: jest.fn(),
          modify: jest.fn(),
        },
        onTabPress: jest.fn(),
      }) as React.ReactElement<{ children?: React.ReactNode }>;
      const settings = React.Children.toArray(
        React.isValidElement(rendered) && rendered.type === React.Fragment
          ? rendered.props.children
          : rendered,
      ).find(
        (child) =>
          (child as React.ReactElement<{ focusedTab?: string }>).props
            ?.focusedTab !== undefined,
      ) as React.ReactElement<{ focusedTab: string }> | undefined;
      return settings?.props.focusedTab;
    };
    expect(settingsName(name(EHomeWalletTab.History))).toBe(
      name(EHomeWalletTab.Portfolio),
    );
    const index = props().tabs.findIndex(
      (tab) => tab.id === EHomeWalletTab.History,
    );
    act(() =>
      props().onNativeTabPress?.({
        nativeEvent: { key: EHomeWalletTab.History, position: index },
      } as Parameters<
        NonNullable<ReturnType<typeof props>['onNativeTabPress']>
      >[0]),
    );
    expect(settingsName(name(EHomeWalletTab.Portfolio))).toBe(
      name(EHomeWalletTab.History),
    );
    act(() =>
      mockNativeEvents.onPageSelected?.({ nativeEvent: { position: index } }),
    );
    screen.rerender(<HomePage sceneName={EAccountSelectorSceneName.home} />);
    expect(settingsName(name(EHomeWalletTab.Portfolio))).toBe(
      name(EHomeWalletTab.History),
    );
    act(() =>
      props().onNativeTabPress?.({
        nativeEvent: { key: EHomeWalletTab.Portfolio, position: 0 },
      } as Parameters<
        NonNullable<ReturnType<typeof props>['onNativeTabPress']>
      >[0]),
    );
    expect(settingsName(name(EHomeWalletTab.History))).toBe(
      name(EHomeWalletTab.Portfolio),
    );
  });

  it('keeps external Perps intent out of pager commands and maps later tabs by key', () => {
    externalPerps = true;
    const screen = renderParent();
    const props = () =>
      screen.UNSAFE_getByType(HomeNativePager).props as React.ComponentProps<
        typeof HomeNativePager
      >;
    expect(props().nativeTabBar?.items.map((item) => item.key)).toEqual([
      EHomeWalletTab.Portfolio,
      EHomeWalletTab.Perps,
      EHomeWalletTab.History,
    ]);
    expect(props().tabs.map((tab) => tab.id)).toEqual([
      EHomeWalletTab.Portfolio,
      EHomeWalletTab.History,
    ]);
    mockSetPage.mockClear();
    act(() =>
      props().onNativeTabPress?.({
        nativeEvent: { position: 1, key: EHomeWalletTab.Perps },
      } as Parameters<
        NonNullable<ReturnType<typeof props>['onNativeTabPress']>
      >[0]),
    );
    expect(switchTab).toHaveBeenCalledTimes(1);
    expect(switchTab).toHaveBeenCalledWith('WebviewPerpTrade');
    expect(mockSetPage).not.toHaveBeenCalled();
    expect(props().nativeTabBar?.selectedKey).toBe(EHomeWalletTab.Portfolio);
    act(() =>
      props().onNativeTabPress?.({
        nativeEvent: { position: 2, key: EHomeWalletTab.History },
      } as Parameters<
        NonNullable<ReturnType<typeof props>['onNativeTabPress']>
      >[0]),
    );
    expect(mockSetPage).toHaveBeenCalledTimes(1);
    expect(mockSetPage).toHaveBeenCalledWith(1);
    act(() =>
      mockNativeEvents.onPageSelected?.({ nativeEvent: { position: 1 } }),
    );
    externalPerps = false;
    screen.rerender(<HomePage sceneName={EAccountSelectorSceneName.home} />);
    expect(props().nativeTabBar?.items.map((item) => item.key)).toEqual([
      EHomeWalletTab.Portfolio,
      EHomeWalletTab.History,
    ]);
    expect(props().nativeTabBar?.selectedKey).toBe(EHomeWalletTab.History);
    expect(mockSetPage).toHaveBeenCalledTimes(1);
  });

  it('does not replay an old toolbar request after tab or account round trips', () => {
    const screen = renderParent();
    const pagerProps = () =>
      screen.UNSAFE_getByType(HomeNativePager).props as React.ComponentProps<
        typeof HomeNativePager
      >;
    const toolbarRequest = () => nativeToolbarOf()?.press;
    const pressToolbar = () =>
      act(() =>
        pagerProps().onNativeToolbarPress?.({
          nativeEvent: {
            key: EHomeWalletTab.Portfolio,
            anchorRect: { x: 300, y: 100, width: 38, height: 38 },
          },
        } as Parameters<
          NonNullable<ReturnType<typeof pagerProps>['onNativeToolbarPress']>
        >[0]),
      );
    pressToolbar();
    expect(toolbarRequest()?.key).toBe(EHomeWalletTab.Portfolio);
    for (const key of [EHomeWalletTab.History, EHomeWalletTab.Portfolio]) {
      const index = pagerProps().tabs.findIndex((tab) => tab.id === key);
      act(() =>
        pagerProps().onNativeTabPress?.({
          nativeEvent: { key, position: index },
        } as Parameters<
          NonNullable<ReturnType<typeof pagerProps>['onNativeTabPress']>
        >[0]),
      );
      expect(toolbarRequest()).toBeUndefined();
      act(() =>
        mockNativeEvents.onPageSelected?.({ nativeEvent: { position: index } }),
      );
      expect(toolbarRequest()).toBeUndefined();
    }
    pressToolbar();
    expect(toolbarRequest()?.key).toBe(EHomeWalletTab.Portfolio);
    accountId = 'replacement-account';
    screen.rerender(<HomePage sceneName={EAccountSelectorSceneName.home} />);
    expect(toolbarRequest()).toBeUndefined();
    accountId = 'test-account';
    screen.rerender(<HomePage sceneName={EAccountSelectorSceneName.home} />);
    expect(toolbarRequest()).toBeUndefined();
  });

  it('reserves the native tab bar height for the React sticky content', () => {
    const screen = renderParent();
    const pagerProps = () =>
      screen.UNSAFE_getByType(HomeNativePager).props as React.ComponentProps<
        typeof HomeNativePager
      >;
    const spacer = stickyContentChildren()[0] as React.ReactElement<{
      height?: number;
      pointerEvents?: string;
    }>;
    expect(spacer.props.height).toBe(pagerProps().nativeTabBar?.style?.height);
    expect(spacer.props.pointerEvents).toBe('none');
  });

  it('keeps a consumed toolbar request from replaying after a same-owner pager remount', () => {
    const screen = renderParent();
    const pagerProps = () =>
      screen.UNSAFE_getByType(HomeNativePager).props as React.ComponentProps<
        typeof HomeNativePager
      >;
    const pressNativeEvent = {
      key: EHomeWalletTab.Portfolio,
      anchorRect: { x: 300, y: 100, width: 38, height: 38 },
    };
    const pressToolbar = () =>
      act(() =>
        pagerProps().onNativeToolbarPress?.({
          nativeEvent: pressNativeEvent,
        } as Parameters<
          NonNullable<ReturnType<typeof pagerProps>['onNativeToolbarPress']>
        >[0]),
      );
    pressToolbar();
    expect(nativeToolbarOf()?.press?.key).toBe(EHomeWalletTab.Portfolio);
    expect(nativeToolbarOf()?.pressConsumed).toBeUndefined();
    act(() => nativeToolbarOf()?.onPressConsumed?.(pressNativeEvent));
    expect(nativeToolbarOf()?.pressConsumed).toBe(true);
    // The auth wrapper adds and removes the tabs subtree for the same owner.
    validationRequired = true;
    screen.rerender(<HomePage sceneName={EAccountSelectorSceneName.home} />);
    validationRequired = false;
    screen.rerender(<HomePage sceneName={EAccountSelectorSceneName.home} />);
    expect(nativeToolbarOf()?.press?.key).toBe(EHomeWalletTab.Portfolio);
    expect(nativeToolbarOf()?.pressConsumed).toBe(true);
    // A fresh native request for the same item must open the panel again.
    pressToolbar();
    expect(nativeToolbarOf()?.pressConsumed).toBeUndefined();
  });

  it('clears capability when the pager unmounts and rejects its stale same-owner receipt', () => {
    Object.assign(parentPlatform, {
      isNative: true,
      isNativeAndroid: false,
      isNativeIOS: true,
      isNativeIOS26Plus: true,
    });
    const screen = renderParent();
    expect(screen.UNSAFE_getByType(HomeNativePager).props.topEdgeActive).toBe(
      false,
    );
    expect(
      screen.UNSAFE_getByType(HomeNativePager).props.topOverlayHeightHint,
    ).toBe(INITIAL_FIXED_HEADER_HINT);
    const oldHandler = mockNativeEvents.onScrollEdgeCapability;
    act(() => oldHandler?.({ nativeEvent: { available: true } }));
    expect(screen.UNSAFE_getByType(HomeNativePager).props.topEdgeActive).toBe(
      true,
    );
    expect(
      screen.UNSAFE_getByType(HomeNativePager).props.topOverlayHeightHint,
    ).toBe(INITIAL_FIXED_HEADER_HINT);
    walletBackedUp = false;
    screen.rerender(
      React.createElement(HomePage, {
        sceneName: EAccountSelectorSceneName.home,
      }),
    );
    expect(screen.UNSAFE_queryByType(HomeNativePager)).toBeNull();
    act(() => oldHandler?.({ nativeEvent: { available: true } }));
    walletBackedUp = true;
    screen.rerender(
      React.createElement(HomePage, {
        sceneName: EAccountSelectorSceneName.home,
      }),
    );
    expect(screen.UNSAFE_getByType(HomeNativePager).props.topEdgeActive).toBe(
      false,
    );
    act(() =>
      mockNativeEvents.onScrollEdgeCapability?.({
        nativeEvent: { available: true },
      }),
    );
    expect(screen.UNSAFE_getByType(HomeNativePager).props.topEdgeActive).toBe(
      true,
    );
  });

  it('remounts the native host and its panes only when the account owner changes, keeping the selected business tab', () => {
    mockRenderPageDescendants = true;
    try {
      const screen = renderParent();
      const initialHost = mockNativeHostSessions.at(-1);
      const initialProps = screen.UNSAFE_getByType(HomeNativePager)
        .props as React.ComponentProps<typeof HomeNativePager>;
      const historyIndex = initialProps.tabs.findIndex(
        (tab) => tab.id === EHomeWalletTab.History,
      );
      expect(historyIndex).toBeGreaterThanOrEqual(0);
      act(() =>
        mockNativeEvents.onPageSelected?.({
          nativeEvent: { position: historyIndex },
        }),
      );
      const selectedName = initialProps.tabs[historyIndex].name;
      screen.rerender(<HomePage sceneName={EAccountSelectorSceneName.home} />);
      expect(mockNativeHostSessions.at(-1)).toBe(initialHost);
      accountId = 'replacement-account';
      screen.rerender(<HomePage sceneName={EAccountSelectorSceneName.home} />);
      const replacementHost = mockNativeHostSessions.at(-1);
      expect(replacementHost).not.toBe(initialHost);
      expect(
        screen.UNSAFE_getByType(HomeNativePager).props.initialTabName,
      ).toBe(selectedName);
      accountId = 'test-account';
      screen.rerender(<HomePage sceneName={EAccountSelectorSceneName.home} />);
      expect(mockNativeHostSessions.at(-1)).not.toBe(initialHost);
      expect(mockNativeHostSessions.at(-1)).not.toBe(replacementHost);
    } finally {
      mockRenderPageDescendants = false;
    }
  });

  it('keeps the fixed overlay on the first committed frame of an account switch', () => {
    Object.assign(parentPlatform, {
      isNative: true,
      isNativeAndroid: false,
      isNativeIOS: true,
      isNativeIOS26Plus: true,
    });
    const committedOverlays: boolean[] = [];
    const screenRef: { current?: ReturnType<typeof render> } = {};
    const renderScene = () => (
      <React.Profiler
        id="home-owner-switch"
        onRender={() => {
          const pager = screenRef.current?.UNSAFE_queryByType(HomeNativePager);
          if (pager) {
            committedOverlays.push(
              pager.props.topEdgeActive === true &&
                Boolean(pager.props.topOverlay),
            );
          }
        }}
      >
        <HomePage sceneName={EAccountSelectorSceneName.home} />
      </React.Profiler>
    );
    const screen = render(renderScene());
    screenRef.current = screen;
    const oldHandler = mockNativeEvents.onScrollEdgeCapability;
    act(() => oldHandler?.({ nativeEvent: { available: true } }));
    expect(
      screen.UNSAFE_getByType(HomeNativePager).props.topOverlay,
    ).toBeDefined();
    expect(
      screen.UNSAFE_getByType(parentTabPageHeader).props.disableHomeHeaderGlass,
    ).toBeUndefined();

    accountId = 'replacement-account';
    committedOverlays.length = 0;
    screen.rerender(renderScene());
    expect(committedOverlays.length).toBeGreaterThan(0);
    expect(committedOverlays.every(Boolean)).toBe(true);
    expect(screen.UNSAFE_getByType(HomeNativePager).props.topEdgeActive).toBe(
      true,
    );
    expect(
      screen.UNSAFE_getByType(HomeNativePager).props.topOverlay,
    ).toBeDefined();
    const newHandler = mockNativeEvents.onScrollEdgeCapability;
    act(() => {
      oldHandler?.({ nativeEvent: { available: false } });
      oldHandler?.({ nativeEvent: { available: true } });
    });
    expect(screen.UNSAFE_getByType(HomeNativePager).props.topEdgeActive).toBe(
      true,
    );
    act(() => newHandler?.({ nativeEvent: { available: true } }));
    expect(screen.UNSAFE_getByType(HomeNativePager).props.topEdgeActive).toBe(
      true,
    );
  });

  it('clears a transferred capability if the replacement unmounts before its native receipt', () => {
    Object.assign(parentPlatform, {
      isNative: true,
      isNativeAndroid: false,
      isNativeIOS: true,
      isNativeIOS26Plus: true,
    });
    const screen = renderParent();
    act(() =>
      mockNativeEvents.onScrollEdgeCapability?.({
        nativeEvent: { available: true },
      }),
    );
    accountId = 'replacement-account';
    screen.rerender(
      React.createElement(HomePage, {
        sceneName: EAccountSelectorSceneName.home,
      }),
    );
    expect(screen.UNSAFE_getByType(HomeNativePager).props.topEdgeActive).toBe(
      true,
    );
    walletBackedUp = false;
    screen.rerender(
      React.createElement(HomePage, {
        sceneName: EAccountSelectorSceneName.home,
      }),
    );
    walletBackedUp = true;
    screen.rerender(
      React.createElement(HomePage, {
        sceneName: EAccountSelectorSceneName.home,
      }),
    );
    expect(screen.UNSAFE_getByType(HomeNativePager).props.topEdgeActive).toBe(
      false,
    );
  });

  it('keeps the outer header when a switched owner awaits wallet validation', () => {
    Object.assign(parentPlatform, {
      isNative: true,
      isNativeAndroid: false,
      isNativeIOS: true,
      isNativeIOS26Plus: true,
    });
    const screen = renderParent();
    act(() =>
      mockNativeEvents.onScrollEdgeCapability?.({
        nativeEvent: { available: true },
      }),
    );
    accountId = 'auth-required-account';
    validationRequired = true;
    screen.rerender(
      React.createElement(HomePage, {
        sceneName: EAccountSelectorSceneName.home,
      }),
    );
    expect(screen.UNSAFE_queryByType(HomeNativePager)).toBeNull();
    expect(screen.UNSAFE_getAllByType(parentTabPageHeader)).toHaveLength(1);
  });

  it('does not transfer capability to a switched owner without a native pager', () => {
    Object.assign(parentPlatform, {
      isNative: true,
      isNativeAndroid: false,
      isNativeIOS: true,
      isNativeIOS26Plus: true,
    });
    const screen = renderParent();
    act(() =>
      mockNativeEvents.onScrollEdgeCapability?.({
        nativeEvent: { available: true },
      }),
    );
    accountId = 'unsupported-account';
    softwareAccountDisabled = true;
    screen.rerender(
      React.createElement(HomePage, {
        sceneName: EAccountSelectorSceneName.home,
      }),
    );
    expect(screen.UNSAFE_queryByType(HomeNativePager)).toBeNull();
    softwareAccountDisabled = false;
    validationRequired = true;
    screen.rerender(
      React.createElement(HomePage, {
        sceneName: EAccountSelectorSceneName.home,
      }),
    );
    expect(screen.UNSAFE_queryByType(HomeNativePager)).toBeNull();
    expect(screen.UNSAFE_getAllByType(parentTabPageHeader)).toHaveLength(1);
  });

  const rerenderParent = (screen: ReturnType<typeof renderParent>) => {
    screen.rerender(
      React.createElement(HomePage, {
        sceneName: EAccountSelectorSceneName.home,
      }),
    );
  };
  const measureFull = (height: number) =>
    act(() =>
      onFullLayout?.({
        nativeEvent: {
          layout: { x: 0, y: 0, width: mockWindowDimensions.width, height },
        },
      } as LayoutChangeEvent),
    );

  it('keeps the complete fractional measurement authoritative', () => {
    renderParent();
    act(() =>
      mockNativeEvents.header?.props.onLayout(headerLayoutEvent(182.2)),
    );
    measureFull(182.2);
    expect(mockNativeEvents.headerHeight).toBe(183);
    act(() => measurements[0](0, 0, 400, 292.2));
    expect(mockNativeEvents.headerHeight).toBe(183);
  });

  it('remeasures unchanged fixed geometry for a new display key and rejects late measurements', () => {
    const screen = renderParent();
    act(() => fixedMeasurements[0](0, 0, 400, 172));
    expect(mockNativeEvents.topOverlayHeightHint).toBe(152);
    locale = 'de-DE';
    rerenderParent(screen);
    expect(mockNativeEvents.topOverlayHeightHint).toBe(
      INITIAL_FIXED_HEADER_HINT,
    );
    const currentMeasure = fixedMeasurements.at(-1)!;
    act(() => fixedMeasurements[0](0, 0, 400, 999));
    expect(mockNativeEvents.topOverlayHeightHint).toBe(
      INITIAL_FIXED_HEADER_HINT,
    );
    act(() => currentMeasure(0, 0, 400, 172));
    expect(mockNativeEvents.topOverlayHeightHint).toBe(152);
    act(() => onFixedLayout?.(headerLayoutEvent(180.2)));
    act(() => currentMeasure(0, 0, 400, 172));
    expect(mockNativeEvents.topOverlayHeightHint).toBe(161);
  });

  it.each([
    ['pager', 1024],
    ['pager', 1440],
    ['outer', 1024],
    ['outer', 1440],
  ] as const)(
    'measures the iPad %s header at %ipt against its constrained host width',
    (slot, viewportWidth) => {
      Object.assign(parentPlatform, {
        isNativeAndroid: false,
        isNativeIOS: true,
        isNativeIOS26Plus: slot === 'pager',
      });
      smallScreen = false;
      mockWindowDimensions.width = viewportWidth;
      const screen = renderParent();
      if (slot === 'pager') {
        act(() =>
          mockNativeEvents.onScrollEdgeCapability?.({
            nativeEvent: { available: true },
          }),
        );
        expect(mockNativeEvents.topOverlay).toBeDefined();
      }

      const container = screen.UNSAFE_getByType(PageContentContainer);
      const containerElement: React.ReactElement<{
        $gtMd: { maxWidth: number };
      }> = PageContentContainer(
        container.props as React.ComponentProps<typeof PageContentContainer>,
      );
      expect(containerElement.props.$gtMd.maxWidth).toBe(
        HOME_PAGE_CONTENT_MAX_WIDTH,
      );
      const hostWidth = Math.min(
        viewportWidth,
        containerElement.props.$gtMd.maxWidth,
      );
      const measure = fixedMeasurements.at(-1)!;
      act(() => measure(0, 0, 1000, 999));
      expect(mockNativeEvents.topOverlayHeightHint).toBe(
        INITIAL_FIXED_HEADER_HINT,
      );
      act(() => measure(0, 0, hostWidth, 190));
      expect(mockNativeEvents.topOverlayHeightHint).toBe(170);

      const layoutEvent = (width: number, height: number) =>
        ({
          nativeEvent: { layout: { x: 0, y: 0, width, height } },
        }) as LayoutChangeEvent;
      act(() => onFixedLayout?.(layoutEvent(1000, 999)));
      expect(mockNativeEvents.topOverlayHeightHint).toBe(170);
      act(() => onFixedLayout?.(layoutEvent(hostWidth, 210.2)));
      expect(mockNativeEvents.topOverlayHeightHint).toBe(191);
      act(() => measure(0, 0, hostWidth, 190));
      expect(mockNativeEvents.topOverlayHeightHint).toBe(191);

      const previousLayout = onFixedLayout;
      locale = 'de-DE';
      rerenderParent(screen);
      act(() => {
        previousLayout?.(layoutEvent(hostWidth, 999));
        measure(0, 0, hostWidth, 999);
      });
      expect(mockNativeEvents.topOverlayHeightHint).toBe(
        INITIAL_FIXED_HEADER_HINT,
      );
      expect([...cache.values()]).not.toContain(979);
      act(() => fixedMeasurements.at(-1)?.(0, 0, hostWidth, 210.2));
      expect(mockNativeEvents.topOverlayHeightHint).toBe(191);
      screen.unmount();
      renderParent();
      expect(mockNativeEvents.topOverlayHeightHint).toBe(191);
    },
  );

  it('retains separate ordinary and watch-only heights through both switch directions', () => {
    const screen = renderParent();
    measureFull(292);
    act(() => onFixedLayout?.(headerLayoutEvent(172)));
    walletType = 'watch';
    accountId = 'watch-account';
    rerenderParent(screen);
    expect(mockNativeEvents.headerHeight).toBe(292);
    measureFull(370);
    expect(mockNativeEvents.topOverlayHeightHint).toBe(152);
    walletType = 'hd';
    accountId = 'another-ordinary-account';
    rerenderParent(screen);
    expect(mockNativeEvents.headerHeight).toBe(292);
    walletType = 'watch';
    accountId = 'watch-account';
    rerenderParent(screen);
    expect(mockNativeEvents.headerHeight).toBe(370);
    expect(mockNativeEvents.topOverlayHeightHint).toBe(152);
  });

  it('uses the matching persisted geometry on the first remount commit and revalidates it', () => {
    walletType = 'watch';
    const screen = renderParent();
    measureFull(370);
    act(() => onFixedLayout?.(headerLayoutEvent(172)));
    screen.unmount();
    mockHeaderHeightCommits.length = 0;
    const restored = renderParent();
    expect(mockHeaderHeightCommits[0]).toBe(370);
    expect(mockNativeEvents.topOverlayHeightHint).toBe(152);
    measureFull(382.2);
    expect(mockNativeEvents.headerHeight).toBe(383);
    restored.unmount();
    mockHeaderHeightCommits.length = 0;
    renderParent();
    expect(mockHeaderHeightCommits[0]).toBe(383);
  });

  it.each([
    'width',
    'fontScale',
    'locale',
    'direction',
    'alerts',
    'variant',
  ] as const)(
    'isolates cached geometry when %s changes and preserves the previous layout',
    (condition) => {
      const screen = renderParent();
      measureFull(300);
      if (condition === 'width') mockWindowDimensions.width = 600;
      if (condition === 'fontScale') mockWindowDimensions.fontScale = 1.4;
      if (condition === 'locale') locale = 'de-DE';
      if (condition === 'direction') mockRtl = true;
      if (condition === 'alerts') internetReachable = false;
      if (condition === 'variant') contentVariant = 'zero';
      rerenderParent(screen);
      expect(mockNativeEvents.headerHeight).toBe(
        condition === 'variant' ? 182 : 292,
      );
      measureFull(420);
      mockWindowDimensions.width = 400;
      mockWindowDimensions.fontScale = 1;
      locale = 'en-US';
      mockRtl = false;
      internetReachable = true;
      contentVariant = 'banner';
      rerenderParent(screen);
      expect(mockNativeEvents.headerHeight).toBe(300);
    },
  );

  it('rejects old owner measurements and layouts even when the cache key and height match', () => {
    const screen = renderParent();
    measureFull(292);
    const oldFullLayout = onFullLayout;
    const oldFixedLayout = onFixedLayout;
    const oldMeasure = measurements[0];
    accountId = 'second-ordinary-account';
    rerenderParent(screen);
    act(() => {
      oldFullLayout?.(headerLayoutEvent(999));
      oldFixedLayout?.(headerLayoutEvent(999));
      oldMeasure(0, 0, 400, 999);
    });
    expect(mockNativeEvents.headerHeight).toBe(292);
    expect(mockNativeEvents.topOverlayHeightHint).toBe(
      INITIAL_FIXED_HEADER_HINT,
    );
    measureFull(310);
    accountId = 'test-account';
    rerenderParent(screen);
    expect(mockNativeEvents.headerHeight).toBe(310);
    act(() => oldFullLayout?.(headerLayoutEvent(999)));
    expect(mockNativeEvents.headerHeight).toBe(310);
    expect([...cache.values()]).not.toContain(999);
  });

  it('ignores invalid measurements without preventing a valid measurement', () => {
    renderParent();
    measureFull(0);
    act(() => measurements[0](0, 0, 400, 280));
    expect(mockNativeEvents.headerHeight).toBe(280);
    measureFull(Number.NaN);
    measureFull(-1);
    expect(mockNativeEvents.headerHeight).toBe(280);
  });

  it('suppresses iOS boot-recovery visibility for header-only and unresolved blank no-wallet home renders', () => {
    activeAccountReady = false;
    runtimeProfileKind = 'normal';
    const screen = renderParent();
    expect(lastPageBootRecoveryVisible).toBe(false);

    // Travel Mode intentionally renders NoWalletContent even before normal wallet resolution.
    hasNoUsableWallet = true;
    walletListResult = undefined;
    runtimeProfileKind = 'travel-mode';
    rerenderParent(screen);
    expect(lastPageBootRecoveryVisible).toBe(true);

    // Active account error fallback: ready=true & hasNoUsableWallet=true, but
    // wallet list is still unresolved (showNoWalletContent=false -> blank Stack).
    runtimeProfileKind = 'normal';
    activeAccountReady = true;
    hasNoUsableWallet = true;
    walletListResult = undefined;
    rerenderParent(screen);
    expect(lastPageBootRecoveryVisible).toBe(false);

    // Once wallet list resolves as empty, NoWalletContent renders -> visible.
    walletListResult = { wallets: [] };
    rerenderParent(screen);
    expect(lastPageBootRecoveryVisible).toBe(true);

    // Actual rendered wallet content -> visible.
    hasNoUsableWallet = false;
    walletListResult = undefined;
    rerenderParent(screen);
    expect(lastPageBootRecoveryVisible).toBe(true);
  });
});

describe('native header Spotlight ownership', () => {
  let currentState: ISpotlightScrollState | null | undefined;
  const pageKeys = [
    'native-spot',
    'native-perps',
    'native-nft',
    'native-history',
  ];
  const HeaderProbe = () => {
    currentState = React.useContext(SpotlightScrollStateContext);
    return null;
  };
  const mountPager = () => {
    const ref = createRef<ITabContainerRef>();
    render(
      <HomeNativePager
        ref={ref}
        tabs={[
          { id: EHomeWalletTab.Portfolio, name: 'Spot', component: null },
          { id: EHomeWalletTab.Perps, name: 'Perps', component: null },
          { id: EHomeWalletTab.NFT, name: 'NFT', component: null },
          { id: EHomeWalletTab.History, name: 'History', component: null },
        ]}
        renderHeader={() => <HeaderProbe />}
        renderTabBar={() => null}
        onTabChange={jest.fn()}
      />,
    );
    return ref;
  };
  const emitSettled = (position: number, pageKey = pageKeys[position]) => {
    act(() =>
      mockNativeEvents.onCollapsibleStateChanged?.({
        nativeEvent: {
          position,
          pageKey,
          headerOffset: 0,
          headerSettledAtTop: true,
        },
      }),
    );
  };

  beforeEach(() => {
    mockRenderParentHeader = true;
    currentState = undefined;
  });
  afterEach(() => {
    mockRenderParentHeader = false;
    mockMountedPageLifecycle = false;
    mockReadyWithMapping = false;
  });

  it('keeps unknown or mismatched page identities paused', () => {
    mountPager();
    emitSettled(0);
    expect(currentState).toBeNull();
    act(() => mockNativeEvents.onMountedPagesChanged?.({ pageKeys }));
    emitSettled(0, String(EHomeWalletTab.Portfolio));
    expect(currentState).toBeNull();
    emitSettled(1);
    expect(currentState).toBeNull();
    emitSettled(0);
    expect(currentState).toMatchObject({
      pageKey: pageKeys[0],
      headerSettledAtTop: true,
    });
  });

  it('accepts a fresh same-page snapshot after repeated commands without idle', () => {
    const ref = mountPager();
    act(() => mockNativeEvents.onMountedPagesChanged?.({ pageKeys }));
    emitSettled(0);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      act(() => ref.current?.setIndex(0));
      expect(currentState).toBeNull();
      emitSettled(0);
      expect(currentState?.headerSettledAtTop).toBe(true);
    }
    act(() => ref.current?.syncCurrentPage?.());
    expect(currentState).toBeNull();
    emitSettled(0);
    expect(currentState?.headerSettledAtTop).toBe(true);
  });

  it('accepts a selected-page ready snapshot in the same JS batch', () => {
    mountPager();
    act(() => mockNativeEvents.onMountedPagesChanged?.({ pageKeys }));
    act(() => {
      mockNativeEvents.onPageSelected?.({ nativeEvent: { position: 3 } });
      mockNativeEvents.onCollapsibleStateChanged?.({
        nativeEvent: {
          position: 3,
          pageKey: pageKeys[3],
          headerOffset: 0,
          headerSettledAtTop: true,
        },
      });
    });
    expect(currentState).toMatchObject({
      pageKey: pageKeys[3],
      headerSettledAtTop: true,
    });
  });

  it('accepts the selected far-jump snapshot without a horizontal idle event', () => {
    const ref = mountPager();
    act(() => mockNativeEvents.onMountedPagesChanged?.({ pageKeys }));
    emitSettled(0);
    act(() => ref.current?.setIndex(3));
    expect(currentState).toBeNull();
    act(() =>
      mockNativeEvents.onPageSelected?.({ nativeEvent: { position: 3 } }),
    );
    emitSettled(0);
    expect(currentState).toBeNull();
    emitSettled(3);
    expect(currentState).toMatchObject({
      pageKey: pageKeys[3],
      headerSettledAtTop: true,
    });
  });

  it('preserves a child-committed mapping while tabs are added and removed', () => {
    mockMountedPageLifecycle = true;
    const spot = {
      id: EHomeWalletTab.Portfolio,
      name: 'Spot',
      component: null,
    };
    const nft = { id: EHomeWalletTab.NFT, name: 'NFT', component: null };
    const props = {
      renderHeader: () => <HeaderProbe />,
      renderTabBar: () => null,
      onTabChange: jest.fn(),
    };
    const screen = render(<HomeNativePager {...props} tabs={[spot]} />);
    const actualKey = String(
      (
        React.Children.toArray([
          <React.Fragment key={spot.id} />,
        ])[0] as React.ReactElement
      ).key,
    );
    emitSettled(0, actualKey);
    expect(currentState?.headerSettledAtTop).toBe(true);
    for (const tabs of [[spot, nft], [spot]]) {
      screen.rerender(<HomeNativePager {...props} tabs={tabs} />);
      emitSettled(0, actualKey);
      expect(currentState?.headerSettledAtTop).toBe(true);
    }
  });

  it('keeps a deduplicated page mapping across label-only changes', () => {
    mockMountedPageLifecycle = true;
    const spot = {
      id: EHomeWalletTab.Portfolio,
      name: 'Spot',
      component: null,
    };
    const props = {
      renderHeader: () => <HeaderProbe />,
      renderTabBar: () => null,
      onTabChange: jest.fn(),
    };
    const screen = render(<HomeNativePager {...props} tabs={[spot]} />);
    const actualKey = String(
      (
        React.Children.toArray([
          <React.Fragment key={spot.id} />,
        ])[0] as React.ReactElement
      ).key,
    );
    emitSettled(0, actualKey);
    const immediateCalls = mockSetPageWithoutAnimation.mock.calls.length;
    const animatedCalls = mockSetPage.mock.calls.length;
    screen.rerender(
      <HomeNativePager {...props} tabs={[{ ...spot, name: 'Portfolio' }]} />,
    );
    expect(mockSetPageWithoutAnimation).toHaveBeenCalledTimes(immediateCalls);
    expect(mockSetPage).toHaveBeenCalledTimes(animatedCalls);
    expect(currentState?.headerSettledAtTop).toBe(true);
  });

  it('preserves child mapping and readiness committed before the parent effect', () => {
    mockMountedPageLifecycle = true;
    mockReadyWithMapping = true;
    const spot = {
      id: EHomeWalletTab.Portfolio,
      name: 'Spot',
      component: null,
    };
    const nft = { id: EHomeWalletTab.NFT, name: 'NFT', component: null };
    const props = {
      renderHeader: () => <HeaderProbe />,
      renderTabBar: () => null,
      onTabChange: jest.fn(),
    };
    const screen = render(<HomeNativePager {...props} tabs={[spot]} />);
    expect(currentState?.headerSettledAtTop).toBe(true);
    screen.rerender(<HomeNativePager {...props} tabs={[spot, nft]} />);
    expect(currentState?.headerSettledAtTop).toBe(true);
  });
});

it('keeps native Home controller inputs stable on unrelated renders and updates labels', () => {
  const ref = createRef<ITabContainerRef>();
  const view = render(<HomeNativePager {...headerTestProps} ref={ref} />);
  const first = mockControllerInputs.at(-1)!;
  const commands = mockSetPageWithoutAnimation.mock.calls.length;
  view.rerender(
    <HomeNativePager {...headerTestProps} ref={ref} topEdgeActive />,
  );
  const next = mockControllerInputs.at(-1)!;
  expect(next.pages).toBe(first.pages);
  expect(next.onSelectionChange).toBe(first.onSelectionChange);
  expect(next.onBeforeCommand).toBe(first.onBeforeCommand);
  expect(mockSetPageWithoutAnimation).toHaveBeenCalledTimes(commands);
  view.rerender(
    <HomeNativePager
      {...headerTestProps}
      ref={ref}
      tabs={headerTestProps.tabs.map((tab) => ({ ...tab, name: 'Renamed' }))}
    />,
  );
  expect(mockControllerInputs.at(-1)!.pages[0].name).toBe('Renamed');
  expect(ref.current?.getFocusedTab()).toBe('Renamed');
});

describe('native Home shared pager context', () => {
  const readings: Record<string, ReturnType<typeof useAppPager>> = {};
  function Probe({ slot }: { slot: string }) {
    readings[slot] = useAppPager();
    return null;
  }
  beforeEach(() => {
    mockRenderPageDescendants = true;
    mockScrollToPageTop.mockClear();
  });
  afterEach(() => {
    mockRenderPageDescendants = false;
  });
  it('provides the accepted focused name to the header and panes with a real active-page top command', () => {
    const tabs = [
      {
        id: EHomeWalletTab.Portfolio,
        name: 'Spot',
        component: <Probe slot="spot" />,
      },
      {
        id: EHomeWalletTab.History,
        name: 'History',
        component: <Probe slot="history" />,
      },
    ];
    const screen = render(
      <HomeNativePager
        {...headerTestProps}
        tabs={tabs}
        initialTabName="History"
        renderHeader={() => <Probe slot="header" />}
      />,
    );
    expect(readings.header.focusedName).toBe('History');
    expect(readings.history.focusedName).toBe('History');
    act(() =>
      mockNativeEvents.onPageSelected?.({ nativeEvent: { position: 0 } }),
    );
    expect(readings.header.focusedName).toBe('Spot');
    expect(readings.spot.focusedName).toBe('Spot');
    act(() => readings.spot.scrollToTop());
    expect(mockScrollToPageTop).toHaveBeenCalledTimes(1);
    expect(mockScrollToPageTop).toHaveBeenCalledWith({ animated: false });
    screen.rerender(
      <HomeNativePager
        {...headerTestProps}
        tabs={[{ ...tabs[1], name: 'Activity' }, tabs[0]]}
        initialTabName="History"
        renderHeader={() => <Probe slot="header" />}
      />,
    );
    expect(readings.header.focusedName).toBe('Spot');
    act(() =>
      mockNativeEvents.onPageSelected?.({ nativeEvent: { position: 0 } }),
    );
    expect(readings.header.focusedName).toBe('Activity');
  });
});
