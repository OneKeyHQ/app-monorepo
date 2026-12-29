import { useIntl } from 'react-intl';
import { useWindowDimensions } from 'react-native';

import {
  Button,
  Divider,
  ScrollView,
  Stack,
  XStack,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { TRADING_VIEW_NATIVE_THEME_COLORS } from '@onekeyhq/shared/types/tradingViewNative';

import {
  TradingViewIndicatorLineRow,
  TradingViewIndicatorOpacitySlider,
  TradingViewIndicatorParameterRow,
  groupTradingViewIndicatorParameters,
} from './TradingViewIndicatorFields';
import {
  getTradingViewIndicatorInstanceLabel,
  getTradingViewIndicatorInstanceTitle,
} from './TradingViewIndicatorInstances';
import {
  TradingViewIndicatorScopeTabs,
  TradingViewIndicatorSidebar,
} from './TradingViewIndicatorNavigation';
import { TradingViewSettingsDialog } from './TradingViewSettingsDialog';
import { SettingsGroup } from './TradingViewSettingsPrimitives';

import type { ITradingViewSettingsDialogRef } from './TradingViewSettingsDialog';
import type {
  ITradingViewIndicatorSettingsValue,
  ITradingViewSettingsMockColorRole,
  ITradingViewSettingsMockIndicator,
  ITradingViewSettingsMockIndicatorScope,
  ITradingViewSettingsMockLineStyle,
} from './TradingViewSettingsMockState';

const TRADING_VIEW_INDICATOR_FOOTER_MIN_HEIGHT = 72;
const TRADING_VIEW_INDICATOR_SIDEBAR_WIDTH = 192;
// Focused mode lives in a mobile sheet and keeps its own body budget.
const TRADING_VIEW_INDICATOR_FOCUSED_BODY_HEIGHT = 418;
const TRADING_VIEW_INDICATOR_FOCUSED_SETTINGS_VERTICAL_MARGIN = 16;

function TradingViewIndicatorContent({
  mobileLayout = false,
  indicator,
  title,
  onToggleLine,
  onLinePeriodChange,
  onLineStyleChange,
  onLineSecondaryStyleChange,
  onLineColorChange,
  onOpacityChange,
  onOpacityColorChange,
  onParameterChange,
}: {
  mobileLayout?: boolean;
  indicator: ITradingViewSettingsMockIndicator | undefined;
  /** Shown instead of the indicator's own title, e.g. a numbered instance's. */
  title?: string;
  onToggleLine: (lineId: string, enabled: boolean) => void;
  onLinePeriodChange: (lineId: string, period: number) => void;
  onLineStyleChange: (
    lineId: string,
    style: ITradingViewSettingsMockLineStyle,
  ) => void;
  onLineSecondaryStyleChange: (
    lineId: string,
    style: ITradingViewSettingsMockLineStyle,
  ) => void;
  onLineColorChange: (lineId: string, color: string) => void;
  onOpacityChange: (indicatorId: string, opacity: number) => void;
  onOpacityColorChange: (
    indicatorId: string,
    role: ITradingViewSettingsMockColorRole,
    color: string,
  ) => void;
  onParameterChange: (parameterId: string, value: number) => void;
}) {
  const intl = useIntl();

  if (!indicator) {
    return null;
  }

  const parameterRows = groupTradingViewIndicatorParameters(
    indicator.parameters,
  );

  return (
    <ScrollView
      testID="trading-view-indicator-settings-content"
      flex={1}
      minHeight={0}
      contentContainerStyle={{ pb: '$5' }}
    >
      {/* The mobile settings page prints the indicator name in its own
          header, so the group only carries the title on desktop. */}
      <SettingsGroup
        title={mobileLayout ? undefined : (title ?? indicator.title)}
        description={indicator.description}
      >
        {parameterRows.map((parameters) => (
          <TradingViewIndicatorParameterRow
            key={parameters[0]?.rowId ?? parameters[0]?.id}
            parameters={parameters}
            onChange={onParameterChange}
          />
        ))}
        {mobileLayout && parameterRows.length ? <Divider my="$4" /> : null}
        {indicator.lines.map((line) => (
          <TradingViewIndicatorLineRow
            key={line.id}
            line={line}
            onToggleLine={onToggleLine}
            onPeriodChange={onLinePeriodChange}
            onStyleChange={onLineStyleChange}
            onSecondaryStyleChange={onLineSecondaryStyleChange}
            onColorChange={onLineColorChange}
          />
        ))}
      </SettingsGroup>
      {indicator.showOpacity !== false ? (
        <SettingsGroup>
          <TradingViewIndicatorOpacitySlider
            value={indicator.opacity}
            label={intl.formatMessage({
              id: ETranslations.market_chart_indicator_transparency__label,
            })}
            upColor={
              indicator.opacityColors?.upColor ??
              TRADING_VIEW_NATIVE_THEME_COLORS.positive
            }
            downColor={
              indicator.opacityColors?.downColor ??
              TRADING_VIEW_NATIVE_THEME_COLORS.negative
            }
            onChange={(value) => onOpacityChange(indicator.id, value)}
            onColorChange={(role, color) =>
              onOpacityColorChange(indicator.id, role, color)
            }
          />
        </SettingsGroup>
      ) : null}
    </ScrollView>
  );
}

export function TradingViewIndicatorSettingsDialog({
  dialogRef,
  displayMode,
  mobileLayout = false,
  value,
  maxActiveSubIndicatorCount,
  selectedIndicatorScope,
  selectedIndicatorId,
  visibleIndicators,
  selectedIndicator,
  onScopeChange,
  onSelectIndicator,
  onToggleIndicator,
  onToggleLine,
  onLinePeriodChange,
  onLineStyleChange,
  onLineSecondaryStyleChange,
  onLineColorChange,
  onOpacityChange,
  onOpacityColorChange,
  onParameterChange,
  onAddIndicatorInstance,
  onRemoveIndicatorInstance,
  onReset,
  onResetIndicator,
  onConfirm,
  onClose,
  isSubmitting = false,
}: {
  dialogRef?: ITradingViewSettingsDialogRef;
  displayMode: 'focused' | 'full';
  mobileLayout?: boolean;
  value: ITradingViewIndicatorSettingsValue;
  maxActiveSubIndicatorCount: number | null;
  selectedIndicatorScope: ITradingViewSettingsMockIndicatorScope;
  selectedIndicatorId: string;
  visibleIndicators: ITradingViewSettingsMockIndicator[];
  selectedIndicator: ITradingViewSettingsMockIndicator | undefined;
  onScopeChange: (scope: ITradingViewSettingsMockIndicatorScope) => void;
  onSelectIndicator: (indicatorId: string) => void;
  onToggleIndicator: (indicatorId: string, active: boolean) => void;
  onToggleLine: (lineId: string, enabled: boolean) => void;
  onLinePeriodChange: (lineId: string, period: number) => void;
  onLineStyleChange: (
    lineId: string,
    style: ITradingViewSettingsMockLineStyle,
  ) => void;
  onLineSecondaryStyleChange: (
    lineId: string,
    style: ITradingViewSettingsMockLineStyle,
  ) => void;
  onLineColorChange: (lineId: string, color: string) => void;
  onOpacityChange: (indicatorId: string, opacity: number) => void;
  onOpacityColorChange: (
    indicatorId: string,
    role: ITradingViewSettingsMockColorRole,
    color: string,
  ) => void;
  onParameterChange: (parameterId: string, value: number) => void;
  /** Set where a sub-indicator can be shown in more than one pane. */
  onAddIndicatorInstance?: (indicatorId: string) => void;
  onRemoveIndicatorInstance?: (indicatorId: string) => void;
  /** Resets every indicator in the full dialog, or the focused one. */
  onReset: () => void;
  /** Resets only the selected indicator in the draft, its checkbox included. */
  onResetIndicator: () => void;
  onConfirm?: () => boolean | Promise<boolean>;
  onClose?: () => void;
  isSubmitting?: boolean;
}) {
  const intl = useIntl();
  const isFocused = displayMode === 'focused';
  const { height: windowHeight } = useWindowDimensions();
  const { bottom: safeAreaBottom, top: safeAreaTop } = useSafeAreaInsets();
  const focusedMaxHeight = Math.max(
    windowHeight -
      safeAreaTop -
      safeAreaBottom -
      TRADING_VIEW_INDICATOR_FOCUSED_SETTINGS_VERTICAL_MARGIN,
    0,
  );

  if (mobileLayout) {
    const mobileMaxHeight = Math.max(focusedMaxHeight - 160, 160);
    return (
      <YStack
        testID="trading-view-mobile-indicator-settings"
        h={Math.min(
          TRADING_VIEW_INDICATOR_FOCUSED_BODY_HEIGHT +
            TRADING_VIEW_INDICATOR_FOOTER_MIN_HEIGHT,
          mobileMaxHeight,
        )}
        maxHeight={mobileMaxHeight}
        gap="$4"
      >
        <Stack
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          testID="trading-view-mobile-indicator-settings-body"
          flex={1}
          minHeight={0}
          pointerEvents={isSubmitting ? 'none' : 'auto'}
        >
          <TradingViewIndicatorContent
            mobileLayout
            indicator={selectedIndicator}
            onToggleLine={onToggleLine}
            onLinePeriodChange={onLinePeriodChange}
            onLineStyleChange={onLineStyleChange}
            onLineSecondaryStyleChange={onLineSecondaryStyleChange}
            onLineColorChange={onLineColorChange}
            onOpacityChange={onOpacityChange}
            onOpacityColorChange={onOpacityColorChange}
            onParameterChange={onParameterChange}
          />
        </Stack>
        <XStack
          testID="trading-view-mobile-indicator-settings-footer"
          gap="$3"
          flexShrink={0}
        >
          <Button
            testID="trading-view-indicator-settings-mock-reset"
            flex={1}
            size="large"
            disabled={isSubmitting}
            onPress={onReset}
          >
            {intl.formatMessage({ id: ETranslations.global_reset })}
          </Button>
          <Button
            testID="trading-view-indicator-settings-mock-confirm"
            flex={1}
            size="large"
            variant="primary"
            disabled={isSubmitting}
            loading={isSubmitting}
            onPress={() => void onConfirm?.()}
          >
            {intl.formatMessage({ id: ETranslations.global_confirm })}
          </Button>
        </XStack>
      </YStack>
    );
  }

  return (
    <TradingViewSettingsDialog
      dialogRef={dialogRef}
      testID="trading-view-indicator-settings-dialog"
      testIDPrefix="trading-view-indicator-settings"
      title={intl.formatMessage({ id: ETranslations.market_indicators })}
      isSubmitting={isSubmitting}
      // Focused mode edits one indicator, so its Reset is already scoped.
      resetMenuItems={
        !isFocused && selectedIndicator
          ? [
              {
                testID: 'trading-view-indicator-settings-reset-indicator',
                label: intl.formatMessage(
                  {
                    id: ETranslations.market_chart_indicator_reset_only__action,
                  },
                  {
                    // The name its row has, numbered for an added instance.
                    name: getTradingViewIndicatorInstanceLabel(
                      visibleIndicators,
                      selectedIndicator,
                    ),
                  },
                ),
                onPress: () => onResetIndicator(),
              },
            ]
          : undefined
      }
      onReset={onReset}
      onCancel={onClose}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      {(footer) => (
        <YStack
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          flex={1}
          minHeight={0}
          pointerEvents={isSubmitting ? 'none' : 'auto'}
        >
          {isFocused ? null : (
            <TradingViewIndicatorScopeTabs
              value={selectedIndicatorScope}
              indicators={value.indicators}
              maxActiveSubIndicatorCount={maxActiveSubIndicatorCount}
              onChange={onScopeChange}
            />
          )}
          <XStack
            testID="trading-view-indicator-settings-body"
            flex={1}
            minHeight={0}
          >
            {isFocused ? null : (
              <YStack
                testID="trading-view-indicator-sidebar-container"
                width={TRADING_VIEW_INDICATOR_SIDEBAR_WIDTH}
                height="100%"
                flexShrink={0}
                minHeight={0}
                borderRightWidth="$px"
                borderRightColor="$neutral3"
              >
                <TradingViewIndicatorSidebar
                  indicators={visibleIndicators}
                  selectedIndicatorId={selectedIndicatorId}
                  onSelect={onSelectIndicator}
                  onToggle={onToggleIndicator}
                  onAddInstance={onAddIndicatorInstance}
                  onRemoveInstance={onRemoveIndicatorInstance}
                />
              </YStack>
            )}
            <YStack flex={1} minWidth={0} minHeight={0}>
              <TradingViewIndicatorContent
                indicator={selectedIndicator}
                title={
                  selectedIndicator
                    ? getTradingViewIndicatorInstanceTitle(
                        visibleIndicators,
                        selectedIndicator,
                      )
                    : undefined
                }
                onToggleLine={onToggleLine}
                onLinePeriodChange={onLinePeriodChange}
                onLineStyleChange={onLineStyleChange}
                onLineSecondaryStyleChange={onLineSecondaryStyleChange}
                onLineColorChange={onLineColorChange}
                onOpacityChange={onOpacityChange}
                onOpacityColorChange={onOpacityColorChange}
                onParameterChange={onParameterChange}
              />
              {footer}
            </YStack>
          </XStack>
        </YStack>
      )}
    </TradingViewSettingsDialog>
  );
}
