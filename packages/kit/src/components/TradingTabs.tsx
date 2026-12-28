import { useLayoutEffect, useMemo, useRef, useState } from 'react';

import { WebCollapsiblePagerView } from 'react-native-pager-view';
import { withTiming } from 'react-native-reanimated';

import { XStack, YStack } from '@onekeyhq/components';

import { useAppPagerController } from './AppPager/useAppPagerController';
import {
  type ITradingTabsProps,
  MOBILE_TRADING_TAB_BAR_PROPS,
  MobileTradingTabBar,
  MobileTradingTabBarItem,
} from './MobileTradingTabBar';
import { useTradingPagerInput } from './useTradingPagerInput';
import { useTradingPagerLayout } from './useTradingPagerLayout';
import { TradingTabPressGuard } from './useTradingTabPress';

export function TradingTabs<T extends string>({
  tabs,
  activeTab,
  getLabel,
  onTabChange,
  autoHeight,
  inset = '$5',
  barHeight = 40,
  trailing,
  children,
  swipeEnabled = true,
  keepPagesMounted,
}: ITradingTabsProps<T>) {
  const index = Math.max(0, tabs.indexOf(activeTab));
  const pagerRef = useRef<WebCollapsiblePagerView>(null);
  const pages = useMemo(() => tabs.map((key) => ({ key, name: key })), [tabs]);
  const { initialIndex, indexDecimal, getCurrentIndex, selectIndex, setIndex } =
    useAppPagerController({
      pages,
      pagerRef,
      initialTabName: activeTab,
      onSelectionChange: ({ index: next }) => {
        if (tabs[next] && tabs[next] !== activeTab) onTabChange(tabs[next]);
      },
    });
  useLayoutEffect(() => {
    if (getCurrentIndex() !== index) setIndex(index, false);
  }, [getCurrentIndex, index, setIndex]);

  const { bodyRef, contentRef } = useTradingPagerLayout(activeTab, autoHeight);
  const { dragged, shouldSuppressPress } = useTradingPagerInput(
    bodyRef,
    index,
    tabs.length,
    swipeEnabled,
    setIndex,
  );
  const [swipeFrom, setSwipeFrom] = useState<number>();

  const progress = useMemo(
    () => ({ tabs, indexDecimal }),
    [tabs, indexDecimal],
  );
  const padded = autoHeight?.pageInset;
  return (
    <>
      <XStack
        {...MOBILE_TRADING_TAB_BAR_PROPS}
        mx={padded ? '$-5' : undefined}
        alignItems="center"
      >
        <YStack flex={1} minWidth={0}>
          <MobileTradingTabBar
            selectedItemId={activeTab}
            inset={inset}
            progress={progress}
          >
            {tabs.map((tab, i) => (
              <MobileTradingTabBarItem
                key={tab}
                id={tab}
                label={getLabel(tab)}
                height={barHeight - 1}
                isFocused={tab === activeTab}
                onPress={() => setIndex(i)}
              />
            ))}
          </MobileTradingTabBar>
        </YStack>
        {trailing ? <XStack pr={inset}>{trailing}</XStack> : null}
      </XStack>
      <YStack
        ref={bodyRef}
        flex={autoHeight ? undefined : 1}
        flexGrow={1}
        minHeight={0}
        mx={padded ? '$-5' : undefined}
      >
        <WebCollapsiblePagerView
          ref={pagerRef}
          style={{ flex: 1 }}
          header={null}
          stickyHeader={null}
          headerHeight={0}
          stickyHeaderHeight={0}
          initialPage={initialIndex}
          scrollEnabled={swipeEnabled}
          pageRetentionDistance={
            keepPagesMounted || autoHeight ? tabs.length : 1
          }
          onPageScrollStateChanged={({ nativeEvent }) => {
            const state = nativeEvent.pageScrollState;
            if (state === 'dragging') {
              setSwipeFrom(index);
              dragged.current = true;
              autoHeight?.onSwipeStart();
            }
            if (state === 'settling') setSwipeFrom((from) => from ?? index);
            if (state === 'idle') {
              setSwipeFrom(undefined);
              indexDecimal.value = getCurrentIndex();
            }
          }}
          onPageScroll={({ nativeEvent: { position, offset } }) => {
            // Web also emits a zero offset immediately after selection.
            // Let the selection animation finish in that case.
            if (
              offset !== 0 ||
              position !== getCurrentIndex() ||
              dragged.current
            ) {
              indexDecimal.value = position + offset;
            }
          }}
          onPageSelected={({ nativeEvent: { position } }) => {
            if (!tabs[position]) return;
            indexDecimal.value = withTiming(position, { duration: 240 });
            selectIndex(position);
          }}
        >
          {tabs.map((tab, i) => {
            const active = tab === activeTab;
            const visible =
              active ||
              (swipeFrom !== undefined && Math.abs(i - swipeFrom) <= 1);
            return (
              <YStack key={tab} flex={1} minHeight={0} overflow="hidden">
                <TradingTabPressGuard.Provider value={shouldSuppressPress}>
                  {autoHeight ? (
                    <YStack
                      ref={active ? contentRef : undefined}
                      flexShrink={0}
                      px={padded}
                      minHeight={
                        active
                          ? autoHeight.minHeight
                          : autoHeight.previewMinHeight
                      }
                    >
                      {children(tab, visible)}
                    </YStack>
                  ) : (
                    children(tab, visible)
                  )}
                </TradingTabPressGuard.Provider>
              </YStack>
            );
          })}
        </WebCollapsiblePagerView>
      </YStack>
    </>
  );
}
