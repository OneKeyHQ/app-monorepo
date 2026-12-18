import {
  type ComponentProps,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import { SizableText, XStack, YStack, useMedia } from '@onekeyhq/components';
import { TradingViewDesktopHeaderActionsContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopHeaderActionsContext';
import { usePerpsLayoutStateAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { PERP_LAYOUT_CONFIG } from '@onekeyhq/shared/types/hyperliquid/perp.constants';

import { useActiveTradeDisplay } from '../../hooks/useActiveTradeDisplay';
import { usePerpMarketTabList } from '../../hooks/usePerpMarketTabList';
import { PerpTestIDs } from '../../testIDs';
import { PerpCandles } from '../PerpCandles';
import { PerpOrderBook } from '../PerpOrderBook';
import {
  PerpRecentTrades,
  useRecentTradesForeground,
} from '../PerpRecentTrades';

import { PerpFundingChart } from './PerpFundingChart';
import {
  PERP_MARKET_INFO_TAB_KEYS,
  PerpMarketDetailContent,
} from './PerpMarketDetailContent';
import { usePerpWorkspaceHeaderActions } from './usePerpWorkspaceHeaderActions';

type IPerpMarketWorkspaceView =
  | 'chart'
  | 'funding'
  | 'info'
  | 'orderBook'
  | 'trades';

const MARKET_BOOK_TABS = [
  { key: 'orderBook', translationId: ETranslations.perps_order_book },
  { key: 'trades', translationId: ETranslations.perps_trades__title },
] as const;

const WORKSPACE_VIEW_ITEMS = [
  { key: 'chart', translationId: ETranslations.market_chart },
  ...MARKET_BOOK_TABS,
  { key: 'info', translationId: ETranslations.global_info },
  { key: 'funding', translationId: ETranslations.settings_data },
] as const;

function WorkspaceTabButton({
  active,
  buttonProps,
  label,
  onPress,
  fullWidth,
  testID,
}: {
  active: boolean;
  buttonProps: ComponentProps<'button'>;
  label: string;
  onPress: () => void;
  fullWidth?: boolean;
  testID?: string;
}) {
  return (
    <XStack
      testID={testID}
      render={
        platformEnv.isNative ? undefined : (
          <button
            type="button"
            aria-label={label}
            title={fullWidth ? label : undefined}
            {...buttonProps}
          />
        )
      }
      role="tab"
      aria-selected={active}
      focusable={platformEnv.isNative || undefined}
      minWidth={0}
      flexGrow={fullWidth ? 1 : 0}
      flexShrink={fullWidth ? 1 : 0}
      h="100%"
      p="$0"
      px={fullWidth ? '$1' : '$0'}
      bg="transparent"
      alignItems="center"
      justifyContent="center"
      borderWidth={0}
      borderStyle="solid"
      onPress={onPress}
      cursor="pointer"
    >
      <XStack
        h="100%"
        minWidth={0}
        maxWidth="100%"
        flexShrink={1}
        alignItems="center"
        borderBottomWidth="$0.5"
        borderBottomColor={active ? '$borderActive' : 'transparent'}
      >
        <SizableText
          size="$bodyMdMedium"
          numberOfLines={1}
          minWidth={0}
          flexShrink={1}
          color={active ? '$text' : '$textSubdued'}
        >
          {label}
        </SizableText>
      </XStack>
    </XStack>
  );
}

const TRADES_TAB_GRACE_MS = 30_000;

function supportsDesktopMarketBookTabs(mode: 'perp' | 'spot') {
  return mode === 'perp' && !!(platformEnv.isWeb || platformEnv.isDesktop);
}

function DesktopRecentTrades({ selected }: { selected: boolean }) {
  const [phase, setPhase] = useState<'unopened' | 'warm' | 'paused'>(
    'unopened',
  );
  const foreground = useRecentTradesForeground();
  useEffect(() => {
    if (foreground && selected) {
      setPhase('warm');
    } else if (phase === 'warm') {
      if (!foreground) {
        setPhase('paused');
        return;
      }
      const timer = setTimeout(() => setPhase('paused'), TRADES_TAB_GRACE_MS);
      return () => clearTimeout(timer);
    }
  }, [foreground, phase, selected]);

  if (!selected && phase === 'unopened') return null;
  return (
    <PerpRecentTrades
      active={foreground && (selected || phase === 'warm')}
      visible={selected}
    />
  );
}

export function PerpDesktopOrderBookPanel({
  initialOrderBookHeight,
}: {
  initialOrderBookHeight: number;
}) {
  const intl = useIntl();
  const { mode, coin } = useActiveTradeDisplay();
  const [activeTab, setActiveTab] =
    useState<(typeof MARKET_BOOK_TABS)[number]['key']>('orderBook');
  const showTabs = supportsDesktopMarketBookTabs(mode);
  const selectedTab = showTabs ? activeTab : 'orderBook';
  const tabList = usePerpMarketTabList(
    selectedTab,
    showTabs ? MARKET_BOOK_TABS : [],
  );
  return (
    <>
      <XStack
        role={showTabs ? 'tablist' : undefined}
        h={PERP_LAYOUT_CONFIG.desktop.panelHeaderHeight}
        alignItems="center"
        borderBottomWidth="$px"
        borderBottomColor="$borderSubdued"
        px={showTabs ? '$0' : '$2'}
      >
        {showTabs ? (
          MARKET_BOOK_TABS.map((item) => (
            <WorkspaceTabButton
              key={item.key}
              fullWidth
              testID={`perp-desktop-book-tab-${item.key}`}
              active={selectedTab === item.key}
              buttonProps={tabList.getButtonProps(item.key)}
              label={intl.formatMessage({ id: item.translationId })}
              onPress={() => setActiveTab(item.key)}
            />
          ))
        ) : (
          <SizableText size="$bodyMdMedium">
            {intl.formatMessage({ id: ETranslations.perps_order_book })}
          </SizableText>
        )}
      </XStack>
      <YStack
        flex={1}
        minHeight={0}
        overflow="hidden"
        display={selectedTab === 'orderBook' ? 'flex' : 'none'}
        {...(showTabs && tabList.getPanelProps('orderBook'))}
      >
        {selectedTab === 'orderBook' ? (
          <PerpOrderBook initialOrderBookHeight={initialOrderBookHeight} />
        ) : null}
      </YStack>
      {showTabs ? (
        <YStack
          flex={1}
          minHeight={0}
          overflow="hidden"
          display={selectedTab === 'trades' ? 'flex' : 'none'}
          {...tabList.getPanelProps('trades')}
        >
          <DesktopRecentTrades key={coin} selected={selectedTab === 'trades'} />
        </YStack>
      ) : null}
    </>
  );
}

export function PerpMarketWorkspacePanel({
  headerLeading,
  onTouchScroll,
}: {
  headerLeading?: ReactNode;
  onTouchScroll?: (deltaY: number) => void;
}) {
  const intl = useIntl();
  const { gtXl } = useMedia();
  const showOrderBookTab = !platformEnv.isNative && !gtXl;
  const [activeView, setActiveView] =
    useState<IPerpMarketWorkspaceView>('chart');
  const [, setLayoutState] = usePerpsLayoutStateAtom();
  const { baseName, coin, displayName, mode } = useActiveTradeDisplay();
  const showPerpsBookTabs =
    showOrderBookTab && supportsDesktopMarketBookTabs(mode);
  const visibleActiveView =
    (mode !== 'perp' && activeView === 'funding') ||
    (!showPerpsBookTabs && activeView === 'trades') ||
    (!showOrderBookTab && activeView === 'orderBook')
      ? 'chart'
      : activeView;
  const workspaceViewItems = useMemo(
    () =>
      WORKSPACE_VIEW_ITEMS.filter(
        (item) =>
          (item.key !== 'funding' || mode === 'perp') &&
          (item.key !== 'trades' || showPerpsBookTabs) &&
          (item.key !== 'orderBook' || showOrderBookTab),
      ),
    [mode, showOrderBookTab, showPerpsBookTabs],
  );
  const tabList = usePerpMarketTabList(visibleActiveView, workspaceViewItems);
  // The chart's expand, floating window and split layout buttons sit at the
  // end of the tabs, only while the chart is the view.
  const chartActions = usePerpWorkspaceHeaderActions({
    isShown: visibleActiveView === 'chart',
    testID: PerpTestIDs.WorkspaceChartActions,
  });
  const marketKey = useMemo(
    () => coin || displayName || baseName || 'unknown',
    [baseName, coin, displayName],
  );
  const [mountedInfoMarketKey, setMountedInfoMarketKey] = useState<
    string | undefined
  >();
  const [mountedFundingMarketKey, setMountedFundingMarketKey] = useState<
    string | undefined
  >();
  const [collapseChartExpandSignal, setCollapseChartExpandSignal] = useState(0);

  const handleChangeActiveView = useCallback(
    (view: IPerpMarketWorkspaceView) => {
      if (view !== 'chart') {
        setLayoutState((prev) =>
          prev.chartExpanded ? { ...prev, chartExpanded: false } : prev,
        );
        setCollapseChartExpandSignal((prev) => prev + 1);
      }

      setActiveView(view);
    },
    [setLayoutState],
  );

  useEffect(() => {
    if (activeView !== visibleActiveView) {
      setActiveView(visibleActiveView);
    }
  }, [activeView, visibleActiveView]);

  useEffect(() => {
    const handleShowFundingHistory = () => {
      handleChangeActiveView('funding');
    };
    appEventBus.on(
      EAppEventBusNames.PerpShowFundingHistory,
      handleShowFundingHistory,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.PerpShowFundingHistory,
        handleShowFundingHistory,
      );
    };
  }, [handleChangeActiveView]);

  useEffect(() => {
    setMountedInfoMarketKey((prev) => {
      if (visibleActiveView === 'info') {
        return marketKey;
      }

      return prev === marketKey ? prev : undefined;
    });
  }, [marketKey, visibleActiveView]);

  useEffect(() => {
    setMountedFundingMarketKey((prev) => {
      if (visibleActiveView === 'funding' && mode === 'perp') {
        return marketKey;
      }

      return prev === marketKey ? prev : undefined;
    });
  }, [marketKey, mode, visibleActiveView]);

  const shouldRenderInfo = mountedInfoMarketKey === marketKey;
  const shouldRenderFunding =
    mode === 'perp' && mountedFundingMarketKey === marketKey;
  const isFundingActive = visibleActiveView === 'funding';

  return (
    <YStack flex={1} minHeight={0}>
      <XStack
        h={PERP_LAYOUT_CONFIG.desktop.panelHeaderHeight}
        $platform-web={{ overflowX: 'auto', overflowY: 'hidden' }}
        pl="$4"
        // The icon button adds about 6px between its glyph and the right edge.
        pr={visibleActiveView === 'chart' && chartActions.slot ? '$2.5' : '$4'}
        gap="$6"
        alignItems="stretch"
        borderBottomWidth="$px"
        borderBottomColor="$borderSubdued"
      >
        {headerLeading}
        <XStack role="tablist" gap="$6">
          {workspaceViewItems.map((item) => (
            <WorkspaceTabButton
              key={item.key}
              testID={`perp-workspace-tab-${item.key}`}
              active={visibleActiveView === item.key}
              buttonProps={tabList.getButtonProps(item.key)}
              label={intl.formatMessage({ id: item.translationId })}
              onPress={() => handleChangeActiveView(item.key)}
            />
          ))}
        </XStack>
        {chartActions.slot}
      </XStack>

      <YStack flex={1} minHeight={0} position="relative">
        <YStack
          flex={1}
          minHeight={0}
          display={visibleActiveView === 'chart' ? 'flex' : 'none'}
          {...tabList.getPanelProps('chart')}
        >
          <TradingViewDesktopHeaderActionsContext.Provider
            value={chartActions.renderActions}
          >
            <PerpCandles
              collapseChartExpandSignal={collapseChartExpandSignal}
              isVisible={visibleActiveView === 'chart'}
              onTouchScroll={onTouchScroll}
            />
          </TradingViewDesktopHeaderActionsContext.Provider>
        </YStack>

        {showOrderBookTab ? (
          <YStack
            flex={1}
            minHeight={0}
            overflow="hidden"
            display={visibleActiveView === 'orderBook' ? 'flex' : 'none'}
            {...tabList.getPanelProps('orderBook')}
          >
            {visibleActiveView === 'orderBook' ? <PerpOrderBook /> : null}
          </YStack>
        ) : null}

        {showPerpsBookTabs ? (
          <YStack
            flex={1}
            minHeight={0}
            display={visibleActiveView === 'trades' ? 'flex' : 'none'}
            {...tabList.getPanelProps('trades')}
          >
            <DesktopRecentTrades
              key={coin}
              selected={visibleActiveView === 'trades'}
            />
          </YStack>
        ) : null}
        {mode === 'perp' && (!platformEnv.isNative || shouldRenderFunding) ? (
          <YStack
            {...tabList.getPanelProps('funding')}
            tabIndex={!platformEnv.isNative && isFundingActive ? 0 : undefined}
            testID="perp-funding-workspace-panel"
            position="absolute"
            inset={0}
            minHeight={0}
            opacity={isFundingActive ? 1 : 0}
            collapsable={platformEnv.isNativeAndroid ? false : undefined}
            pointerEvents={isFundingActive ? 'auto' : 'none'}
            aria-hidden={!isFundingActive}
            accessibilityElementsHidden={!isFundingActive}
            importantForAccessibility={
              isFundingActive ? 'auto' : 'no-hide-descendants'
            }
            {...(platformEnv.isNative ? {} : { inert: !isFundingActive })}
          >
            {shouldRenderFunding ? (
              <PerpFundingChart
                key={mountedFundingMarketKey}
                coin={coin}
                isActive={isFundingActive}
              />
            ) : null}
          </YStack>
        ) : null}

        {!platformEnv.isNative || shouldRenderInfo ? (
          <YStack
            {...tabList.getPanelProps('info')}
            tabIndex={
              !platformEnv.isNative && visibleActiveView === 'info'
                ? 0
                : undefined
            }
            flex={1}
            minHeight={0}
            display={visibleActiveView === 'info' ? 'flex' : 'none'}
          >
            {shouldRenderInfo ? (
              <PerpMarketDetailContent
                key={mountedInfoMarketKey}
                coin={coin}
                displayName={baseName || displayName}
                tabKeys={PERP_MARKET_INFO_TAB_KEYS}
                initialTab="overview"
                paddingX="$5"
                paddingTop="$5"
                combineInfoData
              />
            ) : null}
          </YStack>
        ) : null}
      </YStack>
    </YStack>
  );
}
