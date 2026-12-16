import {
  type ReactNode,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { noop } from 'lodash';
import { useIntl } from 'react-intl';

import { Dialog, Icon } from '@onekeyhq/components';
import {
  IndicatorListDialogContent,
  TradingViewChartControls,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import type {
  ITradingViewChartControlsProps,
  ITradingViewIndicatorOption,
  ITradingViewNativeIndicatorSelection,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import type { ITradingViewChartSettingsExtraSection } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings';
import { getTradingViewTimezone } from '@onekeyhq/kit/src/components/TradingView/utils/tradingViewTimezone';
import { showMarketChartSettingsDialog } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/MarketChartSettingsModal';
import type { IMarketChartSettingsExtraSectionsSource } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/MarketChartSettingsModal';
import { useHostDocument } from '@onekeyhq/shared/src/hostDocument';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  TradingViewNativeFullscreenTrailingInsetContext,
  getTradingViewNativeFullscreenTrailingReach,
} from './TradingViewNativeFullscreenTrailingInsetContext';
import {
  type ITradingViewNativeAnyIndicator,
  TRADING_VIEW_NATIVE_INDICATOR_CATALOG,
  isTradingViewNativeAnyIndicator,
} from './utils/chartIndicators/indicatorCatalog';
import {
  TRADING_VIEW_NATIVE_CHART_TYPE_OPTIONS,
  getTradingViewNativeChartTypeFromValue,
  getTradingViewNativeChartTypeValue,
} from './utils/chartType';

import type {
  ITradingViewNativeChartType,
  ITradingViewNativeStorageNamespace,
} from './types';
import type { ITradingViewNativeSubIndicatorPaneCounts } from '../TradingViewChartControls/indicatorSelector/indicatorUtils';

interface ITradingViewNativeChartControlsContainerProps {
  storageNamespace?: ITradingViewNativeStorageNamespace;
  activeChartType: ITradingViewNativeChartType;
  activeIndicatorValues: Set<string>;
  calendarAvailableTimeRange?: ITradingViewChartControlsProps['calendarAvailableTimeRange'];
  getCalendarInitialTimeRange?: ITradingViewChartControlsProps['getCalendarInitialTimeRange'];
  compactMobileLayout?: boolean;
  renderMobileIntervals?: ITradingViewChartControlsProps['renderMobileIntervals'];
  mobileControlsPaddingHorizontal?: number;
  mobileSettingsControl?: ReactNode;
  enableNativeChartSettings?: boolean;
  enablePreviousClose?: boolean;
  enableNavigationButtons?: boolean;
  /** The chart's own sections of the desktop chart settings dialog. */
  chartSettingsExtraSections?: readonly ITradingViewChartSettingsExtraSection[];
  intervalConfig: ITradingViewChartControlsProps['intervalConfig'];
  maxSelectableSubIndicatorCount?: number;
  /** Panes of each sub-indicator shown more than once; they count to the limit. */
  subIndicatorPaneCounts?: ITradingViewNativeSubIndicatorPaneCounts;
  layoutMode?: ITradingViewChartControlsProps['layoutMode'];
  flushDesktopControls?: ITradingViewChartControlsProps['flushDesktopControls'];
  leadingControl?: ITradingViewChartControlsProps['leadingControl'];
  trailingControl?: ITradingViewChartControlsProps['trailingControl'];
  layoutsControl?: ITradingViewChartControlsProps['layoutsControl'];
  showChartCloseControl?: boolean;
  isFullscreen?: boolean;
  fullscreenHeader?: ReactNode;
  isChartSwitchDisabled?: ITradingViewChartControlsProps['isChartSwitchDisabled'];
  onChartSwitch?: ITradingViewChartControlsProps['onChartSwitch'];
  onChartTypeChange: (chartType: ITradingViewNativeChartType) => void;
  onIntervalChange: ITradingViewChartControlsProps['onIntervalChange'];
  onChartClose?: () => void;
  onIndicatorChange: (
    indicator: ITradingViewNativeAnyIndicator,
    desiredActive: boolean,
  ) => void;
  onIndicatorSettingsPress: () => void;
  /** Opens Compare; the desktop row shows its button only when set. */
  onCompareSymbolsPress?: () => void;
  onIndicatorSelectionConfirm: (
    selection: ITradingViewNativeIndicatorSelection,
  ) => void | Promise<void>;
  onCalendarPanelOpen?: ITradingViewChartControlsProps['onCalendarPanelOpen'];
  onCalendarPanelSubmit?: ITradingViewChartControlsProps['onCalendarPanelSubmit'];
  onFullscreenChange?: (isFullscreen: boolean) => void;
}

type IExtraSections =
  | readonly ITradingViewChartSettingsExtraSection[]
  | undefined;

function createExtraSectionsSource(initialSections: IExtraSections) {
  let sections = initialSections;
  const listeners = new Set<() => void>();
  const source: IMarketChartSettingsExtraSectionsSource = {
    getSnapshot: () => sections,
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
  };
  const update = (nextSections: IExtraSections) => {
    if (nextSections === sections) return;
    sections = nextSections;
    listeners.forEach((onChange) => onChange());
  };
  return { source, update };
}

export const TradingViewNativeChartControlsContainer = memo(
  ({
    storageNamespace,
    activeChartType,
    activeIndicatorValues,
    calendarAvailableTimeRange,
    getCalendarInitialTimeRange,
    compactMobileLayout = false,
    renderMobileIntervals,
    mobileControlsPaddingHorizontal,
    mobileSettingsControl,
    enableNativeChartSettings = false,
    enablePreviousClose = false,
    enableNavigationButtons = false,
    chartSettingsExtraSections,
    intervalConfig,
    maxSelectableSubIndicatorCount,
    subIndicatorPaneCounts,
    layoutMode = 'mobile',
    flushDesktopControls,
    leadingControl,
    trailingControl,
    layoutsControl,
    showChartCloseControl = true,
    isFullscreen = false,
    fullscreenHeader,
    isChartSwitchDisabled,
    onChartSwitch,
    onChartTypeChange,
    onIntervalChange,
    onChartClose,
    onIndicatorChange,
    onIndicatorSettingsPress,
    onCompareSymbolsPress,
    onIndicatorSelectionConfirm,
    onCalendarPanelOpen,
    onCalendarPanelSubmit,
    onFullscreenChange,
  }: ITradingViewNativeChartControlsContainerProps) => {
    const intl = useIntl();
    // Set inside the iOS fullscreen page when the right inset is clear; the
    // row reaches as far as the rail, keeping the exit control above it.
    const clearTrailingInset = getTradingViewNativeFullscreenTrailingReach(
      useContext(TradingViewNativeFullscreenTrailingInsetContext),
    );
    const chartStyleTitle = intl.formatMessage({
      id: ETranslations.market_chart_style,
    });
    const activeChartTypeValue =
      getTradingViewNativeChartTypeValue(activeChartType);
    const settingsEnabled =
      enableNativeChartSettings && layoutMode === 'desktop';
    const mobileSettingsButton =
      layoutMode === 'mobile' && !onChartClose ? mobileSettingsControl : null;
    const hostDocument = useHostDocument();
    // An open dialog follows the chart's sections, e.g. it drops one whose
    // developer setting goes off in another window.
    const [extraSections] = useState(() =>
      createExtraSectionsSource(chartSettingsExtraSections),
    );
    useEffect(() => {
      extraSections.update(chartSettingsExtraSections);
    }, [chartSettingsExtraSections, extraSections]);
    const handleSettingsPress = useCallback(() => {
      showMarketChartSettingsDialog({
        hostDocument,
        showPreviousClose: enablePreviousClose,
        showNavigationButtons: enableNavigationButtons,
        ...(storageNamespace ? { storageNamespace } : {}),
        ...(chartSettingsExtraSections
          ? { extraSections: extraSections.source }
          : {}),
      });
    }, [
      chartSettingsExtraSections,
      enableNavigationButtons,
      enablePreviousClose,
      extraSections,
      hostDocument,
      storageNamespace,
    ]);
    const indicators = useMemo<ITradingViewIndicatorOption[]>(
      () =>
        TRADING_VIEW_NATIVE_INDICATOR_CATALOG.map(({ id, label }) => {
          const paneCount = subIndicatorPaneCounts?.[id];
          return {
            active: activeIndicatorValues.has(id),
            label,
            value: id,
            ...(paneCount === undefined ? {} : { paneCount }),
          };
        }),
      [activeIndicatorValues, subIndicatorPaneCounts],
    );
    const indicatorsTitle = intl.formatMessage({
      id: ETranslations.market_indicators,
    });
    const handleFullscreenToggle = useCallback(() => {
      onFullscreenChange?.(!isFullscreen);
    }, [isFullscreen, onFullscreenChange]);
    const handleChartTypeChange = useCallback(
      (chartTypeValue: number) => {
        const nextChartType =
          getTradingViewNativeChartTypeFromValue(chartTypeValue);
        if (nextChartType && nextChartType !== activeChartType) {
          onChartTypeChange(nextChartType);
        }
      },
      [activeChartType, onChartTypeChange],
    );
    const handleIndicatorPress = useCallback(
      (indicator: ITradingViewIndicatorOption) => {
        if (!isTradingViewNativeAnyIndicator(indicator.value)) {
          return;
        }
        onIndicatorChange(
          indicator.value,
          !activeIndicatorValues.has(indicator.value),
        );
      },
      [activeIndicatorValues, onIndicatorChange],
    );
    const handleIndicatorSelect = useCallback(
      (indicatorName: string, desiredActive: boolean) => {
        if (isTradingViewNativeAnyIndicator(indicatorName)) {
          onIndicatorChange(indicatorName, desiredActive);
        }
      },
      [onIndicatorChange],
    );
    const showIndicatorsDialog = useCallback(() => {
      if (layoutMode === 'desktop') {
        onIndicatorSettingsPress();
        return;
      }

      Dialog.show({
        title: indicatorsTitle,
        showFooter: false,
        testID: 'trading-view-native-indicators-dialog',
        renderContent: (
          <IndicatorListDialogContent
            indicators={indicators}
            maxSelectableSubIndicatorCount={maxSelectableSubIndicatorCount}
            onSelect={handleIndicatorSelect}
            onSelectionConfirm={onIndicatorSelectionConfirm}
            onResetLayout={noop}
            onSettingsPress={onIndicatorSettingsPress}
          />
        ),
      });
    }, [
      handleIndicatorSelect,
      indicators,
      indicatorsTitle,
      layoutMode,
      maxSelectableSubIndicatorCount,
      onIndicatorSettingsPress,
      onIndicatorSelectionConfirm,
    ]);
    const shouldShowChartCloseControl =
      Boolean(onChartClose) && showChartCloseControl;
    const closeControl = shouldShowChartCloseControl ? (
      <Icon
        name="ChevronTriangleDownSmallSolid"
        size="$5"
        color="$iconSubdued"
      />
    ) : null;
    const closeLabel = intl.formatMessage({ id: ETranslations.global_close });

    return (
      <TradingViewChartControls
        backgroundColor="$transparent"
        calendarAvailableTimeRange={calendarAvailableTimeRange}
        getCalendarInitialTimeRange={getCalendarInitialTimeRange}
        compactMobileLayout={compactMobileLayout}
        renderMobileIntervals={renderMobileIntervals}
        mobileControlsPaddingHorizontal={mobileControlsPaddingHorizontal}
        intervalConfig={intervalConfig}
        activeChartType={activeChartTypeValue}
        activeIndicatorValues={activeIndicatorValues}
        chartSettingsTitle={intl.formatMessage({
          id: ETranslations.market_chart_settings,
        })}
        chartStyleTitle={chartStyleTitle}
        chartTypeToggleIcon="TradingViewCandlesOutline"
        chartTypes={TRADING_VIEW_NATIVE_CHART_TYPE_OPTIONS}
        hasVisibleControls
        hasVisibleIndicators={
          !compactMobileLayout && !onChartClose && !mobileSettingsButton
        }
        hasVisibleIntervalSelector
        indicators={indicators}
        indicatorsTitle={indicatorsTitle}
        maxSelectableSubIndicatorCount={maxSelectableSubIndicatorCount}
        nextChartTypeLabel={chartStyleTitle}
        priceMarketCap={undefined}
        settingsEnabled={settingsEnabled}
        showChartTypeSelect={!compactMobileLayout && !mobileSettingsButton}
        showChartTypeToggle={false}
        showIndicatorPopover={false}
        showPriceMarketCapSelect={false}
        isControlsReady
        intervalControlMode={layoutMode === 'desktop' ? 'popover' : 'dialog'}
        layoutMode={layoutMode}
        flushDesktopControls={flushDesktopControls}
        leadingControl={leadingControl}
        trailingControl={trailingControl}
        layoutsControl={layoutsControl}
        chartTimezone={getTradingViewTimezone()}
        isFullscreen={isFullscreen}
        fullscreenHeader={fullscreenHeader}
        clearTrailingInset={clearTrailingInset}
        chartMode={layoutMode === 'desktop' ? 'native' : undefined}
        isChartSwitchDisabled={isChartSwitchDisabled}
        onChartSwitch={layoutMode === 'desktop' ? onChartSwitch : undefined}
        rightControl={closeControl ?? mobileSettingsButton}
        rightControlLabel={shouldShowChartCloseControl ? closeLabel : undefined}
        onIntervalChange={onIntervalChange}
        onCompareSymbolsPress={
          layoutMode === 'desktop' ? onCompareSymbolsPress : undefined
        }
        compareSymbolsTitle={intl.formatMessage({
          id: ETranslations.market_chart_compare__title,
        })}
        onIndicatorPress={handleIndicatorPress}
        onShowIndicatorsDialog={showIndicatorsDialog}
        onChartTypeChange={handleChartTypeChange}
        onChartTypeToggle={noop}
        onPriceMarketCapModeChange={noop}
        onCalendarPanelOpen={onCalendarPanelOpen}
        onCalendarPanelSubmit={onCalendarPanelSubmit}
        onSettingsPress={handleSettingsPress}
        onFullscreenToggle={
          onFullscreenChange ? handleFullscreenToggle : undefined
        }
        onRightControlPress={
          shouldShowChartCloseControl ? onChartClose : undefined
        }
      />
    );
  },
);

TradingViewNativeChartControlsContainer.displayName =
  'TradingViewNativeChartControlsContainer';
