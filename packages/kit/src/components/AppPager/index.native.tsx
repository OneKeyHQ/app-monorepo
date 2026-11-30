import { useCallback, useMemo, useRef, useState } from 'react';

import { View } from 'react-native';
import { CollapsiblePagerView, NativeScroller } from 'react-native-pager-view';
import { useSharedValue } from 'react-native-reanimated';

import { useTheme } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { AppPagerContext, AppPagerPageContext } from './context';
import { useAppPagerController } from './useAppPagerController';

import type { IAppPagerPage, IAppPagerProps } from './types';

export type { IAppPagerProps } from './types';

function AppPagerPage({
  page,
  isFocused,
  disableVerticalScroll,
}: {
  page: IAppPagerPage;
  isFocused: boolean;
  disableVerticalScroll?: boolean;
}) {
  const scrollY = useSharedValue(0);
  const value = useMemo(
    () => ({ key: page.key, name: page.name, isFocused, scrollY }),
    [page.key, page.name, isFocused, scrollY],
  );
  return (
    <AppPagerPageContext.Provider value={value}>
      {page.nativeOwnsScroll ? (
        page.children
      ) : (
        <NativeScroller
          pagerScrollKey={page.key}
          scrollEnabled={!disableVerticalScroll}
          style={{ flex: 1 }}
        >
          {page.children}
        </NativeScroller>
      )}
    </AppPagerPageContext.Provider>
  );
}

export function AppPager({
  ref,
  pages,
  initialTabName,
  renderHeader,
  renderTabBar,
  renderSubHeader,
  onTabChange,
  onIndexChange,
  disableScroll,
  disableVerticalScroll,
  animationEnabled = true,
  isRouteFocused = true,
  initialHeaderHeight,
  initialStickyHeaderHeight,
  getStickyHeaderHeight,
  nativeTabBar,
  onNativeTabPress,
  onNativeToolbarPress,
  testID,
}: IAppPagerProps) {
  const pagerRef = useRef<CollapsiblePagerView>(null);
  const [headerHeight, setHeaderHeight] = useState<number | null>(null);
  const [measuredStickyHeaderHeight, setMeasuredStickyHeaderHeight] = useState<
    number | null
  >(null);
  const [hasViewport, setHasViewport] = useState(false);
  const theme = useTheme();
  const followsPageScroll = useRef(true);
  const onBeforeCommand = useCallback((_index: number, animated: boolean) => {
    followsPageScroll.current = animated;
  }, []);
  const controller = useAppPagerController({
    pages,
    pagerRef,
    initialTabName,
    ref,
    animationEnabled,
    onSelectionChange: onTabChange,
    onBeforeCommand,
  });
  const stickyHeaderHeight =
    getStickyHeaderHeight?.(pages[controller.selectedIndex]?.key ?? '') ??
    measuredStickyHeaderHeight ??
    (renderTabBar || renderSubHeader || nativeTabBar ? null : 0);
  const resolvedHeaderHeight = renderHeader ? headerHeight : 0;
  const isLayoutReady =
    hasViewport && resolvedHeaderHeight !== null && stickyHeaderHeight !== null;
  // Android uses scrollEnabled only for horizontal paging.
  const nativeSmoothHeaderScrollEnabled =
    isLayoutReady && (!platformEnv.isNativeAndroid || !disableVerticalScroll);
  const canShowInitialLayout =
    initialHeaderHeight !== undefined &&
    initialStickyHeaderHeight !== undefined;
  const isVisible = canShowInitialLayout || isLayoutReady;
  const scrollToTop = useCallback(() => {
    pagerRef.current?.scrollToPageTop({ animated: false });
  }, []);
  const context = useMemo(
    () => ({ focusedName: controller.focusedName, scrollToTop }),
    [controller.focusedName, scrollToTop],
  );

  return (
    <AppPagerContext.Provider value={context}>
      <View
        testID={testID ? `${testID}-container` : undefined}
        style={{ flex: 1, backgroundColor: theme.bgApp.val }}
        onLayout={({ nativeEvent }) => {
          if (nativeEvent.layout.width > 0 && nativeEvent.layout.height > 0)
            setHasViewport(true);
        }}
      >
        <CollapsiblePagerView
          ref={pagerRef}
          testID={testID}
          style={{
            flex: 1,
            backgroundColor: theme.bgApp.val,
            opacity: isVisible ? 1 : 0,
          }}
          pointerEvents={isVisible ? 'auto' : 'none'}
          accessibilityElementsHidden={!isVisible}
          initialPage={controller.initialIndex}
          scrollEnabled={animationEnabled && !disableScroll}
          nestedScrollEnabled
          nativeSmoothHeaderScrollEnabled={nativeSmoothHeaderScrollEnabled}
          headerHeight={resolvedHeaderHeight ?? initialHeaderHeight ?? 1}
          stickyHeaderHeight={
            stickyHeaderHeight ?? initialStickyHeaderHeight ?? 44
          }
          stickyHeaderHeights={
            getStickyHeaderHeight
              ? pages.map((page) => getStickyHeaderHeight(page.key))
              : undefined
          }
          pageRetentionDistance={pages.length}
          offscreenPageLimit={Math.max(1, pages.length - 1)}
          nativeTabBar={nativeTabBar}
          onNativeTabPress={onNativeTabPress}
          onNativeToolbarPress={onNativeToolbarPress}
          header={
            <View
              testID={testID?.replace(/-pager$/, '-header')}
              collapsable={false}
              // Measure intrinsic content independently of the pager's reserved slot.
              style={{ position: 'absolute', top: 0, left: 0, right: 0 }}
              onLayout={({ nativeEvent }) => {
                const height = Math.ceil(nativeEvent.layout.height);
                if (height > 0) setHeaderHeight(height);
              }}
            >
              {renderHeader?.()}
            </View>
          }
          stickyHeader={
            <View
              testID={testID?.replace(/-pager$/, '-sticky-header')}
              collapsable={false}
              onLayout={
                getStickyHeaderHeight
                  ? undefined
                  : ({ nativeEvent }) => {
                      const height = Math.ceil(nativeEvent.layout.height);
                      if (height > 0) setMeasuredStickyHeaderHeight(height);
                    }
              }
            >
              {renderTabBar?.({
                focusedTab: controller.focusedTab,
                indexDecimal: controller.indexDecimal,
                tabNames: pages.map((page) => page.name),
                onTabPress: controller.jumpToTab,
              })}
              {renderSubHeader?.()}
            </View>
          }
          onPageScroll={({ nativeEvent }) => {
            if (followsPageScroll.current) {
              controller.indexDecimal.value =
                nativeEvent.position + nativeEvent.offset;
            }
          }}
          onPageScrollStateChanged={({ nativeEvent }) => {
            if (nativeEvent.pageScrollState === 'dragging') {
              followsPageScroll.current = true;
            }
          }}
          onPageSelected={({ nativeEvent }) => {
            if (!pages[nativeEvent.position]) return;
            onIndexChange?.(nativeEvent.position);
            controller.selectIndex(nativeEvent.position);
          }}
        >
          {pages.map((page, index) => (
            <View key={page.key} collapsable={false} style={{ flex: 1 }}>
              <AppPagerPage
                page={page}
                isFocused={isRouteFocused && index === controller.selectedIndex}
                disableVerticalScroll={disableVerticalScroll}
              />
            </View>
          ))}
        </CollapsiblePagerView>
      </View>
    </AppPagerContext.Provider>
  );
}
