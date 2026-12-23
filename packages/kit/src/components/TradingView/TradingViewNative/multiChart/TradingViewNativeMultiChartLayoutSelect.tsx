import { memo } from 'react';

import { useIntl } from 'react-intl';

import {
  Divider,
  ESwitchSize,
  Icon,
  IconButton,
  Popover,
  SizableText,
  Stack,
  Switch,
  XStack,
  YStack,
  usePopoverContext,
} from '@onekeyhq/components';
import type { IKeyOfIcons } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  TRADING_VIEW_NATIVE_MULTI_CHART_PRESETS,
  TRADING_VIEW_NATIVE_MULTI_CHART_SYNC_OPTIONS,
} from '@onekeyhq/shared/types/tradingViewNative';
import type {
  ITradingViewNativeMultiChartPreset,
  ITradingViewNativeMultiChartSyncOption,
} from '@onekeyhq/shared/types/tradingViewNative';

import { HEADER_ICON_BUTTON_STYLE_PROPS } from '../../TradingViewChartControls/utils/NativeChartControlsShared';

// The closed frame carries more visual weight than the open fullscreen arrows.
// Compensate for only part of its extra SVG inset without resizing the button.
const LAYOUT_TRIGGER_ICON_PROPS = {
  ...HEADER_ICON_BUTTON_STYLE_PROPS.iconProps,
  scale: 1.05,
};

const PRESET_ICONS: Record<ITradingViewNativeMultiChartPreset, IKeyOfIcons> = {
  // The family's frame with no divider.
  '1': 'StopOutline',
  '2h': 'LayoutColumnOutline',
  '2v': 'Layout2RowsOutline',
  '3': 'LayoutColumn2RowsOutline',
  '4': 'LayoutWindowOutline',
};

const SYNC_OPTION_LABELS: Record<
  ITradingViewNativeMultiChartSyncOption,
  ETranslations
> = {
  symbol: ETranslations.global_asset,
  interval: ETranslations.market_intervals,
  crosshair: ETranslations.market_chart_settings__crosshair,
  time: ETranslations.global_time,
  dateRange: ETranslations.export_history_date_range__title,
};

interface ILayoutSelectProps {
  onChange: (preset: ITradingViewNativeMultiChartPreset) => void;
  preset: ITradingViewNativeMultiChartPreset;
  sync: Record<ITradingViewNativeMultiChartSyncOption, boolean>;
  onSyncChange: (
    option: ITradingViewNativeMultiChartSyncOption,
    isSynced: boolean,
  ) => void;
}

function LayoutOptions({
  onChange,
  onSyncChange,
  preset,
  sync,
  title,
}: ILayoutSelectProps & { title: string }) {
  const intl = useIntl();
  const { closePopover } = usePopoverContext();
  return (
    <YStack p="$2" gap="$2">
      <XStack gap="$1" testID="trading-view-multi-chart-layout-options">
        {TRADING_VIEW_NATIVE_MULTI_CHART_PRESETS.map((item) => {
          const isActive = item === preset;
          return (
            <Stack
              key={item}
              testID={`trading-view-multi-chart-layout-${item}`}
              role="button"
              aria-label={`${title} ${item}`}
              aria-pressed={isActive}
              width={40}
              height={36}
              alignItems="center"
              justifyContent="center"
              borderRadius="$2"
              bg={isActive ? '$bgActive' : '$transparent'}
              hoverStyle={{ bg: isActive ? '$bgActive' : '$bgHover' }}
              pressStyle={{ bg: '$bgActive' }}
              cursor="pointer"
              userSelect="none"
              onPress={() => {
                if (!isActive) onChange(item);
                void closePopover?.();
              }}
            >
              <Icon
                name={PRESET_ICONS[item]}
                size="$5"
                color={isActive ? '$icon' : '$iconSubdued'}
              />
            </Stack>
          );
        })}
      </XStack>
      <Divider />
      <YStack
        px="$1"
        pb="$1"
        gap="$2"
        testID="trading-view-multi-chart-sync-options"
      >
        <SizableText size="$bodySm" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.global_synced })}
        </SizableText>
        {TRADING_VIEW_NATIVE_MULTI_CHART_SYNC_OPTIONS.map((option) => {
          const label = intl.formatMessage({ id: SYNC_OPTION_LABELS[option] });
          return (
            <XStack
              key={option}
              gap="$3"
              alignItems="center"
              justifyContent="space-between"
            >
              <SizableText size="$bodyMd" flexShrink={1}>
                {label}
              </SizableText>
              <Switch
                testID={`trading-view-multi-chart-sync-${option}`}
                accessibilityLabel={label}
                size={ESwitchSize.small}
                value={sync[option]}
                onChange={(checked) => onSyncChange(option, Boolean(checked))}
              />
            </XStack>
          );
        })}
      </YStack>
    </YStack>
  );
}

export const TradingViewNativeMultiChartLayoutSelect = memo(
  ({ onChange, onSyncChange, preset, sync }: ILayoutSelectProps) => {
    const intl = useIntl();
    const title = intl.formatMessage({
      id: ETranslations.perps_layout_settings__title,
    });
    return (
      <Popover
        title={title}
        showHeader={false}
        placement="bottom-end"
        floatingPanelProps={{ width: 'auto' }}
        renderTrigger={
          <IconButton
            testID="trading-view-multi-chart-layout-trigger"
            aria-label={title}
            hotKey
            size="small"
            variant="tertiary"
            icon={PRESET_ICONS[preset]}
            iconSize="$5"
            title={title}
            {...HEADER_ICON_BUTTON_STYLE_PROPS}
            iconProps={LAYOUT_TRIGGER_ICON_PROPS}
          />
        }
        renderContent={
          <LayoutOptions
            preset={preset}
            title={title}
            onChange={onChange}
            sync={sync}
            onSyncChange={onSyncChange}
          />
        }
      />
    );
  },
);

TradingViewNativeMultiChartLayoutSelect.displayName =
  'TradingViewNativeMultiChartLayoutSelect';
