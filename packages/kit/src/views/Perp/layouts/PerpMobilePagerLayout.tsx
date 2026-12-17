import {
  type RefObject,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';
import { View, type ViewInstance } from 'react-native';
import { NativeScroller } from 'react-native-pager-view';

import {
  RefreshControl,
  Spinner,
  XStack,
  YStack,
  useIsSplitMainActive,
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

const noopLayout = () => {};

// The first screen above the info tabs. The pager collapses it natively as a
// page scrolls up, while the ticker above the pager stays in place.
const PerpMobilePagerHeader = memo(
  ({ viewportRef }: { viewportRef: RefObject<ViewInstance | null> }) => (
    <YStack bg="$bgApp">
      <PerpsCensusProfiler id="alerts">
        <PerpTips />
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
            <PerpTradingPanel isMobile />
          </PerpsCensusProfiler>
        </YStack>
      </XStack>
      <PerpsRecallBanner viewportRef={viewportRef} />
    </YStack>
  ),
);
PerpMobilePagerHeader.displayName = 'PerpMobilePagerHeader';

// One info tab: its own native scroller, so each tab keeps its own scroll
// position and pull-to-refresh while the shared header collapses above it.
const PerpMobilePagerPage = memo(
  ({
    tab,
    isActive,
    isMounted,
    refreshing,
    bottomInset,
    onRefresh,
    onViewTpslOrders,
  }: {
    tab: IPerpMobileInfoTab;
    isActive: boolean;
    isMounted: boolean;
    refreshing: boolean;
    bottomInset: number;
    onRefresh: () => void;
    onViewTpslOrders: () => void;
  }) => (
    <NativeScroller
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
  const tabBarHeight = useScrollContentTabBarOffset();
  const isSplitMainActive = useIsSplitMainActive();
  const [perpsCustomSettings] = usePerpsCustomSettingsAtom();
  const chartPosition = perpsCustomSettings.chartPosition ?? 'bottom';
  const shouldShowTopChart = chartPosition === 'top' && !isSplitMainActive;
  const shouldShowBottomChart =
    chartPosition === 'bottom' && !isSplitMainActive;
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
  }, [activeTab]);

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
      PERP_MOBILE_INFO_TABS.map((tab) => ({
        key: tab,
        name: tab,
        nativeOwnsScroll: true,
        children: (
          <PerpMobilePagerPage
            tab={tab}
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
      visitedTabs,
    ],
  );

  const renderHeader = useCallback(
    () => <PerpMobilePagerHeader viewportRef={viewportRef} />,
    [],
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
    <View ref={viewportRef} style={{ flex: 1 }}>
      <YStack flex={1} position="relative" bg="$bgApp">
        <PerpMobileTopChartProvider isEnabled={shouldShowTopChart}>
          {/* The pager takes the rest of the height; the ticker keeps its own. */}
          <YStack flexShrink={0}>
            <PerpsCensusProfiler id="ticker">
              <PerpMobileTopChartTicker onLayout={noopLayout} />
            </PerpsCensusProfiler>
          </YStack>
          {/* Clip the collapsing header to the pager, below the ticker. */}
          <View style={{ flex: 1, overflow: 'hidden' }}>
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
