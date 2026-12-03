import { memo, useCallback, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Divider,
  ESwitchSize,
  Icon,
  IconButton,
  Popover,
  ScrollView,
  SegmentControl,
  SizableText,
  Stack,
  Switch,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { HEADER_ICON_BUTTON_STYLE_PROPS } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/utils/NativeChartControlsShared';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IPerpsLiquidationMapSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { PerpTestIDs } from '../testIDs';
import {
  PERP_LIQUIDATION_MAP_PRESETS,
  PERP_LIQUIDATION_MAP_WIDTH_PERCENT,
  getPerpLiquidationMapPreset,
  getPerpLiquidationMapSettings,
} from '../utils/perpLiquidationMap';

import type { IPerpLiquidationMapPreset } from '../utils/perpLiquidationMap';

type ISettings = Required<IPerpsLiquidationMapSettings>;

function useSettingsCopy() {
  const intl = useIntl();
  return useMemo(() => {
    const text = (id: ETranslations) => intl.formatMessage({ id });
    return {
      title: text(ETranslations.perp_liquidation_map__title),
      preset: text(ETranslations.perp_liquidation_map_preset__title),
      presets: {
        minimal: text(ETranslations.perp_liquidation_map_preset_minimal__title),
        standard: text(ETranslations.global_standard),
        detailed: text(
          ETranslations.perp_liquidation_map_preset_detailed__title,
        ),
      } satisfies Record<IPerpLiquidationMapPreset, string>,
      layout: text(ETranslations.perp_liquidation_map_layout__title),
      layouts: {
        dock: text(ETranslations.perp_liquidation_map_layout_dock__title),
        rail: text(ETranslations.perp_liquidation_map_layout_rail__title),
        axis: text(ETranslations.perp_liquidation_map_layout_axis__title),
        ribbons: text(ETranslations.perp_liquidation_map_layout_ribbons__title),
      } satisfies Record<ISettings['layout'], string>,
      layoutHint: text(ETranslations.perp_liquidation_map_layout__desc),
      side: text(ETranslations.perp_liquidation_map_side__title),
      sides: {
        right: text(ETranslations.market_drawing_right__title),
        left: text(ETranslations.market_drawing_left__title),
      } satisfies Record<ISettings['side'], string>,
      sideHint: text(ETranslations.perp_liquidation_map_side__desc),
      grouping: text(ETranslations.perp_liquidation_map_grouping__title),
      groupingAuto: text(ETranslations.global_auto),
      groupingHint: text(ETranslations.perp_liquidation_map_grouping__desc),
      display: text(ETranslations.perp_liquidation_map_display__title),
      cumulative: text(
        ETranslations.perp_liquidation_map_cumulative_total__title,
      ),
      cumulativeHint: text(
        ETranslations.perp_liquidation_map_cumulative_total__desc,
      ),
      cumulativeStyle: text(
        ETranslations.perp_liquidation_map_cumulative_style__title,
      ),
      cumulativeStyles: {
        line: text(ETranslations.market_line),
        area: text(ETranslations.market_area),
      } satisfies Record<ISettings['cumulativeStyle'], string>,
      cumulativeStyleHint: text(
        ETranslations.perp_liquidation_map_cumulative_style__desc,
      ),
      legend: text(ETranslations.perp_liquidation_map_legend__desc),
      more: text(ETranslations.global_more),
      moreHint: text(ETranslations.perp_liquidation_map_more__desc),
      width: text(ETranslations.perp_liquidation_map_width__title),
      widthHint: text(ETranslations.perp_liquidation_map_width__desc),
      tooltip: text(ETranslations.perp_liquidation_map_hover_details__title),
      tooltipHint: text(ETranslations.perp_liquidation_map_hover_details__desc),
      tools: text(ETranslations.perp_liquidation_map_tools__title),
      whatIf: text(ETranslations.perp_liquidation_map_what_if__title),
      whatIfHint: text(ETranslations.perp_liquidation_map_what_if__desc),
      changes: text(ETranslations.perp_liquidation_map_changes__title),
      changesHint: text(ETranslations.perp_liquidation_map_changes__desc),
      changesLegend: text(
        ETranslations.perp_liquidation_map_changes_legend__desc,
      ),
      colors: text(ETranslations.market_drawing_color__title),
      palettes: {
        standard: text(ETranslations.global_standard),
        colorBlind: text(
          ETranslations.perp_liquidation_map_palette_color_blind__title,
        ),
      } satisfies Record<ISettings['palette'], string>,
      reset: text(ETranslations.global_reset),
    };
  }, [intl]);
}

// Grid steps per bar: 0.05% each. Auto takes its label from the copy.
const GROUPING_OPTIONS: { value: ISettings['grouping']; label?: string }[] = [
  { value: 'auto' },
  { value: 1, label: '0.05%' },
  { value: 2, label: '0.1%' },
  { value: 5, label: '0.25%' },
  { value: 10, label: '0.5%' },
  { value: 20, label: '1%' },
  { value: 50, label: '2.5%' },
];
const LAYOUTS: ISettings['layout'][] = ['dock', 'rail', 'axis', 'ribbons'];
const PRESETS: IPerpLiquidationMapPreset[] = [
  'minimal',
  'standard',
  'detailed',
];
const PANEL_WIDTH = 320;
const PANEL_MAX_HEIGHT = 560;
const GLYPH_WIDTH = 34;
const GLYPH_HEIGHT = 22;

// A small drawing of each layout: a chart frame and where its bars go.
function LayoutGlyph({
  layout,
  color,
}: {
  layout: ISettings['layout'];
  color: '$icon' | '$iconSubdued';
}) {
  const bars = [10, 6, 13, 8];
  const barTop = (index: number) => 3 + index * 4;
  let barsRight = 3;
  let barWidthScale = 1;
  if (layout === 'axis') {
    barsRight = 0;
    barWidthScale = 0.6;
  } else if (layout === 'rail') {
    barsRight = 0;
    barWidthScale = 0.5;
  }
  return (
    <Stack
      width={GLYPH_WIDTH}
      height={GLYPH_HEIGHT}
      borderWidth={1}
      borderColor={color}
      borderRadius={3}
      overflow="hidden"
      position="relative"
    >
      {layout === 'rail' || layout === 'axis' ? (
        <Stack
          position="absolute"
          right={layout === 'rail' ? 8 : 6}
          top={0}
          bottom={0}
          width={1}
          bg={color}
          opacity={0.6}
        />
      ) : null}
      {layout === 'ribbons' ? (
        <YStack
          position="absolute"
          right={2}
          top={2}
          bottom={2}
          width={3}
          gap={1}
        >
          {bars.map((value, index) => (
            <Stack
              // The bars of a glyph never reorder.
              // eslint-disable-next-line react/no-array-index-key
              key={index}
              flex={1}
              bg={color}
              opacity={0.3 + value / 20}
            />
          ))}
        </YStack>
      ) : (
        bars.map((value, index) => (
          <Stack
            // The bars of a glyph never reorder.
            // eslint-disable-next-line react/no-array-index-key
            key={index}
            position="absolute"
            right={barsRight}
            top={barTop(index)}
            width={value * barWidthScale}
            height={2}
            bg={color}
          />
        ))
      )}
    </Stack>
  );
}

function Hint({ children }: { children: string }) {
  return (
    <SizableText size="$bodySm" color="$textSubdued">
      {children}
    </SizableText>
  );
}

function SectionTitle({ children }: { children: string }) {
  return (
    <SizableText size="$bodySmMedium" color="$textSubdued">
      {children}
    </SizableText>
  );
}

function SwitchRow({
  hint,
  label,
  onChange,
  testID,
  value,
}: {
  hint: string;
  label: string;
  onChange: (value: boolean) => void;
  testID: string;
  value: boolean;
}) {
  return (
    <XStack gap="$3" alignItems="center" justifyContent="space-between">
      <YStack flex={1} gap="$0.5">
        <SizableText size="$bodyMd">{label}</SizableText>
        <Hint>{hint}</Hint>
      </YStack>
      <Switch
        testID={testID}
        accessibilityLabel={label}
        size={ESwitchSize.small}
        value={value}
        onChange={(checked) => onChange(Boolean(checked))}
      />
    </XStack>
  );
}

function Chip({
  isActive,
  label,
  onPress,
  testID,
}: {
  isActive: boolean;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Stack
      testID={testID}
      role="button"
      aria-pressed={isActive}
      px="$2"
      py="$1"
      borderRadius="$2"
      borderWidth={1}
      borderColor={isActive ? '$borderActive' : '$borderSubdued'}
      bg={isActive ? '$bgActive' : '$transparent'}
      hoverStyle={{ bg: isActive ? '$bgActive' : '$bgHover' }}
      cursor="pointer"
      userSelect="none"
      onPress={onPress}
    >
      <SizableText
        size="$bodySmMedium"
        color={isActive ? '$text' : '$textSubdued'}
      >
        {label}
      </SizableText>
    </Stack>
  );
}

function SettingsPanel({
  isOn,
  onSettingsChange,
  onToggle,
  settings,
}: {
  isOn: boolean;
  onSettingsChange: (change: IPerpsLiquidationMapSettings | null) => void;
  onToggle: (isOn: boolean) => void;
  settings: ISettings;
}) {
  const copy = useSettingsCopy();
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const preset = getPerpLiquidationMapPreset(settings);
  const testID = PerpTestIDs.LiquidationMapSettings;
  return (
    <YStack width={PANEL_WIDTH} testID={`${testID}-panel`}>
      <XStack
        px="$4"
        py="$3"
        alignItems="center"
        justifyContent="space-between"
      >
        <SizableText size="$headingSm">{copy.title}</SizableText>
        <Switch
          testID={PerpTestIDs.LiquidationMapSwitch}
          accessibilityLabel={copy.title}
          size={ESwitchSize.small}
          value={isOn}
          onChange={(checked) => onToggle(Boolean(checked))}
        />
      </XStack>
      <Divider />
      <ScrollView maxHeight={PANEL_MAX_HEIGHT}>
        <YStack px="$4" py="$3" gap="$4">
          <YStack gap="$2">
            <SectionTitle>{copy.preset}</SectionTitle>
            <SegmentControl
              fullWidth
              value={preset ?? ''}
              options={PRESETS.map((item) => ({
                label: copy.presets[item],
                value: item,
                testID: `${testID}-preset-${item}`,
              }))}
              onChange={(value) => {
                const values =
                  PERP_LIQUIDATION_MAP_PRESETS[
                    value as IPerpLiquidationMapPreset
                  ];
                if (values) onSettingsChange(values);
              }}
            />
          </YStack>

          <YStack gap="$2">
            <SectionTitle>{copy.layout}</SectionTitle>
            <XStack gap="$2">
              {LAYOUTS.map((layout) => {
                const isActive = settings.layout === layout;
                return (
                  <YStack
                    key={layout}
                    testID={`${testID}-layout-${layout}`}
                    role="button"
                    aria-pressed={isActive}
                    flex={1}
                    py="$2"
                    gap="$1.5"
                    alignItems="center"
                    borderRadius="$2"
                    borderWidth={1}
                    borderColor={isActive ? '$borderActive' : '$borderSubdued'}
                    bg={isActive ? '$bgActive' : '$transparent'}
                    hoverStyle={{ bg: isActive ? '$bgActive' : '$bgHover' }}
                    cursor="pointer"
                    userSelect="none"
                    onPress={() => onSettingsChange({ layout })}
                  >
                    <LayoutGlyph
                      layout={layout}
                      color={isActive ? '$icon' : '$iconSubdued'}
                    />
                    <SizableText
                      size="$bodySm"
                      color={isActive ? '$text' : '$textSubdued'}
                    >
                      {copy.layouts[layout]}
                    </SizableText>
                  </YStack>
                );
              })}
            </XStack>
            <Hint>{copy.layoutHint}</Hint>
          </YStack>

          {/* The axis is on the right only. */}
          {settings.layout === 'axis' ? null : (
            <YStack gap="$2">
              <XStack alignItems="center" justifyContent="space-between">
                <SizableText size="$bodyMd">{copy.side}</SizableText>
                <SegmentControl
                  value={settings.side}
                  options={(['right', 'left'] as const).map((side) => ({
                    label: copy.sides[side],
                    value: side,
                    testID: `${testID}-side-${side}`,
                  }))}
                  onChange={(value) =>
                    onSettingsChange({ side: value as ISettings['side'] })
                  }
                />
              </XStack>
              <Hint>{copy.sideHint}</Hint>
            </YStack>
          )}

          <YStack gap="$2">
            <SizableText size="$bodyMd">{copy.grouping}</SizableText>
            <XStack gap="$1.5" flexWrap="wrap">
              {GROUPING_OPTIONS.map((option) => (
                <Chip
                  key={String(option.value)}
                  testID={`${testID}-grouping-${option.value}`}
                  label={option.label ?? copy.groupingAuto}
                  isActive={settings.grouping === option.value}
                  onPress={() => onSettingsChange({ grouping: option.value })}
                />
              ))}
            </XStack>
            <Hint>{copy.groupingHint}</Hint>
          </YStack>

          <YStack gap="$3">
            <SectionTitle>{copy.display}</SectionTitle>
            <SwitchRow
              testID={`${testID}-cumulative`}
              label={copy.cumulative}
              hint={copy.cumulativeHint}
              value={settings.cumulative}
              onChange={(cumulative) => onSettingsChange({ cumulative })}
            />
            {settings.cumulative ? (
              <YStack gap="$2">
                <XStack alignItems="center" justifyContent="space-between">
                  <SizableText size="$bodyMd">
                    {copy.cumulativeStyle}
                  </SizableText>
                  <SegmentControl
                    value={settings.cumulativeStyle}
                    options={(['line', 'area'] as const).map((style) => ({
                      label: copy.cumulativeStyles[style],
                      value: style,
                      testID: `${testID}-cumulative-style-${style}`,
                    }))}
                    onChange={(value) =>
                      onSettingsChange({
                        cumulativeStyle: value as ISettings['cumulativeStyle'],
                      })
                    }
                  />
                </XStack>
                <Hint>{copy.cumulativeStyleHint}</Hint>
              </YStack>
            ) : null}
            <Hint>{copy.legend}</Hint>
          </YStack>

          <YStack gap="$3">
            <XStack
              testID={`${testID}-more`}
              role="button"
              aria-expanded={isMoreOpen}
              gap="$2"
              alignItems="center"
              cursor="pointer"
              userSelect="none"
              onPress={() => setIsMoreOpen((current) => !current)}
            >
              <SizableText size="$bodyMdMedium" flexShrink={0}>
                {copy.more}
              </SizableText>
              <SizableText
                size="$bodySm"
                color="$textSubdued"
                flex={1}
                numberOfLines={1}
              >
                {copy.moreHint}
              </SizableText>
              <Icon
                name={
                  isMoreOpen
                    ? 'ChevronTopSmallOutline'
                    : 'ChevronDownSmallOutline'
                }
                size="$5"
                color="$iconSubdued"
              />
            </XStack>
            {isMoreOpen ? (
              <YStack gap="$3">
                <SectionTitle>{copy.layout}</SectionTitle>
                <YStack gap="$2">
                  <XStack alignItems="center" justifyContent="space-between">
                    <SizableText size="$bodyMd">{copy.width}</SizableText>
                    <XStack
                      alignItems="center"
                      gap="$1"
                      borderWidth={1}
                      borderColor="$borderSubdued"
                      borderRadius="$2"
                    >
                      <IconButton
                        testID={`${testID}-width-decrease`}
                        variant="tertiary"
                        size="small"
                        icon="MinusSmallOutline"
                        disabled={
                          settings.widthPercent <=
                          PERP_LIQUIDATION_MAP_WIDTH_PERCENT.min
                        }
                        onPress={() =>
                          onSettingsChange({
                            widthPercent: Math.max(
                              PERP_LIQUIDATION_MAP_WIDTH_PERCENT.min,
                              settings.widthPercent -
                                PERP_LIQUIDATION_MAP_WIDTH_PERCENT.step,
                            ),
                          })
                        }
                      />
                      <SizableText
                        size="$bodyMdMedium"
                        minWidth={40}
                        textAlign="center"
                        testID={`${testID}-width`}
                      >
                        {`${settings.widthPercent}%`}
                      </SizableText>
                      <IconButton
                        testID={`${testID}-width-increase`}
                        variant="tertiary"
                        size="small"
                        icon="PlusSmallOutline"
                        disabled={
                          settings.widthPercent >=
                          PERP_LIQUIDATION_MAP_WIDTH_PERCENT.max
                        }
                        onPress={() =>
                          onSettingsChange({
                            widthPercent: Math.min(
                              PERP_LIQUIDATION_MAP_WIDTH_PERCENT.max,
                              settings.widthPercent +
                                PERP_LIQUIDATION_MAP_WIDTH_PERCENT.step,
                            ),
                          })
                        }
                      />
                    </XStack>
                  </XStack>
                  <Hint>{copy.widthHint}</Hint>
                </YStack>

                <SectionTitle>{copy.display}</SectionTitle>
                <SwitchRow
                  testID={`${testID}-tooltip`}
                  label={copy.tooltip}
                  hint={copy.tooltipHint}
                  value={settings.tooltip}
                  onChange={(tooltip) => onSettingsChange({ tooltip })}
                />
                <YStack gap="$2">
                  <XStack alignItems="center" justifyContent="space-between">
                    <SizableText size="$bodyMd">{copy.colors}</SizableText>
                    <SegmentControl
                      value={settings.palette}
                      options={(['standard', 'colorBlind'] as const).map(
                        (palette) => ({
                          label: copy.palettes[palette],
                          value: palette,
                          testID: `${testID}-palette-${palette}`,
                        }),
                      )}
                      onChange={(value) =>
                        onSettingsChange({
                          palette: value as ISettings['palette'],
                        })
                      }
                    />
                  </XStack>
                </YStack>

                <SectionTitle>{copy.tools}</SectionTitle>
                <SwitchRow
                  testID={`${testID}-what-if`}
                  label={copy.whatIf}
                  hint={copy.whatIfHint}
                  value={settings.whatIf}
                  onChange={(whatIf) => onSettingsChange({ whatIf })}
                />
                <SwitchRow
                  testID={`${testID}-changes`}
                  label={copy.changes}
                  hint={copy.changesHint}
                  value={settings.changes}
                  onChange={(changes) => onSettingsChange({ changes })}
                />
                {settings.changes ? <Hint>{copy.changesLegend}</Hint> : null}
              </YStack>
            ) : null}
            <Stack
              testID={`${testID}-reset`}
              role="button"
              cursor="pointer"
              userSelect="none"
              alignSelf="flex-start"
              onPress={() => onSettingsChange(null)}
            >
              <SizableText size="$bodyMd" color="$textSubdued">
                {copy.reset}
              </SizableText>
            </Stack>
          </YStack>
        </YStack>
      </ScrollView>
    </YStack>
  );
}

/**
 * The liquidation map's chart toolbar button: a panel with its switch and
 * settings, laid out as the provider's. Only dev mode offers it while the map
 * draws mock data.
 */
export const PerpLiquidationMapSettings = memo(() => {
  const intl = useIntl();
  const [devSettings] = useDevSettingsPersistAtom();
  const [
    { liquidationMapSettings, showLiquidationMap = false },
    setPerpsCustomSettings,
  ] = usePerpsCustomSettingsAtom();
  const settings = useMemo(
    () => getPerpLiquidationMapSettings(liquidationMapSettings),
    [liquidationMapSettings],
  );
  const handleToggle = useCallback(
    (isOn: boolean) => {
      void setPerpsCustomSettings((current) => ({
        ...current,
        showLiquidationMap: isOn,
      }));
    },
    [setPerpsCustomSettings],
  );
  // Null resets every setting to its default.
  const handleSettingsChange = useCallback(
    (change: IPerpsLiquidationMapSettings | null) => {
      void setPerpsCustomSettings((current) => ({
        ...current,
        liquidationMapSettings: change
          ? { ...current.liquidationMapSettings, ...change }
          : undefined,
      }));
    },
    [setPerpsCustomSettings],
  );

  if (!devSettings.enabled) return null;
  const title = intl.formatMessage({
    id: ETranslations.perp_liquidation_map__title,
  });
  return (
    <Popover
      title={title}
      showHeader={false}
      placement="bottom-end"
      floatingPanelProps={{ width: 'auto', p: 0 }}
      renderTrigger={
        <IconButton
          testID={PerpTestIDs.LiquidationMapToggle}
          size="small"
          variant="tertiary"
          icon="AlignLeftOutline"
          iconSize="$5"
          // A tooltip on a popover trigger stays up after the press.
          aria-label={title}
          {...HEADER_ICON_BUTTON_STYLE_PROPS}
          bg={showLiquidationMap ? '$bgActive' : '$transparent'}
          aria-pressed={showLiquidationMap}
        />
      }
      renderContent={
        <SettingsPanel
          isOn={showLiquidationMap}
          settings={settings}
          onToggle={handleToggle}
          onSettingsChange={handleSettingsChange}
        />
      }
    />
  );
});
PerpLiquidationMapSettings.displayName = 'PerpLiquidationMapSettings';
