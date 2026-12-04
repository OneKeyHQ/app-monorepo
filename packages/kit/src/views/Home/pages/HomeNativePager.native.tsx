import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { View } from 'react-native';
import {
  CollapsiblePagerView,
  ScrollEdgeEffect,
} from 'react-native-pager-view';

import { useTheme, useThemeName } from '@onekeyhq/components';
import { AppPagerContext } from '@onekeyhq/kit/src/components/AppPager/context';
import { useAppPagerController } from '@onekeyhq/kit/src/components/AppPager/useAppPagerController';

import { SpotlightScrollStateContext } from '../../../components/Spotlight/SpotlightScrollStateContext';
import { HomeNativeTabContext } from '../hooks/useHomeTab.native';

import { useHomeHeaderInMotion } from './homeHeaderMotion';
import { debugHomeVisual } from './homeVisualTrace';
import { debugPerpsChain } from './perpsChainTrace';

import type { IHomeNativePagerProps } from './HomeNativePager';
import type { ISpotlightScrollState } from '../../../components/Spotlight/SpotlightScrollStateContext';

export function HomeNativePager({
  ref,
  tabs,
  initialTabName,
  nativeTabBar,
  onNativeTabPress,
  onNativeToolbarPress,
  headerHeightHint,
  headerLayoutKey,
  topOverlayHeightHint,
  renderHeader,
  topOverlay,
  onTopScrollEdgeCapability,
  topEdgeActive,
  renderTabBar,
  onTabChange,
  onTabPrepare,
}: IHomeNativePagerProps) {
  const headerInMotion = useHomeHeaderInMotion();
  const [headerLayout, setHeaderLayout] = useState({
    key: headerLayoutKey,
    hint: headerHeightHint,
    height: headerHeightHint ?? 182,
    generation: 0,
  });
  if (
    headerLayout.hint !== headerHeightHint ||
    headerLayout.key !== headerLayoutKey
  ) {
    // Reset before committing a new header variant, including A -> B -> A.
    // While a header part folds away the pager keeps following the header's
    // own layout: the variant changes as the fold ends, when the header has
    // already settled and no new layout would correct the hint.
    setHeaderLayout({
      key: headerLayoutKey,
      hint: headerHeightHint,
      height: headerInMotion ? headerLayout.height : (headerHeightHint ?? 182),
      generation: headerLayout.generation + 1,
    });
  }
  const [stickyHeight, setStickyHeight] = useState(48);
  const pagerRef = useRef<CollapsiblePagerView>(null);
  const theme = useTheme();
  const themeName = useThemeName();
  const hasTopOverlay = Boolean(topOverlay);
  useEffect(() => {
    debugHomeVisual('pager-props', {
      overlay: hasTopOverlay,
      topEdgeActive: Boolean(topEdgeActive),
      headerHint: headerHeightHint ?? -1,
      overlayHint: topOverlayHeightHint ?? -1,
      headerHeight: headerLayout.height,
      stickyHeight,
      theme: themeName,
    });
  }, [
    hasTopOverlay,
    topEdgeActive,
    headerHeightHint,
    topOverlayHeightHint,
    headerLayout.height,
    stickyHeight,
    themeName,
  ]);
  const capabilityCallbackRef = useRef(onTopScrollEdgeCapability);
  capabilityCallbackRef.current = onTopScrollEdgeCapability;
  const capabilitySessionRef = useRef<{
    active: boolean;
    mounted: boolean;
    lastAvailable: boolean | undefined;
  }>({
    active: false,
    mounted: false,
    lastAvailable: topEdgeActive ? true : undefined,
  });
  useLayoutEffect(() => {
    const session = capabilitySessionRef.current;
    session.active = true;
    session.mounted = true;
    if (session.lastAvailable !== undefined) {
      capabilityCallbackRef.current?.(session.lastAvailable);
    }
    return () => {
      session.active = false;
      capabilityCallbackRef.current?.(false);
    };
  }, []);
  const mountedPageKeysRef = useRef<{
    pageIdentity: string;
    keys: readonly string[];
  } | null>(null);
  const [spotlightScrollState, setSpotlightScrollState] = useState<
    (ISpotlightScrollState & { pageIdentity: string }) | null
  >(null);
  const followsPageScrollRef = useRef(true);
  const dragRef = useRef<{
    startIndex: number;
    preparedIndices: Set<number>;
  } | null>(null);
  const pages = useMemo(
    () => tabs.map((tab) => ({ key: tab.id, name: tab.name })),
    [tabs],
  );
  const handleSelectionChange = useCallback(
    ({ tabName }: { tabName: string }) => onTabChange({ tabName }),
    [onTabChange],
  );
  const handleBeforeCommand = useCallback(
    (
      index: number,
      animated: boolean,
      reason: 'command' | 'sync' | 'reconcile',
    ) => {
      if (reason !== 'reconcile') setSpotlightScrollState(null);
      dragRef.current = null;
      followsPageScrollRef.current = animated;
      if (reason === 'command') debugPerpsChain('pager.command', { index });
    },
    [],
  );
  const controller = useAppPagerController({
    pages,
    initialTabName,
    pagerRef,
    ref,
    onSelectionChange: handleSelectionChange,
    onBeforeCommand: handleBeforeCommand,
  });
  const {
    initialIndex,
    focusedName,
    selectedIndex,
    selectedIndexRef,
    focusedTab,
    indexDecimal,
    jumpToTab,
  } = controller;
  // Explicit top requests affect the active pane; owner changes remount all panes.
  const scrollToTop = useCallback(() => {
    pagerRef.current?.scrollToPageTop({ animated: false });
  }, []);
  const pagerContext = useMemo(
    () => ({ focusedName, scrollToTop }),
    [focusedName, scrollToTop],
  );
  const pageIdentity = JSON.stringify(tabs.map((tab) => tab.id));

  const pageContexts = useMemo(
    () =>
      tabs.map((tab) => ({
        id: tab.id,
        isFocused: tab.id === tabs[selectedIndex]?.id,
      })),
    [tabs, selectedIndex],
  );
  // The header's height is state here, so a header that animates its height
  // (the banner stack folding away) re-renders the pager every frame. Its
  // content stays one element, which React skips instead of rebuilding the
  // whole header each frame.
  const headerContent = useMemo(() => renderHeader(), [renderHeader]);
  const tabBarProps = useMemo(
    () => ({ focusedTab, indexDecimal, onTabPress: jumpToTab }),
    [focusedTab, indexDecimal, jumpToTab],
  );
  return (
    <AppPagerContext.Provider value={pagerContext}>
      <CollapsiblePagerView
        ref={pagerRef}
        style={{ flex: 1, backgroundColor: theme.bgApp.val }}
        nativeTabBar={
          nativeTabBar
            ? {
                ...nativeTabBar,
                style: {
                  ...nativeTabBar.style,
                  backgroundColor: topEdgeActive
                    ? 'transparent'
                    : theme.bgApp.val,
                },
              }
            : undefined
        }
        onNativeTabPress={onNativeTabPress}
        onNativeToolbarPress={onNativeToolbarPress}
        initialPage={initialIndex}
        nestedScrollEnabled
        nativeSmoothHeaderScrollEnabled
        topScrollEdgeEffect={topOverlay ? ScrollEdgeEffect.Hard : undefined}
        topOverlayColorScheme={topOverlay ? themeName : undefined}
        topOverlayHeightHint={topOverlayHeightHint}
        topOverlay={topOverlay}
        onScrollEdgeCapability={(event) => {
          const session = capabilitySessionRef.current;
          if (!session.active && session.mounted) return;
          const available = event.nativeEvent.available;
          if (session.lastAvailable !== available) {
            debugHomeVisual('native-capability', {
              available,
              active: session.active,
              mounted: session.mounted,
              overlay: hasTopOverlay,
            });
          }
          session.lastAvailable = available;
          if (session.active) {
            capabilityCallbackRef.current?.(available);
          }
        }}
        headerHeight={headerLayout.height}
        stickyHeaderHeight={nativeTabBar?.style?.height ?? stickyHeight}
        // Spot remains the owner of shared asset loading even while offscreen.
        pageRetentionDistance={tabs.length}
        offscreenPageLimit={Math.max(1, tabs.length - 1)}
        header={
          <View
            onLayout={(event) => {
              const height = Math.ceil(event.nativeEvent.layout.height);
              if (height !== headerLayout.height) {
                debugHomeVisual('header-layout', {
                  measuredHeight: height,
                  previousHeight: headerLayout.height,
                  generation: headerLayout.generation,
                });
              }
              setHeaderLayout((current) =>
                current.generation === headerLayout.generation
                  ? { ...current, height }
                  : current,
              );
            }}
          >
            <SpotlightScrollStateContext.Provider
              value={
                spotlightScrollState?.pageIdentity === pageIdentity &&
                spotlightScrollState.pageKey ===
                  mountedPageKeysRef.current?.keys[selectedIndex]
                  ? spotlightScrollState
                  : null
              }
            >
              {headerContent}
            </SpotlightScrollStateContext.Provider>
          </View>
        }
        stickyHeader={
          <View
            style={{
              backgroundColor: topEdgeActive ? 'transparent' : theme.bgApp.val,
            }}
            onLayout={(event) => {
              const measured = Math.ceil(event.nativeEvent.layout.height);
              setStickyHeight((current) => {
                if (measured !== current) {
                  debugHomeVisual('sticky-layout', {
                    measuredHeight: measured,
                    previousHeight: current,
                  });
                }
                return measured;
              });
            }}
          >
            {renderTabBar({ ...tabBarProps, topEdgeActive })}
          </View>
        }
        onMountedPagesChanged={({ pageKeys }) => {
          const previous = mountedPageKeysRef.current;
          if (
            previous?.pageIdentity !== pageIdentity ||
            previous.keys.length !== pageKeys.length ||
            previous.keys.some((key, index) => key !== pageKeys[index])
          ) {
            setSpotlightScrollState(null);
          }
          mountedPageKeysRef.current = { pageIdentity, keys: pageKeys };
        }}
        onCollapsibleStateChanged={({ nativeEvent }) => {
          const mounted = mountedPageKeysRef.current;
          if (
            mounted?.pageIdentity !== pageIdentity ||
            nativeEvent.position !== selectedIndexRef.current ||
            mounted.keys[nativeEvent.position] !== nativeEvent.pageKey
          )
            return;
          const settled = nativeEvent.headerSettledAtTop;
          setSpotlightScrollState((previous) =>
            previous?.pageIdentity === pageIdentity &&
            previous.pageKey === nativeEvent.pageKey &&
            previous.headerSettledAtTop === settled
              ? previous
              : {
                  pageIdentity,
                  pageKey: nativeEvent.pageKey,
                  headerSettledAtTop: settled,
                },
          );
        }}
        onPageScroll={({ nativeEvent }) => {
          const progress = nativeEvent.position + nativeEvent.offset;
          if (followsPageScrollRef.current) {
            indexDecimal.value = progress;
          }
          const drag = dragRef.current;
          if (drag && progress !== drag.startIndex) {
            const targetIndex =
              drag.startIndex + (progress > drag.startIndex ? 1 : -1);
            const target = tabs[targetIndex];
            if (target && !drag.preparedIndices.has(targetIndex)) {
              drag.preparedIndices.add(targetIndex);
              debugPerpsChain('pager.prepare', {
                index: targetIndex,
                progress,
                selectedIndex: selectedIndexRef.current,
              });
              onTabPrepare?.({ tabId: target.id });
            }
          }
        }}
        onPageScrollStateChanged={({ nativeEvent }) => {
          if (nativeEvent.pageScrollState !== 'idle')
            setSpotlightScrollState(null);
          if (nativeEvent.pageScrollState === 'dragging') {
            followsPageScrollRef.current = true;
            dragRef.current = {
              startIndex: selectedIndexRef.current,
              preparedIndices: new Set(),
            };
            debugPerpsChain('pager.drag.start', {
              index: selectedIndexRef.current,
            });
          } else if (nativeEvent.pageScrollState === 'idle') {
            debugPerpsChain('pager.drag.end', {
              index: selectedIndexRef.current,
            });
            dragRef.current = null;
          }
        }}
        onPageSelected={({ nativeEvent }) => {
          debugPerpsChain('pager.selected.receive', {
            index: nativeEvent.position,
          });
          const tab = tabs[nativeEvent.position];
          if (!tab) return;
          setSpotlightScrollState(null);
          controller.selectIndex(nativeEvent.position);
        }}
      >
        {tabs.map((tab, index) => (
          <View key={tab.id} collapsable={false} style={{ flex: 1 }}>
            <HomeNativeTabContext.Provider value={pageContexts[index]}>
              {tab.component}
            </HomeNativeTabContext.Provider>
          </View>
        ))}
      </CollapsiblePagerView>
    </AppPagerContext.Provider>
  );
}
