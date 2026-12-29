import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PropsWithChildren } from 'react';

import { useIsFocused } from '@react-navigation/core';
import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  IconButton,
  SizableText,
  Stack,
  Toast,
  XStack,
  YStack,
  getFontSize,
} from '@onekeyhq/components';
import type { IElement } from '@onekeyhq/components';
import { AppPagerPageContext } from '@onekeyhq/kit/src/components/AppPager/context';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { EModalMarketRoutes } from '@onekeyhq/kit/src/views/Market/router/types';
import {
  useSwapTradingViewChartSettingsPersistAtom,
  useSwapTradingViewIndicatorSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { useHostDocument } from '@onekeyhq/shared/src/hostDocument';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { formatTime } from '@onekeyhq/shared/src/utils/dateUtils';
import {
  getDisplayPriceScaleDecimals,
  isSpotInstrument,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import { TRADING_VIEW_NATIVE_THEME_COLORS } from '@onekeyhq/shared/types/tradingViewNative';

import {
  getTradingViewSettingsThemeColorHex,
  useTradingViewSettingsThemeColors,
} from '../TradingViewChartControls/chartSettings/TradingViewSettingsThemeColors';
import {
  canToggleTradingViewNativeIndicatorOn,
  getAppNativeIndicators,
  getIndicatorSections,
} from '../TradingViewChartControls/indicatorSelector/indicatorUtils';
import {
  TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT,
  TradingViewIndicatorQuickBar,
} from '../TradingViewChartControls/indicatorSelector/NativeIndicatorQuickBar';
import { resolveTradingViewNativeIndicatorQuickBarState } from '../TradingViewChartControls/indicatorSelector/nativeIndicatorQuickBarState';
import { TradingViewNativeIntervalDropdown } from '../TradingViewChartControls/intervalSelector/NativeIntervalDropdown';
import { TradingViewChartLoadingMask } from '../TradingViewChartLoadingMask';

import {
  TRADING_VIEW_NATIVE_COMPACT_PRICE_AXIS_TICK_COUNT,
  TRADING_VIEW_NATIVE_COMPACT_TIME_AXIS_FONT_SIZE,
  TRADING_VIEW_NATIVE_COMPACT_TIME_AXIS_HEIGHT,
  TRADING_VIEW_NATIVE_PRICE_AXIS_FONT_SIZE,
  TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT,
} from './chartConstants';
import { normalizeTradingViewNativeChartSettings } from './chartSettingsAdapter';
import { getTradingViewNativeSourceLabel } from './compare/compareSourceLabel';
import {
  isTradingViewNativeCompareLoading,
  useTradingViewNativeCompareIntervalHandoff,
} from './compare/useTradingViewNativeCompareIntervalHandoff';
import { useTradingViewNativeCompareRenderData } from './compare/useTradingViewNativeCompareRenderData';
import { useTradingViewNativeCompareSeries } from './compare/useTradingViewNativeCompareSeries';
import {
  TRADING_VIEW_NATIVE_MAX_COMPARE_SYMBOLS,
  getTradingViewNativeCompareStorageKey,
  useTradingViewNativeCompareSymbols,
} from './compare/useTradingViewNativeCompareSymbols';
import { getTradingViewNativeSourceKey } from './data/getTradingViewNativeSource';
import {
  emitTradingViewNativeDebugEvent,
  getTradingViewNativeDebugErrorMessage,
} from './data/tradingViewNativeDebugLogger';
import {
  buildTradingViewNativeCalendarInitialTimeRange,
  buildTradingViewNativeGoToDateTimeRange,
  getTradingViewNativeKLineInterval,
  getTradingViewNativeKLineIntervalForTimeRange,
} from './data/tradingViewNativeIntervals';
import { useTradingViewNativeAccountMarks } from './data/useTradingViewNativeAccountMarks';
import { useTradingViewNativeKLine } from './data/useTradingViewNativeKLine';
import {
  createTradingViewNativeIndicatorSettingsValue,
  getTradingViewNativeActiveMainIndicators,
  getTradingViewNativeIndicatorSettingsValue,
  getTradingViewNativeMainIndicatorSettings,
  getTradingViewNativeSubIndicatorInstances,
  getTradingViewNativeSubIndicatorPaneCounts,
  getTradingViewNativeSubIndicatorPaneLabels,
  isTradingViewNativeSubIndicatorPaneVisible,
  normalizeTradingViewNativeIndicatorSettings,
  reconcileTradingViewNativeIndicatorActiveState,
  updateTradingViewNativeIndicatorActiveState,
} from './indicatorSettingsAdapter';
import { localizeTradingViewNativeIndicatorSettingsValue } from './indicatorSettingsLocalization';
import {
  getTradingViewNativeLayoutDrawingKey,
  getTradingViewNativeLayoutNamespace,
} from './layouts/layoutStorage';
import { TradingViewNativeLayoutMenu } from './layouts/TradingViewNativeLayoutMenu';
import { TradingViewNativeLayoutsContext } from './layouts/TradingViewNativeLayoutsContext';
import { useTradingViewNativeLayoutScope } from './layouts/useTradingViewNativeLayoutScope';
import { createMobileIndicatorSettingsUpdater } from './mobileIndicatorSettingsUtils';
import {
  TradingViewNativeMultiChartControlsContext,
  TradingViewNativeMultiChartPanelContext,
} from './multiChart/TradingViewNativeMultiChartPanelContext';
import { useMultiChartIntervalSync } from './multiChart/useMultiChartIntervalSync';
import { showTradingViewNativeIndicatorSettingsDialog } from './showTradingViewNativeIndicatorSettingsDialog';
import { TradingViewNativeChart } from './TradingViewNativeChart';
import { TradingViewNativeChartActiveContext } from './TradingViewNativeChartActiveContext';
import { TradingViewNativeChartControlsContainer } from './TradingViewNativeChartControlsContainer';
import {
  TradingViewNativeChartSettingsButton,
  TradingViewToolbarButtonAppearanceContext,
} from './TradingViewNativeChartSettingsButton';
import { TradingViewNativeFullscreenButton } from './TradingViewNativeFullscreenButton';
import { TradingViewNativeFullscreenIndicatorPanel } from './TradingViewNativeFullscreenIndicatorPanel';
import { TradingViewNativeFullscreenIndicatorRail } from './TradingViewNativeFullscreenIndicatorRail';
import {
  TradingViewNativePresentation,
  pushTradingViewNativeFullscreenModal,
} from './TradingViewNativePresentation';
import { useMobileChartAxes } from './useMobileChartAxes';
import { useTradingViewNativeChartComponents } from './useTradingViewNativeChartComponents';
import {
  useTradingViewNativeChartSettings,
  useTradingViewNativeIndicatorSettings,
} from './useTradingViewNativeSettings';
import {
  type ITradingViewNativeAnyIndicator,
  type ITradingViewNativeSubIndicator,
  TRADING_VIEW_NATIVE_SUB_INDICATORS,
  buildTradingViewNativeIndicatorSeries,
} from './utils/chartIndicators';
import {
  isTradingViewNativeAnyIndicator,
  isTradingViewNativeIndicator,
} from './utils/chartIndicators/indicatorCatalog';
import {
  getTradingViewNativeCurrentPriceLabel,
  getTradingViewNativeDefaultPriceDecimalPlaces,
} from './utils/chartLayout';
import {
  resolveTradingViewNativeChartThemeColors,
  resolveTradingViewNativeMainIndicatorThemeColors,
  resolveTradingViewNativeSubIndicatorThemeColors,
} from './utils/chartThemeColors';
import {
  getTradingViewNativePrimarySeriesPoints,
  resolveTradingViewNativeChartType,
} from './utils/chartType';
import { clampTradingViewNativePriceRangeScale } from './utils/priceAxisScale';
import {
  applyTradingViewNativeSubIndicatorDisplayPrecision,
  buildTradingViewNativeSubIndicatorRenderPanes,
  calculateTradingViewNativeSubIndicatorsWithCache,
  createTradingViewNativeSubIndicatorCalculationCache,
  resolveTradingViewNativeSubIndicatorInstance,
} from './utils/subIndicatorRender';

import type { ITradingViewNativeCompareLegendAction } from './compare/types';
import type { ITradingViewNativeChartInterval } from './data/tradingViewNativeIntervals';
import type { IIndicatorPanePreferencesCache } from './indicatorPanes/model';
import type { ITradingViewNativeChartData } from './layouts/chartDataExport';
import type { ITradingViewNativeChartProps } from './TradingViewNativeChart.types';
import type {
  ITradingViewNativeChartType,
  ITradingViewNativeDataState,
  ITradingViewNativeProps,
} from './types';
import type { ITradingViewNativeViewportTarget } from './utils/chartViewport';
import type { ITradingViewNativeSubIndicatorInstanceConfig } from './utils/subIndicatorRender/types';
import type { ICalendarPanelSubmitPayload } from '../TradingViewChartControls/calendarControls/CalendarPanelPopover';
import type { ITradingViewIndicatorSettingsItem } from '../TradingViewChartControls/chartSettings';
import type {
  ITradingViewIndicatorOption,
  ITradingViewNativeIndicatorSelection,
} from '../TradingViewChartControls/types';
import type { LayoutChangeEvent, LayoutRectangle } from 'react-native';

const PRICE_AXIS_FONT_SIZE_BY_MODE = {
  default: undefined,
  compact: TRADING_VIEW_NATIVE_PRICE_AXIS_FONT_SIZE,
  marketDetail: 12,
} as const;

export function TradingViewNativeChartArea({
  children,
  inset,
  onSizeChange,
}: PropsWithChildren<{
  inset?: number;
  onSizeChange: (layout: LayoutRectangle) => void;
}>) {
  const isActive = useContext(TradingViewNativeChartActiveContext);
  const hostDocument = useHostDocument();
  const areaRef = useRef<IElement>(null);
  const layoutRef = useRef<LayoutRectangle | undefined>(undefined);
  const reportLayout = useCallback(
    (layout: LayoutRectangle) => {
      layoutRef.current = layout;
      if (isActive) onSizeChange(layout);
    },
    [isActive, onSizeChange],
  );
  const handleLayout = useCallback(
    ({ nativeEvent: { layout } }: LayoutChangeEvent) => reportLayout(layout),
    [reportLayout],
  );
  useLayoutEffect(() => {
    // The retained inline chart may become active without another layout event.
    if (isActive && layoutRef.current) onSizeChange(layoutRef.current);
  }, [isActive, onSizeChange]);
  useLayoutEffect(() => {
    // Another window of the page measures for itself: the app's own layout
    // events stop while its page is in the background.
    const element = areaRef.current as Element | null;
    const Observer = hostDocument?.defaultView?.ResizeObserver;
    if (!element || !Observer) return;
    const observer = new Observer(([entry]) => {
      const { width, height } = entry.contentRect;
      reportLayout({ x: 0, y: 0, width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [hostDocument, reportLayout]);
  return (
    <Stack
      ref={areaRef}
      flex={1}
      position="relative"
      mx={inset}
      onLayout={handleLayout}
    >
      {children}
    </Stack>
  );
}

export function updateTradingViewNativeSubIndicatorInstances(
  currentInstances: ITradingViewNativeSubIndicatorInstanceConfig[],
  indicator: ITradingViewNativeSubIndicator,
  desiredActive: boolean,
  maxSelectableSubIndicatorCount?: number,
): ITradingViewNativeSubIndicatorInstanceConfig[] {
  const existingIndex = currentInstances.findIndex(
    (instance) => instance.indicator === indicator,
  );
  const existingInstance =
    existingIndex >= 0 ? currentInstances[existingIndex] : undefined;
  if (existingInstance) {
    if ((existingInstance.isVisible !== false) === desiredActive) {
      return currentInstances;
    }

    if (!desiredActive) {
      const nextInstances = [...currentInstances];
      nextInstances[existingIndex] = {
        ...existingInstance,
        isVisible: false,
      };
      return nextInstances;
    }
  } else if (!desiredActive) {
    return currentInstances;
  }

  const normalizedMaxSelectableSubIndicatorCount =
    typeof maxSelectableSubIndicatorCount === 'number' &&
    Number.isFinite(maxSelectableSubIndicatorCount)
      ? Math.max(0, Math.floor(maxSelectableSubIndicatorCount))
      : undefined;
  const visibleInstanceCount = currentInstances.reduce(
    (count, instance) => (instance.isVisible !== false ? count + 1 : count),
    0,
  );
  if (
    normalizedMaxSelectableSubIndicatorCount !== undefined &&
    visibleInstanceCount >= normalizedMaxSelectableSubIndicatorCount
  ) {
    return currentInstances;
  }

  if (existingInstance) {
    const nextInstances = [...currentInstances];
    nextInstances[existingIndex] = {
      ...existingInstance,
      isVisible: true,
    };
    return nextInstances;
  }

  const nextInstances = [
    ...currentInstances,
    { id: indicator, indicator, isVisible: true },
  ];
  nextInstances.sort(
    (left, right) =>
      TRADING_VIEW_NATIVE_SUB_INDICATORS.indexOf(left.indicator) -
      TRADING_VIEW_NATIVE_SUB_INDICATORS.indexOf(right.indicator),
  );
  return nextInstances;
}

function getDataStateDebugLevel(status: ITradingViewNativeDataState['status']) {
  if (status === 'error') {
    return 'error' as const;
  }
  if (status === 'stale' || status === 'reconnecting') {
    return 'warning' as const;
  }
  return 'info' as const;
}

type ITradingViewNativeContentProps = ITradingViewNativeProps & {
  /** Split-view panel this chart belongs to; unset for a standalone chart. */
  panelId?: string;
  /** The open chart layout, whose drawings the chart shows. */
  layoutId?: string;
  chartSettingsState: ReturnType<typeof useTradingViewNativeChartSettings>;
  indicatorSettingsState: ReturnType<
    typeof useTradingViewNativeIndicatorSettings
  >;
};

const TradingViewNativeContent = memo(
  ({
    testID,
    active,
    defaultBackgroundColor,
    source,
    priceDecimalPlaces,
    isPricePrecisionLoading,
    onPriceSelect,
    priceSelectionLabel,
    onInteractionChange,
    useFullscreenOverlay,
    storageNamespace,
    panelId,
    layoutId,
    chartSettingsState,
    indicatorSettingsState,
    forcedChartType,
    chartComponents,
    onReferenceLineAction,
    onLiquidationMapHover,
    onPriceRangeDrawn,
    accountMarksContext,
    previousClose,
    enablePreviousClose = false,
    enableNativeChartSettings,
    compareSymbolProvider,
    compareMainSymbolLabel,
    enableDrawings = false,
    drawingToolsCollapse,
    prioritizePageScroll = false,
    holdToInspect,
    nativeChartSettingsInToolbar = false,
    mobileToolbarExtra,
    mobileControlsAppearance,
    initialRightOffset,
    defaultPriceRangeScale,
    initialZoomScale,
    nativeChartDisplayMode,
    compactPriceLabels,
    extendTimeAxisBorderToCanvasEdge,
    timeAxisBorderWidth,
    showCompactMainIndicators = false,
    maxSelectableSubIndicatorCount,
    nativeControlsLayoutMode,
    mobileControlsPaddingHorizontal,
    nativeControlsFlushHorizontalInset,
    nativeControlsLeading,
    nativeControlsTrailing,
    nativeChartSettingsExtraSections,
    showNativeChartCloseControl,
    showNativeIndicatorQuickBar = false,
    nativeChartGrowsWithSubIndicators = false,
    isNativeChartFullscreen,
    nativeChartFullscreenHeader,
    isChartSwitchDisabled,
    onChartSwitch,
    onChartShown,
    onDataStateChange,
    onIntervalChange,
    onIntervalSelect,
    onNativeChartClose,
    onNativeSubIndicatorCountChange,
    onNativeIndicatorQuickBarChange,
    onNativeChartFullscreenChange,
    onPriceUpdate,
    candlesRef,
  }: ITradingViewNativeContentProps) => {
    const intl = useIntl();
    const navigation = useAppNavigation();
    const isPageFocused = useIsFocused();
    const { isFocused: isTabShown } = useContext(AppPagerPageContext);
    const [isAppLocked] = useAppIsLockedAtom();
    const hostDocument = useHostDocument();
    const themeColors = useTradingViewSettingsThemeColors();
    const controlsSlot = useContext(TradingViewNativeMultiChartControlsContext);
    const layoutsController = useContext(TradingViewNativeLayoutsContext);
    const [storedChartSettings, setStoredChartSettings] = chartSettingsState;
    const [indicatorSettings, setIndicatorSettings] = indicatorSettingsState;
    const normalizedChartSettings = useMemo(
      () => normalizeTradingViewNativeChartSettings(storedChartSettings),
      [storedChartSettings],
    );
    const chartSettings = useMemo(
      () =>
        resolveTradingViewNativeChartThemeColors(
          normalizedChartSettings,
          themeColors,
          defaultBackgroundColor,
        ),
      [defaultBackgroundColor, normalizedChartSettings, themeColors],
    );
    const onPriceUpdateRef = useRef(onPriceUpdate);
    const realtimePointRef = useRef<{ c: number; t: number } | undefined>(
      undefined,
    );
    const pendingCalendarViewportTargetRef = useRef<{
      dataProviderKey: string;
      interval: ITradingViewNativeChartInterval;
      target: ITradingViewNativeViewportTarget;
    } | null>(null);
    const [chartWidth, setChartWidth] = useState(0);
    const [chartAreaWidth, setChartAreaWidth] = useState(0);
    const [chartHeight, setChartHeight] = useState(0);
    const [isCrosshairVisible, setIsCrosshairVisible] = useState(false);
    const [subIndicatorCalculationCache] = useState(() =>
      createTradingViewNativeSubIndicatorCalculationCache(),
    );
    const normalizedIndicatorSettings = useMemo(
      () => normalizeTradingViewNativeIndicatorSettings(indicatorSettings),
      [indicatorSettings],
    );
    const indicatorSettingsValue = useMemo(
      () =>
        localizeTradingViewNativeIndicatorSettingsValue(
          getTradingViewNativeIndicatorSettingsValue(
            normalizedIndicatorSettings,
          ),
          intl,
        ),
      [intl, normalizedIndicatorSettings],
    );
    const mainIndicatorSettingsSnapshot = useMemo(
      () => ({
        schemaVersion: normalizedIndicatorSettings.schemaVersion,
        mainIndicators: normalizedIndicatorSettings.mainIndicators,
        subIndicators: [],
      }),
      [
        normalizedIndicatorSettings.mainIndicators,
        normalizedIndicatorSettings.schemaVersion,
      ],
    );
    const subIndicatorSettingsSnapshot = useMemo(
      () => ({
        schemaVersion: normalizedIndicatorSettings.schemaVersion,
        mainIndicators: [],
        subIndicators: normalizedIndicatorSettings.subIndicators,
      }),
      [
        normalizedIndicatorSettings.schemaVersion,
        normalizedIndicatorSettings.subIndicators,
      ],
    );
    const activeMainIndicatorValues = useMemo(
      () =>
        getTradingViewNativeActiveMainIndicators(mainIndicatorSettingsSnapshot),
      [mainIndicatorSettingsSnapshot],
    );
    const unresolvedMainIndicatorSettings = useMemo(
      () =>
        getTradingViewNativeMainIndicatorSettings(
          mainIndicatorSettingsSnapshot,
        ),
      [mainIndicatorSettingsSnapshot],
    );
    const mainIndicatorSettings = useMemo(
      () =>
        resolveTradingViewNativeMainIndicatorThemeColors(
          unresolvedMainIndicatorSettings,
          themeColors,
        ),
      [themeColors, unresolvedMainIndicatorSettings],
    );
    const mainIndicatorSettingsKey = useMemo(
      () => stableStringify(mainIndicatorSettings),
      [mainIndicatorSettings],
    );
    const mobileAxes = useMobileChartAxes();
    const unresolvedSubIndicatorInstances = useMemo(
      () =>
        getTradingViewNativeSubIndicatorInstances(subIndicatorSettingsSnapshot),
      [subIndicatorSettingsSnapshot],
    );
    const subIndicatorInstances = useMemo(
      () =>
        resolveTradingViewNativeSubIndicatorThemeColors(
          unresolvedSubIndicatorInstances,
          themeColors,
        ),
      [themeColors, unresolvedSubIndicatorInstances],
    );
    const visiblePaneInstances = useMemo(
      () =>
        subIndicatorInstances.filter(
          isTradingViewNativeSubIndicatorPaneVisible,
        ),
      [subIndicatorInstances],
    );
    const selectableInstances = mobileAxes
      ? visiblePaneInstances
      : subIndicatorInstances;
    const activeIndicatorValues = useMemo(() => {
      const values = new Set<string>(activeMainIndicatorValues);
      selectableInstances.forEach((instance) => {
        if (instance.isVisible !== false) {
          values.add(instance.indicator);
        }
      });
      return values;
    }, [activeMainIndicatorValues, selectableInstances]);
    const { mainIndicators, subIndicators } = useMemo(
      () => getIndicatorSections(getAppNativeIndicators(activeIndicatorValues)),
      [activeIndicatorValues],
    );
    // Every control that turns sub-indicators on counts panes, like the save
    // in `updateTradingViewNativeIndicatorActiveState` does.
    const subIndicatorPaneCounts = useMemo(
      () => getTradingViewNativeSubIndicatorPaneCounts(selectableInstances),
      [selectableInstances],
    );
    const canToggleIndicatorOn = useCallback(
      (indicatorValue: string) =>
        canToggleTradingViewNativeIndicatorOn({
          indicatorValue,
          activeIndicatorValues,
          maxSelectableSubIndicatorCount,
          subIndicatorPaneCounts,
        }),
      [
        activeIndicatorValues,
        maxSelectableSubIndicatorCount,
        subIndicatorPaneCounts,
      ],
    );
    useLayoutEffect(() => {
      onPriceUpdateRef.current = onPriceUpdate;
    }, [onPriceUpdate]);
    const handleRealtimePoint = useCallback(
      (point: { c: number; t: number }) => {
        realtimePointRef.current = point;
        onPriceUpdateRef.current?.({
          price: point.c,
          receivedAt: Date.now(),
          source: 'realtime',
          timestamp: point.t,
        });
      },
      [],
    );
    const {
      calendarAvailableTimeRange,
      dataProviderKey,
      dataState,
      getVisibleTimeRange,
      intervalConfig,
      handleHistoryBoundaryPrefetch,
      handleIntervalChange,
      handleRetry,
      handleViewportTargetChange,
      // The chart's own candles and what goes with them. The chart shows them
      // once compared symbols have their interval too, see below.
      ...loadedChartView
    } = useTradingViewNativeKLine({
      active,
      hostDocument,
      // iOS shows the fullscreen chart on a page over this one.
      isCovered:
        isAppLocked ||
        (!(isPageFocused && isTabShown) && !isNativeChartFullscreen),
      onRealtimePoint: handleRealtimePoint,
      panelId,
      source,
      storageNamespace,
    });
    const isMarketDetail = nativeChartDisplayMode === 'marketDetail';
    const isCompactDisplayMode = nativeChartDisplayMode === 'compact';
    // TradingView's Compare: other symbols drawn beside the chart's own, on
    // desktop layouts whose host offers some.
    const isCompareEnabled =
      Boolean(compareSymbolProvider) &&
      nativeControlsLayoutMode === 'desktop' &&
      !isCompactDisplayMode &&
      !platformEnv.isNative;
    const compareState = useTradingViewNativeCompareSymbols({
      enabled: isCompareEnabled,
      storageKey: getTradingViewNativeCompareStorageKey({
        namespace: storageNamespace,
        panelId,
      }),
    });
    const mainSourceKey = getTradingViewNativeSourceKey(source);
    // The chart's own symbol is not compared with itself.
    const chartCompareSymbols = useMemo(
      () =>
        compareState.symbols.filter((symbol) => symbol.key !== mainSourceKey),
      [compareState.symbols, mainSourceKey],
    );
    const activeKLineInterval = useMemo(
      () => getTradingViewNativeKLineInterval(intervalConfig.activeInterval),
      [intervalConfig.activeInterval],
    );
    const loadedCompareSeriesData = useTradingViewNativeCompareSeries({
      activeInterval: activeKLineInterval,
      displayedInterval: loadedChartView.displayedInterval,
      hostDocument,
      mainPoints: loadedChartView.points,
      symbols: chartCompareSymbols,
    });
    const {
      candleIntervalSeconds,
      candleTimeMode,
      chartPictureVersion,
      chartType: automaticChartType,
      compareSeriesData,
      displayedInterval,
      handleViewportRequestApplied,
      handleVisiblePointRangeChange,
      isShowingRecentChartData,
      isSwitchingInterval,
      loadDrawingHistory,
      points,
      viewportRequest,
    } = useTradingViewNativeCompareIntervalHandoff({
      seriesKey: dataProviderKey,
      symbols: chartCompareSymbols,
      view: { ...loadedChartView, compareSeriesData: loadedCompareSeriesData },
    });
    // Compared symbols load after the chart's own candles. An opened layout
    // waits for them too, or their lines would fill in on screen and move the
    // panes or the percent scale.
    const isCompareLoading =
      isCompareEnabled &&
      points.length > 0 &&
      (!compareState.isReady ||
        isTradingViewNativeCompareLoading({
          seriesData: compareSeriesData,
          symbols: chartCompareSymbols,
        }));
    const chartType = useMemo(
      () =>
        resolveTradingViewNativeChartType({
          automaticChartType,
          preference: normalizedChartSettings.chartType,
        }),
      [automaticChartType, normalizedChartSettings.chartType],
    );
    const primarySeriesPoints = useMemo(
      () => getTradingViewNativePrimarySeriesPoints({ chartType, points }),
      [chartType, points],
    );
    const timeAxisHeight = isCompactDisplayMode
      ? TRADING_VIEW_NATIVE_COMPACT_TIME_AXIS_HEIGHT
      : TRADING_VIEW_NATIVE_TIME_AXIS_HEIGHT;
    const showMainIndicators =
      !isCompactDisplayMode || showCompactMainIndicators;
    const indicatorSeries = useMemo(
      () =>
        showMainIndicators
          ? buildTradingViewNativeIndicatorSeries({
              activeIndicatorValues: activeMainIndicatorValues,
              indicatorSettings: mainIndicatorSettings,
              points: primarySeriesPoints,
            })
          : [],
      [
        activeMainIndicatorValues,
        mainIndicatorSettings,
        primarySeriesPoints,
        showMainIndicators,
      ],
    );
    const visibleSubIndicatorInstances = useMemo(
      () =>
        isCompactDisplayMode
          ? []
          : visiblePaneInstances.map(
              resolveTradingViewNativeSubIndicatorInstance,
            ),
      [isCompactDisplayMode, visiblePaneInstances],
    );
    const visibleSubIndicatorCount = visibleSubIndicatorInstances.length;
    const subIndicatorCalculationEntries = useMemo(
      () =>
        calculateTradingViewNativeSubIndicatorsWithCache({
          cache: subIndicatorCalculationCache,
          instances: visibleSubIndicatorInstances,
          points: primarySeriesPoints,
          // Stock feeds send zero volume for bars they have no volume for,
          // such as after hours. Elsewhere zero can mean nothing traded.
          zeroVolumeIsMissing: source.kind === 'stock',
        }),
      [
        primarySeriesPoints,
        source.kind,
        subIndicatorCalculationCache,
        visibleSubIndicatorInstances,
      ],
    );
    const builtSubIndicatorPanes = useMemo(
      () =>
        buildTradingViewNativeSubIndicatorRenderPanes(
          subIndicatorCalculationEntries,
        ),
      [subIndicatorCalculationEntries],
    );
    const candleLabels = useMemo(
      () => ({
        close: intl.formatMessage({
          id: ETranslations.market_close_abbr,
        }),
        high: intl.formatMessage({
          id: ETranslations.market_high_abbr,
        }),
        low: intl.formatMessage({
          id: ETranslations.market_low_abbr,
        }),
        open: intl.formatMessage({
          id: ETranslations.market_open_abbr,
        }),
        // Short names, so the summary window covers few candles.
        dataPanel: {
          amplitude: intl.formatMessage({
            id: ETranslations.market_chart_candle_summary_amplitude__title,
          }),
          change: intl.formatMessage({
            id: ETranslations.market_chart_candle_summary_change__title,
          }),
          changePercent: intl.formatMessage({
            id: ETranslations.market_chart_candle_summary_change_percent__title,
          }),
          close: intl.formatMessage({
            id: ETranslations.market_chart_candle_summary_close__title,
          }),
          high: intl.formatMessage({
            id: ETranslations.market_chart_candle_summary_high__title,
          }),
          low: intl.formatMessage({
            id: ETranslations.market_chart_candle_summary_low__title,
          }),
          open: intl.formatMessage({
            id: ETranslations.market_chart_candle_summary_open__title,
          }),
          price: intl.formatMessage({ id: ETranslations.global_price }),
          time: intl.formatMessage({ id: ETranslations.global_time }),
          volume: intl.formatMessage({
            id: ETranslations.market_chart_candle_summary_volume__title,
          }),
        },
      }),
      [intl],
    );
    const sourceCoin = source.kind === 'hyperliquid' ? source.coin : undefined;
    useImperativeHandle(candlesRef, () => points, [points]);
    const latestPoint = points[points.length - 1];
    const latestPrice = latestPoint?.c;
    const priceAxisDecimalPlaces = useMemo(() => {
      if (source.kind !== 'hyperliquid') return undefined;
      if (
        priceDecimalPlaces === undefined ||
        latestPrice === undefined ||
        !Number.isFinite(latestPrice) ||
        latestPrice < 1 ||
        isSpotInstrument(sourceCoin)
      ) {
        // Preserve spot and sub-dollar precision instead of applying the perp display scale.
        return priceDecimalPlaces;
      }
      return Math.min(
        priceDecimalPlaces,
        getDisplayPriceScaleDecimals(latestPrice),
      );
    }, [latestPrice, priceDecimalPlaces, source.kind, sourceCoin]);
    // Inherited panes follow whatever precision the main axis formats with.
    const subIndicatorPricePrecision =
      priceAxisDecimalPlaces ??
      priceDecimalPlaces ??
      getTradingViewNativeDefaultPriceDecimalPlaces(latestPrice);
    const subIndicatorPanes = useMemo(
      () =>
        applyTradingViewNativeSubIndicatorDisplayPrecision(
          builtSubIndicatorPanes,
          subIndicatorPricePrecision,
        ),
      [builtSubIndicatorPanes, subIndicatorPricePrecision],
    );
    const compareRenderData = useTradingViewNativeCompareRenderData({
      candleIntervalSeconds,
      chartHeight,
      getLegendLabels: compareSymbolProvider?.getLegendLabels,
      mainPoints: primarySeriesPoints,
      seriesData: compareSeriesData,
      symbols: chartCompareSymbols,
      themeColors,
    });
    const chartSubIndicatorPanes = useMemo(
      () =>
        compareRenderData.panes.length
          ? [...subIndicatorPanes, ...compareRenderData.panes]
          : subIndicatorPanes,
      [compareRenderData.panes, subIndicatorPanes],
    );
    const {
      add: addCompareSymbol,
      remove: removeCompareSymbol,
      setHidden: setCompareSymbolHidden,
      setMode: setCompareSymbolMode,
    } = compareState;
    const handleCompareLegendAction = useCallback(
      (action: ITradingViewNativeCompareLegendAction) => {
        if (action.type === 'remove') {
          removeCompareSymbol(action.key);
        } else if (action.type === 'toggleHidden') {
          const symbol = compareState.symbols.find(
            (item) => item.key === action.key,
          );
          if (symbol) {
            setCompareSymbolHidden(action.key, !symbol.hidden);
          }
        } else {
          setCompareSymbolMode(action.key, action.mode);
        }
      },
      [
        compareState.symbols,
        removeCompareSymbol,
        setCompareSymbolHidden,
        setCompareSymbolMode,
      ],
    );
    const handleCompareSymbolsPress = useCallback(() => {
      if (!compareSymbolProvider) {
        return;
      }
      // Loaded on first use; most charts never open it.
      void import('./compare/TradingViewNativeCompareDialog').then(
        ({ showTradingViewNativeCompareDialog }) =>
          showTradingViewNativeCompareDialog({
            title: intl.formatMessage({
              id: ETranslations.market_chart_compare__title,
            }),
            hostDocument,
            mainSourceKey,
            onAdd: addCompareSymbol,
            onRemove: removeCompareSymbol,
            provider: compareSymbolProvider,
            symbols: compareState.symbols,
            maxSymbols: TRADING_VIEW_NATIVE_MAX_COMPARE_SYMBOLS,
          }),
      );
    }, [
      addCompareSymbol,
      compareState.symbols,
      compareSymbolProvider,
      hostDocument,
      intl,
      mainSourceKey,
      removeCompareSymbol,
    ]);
    const latestPriceTimestamp = latestPoint?.t;
    const sourceEnvironment =
      source.kind === 'hyperliquid' ? source.environment : undefined;
    const sourceNetworkId =
      source.kind === 'market' ? source.networkId : undefined;
    const sourceRealtime =
      source.kind === 'market' ? source.realtime : undefined;
    const sourceSymbol = source.kind === 'market' ? source.symbol : undefined;
    const sourceTokenAddress =
      source.kind === 'market' ? source.tokenAddress : undefined;
    // Averaged candle closes can carry more decimals than a traded price, so the
    // latest price uses the same precision as the axis.
    const currentPriceLabelDecimalPlaces =
      priceAxisDecimalPlaces ?? priceDecimalPlaces;
    const currentPriceLabel = useMemo(
      () =>
        getTradingViewNativeCurrentPriceLabel(
          primarySeriesPoints,
          currentPriceLabelDecimalPlaces,
        ),
      [currentPriceLabelDecimalPlaces, primarySeriesPoints],
    );
    const accountMarks = useTradingViewNativeAccountMarks({
      context: accountMarksContext,
      from: points[0]?.t,
      to: latestPoint ? latestPoint.t + candleIntervalSeconds : undefined,
    });
    const chartComponentsWithAccountMarks = useMemo(
      () => [...(chartComponents ?? []), ...accountMarks],
      [accountMarks, chartComponents],
    );
    const chartComponentRenderNodes = useTradingViewNativeChartComponents({
      chartComponents: chartComponentsWithAccountMarks,
      previousClose,
      referenceLineColor:
        themeColors[TRADING_VIEW_NATIVE_THEME_COLORS.referenceLine],
      // Only opted-in charts draw the line, and the hook itself needs a real
      // close, so no live price can end up labelled "Prev close".
      showPreviousClose:
        enablePreviousClose && normalizedChartSettings.options.previousClose,
    });

    useEffect(() => {
      emitTradingViewNativeDebugEvent({ name: 'chart.mount' });
      return () => {
        emitTradingViewNativeDebugEvent({ name: 'chart.unmount' });
      };
    }, []);

    useEffect(() => {
      emitTradingViewNativeDebugEvent({
        details: {
          coin: sourceCoin,
          environment: sourceEnvironment,
          kind: source.kind,
          networkId: sourceNetworkId,
          providerKey: dataProviderKey,
          realtime: sourceRealtime,
          symbol: sourceSymbol,
          tokenAddress: sourceTokenAddress,
        },
        name: 'source.selected',
      });
    }, [
      dataProviderKey,
      source.kind,
      sourceCoin,
      sourceEnvironment,
      sourceNetworkId,
      sourceRealtime,
      sourceSymbol,
      sourceTokenAddress,
    ]);

    useEffect(() => {
      emitTradingViewNativeDebugEvent({
        details: {
          error: dataState.error
            ? getTradingViewNativeDebugErrorMessage(dataState.error)
            : undefined,
          interval: intervalConfig.activeInterval,
          lastUpdatedAt: dataState.lastUpdatedAt,
          points: points.length,
          providerKey: dataProviderKey,
          status: dataState.status,
        },
        level: getDataStateDebugLevel(dataState.status),
        name: 'data.state',
      });
    }, [
      dataProviderKey,
      dataState.error,
      dataState.lastUpdatedAt,
      dataState.status,
      intervalConfig.activeInterval,
      points.length,
    ]);

    useEffect(() => {
      realtimePointRef.current = undefined;
    }, [candleIntervalSeconds, dataProviderKey]);

    // Candles kept from the last time a Market chart was open are not a loaded
    // price. Market detail takes the first history price as its quote and drops
    // the later ones, so the close of those candles would stay there after the
    // history that replaces them is in.
    const holdsHistoryPrice =
      isShowingRecentChartData && source.kind === 'market';
    useEffect(() => {
      if (
        holdsHistoryPrice ||
        latestPrice === undefined ||
        latestPriceTimestamp === undefined
      ) {
        return;
      }

      const realtimePoint = realtimePointRef.current;
      if (
        realtimePoint?.c === latestPrice &&
        realtimePoint.t === latestPriceTimestamp
      ) {
        return;
      }
      // Read the callback through its ref: a consumer re-creating its callback
      // (a retained route regaining ownership) must not replay an old close.
      onPriceUpdateRef.current?.({
        price: latestPrice,
        receivedAt: Date.now(),
        source: 'history',
        timestamp: latestPriceTimestamp,
      });
      // Also runs when loaded history takes the place of kept candles, which
      // can end on the same price and time.
    }, [holdsHistoryPrice, latestPrice, latestPriceTimestamp]);

    const applyChartInterval = useCallback(
      (
        interval: string,
        options?: {
          skipNextHistoryRequest?: boolean;
        },
      ) => {
        const nextInterval = getTradingViewNativeKLineInterval(interval);
        const fromInterval = intervalConfig.activeInterval;
        if (!nextInterval || nextInterval.value === fromInterval) {
          emitTradingViewNativeDebugEvent({
            details: {
              fromInterval,
              requestedInterval: interval,
              resolvedInterval: nextInterval?.value,
            },
            level: 'warning',
            name: 'interval.change.ignored',
          });
          return undefined;
        }

        emitTradingViewNativeDebugEvent({
          details: {
            fromInterval,
            skipNextHistoryRequest: Boolean(options?.skipNextHistoryRequest),
            toInterval: nextInterval.value,
          },
          name: 'interval.change.requested',
        });
        handleIntervalChange(nextInterval.value, options);
        onIntervalChange?.({
          fromInterval,
          toInterval: nextInterval.value,
        });
        return nextInterval.value;
      },
      [handleIntervalChange, intervalConfig.activeInterval, onIntervalChange],
    );
    // In a split view that syncs intervals, this chart takes the one another
    // panel picked and passes on the one picked here.
    const handleSyncedIntervalChange = useCallback(
      (interval: string) => {
        pendingCalendarViewportTargetRef.current = null;
        applyChartInterval(interval);
      },
      [applyChartInterval],
    );
    const publishSyncedInterval = useMultiChartIntervalSync({
      activeInterval: intervalConfig.activeInterval,
      onSyncedIntervalChange: handleSyncedIntervalChange,
    });
    const changeChartInterval = useCallback(
      (
        interval: string,
        options?: {
          skipNextHistoryRequest?: boolean;
        },
      ) => {
        const appliedInterval = applyChartInterval(interval, options);
        if (appliedInterval) publishSyncedInterval(appliedInterval);
        return appliedInterval;
      },
      [applyChartInterval, publishSyncedInterval],
    );

    const handleChartIntervalChange = useCallback(
      (interval: string) => {
        pendingCalendarViewportTargetRef.current = null;
        const appliedInterval = changeChartInterval(interval);
        if (appliedInterval) onIntervalSelect?.(appliedInterval);
      },
      [changeChartInterval, onIntervalSelect],
    );

    const handleChartTypeChange = useCallback(
      (nextChartType: ITradingViewNativeChartType) => {
        void setStoredChartSettings((currentSettings) => {
          const normalizedCurrentSettings =
            normalizeTradingViewNativeChartSettings(currentSettings);
          if (normalizedCurrentSettings.chartType === nextChartType) {
            return currentSettings;
          }
          return {
            ...normalizedCurrentSettings,
            chartType: nextChartType,
          };
        });
      },
      [setStoredChartSettings],
    );

    const handleIndicatorChange = useCallback(
      (indicator: ITradingViewNativeAnyIndicator, desiredActive: boolean) => {
        void setIndicatorSettings((currentSettings) =>
          updateTradingViewNativeIndicatorActiveState({
            active: desiredActive,
            indicator,
            maxSelectableSubIndicatorCount,
            settings: currentSettings,
            requireVisiblePlots: mobileAxes,
          }),
        );
      },
      [maxSelectableSubIndicatorCount, mobileAxes, setIndicatorSettings],
    );
    const isStandalonePerpsChart =
      platformEnv.isNative &&
      storageNamespace === 'perps' &&
      panelId === undefined;
    const handleQuickBarIndicatorPress = useCallback(
      ({ value }: ITradingViewIndicatorOption) => {
        if (!isTradingViewNativeAnyIndicator(value)) {
          return;
        }
        if (isStandalonePerpsChart) {
          void setIndicatorSettings((current) => {
            const isSelected = isTradingViewNativeIndicator(value)
              ? getTradingViewNativeActiveMainIndicators(current).has(value)
              : getTradingViewNativeSubIndicatorInstances(current).some(
                  (instance) =>
                    instance.indicator === value &&
                    (mobileAxes
                      ? isTradingViewNativeSubIndicatorPaneVisible(instance)
                      : instance.isVisible !== false),
                );
            return updateTradingViewNativeIndicatorActiveState({
              active: !isSelected,
              indicator: value,
              maxSelectableSubIndicatorCount,
              settings: current,
              requireVisiblePlots: mobileAxes,
            });
          });
          return;
        }
        handleIndicatorChange(value, !activeIndicatorValues.has(value));
      },
      [
        activeIndicatorValues,
        handleIndicatorChange,
        isStandalonePerpsChart,
        maxSelectableSubIndicatorCount,
        mobileAxes,
        setIndicatorSettings,
      ],
    );
    const handleIndicatorSelectionConfirm = useCallback(
      ({
        activeIndicatorValues: selectedIndicatorValues,
        replaceMainIndicators,
        replaceSubIndicators,
      }: ITradingViewNativeIndicatorSelection) => {
        return setIndicatorSettings((currentSettings) =>
          reconcileTradingViewNativeIndicatorActiveState({
            activeIndicatorValues: selectedIndicatorValues,
            replaceMainIndicators,
            replaceSubIndicators,
            settings: currentSettings,
            requireVisiblePlots: mobileAxes,
          }),
        );
      },
      [mobileAxes, setIndicatorSettings],
    );
    const handleExitFullscreen = useCallback(() => {
      if (isNativeChartFullscreen) {
        onNativeChartFullscreenChange?.(false);
      }
    }, [isNativeChartFullscreen, onNativeChartFullscreenChange]);
    const pendingIndicatorSettingsRef = useRef<{
      dataProviderKey: string;
      indicator?: ITradingViewNativeAnyIndicator;
      storageNamespace: ITradingViewNativeProps['storageNamespace'];
    }>(undefined);
    const openMobileIndicatorSettings = useCallback(
      (indicator?: ITradingViewNativeAnyIndicator) => {
        const params = {
          screen: EModalMarketRoutes.MarketIndicatorSettings,
          params: {
            storageNamespace: storageNamespace ?? 'market',
            indicatorId: indicator,
          },
        };
        if (
          pushTradingViewNativeFullscreenModal(EModalRoutes.MarketModal, params)
        )
          return;
        navigation.pushModal(EModalRoutes.MarketModal, params);
      },
      [navigation, storageNamespace],
    );
    useEffect(() => {
      const pending = pendingIndicatorSettingsRef.current;
      if (!pending) {
        return;
      }
      if (
        pending.dataProviderKey !== dataProviderKey ||
        pending.storageNamespace !== storageNamespace ||
        nativeControlsLayoutMode === 'desktop'
      ) {
        pendingIndicatorSettingsRef.current = undefined;
        return;
      }
      if (isNativeChartFullscreen) {
        return;
      }
      // Let the fullscreen host's layout-effect teardown commit before navigation.
      const frame = requestAnimationFrame(() => {
        if (pendingIndicatorSettingsRef.current !== pending) {
          return;
        }
        pendingIndicatorSettingsRef.current = undefined;
        openMobileIndicatorSettings(pending.indicator);
      });
      return () => cancelAnimationFrame(frame);
    }, [
      dataProviderKey,
      isNativeChartFullscreen,
      nativeControlsLayoutMode,
      openMobileIndicatorSettings,
      storageNamespace,
    ]);
    const [fullscreenIndicatorPanel, setFullscreenIndicatorPanel] = useState<{
      id: number;
      indicator?: ITradingViewNativeAnyIndicator;
    } | null>(null);
    const fullscreenIndicatorPanelIdRef = useRef(0);
    // The panel belongs to the fullscreen session that opened it.
    if (!isNativeChartFullscreen && fullscreenIndicatorPanel) {
      setFullscreenIndicatorPanel(null);
    }
    const isFullscreenIndicatorPanelOpen = fullscreenIndicatorPanel !== null;
    const defaultIndicatorSettingsValue = useMemo(
      () =>
        isFullscreenIndicatorPanelOpen
          ? localizeTradingViewNativeIndicatorSettingsValue(
              createTradingViewNativeIndicatorSettingsValue(),
              intl,
            )
          : undefined,
      [intl, isFullscreenIndicatorPanelOpen],
    );
    const handleFullscreenIndicatorSave = useCallback(
      (indicator: ITradingViewIndicatorSettingsItem) => {
        const updater = createMobileIndicatorSettingsUpdater(
          indicatorSettingsValue,
          indicator,
        );
        if (!updater) {
          return;
        }
        return setIndicatorSettings(updater);
      },
      [indicatorSettingsValue, setIndicatorSettings],
    );
    const handleFullscreenIndicatorPanelClose = useCallback(() => {
      setFullscreenIndicatorPanel(null);
    }, []);
    const openFullscreenIndicatorPanel = useCallback(
      (indicator?: ITradingViewNativeAnyIndicator) => {
        fullscreenIndicatorPanelIdRef.current += 1;
        setFullscreenIndicatorPanel({
          id: fullscreenIndicatorPanelIdRef.current,
          indicator,
        });
      },
      [],
    );
    const handleFullscreenIndicatorPanelOpen = useCallback(() => {
      openFullscreenIndicatorPanel();
    }, [openFullscreenIndicatorPanel]);
    const handleIndicatorSettingsPress = useCallback(
      (indicator?: ITradingViewNativeAnyIndicator, instanceId?: string) => {
        if (nativeControlsLayoutMode !== 'desktop') {
          pendingIndicatorSettingsRef.current = undefined;
          // Native fullscreen edits in place: a modal route would leave
          // fullscreen on Android and rotate to portrait on iOS.
          if (isNativeChartFullscreen && platformEnv.isNative) {
            openFullscreenIndicatorPanel(indicator);
            return;
          }
          if (isNativeChartFullscreen) {
            pendingIndicatorSettingsRef.current = {
              dataProviderKey,
              indicator,
              storageNamespace,
            };
            handleExitFullscreen();
          } else {
            openMobileIndicatorSettings(indicator);
          }
          return;
        }
        showTradingViewNativeIndicatorSettingsDialog({
          displayMode: 'full',
          hostDocument,
          // The pressed pane's own entry when its indicator has several.
          initialIndicatorId: instanceId ?? indicator,
          intl,
          storageNamespace,
          onConfirm: (nextValue) => setIndicatorSettings(nextValue),
          value: indicatorSettingsValue,
        });
      },
      [
        dataProviderKey,
        handleExitFullscreen,
        hostDocument,
        indicatorSettingsValue,
        intl,
        isNativeChartFullscreen,
        nativeControlsLayoutMode,
        openFullscreenIndicatorPanel,
        openMobileIndicatorSettings,
        setIndicatorSettings,
        storageNamespace,
      ],
    );

    const getCalendarInitialTimeRange = useCallback(
      () =>
        buildTradingViewNativeCalendarInitialTimeRange({
          interval: intervalConfig.activeInterval,
          // With no candle in view there is no range to open on. The time
          // range then starts on today, and going to it shows candles again.
          visibleRange: getVisibleTimeRange({ requireCandleInView: true }),
        }),
      [getVisibleTimeRange, intervalConfig.activeInterval],
    );

    const handleCalendarPanelSubmit = useCallback(
      (payload: ICalendarPanelSubmitPayload) => {
        const target: ITradingViewNativeViewportTarget =
          payload.panel === 'goToDate'
            ? {
                kind: 'timeRange',
                ...buildTradingViewNativeGoToDateTimeRange({
                  timestamp: payload.timestamp,
                  visibleRange: getVisibleTimeRange(),
                }),
              }
            : {
                kind: 'timeRange',
                from: payload.from,
                to: payload.to,
              };
        if (target.kind === 'timeRange') {
          const targetInterval = getTradingViewNativeKLineIntervalForTimeRange({
            chartWidth,
            currentInterval: intervalConfig.activeInterval,
            intervals: intervalConfig.intervals,
            from: target.from,
            to: target.to,
          });
          if (targetInterval.value !== intervalConfig.activeInterval) {
            pendingCalendarViewportTargetRef.current = {
              dataProviderKey,
              interval: targetInterval.value,
              target,
            };
            changeChartInterval(targetInterval.value, {
              skipNextHistoryRequest: true,
            });
            return;
          }
        }

        pendingCalendarViewportTargetRef.current = null;
        void handleViewportTargetChange(target);
      },
      [
        changeChartInterval,
        chartWidth,
        dataProviderKey,
        getVisibleTimeRange,
        handleViewportTargetChange,
        intervalConfig.activeInterval,
        intervalConfig.intervals,
      ],
    );

    useEffect(() => {
      const pendingTarget = pendingCalendarViewportTargetRef.current;
      if (
        !pendingTarget ||
        pendingTarget.dataProviderKey !== dataProviderKey ||
        pendingTarget.interval !== intervalConfig.activeInterval
      ) {
        return;
      }

      pendingCalendarViewportTargetRef.current = null;
      void handleViewportTargetChange(pendingTarget.target);
    }, [
      dataProviderKey,
      handleViewportTargetChange,
      intervalConfig.activeInterval,
    ]);

    useEffect(() => {
      pendingCalendarViewportTargetRef.current = null;
    }, [dataProviderKey]);

    useEffect(() => {
      onDataStateChange?.(dataState);
    }, [dataState, onDataStateChange]);

    useEffect(() => {
      onNativeSubIndicatorCountChange?.(visibleSubIndicatorCount);
    }, [onNativeSubIndicatorCountChange, visibleSubIndicatorCount]);

    const indicatorLabelSize = mobileControlsAppearance?.denseIndicators
      ? '$bodySm'
      : '$bodyMd';
    const priceAxisFontSize = mobileAxes
      ? getFontSize('$bodyXs')
      : PRICE_AXIS_FONT_SIZE_BY_MODE[nativeChartDisplayMode ?? 'default'];
    let timeAxisFontSize =
      isCompactDisplayMode || isMarketDetail
        ? TRADING_VIEW_NATIVE_COMPACT_TIME_AXIS_FONT_SIZE
        : undefined;
    if (mobileAxes) {
      timeAxisFontSize = priceAxisFontSize;
    }
    const isMobileControlsLayout = nativeControlsLayoutMode !== 'desktop';
    const nativeIndicatorQuickBar = useMemo(
      () =>
        showNativeIndicatorQuickBar &&
        isMobileControlsLayout &&
        !isCompactDisplayMode ? (
          <TradingViewIndicatorQuickBar
            backgroundColor={defaultBackgroundColor}
            activeIndicatorValues={activeIndicatorValues}
            dense={mobileControlsAppearance?.denseIndicators}
            labelSize={mobileAxes ? indicatorLabelSize : undefined}
            selectedFontWeight={mobileAxes ? '600' : undefined}
            itemGap={mobileAxes ? '$5' : undefined}
            mainIndicators={mainIndicators}
            subIndicators={subIndicators}
            canToggleIndicatorOn={canToggleIndicatorOn}
            onIndicatorPress={handleQuickBarIndicatorPress}
            settingsControl={
              <IconButton
                testID="trading-view-native-indicator-settings-trigger"
                size="small"
                variant="tertiary"
                icon="ChartTrending2Outline"
                iconSize={
                  mobileControlsAppearance?.denseIndicators ? '$4' : '$5'
                }
                width="$10"
                height={TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT}
                accessibilityLabel={intl.formatMessage({
                  id: ETranslations.market_indicators,
                })}
                onPress={() => handleIndicatorSettingsPress()}
              />
            }
          />
        ) : null,
      [
        activeIndicatorValues,
        canToggleIndicatorOn,
        defaultBackgroundColor,
        handleIndicatorSettingsPress,
        handleQuickBarIndicatorPress,
        intl,
        isCompactDisplayMode,
        isMobileControlsLayout,
        mainIndicators,
        mobileAxes,
        indicatorLabelSize,
        mobileControlsAppearance,
        showNativeIndicatorQuickBar,
        subIndicators,
      ],
    );
    // Native fullscreen moves the quick bar into a column beside the price axis.
    const showFullscreenIndicatorRail =
      Boolean(isNativeChartFullscreen) &&
      platformEnv.isNative &&
      nativeIndicatorQuickBar !== null;
    useEffect(() => {
      onNativeIndicatorQuickBarChange?.(
        resolveTradingViewNativeIndicatorQuickBarState({
          isAvailabilityResolved: true,
          // Native fullscreen layers cover the intact inline chart and quick bar.
          quickBar:
            isNativeChartFullscreen && !platformEnv.isNative
              ? null
              : nativeIndicatorQuickBar,
        }),
      );
    }, [
      isNativeChartFullscreen,
      nativeIndicatorQuickBar,
      onNativeIndicatorQuickBarChange,
    ]);
    useEffect(
      () => () => {
        onNativeIndicatorQuickBarChange?.({
          status: 'loading',
          quickBar: null,
        });
      },
      [onNativeIndicatorQuickBarChange],
    );
    const handleChartAreaLayout = useCallback(
      ({ height, width }: LayoutRectangle) => {
        const nextChartHeight = Math.round(height);
        const nextChartAreaWidth = Math.round(width);
        if (nextChartHeight > 0) {
          setChartHeight((currentChartHeight) =>
            currentChartHeight === nextChartHeight
              ? currentChartHeight
              : nextChartHeight,
          );
        }
        if (nextChartAreaWidth > 0) {
          setChartAreaWidth((currentChartAreaWidth) =>
            currentChartAreaWidth === nextChartAreaWidth
              ? currentChartAreaWidth
              : nextChartAreaWidth,
          );
        }
      },
      [],
    );
    const handleMobileFullscreenToggle = useCallback(() => {
      onNativeChartFullscreenChange?.(!isNativeChartFullscreen);
    }, [isNativeChartFullscreen, onNativeChartFullscreenChange]);
    const showChartLoadingMask =
      isPricePrecisionLoading ||
      (points.length === 0 &&
        dataState.status !== 'error' &&
        dataState.status !== 'empty');
    const priceAxisWidth =
      chartWidth > 0 ? Math.max(chartAreaWidth - chartWidth, 0) : 0;
    const mobileSettingsControl = useMemo(
      () =>
        isMobileControlsLayout &&
        enableNativeChartSettings &&
        nativeChartSettingsInToolbar ? (
          // The wrapper stays in fullscreen: without a toolbar control the chart
          // type and indicator actions would take over the toolbar.
          <XStack alignItems="center" gap="$1" flexShrink={0}>
            {isNativeChartFullscreen ? null : (
              <TradingViewNativeChartSettingsButton
                storageNamespace={storageNamespace}
                placement="toolbar"
                priceAxisWidth={priceAxisWidth}
                enablePreviousClose={enablePreviousClose}
                enableNavigationButtons={!isCompactDisplayMode}
                isChartSwitchDisabled={isChartSwitchDisabled}
                onChartSwitch={onChartSwitch}
              />
            )}
            {/* Page controls stay with the page. An Android owner only learns
                about fullscreen once the layer is shown, after it has drawn. */}
            {isNativeChartFullscreen && platformEnv.isNative
              ? null
              : mobileToolbarExtra}
          </XStack>
        ) : undefined,
      [
        enableNativeChartSettings,
        enablePreviousClose,
        isChartSwitchDisabled,
        isCompactDisplayMode,
        isMobileControlsLayout,
        isNativeChartFullscreen,
        mobileToolbarExtra,
        nativeChartSettingsInToolbar,
        onChartSwitch,
        priceAxisWidth,
        storageNamespace,
      ],
    );
    // A remounted Skia canvas paints an empty frame, then draws the price axis
    // with a fallback typeface until its own resolves. The native chart swaps
    // its runtime in place on an interval change, so only web keys on it.
    const chartSessionKey = platformEnv.isNative
      ? dataProviderKey
      : `${dataProviderKey}:${candleIntervalSeconds}`;
    const [chartAvailability, setChartAvailability] = useState({
      key: chartSessionKey,
      unavailable: false,
    });
    if (chartAvailability.key !== chartSessionKey) {
      setChartAvailability({ key: chartSessionKey, unavailable: false });
    }
    const isChartUnavailable =
      chartAvailability.key === chartSessionKey &&
      chartAvailability.unavailable;
    const handleChartUnavailable = useCallback(
      () => setChartAvailability({ key: chartSessionKey, unavailable: true }),
      [chartSessionKey],
    );
    // The frame's report can wait for a busy JS thread, so it carries the flag
    // of the render that drew it.
    const handleChartDrawn = useCallback(
      (drawnAt: number) =>
        onChartShown?.({
          isKeptData: isShowingRecentChartData,
          shownAt: drawnAt,
        }),
      [isShowingRecentChartData, onChartShown],
    );
    const chartRuntimeRef = useMemo<ITradingViewNativeChartProps['runtimeRef']>(
      () => ({ current: null }),
      // Native interval changes reset the viewport without remounting the canvas.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [chartSessionKey],
    );

    // Drawings belong to the token in the open layout, so split-view panels
    // showing the same one share them.
    const drawingStorageKey = getTradingViewNativeLayoutDrawingKey({
      dataProviderKey,
      layoutId,
      storageNamespace,
    });
    // A drawing color saved as a theme token is shown as the theme has it now.
    const restoreDrawingColor = useCallback(
      (color: string) =>
        getTradingViewSettingsThemeColorHex(color, themeColors),
      [themeColors],
    );
    // Pane order and heights follow the indicator settings they arrange: one
    // set per namespace, plus one per split-view panel.
    const indicatorPanesStorageKey = `${storageNamespace ?? 'market'}${
      panelId ? `:panel:${panelId}` : ''
    }`;
    // Outlives the chart, which web remounts on every interval change, so the
    // new chart keeps the user's pane heights from its first frame.
    const [indicatorPanesCache] = useState<IIndicatorPanePreferencesCache>(
      () => new Map(),
    );
    const chartArea = (
      <TradingViewNativeChartArea
        inset={isMarketDetail ? mobileControlsPaddingHorizontal : undefined}
        onSizeChange={handleChartAreaLayout}
      >
        <TradingViewNativeChart
          key={chartSessionKey}
          enableDrawings={
            enableDrawings &&
            !isCompactDisplayMode &&
            storageNamespace !== 'swap'
          }
          drawingToolsCollapse={drawingToolsCollapse}
          enableNavigationControls={!isCompactDisplayMode}
          drawingStorageKey={drawingStorageKey}
          indicatorPanesStorageKey={indicatorPanesStorageKey}
          indicatorPanesCache={indicatorPanesCache}
          loadDrawingHistory={loadDrawingHistory}
          restoreDrawingColor={restoreDrawingColor}
          prioritizePageScroll={
            prioritizePageScroll && !isNativeChartFullscreen
          }
          runtimeRef={chartRuntimeRef}
          candleIntervalSeconds={candleIntervalSeconds}
          candleTimeMode={candleTimeMode}
          chartComponents={chartComponentRenderNodes}
          compareMainSeriesLabel={
            compareRenderData.series.length
              ? (compareMainSymbolLabel ??
                getTradingViewNativeSourceLabel(source))
              : undefined
          }
          compareSeries={
            compareRenderData.series.length
              ? compareRenderData.series
              : undefined
          }
          onCompareLegendAction={
            isCompareEnabled ? handleCompareLegendAction : undefined
          }
          compareSymbols={isCompareEnabled ? chartCompareSymbols : undefined}
          onReferenceLineAction={onReferenceLineAction}
          onLiquidationMapHover={onLiquidationMapHover}
          onPriceRangeDrawn={onPriceRangeDrawn}
          chartSettings={chartSettings}
          chartType={forcedChartType ?? chartType}
          chartPictureVersion={chartPictureVersion}
          currentPriceLabel={currentPriceLabel}
          priceAxisDecimalPlaces={priceAxisDecimalPlaces}
          priceDecimalPlaces={priceDecimalPlaces}
          onPriceSelect={onPriceSelect}
          priceSelectionLabel={priceSelectionLabel}
          onInteractionChange={onInteractionChange}
          extendTimeAxisBorderToCanvasEdge={
            extendTimeAxisBorderToCanvasEdge ||
            isCompactDisplayMode ||
            Boolean(platformEnv.isWeb || platformEnv.isDesktop)
          }
          hasVolume={false}
          indicatorSeries={indicatorSeries}
          indicatorSeriesSettingsKey={mainIndicatorSettingsKey}
          initialRightOffset={initialRightOffset}
          initialZoomScale={initialZoomScale}
          defaultPriceRangeScale={clampTradingViewNativePriceRangeScale(
            defaultPriceRangeScale ?? 1,
          )}
          isMobileLayout={isMobileControlsLayout}
          resizesWithSubIndicatorPanes={Boolean(
            (nativeChartGrowsWithSubIndicators ||
              (showNativeIndicatorQuickBar &&
                onNativeIndicatorQuickBarChange)) &&
            !isNativeChartFullscreen,
          )}
          isSwitchingInterval={isSwitchingInterval}
          isLoading={showChartLoadingMask || isCompareLoading}
          locale={intl.locale}
          priceAxisTickCount={
            isCompactDisplayMode
              ? TRADING_VIEW_NATIVE_COMPACT_PRICE_AXIS_TICK_COUNT
              : undefined
          }
          priceAxisFontSize={priceAxisFontSize}
          // A compact chart has no room for the candle's price row; it keeps
          // the full chart's indicator rows.
          marketDetailLayout={isMarketDetail}
          holdToInspect={holdToInspect}
          compactPriceLabels={
            compactPriceLabels ??
            (isCompactDisplayMode ||
              isMarketDetail ||
              (mobileAxes && Boolean(isNativeChartFullscreen)))
          }
          showLegend={showMainIndicators}
          showPriceLegend={!isCompactDisplayMode}
          timeAxisFontSize={timeAxisFontSize}
          timeAxisHeight={timeAxisHeight}
          timeAxisBorderWidth={
            timeAxisBorderWidth ?? (isCompactDisplayMode ? 0.5 : undefined)
          }
          onChartWidthChange={setChartWidth}
          onChartUnavailable={handleChartUnavailable}
          onChartDrawn={
            onChartShown && !showChartLoadingMask ? handleChartDrawn : undefined
          }
          onCrosshairVisibleChange={setIsCrosshairVisible}
          onSubIndicatorSettingsPress={handleIndicatorSettingsPress}
          onViewportRequestApplied={handleViewportRequestApplied}
          onVisiblePointRangeChange={handleVisiblePointRangeChange}
          candleLabels={candleLabels}
          points={primarySeriesPoints}
          lastTradedPrice={latestPrice}
          subIndicatorPanes={chartSubIndicatorPanes}
          testID={testID}
          viewportRequest={viewportRequest}
          zeroVolumeIsMissing={source.kind === 'stock'}
        />
        {!isChartUnavailable && showChartLoadingMask ? (
          <TradingViewChartLoadingMask
            backgroundColor={defaultBackgroundColor}
            testID={testID ? `${testID}-loading` : undefined}
          />
        ) : null}
        {!isChartUnavailable &&
        dataState.status === 'error' &&
        points.length === 0 ? (
          <YStack
            position="absolute"
            top={0}
            right={0}
            bottom={0}
            left={0}
            ai="center"
            jc="center"
            gap="$3"
            bg="$transparent"
            testID={testID ? `${testID}-error` : undefined}
          >
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.global_no_data })}
            </SizableText>
            <Button
              size="small"
              variant="secondary"
              onPress={handleRetry}
              testID={testID ? `${testID}-retry` : undefined}
            >
              {intl.formatMessage({ id: ETranslations.global_retry })}
            </Button>
          </YStack>
        ) : null}
        {!isChartUnavailable &&
        dataState.status === 'empty' &&
        points.length === 0 ? (
          <YStack
            position="absolute"
            top={0}
            right={0}
            bottom={0}
            left={0}
            ai="center"
            jc="center"
            gap="$2"
            bg="$transparent"
            testID={testID ? `${testID}-empty` : undefined}
          >
            <Icon name="ChartLine2Outline" size="$6" color="$iconSubdued" />
            <SizableText size="$bodySm" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.dexmarket_k_line_no_recent_transactions,
              })}
            </SizableText>
          </YStack>
        ) : null}
        {!isChartUnavailable &&
        isMobileControlsLayout &&
        enableNativeChartSettings &&
        !nativeChartSettingsInToolbar &&
        !isNativeChartFullscreen ? (
          <TradingViewNativeChartSettingsButton
            storageNamespace={storageNamespace}
            priceAxisWidth={priceAxisWidth}
            enablePreviousClose={enablePreviousClose}
            enableNavigationButtons={!isCompactDisplayMode}
            isChartSwitchDisabled={isChartSwitchDisabled}
            onChartSwitch={onChartSwitch}
          />
        ) : null}
        {/* The crosshair data panel takes the corner the button sits in. */}
        {!isChartUnavailable &&
        !showChartLoadingMask &&
        isMobileControlsLayout &&
        !isNativeChartFullscreen &&
        !isCrosshairVisible &&
        onNativeChartFullscreenChange ? (
          <TradingViewNativeFullscreenButton
            appearance={mobileControlsAppearance?.fullscreenButton}
            chartHeight={chartHeight}
            isFullscreen={Boolean(isNativeChartFullscreen)}
            onPress={handleMobileFullscreenToggle}
            timeAxisHeight={timeAxisHeight}
            visibleSubIndicatorCount={visibleSubIndicatorCount}
          />
        ) : null}
      </TradingViewNativeChartArea>
    );
    // The export reads the chart as it is at the press, without making the
    // menu render on every new price.
    const chartDataRef = useRef<ITradingViewNativeChartData>({
      points: [],
      indicatorSeries: [],
      subIndicatorPanes: [],
    });
    chartDataRef.current = {
      points: primarySeriesPoints,
      indicatorSeries,
      subIndicatorPanes,
    };
    const exportContextRef = useRef({
      getSourceLabel: layoutsController?.getSourceLabel,
      interval: '',
      source,
      subIndicatorSettings: subIndicatorSettingsSnapshot,
    });
    exportContextRef.current = {
      getSourceLabel: layoutsController?.getSourceLabel,
      // The candles' own interval: a new one shows them only once loaded.
      interval:
        intervalConfig.intervals.find(
          (option) => option.value === displayedInterval.value,
        )?.label ?? displayedInterval.value,
      source,
      subIndicatorSettings: subIndicatorSettingsSnapshot,
    };
    const handleExportChartData = useCallback(() => {
      void (async () => {
        // Loads with the first export rather than with every chart.
        const {
          buildTradingViewNativeChartDataCsv,
          getTradingViewNativeChartDataFileName,
          saveTradingViewNativeChartDataCsv,
        } = await import('./layouts/chartDataExport');
        const csv = buildTradingViewNativeChartDataCsv({
          ...chartDataRef.current,
          // Worked out at the press: only an export needs the panes' names.
          subIndicatorPaneLabels: getTradingViewNativeSubIndicatorPaneLabels(
            exportContextRef.current.subIndicatorSettings,
          ),
        });
        if (!csv) {
          Toast.error({
            title: intl.formatMessage({ id: ETranslations.global_no_data }),
          });
          return;
        }
        const { getSourceLabel, interval } = exportContextRef.current;
        const exportedSource = exportContextRef.current.source;
        const saved = await saveTradingViewNativeChartDataCsv(
          csv,
          getTradingViewNativeChartDataFileName({
            interval,
            symbol: getSourceLabel
              ? await getSourceLabel(exportedSource)
              : getTradingViewNativeSourceKey(exportedSource),
            exportedAt: formatTime(new Date(), {
              formatTemplate: 'yyyyLLdd-HHmmss',
            }),
          }),
        ).catch(() => false);
        if (saved) {
          Toast.success({
            title: intl.formatMessage({ id: ETranslations.global_success }),
          });
        } else {
          Toast.error({
            title: intl.formatMessage({ id: ETranslations.global_failed }),
          });
        }
      })();
    }, [intl]);
    // A page that manages layouts gets their menu in the desktop row of
    // every chart of its namespace; a split view shows the selected one's.
    const layoutsControl =
      layoutsController &&
      layoutsController.namespace ===
        getTradingViewNativeLayoutNamespace(storageNamespace) &&
      nativeControlsLayoutMode === 'desktop' &&
      !isCompactDisplayMode ? (
        <TradingViewNativeLayoutMenu
          onExportChartData={handleExportChartData}
        />
      ) : null;
    const controls = (
      <TradingViewNativeChartControlsContainer
        storageNamespace={storageNamespace}
        activeChartType={chartType}
        calendarAvailableTimeRange={calendarAvailableTimeRange}
        getCalendarInitialTimeRange={getCalendarInitialTimeRange}
        compactMobileLayout={isCompactDisplayMode}
        mobileControlsPaddingHorizontal={mobileControlsPaddingHorizontal}
        enableNativeChartSettings={enableNativeChartSettings}
        renderMobileIntervals={
          isMobileControlsLayout
            ? mobileControlsAppearance?.renderIntervals
            : undefined
        }
        mobileSettingsControl={
          mobileSettingsControl && mobileControlsAppearance?.settingsButton ? (
            <TradingViewToolbarButtonAppearanceContext.Provider
              value={mobileControlsAppearance.settingsButton}
            >
              {mobileSettingsControl}
            </TradingViewToolbarButtonAppearanceContext.Provider>
          ) : (
            mobileSettingsControl
          )
        }
        enablePreviousClose={enablePreviousClose}
        enableNavigationButtons={!isCompactDisplayMode}
        intervalConfig={intervalConfig}
        activeIndicatorValues={activeIndicatorValues}
        maxSelectableSubIndicatorCount={maxSelectableSubIndicatorCount}
        subIndicatorPaneCounts={subIndicatorPaneCounts}
        layoutMode={nativeControlsLayoutMode}
        flushDesktopControls={nativeControlsFlushHorizontalInset}
        leadingControl={nativeControlsLeading}
        trailingControl={nativeControlsTrailing}
        layoutsControl={layoutsControl}
        chartSettingsExtraSections={nativeChartSettingsExtraSections}
        showChartCloseControl={showNativeChartCloseControl}
        isFullscreen={isNativeChartFullscreen}
        fullscreenHeader={nativeChartFullscreenHeader}
        isChartSwitchDisabled={isChartSwitchDisabled}
        onChartSwitch={onChartSwitch}
        onChartTypeChange={handleChartTypeChange}
        onIntervalChange={handleChartIntervalChange}
        onIndicatorChange={handleIndicatorChange}
        onChartClose={onNativeChartClose}
        onIndicatorSettingsPress={handleIndicatorSettingsPress}
        onCompareSymbolsPress={
          isCompareEnabled ? handleCompareSymbolsPress : undefined
        }
        onIndicatorSelectionConfirm={handleIndicatorSelectionConfirm}
        onCalendarPanelOpen={handleHistoryBoundaryPrefetch}
        onCalendarPanelSubmit={handleCalendarPanelSubmit}
        onFullscreenChange={
          isMobileControlsLayout && !isNativeChartFullscreen
            ? undefined
            : onNativeChartFullscreenChange
        }
      />
    );
    return (
      <TradingViewNativePresentation
        useFullscreenOverlay={useFullscreenOverlay}
        onRequestClose={handleExitFullscreen}
        isFullscreen={Boolean(isNativeChartFullscreen)}
      >
        <Stack flex={1} w="100%" h="100%" bg="$transparent">
          {controlsSlot ? controlsSlot.renderControls(controls) : controls}
          {/* A split view shows every panel's interval, e.g. in its header,
              where a pick is this chart's own, as in its controls row. */}
          {controlsSlot
            ? controlsSlot.renderIntervalControl(
                <TradingViewNativeIntervalDropdown
                  intervalConfig={intervalConfig}
                  onIntervalChange={handleChartIntervalChange}
                />,
              )
            : null}
          {showFullscreenIndicatorRail ? (
            <XStack flex={1} minHeight={0}>
              {chartArea}
              <TradingViewNativeFullscreenIndicatorRail
                mainIndicators={mainIndicators}
                subIndicators={subIndicators}
                activeIndicatorValues={activeIndicatorValues}
                canToggleIndicatorOn={canToggleIndicatorOn}
                onIndicatorPress={handleQuickBarIndicatorPress}
                onOpenPanel={handleFullscreenIndicatorPanelOpen}
              />
            </XStack>
          ) : (
            chartArea
          )}
          {showFullscreenIndicatorRail ||
          (onNativeIndicatorQuickBarChange && !isNativeChartFullscreen)
            ? null
            : nativeIndicatorQuickBar}
          {fullscreenIndicatorPanel && defaultIndicatorSettingsValue ? (
            <TradingViewNativeFullscreenIndicatorPanel
              key={fullscreenIndicatorPanel.id}
              initialIndicatorId={fullscreenIndicatorPanel.indicator}
              mainIndicators={mainIndicators}
              subIndicators={subIndicators}
              activeIndicatorValues={activeIndicatorValues}
              canToggleIndicatorOn={canToggleIndicatorOn}
              onIndicatorToggle={handleQuickBarIndicatorPress}
              value={indicatorSettingsValue}
              defaultValue={defaultIndicatorSettingsValue}
              onSave={handleFullscreenIndicatorSave}
              onClose={handleFullscreenIndicatorPanelClose}
            />
          ) : null}
        </Stack>
      </TradingViewNativePresentation>
    );
  },
);

TradingViewNativeContent.displayName = 'TradingViewNativeContent';

function DefaultTradingViewNativeContainer(
  props: ITradingViewNativeProps &
    Pick<ITradingViewNativeContentProps, 'layoutId'>,
) {
  const chartSettingsState = useTradingViewNativeChartSettings(
    props.storageNamespace,
  );
  const indicatorSettingsState = useTradingViewNativeIndicatorSettings(
    props.storageNamespace,
  );
  return (
    <TradingViewNativeContent
      {...props}
      chartSettingsState={chartSettingsState}
      indicatorSettingsState={indicatorSettingsState}
    />
  );
}

function PanelTradingViewNativeContainer({
  indicatorSettingsState,
  panelId,
  ...props
}: ITradingViewNativeProps &
  Pick<
    ITradingViewNativeContentProps,
    'indicatorSettingsState' | 'layoutId' | 'panelId'
  >) {
  // Appearance stays shared with the namespace; only indicators are per panel.
  const chartSettingsState = useTradingViewNativeChartSettings(
    props.storageNamespace,
  );
  return (
    <TradingViewNativeContent
      {...props}
      panelId={panelId}
      chartSettingsState={chartSettingsState}
      indicatorSettingsState={indicatorSettingsState}
    />
  );
}

function SwapTradingViewNativeContainer(props: ITradingViewNativeProps) {
  const chartSettingsState = useSwapTradingViewChartSettingsPersistAtom();
  const indicatorSettingsState =
    useSwapTradingViewIndicatorSettingsPersistAtom();
  return (
    <TradingViewNativeContent
      {...props}
      chartSettingsState={chartSettingsState}
      indicatorSettingsState={indicatorSettingsState}
    />
  );
}

// Imported here, the layout flows' chunk leaves out the chart modules this
// chunk already loaded; see `loadTradingViewNativeContainer`.
export const loadTradingViewNativeLayoutsManager = () =>
  import('./layouts/TradingViewNativeLayoutsManager');

export const TradingViewNativeContainer = memo(
  (props: ITradingViewNativeProps) => {
    const panelScope = useContext(TradingViewNativeMultiChartPanelContext);
    // Opening a layout, on this page or another one, remounts the chart on
    // the state it brought.
    const { layoutId, ready, revision } = useTradingViewNativeLayoutScope(
      props.storageNamespace,
    );
    if (props.storageNamespace === 'swap') {
      return <SwapTradingViewNativeContainer {...props} />;
    }
    // Which drawings the chart shows and saves depends on the open layout.
    if (!ready) return null;
    if (panelScope) {
      return (
        <PanelTradingViewNativeContainer
          key={revision}
          {...props}
          layoutId={layoutId}
          panelId={panelScope.panelId}
          indicatorSettingsState={panelScope.indicatorSettingsState}
        />
      );
    }
    return (
      <DefaultTradingViewNativeContainer
        key={revision}
        {...props}
        layoutId={layoutId}
      />
    );
  },
);

TradingViewNativeContainer.displayName = 'TradingViewNativeContainer';
