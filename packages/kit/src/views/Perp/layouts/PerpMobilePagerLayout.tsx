import {
  type RefObject,
  createRef,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';
import { type LayoutChangeEvent, View, type ViewInstance } from 'react-native';
import {
  NativeScroller,
  type NativeScrollerProps,
  type NativeScrollerRef,
} from 'react-native-pager-view';

import {
  RefreshControl,
  Spinner,
  XStack,
  YStack,
  useInPagePane,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { AppPager } from '@onekeyhq/kit/src/components/AppPager';
import type {
  IAppPagerChange,
  IAppPagerRef,
} from '@onekeyhq/kit/src/components/AppPager/types';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { recordPerpsCensus } from '@onekeyhq/shared/src/performance/perpsPerfCensus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  PERP_MOBILE_CHART_BAR_SCROLL_INSET,
  PerpMobileChartPanel,
} from '../components/PerpMobileChartPanel';
import { PerpMobileNetworkAlert } from '../components/PerpMobileNetworkAlert';
import {
  PerpMobileTopChartContent,
  PerpMobileTopChartProvider,
  PerpMobileTopChartTicker,
} from '../components/PerpMobileTopChartProvider';
import { PerpOrderBook } from '../components/PerpOrderBook';
import {
  PERP_PRO_TAB_BAR_METRICS,
  PerpPagerTabBarDivider,
  getPerpPagerStickyHeight,
  usePerpPagerNativeTabBarStyle,
  usePerpPagerToolbarItem,
} from '../components/perpPagerNativeTabBar';
import { PerpsRecallBanner } from '../components/PerpsRecallBanner';
import { PerpTips } from '../components/PerpTips';
import { TradingFormKeypad } from '../components/TradingPanel/inputs/TradingFormKeypad';
import {
  type ITradingKeypad,
  createTradingKeypad,
} from '../components/TradingPanel/inputs/tradingKeypad';
import { PerpTradingPanel } from '../components/TradingPanel/PerpTradingPanel';
import { usePerpMobileInfoPanel } from '../hooks/usePerpMobileInfoPanel';
import { useVisitedTabs } from '../hooks/useVisitedTabs';
import { PerpsCensusProfiler } from '../utils/PerpsCensusProfiler';

import {
  PerpMobileInfoPanelBody,
  tabNameToTranslationKey,
  usePerpMobileInfoTabTitles,
} from './PerpMobileLayout';
import {
  ETabName,
  type IPerpMobileInfoTab,
  PERP_MOBILE_INFO_TABS,
  getMobileInfoPanelTab,
} from './perpMobileTabName';

export { PerpMobileLayout } from './PerpMobileLayout';

const noopLayout = () => {};

// The first screen above the info tabs. The pager collapses it natively as a
// page scrolls up, while the ticker above the pager stays in place.
const PerpMobilePagerHeader = memo(
  ({
    viewportRef,
    keypad,
  }: {
    viewportRef: RefObject<ViewInstance | null>;
    keypad: ITradingKeypad;
  }) => (
    <YStack bg="$bgApp">
      <PerpsCensusProfiler id="alerts">
        <PerpMobileNetworkAlert />
      </PerpsCensusProfiler>
      <PerpsCensusProfiler id="topChart">
        <PerpMobileTopChartContent />
      </PerpsCensusProfiler>
      <XStack gap="$3.5" px="$4" pb="$4">
        {/* flexBasis 0: Tamagui web expands flex={n} with flexBasis auto, letting columns collapse */}
        <YStack flex={38} flexBasis={0} minWidth={0}>
          <PerpsCensusProfiler id="orderBook">
            <PerpOrderBook />
          </PerpsCensusProfiler>
        </YStack>
        <YStack flex={62} flexBasis={0} minWidth={0}>
          <PerpsCensusProfiler id="tradingPanel">
            <PerpTradingPanel isMobile keypad={keypad} />
          </PerpsCensusProfiler>
        </YStack>
      </XStack>
      <PerpsRecallBanner viewportRef={viewportRef} />
    </YStack>
  ),
);
PerpMobilePagerHeader.displayName = 'PerpMobilePagerHeader';

// The order form lives in the shared header. Keep each page's native offset
// (including negative iOS insets) so only the focused page reveals the field.
function createPageScroller() {
  const ref = createRef<NativeScrollerRef>();
  let offsetY = 0;
  let ordersHeight = 0;
  const onScroll: NativeScrollerProps['onScroll'] = (event) => {
    offsetY = event.nativeEvent.contentOffset.y;
  };
  return {
    ref,
    onScroll,
    // The inactive Orders page drops its rows. Reserve their last height
    // so the native scroller does not clamp its offset to the short preview.
    onOrdersLayout: (event: LayoutChangeEvent) => {
      ordersHeight = event.nativeEvent.layout.height;
    },
    get ordersPreviewStyle() {
      return { minHeight: ordersHeight };
    },
    scrollBy(dy: number) {
      ref.current?.scrollTo({ y: offsetY + dy, animated: true });
    },
  };
}

// One info tab: its own native scroller, so each tab keeps its own scroll
// position and pull-to-refresh while the shared header collapses above it.
const PerpMobilePagerPage = memo(
  ({
    tab,
    scroller,
    keypad,
    isActive,
    isMounted,
    refreshing,
    bottomInset,
    onRefresh,
    onViewTpslOrders,
  }: {
    tab: IPerpMobileInfoTab;
    scroller: ReturnType<typeof createPageScroller>;
    keypad: ITradingKeypad;
    isActive: boolean;
    isMounted: boolean;
    refreshing: boolean;
    bottomInset: number;
    onRefresh: () => void;
    onViewTpslOrders: () => void;
  }) => (
    <NativeScroller
      ref={scroller.ref}
      onScroll={scroller.onScroll}
      scrollEventThrottle={16}
      onScrollBeginDrag={keypad.scrollProps.onScrollBeginDrag}
      keyboardDismissMode={keypad.scrollProps.keyboardDismissMode}
      pagerScrollKey={tab}
      style={{ flex: 1 }}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      // No flexGrow: the shared header scrolls inside this page, so a grown
      // container would center an empty state far below the tab bar instead
      // of right under it as in the scroll layout.
      contentContainerStyle={{ paddingBottom: bottomInset }}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <View
        onLayout={
          isActive && tab === ETabName.OpenOrders
            ? scroller.onOrdersLayout
            : undefined
        }
        style={
          !isActive && tab === ETabName.OpenOrders
            ? scroller.ordersPreviewStyle
            : undefined
        }
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
        pointerEvents={isActive ? 'auto' : 'none'}
        accessibilityElementsHidden={!isActive}
        importantForAccessibility={isActive ? 'auto' : 'no-hide-descendants'}
      >
        {isMounted ? (
          <PerpMobileInfoPanelBody
            tab={tab}
            isActive={isActive}
            onViewTpslOrders={onViewTpslOrders}
          />
        ) : null}
        {/* Inactive orders retain their state but drop their native tree. */}
        {!isMounted || (!isActive && tab === ETabName.OpenOrders) ? (
          <Spinner py="$10" />
        ) : null}
      </View>
    </NativeScroller>
  ),
);
PerpMobilePagerPage.displayName = 'PerpMobilePagerPage';

// Holds the count subscriptions for the native tab titles and reports only
// changed titles, so account pushes do not re-render the pager layout.
const PerpMobilePagerTabTitles = memo(
  ({
    activeTab,
    onChange,
  }: {
    activeTab: IPerpMobileInfoTab;
    onChange: (titles: Record<IPerpMobileInfoTab, string>) => void;
  }) => {
    const titles = usePerpMobileInfoTabTitles(activeTab);
    useEffect(() => {
      onChange(titles);
    }, [onChange, titles]);
    return null;
  },
);
PerpMobilePagerTabTitles.displayName = 'PerpMobilePagerTabTitles';

const renderPagerTabBarDivider = () => (
  <PerpPagerTabBarDivider metrics={PERP_PRO_TAB_BAR_METRICS} />
);
const getPagerStickyHeight = () =>
  getPerpPagerStickyHeight(PERP_PRO_TAB_BAR_METRICS);

export function PerpMobilePagerLayout() {
  recordPerpsCensus('main.render.layoutBody');
  const viewportRef = useRef<ViewInstance>(null);
  const pagerRef = useRef<IAppPagerRef>(null);
  const [{ keypad, pageScroll }] = useState(() => {
    const scrollTargets = PERP_MOBILE_INFO_TABS.map(createPageScroller);
    return {
      pageScroll: scrollTargets,
      keypad: createTradingKeypad({
        scrollBy(dy) {
          const pager = pagerRef.current;
          if (pager) scrollTargets[pager.getCurrentIndex()]?.scrollBy(dy);
        },
      }),
    };
  });
  const tabBarHeight = useScrollContentTabBarOffset();
  const isBesideChart = useInPagePane() === 'primary';
  const [perpsCustomSettings] = usePerpsCustomSettingsAtom();
  const chartPosition = perpsCustomSettings.chartPosition ?? 'bottom';
  const shouldShowTopChart = chartPosition === 'top' && !isBesideChart;
  const shouldShowBottomChart = chartPosition === 'bottom' && !isBesideChart;
  const [bottomChartScrollInset, setBottomChartScrollInset] = useState(
    PERP_MOBILE_CHART_BAR_SCROLL_INSET,
  );
  const {
    activeTab,
    refreshing,
    handleTabChange,
    handleViewTpslOrders,
    handleViewTradesHistory,
    handleRefresh,
  } = usePerpMobileInfoPanel();
  const visitedTabs = useVisitedTabs(activeTab);

  // Route state, a pending tab from a notification and the switch-tab event
  // all change the selection outside the pager; move the pager to it.
  useEffect(() => {
    const pager = pagerRef.current;
    if (pager && pager.getFocusedTab() !== activeTab) {
      pager.jumpToTab(activeTab);
    }
    keypad.dismiss();
  }, [activeTab, keypad]);

  const handlePagerTabChange = useCallback(
    ({ tabName }: IAppPagerChange) => {
      handleTabChange(getMobileInfoPanelTab(tabName));
    },
    [handleTabChange],
  );

  const handleNativeTabPress = useCallback(
    ({ nativeEvent }: { nativeEvent: { key: string } }) => {
      pagerRef.current?.jumpToTab(nativeEvent.key);
    },
    [],
  );

  const onRefresh = useCallback(() => {
    void handleRefresh();
  }, [handleRefresh]);

  const bottomInset =
    (tabBarHeight ?? 0) + (shouldShowBottomChart ? bottomChartScrollInset : 0);

  const pages = useMemo(
    () =>
      PERP_MOBILE_INFO_TABS.map((tab, index) => ({
        key: tab,
        name: tab,
        nativeOwnsScroll: true,
        children: (
          <PerpMobilePagerPage
            tab={tab}
            scroller={pageScroll[index]}
            keypad={keypad}
            isActive={activeTab === tab}
            isMounted={visitedTabs.has(tab)}
            refreshing={refreshing}
            bottomInset={bottomInset}
            onRefresh={onRefresh}
            onViewTpslOrders={handleViewTpslOrders}
          />
        ),
      })),
    [
      activeTab,
      bottomInset,
      handleViewTpslOrders,
      onRefresh,
      refreshing,
      keypad,
      pageScroll,
      visitedTabs,
    ],
  );

  const renderHeader = useCallback(
    () => <PerpMobilePagerHeader viewportRef={viewportRef} keypad={keypad} />,
    [keypad],
  );

  const intl = useIntl();
  const [tabTitles, setTabTitles] = useState<
    Record<IPerpMobileInfoTab, string> | undefined
  >();
  const tabBarStyle = usePerpPagerNativeTabBarStyle(PERP_PRO_TAB_BAR_METRICS);
  const historyToolbarItem = usePerpPagerToolbarItem({
    iconName: 'ClockTimeHistoryOutline',
    accessibilityLabel: intl.formatMessage({
      id: ETranslations.perp_trades_history_title,
    }),
    testID: 'perp-icon-btn',
  });
  // Native draws the tabs, their counts, the underline that follows the
  // swipe and the history button; the toolbar is keyed by tab, so every tab
  // shows the same button.
  const nativeTabBar = useMemo(
    () => ({
      // Controlled, as on Home: the toolbar follows the selected key, and a
      // press is routed through the pager below.
      controlled: true,
      selectedKey: activeTab,
      items: PERP_MOBILE_INFO_TABS.map((tab) => ({
        key: tab,
        title:
          tabTitles?.[tab] ??
          intl.formatMessage({ id: tabNameToTranslationKey[tab] }),
      })),
      toolbar: Object.fromEntries(
        PERP_MOBILE_INFO_TABS.map((tab) => [tab, historyToolbarItem]),
      ),
      style: tabBarStyle,
    }),
    [activeTab, historyToolbarItem, intl, tabBarStyle, tabTitles],
  );

  return (
    <View
      style={{ flex: 1 }}
      onTouchStart={keypad.scrollProps.onTouchStart}
      onTouchEnd={keypad.scrollProps.onTouchEnd}
      onTouchCancel={keypad.scrollProps.onTouchCancel}
    >
      <YStack flex={1} position="relative" bg="$bgApp">
        <PerpMobileTopChartProvider isEnabled={shouldShowTopChart}>
          {/* Keep the campaign above the ticker without using the pager's sticky tab slot. */}
          <YStack flexShrink={0}>
            <PerpsCensusProfiler id="tips">
              <PerpTips />
            </PerpsCensusProfiler>
            <PerpsCensusProfiler id="ticker">
              <PerpMobileTopChartTicker onLayout={noopLayout} />
            </PerpsCensusProfiler>
          </YStack>
          {/* Clip the collapsing header to the pager, below the ticker. */}
          <View ref={viewportRef} style={{ flex: 1, overflow: 'hidden' }}>
            <AppPager
              ref={pagerRef}
              testID="perp-mobile-pager"
              pages={pages}
              initialTabName={activeTab}
              renderHeader={renderHeader}
              renderTabBar={renderPagerTabBarDivider}
              getStickyHeaderHeight={getPagerStickyHeight}
              nativeTabBar={nativeTabBar}
              onNativeTabPress={handleNativeTabPress}
              onNativeToolbarPress={handleViewTradesHistory}
              onTabChange={handlePagerTabChange}
            />
            <PerpsCensusProfiler id="tabBar">
              <PerpMobilePagerTabTitles
                activeTab={activeTab}
                onChange={setTabTitles}
              />
            </PerpsCensusProfiler>
          </View>
        </PerpMobileTopChartProvider>
        <TradingFormKeypad keypad={keypad} />
        {(platformEnv.isNativeIOS26Plus || platformEnv.isNativeAndroid) &&
        chartPosition === 'bottom' &&
        (tabBarHeight ?? 0) > 0 ? (
          <YStack
            testID="perp-ios26-tab-bar-background"
            position="absolute"
            right={0}
            bottom={0}
            left={0}
            h={tabBarHeight}
            bg="$bgApp"
            pointerEvents="none"
          />
        ) : null}
        {shouldShowBottomChart ? (
          <PerpMobileChartPanel
            bottomOffset={tabBarHeight ?? 0}
            onScrollInsetChange={setBottomChartScrollInset}
          />
        ) : null}
      </YStack>
    </View>
  );
}
