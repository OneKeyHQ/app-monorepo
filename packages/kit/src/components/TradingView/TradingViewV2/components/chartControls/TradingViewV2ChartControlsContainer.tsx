import { type ReactNode, memo, useCallback, useContext, useMemo } from 'react';

import { Dialog, IconButton } from '@onekeyhq/components';
import { TradingViewChartControls } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import type { ITradingViewNativeIntervalControlMode } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import {
  ChartSettingsDialogContent,
  showTradingViewChartSettingsDialog,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings';
import { TradingViewMobileChartSettingsHostContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewMobileChartSettingsHostContext';
import { HEADER_ICON_BUTTON_STYLE_PROPS } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/utils/NativeChartControlsShared';
import { TradingViewMobileChartSettingsDialogContent } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewMobileChartSettingsDialogContent';

import { canToggleTradingViewNativeIndicatorOn } from '../indicatorControls/hooks/useNativeIndicatorActiveValues';
import { useShowNativeIndicatorsDialog } from '../indicatorControls/hooks/useShowNativeIndicatorsDialog';

import { useNativeChartControls } from './hooks/useNativeChartControls';

import type {
  ITradingViewIndicatorOption,
  ITradingViewIntervalConfigData,
  ITradingViewNativeChartControlsConfigData,
  ITradingViewPriceMarketCapMode,
  ITradingViewPriceScaleMode,
} from '../../types';
import type { ICalendarPanelSubmitPayload } from '../calendarControls/CalendarPanelPopover';
import type { ITradingViewNativeIndicatorState } from '../indicatorControls/hooks/useNativeIndicatorActiveValues';
import type {
  ITradingViewNativeChartTypeControlMode,
  ITradingViewNativeControlsLayoutMode,
  ITradingViewNativeIndicatorControlMode,
  ITradingViewNativePriceMarketCapControlMode,
} from '../utils/NativeChartControlsShared';

export type {
  ITradingViewNativeChartTypeControlMode,
  ITradingViewNativeControlsLayoutMode,
  ITradingViewNativeIndicatorControlMode,
  ITradingViewNativePriceMarketCapControlMode,
} from '../utils/NativeChartControlsShared';
export type { ITradingViewNativeIndicatorState } from '../indicatorControls/hooks/useNativeIndicatorActiveValues';
export type { ITradingViewNativeIntervalControlMode } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
export type { ICalendarPanelSubmitPayload } from '../calendarControls/CalendarPanelPopover';
export { useNativeIndicatorActiveValues } from '../indicatorControls/hooks/useNativeIndicatorActiveValues';
export { useShowNativeIndicatorsDialog } from '../indicatorControls/hooks/useShowNativeIndicatorsDialog';
export {
  getTradingViewNativeSubIndicatorCount,
  getTradingViewNativeSubIndicatorCountFromOptions,
  getTradingViewNativeSubIndicatorCountForSnapshot,
} from '../indicatorControls/hooks/useNativeIndicatorActiveValues';
export {
  TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT,
  TradingViewNativeIndicatorQuickBar,
} from '../indicatorControls/NativeIndicatorControls';
export { TRADING_VIEW_CHART_CONTROLS_HEIGHT as TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';

interface ITradingViewV2ChartControlsContainerProps {
  enableNativeChartSettings?: boolean;
  intervalConfig: ITradingViewIntervalConfigData | null;
  nativeChartControlsConfig: ITradingViewNativeChartControlsConfigData | null;
  nativeIndicatorState: ITradingViewNativeIndicatorState;
  maxSelectableSubIndicatorCount?: number;
  isControlsReady?: boolean;
  chartTypeControlMode?: ITradingViewNativeChartTypeControlMode;
  indicatorControlMode?: ITradingViewNativeIndicatorControlMode;
  intervalControlMode?: ITradingViewNativeIntervalControlMode;
  priceMarketCapControlMode?: ITradingViewNativePriceMarketCapControlMode;
  layoutMode?: ITradingViewNativeControlsLayoutMode;
  mobileToolbarExtra?: ReactNode;
  /** Extra control at the end of the desktop controls row. */
  trailingControl?: ReactNode;
  chartTimezone: string;
  isFullscreen?: boolean;
  fullscreenHeader?: ReactNode;
  onChartSwitch?: () => void;
  onIntervalChange: (interval: string) => void;
  onIndicatorSelect: (indicatorName: string, desiredActive: boolean) => void;
  onChartTypeChange: (chartType: number) => void;
  onResetLayout: () => void;
  onPriceScaleModeChange: (mode: ITradingViewPriceScaleMode) => void;
  onPriceMarketCapModeChange: (mode: ITradingViewPriceMarketCapMode) => void;
  onCalendarPanelSubmit?: (payload: ICalendarPanelSubmitPayload) => void;
  onOpenChartSettings?: () => void;
  onControlInteraction?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onFullscreenChange?: (isFullscreen: boolean) => void;
}

export const TradingViewV2ChartControlsContainer = memo(
  ({
    enableNativeChartSettings = false,
    intervalConfig,
    nativeChartControlsConfig,
    nativeIndicatorState,
    maxSelectableSubIndicatorCount,
    isControlsReady = true,
    chartTypeControlMode = 'toggle',
    indicatorControlMode = 'dialog',
    intervalControlMode = 'dialog',
    priceMarketCapControlMode = 'settings',
    layoutMode = 'mobile',
    mobileToolbarExtra,
    trailingControl,
    chartTimezone,
    isFullscreen = false,
    fullscreenHeader,
    onChartSwitch,
    onIntervalChange,
    onIndicatorSelect,
    onChartTypeChange,
    onResetLayout,
    onPriceScaleModeChange,
    onPriceMarketCapModeChange,
    onCalendarPanelSubmit,
    onOpenChartSettings,
    onControlInteraction,
    onUndo,
    onRedo,
    onFullscreenChange,
  }: ITradingViewV2ChartControlsContainerProps) => {
    const { getActiveIndicatorValues, updateActiveIndicatorValue } =
      nativeIndicatorState;
    const {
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
      nextChartType,
      nextChartTypeLabel,
      priceMarketCap,
      priceMarketCapSettings,
      priceScale,
      settingsEnabled,
      showChartTypeSelect,
      showChartTypeToggle,
      showIndicatorPopover,
      showPriceMarketCapSelect,
    } = useNativeChartControls({
      intervalConfig,
      nativeChartControlsConfig,
      nativeIndicatorState,
      chartTypeControlMode,
      indicatorControlMode,
      priceMarketCapControlMode,
    });
    // Match the native chart's mobile toolbar: chart style moves into
    // settings and indicators open from the bottom quick bar.
    const shouldHideMobileChartTools =
      layoutMode === 'mobile' && enableNativeChartSettings;
    const mobileChartStyle = useMemo(
      () =>
        shouldHideMobileChartTools && chartTypes.length > 1
          ? {
              chartTypes,
              activeChartType,
              onChartTypeChange,
            }
          : undefined,
      [
        activeChartType,
        chartTypes,
        onChartTypeChange,
        shouldHideMobileChartTools,
      ],
    );

    const handleNativeIndicatorSelect = useCallback(
      (indicatorName: string, desiredActive: boolean) => {
        updateActiveIndicatorValue(indicatorName, desiredActive);
        onIndicatorSelect(indicatorName, desiredActive);
      },
      [onIndicatorSelect, updateActiveIndicatorValue],
    );

    const handleIndicatorPress = useCallback(
      (indicator: ITradingViewIndicatorOption) => {
        const currentActiveIndicatorValues = getActiveIndicatorValues();
        if (
          !canToggleTradingViewNativeIndicatorOn({
            indicatorValue: indicator.value,
            activeIndicatorValues: currentActiveIndicatorValues,
            maxSelectableSubIndicatorCount,
          })
        ) {
          return;
        }

        const desiredActive = !currentActiveIndicatorValues.has(
          indicator.value,
        );
        handleNativeIndicatorSelect(indicator.label, desiredActive);
      },
      [
        getActiveIndicatorValues,
        handleNativeIndicatorSelect,
        maxSelectableSubIndicatorCount,
      ],
    );

    const showIndicatorsDialog = useShowNativeIndicatorsDialog({
      nativeChartControlsConfig,
      nativeIndicatorState,
      maxSelectableSubIndicatorCount,
      onIndicatorSelect,
      onResetLayout,
      onControlInteraction,
    });

    const showChartSettingsDialog = useCallback(() => {
      if (!settingsEnabled) {
        return;
      }

      Dialog.show({
        title: chartSettingsTitle,
        showFooter: false,
        testID: 'trading-view-native-chart-settings-dialog',
        renderContent: (
          <ChartSettingsDialogContent
            chartTypes={chartTypes}
            activeChartType={activeChartType}
            priceMarketCap={priceMarketCapSettings}
            priceScale={priceScale}
            onChartTypeChange={onChartTypeChange}
            onPriceMarketCapModeChange={onPriceMarketCapModeChange}
            onPriceScaleModeChange={onPriceScaleModeChange}
          />
        ),
      });
    }, [
      activeChartType,
      chartSettingsTitle,
      chartTypes,
      onChartTypeChange,
      onPriceMarketCapModeChange,
      onPriceScaleModeChange,
      priceMarketCapSettings,
      priceScale,
      settingsEnabled,
    ]);

    const showNewChartSettingsDialog = useCallback(() => {
      if (!enableNativeChartSettings) {
        return;
      }

      onControlInteraction?.();
      showTradingViewChartSettingsDialog();
    }, [enableNativeChartSettings, onControlInteraction]);

    const hostRows = useContext(
      TradingViewMobileChartSettingsHostContext,
    )?.dialogRows;
    const showMobileChartSettingsDialog = useCallback(() => {
      if (!enableNativeChartSettings) {
        return;
      }

      onControlInteraction?.();
      Dialog.show({
        title: chartSettingsTitle,
        showFooter: false,
        testID: 'trading-view-native-chart-settings-quick-dialog',
        renderContent: (
          <TradingViewMobileChartSettingsDialogContent
            chartMode="tradingView"
            tradingViewChartStyle={
              isControlsReady ? mobileChartStyle : undefined
            }
            hostRows={hostRows}
            onChartSwitch={onChartSwitch}
            onOpenSettings={
              isControlsReady
                ? (onOpenChartSettings ?? showTradingViewChartSettingsDialog)
                : undefined
            }
          />
        ),
      });
    }, [
      chartSettingsTitle,
      enableNativeChartSettings,
      hostRows,
      isControlsReady,
      mobileChartStyle,
      onChartSwitch,
      onControlInteraction,
      onOpenChartSettings,
    ]);

    const handleChartTypeToggle = useCallback(() => {
      if (nextChartType) {
        onControlInteraction?.();
        onChartTypeChange(nextChartType.value);
      }
    }, [nextChartType, onChartTypeChange, onControlInteraction]);

    const handleFullscreenToggle = useCallback(() => {
      onControlInteraction?.();
      onFullscreenChange?.(!isFullscreen);
    }, [isFullscreen, onControlInteraction, onFullscreenChange]);

    const handleUndo = useCallback(() => {
      onControlInteraction?.();
      onUndo?.();
    }, [onControlInteraction, onUndo]);

    const handleRedo = useCallback(() => {
      onControlInteraction?.();
      onRedo?.();
    }, [onControlInteraction, onRedo]);

    const handleSettingsPress = useCallback(() => {
      if (
        enableNativeChartSettings &&
        layoutMode === 'mobile' &&
        (onChartSwitch || mobileChartStyle)
      ) {
        showMobileChartSettingsDialog();
        return;
      }

      if (onOpenChartSettings) {
        onControlInteraction?.();
        onOpenChartSettings();
        return;
      }

      if (enableNativeChartSettings) {
        showNewChartSettingsDialog();
        return;
      }

      showChartSettingsDialog();
    }, [
      enableNativeChartSettings,
      layoutMode,
      mobileChartStyle,
      onChartSwitch,
      onControlInteraction,
      onOpenChartSettings,
      showChartSettingsDialog,
      showMobileChartSettingsDialog,
      showNewChartSettingsDialog,
    ]);
    return (
      <TradingViewChartControls
        intervalConfig={intervalConfig}
        activeChartType={activeChartType}
        activeIndicatorValues={activeIndicatorValues}
        chartSettingsTitle={chartSettingsTitle}
        chartStyleTitle={chartStyleTitle}
        chartTypeToggleIcon={chartTypeToggleIcon}
        chartTypes={chartTypes}
        hasVisibleControls={hasVisibleControls || enableNativeChartSettings}
        hasVisibleIndicators={
          hasVisibleIndicators && !shouldHideMobileChartTools
        }
        hasVisibleIntervalSelector={hasVisibleIntervalSelector}
        indicators={indicators}
        indicatorsTitle={indicatorsTitle}
        nextChartTypeLabel={nextChartTypeLabel}
        priceMarketCap={priceMarketCap}
        settingsEnabled={settingsEnabled || enableNativeChartSettings}
        showChartTypeSelect={showChartTypeSelect && !shouldHideMobileChartTools}
        showChartTypeToggle={showChartTypeToggle && !shouldHideMobileChartTools}
        showIndicatorPopover={showIndicatorPopover}
        showPriceMarketCapSelect={showPriceMarketCapSelect}
        maxSelectableSubIndicatorCount={maxSelectableSubIndicatorCount}
        isControlsReady={isControlsReady}
        intervalControlMode={intervalControlMode}
        layoutMode={layoutMode}
        rightControl={
          layoutMode === 'mobile'
            ? (mobileToolbarExtra ??
              (!isControlsReady &&
              enableNativeChartSettings &&
              onChartSwitch ? (
                <IconButton
                  testID="trading-view-loading-chart-settings-trigger"
                  size="small"
                  variant="tertiary"
                  icon="SliderHorOutline"
                  iconSize="$5"
                  title={chartSettingsTitle}
                  onPress={showMobileChartSettingsDialog}
                  {...HEADER_ICON_BUTTON_STYLE_PROPS}
                />
              ) : undefined))
            : undefined
        }
        trailingControl={trailingControl}
        chartTimezone={chartTimezone}
        isFullscreen={isFullscreen}
        fullscreenHeader={fullscreenHeader}
        chartMode={layoutMode === 'desktop' ? 'tradingView' : undefined}
        onChartSwitch={layoutMode === 'desktop' ? onChartSwitch : undefined}
        onIntervalChange={onIntervalChange}
        onIndicatorPress={handleIndicatorPress}
        onShowIndicatorsDialog={showIndicatorsDialog}
        onChartTypeChange={onChartTypeChange}
        onChartTypeToggle={handleChartTypeToggle}
        onPriceMarketCapModeChange={onPriceMarketCapModeChange}
        onCalendarPanelSubmit={onCalendarPanelSubmit}
        onSettingsPress={handleSettingsPress}
        onControlInteraction={onControlInteraction}
        onUndo={onUndo ? handleUndo : undefined}
        onRedo={onRedo ? handleRedo : undefined}
        onFullscreenToggle={
          onFullscreenChange ? handleFullscreenToggle : undefined
        }
      />
    );
  },
);

TradingViewV2ChartControlsContainer.displayName =
  'TradingViewV2ChartControlsContainer';
