import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIntl } from 'react-intl';
import { BackHandler } from 'react-native';

import {
  DebugRenderTracker,
  IconButton,
  Stack,
  XStack,
  useMedia,
} from '@onekeyhq/components';
import type { ITradingViewChartMode } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import {
  TRADING_VIEW_CHART_CONTROLS_HEIGHT,
  TradingViewChartModeSelect,
  TradingViewChartModeSelectContext,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import { TradingViewDesktopChartToolsContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopChartToolsContext';
import { TradingViewDesktopHeaderActionsContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopHeaderActionsContext';
import { TradingViewMobileChartSettingsHostContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewMobileChartSettingsHostContext';
import { HEADER_ICON_BUTTON_STYLE_PROPS } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/utils/NativeChartControlsShared';
import { getTradingViewNativeSourceKey } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type { ITradingViewNativeSource } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { TradingViewNativeTokenHeader } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewNativeTokenHeader';
import { useMobileChartAxes } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/useMobileChartAxes';
import { TradingViewPerpsV2 } from '@onekeyhq/kit/src/components/TradingView/TradingViewPerpsV2/TradingViewPerpsV2';
import {
  useActiveTradeInstrumentAtom,
  useHyperliquidActions,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  usePerpsActiveAccountAtom,
  usePerpsCandlesWebviewReloadHookAtom,
  usePerpsCustomSettingsAtom,
  usePerpsLayoutStateAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IFloatingChartSize } from '@onekeyhq/shared/src/modules/FloatingChart/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  formatSpotPairDisplayName,
  getHyperliquidTokenImageUrl,
  getSpotTokenDisplayName,
} from '@onekeyhq/shared/src/utils/perpsUtils';

import { usePerpsChartCompareSymbolProvider } from '../hooks/usePerpsChartCompareSymbolProvider';
import { PerpTabInFrontContext } from '../PerpTabLayout/perpTabLayoutState';

import {
  PerpFloatingChartButton,
  PerpFloatingChartSizeContext,
} from './FloatingChart/PerpFloatingChartButton';
import { PerpChartTradeSettingsPopover } from './PerpChartTradeSettingsPopover';
import { PERP_MOBILE_CHART_TRADE_SETTINGS } from './PerpMobileChartTradeSettings';
import { PerpNativeCandles, PerpNativeSplitCandles } from './PerpNativeCandles';
import { PerpOrderBook } from './PerpOrderBook';
import { PerpsMobileMarketChart } from './Simple/SimpleMarketChart';

import type { IPerpNativeCandlesProps } from './PerpNativeCandles';
import type { LayoutChangeEvent } from 'react-native';

const renderNoHeaderActions = () => null;

export function PerpCandles({
  chartMode,
  collapseChartExpandSignal,
  isVisible: isVisibleInPage = true,
  onTouchScroll,
  onInteractionOverlayOpenChange,
  nativeChartGrowsWithSubIndicators,
}: {
  // The workspace owns the selector when it supplies a chart mode.
  chartMode?: ITradingViewChartMode;
  collapseChartExpandSignal?: number;
  // False while the workspace keeps the chart mounted behind another view.
  isVisible?: boolean;
  nativeChartGrowsWithSubIndicators?: boolean;
  onTouchScroll?: (deltaY: number) => void;
  onInteractionOverlayOpenChange?: (isOpen: boolean) => void;
}) {
  const isVisible = useContext(PerpTabInFrontContext) && isVisibleInPage;
  const intl = useIntl();
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const [currentAccount] = usePerpsActiveAccountAtom();
  const [{ reloadHook }] = usePerpsCandlesWebviewReloadHookAtom();
  const [{ chartExpanded = false }, setLayoutState] = usePerpsLayoutStateAtom();
  const [{ chartMode: savedChartMode = 'native' }, setPerpsCustomSettings] =
    usePerpsCustomSettingsAtom();
  const isTradingViewNative = (chartMode ?? savedChartMode) === 'native';
  const showChartModeSelect = chartMode === undefined;
  const [isMobileChartFullscreen, setIsMobileChartFullscreen] = useState(false);
  const [isChartInteracting, setIsChartInteracting] = useState(false);
  const { gtMd } = useMedia();
  const isDesktopLayout = gtMd && !platformEnv.isNative;
  const isMobileMarketChart = useMobileChartAxes();
  const supportsDepthChart =
    isDesktopLayout &&
    activeTradeInstrument.mode === 'perp' &&
    showChartModeSelect &&
    !!(platformEnv.isWeb || platformEnv.isDesktop);
  const [depthSelected, setDepthSelected] = useState(false);
  const showDepthChart = supportsDepthChart && depthSelected;
  const actions = useHyperliquidActions();
  useEffect(() => {
    if (!showDepthChart || !isVisible) return;
    const { setTradeRouteViewState } = actions.current;
    setTradeRouteViewState({ desktopDepthChartActive: true });
    return () => {
      setTradeRouteViewState({ desktopDepthChartActive: false });
    };
  }, [actions, showDepthChart, isVisible]);
  useEffect(() => {
    if (!supportsDepthChart) setDepthSelected(false);
  }, [supportsDepthChart]);
  // The workspace header, when it shows the chart's view actions.
  const hostHeaderActions = useContext(TradingViewDesktopHeaderActionsContext);
  const renderHeaderActions = isDesktopLayout ? hostHeaderActions : null;
  // The candles stay mounted behind the depth chart, whose own actions are
  // the only ones the header shows then.
  const candlesHeaderActions =
    hostHeaderActions && showDepthChart
      ? renderNoHeaderActions
      : hostHeaderActions;
  const enableNativeChartControls = isDesktopLayout || platformEnv.isNative;
  // Perp layouts remount at this breakpoint; keep the legacy WebView URL stable.
  const [enablePerpsTradingUi] = useState(isDesktopLayout);
  // Both chart engines show their controls in the desktop row. The TradingView
  // chart keeps its own order entries, so only the native chart's follow the
  // quick order switch.
  const chartTradeTools = useMemo(
    () =>
      isDesktopLayout ? (
        <PerpChartTradeSettingsPopover
          showQuickOrder={enablePerpsTradingUi && isTradingViewNative}
        />
      ) : null,
    [isDesktopLayout, enablePerpsTradingUi, isTradingViewNative],
  );
  const source = useMemo<ITradingViewNativeSource>(
    () => ({
      kind: 'hyperliquid',
      coin: activeTradeInstrument.coin,
      environment: 'mainnet',
    }),
    [activeTradeInstrument.coin],
  );
  // Compare is a desktop feature of the native chart.
  const compareSymbolProvider = usePerpsChartCompareSymbolProvider(
    isDesktopLayout && isTradingViewNative,
  );
  const { displayPair, displayCoin } = useMemo(() => {
    if (
      activeTradeInstrument.mode !== 'spot' ||
      !activeTradeInstrument.universe
    ) {
      return { displayPair: undefined, displayCoin: undefined };
    }
    const { baseName, quoteName } = activeTradeInstrument.universe;
    return {
      displayPair: formatSpotPairDisplayName(baseName, quoteName),
      displayCoin: getSpotTokenDisplayName(baseName),
    };
  }, [activeTradeInstrument]);

  // The chart's size, controls included, which its floating window opens at.
  const chartSizeRef = useRef<IFloatingChartSize | undefined>(undefined);
  const getChartSize = useCallback(() => chartSizeRef.current, []);
  const handleContentLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    chartSizeRef.current = { width, height };
  }, []);

  const handleFullscreenChange = useCallback(
    (isFullscreen: boolean) => {
      if (isDesktopLayout) {
        setLayoutState((prev) =>
          prev.chartExpanded === isFullscreen
            ? prev
            : { ...prev, chartExpanded: isFullscreen },
        );
      } else {
        setIsMobileChartFullscreen(isFullscreen);
      }
    },
    [isDesktopLayout, setLayoutState],
  );
  useEffect(() => {
    if (!isTradingViewNative) return;
    onInteractionOverlayOpenChange?.(
      isMobileChartFullscreen || isChartInteracting,
    );
    return () => onInteractionOverlayOpenChange?.(false);
  }, [
    isTradingViewNative,
    isMobileChartFullscreen,
    isChartInteracting,
    onInteractionOverlayOpenChange,
  ]);
  useEffect(() => {
    if (!platformEnv.isNative || !isMobileChartFullscreen) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      handleFullscreenChange(false);
      return true;
    });
    return () => listener.remove();
  }, [isMobileChartFullscreen, handleFullscreenChange]);
  useEffect(() => {
    setIsChartInteracting(false);
    setIsMobileChartFullscreen(false);
  }, [activeTradeInstrument.coin, isTradingViewNative]);
  const handleChartSwitch = useCallback(() => {
    // The legacy chart owns its expand state internally and remounts collapsed.
    handleFullscreenChange(false);
    onInteractionOverlayOpenChange?.(false);
    setIsChartInteracting(false);
    void setPerpsCustomSettings((current) => ({
      ...current,
      chartMode: current.chartMode === 'tradingView' ? 'native' : 'tradingView',
    }));
  }, [
    handleFullscreenChange,
    onInteractionOverlayOpenChange,
    setPerpsCustomSettings,
  ]);

  const workspaceChartSelect = useMemo(
    () =>
      supportsDepthChart
        ? {
            value: showDepthChart ? 'depth' : savedChartMode,
            items: [
              {
                value: 'native',
                label: intl.formatMessage({
                  id: ETranslations.market_chart_original,
                }),
              },
              { value: 'tradingView', label: 'TradingView' },
              {
                value: 'depth',
                label: intl.formatMessage({
                  id: ETranslations.perp_depth_chart__title,
                }),
              },
            ],
            onChange: (value: string) => {
              if (value === 'depth') {
                setDepthSelected(true);
              } else if (value === 'native' || value === 'tradingView') {
                setDepthSelected(false);
                if (value !== savedChartMode) handleChartSwitch();
              }
            },
          }
        : null,
    [
      supportsDepthChart,
      showDepthChart,
      savedChartMode,
      intl,
      handleChartSwitch,
    ],
  );

  useEffect(() => {
    if (collapseChartExpandSignal) {
      handleFullscreenChange(false);
    }
  }, [collapseChartExpandSignal, handleFullscreenChange]);

  useEffect(
    () => () => onInteractionOverlayOpenChange?.(false),
    [activeTradeInstrument.coin, onInteractionOverlayOpenChange],
  );

  // Split view needs room for several charts, so only the large web, extension
  // and desktop layouts offer it.
  const NativeCandles = isDesktopLayout
    ? PerpNativeSplitCandles
    : PerpNativeCandles;
  const mobileToolbarExtra = platformEnv.isNative ? (
    <PerpFloatingChartButton />
  ) : undefined;
  const nativeChartProps: IPerpNativeCandlesProps = {
    source,
    storageNamespace: 'perps',
    enableTradingUi: enablePerpsTradingUi,
    isVisible: isVisible && !showDepthChart,
    useFullscreenOverlay: !isDesktopLayout,
    onInteractionChange: setIsChartInteracting,
    enableNativeChartSettings: true,
    compareSymbolProvider,
    // Drawing tools are a desktop feature, as split view and Compare are: the
    // mobile layout of a small web or desktop window has none, like the apps.
    enableDrawings: isDesktopLayout,
    prioritizePageScroll: platformEnv.isNativeIOS,
    nativeControlsLayoutMode: isDesktopLayout ? 'desktop' : 'mobile',
    nativeChartSettingsInToolbar: platformEnv.isNative,
    mobileToolbarExtra,
    showNativeIndicatorQuickBar: platformEnv.isNative,
    nativeChartGrowsWithSubIndicators,
    onChartSwitch: showChartModeSelect ? handleChartSwitch : undefined,
    isNativeChartFullscreen: isDesktopLayout
      ? chartExpanded
      : isMobileChartFullscreen,
    onNativeChartFullscreenChange: handleFullscreenChange,
  };

  const content = (
    <Stack
      w="100%"
      h="100%"
      flex={1}
      minHeight={0}
      display={showDepthChart ? 'none' : 'flex'}
      // Only the large web and desktop layouts offer the floating window.
      onLayout={isDesktopLayout ? handleContentLayout : undefined}
    >
      {!isTradingViewNative &&
      showChartModeSelect &&
      !enableNativeChartControls ? (
        <XStack
          h={TRADING_VIEW_CHART_CONTROLS_HEIGHT}
          px={isDesktopLayout ? '$4' : '$2'}
          flexShrink={0}
          alignItems="center"
          justifyContent="flex-end"
          borderBottomWidth="$px"
          borderBottomColor="$borderSubdued"
        >
          <TradingViewChartModeSelect
            chartMode="tradingView"
            onChartSwitch={handleChartSwitch}
          />
        </XStack>
      ) : null}
      {isTradingViewNative &&
      isMobileMarketChart &&
      activeTradeInstrument.coin ? (
        <PerpsMobileMarketChart
          key={activeTradeInstrument.coin}
          coin={activeTradeInstrument.coin}
          active={isVisible}
          variant="pro"
          mobileToolbarExtra={mobileToolbarExtra}
          fullscreen={isMobileChartFullscreen}
          onFullscreenChange={handleFullscreenChange}
          onInteractionChange={setIsChartInteracting}
          nativeChartGrowsWithSubIndicators={nativeChartGrowsWithSubIndicators}
          useFullscreenOverlay
          onChartSwitch={showChartModeSelect ? handleChartSwitch : undefined}
          nativeChartFullscreenHeader={
            displayPair && displayCoin ? (
              <TradingViewNativeTokenHeader
                name={displayPair}
                tokenImageUri={getHyperliquidTokenImageUrl(displayCoin)}
              />
            ) : undefined
          }
        />
      ) : null}
      {isTradingViewNative &&
      !isMobileMarketChart &&
      activeTradeInstrument.coin ? (
        <NativeCandles
          // The single chart is keyed by its token; split view keeps its grid
          // mounted and keys the panels itself.
          key={
            isDesktopLayout ? undefined : getTradingViewNativeSourceKey(source)
          }
          {...nativeChartProps}
        />
      ) : null}
      {!isTradingViewNative && reloadHook > 0 && activeTradeInstrument.coin ? (
        <TradingViewPerpsV2
          webviewKey={reloadHook.toString()}
          userAddress={currentAccount?.accountAddress}
          enablePerpsTradingUi={enablePerpsTradingUi}
          enableNativeChartControls={enableNativeChartControls}
          isNativeChartFullscreen={chartExpanded}
          onNativeChartFullscreenChange={
            isDesktopLayout ? handleFullscreenChange : undefined
          }
          onChartSwitch={showChartModeSelect ? handleChartSwitch : undefined}
          nativeControlsTrailing={
            isDesktopLayout ? <PerpFloatingChartButton /> : undefined
          }
          mobileToolbarExtra={mobileToolbarExtra}
          reloadOnSymbolChange={platformEnv.isNativeAndroid}
          symbol={activeTradeInstrument.coin}
          displayPair={displayPair}
          displayCoin={displayCoin}
          collapseChartExpandSignal={collapseChartExpandSignal}
          w="100%"
          onTouchScroll={onTouchScroll}
          onInteractionOverlayOpenChange={onInteractionOverlayOpenChange}
        />
      ) : null}
    </Stack>
  );
  // Looks like the candles' own expand toggle, which it takes the place of.
  const depthFullscreenToggle = (
    <IconButton
      testID="perp-depth-fullscreen-toggle"
      size="small"
      variant="tertiary"
      icon={
        chartExpanded
          ? 'TradingViewExitFullscreenCustom'
          : 'TradingViewFullscreenCustom'
      }
      iconSize="$5"
      title={intl.formatMessage({
        id: chartExpanded
          ? ETranslations.global_collapse
          : ETranslations.global_expand,
      })}
      onPress={() => handleFullscreenChange(!chartExpanded)}
      {...HEADER_ICON_BUTTON_STYLE_PROPS}
    />
  );
  return (
    <DebugRenderTracker
      containerStyle={{
        width: '100%',
        height: '100%',
        flex: 1,
      }}
      name="PerpCandles"
      position="top-right"
    >
      <TradingViewChartModeSelectContext.Provider value={workspaceChartSelect}>
        <TradingViewDesktopChartToolsContext.Provider value={chartTradeTools}>
          <PerpFloatingChartSizeContext.Provider value={getChartSize}>
            <TradingViewMobileChartSettingsHostContext.Provider
              value={PERP_MOBILE_CHART_TRADE_SETTINGS}
            >
              <TradingViewDesktopHeaderActionsContext.Provider
                value={candlesHeaderActions}
              >
                {content}
              </TradingViewDesktopHeaderActionsContext.Provider>
            </TradingViewMobileChartSettingsHostContext.Provider>
          </PerpFloatingChartSizeContext.Provider>
        </TradingViewDesktopChartToolsContext.Provider>
        {supportsDepthChart ? (
          <Stack
            flex={1}
            minHeight={0}
            display={showDepthChart ? 'flex' : 'none'}
            testID="perp-chart-depth-panel"
          >
            {showDepthChart ? (
              <XStack
                h={TRADING_VIEW_CHART_CONTROLS_HEIGHT}
                pl="$4"
                pr={renderHeaderActions ? '$1.5' : '$4'}
                flexShrink={0}
                alignItems="center"
                justifyContent="flex-end"
                borderBottomWidth="$px"
                borderBottomColor="$borderSubdued"
              >
                <TradingViewChartModeSelect
                  chartMode={savedChartMode}
                  isAtRightEdge={Boolean(renderHeaderActions)}
                  onChartSwitch={handleChartSwitch}
                />
                {renderHeaderActions
                  ? renderHeaderActions(depthFullscreenToggle)
                  : depthFullscreenToggle}
              </XStack>
            ) : null}
            <PerpOrderBook
              depthChart
              depthChartShowHeader={false}
              depthChartVisible={showDepthChart && isVisible}
              entry="perpTab"
            />
          </Stack>
        ) : null}
      </TradingViewChartModeSelectContext.Provider>
    </DebugRenderTracker>
  );
}
