import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import {
  type LayoutChangeEvent,
  ScrollView,
  type ScrollViewInstance,
} from 'react-native';

import {
  DebugRenderTracker,
  IconButton,
  RefreshControl,
  XStack,
  YStack,
  useIsSplitMainActive,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import {
  usePerpsAbstractionModeAtom,
  usePerpsActiveAccountAtom,
  usePerpsActiveAccountSummaryAtom,
  usePerpsCustomSettingsAtom,
  usePerpsSpotBalancesAtom,
  useSpotActiveOpenOrdersAtom,
  useSpotBalancesAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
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
  PERP_MOBILE_TAB_INDICATOR_HEIGHT,
  PerpMobileTabBarItem,
} from '../components/PerpMobileTabBarItem';
import {
  PerpMobileTopChartContent,
  PerpMobileTopChartProvider,
  PerpMobileTopChartTicker,
} from '../components/PerpMobileTopChartProvider';
import { PerpOrderBook } from '../components/PerpOrderBook';
import {
  type IPagerIndexDecimal,
  PerpPagerTabIndicator,
  usePerpPagerTabLayouts,
} from '../components/PerpPagerTabIndicator';
import { PerpsRecallBanner } from '../components/PerpsRecallBanner';
import { PerpTips } from '../components/PerpTips';
import { PerpTradingPanel } from '../components/TradingPanel/PerpTradingPanel';
import { usePerpMobileInfoPanel } from '../hooks/usePerpMobileInfoPanel';
import { usePerpsAccountScopedActiveTwapOrders } from '../hooks/usePerpsAccountScopedActiveTwapOrders';
import { usePerpsAccountScopedCacheAddress } from '../hooks/usePerpsAccountScopedCacheAddress';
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
  getMobileInfoPanelTab,
} from './perpMobileTabName';

import type { ISpotHoldingRawBalance } from '../components/OrderInfoPanel/utils';

export { ETabName };

const tabNameToTranslationKey: Record<
  ETabName,
  | ETranslations.perp_position_title
  | ETranslations.perp_open_orders_title
  | ETranslations.perp_holdings_tokens
  | ETranslations.Limit_open_order
  | ETranslations.Limit_order_history
> = {
  [ETabName.Positions]: ETranslations.perp_position_title,
  [ETabName.OpenOrders]: ETranslations.perp_open_orders_title,
  [ETabName.Balances]: ETranslations.perp_holdings_tokens,
  [ETabName.SwapProOpenOrders]: ETranslations.Limit_open_order,
  [ETabName.SwapOrderHistory]: ETranslations.Limit_order_history,
};

export const TabBarItem = memo(
  ({
    name,
    isFocused,
    onPress,
    tabCount,
    hidesIndicator,
    onLayout,
  }: {
    name: ETabName;
    isFocused: boolean;
    onPress: (name: ETabName) => void;
    tabCount?: string;
    hidesIndicator?: boolean;
    onLayout?: (event: LayoutChangeEvent) => void;
  }) => {
    const intl = useIntl();
    const tabTitle = intl.formatMessage({
      id: tabNameToTranslationKey[name],
    });
    const displayTitle = `${tabTitle}${tabCount ? ` ${tabCount}` : ''}`;

    return (
      <DebugRenderTracker
        position="bottom-center"
        name={`PerpMobileLayout_TabBarItem_${name}`}
      >
        <PerpMobileTabBarItem
          label={displayTitle}
          isFocused={isFocused}
          onPress={() => onPress(name)}
          hidesIndicator={hidesIndicator}
          onLayout={onLayout}
        />
      </DebugRenderTracker>
    );
  },
);

const MobileHoldingsTabBarItem = memo(
  ({
    isFocused,
    onPress,
    balances,
    hasPerpsUsdc,
    hidesIndicator,
    onLayout,
  }: {
    isFocused: boolean;
    onPress: (name: ETabName) => void;
    balances: ISpotHoldingRawBalance[];
    hasPerpsUsdc: boolean;
    hidesIndicator?: boolean;
    onLayout?: (event: LayoutChangeEvent) => void;
  }) => {
    const holdingsCount = useVisibleSpotHoldingsCount({
      balances,
      hasPerpsUsdc,
    });

    return (
      <TabBarItem
        name={ETabName.Balances}
        isFocused={isFocused}
        onPress={onPress}
        tabCount={holdingsCount > 0 ? `(${holdingsCount})` : ''}
        hidesIndicator={hidesIndicator}
        onLayout={onLayout}
      />
    );
  },
);

TabBarItem.displayName = 'TabBarItem';
MobileHoldingsTabBarItem.displayName = 'MobileHoldingsTabBarItem';

// Owns the account-scoped subscriptions behind the tab counts so account
// pushes re-render only the tab bar, not the whole first screen.
export const PerpMobileInfoTabBar = memo(
  ({
    activeTab,
    onTabChange,
    onViewTradesHistory,
    onTraceLayout,
    indexDecimal,
  }: {
    activeTab: IPerpMobileInfoTab;
    onTabChange: (tab: IPerpMobileInfoTab) => void;
    onViewTradesHistory: () => void;
    onTraceLayout?: (name: string, event: LayoutChangeEvent) => void;
    // The pager's swipe position; the underline follows it when given.
    indexDecimal?: IPagerIndexDecimal;
  }) => {
    const { layouts: tabLayouts, getOnLayout } = usePerpPagerTabLayouts(
      PERP_MOBILE_INFO_TABS.length,
    );
    const slidesIndicator = indexDecimal !== undefined;
    const handleTabPress = useCallback(
      (name: ETabName) => onTabChange(getMobileInfoPanelTab(name)),
      [onTabChange],
    );
    const [perpOpenOrdersState] = usePerpsActiveOpenOrdersAtom();
    const [spotOpenOrdersState] = useSpotActiveOpenOrdersAtom();
    const [positionsState] = usePerpsActivePositionAtom();
    const [{ balances, isLoaded: isSpotBalancesLoaded }] =
      useSpotBalancesAtom();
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
    const holdingsCount = useMemo(() => {
      const nonUsdcSpotCount = displayBalances.filter(
        (item) =>
          item.token !== undefined &&
          item.coin !== 'USDC' &&
          !new BigNumber(item.total).isZero(),
      ).length;
      const hasSpotUsdc = displayBalances.some(
        (item) => item.coin === 'USDC' && !new BigNumber(item.total).isZero(),
      );
      return nonUsdcSpotCount + (hasSpotUsdc || hasPerpsUsdc ? 1 : 0);
    }, [displayBalances, hasPerpsUsdc]);

    const positionsTabCount = useMemo(() => {
      if (positionsLength > 0) {
        return `(${positionsLength})`;
      }
      return '';
    }, [positionsLength]);

    const openOrdersTabCount = useMemo(() => {
      if (openOrdersLength > 0) {
        return `(${openOrdersLength})`;
      }
      return '';
    }, [openOrdersLength]);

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

    return (
      <XStack
        bg="$bgApp"
        borderBottomWidth="$px"
        borderBottomColor="$borderSubdued"
        justifyContent="space-between"
        alignItems="center"
        pr="$4"
        pl="$4"
        onLayout={(event) => onTraceLayout?.('positionsTabBar', event)}
      >
        <XStack gap="$5" position="relative">
          <TabBarItem
            name={ETabName.Positions}
            isFocused={activeTab === ETabName.Positions}
            onPress={handleTabPress}
            tabCount={positionsTabCount}
            hidesIndicator={slidesIndicator}
            onLayout={slidesIndicator ? getOnLayout(0) : undefined}
          />
          <TabBarItem
            name={ETabName.OpenOrders}
            isFocused={activeTab === ETabName.OpenOrders}
            onPress={handleTabPress}
            tabCount={openOrdersTabCount}
            hidesIndicator={slidesIndicator}
            onLayout={slidesIndicator ? getOnLayout(1) : undefined}
          />
          <MobileHoldingsTabBarItem
            isFocused={activeTab === ETabName.Balances}
            onPress={handleTabPress}
            balances={displayBalances}
            hasPerpsUsdc={hasPerpsUsdc}
            hidesIndicator={slidesIndicator}
            onLayout={slidesIndicator ? getOnLayout(2) : undefined}
          />
          {indexDecimal && tabLayouts ? (
            <PerpPagerTabIndicator
              indexDecimal={indexDecimal}
              layouts={tabLayouts}
              height={PERP_MOBILE_TAB_INDICATOR_HEIGHT}
            />
          ) : null}
        </XStack>
        <IconButton
          testID="perp-icon-btn"
          variant="tertiary"
          size="small"
          borderRadius="$full"
          icon="ClockTimeHistoryOutline"
          onPress={onViewTradesHistory}
        />
      </XStack>
    );
  },
);
PerpMobileInfoTabBar.displayName = 'PerpMobileInfoTabBar';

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
  onViewTpslOrders,
}: {
  tab: IPerpMobileInfoTab;
  isActive: boolean;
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
  // The panels keep local state (chase guards, page, size unit, loaded spot
  // metadata); once shown they stay mounted and hide with display instead.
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
                <PerpTradingPanel isMobile />
              </PerpsCensusProfiler>
            </YStack>
          </XStack>
          <PerpsRecallBanner viewportRef={scrollViewport} />
          <PerpsCensusProfiler id="tabBar">
            <PerpMobileInfoTabBar
              activeTab={activeTab}
              onTabChange={handleTabChange}
              onViewTradesHistory={handleViewTradesHistory}
              onTraceLayout={handleTraceLayout}
            />
          </PerpsCensusProfiler>
          <YStack
            flex={1}
            onLayout={(event) => handleTraceLayout('tabContent', event)}
          >
            {PERP_MOBILE_INFO_TABS.map((tab) =>
              visitedTabs.has(tab) ? (
                <YStack
                  key={tab}
                  display={activeTab === tab ? 'flex' : 'none'}
                  flex={1}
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
              ) : null,
            )}
          </YStack>
        </ScrollView>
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
  );
}
