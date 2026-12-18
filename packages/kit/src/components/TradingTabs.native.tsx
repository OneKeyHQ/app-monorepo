import {
  type ComponentRef,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { type ScrollViewInstance, StyleSheet } from 'react-native';
import { CollapsiblePagerView, NativeScroller } from 'react-native-pager-view';

import { YStack, getTokenValue } from '@onekeyhq/components';

import { useAppPagerController } from './AppPager/useAppPagerController';
import {
  type ITradingTabsProps,
  MOBILE_TRADING_TAB_BAR_PROPS,
} from './MobileTradingTabBar';
import { getTradingPagerHeight } from './tradingPagerHeight';
import { TradingTabPressGuard } from './useTradingTabPress';
import { useTradingTabStyle } from './useTradingTabStyle';

const PRESS_RELEASE_GUARD_MS = 180;
const HORIZONTAL_SWIPE_THRESHOLD = 10;

function isScrollHost(view: object): view is ScrollViewInstance {
  return (
    'getNativeScrollRef' in view &&
    typeof view.getNativeScrollRef === 'function' &&
    'scrollTo' in view &&
    typeof view.scrollTo === 'function'
  );
}

// Both ScrollView and Keyboard.AwareScrollView expose the native scroll host.
// Resolve it only on selection, before a shorter page can clamp its offset.
function getParentScroll(body?: ComponentRef<typeof YStack> | null) {
  if (!body) return undefined;
  let host = body.parentElement;
  while (host) {
    if (isScrollHost(host)) {
      const depth =
        host.getBoundingClientRect().top - body.getBoundingClientRect().top;
      return { host, depth, origin: host.scrollTop - depth };
    }
    host = host.parentElement;
  }
}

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
}: ITradingTabsProps<T>) {
  const touchStart = useRef({ x: 0, y: 0 });
  const suppressUntil = useRef(0);
  const shouldSuppressPress = useCallback(
    () => Date.now() < suppressUntil.current,
    [],
  );
  const pagerRef = useRef<CollapsiblePagerView>(null);
  const scrollState = useRef<{
    depths: Map<T, number>;
    pending?: { tab: T; host: ScrollViewInstance; y: number };
  }>({ depths: new Map() });
  const pages = useMemo(() => tabs.map((key) => ({ key, name: key })), [tabs]);
  const { initialIndex, selectIndex, getCurrentIndex, setIndex } =
    useAppPagerController({
      pages,
      pagerRef,
      initialTabName: activeTab,
      onSelectionChange: ({ index }) => {
        const next = tabs[index];
        if (!next || next === activeTab) return;
        const scroll = getParentScroll(autoHeight?.pagerRef.current);
        const state = scrollState.current;
        state.pending = undefined;
        if (scroll) {
          const { host, depth, origin } = scroll;
          state.depths.set(activeTab, Math.max(0, depth));
          // Leave the form in place if the user hasn't scrolled into the list.
          if (depth >= 0) {
            state.pending = {
              tab: next,
              host,
              y: origin + (state.depths.get(next) ?? 0),
            };
          }
        }
        onTabChange(next);
      },
    });
  // Route changes, order submissions and tab removal can move the selection
  // without a native gesture. Do not echo a native selection back as a command.
  const index = Math.max(0, tabs.indexOf(activeTab));
  useLayoutEffect(() => {
    if (getCurrentIndex() !== index) setIndex(index, false);
  }, [getCurrentIndex, index, setIndex]);

  const style = useTradingTabStyle(barHeight, inset);
  const nativeTabBar = useMemo(
    () => ({
      items: tabs.map((key) => ({ key, title: getLabel(key) })),
      style: trailing
        ? {
            ...style,
            trailingReservedWidth: 44 + getTokenValue(inset, 'space'),
          }
        : style,
    }),
    [tabs, getLabel, style, trailing, inset],
  );
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [viewport, setViewport] = useState(0);
  const [transition, setTransition] = useState<{
    height?: number;
    from: number;
    to?: number;
  }>();
  useLayoutEffect(() => {
    // A swipe holds the outgoing height until idle. Restore only once the
    // destination has its own height, including for tap-only iOS transitions.
    if (transition) return;
    const { pending } = scrollState.current;
    scrollState.current.pending = undefined;
    if (pending?.tab === activeTab) {
      pending.host.scrollTo({ y: pending.y, animated: false });
    }
  }, [activeTab, transition]);
  const minHeight = autoHeight?.minHeight;
  const contentHeight = getTradingPagerHeight({
    activeTab,
    pageHeights: heights,
    useIntrinsicHeight: Boolean(autoHeight),
    minHeight,
  });
  const begin = (to?: number) => {
    autoHeight?.onSwipeStart();
    setTransition((prev) => prev ?? { height: contentHeight, from: index, to });
  };
  return (
    <YStack
      flex={autoHeight ? undefined : 1}
      flexGrow={1}
      minHeight={0}
      mx={autoHeight?.pageInset ? '$-5' : undefined}
      onLayout={
        autoHeight
          ? undefined
          : (event) =>
              setViewport(
                Math.max(0, event.nativeEvent.layout.height - barHeight),
              )
      }
    >
      {/* Size the outer scroll view from the selected page only. This also
          gives the visible-height guard a body rect excluding the tab bar. */}
      {autoHeight ? (
        <YStack
          collapsable={false}
          ref={autoHeight.pagerRef}
          pointerEvents="none"
          mt={barHeight}
          flexGrow={1}
          height={transition?.height ?? contentHeight}
        />
      ) : null}
      <CollapsiblePagerView
        ref={pagerRef}
        style={StyleSheet.absoluteFill}
        initialPage={initialIndex}
        onStartShouldSetResponderCapture={({ nativeEvent }) => {
          touchStart.current = { x: nativeEvent.pageX, y: nativeEvent.pageY };
          suppressUntil.current = 0;
          return false;
        }}
        onMoveShouldSetResponderCapture={({ nativeEvent }) => {
          // Cancel the JS press highlight while the native pager owns the pan.
          // Leave small tap movements and vertical list scrolling alone.
          const dx = Math.abs(nativeEvent.pageX - touchStart.current.x);
          const dy = Math.abs(nativeEvent.pageY - touchStart.current.y);
          if (!swipeEnabled || dx <= HORIZONTAL_SWIPE_THRESHOLD || dx <= dy)
            return false;
          // A quick release can beat the native dragging event to JS.
          suppressUntil.current = Math.max(
            suppressUntil.current,
            Date.now() + PRESS_RELEASE_GUARD_MS,
          );
          return true;
        }}
        header={null}
        headerHeight={0}
        stickyHeaderHeight={barHeight}
        stickyHeader={
          <YStack
            {...MOBILE_TRADING_TAB_BAR_PROPS}
            // Both native hosts raise the sticky view above the labels when
            // trailingReservedWidth is set. Only paint the divider and icon.
            bg={trailing ? '$transparent' : MOBILE_TRADING_TAB_BAR_PROPS.bg}
            height={barHeight}
            pointerEvents="box-none"
            alignItems="flex-end"
            justifyContent="center"
            pr={inset}
          >
            {trailing}
          </YStack>
        }
        nativeTabBar={nativeTabBar}
        scrollEnabled={swipeEnabled}
        nestedScrollEnabled
        pageRetentionDistance={tabs.length}
        offscreenPageLimit={Math.max(1, tabs.length - 1)}
        onNativeTabPress={({ nativeEvent }) => {
          if (nativeEvent.position !== index) begin(nativeEvent.position);
        }}
        onPageScrollStateChanged={({ nativeEvent }) => {
          if (nativeEvent.pageScrollState === 'dragging') {
            suppressUntil.current = Infinity;
            begin();
          }
          if (nativeEvent.pageScrollState === 'idle') {
            // A late release from this gesture can arrive after idle. A new
            // touch clears the guard immediately, even during this interval.
            if (suppressUntil.current === Infinity)
              suppressUntil.current = Date.now() + PRESS_RELEASE_GUARD_MS;
            setTransition(undefined);
          }
        }}
        onPageSelected={({ nativeEvent }) => {
          // iOS programmatic transitions complete with selection alone.
          // A drag must retain its old height until the idle event.
          setTransition((prev) => (prev?.to !== undefined ? undefined : prev));
          selectIndex(nativeEvent.position);
        }}
      >
        {tabs.map((tab, i) => {
          const active = tab === activeTab;
          const visible =
            active ||
            Boolean(
              transition &&
              (i === transition.from ||
                (transition.to === undefined
                  ? Math.abs(i - transition.from) === 1
                  : i === transition.to)),
            );
          // This disabled viewport owns the pager's sticky inset. Vertical
          // touches stay with the parent form or the modal's own list.
          return (
            <NativeScroller
              key={tab}
              pagerScrollKey={tab}
              scrollEnabled={false}
              keyboardShouldPersistTaps="always"
              style={{ flex: 1 }}
              contentContainerStyle={
                autoHeight ? undefined : { height: viewport }
              }
              onContentSizeChange={
                autoHeight
                  ? (_, height) => {
                      if (!visible && !height) return;
                      const measured = Math.ceil(height);
                      setHeights((prev) =>
                        prev[tab] === measured
                          ? prev
                          : { ...prev, [tab]: measured },
                      );
                    }
                  : undefined
              }
            >
              <YStack
                flex={autoHeight ? undefined : 1}
                px={autoHeight?.pageInset}
                minHeight={active ? minHeight : autoHeight?.previewMinHeight}
                collapsable={false}
                pointerEvents={active ? 'auto' : 'none'}
                aria-hidden={!active}
              >
                <TradingTabPressGuard.Provider value={shouldSuppressPress}>
                  {children(tab, visible)}
                </TradingTabPressGuard.Provider>
              </YStack>
            </NativeScroller>
          );
        })}
      </CollapsiblePagerView>
    </YStack>
  );
}
