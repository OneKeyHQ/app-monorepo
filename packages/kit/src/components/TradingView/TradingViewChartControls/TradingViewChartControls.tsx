import {
  type ComponentProps,
  type ReactNode,
  createContext,
  memo,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';

import { useIntl } from 'react-intl';

import type { IKeyOfIcons } from '@onekeyhq/components';
import {
  Icon,
  IconButton,
  ScrollView,
  Select,
  SizableText,
  Stack,
  XStack,
} from '@onekeyhq/components';
import { EdgeArrowScrollView } from '@onekeyhq/kit/src/components/EdgeArrowScrollView';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { ITradingViewChartMode } from '@onekeyhq/shared/src/routes/market';

import { CalendarPanelPopover } from './calendarControls/CalendarPanelPopover';
import { ChartTypeSelect } from './chartType/ChartTypeSelect';
import { IndicatorPopover } from './indicatorSelector/NativeIndicatorSelector';
import { TradingViewNativeIntervalSelector } from './intervalSelector/NativeIntervalSelector';
import { WIDE_MOBILE_INTERVAL_AREA_MIN_WIDTH } from './intervalSelector/NativeIntervalUtils';
import { PriceMarketCapSelect } from './priceMarketCap/PriceMarketCapSelect';
import { TradingViewDesktopChartToolsContext } from './TradingViewDesktopChartToolsContext';
import { TradingViewDesktopHeaderActionsContext } from './TradingViewDesktopHeaderActionsContext';
import { TradingViewDesktopToolbarContext } from './TradingViewDesktopToolbarContext';
import { HEADER_ICON_BUTTON_STYLE_PROPS } from './utils/NativeChartControlsShared';

import type {
  ICalendarPanelAvailableTimeRange,
  ICalendarPanelSubmitPayload,
  ICalendarPanelTimeRange,
} from './calendarControls/CalendarPanelPopover';
import type {
  ITradingViewChartTypeOption,
  ITradingViewIndicatorOption,
  ITradingViewIntervalConfigData,
  ITradingViewNativeChartControlsConfigData,
  ITradingViewNativeControlsLayoutMode,
  ITradingViewNativeIntervalControlMode,
  ITradingViewPriceMarketCapMode,
} from './types';
import type { LayoutChangeEvent } from 'react-native';

type IPriceMarketCapConfig =
  ITradingViewNativeChartControlsConfigData['priceMarketCap'];
export type { ITradingViewChartMode };

// A workspace can offer additional views without persisting them as a candle engine.
export const TradingViewChartModeSelectContext = createContext<{
  value: string;
  items: { label: string; value: string }[];
  onChange: (value: string) => void;
} | null>(null);

export function TradingViewChartModeSelect({
  chartMode,
  isAtRightEdge = false,
  isDisabled = false,
  onChartSwitch,
  onControlInteraction,
}: {
  chartMode: ITradingViewChartMode;
  isAtRightEdge?: boolean;
  isDisabled?: boolean;
  onChartSwitch: () => void;
  onControlInteraction?: () => void;
}) {
  const intl = useIntl();
  const workspaceSelect = useContext(TradingViewChartModeSelectContext);
  const selectedValue = workspaceSelect?.value ?? chartMode;
  const chartModeItems = workspaceSelect?.items ?? [
    {
      label: intl.formatMessage({ id: ETranslations.market_chart_original }),
      value: 'native' as const,
    },
    {
      label: 'TradingView',
      value: 'tradingView' as const,
    },
  ];
  const selectedChartModeLabel = chartModeItems.find(
    (item) => item.value === selectedValue,
  )?.label;

  return (
    <Select
      testID="trading-view-chart-switch"
      title={intl.formatMessage({ id: ETranslations.market_chart })}
      items={chartModeItems}
      value={selectedValue}
      disabled={isDisabled}
      onChange={(nextChartMode) => {
        if (isDisabled || nextChartMode === selectedValue) return;
        if (workspaceSelect) {
          if (chartModeItems.some((item) => item.value === nextChartMode)) {
            workspaceSelect.onChange(nextChartMode);
          }
          return;
        }
        if (
          !isDisabled &&
          (nextChartMode === 'native' || nextChartMode === 'tradingView') &&
          nextChartMode !== chartMode
        ) {
          onChartSwitch();
        }
      }}
      placement="bottom-end"
      floatingPanelProps={{ width: 180 }}
      renderTrigger={({ onPress, disabled }) => (
        <XStack
          testID="trading-view-chart-switch-trigger"
          h={30}
          pl="$3"
          // At the edge, leave half the inset outside the hover background.
          pr={isAtRightEdge ? '$1.5' : '$3'}
          gap="$1.5"
          alignItems="center"
          borderRadius="$full"
          borderCurve="continuous"
          bg="$transparent"
          opacity={disabled ? 0.5 : 1}
          hoverStyle={{ bg: '$bgHover' }}
          pressStyle={{ bg: '$bgActive' }}
          cursor={disabled ? 'not-allowed' : 'pointer'}
          userSelect="none"
          onPress={(event) => {
            if (disabled) {
              return;
            }
            onControlInteraction?.();
            onPress?.(event);
          }}
        >
          <SizableText
            size="$bodyMdMedium"
            color="$textSubdued"
            numberOfLines={1}
          >
            {selectedChartModeLabel}
          </SizableText>
          <Icon name="ChevronDownSmallOutline" size="$4" color="$iconSubdued" />
        </XStack>
      )}
    />
  );
}

export interface ITradingViewChartControlsProps {
  backgroundColor?: ComponentProps<typeof Stack>['backgroundColor'];
  compactMobileLayout?: boolean;
  renderMobileIntervals?: ComponentProps<
    typeof TradingViewNativeIntervalSelector
  >['renderMobileIntervals'];
  mobileControlsPaddingHorizontal?: number;
  intervalConfig: ITradingViewIntervalConfigData | null;
  activeChartType: number | undefined;
  activeIndicatorValues: Set<string>;
  chartSettingsTitle: string;
  chartStyleTitle: string;
  chartTypeToggleIcon: IKeyOfIcons;
  chartTypes: ITradingViewChartTypeOption[];
  hasVisibleControls: boolean;
  hasVisibleIndicators: boolean;
  hasVisibleIntervalSelector: boolean;
  indicators: ITradingViewIndicatorOption[];
  indicatorsTitle: string;
  nextChartTypeLabel: string;
  priceMarketCap: IPriceMarketCapConfig;
  settingsEnabled: boolean;
  showChartTypeSelect: boolean;
  showChartTypeToggle: boolean;
  showIndicatorPopover: boolean;
  showPriceMarketCapSelect: boolean;
  maxSelectableSubIndicatorCount?: number;
  isControlsReady: boolean;
  intervalControlMode: ITradingViewNativeIntervalControlMode;
  layoutMode: ITradingViewNativeControlsLayoutMode;
  // Drops the desktop row's own horizontal inset so its first control lines up
  // with the plot's leading edge. Only assemblies that lay the row directly on
  // the chart want this; the standalone chart keeps the inset.
  flushDesktopControls?: boolean;
  chartTimezone: string;
  calendarAvailableTimeRange?: ICalendarPanelAvailableTimeRange;
  /** The range in view, which the calendar's time range opens on. */
  getCalendarInitialTimeRange?: () => ICalendarPanelTimeRange | undefined;
  isFullscreen: boolean;
  fullscreenHeader?: ReactNode;
  // Mobile fullscreen row only: how far the row extends beyond its trailing
  // edge, so the exit control moves with the indicator rail.
  clearTrailingInset?: number;
  rightControl?: ReactNode;
  rightControlLabel?: string;
  /** Desktop row only: shown before the intervals. */
  leadingControl?: ReactNode;
  /** Desktop row only: shown after every other control. */
  trailingControl?: ReactNode;
  /** Desktop row only: the chart layouts menu, before the chart switch. */
  layoutsControl?: ReactNode;
  chartMode?: ITradingViewChartMode;
  isChartSwitchDisabled?: boolean;
  onChartSwitch?: () => void;
  onIntervalChange: (interval: string) => void;
  onIndicatorPress: (indicator: ITradingViewIndicatorOption) => void;
  onShowIndicatorsDialog: () => void;
  /** Desktop row only: TradingView's Compare, before the indicators. */
  onCompareSymbolsPress?: () => void;
  compareSymbolsTitle?: string;
  onChartTypeChange: (chartType: number) => void;
  onChartTypeToggle: () => void;
  onPriceMarketCapModeChange: (mode: ITradingViewPriceMarketCapMode) => void;
  onCalendarPanelOpen?: () => void;
  onCalendarPanelSubmit?: (payload: ICalendarPanelSubmitPayload) => void;
  onSettingsPress: () => void;
  onControlInteraction?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onFullscreenToggle?: () => void;
  onRightControlPress?: () => void;
}

function ToolbarSeparator({
  compact = false,
  testID,
}: {
  compact?: boolean;
  testID?: string;
}) {
  return (
    <Stack
      testID={testID}
      h={compact ? '$4' : '$6'}
      w="$px"
      bg="$borderSubdued"
      flexShrink={0}
    />
  );
}

const DESKTOP_CONTROLS_HEIGHT = 38;
const DESKTOP_FULLSCREEN_CONTROLS_HEIGHT = 64;
const COMPACT_MOBILE_CONTROLS_MIN_HEIGHT = 42;
export const TRADING_VIEW_CHART_CONTROLS_HEIGHT = 48;

export const TradingViewChartControls = memo(
  ({
    backgroundColor = '$bgApp',
    compactMobileLayout = false,
    renderMobileIntervals,
    mobileControlsPaddingHorizontal = 8,
    intervalConfig,
    activeChartType,
    activeIndicatorValues,
    chartSettingsTitle,
    chartStyleTitle,
    chartTypeToggleIcon,
    chartTypes,
    hasVisibleControls,
    hasVisibleIndicators,
    hasVisibleIntervalSelector,
    indicators,
    indicatorsTitle,
    nextChartTypeLabel,
    priceMarketCap,
    settingsEnabled,
    showChartTypeSelect,
    showChartTypeToggle,
    showIndicatorPopover,
    showPriceMarketCapSelect,
    maxSelectableSubIndicatorCount,
    isControlsReady,
    intervalControlMode,
    layoutMode,
    flushDesktopControls,
    chartTimezone,
    calendarAvailableTimeRange,
    getCalendarInitialTimeRange,
    isFullscreen,
    fullscreenHeader,
    clearTrailingInset = 0,
    rightControl,
    rightControlLabel,
    leadingControl,
    trailingControl,
    layoutsControl,
    chartMode,
    isChartSwitchDisabled = false,
    onChartSwitch,
    onIntervalChange,
    onIndicatorPress,
    onShowIndicatorsDialog,
    onCompareSymbolsPress,
    compareSymbolsTitle,
    onChartTypeChange,
    onChartTypeToggle,
    onPriceMarketCapModeChange,
    onCalendarPanelOpen,
    onCalendarPanelSubmit,
    onSettingsPress,
    onControlInteraction,
    onUndo,
    onRedo,
    onFullscreenToggle,
    onRightControlPress,
  }: ITradingViewChartControlsProps) => {
    const desktopToolbar = useContext(TradingViewDesktopToolbarContext);
    const hostChartTools = useContext(TradingViewDesktopChartToolsContext);
    const hostHeaderActions = useContext(
      TradingViewDesktopHeaderActionsContext,
    );
    const intl = useIntl();
    const isDesktopLayout = layoutMode === 'desktop';
    const desktopChartTools = isDesktopLayout ? hostChartTools : null;
    const renderHeaderActions = isDesktopLayout ? hostHeaderActions : null;
    const [isWideMobileIntervalArea, setIsWideMobileIntervalArea] =
      useState(false);
    // The interval area fills the space beside the trailing tools, so its width
    // tracks the pane rather than the device: a tablet column or a
    // full-width tablet window reaches the wide threshold, a phone does not.
    const handleMobileIntervalAreaLayout = useCallback(
      (event: LayoutChangeEvent) => {
        setIsWideMobileIntervalArea(
          event.nativeEvent.layout.width >= WIDE_MOBILE_INTERVAL_AREA_MIN_WIDTH,
        );
      },
      [],
    );
    const hasCalendarControl = Boolean(
      isDesktopLayout && onCalendarPanelSubmit,
    );
    const hasFullscreenControl = Boolean(onFullscreenToggle);
    const hasHistoryControls = Boolean(isDesktopLayout && onUndo && onRedo);
    const desktopFullscreenHeader =
      isDesktopLayout && isFullscreen ? fullscreenHeader : null;
    const mobileFullscreenHeader =
      !isDesktopLayout && isFullscreen ? fullscreenHeader : null;
    let desktopControlsPaddingX = '$4';
    if (desktopFullscreenHeader) {
      desktopControlsPaddingX = '$2';
    } else if (flushDesktopControls) {
      desktopControlsPaddingX = '$0';
    }

    const chartTypeControl = useMemo(() => {
      if (showChartTypeSelect) {
        return (
          <ChartTypeSelect
            title={chartStyleTitle}
            chartTypes={chartTypes}
            activeChartType={activeChartType}
            onChartTypeChange={onChartTypeChange}
            onControlInteraction={onControlInteraction}
          />
        );
      }

      if (showChartTypeToggle) {
        return (
          <IconButton
            testID="trading-view-native-chart-type-toggle"
            size="small"
            variant="tertiary"
            icon={chartTypeToggleIcon}
            iconSize="$5"
            title={nextChartTypeLabel}
            onPress={onChartTypeToggle}
            {...HEADER_ICON_BUTTON_STYLE_PROPS}
          />
        );
      }

      return null;
    }, [
      activeChartType,
      chartStyleTitle,
      chartTypeToggleIcon,
      chartTypes,
      nextChartTypeLabel,
      onChartTypeChange,
      onChartTypeToggle,
      onControlInteraction,
      showChartTypeSelect,
      showChartTypeToggle,
    ]);

    const indicatorControl = useMemo(() => {
      if (!hasVisibleIndicators) {
        return null;
      }

      if (showIndicatorPopover) {
        return (
          <IndicatorPopover
            title={indicatorsTitle}
            indicators={indicators}
            activeIndicatorValues={activeIndicatorValues}
            maxSelectableSubIndicatorCount={maxSelectableSubIndicatorCount}
            onIndicatorPress={onIndicatorPress}
            onControlInteraction={onControlInteraction}
          />
        );
      }

      return (
        <IconButton
          testID="trading-view-native-indicators-trigger"
          size="small"
          variant="tertiary"
          icon="FunctionCustom"
          iconSize="$5"
          title={indicatorsTitle}
          onPress={onShowIndicatorsDialog}
          {...HEADER_ICON_BUTTON_STYLE_PROPS}
        />
      );
    }, [
      activeIndicatorValues,
      hasVisibleIndicators,
      indicators,
      indicatorsTitle,
      maxSelectableSubIndicatorCount,
      onControlInteraction,
      onIndicatorPress,
      onShowIndicatorsDialog,
      showIndicatorPopover,
    ]);

    const compareControl =
      isDesktopLayout && onCompareSymbolsPress ? (
        <IconButton
          testID="trading-view-native-compare-trigger"
          size="small"
          variant="tertiary"
          icon="PlusCircleOutline"
          iconSize="$5"
          title={compareSymbolsTitle}
          onPress={onCompareSymbolsPress}
          {...HEADER_ICON_BUTTON_STYLE_PROPS}
        />
      ) : null;

    const priceMarketCapControl = useMemo(() => {
      if (!showPriceMarketCapSelect || !priceMarketCap) {
        return null;
      }

      return (
        <PriceMarketCapSelect
          priceMarketCap={priceMarketCap}
          onPriceMarketCapModeChange={onPriceMarketCapModeChange}
          onControlInteraction={onControlInteraction}
        />
      );
    }, [
      onControlInteraction,
      onPriceMarketCapModeChange,
      priceMarketCap,
      showPriceMarketCapSelect,
    ]);

    const calendarControl =
      hasCalendarControl && onCalendarPanelSubmit ? (
        <CalendarPanelPopover
          availableTimeRange={calendarAvailableTimeRange}
          chartTimezone={chartTimezone}
          getInitialTimeRange={getCalendarInitialTimeRange}
          onOpen={onCalendarPanelOpen}
          onSubmit={onCalendarPanelSubmit}
          onControlInteraction={onControlInteraction}
        />
      ) : null;

    const settingsControl = settingsEnabled ? (
      <IconButton
        testID="trading-view-native-chart-settings-trigger"
        size="small"
        variant="tertiary"
        icon="SliderHorOutline"
        iconSize="$5"
        title={chartSettingsTitle}
        onPress={onSettingsPress}
        {...HEADER_ICON_BUTTON_STYLE_PROPS}
      />
    ) : null;

    const endsWithChartSwitch = Boolean(
      renderHeaderActions &&
      chartMode &&
      onChartSwitch &&
      !rightControl &&
      !desktopToolbar,
    );
    const chartSwitchControl =
      chartMode && onChartSwitch ? (
        <TradingViewChartModeSelect
          chartMode={chartMode}
          isAtRightEdge={endsWithChartSwitch}
          isDisabled={isChartSwitchDisabled}
          onChartSwitch={onChartSwitch}
          onControlInteraction={onControlInteraction}
        />
      ) : null;

    const fullscreenControl = hasFullscreenControl ? (
      <IconButton
        testID="trading-view-native-fullscreen-toggle"
        size="small"
        variant="tertiary"
        icon={
          isFullscreen
            ? 'TradingViewExitFullscreenCustom'
            : 'TradingViewFullscreenCustom'
        }
        iconSize="$5"
        title={intl.formatMessage({
          id: isFullscreen
            ? ETranslations.global_collapse
            : ETranslations.global_expand,
        })}
        onPress={onFullscreenToggle}
        {...HEADER_ICON_BUTTON_STYLE_PROPS}
      />
    ) : null;
    // A host header takes the view actions out of the row, in the row's order.
    const rowFullscreenControl = renderHeaderActions ? null : fullscreenControl;
    const rowTrailingControl = renderHeaderActions ? null : trailingControl;
    const headerActions =
      renderHeaderActions && (fullscreenControl || trailingControl)
        ? renderHeaderActions(
            <XStack gap="$2" alignItems="center" flexShrink={0}>
              {fullscreenControl}
              {trailingControl}
            </XStack>,
          )
        : null;

    const undoRedoControls =
      hasHistoryControls && onUndo && onRedo ? (
        <XStack gap="$0.5" alignItems="center" flexShrink={0}>
          <IconButton
            testID="trading-view-native-undo"
            size="small"
            variant="tertiary"
            icon="UndoOutline"
            iconSize="$5"
            title={intl.formatMessage({ id: ETranslations.menu_undo })}
            onPress={onUndo}
            {...HEADER_ICON_BUTTON_STYLE_PROPS}
          />
          <IconButton
            testID="trading-view-native-redo"
            size="small"
            variant="tertiary"
            icon="UndoFlipHorOutline"
            iconSize="$5"
            title={intl.formatMessage({ id: ETranslations.menu_redo })}
            onPress={onRedo}
            {...HEADER_ICON_BUTTON_STYLE_PROPS}
          />
        </XStack>
      ) : null;

    if (
      isControlsReady &&
      !hasVisibleControls &&
      !hasCalendarControl &&
      !rowFullscreenControl &&
      !hasHistoryControls &&
      !rightControl &&
      !(
        isDesktopLayout &&
        (leadingControl || rowTrailingControl || layoutsControl)
      ) &&
      !desktopChartTools &&
      !chartSwitchControl &&
      !desktopFullscreenHeader &&
      !mobileFullscreenHeader
    ) {
      // Nothing left for the row, but the header still shows its actions.
      return headerActions;
    }

    const hasLeftChartTools = Boolean(
      chartTypeControl ||
      compareControl ||
      indicatorControl ||
      desktopChartTools ||
      calendarControl ||
      settingsControl,
    );
    const hasCompactChartCloseControl = Boolean(
      compactMobileLayout && rightControl && onRightControlPress,
    );
    const shouldFillIntervalSelector =
      compactMobileLayout &&
      hasVisibleIntervalSelector &&
      !hasLeftChartTools &&
      !priceMarketCapControl &&
      !chartSwitchControl &&
      !fullscreenControl &&
      (!rightControl || hasCompactChartCloseControl) &&
      (!onRightControlPress || hasCompactChartCloseControl);
    const shouldStretchReadyControls =
      !onRightControlPress || hasCompactChartCloseControl;
    const shouldUseTightCompactPadding =
      compactMobileLayout && !hasCompactChartCloseControl;
    const intervalSelector = hasVisibleIntervalSelector ? (
      <TradingViewNativeIntervalSelector
        compactMobileLayout={compactMobileLayout}
        wideMobileLayout={
          !isDesktopLayout && !compactMobileLayout && isWideMobileIntervalArea
        }
        renderMobileIntervals={renderMobileIntervals}
        fullWidth={shouldFillIntervalSelector}
        intervalConfig={intervalConfig}
        intervalControlMode={intervalControlMode}
        showActiveBackground={isDesktopLayout || !compactMobileLayout}
        onIntervalChange={onIntervalChange}
        onControlInteraction={onControlInteraction}
      />
    ) : null;

    if (isDesktopLayout) {
      const ToolbarContainer = desktopToolbar ? EdgeArrowScrollView : Stack;
      const IntervalContainer = desktopToolbar ? Stack : EdgeArrowScrollView;
      return (
        <Stack
          testID="trading-view-chart-controls"
          bg={backgroundColor}
          pl={desktopControlsPaddingX}
          pr={endsWithChartSwitch ? '$1.5' : desktopControlsPaddingX}
          py="$1"
          h={
            desktopFullscreenHeader
              ? DESKTOP_FULLSCREEN_CONTROLS_HEIGHT
              : DESKTOP_CONTROLS_HEIGHT
          }
          justifyContent="center"
          zIndex={3}
        >
          <ToolbarContainer
            testID="trading-view-desktop-toolbar"
            width={desktopToolbar ? '100%' : undefined}
            minWidth={desktopToolbar ? 0 : undefined}
            {...(desktopToolbar
              ? {
                  horizontal: true,
                  showsHorizontalScrollIndicator: false,
                  contentContainerStyle: { flexGrow: 1 },
                }
              : {})}
          >
            <XStack
              alignItems="center"
              width={desktopToolbar ? undefined : '100%'}
              minWidth={desktopToolbar ? '100%' : undefined}
              flexGrow={1}
              flexShrink={0}
              gap="$2"
            >
              {desktopFullscreenHeader}

              {leadingControl}

              {leadingControl ? <ToolbarSeparator /> : null}

              <XStack
                collapsable={platformEnv.isNativeAndroid ? false : undefined}
                testID="trading-view-chart-ready-controls"
                flexGrow={1}
                flexShrink={desktopToolbar ? 0 : 1}
                flexBasis={desktopToolbar ? 'auto' : 0}
                minWidth={0}
                gap="$2"
                alignItems="center"
                opacity={isControlsReady ? 1 : 0}
                pointerEvents={isControlsReady ? 'auto' : 'none'}
              >
                <IntervalContainer
                  testID="trading-view-desktop-tool-group"
                  {...(desktopToolbar
                    ? {
                        flexGrow: 1,
                        flexShrink: 0,
                        flexBasis: 'auto' as const,
                        minWidth: 0,
                      }
                    : {
                        // EdgeArrowScrollView fills the rest of the row.
                        horizontal: true,
                        showsHorizontalScrollIndicator: false,
                      })}
                >
                  <XStack alignItems="center" gap="$2" flexShrink={0}>
                    {intervalSelector}

                    {intervalSelector && hasLeftChartTools ? (
                      <ToolbarSeparator />
                    ) : null}

                    {hasLeftChartTools ? (
                      <XStack gap="$0.5" alignItems="center" flexShrink={0}>
                        {chartTypeControl}
                        {compareControl}
                        {indicatorControl}
                        {desktopChartTools}
                        {calendarControl}
                        {settingsControl}
                      </XStack>
                    ) : null}

                    {(intervalSelector || hasLeftChartTools) &&
                    undoRedoControls ? (
                      <ToolbarSeparator />
                    ) : null}

                    {undoRedoControls}
                  </XStack>
                </IntervalContainer>

                {priceMarketCapControl}

                {priceMarketCapControl &&
                (chartSwitchControl || rowFullscreenControl) ? (
                  <ToolbarSeparator />
                ) : null}
              </XStack>

              <XStack gap="$2" alignItems="center" flexShrink={0}>
                {layoutsControl}

                {layoutsControl &&
                (chartSwitchControl || rowFullscreenControl) ? (
                  <ToolbarSeparator />
                ) : null}

                {chartSwitchControl}

                {chartSwitchControl && rowFullscreenControl ? (
                  <ToolbarSeparator />
                ) : null}

                {rowFullscreenControl}
                {rightControl}
                {rowTrailingControl}
                {desktopToolbar}
              </XStack>
            </XStack>
          </ToolbarContainer>
          {headerActions}
        </Stack>
      );
    }

    const mobileControlsFlex =
      shouldStretchReadyControls && !mobileFullscreenHeader ? 1 : undefined;
    let mobileControlsFlexShrink =
      compactMobileLayout && onRightControlPress ? 1 : undefined;
    if (mobileFullscreenHeader) {
      mobileControlsFlexShrink = 0;
    }
    const mobileReadyControls = (
      <XStack
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
        testID="trading-view-chart-ready-controls"
        flex={mobileControlsFlex}
        flexGrow={mobileFullscreenHeader ? 1 : undefined}
        flexShrink={mobileControlsFlexShrink}
        minWidth={0}
        gap={shouldFillIntervalSelector ? '$0' : '$2'}
        alignItems="center"
        opacity={isControlsReady ? 1 : 0}
        pointerEvents={isControlsReady ? 'auto' : 'none'}
      >
        <XStack
          testID="trading-view-chart-interval-area"
          flex={mobileControlsFlex}
          flexGrow={mobileFullscreenHeader ? 1 : undefined}
          flexShrink={mobileControlsFlexShrink}
          minWidth={0}
          alignItems="center"
          onLayout={
            compactMobileLayout ? undefined : handleMobileIntervalAreaLayout
          }
        >
          {intervalSelector}
        </XStack>

        <XStack
          gap="$2"
          alignItems="center"
          justifyContent="flex-end"
          flexShrink={mobileFullscreenHeader ? 0 : undefined}
        >
          {chartTypeControl}
          {priceMarketCapControl}
          {indicatorControl}
          {calendarControl}
          {settingsControl}
        </XStack>
      </XStack>
    );

    return (
      <Stack
        testID="trading-view-chart-controls"
        bg={backgroundColor}
        px={mobileControlsPaddingHorizontal}
        mr={
          isFullscreen && clearTrailingInset ? -clearTrailingInset : undefined
        }
        py={compactMobileLayout ? undefined : '$2'}
        pt={shouldUseTightCompactPadding ? '$1.5' : undefined}
        pb={shouldUseTightCompactPadding ? '$0.5' : undefined}
        minHeight={
          hasCompactChartCloseControl
            ? COMPACT_MOBILE_CONTROLS_MIN_HEIGHT
            : undefined
        }
        justifyContent={hasCompactChartCloseControl ? 'center' : undefined}
        borderBottomWidth={compactMobileLayout ? 0.5 : 0}
        borderBottomColor="$borderSubdued"
        zIndex={3}
      >
        <XStack
          testID={
            hasCompactChartCloseControl
              ? 'trading-view-compact-chart-controls-row'
              : undefined
          }
          alignItems="center"
          justifyContent="space-between"
          width="100%"
          gap="$2"
          transform={
            hasCompactChartCloseControl ? [{ translateY: 2 }] : undefined
          }
        >
          {mobileFullscreenHeader}

          {mobileFullscreenHeader ? (
            <ScrollView
              testID="trading-view-mobile-fullscreen-toolbar"
              horizontal
              showsHorizontalScrollIndicator={false}
              flex={1}
              minWidth={0}
              contentContainerStyle={{ flexGrow: 1 }}
            >
              {mobileReadyControls}
            </ScrollView>
          ) : (
            mobileReadyControls
          )}

          {chartSwitchControl ? (
            <XStack gap="$2" alignItems="center" justifyContent="flex-end">
              {chartSwitchControl}
            </XStack>
          ) : null}

          {hasCompactChartCloseControl ? (
            <ToolbarSeparator
              compact
              testID="trading-view-native-chart-close-divider"
            />
          ) : null}

          <XStack
            testID={
              onRightControlPress
                ? 'trading-view-native-chart-close'
                : undefined
            }
            flex={
              onRightControlPress && !hasCompactChartCloseControl
                ? 1
                : undefined
            }
            alignSelf={onRightControlPress ? 'stretch' : undefined}
            gap="$2"
            alignItems="center"
            justifyContent="flex-end"
            flexShrink={mobileFullscreenHeader ? 0 : undefined}
            pl={compactMobileLayout && onRightControlPress ? '$2' : undefined}
            pr={compactMobileLayout && onRightControlPress ? '$2' : undefined}
            accessibilityRole={onRightControlPress ? 'button' : undefined}
            accessibilityLabel={rightControlLabel}
            cursor={
              !platformEnv.isNative && onRightControlPress
                ? 'pointer'
                : undefined
            }
            onPress={onRightControlPress}
          >
            {fullscreenControl}
            {rightControl}
          </XStack>
        </XStack>
      </Stack>
    );
  },
);

TradingViewChartControls.displayName = 'TradingViewChartControls';
