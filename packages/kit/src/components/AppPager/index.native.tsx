import { useCallback, useMemo, useRef, useState } from 'react';

import { View } from 'react-native';
import { CollapsiblePagerView, NativeScroller } from 'react-native-pager-view';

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
  renderSubHeader,
}: {
  page: IAppPagerPage;
  isFocused: boolean;
  disableVerticalScroll?: boolean;
  renderSubHeader?: IAppPagerProps['renderSubHeader'];
}) {
  const value = useMemo(
    () => ({ key: page.key, name: page.name, isFocused }),
    [page.key, page.name, isFocused],
  );
  const content = (
    <>
      {isFocused ? renderSubHeader?.() : null}
      {page.children}
    </>
  );
  return (
    <AppPagerPageContext.Provider value={value}>
      {page.nativeOwnsScroll ? (
        content
      ) : (
        <NativeScroller
          pagerScrollKey={page.key}
          scrollEnabled={!disableVerticalScroll}
          style={{ flex: 1 }}
        >
          {content}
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
  const controlsTabs =
    nativeTabBar?.controlled &&
    nativeTabBar.selectedKey === undefined &&
    !onNativeTabPress;
  const pendingTabKey = useRef<string | undefined>(undefined);
  const onBeforeCommand = useCallback(
    (index: number, animated: boolean) => {
      followsPageScroll.current = animated;
      // Reconciliation supersedes an in-flight press or swipe. Native reports
      // only a position, which may now belong to a different page.
      if (controlsTabs) pendingTabKey.current = pages[index]?.key;
    },
    [controlsTabs, pages],
  );
  const controller = useAppPagerController({
    pages,
    pagerRef,
    initialTabName,
    ref,
    animationEnabled,
    onSelectionChange: onTabChange,
    onBeforeCommand,
  });
  const nativeTabBarHeight = nativeTabBar?.items.length
    ? (nativeTabBar.style?.height ?? 44)
    : 0;
  const selectedKey = pages[controller.selectedIndex]?.key;
  const { getCurrentIndex, setIndex } = controller;
  const selectNativeTab = useCallback<
    NonNullable<IAppPagerProps['onNativeTabPress']>
  >(
    ({ nativeEvent: { key, position } }) => {
      if (pages[position]?.key !== key) return;
      // A second tap can return to the current page before the first
      // transition settles. Ignore only a repeat of the latest target.
      const target = pendingTabKey.current ?? pages[getCurrentIndex()]?.key;
      if (target === key) return;
      setIndex(position);
    },
    [getCurrentIndex, pages, setIndex],
  );
  const stickyHeaderHeight =
    getStickyHeaderHeight?.(selectedKey ?? '') ??
    (renderTabBar ? measuredStickyHeaderHeight : nativeTabBarHeight);
  const resolvedHeaderHeight = renderHeader ? headerHeight : 0;
  const isLayoutReady =
    hasViewport && resolvedHeaderHeight !== null && stickyHeaderHeight !== null;
  // An iOS native tab bar creates the horizontal pager on the first mount.
  // Starting in legacy mode makes the page pan wait for that pager to fail,
  // a UIKit dependency that survives enabling smooth headers after layout.
  const nativeSmoothHeaderScrollEnabled =
    (platformEnv.isNativeIOS && !!nativeTabBar?.items.length) ||
    (isLayoutReady && (!platformEnv.isNativeAndroid || !disableVerticalScroll));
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
          nativeTabBar={
            controlsTabs ? { ...nativeTabBar, selectedKey } : nativeTabBar
          }
          onNativeTabPress={controlsTabs ? selectNativeTab : onNativeTabPress}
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
            </View>
          }
          onPageScroll={
            controlsTabs
              ? undefined
              : ({ nativeEvent }) => {
                  if (followsPageScroll.current) {
                    controller.indexDecimal.value =
                      nativeEvent.position + nativeEvent.offset;
                  }
                }
          }
          onPageScrollStateChanged={({ nativeEvent }) => {
            if (nativeEvent.pageScrollState === 'dragging') {
              // A same-page sync may not emit onPageSelected. A new drag
              // owns the next selection even without that confirmation.
              pendingTabKey.current = undefined;
              followsPageScroll.current = true;
            }
          }}
          onPageSelected={({ nativeEvent }) => {
            const page = pages[nativeEvent.position];
            if (!page) return;
            if (controlsTabs) {
              if (
                pendingTabKey.current !== undefined &&
                pendingTabKey.current !== page.key
              )
                return;
              pendingTabKey.current = undefined;
              if (getCurrentIndex() === nativeEvent.position) return;
            }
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
                renderSubHeader={renderSubHeader}
              />
            </View>
          ))}
        </CollapsiblePagerView>
      </View>
    </AppPagerContext.Provider>
  );
}
