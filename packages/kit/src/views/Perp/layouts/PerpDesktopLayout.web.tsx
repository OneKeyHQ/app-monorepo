import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CSSProperties } from 'react';

import { Allotment } from 'allotment';
import 'allotment/dist/style.css';
import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import {
  IconButton,
  Stack,
  XStack,
  YStack,
  useMedia,
  useTheme,
} from '@onekeyhq/components';
import { TradingViewNativeEdgeControlContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/multiChart/TradingViewNativeMultiChartPanelContext';
import { usePerpsLayoutStateAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { PERP_LAYOUT_CONFIG } from '@onekeyhq/shared/types/hyperliquid/perp.constants';

import { FavoritesBar } from '../components/FavoritesBar/FavoritesBar.web';
import {
  PerpDesktopOrderBookPanel,
  PerpMarketWorkspacePanel,
} from '../components/MarketDetail/PerpMarketWorkspacePanel';
import { PerpOrderInfoPanel } from '../components/OrderInfoPanel/PerpOrderInfoPanel';
import { PerpNetworkAlert } from '../components/PerpNetworkAlert';
import { PerpsRecallBanner } from '../components/PerpsRecallBanner';
import { PerpTips } from '../components/PerpTips';
import { PerpTickerBarDesktop } from '../components/TickerBar/PerpTickerBarDesktop';
import { PerpTokenSelectorSidebar } from '../components/TokenSelector/PerpTokenSelector';
import {
  PerpAccountDebugInfo,
  PerpAccountPanel,
  PerpAccountPanelTitle,
} from '../components/TradingPanel/panels/PerpAccountPanel';
import { PerpTradingPanel } from '../components/TradingPanel/PerpTradingPanel';
import { PerpTestIDs } from '../testIDs';

import {
  PERP_DESKTOP_CHART_MIN_HEIGHT,
  PERP_DESKTOP_INFO_MIN_HEIGHT,
  PERP_DESKTOP_MARKET_SIDEBAR_WIDTH,
  getPerpDesktopChartSplitSizes,
  getResponsivePerpDesktopLayout,
} from './perpLayoutUtils';

import type { AllotmentHandle } from 'allotment';

function PerpDesktopLayout() {
  const intl = useIntl();
  const { gtXl, gt2xl } = useMedia();
  const theme = useTheme();
  const { width: viewportWidth, height: viewportHeight } =
    useWindowDimensions();
  const [layoutState, setLayoutState] = usePerpsLayoutStateAtom();
  const [desktopSplitCursor, setDesktopSplitCursor] = useState<
    'row-resize' | undefined
  >();
  const chartSplitRef = useRef<AllotmentHandle>(null);
  const scrollContainerRef = useRef<HTMLElement>(null);
  // Stands on the right edge of the charts, which draw around it.
  const orderBookToggleRef = useRef<HTMLElement>(null);

  const layout = useMemo(
    () => getResponsivePerpDesktopLayout(viewportWidth, viewportHeight),
    [viewportHeight, viewportWidth],
  );

  // Reset chartExpanded on mount to stay in sync with iframe state
  useEffect(() => {
    setLayoutState((prev) =>
      prev.chartExpanded ? { ...prev, chartExpanded: false } : prev,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chartExpanded = layoutState.chartExpanded ?? false;
  const supportsTickerSidebar = gt2xl && !chartExpanded;
  const sidebarCollapsed = layoutState.marketSidebarCollapsed ?? false;
  const toggleTickerSidebar = useCallback(() => {
    setLayoutState((prev) => ({
      ...prev,
      marketSidebarCollapsed: !prev.marketSidebarCollapsed,
    }));
  }, [setLayoutState]);
  const showOrderBook =
    gtXl && !chartExpanded && (layoutState.orderBook?.visible ?? true);
  const chartSplitSizes = useMemo(
    () =>
      getPerpDesktopChartSplitSizes({
        marketContentHeight: layout.marketContentHeight,
        bottomPanelHeight: layout.bottomPanelHeight,
        savedChartHeight: layoutState.chartHeight,
      }),
    [
      layout.bottomPanelHeight,
      layout.marketContentHeight,
      layoutState.chartHeight,
    ],
  );
  const splitThemeStyle = useMemo(
    () =>
      ({
        '--separator-border': theme.borderStrong.val,
        '--focus-border': theme.borderActive.val,
      }) as CSSProperties,
    [theme.borderActive.val, theme.borderStrong.val],
  );
  const leftContentHeight =
    layout.marketContentHeight + layout.bottomPanelHeight;
  const toggleOrderBook = useCallback(() => {
    setLayoutState((prev) => ({
      ...prev,
      orderBook: { visible: !(prev.orderBook?.visible ?? true) },
    }));
  }, [setLayoutState]);
  const handleTradingViewTouchScroll = useCallback((deltaY: number) => {
    scrollContainerRef.current?.scrollBy({ top: deltaY });
  }, []);
  const handleVerticalSplitDragStart = useCallback(() => {
    setDesktopSplitCursor('row-resize');
  }, []);
  const handleChartSplitDragEnd = useCallback(
    (sizes: number[]) => {
      setDesktopSplitCursor(undefined);
      const nextChartHeight = Math.round(sizes[0] ?? 0);
      if (!Number.isFinite(nextChartHeight) || nextChartHeight <= 0) {
        return;
      }
      setLayoutState((prev) =>
        prev.chartHeight === nextChartHeight
          ? prev
          : { ...prev, chartHeight: nextChartHeight },
      );
    },
    [setLayoutState],
  );
  const handleChartSplitReset = useCallback(() => {
    chartSplitRef.current?.resize([
      layout.marketContentHeight,
      layout.bottomPanelHeight,
    ]);
    setLayoutState((prev) => {
      if (prev.chartHeight === undefined) {
        return prev;
      }
      const { chartHeight: _chartHeight, ...rest } = prev;
      return rest;
    });
  }, [layout.bottomPanelHeight, layout.marketContentHeight, setLayoutState]);
  // Allotment only honors defaultSizes on first mount; re-apply persisted
  // heights after async atom hydration and on responsive layout changes.
  useLayoutEffect(() => {
    chartSplitRef.current?.resize(chartSplitSizes);
  }, [chartSplitSizes]);

  const tradingPanel = useMemo(() => {
    return (
      <YStack minHeight={layout.marketContentHeight} flexShrink={0} pb="$4">
        <PerpTradingPanel />
        <PerpsRecallBanner compact />
      </YStack>
    );
  }, [layout.marketContentHeight]);

  const accountPanel = useMemo(() => {
    return (
      <YStack alignSelf="stretch">
        <YStack>
          <XStack alignItems="center">
            <XStack py="$3" px="$4">
              <PerpAccountPanelTitle />
            </XStack>
          </XStack>
          <YStack pb="$4">
            <PerpAccountPanel />
            <PerpAccountDebugInfo />
          </YStack>
        </YStack>
      </YStack>
    );
  }, []);

  const expandSidebarLabel = intl.formatMessage({
    id: ETranslations.shortcut_show_sidebar,
  });
  const marketPanel = (
    <XStack h="100%" overflow="hidden">
      {supportsTickerSidebar ? (
        <YStack
          display={sidebarCollapsed ? 'none' : 'flex'}
          width={PERP_DESKTOP_MARKET_SIDEBAR_WIDTH}
          flexShrink={0}
          borderRightWidth="$px"
          borderRightColor="$borderSubdued"
          overflow="hidden"
        >
          <PerpTokenSelectorSidebar
            collapsed={sidebarCollapsed}
            onCollapse={toggleTickerSidebar}
          />
        </YStack>
      ) : null}
      <YStack flex={1} minWidth={0} position="relative">
        <PerpMarketWorkspacePanel
          headerLeading={
            supportsTickerSidebar && sidebarCollapsed ? (
              <IconButton
                testID={PerpTestIDs.ExpandMarketSidebar}
                icon="SidebarRightArrowCustom"
                size="small"
                variant="tertiary"
                alignSelf="center"
                title={expandSidebarLabel}
                tooltipProps={{ triggerAsChild: 'except-style' }}
                accessibilityLabel={expandSidebarLabel}
                onPress={toggleTickerSidebar}
              />
            ) : undefined
          }
          onTouchScroll={handleTradingViewTouchScroll}
        />

        {desktopSplitCursor ? (
          <Stack
            testID={PerpTestIDs.DesktopChartDragShield}
            position="absolute"
            top={0}
            right={0}
            bottom={0}
            left={0}
            zIndex={30}
            cursor={desktopSplitCursor}
          />
        ) : null}

        <Stack
          ref={orderBookToggleRef as any}
          display={gtXl && !chartExpanded ? 'flex' : 'none'}
          position="absolute"
          top="50%"
          right={showOrderBook ? -4 : 3.5}
          zIndex={2}
          marginTop={-2}
        >
          <IconButton
            testID="perp-icon-btn"
            icon={
              showOrderBook ? 'ChevronRightSmallSolid' : 'ChevronLeftSmallSolid'
            }
            size="small"
            variant="tertiary"
            bg="$bg"
            borderWidth="$px"
            borderColor="$borderSubdued"
            borderRadius="$1"
            p="$0"
            h={30}
            w={16}
            cursor="default"
            hoverStyle={{
              borderColor: '$border',
            }}
            pressStyle={{
              borderColor: '$border',
            }}
            onPress={toggleOrderBook}
          />
        </Stack>
      </YStack>

      {showOrderBook ? (
        <YStack
          borderLeftWidth="$px"
          borderLeftColor="$borderSubdued"
          w={
            supportsTickerSidebar
              ? PERP_DESKTOP_MARKET_SIDEBAR_WIDTH
              : layout.widths.orderBook
          }
          h="100%"
          overflow="hidden"
        >
          <PerpDesktopOrderBookPanel
            initialOrderBookHeight={
              chartSplitSizes[0] - layout.panelHeaderHeight
            }
          />
        </YStack>
      ) : null}
    </XStack>
  );

  const orderInfoPanel = (
    <XStack
      testID={PerpTestIDs.DesktopChartBoundary}
      position="relative"
      h="100%"
      alignItems="stretch"
      style={{
        borderTopColor: theme.borderSubdued.val,
        borderTopStyle: 'solid',
        borderTopWidth: 1,
      }}
    >
      <YStack flex={1}>
        <PerpOrderInfoPanel isVisible={!chartExpanded} />
      </YStack>
    </XStack>
  );

  return (
    <Stack
      ref={scrollContainerRef as any}
      testID={PerpTestIDs.DesktopSplitRoot}
      flex={1}
      style={{
        ...splitThemeStyle,
        overflowY: chartExpanded ? 'hidden' : 'auto',
      }}
    >
      <YStack flex={chartExpanded ? 1 : undefined}>
        <PerpTips />
        <PerpNetworkAlert />
        {chartExpanded ? null : <FavoritesBar />}

        <YStack flex={chartExpanded ? 1 : undefined}>
          <PerpTickerBarDesktop />

          <Stack
            flex={chartExpanded ? 1 : undefined}
            minHeight={chartExpanded ? undefined : leftContentHeight}
            overflow="hidden"
          >
            <XStack flex={1} overflow="hidden">
              <YStack
                flex={1}
                minWidth={PERP_LAYOUT_CONFIG.main.marketMinWidth}
                h={chartExpanded ? undefined : leftContentHeight}
                overflow="hidden"
              >
                <Allotment
                  ref={chartSplitRef}
                  id={PerpTestIDs.DesktopChartSplit}
                  vertical
                  separator={false}
                  defaultSizes={chartSplitSizes}
                  onDragStart={handleVerticalSplitDragStart}
                  onDragEnd={handleChartSplitDragEnd}
                  onReset={handleChartSplitReset}
                >
                  <Allotment.Pane
                    minSize={PERP_DESKTOP_CHART_MIN_HEIGHT}
                    preferredSize={layout.marketContentHeight}
                  >
                    <TradingViewNativeEdgeControlContext.Provider
                      value={orderBookToggleRef}
                    >
                      {marketPanel}
                    </TradingViewNativeEdgeControlContext.Provider>
                  </Allotment.Pane>
                  <Allotment.Pane
                    minSize={PERP_DESKTOP_INFO_MIN_HEIGHT}
                    visible={!chartExpanded}
                  >
                    {orderInfoPanel}
                  </Allotment.Pane>
                </Allotment>
              </YStack>

              <YStack
                display={chartExpanded ? 'none' : 'flex'}
                w={layout.widths.trading}
                minWidth={PERP_LAYOUT_CONFIG.main.tradingMinWidth}
                maxWidth={PERP_LAYOUT_CONFIG.main.tradingMaxWidth}
                borderLeftWidth="$px"
                borderLeftColor="$borderSubdued"
                overflow="hidden"
              >
                {tradingPanel}
                <YStack
                  testID={PerpTestIDs.DesktopAccountBoundary}
                  minHeight={layout.bottomPanelHeight}
                  style={{
                    borderTopColor: theme.borderSubdued.val,
                    borderTopStyle: 'solid',
                    borderTopWidth: 1,
                  }}
                >
                  {accountPanel}
                </YStack>
              </YStack>
            </XStack>
          </Stack>
        </YStack>
      </YStack>
    </Stack>
  );
}

export { PerpDesktopLayout };
