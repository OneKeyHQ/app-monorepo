// cspell:ignore heikin Ashi
import { useCallback, useMemo, useRef, useState } from 'react';
import type { ComponentType, ReactNode, Ref } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Page,
  ScrollView,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';
import { DesktopTabItem } from '@onekeyhq/components/src/layouts/Navigation/Tab/TabBar/DesktopTabItem';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { TRADING_VIEW_NATIVE_THEME_COLORS } from '@onekeyhq/shared/types/tradingViewNative';

import { CHART_TYPE_ICONS } from '../utils/NativeChartControlsShared';

import { TradingViewDataPanelStyleOptions } from './TradingViewDataPanelStyleOptions';
import { TradingViewSettingsDialog } from './TradingViewSettingsDialog';
import {
  createTradingViewChartSettingsValue,
  toggleTradingViewSettingsMockAppearanceItem,
  updateTradingViewSettingsMockAppearanceItemColor,
} from './TradingViewSettingsMockState';
import {
  CHART_DISPLAY_SELECT_WIDTH,
  SettingsCheckboxRow,
  SettingsColorField,
  SettingsColorPicker,
  SettingsGroup,
  SettingsRow,
  SettingsSelect,
} from './TradingViewSettingsPrimitives';
import { useSettingsDraftValue } from './TradingViewSettingsShared';

import type { ITradingViewSettingsDialogRef } from './TradingViewSettingsDialog';
import type {
  ITradingViewChartSettingsOptions,
  ITradingViewChartSettingsPriceColorMode,
  ITradingViewChartSettingsValue,
  ITradingViewSettingsMockAppearanceItem,
  ITradingViewSettingsMockAppearanceSectionId,
  ITradingViewSettingsMockColorRole,
} from './TradingViewSettingsMockState';

const NAVIGATION_TRANSLATION_IDS: Record<
  ITradingViewSettingsMockAppearanceSectionId,
  ETranslations
> = {
  candles: ETranslations.market_chart_settings__candles,
  coordinates: ETranslations.market_chart_settings__scales,
  events: ETranslations.market_chart_settings__events,
  layout: ETranslations.market_chart_settings__canvas,
};

const OPTION_TRANSLATION_IDS: Record<
  Exclude<keyof ITradingViewChartSettingsOptions, 'previousClose'>,
  ETranslations
> = {
  yAxis: ETranslations.market_chart_settings__y_axis,
  countdown: ETranslations.market_chart_settings__countdown,
  depth: ETranslations.market_chart_settings__depth,
  priceChange: ETranslations.market_chart_settings__price_change,
  latestPrice: ETranslations.market_chart_settings__latest_price,
  futureEvents: ETranslations.market_chart_settings__show_upcoming_events,
  pastEvents: ETranslations.market_chart_settings__show_past_events,
  // A tap shows the crosshair, and with it the candle summary.
  clickInteraction:
    ETranslations.market_chart_settings_tap_candle_summary__title,
  crossLine: ETranslations.market_chart_settings__crosshair,
  navigationButtons: ETranslations.chart_navigation_buttons__title,
  vibration: ETranslations.market_chart_settings_vibration__title,
};

const APPEARANCE_ITEM_TRANSLATION_IDS: Record<string, ETranslations> = {
  body: ETranslations.market_chart_settings__body,
  border: ETranslations.market_chart_settings__border,
  wick: ETranslations.market_chart_settings__wick,
};

const PRICE_COLOR_MODE_OPTIONS = ['greenUpRedDown', 'redUpGreenDown'] as const;
const LINE_STYLE_OPTIONS = ['solid', 'dashed'] as const;
const BACKGROUND_STYLE_OPTIONS = ['solid', 'gradient'] as const;
const GRID_STYLE_OPTIONS = ['both', 'horizontal', 'vertical', 'none'] as const;
const DATA_PANEL_TITLE_TRANSLATION_ID =
  ETranslations.market_chart_settings_candle_summary__title;
const BACKGROUND_STYLE_TRANSLATION_IDS = {
  solid: ETranslations.market_chart_settings__solid_color,
  gradient: ETranslations.market_chart_settings__gradient,
};

const TREND_COLOR_PRESETS = {
  modern: {
    positive: TRADING_VIEW_NATIVE_THEME_COLORS.brand,
    negative: TRADING_VIEW_NATIVE_THEME_COLORS.quaternary,
  },
  classic: {
    positive: TRADING_VIEW_NATIVE_THEME_COLORS.positive,
    negative: TRADING_VIEW_NATIVE_THEME_COLORS.negative,
  },
} as const;

function applyChartTrendColors(
  value: ITradingViewChartSettingsValue,
  priceColorMode: ITradingViewChartSettingsPriceColorMode,
): ITradingViewChartSettingsValue {
  const preset = TREND_COLOR_PRESETS.classic;
  const trendColors =
    priceColorMode === 'greenUpRedDown'
      ? {
          upColor: preset.positive,
          downColor: preset.negative,
        }
      : {
          upColor: preset.negative,
          downColor: preset.positive,
        };

  return {
    ...value,
    colorMode: 'classic',
    priceColorMode,
    appearanceSections: value.appearanceSections.map((section) =>
      section.id === 'candles'
        ? {
            ...section,
            items: section.items.map((item) => ({
              ...item,
              ...trendColors,
            })),
          }
        : section,
    ),
    latestPriceLine: {
      ...value.latestPriceLine,
      ...trendColors,
    },
  };
}

function SettingsColorPair({
  item,
  disabled,
  onToggle,
  onColorChange,
}: {
  item: ITradingViewSettingsMockAppearanceItem;
  disabled: boolean;
  onToggle: (itemId: string, enabled: boolean) => void;
  onColorChange: (
    itemId: string,
    role: ITradingViewSettingsMockColorRole,
    color: string,
  ) => void;
}) {
  const intl = useIntl();
  const label =
    APPEARANCE_ITEM_TRANSLATION_IDS[item.id] !== undefined
      ? intl.formatMessage({
          id: APPEARANCE_ITEM_TRANSLATION_IDS[item.id],
        })
      : item.label;

  return (
    <SettingsCheckboxRow
      label={label}
      testID={item.id}
      value={item.enabled}
      disabled={disabled}
      onChange={(enabled) => onToggle(item.id, enabled)}
    >
      <XStack
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
        gap="$4"
        alignItems="center"
        opacity={item.enabled ? 1 : 0.5}
        pointerEvents={item.enabled && !disabled ? 'auto' : 'none'}
      >
        <SettingsColorField
          label={intl.formatMessage({
            id: ETranslations.market_chart_settings__up,
          })}
          value={item.upColor}
          disabled={disabled || !item.enabled}
          onChange={(color) => onColorChange(item.id, 'up', color)}
        />
        <SettingsColorField
          label={intl.formatMessage({
            id: ETranslations.market_chart_settings__down,
          })}
          value={item.downColor}
          disabled={disabled || !item.enabled}
          onChange={(color) => onColorChange(item.id, 'down', color)}
        />
      </XStack>
    </SettingsCheckboxRow>
  );
}

/** What the dialog's confirm and reset do for a consumer's section. */
export type ITradingViewChartSettingsExtraSectionHandle = {
  /** Saves the section's draft. */
  confirm: () => void | Promise<void>;
  /** Restores the section's defaults and saves them. */
  reset: () => void | Promise<void>;
};

export type ITradingViewChartSettingsExtraSectionProps = {
  ref?: Ref<ITradingViewChartSettingsExtraSectionHandle>;
  /**
   * Whether the sidebar shows this section. The component stays mounted while
   * another section shows, so it can keep a draft; it renders nothing then.
   */
  isSelected: boolean;
  disabled: boolean;
};

/** A sidebar section the consuming chart adds after the dialog's own. */
export type ITradingViewChartSettingsExtraSection = {
  id: string;
  icon: IKeyOfIcons;
  label: string;
  Component: ComponentType<ITradingViewChartSettingsExtraSectionProps>;
};

type IChartSettingsNavigationItem = Pick<
  ITradingViewChartSettingsExtraSection,
  'id' | 'icon' | 'label'
>;

function ChartSettingsExtraSectionHost({
  section: { Component, id },
  handles,
  isSelected,
  disabled,
}: {
  section: ITradingViewChartSettingsExtraSection;
  handles: Map<string, ITradingViewChartSettingsExtraSectionHandle>;
  isSelected: boolean;
  disabled: boolean;
}) {
  const setHandle = useCallback(
    (handle: ITradingViewChartSettingsExtraSectionHandle | null) => {
      if (handle) {
        handles.set(id, handle);
      } else {
        handles.delete(id);
      }
    },
    [handles, id],
  );
  return (
    <Component ref={setHandle} isSelected={isSelected} disabled={disabled} />
  );
}

const CHART_TYPE_PREFERENCES = [
  'auto',
  'candlestick',
  'heikinAshi',
  'bars',
  'line',
  'area',
] as const satisfies readonly ITradingViewChartSettingsValue['chartType'][];

const CHART_TYPE_PREFERENCE_ICONS = {
  auto: 'MagicStickOutline',
  ...CHART_TYPE_ICONS,
} as const satisfies Record<
  ITradingViewChartSettingsValue['chartType'],
  IKeyOfIcons
>;

export function TradingViewChartTypeSettingsRow({
  value,
  disabled = false,
  onChange,
}: {
  value: ITradingViewChartSettingsValue['chartType'];
  disabled?: boolean;
  onChange: (value: ITradingViewChartSettingsValue['chartType']) => void;
}) {
  const intl = useIntl();
  const title = intl.formatMessage({ id: ETranslations.market_chart_style });

  return (
    <SettingsRow label={title} testID="trading-view-settings-chart-type-row">
      <SettingsSelect
        testID="chart-type"
        title={title}
        value={value}
        options={CHART_TYPE_PREFERENCES}
        optionIcons={CHART_TYPE_PREFERENCE_ICONS}
        width={CHART_DISPLAY_SELECT_WIDTH}
        disabled={disabled}
        onChange={onChange}
      />
    </SettingsRow>
  );
}

function ChartSettingsNavigation({
  items,
  selectedSectionId,
  disabled,
  compact,
  onSelect,
}: {
  items: IChartSettingsNavigationItem[];
  selectedSectionId: string;
  disabled: boolean;
  compact: boolean;
  onSelect: (sectionId: string) => void;
}) {
  if (compact) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        flexGrow={0}
        borderBottomWidth="$px"
        borderBottomColor="$borderSubdued"
        contentContainerStyle={{
          px: '$4',
          py: '$2',
          gap: '$1',
        }}
      >
        {items.map((item) => {
          const selected = item.id === selectedSectionId;
          return (
            <Button
              key={item.id}
              testID={`trading-view-settings-section-${item.id}`}
              size="medium"
              icon={item.icon}
              variant={selected ? 'secondary' : 'tertiary'}
              disabled={disabled}
              onPress={() => onSelect(item.id)}
            >
              {item.label}
            </Button>
          );
        })}
      </ScrollView>
    );
  }

  return (
    <>
      {items.map((item) => (
        <DesktopTabItem
          key={item.id}
          testID={`trading-view-settings-section-${item.id}`}
          icon={item.icon}
          label={item.label}
          selected={item.id === selectedSectionId}
          size="medium"
          showTooltip={false}
          pointerEvents={disabled ? 'none' : 'auto'}
          opacity={disabled ? 0.5 : 1}
          onPress={() => onSelect(item.id)}
        />
      ))}
    </>
  );
}

function PriceMovementColorSelector({
  value,
  disabled,
  onChange,
}: {
  value: ITradingViewChartSettingsValue;
  disabled: boolean;
  onChange: (priceColorMode: ITradingViewChartSettingsPriceColorMode) => void;
}) {
  const intl = useIntl();
  return (
    <SettingsSelect
      testID="price-change-colors"
      width={176}
      title={intl.formatMessage({
        id: ETranslations.market_chart_settings__price_change_colors,
      })}
      value={value.priceColorMode}
      options={PRICE_COLOR_MODE_OPTIONS}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

export type ITradingViewChartSettingsProps = {
  dialogRef?: ITradingViewSettingsDialogRef;
  /** Use value for controlled committed state, or defaultValue for local state. */
  value?: ITradingViewChartSettingsValue;
  defaultValue?: ITradingViewChartSettingsValue;
  isSubmitting?: boolean;
  /** Called when the editable draft changes. */
  onChange?: (value: ITradingViewChartSettingsValue) => void;
  /** Receives the complete value after the user confirms the draft. */
  onConfirm?: (value: ITradingViewChartSettingsValue) => void | Promise<void>;
  /** Called after a confirmation or dialog reset has been committed locally. */
  onConfirmSuccess?: () => void | Promise<void>;
  /** Called when the external confirmation fails. */
  onConfirmError?: (error: unknown) => void;
  onCancel?: () => void;
  onClose?: () => void;
  /** Render the actions through the surrounding OneKey modal page. */
  usePageFooter?: boolean;
  /** Render the mobile settings as a single vertically scrolling list. */
  mobileLayout?: boolean;
  /** Show native chart type preferences in the settings content. */
  showChartType?: boolean;
  /**
   * Renders the first row of the chart display group, such as a chart source
   * switch. Call confirmDraft before leaving the page so pending edits persist.
   */
  renderChartDisplayLeadingRow?: (helpers: {
    confirmDraft: () => Promise<boolean>;
  }) => ReactNode;
  /**
   * Groups of the consuming page, after the color preferences, such as a
   * trading chart's display switches. They save on their own, not with the
   * draft.
   */
  hostGroups?: ReactNode;
  /** Hide sections that the consuming chart does not currently implement. */
  hiddenAppearanceSectionIds?: readonly ITradingViewSettingsMockAppearanceSectionId[];
  /** Hide options that the consuming chart does not currently implement. */
  hiddenOptionIds?: readonly (keyof ITradingViewChartSettingsOptions)[];
  /**
   * Sidebar sections of the consuming chart, after the dialog's own. Each
   * keeps its own draft, which the dialog's confirm and reset save. The mobile
   * layout has no sidebar and leaves them out.
   */
  extraSections?: readonly ITradingViewChartSettingsExtraSection[];
};

export function TradingViewChartSettings({
  dialogRef,
  value,
  defaultValue,
  isSubmitting = false,
  onChange,
  onConfirm,
  onConfirmSuccess,
  onConfirmError,
  onCancel,
  onClose,
  usePageFooter = false,
  mobileLayout = false,
  showChartType = false,
  renderChartDisplayLeadingRow,
  hostGroups,
  hiddenAppearanceSectionIds,
  hiddenOptionIds,
  extraSections,
}: ITradingViewChartSettingsProps) {
  const intl = useIntl();
  const { md } = useMedia();
  const [
    settingsValue,
    updateSettingsValue,
    commitSettingsValue,
    cancelSettingsValue,
  ] = useSettingsDraftValue({
    value,
    defaultValue,
    createDefaultValue: createTradingViewChartSettingsValue,
    onChange,
  });
  const [selectedSectionId, setSelectedSectionId] = useState<string>('candles');
  const [extraSectionHandles] = useState(
    () => new Map<string, ITradingViewChartSettingsExtraSectionHandle>(),
  );
  const [isCommitting, setIsCommitting] = useState(false);
  const isResettingRef = useRef(false);
  const submitInProgress = isSubmitting || isCommitting;

  const isAppearanceSectionVisible = useCallback(
    (sectionId: ITradingViewSettingsMockAppearanceSectionId) =>
      !hiddenAppearanceSectionIds?.includes(sectionId),
    [hiddenAppearanceSectionIds],
  );
  const isOptionVisible = useCallback(
    (optionId: keyof ITradingViewChartSettingsOptions) =>
      !hiddenOptionIds?.includes(optionId),
    [hiddenOptionIds],
  );
  const visibleAppearanceSections = useMemo(
    () =>
      settingsValue.appearanceSections.filter((section) =>
        isAppearanceSectionVisible(section.id),
      ),
    [isAppearanceSectionVisible, settingsValue.appearanceSections],
  );

  const selectedAppearanceSection = useMemo(
    () =>
      visibleAppearanceSections.find(
        (section) => section.id === selectedSectionId,
      ) ?? visibleAppearanceSections[0],
    [selectedSectionId, visibleAppearanceSections],
  );
  const effectiveSelectedAppearanceSectionId =
    selectedAppearanceSection?.id ?? 'candles';
  const selectedExtraSectionId = extraSections?.find(
    (section) => section.id === selectedSectionId,
  )?.id;
  const effectiveSelectedSectionId =
    selectedExtraSectionId ?? effectiveSelectedAppearanceSectionId;
  const navigationItems = useMemo<IChartSettingsNavigationItem[]>(
    () => [
      ...visibleAppearanceSections.map((section) => ({
        id: section.id,
        icon: section.icon,
        label: intl.formatMessage({
          id: NAVIGATION_TRANSLATION_IDS[section.id],
        }),
      })),
      ...(extraSections ?? []).map(({ id, icon, label }) => ({
        id,
        icon,
        label,
      })),
    ],
    [extraSections, intl, visibleAppearanceSections],
  );

  const handleOptionChange = useCallback(
    (key: keyof ITradingViewChartSettingsOptions, checked: boolean) => {
      updateSettingsValue((currentValue) => ({
        ...currentValue,
        options: {
          ...currentValue.options,
          [key]: checked,
        },
      }));
    },
    [updateSettingsValue],
  );

  const handleToggleAppearanceItem = useCallback(
    (itemId: string, enabled: boolean) => {
      updateSettingsValue((currentValue) =>
        toggleTradingViewSettingsMockAppearanceItem(
          currentValue,
          itemId,
          enabled,
        ),
      );
    },
    [updateSettingsValue],
  );

  const handleAppearanceItemColorChange = useCallback(
    (
      itemId: string,
      role: ITradingViewSettingsMockColorRole,
      color: string,
    ) => {
      updateSettingsValue((currentValue) =>
        updateTradingViewSettingsMockAppearanceItemColor(
          currentValue,
          itemId,
          role,
          color,
        ),
      );
    },
    [updateSettingsValue],
  );

  const handleLatestPriceColorChange = useCallback(
    (role: ITradingViewSettingsMockColorRole, color: string) => {
      updateSettingsValue((currentValue) => ({
        ...currentValue,
        latestPriceLine: {
          ...currentValue.latestPriceLine,
          [role === 'up' ? 'upColor' : 'downColor']: color,
        },
      }));
    },
    [updateSettingsValue],
  );

  const handleCancel = () => {
    cancelSettingsValue();
    onCancel?.();
  };

  const handleClose = () => {
    handleCancel();
    onClose?.();
  };

  const persistValue = async (
    nextValue: ITradingViewChartSettingsValue,
    extraSectionAction: keyof ITradingViewChartSettingsExtraSectionHandle,
  ) => {
    try {
      await onConfirm?.(nextValue);
      // The consuming chart's sections save with the chart settings.
      await Promise.all(
        [...extraSectionHandles.values()].map((handle) =>
          Promise.resolve(handle[extraSectionAction]()),
        ),
      );
      return { isCurrentDraft: commitSettingsValue(nextValue) };
    } catch (error) {
      onConfirmError?.(error);
      return null;
    }
  };

  const commitValue = async (nextValue: ITradingViewChartSettingsValue) => {
    setIsCommitting(true);
    try {
      return await persistValue(nextValue, 'confirm');
    } finally {
      setIsCommitting(false);
    }
  };

  const handleReset = async () => {
    if (submitInProgress || isResettingRef.current) {
      return;
    }
    isResettingRef.current = true;
    const resetValue = createTradingViewChartSettingsValue();
    updateSettingsValue(() => resetValue);
    // Keep controls enabled during the short save to avoid flashing the dialog.
    try {
      const result = await persistValue(resetValue, 'reset');
      if (result?.isCurrentDraft && !usePageFooter) {
        await onConfirmSuccess?.();
      }
    } catch (error) {
      onConfirmError?.(error);
    } finally {
      isResettingRef.current = false;
    }
  };

  const handleConfirm = async () => {
    if (submitInProgress || isResettingRef.current) {
      return false;
    }

    if (!(await commitValue(settingsValue))) {
      return false;
    }

    try {
      await onConfirmSuccess?.();
    } catch (error) {
      onConfirmError?.(error);
      return false;
    }
    return true;
  };

  const chartDisplayLeadingRow = renderChartDisplayLeadingRow?.({
    confirmDraft: handleConfirm,
  });

  const renderCandleSettings = () => (
    <YStack>
      {showChartType || chartDisplayLeadingRow ? (
        <SettingsGroup
          title={intl.formatMessage({
            id: ETranslations.market_chart_settings__chart_display,
          })}
        >
          {chartDisplayLeadingRow}
          {showChartType ? (
            <TradingViewChartTypeSettingsRow
              value={settingsValue.chartType}
              disabled={submitInProgress}
              onChange={(chartType) => {
                updateSettingsValue((currentValue) => ({
                  ...currentValue,
                  chartType,
                }));
              }}
            />
          ) : null}
        </SettingsGroup>
      ) : null}

      <SettingsGroup
        title={intl.formatMessage({
          id: ETranslations.market_chart_settings__color_preferences,
        })}
      >
        <SettingsRow
          label={intl.formatMessage({
            id: ETranslations.market_chart_settings__price_change_colors,
          })}
        >
          <PriceMovementColorSelector
            value={settingsValue}
            disabled={submitInProgress}
            onChange={(priceColorMode) => {
              updateSettingsValue((currentValue) =>
                applyChartTrendColors(currentValue, priceColorMode),
              );
            }}
          />
        </SettingsRow>
      </SettingsGroup>

      {hostGroups}

      <SettingsGroup
        title={intl.formatMessage({
          id: ETranslations.market_chart_settings__candles,
        })}
      >
        {(selectedAppearanceSection?.items ?? []).map((item) => (
          <SettingsColorPair
            key={item.id}
            item={item}
            disabled={submitInProgress}
            onToggle={handleToggleAppearanceItem}
            onColorChange={handleAppearanceItemColorChange}
          />
        ))}
      </SettingsGroup>
    </YStack>
  );

  const renderCoordinateSettings = () => (
    <YStack>
      {(['yAxis', 'countdown', 'depth', 'priceChange'] as const).some(
        isOptionVisible,
      ) ? (
        <SettingsGroup
          title={intl.formatMessage({
            id: ETranslations.market_chart_settings__price_scales,
          })}
        >
          {(['yAxis', 'countdown', 'depth', 'priceChange'] as const)
            .filter(isOptionVisible)
            .map((option) => (
              <SettingsCheckboxRow
                key={option}
                label={intl.formatMessage({
                  id: OPTION_TRANSLATION_IDS[option],
                })}
                testID={option}
                value={settingsValue.options[option]}
                disabled={submitInProgress}
                onChange={(checked) => handleOptionChange(option, checked)}
              />
            ))}
        </SettingsGroup>
      ) : null}

      {isOptionVisible('latestPrice') || isOptionVisible('previousClose') ? (
        <SettingsGroup
          title={intl.formatMessage({
            id: ETranslations.market_chart_settings__price_label_and_line,
          })}
        >
          {isOptionVisible('latestPrice') ? (
            <SettingsCheckboxRow
              label={intl.formatMessage({
                id: OPTION_TRANSLATION_IDS.latestPrice,
              })}
              testID="latest-price"
              value={settingsValue.options.latestPrice}
              disabled={submitInProgress}
              onChange={(checked) => handleOptionChange('latestPrice', checked)}
            >
              <XStack
                gap="$3"
                alignItems="center"
                opacity={settingsValue.options.latestPrice ? 1 : 0.5}
                collapsable={platformEnv.isNativeAndroid ? false : undefined}
              >
                <SettingsColorField
                  label={intl.formatMessage({
                    id: ETranslations.market_chart_settings__up,
                  })}
                  testID="latest-price-up-color"
                  value={settingsValue.latestPriceLine.upColor}
                  disabled={
                    submitInProgress || !settingsValue.options.latestPrice
                  }
                  onChange={(color) =>
                    handleLatestPriceColorChange('up', color)
                  }
                />
                <SettingsColorField
                  label={intl.formatMessage({
                    id: ETranslations.market_chart_settings__down,
                  })}
                  testID="latest-price-down-color"
                  value={settingsValue.latestPriceLine.downColor}
                  disabled={
                    submitInProgress || !settingsValue.options.latestPrice
                  }
                  onChange={(color) =>
                    handleLatestPriceColorChange('down', color)
                  }
                />
              </XStack>
            </SettingsCheckboxRow>
          ) : null}
          {isOptionVisible('previousClose') ? (
            <SettingsCheckboxRow
              label={intl.formatMessage({
                id: ETranslations.market_prev_close,
              })}
              testID="previous-close"
              value={settingsValue.options.previousClose}
              disabled={submitInProgress}
              onChange={(checked) =>
                handleOptionChange('previousClose', checked)
              }
            />
          ) : null}
        </SettingsGroup>
      ) : null}
    </YStack>
  );

  const renderEventSettings = () => (
    <YStack>
      <SettingsGroup
        title={intl.formatMessage({
          id: ETranslations.market_chart_settings__economic_calendar,
        })}
      >
        {(['futureEvents', 'pastEvents'] as const)
          .filter(isOptionVisible)
          .map((option) => (
            <SettingsCheckboxRow
              key={option}
              label={intl.formatMessage({
                id: OPTION_TRANSLATION_IDS[option],
              })}
              testID={option}
              value={settingsValue.options[option]}
              disabled={submitInProgress}
              onChange={(checked) => handleOptionChange(option, checked)}
            />
          ))}
      </SettingsGroup>
    </YStack>
  );

  const renderLayoutSettings = () => (
    <YStack>
      {isOptionVisible('clickInteraction') ||
      isOptionVisible('navigationButtons') ||
      isOptionVisible('vibration') ? (
        <SettingsGroup
          title={intl.formatMessage({
            id: ETranslations.market_chart_settings__chart_interface,
          })}
        >
          {isOptionVisible('clickInteraction') ? (
            <SettingsCheckboxRow
              label={intl.formatMessage({
                id: OPTION_TRANSLATION_IDS.clickInteraction,
              })}
              testID="click-interaction"
              value={settingsValue.options.clickInteraction}
              disabled={submitInProgress}
              onChange={(checked) =>
                handleOptionChange('clickInteraction', checked)
              }
            />
          ) : null}
          {isOptionVisible('navigationButtons') ? (
            <SettingsCheckboxRow
              label={intl.formatMessage({
                id: OPTION_TRANSLATION_IDS.navigationButtons,
              })}
              description={intl.formatMessage({
                id: ETranslations.chart_navigation_buttons__desc,
              })}
              testID="navigation-buttons"
              value={settingsValue.options.navigationButtons}
              disabled={submitInProgress}
              onChange={(checked) =>
                handleOptionChange('navigationButtons', checked)
              }
            />
          ) : null}
          {isOptionVisible('vibration') ? (
            <SettingsCheckboxRow
              label={intl.formatMessage({
                id: OPTION_TRANSLATION_IDS.vibration,
              })}
              testID="vibration"
              value={settingsValue.options.vibration}
              disabled={submitInProgress}
              onChange={(checked) => handleOptionChange('vibration', checked)}
            />
          ) : null}
        </SettingsGroup>
      ) : null}

      <SettingsGroup
        title={intl.formatMessage({
          id: ETranslations.market_chart_style,
        })}
        showDivider={isOptionVisible('crossLine')}
      >
        <SettingsRow
          label={intl.formatMessage({
            id: ETranslations.market_chart_settings__background,
          })}
        >
          <XStack gap="$3" alignItems="center">
            <SettingsSelect
              testID="background-style"
              title={intl.formatMessage({
                id: ETranslations.market_chart_settings__background_style,
              })}
              value={settingsValue.background.style}
              options={BACKGROUND_STYLE_OPTIONS}
              disabled={submitInProgress}
              optionTranslationIds={BACKGROUND_STYLE_TRANSLATION_IDS}
              onChange={(style) => {
                updateSettingsValue((currentValue) => ({
                  ...currentValue,
                  background: {
                    ...currentValue.background,
                    style,
                  },
                }));
              }}
            />
            <SettingsColorField
              label=""
              value={settingsValue.background.colors[0]}
              disabled={submitInProgress}
              onChange={(color) => {
                updateSettingsValue((currentValue) => ({
                  ...currentValue,
                  background: {
                    ...currentValue.background,
                    colors: [color, currentValue.background.colors[1]],
                  },
                }));
              }}
            />
            {settingsValue.background.style === 'gradient' ? (
              <SettingsColorField
                label=""
                value={settingsValue.background.colors[1]}
                disabled={submitInProgress}
                onChange={(color) => {
                  updateSettingsValue((currentValue) => ({
                    ...currentValue,
                    background: {
                      ...currentValue.background,
                      colors: [currentValue.background.colors[0], color],
                    },
                  }));
                }}
              />
            ) : null}
          </XStack>
        </SettingsRow>

        <SettingsRow
          label={intl.formatMessage({
            id: ETranslations.market_chart_settings__grid_lines,
          })}
        >
          <XStack gap="$3" alignItems="center">
            <SettingsSelect
              testID="grid-lines"
              width={176}
              title={intl.formatMessage({
                id: ETranslations.market_chart_settings__grid_lines,
              })}
              value={settingsValue.grid.style}
              options={GRID_STYLE_OPTIONS}
              disabled={submitInProgress}
              onChange={(style) => {
                updateSettingsValue((currentValue) => ({
                  ...currentValue,
                  grid: {
                    ...currentValue.grid,
                    style,
                  },
                }));
              }}
            />
            {['both', 'horizontal'].includes(settingsValue.grid.style) ? (
              <SettingsColorField
                label=""
                value={settingsValue.grid.horizontalColor}
                disabled={submitInProgress}
                onChange={(horizontalColor) => {
                  updateSettingsValue((currentValue) => ({
                    ...currentValue,
                    grid: {
                      ...currentValue.grid,
                      horizontalColor,
                    },
                  }));
                }}
              />
            ) : null}
            {['both', 'vertical'].includes(settingsValue.grid.style) ? (
              <SettingsColorField
                label=""
                value={settingsValue.grid.verticalColor}
                disabled={submitInProgress}
                onChange={(verticalColor) => {
                  updateSettingsValue((currentValue) => ({
                    ...currentValue,
                    grid: {
                      ...currentValue.grid,
                      verticalColor,
                    },
                  }));
                }}
              />
            ) : null}
          </XStack>
        </SettingsRow>

        {isOptionVisible('crossLine') ? (
          <SettingsCheckboxRow
            label={intl.formatMessage({
              id: OPTION_TRANSLATION_IDS.crossLine,
            })}
            testID="crosshair"
            value={settingsValue.options.crossLine}
            disabled={submitInProgress}
            onChange={(checked) => handleOptionChange('crossLine', checked)}
          >
            <XStack
              gap="$3"
              alignItems="center"
              // The row and the Select trigger each changed native parents
              // on exit. Pinning either one alone still allows the other move.
              opacity={settingsValue.options.crossLine ? 1 : 0.5}
              collapsable={platformEnv.isNativeAndroid ? false : undefined}
            >
              <SettingsSelect
                testID="crosshair-line-style"
                title={intl.formatMessage({
                  id: ETranslations.market_chart_settings__crosshair_line_style,
                })}
                value={settingsValue.crossLine.style}
                options={LINE_STYLE_OPTIONS}
                disabled={submitInProgress || !settingsValue.options.crossLine}
                showLinePreview
                onChange={(style) => {
                  updateSettingsValue((currentValue) => ({
                    ...currentValue,
                    crossLine: {
                      ...currentValue.crossLine,
                      style,
                    },
                  }));
                }}
              />
              <SettingsColorPicker
                value={settingsValue.crossLine.color}
                disabled={submitInProgress || !settingsValue.options.crossLine}
                onChange={(color) => {
                  updateSettingsValue((currentValue) => ({
                    ...currentValue,
                    crossLine: {
                      ...currentValue.crossLine,
                      color,
                    },
                  }));
                }}
              />
            </XStack>
          </SettingsCheckboxRow>
        ) : null}
      </SettingsGroup>

      {/* How the candle under the crosshair is described. */}
      {isOptionVisible('crossLine') ? (
        <SettingsGroup
          title={intl.formatMessage({ id: DATA_PANEL_TITLE_TRANSLATION_ID })}
          showDivider={false}
        >
          <TradingViewDataPanelStyleOptions
            title={intl.formatMessage({ id: DATA_PANEL_TITLE_TRANSLATION_ID })}
            value={settingsValue.dataPanel}
            disabled={submitInProgress || !settingsValue.options.crossLine}
            onChange={(dataPanel) => {
              updateSettingsValue((currentValue) => ({
                ...currentValue,
                dataPanel,
              }));
            }}
          />
        </SettingsGroup>
      ) : null}
    </YStack>
  );

  const renderSettingsContent = () => {
    if (effectiveSelectedAppearanceSectionId === 'candles') {
      return renderCandleSettings();
    }
    if (effectiveSelectedAppearanceSectionId === 'coordinates') {
      return renderCoordinateSettings();
    }
    if (effectiveSelectedAppearanceSectionId === 'events') {
      return renderEventSettings();
    }
    return renderLayoutSettings();
  };

  const resetButton = (
    <Button
      testID="trading-view-settings-mock-reset"
      size="medium"
      variant="secondary"
      disabled={submitInProgress}
      onPress={() => void handleReset()}
    >
      {intl.formatMessage({ id: ETranslations.global_reset })}
    </Button>
  );

  const renderSettingsBody = (footer?: ReactNode) => (
    <XStack flex={1} minHeight={0} flexDirection={md ? 'column' : 'row'}>
      {md ? (
        <ChartSettingsNavigation
          items={navigationItems}
          selectedSectionId={effectiveSelectedSectionId}
          disabled={submitInProgress}
          compact
          onSelect={setSelectedSectionId}
        />
      ) : (
        <YStack
          testID="trading-view-chart-settings-sidebar"
          width={192}
          height="100%"
          flexShrink={0}
          px="$3"
          py="$4"
          gap="$1"
          borderRightWidth="$px"
          borderRightColor="$neutral3"
        >
          <ChartSettingsNavigation
            items={navigationItems}
            selectedSectionId={effectiveSelectedSectionId}
            disabled={submitInProgress}
            compact={false}
            onSelect={setSelectedSectionId}
          />
        </YStack>
      )}

      <YStack flex={1} minWidth={0} minHeight={0}>
        <ScrollView
          flex={1}
          minHeight={0}
          contentContainerStyle={{
            pb: '$5',
          }}
        >
          {selectedExtraSectionId ? null : renderSettingsContent()}
          {extraSections?.map((section) => (
            <ChartSettingsExtraSectionHost
              key={section.id}
              section={section}
              handles={extraSectionHandles}
              isSelected={section.id === selectedExtraSectionId}
              disabled={submitInProgress}
            />
          ))}
        </ScrollView>
        {footer}
      </YStack>
    </XStack>
  );

  const mobileSettingsBody = (
    <ScrollView
      testID="trading-view-chart-settings-mobile"
      flex={1}
      minHeight={0}
      contentContainerStyle={{
        pb: '$8',
      }}
    >
      {isAppearanceSectionVisible('candles') ? renderCandleSettings() : null}
      {isAppearanceSectionVisible('coordinates')
        ? renderCoordinateSettings()
        : null}
      {isAppearanceSectionVisible('events') ? renderEventSettings() : null}
      {isAppearanceSectionVisible('layout') ? renderLayoutSettings() : null}
    </ScrollView>
  );

  if (mobileLayout) {
    return mobileSettingsBody;
  }

  if (usePageFooter) {
    return (
      <>
        <Page.Footer>
          <Page.FooterActions
            cancelButton={resetButton}
            onConfirm={(close) => {
              void handleConfirm().then((confirmed) => {
                if (confirmed) {
                  close({ flag: 'confirm' });
                }
              });
            }}
            confirmButtonProps={{
              disabled: submitInProgress,
            }}
          />
        </Page.Footer>
        <XStack
          testID="trading-view-chart-settings-dialog"
          width="100%"
          flex={1}
          minHeight={0}
        >
          {renderSettingsBody()}
        </XStack>
      </>
    );
  }

  return (
    <TradingViewSettingsDialog
      dialogRef={dialogRef}
      testID="trading-view-chart-settings-dialog"
      testIDPrefix="trading-view-settings"
      title={intl.formatMessage({ id: ETranslations.market_chart_settings })}
      isSubmitting={submitInProgress}
      onReset={() => void handleReset()}
      onCancel={handleCancel}
      onClose={handleClose}
      onConfirm={handleConfirm}
    >
      {renderSettingsBody}
    </TradingViewSettingsDialog>
  );
}

export function TradingViewChartSettingsMockGallery() {
  const intl = useIntl();
  return (
    <Button
      testID="trading-view-chart-settings-gallery-trigger"
      onPress={() =>
        Dialog.show({
          dialogContainer: ({ ref }) => (
            <TradingViewChartSettings dialogRef={ref} />
          ),
        })
      }
    >
      {intl.formatMessage({ id: ETranslations.market_chart_settings })}
    </Button>
  );
}
