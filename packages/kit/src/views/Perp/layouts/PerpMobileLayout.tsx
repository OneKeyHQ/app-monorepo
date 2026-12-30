import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import {
  type LayoutChangeEvent,
  ScrollView,
  type ScrollViewInstance,
} from 'react-native';

import {
  IconButton,
  RefreshControl,
  XStack,
  YStack,
  useInPagePane,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { type ITradingTabsProps } from '@onekeyhq/kit/src/components/MobileTradingTabBar';
import { tabNameToTranslationKey } from '@onekeyhq/kit/src/components/tradingTabNames';
import { TradingTabs } from '@onekeyhq/kit/src/components/TradingTabs';
import {
  usePerpsAbstractionModeAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountSummaryAtom,
  usePerpsCustomSettingsAtom,
  usePerpsSpotBalancesAtom,
  useSpotActiveOpenOrdersAtom,
  useSpotBalancesAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { recordPerpsCensus } from '@onekeyhq/shared/src/performance/perpsPerfCensus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { isSpotInstrument } from '@onekeyhq/shared/src/utils/perpsUtils';

import {
  usePerpsActiveOpenOrdersAtom,
  usePerpsActivePositionAtom,
} from '../../../states/jotai/contexts/hyperliquid/atoms';
import { PerpOpenOrdersList } from '../components/OrderInfoPanel/List/PerpOpenOrdersList';
import { PerpPositionsList } from '../components/OrderInfoPanel/List/PerpPositionsList';
import { SpotBalanceList } from '../components/OrderInfoPanel/List/SpotBalanceList';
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
import { PerpsRecallBanner } from '../components/PerpsRecallBanner';
import { PerpTips } from '../components/PerpTips';
import { TradingFormKeypad } from '../components/TradingPanel/inputs/TradingFormKeypad';
import { createTradingKeypad } from '../components/TradingPanel/inputs/tradingKeypad';
import { PerpTradingPanel } from '../components/TradingPanel/PerpTradingPanel';
import { usePerpMobileInfoPanel } from '../hooks/usePerpMobileInfoPanel';
import { usePerpsAccountScopedActiveTwapOrders } from '../hooks/usePerpsAccountScopedActiveTwapOrders';
import { usePerpsAccountScopedCacheAddress } from '../hooks/usePerpsAccountScopedCacheAddress';
import { usePerpsResumeSnapshot } from '../hooks/usePerpsResumeSnapshot';
import { useVisibleSpotHoldingsCount } from '../hooks/useVisibleSpotHoldingsCount';
import { useVisitedTabs } from '../hooks/useVisitedTabs';
import { isHyperLiquidUnifiedAccountMode } from '../utils';
import { getPerpsAccountScopedListData } from '../utils/accountScopedData';
import {
  type IPerpsMobileLayoutTraceRect,
  getPerpsMobileLayoutTraceRect,
  isPerpsMobileLayoutTraceRectChanged,
  tracePerpsMobileLayout,
} from '../utils/mobileLayoutTrace';
import { PerpsCensusProfiler } from '../utils/PerpsCensusProfiler';

import {
  ETabName,
  type IPerpMobileInfoTab,
  PERP_MOBILE_INFO_TABS,
} from './perpMobileTabName';

export { ETabName, tabNameToTranslationKey };
// Titles of the three info tabs with their counts, e.g. "Positions (3)".
// The account-scoped subscriptions live here so only the component that
// calls this re-renders on account pushes.
export function usePerpMobileInfoTabTitles(
  activeTab?: IPerpMobileInfoTab,
): Record<IPerpMobileInfoTab, string> {
  const intl = useIntl();
  const [perpOpenOrdersState] = usePerpsActiveOpenOrdersAtom();
  const [spotOpenOrdersState] = useSpotActiveOpenOrdersAtom();
  const [livePositions] = usePerpsActivePositionAtom();
  const positionsState = usePerpsResumeSnapshot() ?? livePositions;
  const [{ balances, isLoaded: isSpotBalancesLoaded }] = useSpotBalancesAtom();
  const [cachedSpotBalances] = usePerpsSpotBalancesAtom();
  const [accountSummary] = usePerpsActiveAccountSummaryAtom();
  const [currentUser] = usePerpsActiveAccountAtom();
  const accountScopedAddress = usePerpsAccountScopedCacheAddress();
  const { twapOrders } =
    usePerpsAccountScopedActiveTwapOrders(accountScopedAddress);
  const [abstractionMode] = usePerpsAbstractionModeAtom();
  const isUnifiedAccountMode = isHyperLiquidUnifiedAccountMode(
    abstractionMode,
    currentUser?.accountAddress,
  );
  const currentUserAddress = accountScopedAddress;
  const positionsLength = getPerpsAccountScopedListData({
    activeAccountAddress: currentUserAddress,
    dataAccountAddress: positionsState.accountAddress,
    data: positionsState.activePositions,
  }).length;
  const openOrdersLength =
    getPerpsAccountScopedListData({
      activeAccountAddress: currentUserAddress,
      dataAccountAddress: perpOpenOrdersState.accountAddress,
      data: perpOpenOrdersState.openOrders.filter(
        (order) => !isSpotInstrument(order.coin),
      ),
    }).length +
    getPerpsAccountScopedListData({
      activeAccountAddress: currentUserAddress,
      dataAccountAddress: spotOpenOrdersState.accountAddress,
      data: spotOpenOrdersState.openOrders,
    }).length +
    twapOrders.length;
  const shouldUseCachedSpotBalances =
    !isSpotBalancesLoaded &&
    Boolean(currentUserAddress) &&
    cachedSpotBalances?.accountAddress?.toLowerCase() ===
      currentUserAddress?.toLowerCase();
  const displayBalances = shouldUseCachedSpotBalances
    ? (cachedSpotBalances?.balances ?? balances)
    : balances;

  const hasPerpsUsdc =
    !isUnifiedAccountMode &&
    !!accountSummary?.totalRawUsd &&
    new BigNumber(accountSummary.totalRawUsd).gt(0);
  const holdingsCount = useVisibleSpotHoldingsCount({
    balances: displayBalances,
    hasPerpsUsdc,
  });

  useEffect(() => {
    tracePerpsMobileLayout('perpTab.counts.state', {
      activeTab,
      openOrdersLength,
      positionsLength,
      holdingsCount,
      isUnifiedAccountMode,
      hasPerpsAccountSummary: Boolean(accountSummary),
      spotBalancesLength: balances.length,
    });
  }, [
    accountSummary,
    activeTab,
    balances.length,
    holdingsCount,
    isUnifiedAccountMode,
    openOrdersLength,
    positionsLength,
  ]);

  return useMemo(() => {
    const title = (name: IPerpMobileInfoTab, count: number) => {
      const label = intl.formatMessage({ id: tabNameToTranslationKey[name] });
      return count > 0 ? `${label} (${count})` : label;
    };
    return {
      [ETabName.Positions]: title(ETabName.Positions, positionsLength),
      [ETabName.OpenOrders]: title(ETabName.OpenOrders, openOrdersLength),
      [ETabName.Balances]: title(ETabName.Balances, holdingsCount),
    };
  }, [holdingsCount, intl, openOrdersLength, positionsLength]);
}

const PerpMobileInfoTabs = memo(
  ({
    activeTab,
    autoHeight,
    children,
    onTabChange,
    onViewTradesHistory,
    onTraceLayout,
  }: {
    activeTab: IPerpMobileInfoTab;
    autoHeight: ITradingTabsProps<IPerpMobileInfoTab>['autoHeight'];
    children: ITradingTabsProps<IPerpMobileInfoTab>['children'];
    onTabChange: (tab: IPerpMobileInfoTab) => void;
    onViewTradesHistory: () => void;
    onTraceLayout: (name: string, event: LayoutChangeEvent) => void;
  }) => {
    const titles = usePerpMobileInfoTabTitles(activeTab);
    const getLabel = useCallback(
      (tab: IPerpMobileInfoTab) => titles[tab],
      [titles],
    );
    return (
      <YStack
        flexGrow={1}
        onLayout={(event) => onTraceLayout('tabContent', event)}
      >
        <TradingTabs
          keepPagesMounted
          tabs={PERP_MOBILE_INFO_TABS}
          getLabel={getLabel}
          activeTab={activeTab}
          autoHeight={autoHeight}
          onTabChange={onTabChange}
          inset="$4"
          trailing={
            <IconButton
              testID="perp-icon-btn"
              variant="tertiary"
              size="small"
              borderRadius="$full"
              icon="ClockTimeHistoryOutline"
              onPress={onViewTradesHistory}
            />
          }
        >
          {children}
        </TradingTabs>
      </YStack>
    );
  },
);
PerpMobileInfoTabs.displayName = 'PerpMobileInfoTabs';
const PANEL_TRACE_NAMES: Record<IPerpMobileInfoTab, string> = {
  [ETabName.Positions]: 'positionsPanel',
  [ETabName.OpenOrders]: 'openOrdersPanel',
  [ETabName.Balances]: 'balancesPanel',
};

// One info panel's list, laid out inline: the enclosing scroller owns the
// vertical scroll in both the scroll and the pager layouts.
export function PerpMobileInfoPanelBody({
  tab,
  isActive,
  keepMounted,
  onViewTpslOrders,
}: {
  tab: IPerpMobileInfoTab;
  isActive: boolean;
  keepMounted?: boolean;
  onViewTpslOrders: () => void;
}) {
  if (tab === ETabName.Positions) {
    return (
      <PerpsCensusProfiler id="positions">
        <PerpPositionsList
          handleViewTpslOrders={onViewTpslOrders}
          isMobile
          disableListScroll
        />
      </PerpsCensusProfiler>
    );
  }
  if (tab === ETabName.OpenOrders) {
    return (
      <PerpsCensusProfiler id="openOrders">
        <PerpOpenOrdersList
          isMobile
          isPanelActive={isActive}
          keepMounted={keepMounted}
          disableListScroll
        />
      </PerpsCensusProfiler>
    );
  }
  return (
    <PerpsCensusProfiler id="balances">
      <SpotBalanceList isMobile disableListScroll />
    </PerpsCensusProfiler>
  );
}

export function PerpMobileLayout() {
  recordPerpsCensus('main.render.layoutBody');
  const scrollViewport = useRef<ScrollViewInstance>(null);
  const [keypad] = useState(() =>
    platformEnv.isNative ? createTradingKeypad(scrollViewport) : undefined,
  );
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
    pagerProps,
    refreshing,
    handleTabChange,
    handleViewTpslOrders,
    handleViewTradesHistory,
    handleRefresh,
  } = usePerpMobileInfoPanel(
    shouldShowBottomChart ? bottomChartScrollInset : 0,
  );
  // The panels keep local state (chase guards, page, size unit, loaded spot
  // metadata); once shown they stay mounted across tab changes.
  const visitedTabs = useVisitedTabs(activeTab);
  const layoutRectsRef = useRef<
    Record<string, IPerpsMobileLayoutTraceRect | undefined>
  >({});
  const contentHeightRef = useRef<number | undefined>(undefined);

  const handleTraceLayout = useCallback(
    (name: string, event: LayoutChangeEvent) => {
      const rect = getPerpsMobileLayoutTraceRect(event);
      if (
        isPerpsMobileLayoutTraceRectChanged(layoutRectsRef.current[name], rect)
      ) {
        tracePerpsMobileLayout(`perpTab.${name}.layout`, {
          rect,
          activeTab,
        });
        layoutRectsRef.current[name] = rect;
      }
    },
    [activeTab],
  );

  const handleContentSizeChange = useCallback(
    (_width: number, height: number) => {
      const roundedHeight = Math.round(height * 100) / 100;
      const prevHeight = contentHeightRef.current;
      if (
        prevHeight === undefined ||
        Math.abs(prevHeight - roundedHeight) > 0.5
      ) {
        tracePerpsMobileLayout('perpTab.scrollContent.height', {
          height: roundedHeight,
          prevHeight,
          delta:
            prevHeight === undefined ? undefined : roundedHeight - prevHeight,
          activeTab,
          tabBarHeight,
        });
        contentHeightRef.current = roundedHeight;
      }
    },
    [activeTab, tabBarHeight],
  );

  const handleScrollViewportLayout = useCallback(
    (event: LayoutChangeEvent) => {
      handleTraceLayout('scrollViewport', event);
    },
    [handleTraceLayout],
  );

  const handleTickerLayout = useCallback(
    (event: LayoutChangeEvent) => {
      handleTraceLayout('tickerBar', event);
    },
    [handleTraceLayout],
  );

  return (
    <YStack flex={1} position="relative" bg="$bgApp">
      <PerpMobileTopChartProvider isEnabled={shouldShowTopChart}>
        <ScrollView
          ref={scrollViewport}
          {...keypad?.scrollProps}
          style={{ flex: 1, backgroundColor: '$bgApp' }}
          contentContainerStyle={{
            flexGrow: 1,
            // The floating chart bar overlays the scroll viewport bottom.
            paddingBottom:
              (tabBarHeight ?? 0) +
              (shouldShowBottomChart ? bottomChartScrollInset : 0),
          }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          stickyHeaderIndices={[1]}
          onLayout={handleScrollViewportLayout}
          onContentSizeChange={handleContentSizeChange}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
          }
        >
          <YStack onLayout={(event) => handleTraceLayout('alerts', event)}>
            <PerpsCensusProfiler id="alerts">
              <PerpTips />
              <PerpMobileNetworkAlert />
            </PerpsCensusProfiler>
          </YStack>

          <PerpsCensusProfiler id="ticker">
            <PerpMobileTopChartTicker onLayout={handleTickerLayout} />
          </PerpsCensusProfiler>
          <PerpsCensusProfiler id="topChart">
            <PerpMobileTopChartContent />
          </PerpsCensusProfiler>
          <XStack
            gap="$3.5"
            px="$4"
            pb="$4"
            onLayout={(event) => handleTraceLayout('firstScreenGrid', event)}
          >
            {/* flexBasis 0: Tamagui web expands flex={n} with flexBasis auto, letting columns collapse */}
            <YStack
              flex={38}
              flexBasis={0}
              minWidth={0}
              onLayout={(event) => handleTraceLayout('orderBookColumn', event)}
            >
              <PerpsCensusProfiler id="orderBook">
                <PerpOrderBook />
              </PerpsCensusProfiler>
            </YStack>
            <YStack
              flex={62}
              flexBasis={0}
              minWidth={0}
              onLayout={(event) =>
                handleTraceLayout('tradingPanelColumn', event)
              }
            >
              <PerpsCensusProfiler id="tradingPanel">
                <PerpTradingPanel isMobile keypad={keypad} />
              </PerpsCensusProfiler>
            </YStack>
          </XStack>
          <PerpsRecallBanner viewportRef={scrollViewport} />
          <PerpsCensusProfiler id="tabBar">
            <PerpMobileInfoTabs
              activeTab={activeTab}
              autoHeight={pagerProps}
              onTabChange={handleTabChange}
              onViewTradesHistory={handleViewTradesHistory}
              onTraceLayout={handleTraceLayout}
            >
              {(tab, visible) =>
                visible || visitedTabs.has(tab) ? (
                  <YStack
                    onLayout={(event) =>
                      handleTraceLayout(PANEL_TRACE_NAMES[tab], event)
                    }
                  >
                    <PerpMobileInfoPanelBody
                      tab={tab}
                      isActive={activeTab === tab}
                      onViewTpslOrders={handleViewTpslOrders}
                    />
                  </YStack>
                ) : null
              }
            </PerpMobileInfoTabs>
          </PerpsCensusProfiler>
        </ScrollView>
      </PerpMobileTopChartProvider>
      {keypad ? <TradingFormKeypad keypad={keypad} /> : null}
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
  );
}
