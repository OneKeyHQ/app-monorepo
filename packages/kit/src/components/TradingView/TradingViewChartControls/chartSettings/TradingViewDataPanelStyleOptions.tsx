import { Fragment } from 'react';

import { useIntl } from 'react-intl';

import { SizableText, Stack, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { TRADING_VIEW_NATIVE_THEME_COLORS } from '@onekeyhq/shared/types/tradingViewNative';

import type { ITradingViewChartSettingsDataPanelStyle } from './TradingViewSettingsMockState';

export const TRADING_VIEW_DATA_PANEL_STYLE_OPTIONS = [
  'top',
  'window',
  'none',
] as const satisfies readonly ITradingViewChartSettingsDataPanelStyle[];

const DATA_PANEL_STYLE_TRANSLATION_IDS: Record<
  ITradingViewChartSettingsDataPanelStyle,
  ETranslations
> = {
  top: ETranslations.market_chart_settings_top_overlay__title,
  window: ETranslations.market_chart_settings_floating_window__title,
  none: ETranslations.market_chart_settings__none,
};

const CARD_MAX_WIDTH = 140;
const CARD_VERTICAL_PADDING = 14;
const CARD_HORIZONTAL_PADDING = 8;
const SELECTED_BORDER_WIDTH = 1.5;
const PREVIEW_WIDTH = 72;
const PREVIEW_HEIGHT = 48;
const PREVIEW_CANDLE_SPACING = 6;
const PREVIEW_FIRST_CANDLE_X = 9;
const PREVIEW_CANDLE_BODY_WIDTH = 4;

// Rising candles, drawn in preview points from the top. The first ones stay
// low, under the corner the floating window takes, and none reach the band the
// top overlay takes.
const PREVIEW_CANDLES = [
  { wickTop: 30, bodyTop: 32, bodyBottom: 38, wickBottom: 41, rises: true },
  { wickTop: 29, bodyTop: 31, bodyBottom: 39, wickBottom: 42, rises: false },
  { wickTop: 31, bodyTop: 33, bodyBottom: 37, wickBottom: 39, rises: true },
  { wickTop: 32, bodyTop: 34, bodyBottom: 38, wickBottom: 40, rises: false },
  { wickTop: 33, bodyTop: 35, bodyBottom: 39, wickBottom: 41, rises: true },
  { wickTop: 29, bodyTop: 31, bodyBottom: 36, wickBottom: 38, rises: false },
  { wickTop: 24, bodyTop: 26, bodyBottom: 33, wickBottom: 36, rises: true },
  { wickTop: 21, bodyTop: 23, bodyBottom: 29, wickBottom: 31, rises: true },
  { wickTop: 19, bodyTop: 21, bodyBottom: 27, wickBottom: 29, rises: false },
  { wickTop: 14, bodyTop: 16, bodyBottom: 23, wickBottom: 26, rises: true },
] as const;

// Where each style puts the summary in the preview.
const PREVIEW_TOP_OVERLAY_HEIGHT = 10;
const PREVIEW_WINDOW = { left: 4, top: 4, width: 16, height: 20 } as const;
const PREVIEW_OVERLAY_COLOR = '$neutral5';

function DataPanelStylePreview({
  style,
}: {
  style: ITradingViewChartSettingsDataPanelStyle;
}) {
  return (
    <YStack
      width={PREVIEW_WIDTH}
      height={PREVIEW_HEIGHT}
      flexShrink={0}
      borderRadius="$2"
      borderCurve="continuous"
      bg="$bgStrong"
      overflow="hidden"
    >
      {PREVIEW_CANDLES.map((candle, index) => {
        const centerX = PREVIEW_FIRST_CANDLE_X + index * PREVIEW_CANDLE_SPACING;
        const color = candle.rises
          ? TRADING_VIEW_NATIVE_THEME_COLORS.positive
          : TRADING_VIEW_NATIVE_THEME_COLORS.negative;
        return (
          <Fragment key={index}>
            <Stack
              position="absolute"
              left={centerX - 0.5}
              top={candle.wickTop}
              width={1}
              height={candle.wickBottom - candle.wickTop}
              bg={color}
            />
            <Stack
              position="absolute"
              left={centerX - PREVIEW_CANDLE_BODY_WIDTH / 2}
              top={candle.bodyTop}
              width={PREVIEW_CANDLE_BODY_WIDTH}
              height={candle.bodyBottom - candle.bodyTop}
              bg={color}
            />
          </Fragment>
        );
      })}
      {style === 'top' ? (
        <Stack
          testID="trading-view-settings-data-panel-preview-top"
          position="absolute"
          left={0}
          top={0}
          right={0}
          height={PREVIEW_TOP_OVERLAY_HEIGHT}
          bg={PREVIEW_OVERLAY_COLOR}
        />
      ) : null}
      {style === 'window' ? (
        <Stack
          testID="trading-view-settings-data-panel-preview-window"
          position="absolute"
          left={PREVIEW_WINDOW.left}
          top={PREVIEW_WINDOW.top}
          width={PREVIEW_WINDOW.width}
          height={PREVIEW_WINDOW.height}
          borderRadius={2}
          bg={PREVIEW_OVERLAY_COLOR}
        />
      ) : null}
    </YStack>
  );
}

function DataPanelStyleCard({
  style,
  label,
  selected,
  disabled,
  onSelect,
}: {
  style: ITradingViewChartSettingsDataPanelStyle;
  label: string;
  selected: boolean;
  disabled: boolean;
  onSelect: (style: ITradingViewChartSettingsDataPanelStyle) => void;
}) {
  const borderWidth = selected ? SELECTED_BORDER_WIDTH : 1;
  const interactive = !disabled && !selected;

  return (
    <YStack
      testID={`trading-view-settings-data-panel-${style}`}
      role="radio"
      aria-label={label}
      aria-checked={selected}
      aria-disabled={disabled}
      flex={1}
      flexBasis={0}
      minWidth={0}
      maxWidth={CARD_MAX_WIDTH}
      alignItems="center"
      gap="$3.5"
      // The thicker selected border takes its width from the padding, so the
      // preview and label stay in place when the selection moves.
      pt={CARD_VERTICAL_PADDING - borderWidth}
      pb={CARD_VERTICAL_PADDING - borderWidth}
      px={CARD_HORIZONTAL_PADDING - borderWidth}
      borderRadius="$4"
      borderCurve="continuous"
      borderWidth={borderWidth}
      borderColor={selected ? '$borderActive' : '$borderSubdued'}
      cursor={!platformEnv.isNative && interactive ? 'pointer' : undefined}
      hoverStyle={interactive ? { bg: '$bgHover' } : undefined}
      pressStyle={interactive ? { bg: '$bgActive' } : undefined}
      onPress={interactive ? () => onSelect(style) : undefined}
    >
      <DataPanelStylePreview style={style} />
      <SizableText
        size="$bodyMd"
        color="$text"
        textAlign="center"
        numberOfLines={2}
      >
        {label}
      </SizableText>
    </YStack>
  );
}

/**
 * Picks how the chart describes the candle under the crosshair, with a
 * preview of where each style puts the summary.
 */
export function TradingViewDataPanelStyleOptions({
  title,
  value,
  disabled,
  onChange,
}: {
  title: string;
  value: ITradingViewChartSettingsDataPanelStyle;
  disabled: boolean;
  onChange: (value: ITradingViewChartSettingsDataPanelStyle) => void;
}) {
  const intl = useIntl();

  return (
    <XStack
      testID="trading-view-settings-data-panel"
      role="radiogroup"
      aria-label={title}
      px="$5"
      gap="$3"
      opacity={disabled ? 0.5 : 1}
    >
      {TRADING_VIEW_DATA_PANEL_STYLE_OPTIONS.map((style) => (
        <DataPanelStyleCard
          key={style}
          style={style}
          label={intl.formatMessage({
            id: DATA_PANEL_STYLE_TRANSLATION_IDS[style],
          })}
          selected={style === value}
          disabled={disabled}
          onSelect={onChange}
        />
      ))}
    </XStack>
  );
}
