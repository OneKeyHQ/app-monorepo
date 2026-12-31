import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { View } from 'react-native';
import {
  NativeScroller,
  WebCollapsiblePagerView,
  useWebCollapsiblePagerPage,
} from 'react-native-pager-view';

import { ScrollContentRegistrationContext } from '@onekeyhq/components/src/composite/ScrollContentRegistration';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { AppPagerContext, AppPagerPageContext } from './context';
import { useAppPagerController } from './useAppPagerController';

import type { IAppPagerPage, IAppPagerProps } from './types';

export type { IAppPagerProps } from './types';

function AppPagerPage({
  page,
  resetGeneration,
  renderSubHeader,
  disableVerticalScroll,
  perPageHeaderOffset,
}: {
  page: IAppPagerPage;
  resetGeneration: number;
  disableVerticalScroll?: boolean;
  renderSubHeader?: () => ReactNode;
  perPageHeaderOffset?: boolean;
}) {
  const sdkPage = useWebCollapsiblePagerPage();
  const owner = sdkPage?.isFocused ? sdkPage.owner : null;
  const ownScrollTop = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!perPageHeaderOffset || !owner) return;
    const target = ownScrollTop.current ?? 0;
    const remember = () => {
      ownScrollTop.current = owner.scrollTop;
    };
    // The SDK writes a shared offset on selection and again in the next frame.
    // Start recording only after restoration so a quick switch keeps the saved offset.
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        if (Math.abs(owner.scrollTop - target) > 1) owner.scrollTop = target;
        owner.addEventListener('scroll', remember, { passive: true });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
      owner.removeEventListener('scroll', remember);
    };
  }, [owner, perPageHeaderOffset]);
  useLayoutEffect(() => {
    if (!disableVerticalScroll || !owner) return;
    const top = owner.scrollTop;
    const keepScrollPosition = () => {
      // Header gestures may still issue offsets through the SDK while the
      // scroll view is disabled.
      if (owner.scrollTop !== top) owner.scrollTop = top;
    };
    owner.addEventListener('scroll', keepScrollPosition, true);
    return () => owner.removeEventListener('scroll', keepScrollPosition, true);
  }, [disableVerticalScroll, owner]);
  return (
    <AppPagerPageContext.Provider
      value={useMemo(
        () => ({
          key: page.key,
          name: page.name,
          isFocused: sdkPage?.isFocused ?? true,
        }),
        [page.key, page.name, sdkPage?.isFocused],
      )}
    >
      <ScrollContentRegistrationContext.Provider
        value={sdkPage?.registerContent}
      >
        <NativeScroller
          scrollEnabled={!disableVerticalScroll}
          pagerScrollKey={`${page.key}:${resetGeneration}`}
          style={{ flex: 1 }}
        >
          {sdkPage?.isFocused ? renderSubHeader?.() : null}
          {page.children}
        </NativeScroller>
      </ScrollContentRegistrationContext.Provider>
    </AppPagerPageContext.Provider>
  );
}

export function AppPager({
  ref,
  pages,
  renderHeader,
  renderTabBar,
  renderSubHeader,
  initialTabName,
  onTabChange,
  onIndexChange,
  disableScroll,
  disableVerticalScroll,
  externalScrollHost,
  webHeaderHeight,
  animationEnabled = platformEnv.isNative,
  isRouteFocused = true,
  webPerPageHeaderOffset,
  nativeTabBar,
  onNativeTabPress,
  onNativeToolbarPress,
  testID,
}: IAppPagerProps) {
  const pagerRef = useRef<WebCollapsiblePagerView>(null);
  const restoreScrollPosition = useCallback(
    () => pagerRef.current?.restoreScrollPosition() ?? false,
    [],
  );
  const controller = useAppPagerController({
    pages,
    initialTabName,
    pagerRef,
    ref,
    restoreScrollPosition,
    animationEnabled,
    onSelectionChange: (event) => {
      onTabChange?.(event);
    },
  });
  const [resetGeneration, setResetGeneration] = useState(0);
  const scrollToTop = useCallback(
    () => setResetGeneration((value) => value + 1),
    [],
  );
  const { jumpToTab } = controller;
  const context = useMemo(
    () => ({ focusedName: controller.focusedName, scrollToTop }),
    [controller.focusedName, scrollToTop],
  );
  return (
    <AppPagerContext.Provider value={context}>
      <WebCollapsiblePagerView
        ref={pagerRef}
        testID={testID}
        style={{ flex: 1 }}
        initialPage={controller.initialIndex}
        scrollEnabled={animationEnabled && !disableScroll}
        isActive={isRouteFocused}
        externalScrollHost={externalScrollHost}
        pageRetentionDistance={pages.length}
        header={renderHeader?.()}
        headerHeight={webHeaderHeight}
        nativeTabBar={nativeTabBar}
        onNativeTabPress={onNativeTabPress}
        onNativeToolbarPress={onNativeToolbarPress}
        stickyHeader={renderTabBar?.({
          focusedTab: controller.focusedTab,
          indexDecimal: controller.indexDecimal,
          tabNames: pages.map((page) => page.name),
          onTabPress: jumpToTab,
        })}
        onPageScroll={({ nativeEvent }) => {
          controller.indexDecimal.value =
            nativeEvent.position + nativeEvent.offset;
        }}
        onPageSelected={({ nativeEvent }) => {
          if (!pages[nativeEvent.position]) return;
          onIndexChange?.(nativeEvent.position);
          controller.selectIndex(nativeEvent.position);
        }}
      >
        {pages.map((page) => (
          <View key={page.key} style={{ flex: 1 }}>
            <AppPagerPage
              page={page}
              resetGeneration={resetGeneration}
              renderSubHeader={renderSubHeader}
              disableVerticalScroll={disableVerticalScroll}
              perPageHeaderOffset={webPerPageHeaderOffset}
            />
          </View>
        ))}
      </WebCollapsiblePagerView>
    </AppPagerContext.Provider>
  );
}
