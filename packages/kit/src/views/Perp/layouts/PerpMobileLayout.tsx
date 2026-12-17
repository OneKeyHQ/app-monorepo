import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import {
  type LayoutChangeEvent,
  ScrollView,
  type ScrollViewInstance,
} from 'react-native';

import type { IModalNavigationProp } from '@onekeyhq/components';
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
  usePerpsPendingInfoPanelTabAtom,
  usePerpsSpotBalancesAtom,
  useSpotActiveOpenOrdersAtom,
  useSpotBalancesAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { recordPerpsCensus } from '@onekeyhq/shared/src/performance/perpsPerfCensus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalPerpParamList } from '@onekeyhq/shared/src/routes/perp';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import { isSpotInstrument } from '@onekeyhq/shared/src/utils/perpsUtils';

import useAppNavigation from '../../../hooks/useAppNavigation';
import { useHyperliquidActions } from '../../../states/jotai/contexts/hyperliquid';
import {
  usePerpsActiveOpenOrdersAtom,
  usePerpsActivePositionAtom,
  useTradeRouteViewStateAtom,
} from '../../../states/jotai/contexts/hyperliquid/atoms';
import { PerpOpenOrdersList } from '../components/OrderInfoPanel/List/PerpOpenOrdersList';
import { PerpPositionsList } from '../components/OrderInfoPanel/List/PerpPositionsList';
import { SpotBalanceList } from '../components/OrderInfoPanel/List/SpotBalanceList';
import {
  PERP_MOBILE_CHART_BAR_SCROLL_INSET,
  PerpMobileChartPanel,
} from '../components/PerpMobileChartPanel';
import { PerpMobileNetworkAlert } from '../components/PerpMobileNetworkAlert';
import { PerpMobileTabBarItem } from '../components/PerpMobileTabBarItem';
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

import type { ISpotHoldingRawBalance } from '../components/OrderInfoPanel/utils';

export enum ETabName {
  Positions = 'Positions',
  OpenOrders = 'OpenOrders',
  Balances = 'Balances',
  SwapProOpenOrders = 'SwapProOpenOrders',
  SwapOrderHistory = 'SwapOrderHistory',
}

function getMobileInfoPanelTab(tab: string): ETabName {
  if (tab === 'Balances') return ETabName.Balances;
  if (tab === 'OpenOrders') return ETabName.OpenOrders;
  return ETabName.Positions;
}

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
  }: {
    name: ETabName;
    isFocused: boolean;
    onPress: (name: ETabName) => void;
    tabCount?: string;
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
  }: {
    isFocused: boolean;
    onPress: (name: ETabName) => void;
    balances: ISpotHoldingRawBalance[];
    hasPerpsUsdc: boolean;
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
      />
    );
  },
);

TabBarItem.displayName = 'TabBarItem';
MobileHoldingsTabBarItem.displayName = 'MobileHoldingsTabBarItem';

// Owns the account-scoped subscriptions behind the tab counts so account
// pushes re-render only the tab bar, not the whole first screen.
const PerpMobileInfoTabBar = memo(
  ({
    activeTab,
    onTabChange,
    onViewTradesHistory,
    onTraceLayout,
  }: {
    activeTab: ETabName;
    onTabChange: (tab: ETabName) => void;
    onViewTradesHistory: () => void;
    onTraceLayout: (name: string, event: LayoutChangeEvent) => void;
  }) => {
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
        onLayout={(event) => onTraceLayout('positionsTabBar', event)}
      >
        <XStack gap="$5">
          <TabBarItem
            name={ETabName.Positions}
            isFocused={activeTab === ETabName.Positions}
            onPress={onTabChange}
            tabCount={positionsTabCount}
          />
          <TabBarItem
            name={ETabName.OpenOrders}
            isFocused={activeTab === ETabName.OpenOrders}
            onPress={onTabChange}
            tabCount={openOrdersTabCount}
          />
          <MobileHoldingsTabBarItem
            isFocused={activeTab === ETabName.Balances}
            onPress={onTabChange}
            balances={displayBalances}
            hasPerpsUsdc={hasPerpsUsdc}
          />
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

export function PerpMobileLayout() {
  recordPerpsCensus('main.render.layoutBody');
  const scrollViewport = useRef<ScrollViewInstance>(null);
  const [keypad] = useState(() =>
    platformEnv.isNative ? createTradingKeypad(scrollViewport) : undefined,
  );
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
  const [tradeRouteViewState] = useTradeRouteViewStateAtom();
  const [pendingInfoPanelTab, setPendingInfoPanelTab] =
    usePerpsPendingInfoPanelTabAtom();
  const [activeTab, setActiveTab] = useState<ETabName>(
    getMobileInfoPanelTab(tradeRouteViewState.infoPanelTab),
  );
  const [refreshing, setRefreshing] = useState(false);
  // The panels keep local state (chase guards, page, size unit, loaded spot
  // metadata); once shown they stay mounted and hide with display instead.
  const visitedTabs = useVisitedTabs(activeTab);
  const layoutRectsRef = useRef<
    Record<string, IPerpsMobileLayoutTraceRect | undefined>
  >({});
  const contentHeightRef = useRef<number | undefined>(undefined);

  const navigation =
    useAppNavigation<IModalNavigationProp<IModalPerpParamList>>();
  const actions = useHyperliquidActions();

  useEffect(() => {
    setActiveTab(getMobileInfoPanelTab(tradeRouteViewState.infoPanelTab));
  }, [tradeRouteViewState.infoPanelTab]);

  useEffect(() => {
    if (!pendingInfoPanelTab) {
      return;
    }
    setActiveTab(
      pendingInfoPanelTab === 'Balances'
        ? ETabName.Balances
        : ETabName.Positions,
    );
    actions.current.setTradeRouteViewState({
      infoPanelTab: pendingInfoPanelTab,
    });
    void setPendingInfoPanelTab(undefined);
  }, [actions, pendingInfoPanelTab, setPendingInfoPanelTab]);

  useEffect(() => {
    const handler = (payload: { tab: 'Positions' | 'Balances' }) => {
      setActiveTab(
        payload.tab === 'Balances' ? ETabName.Balances : ETabName.Positions,
      );
      actions.current.setTradeRouteViewState({ infoPanelTab: payload.tab });
    };
    appEventBus.on(EAppEventBusNames.PerpSwitchInfoPanelTab, handler);
    return () => {
      appEventBus.off(EAppEventBusNames.PerpSwitchInfoPanelTab, handler);
    };
  }, [actions]);

  const handleTabChange = useCallback(
    (tab: ETabName) => {
      setActiveTab(tab);
      actions.current.setTradeRouteViewState({ infoPanelTab: tab });
    },
    [actions],
  );

  const handleViewTpslOrders = useCallback(() => {
    handleTabChange(ETabName.OpenOrders);
  }, [handleTabChange]);

  const handleViewTradesHistory = useCallback(() => {
    navigation.pushModal(EModalRoutes.PerpModal, {
      screen: EModalPerpRoutes.PerpTradersHistoryList,
    });
  }, [navigation]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await actions.current.refreshAllPerpsData();
      await actions.current.loadTwapData();
    } finally {
      setRefreshing(false);
    }
  }, [actions]);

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
            {visitedTabs.has(ETabName.Positions) ? (
              <YStack
                display={activeTab === ETabName.Positions ? 'flex' : 'none'}
                flex={1}
                onLayout={(event) => handleTraceLayout('positionsPanel', event)}
              >
                <PerpsCensusProfiler id="positions">
                  <PerpPositionsList
                    handleViewTpslOrders={handleViewTpslOrders}
                    isMobile
                    disableListScroll
                  />
                </PerpsCensusProfiler>
              </YStack>
            ) : null}
            {visitedTabs.has(ETabName.OpenOrders) ? (
              <YStack
                display={activeTab === ETabName.OpenOrders ? 'flex' : 'none'}
                flex={1}
                onLayout={(event) =>
                  handleTraceLayout('openOrdersPanel', event)
                }
              >
                <PerpsCensusProfiler id="openOrders">
                  <PerpOpenOrdersList
                    isMobile
                    isPanelActive={activeTab === ETabName.OpenOrders}
                    disableListScroll
                  />
                </PerpsCensusProfiler>
              </YStack>
            ) : null}
            {visitedTabs.has(ETabName.Balances) ? (
              <YStack
                display={activeTab === ETabName.Balances ? 'flex' : 'none'}
                flex={1}
                onLayout={(event) => handleTraceLayout('balancesPanel', event)}
              >
                <PerpsCensusProfiler id="balances">
                  <SpotBalanceList isMobile disableListScroll />
                </PerpsCensusProfiler>
              </YStack>
            ) : null}
          </YStack>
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
