import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  ESwitchSize,
  Input,
  SegmentControl,
  SizableText,
  Stack,
  Switch,
  XStack,
  YStack,
  passwordManagerIgnoreProps,
} from '@onekeyhq/components';
import type { ISegmentControlLabelState } from '@onekeyhq/components';
import type {
  ITradingViewChartSettingsExtraSection,
  ITradingViewChartSettingsExtraSectionProps,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings';
import {
  SettingsGroup,
  SettingsSelect,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewSettingsPrimitives';
import { usePerpsCustomSettingsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IPerpsLiquidationMapSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { useDevSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { usePerpLiquidationMapSideColors } from '../hooks/usePerpsNativeChartLiquidationMap';
import { PerpTestIDs } from '../testIDs';
import {
  PERP_LIQUIDATION_MAP_PRESETS,
  PERP_LIQUIDATION_MAP_WIDTH_PERCENTS,
  getPerpLiquidationMapPreset,
  getPerpLiquidationMapSettings,
} from '../utils/perpLiquidationMap';
import {
  PerpLiquidationMapClientError,
  checkPerpLiquidationMapKey,
  isPerpLiquidationMapLiveDataSupported,
  isPerpLiquidationMapPublishableKey,
  isPerpLiquidationMapSecretKey,
  normalizePerpLiquidationMapKey,
} from '../utils/perpLiquidationMapClient';

import type { IPerpLiquidationMapPreset } from '../utils/perpLiquidationMap';
import type { IPerpLiquidationMapClientErrorReason } from '../utils/perpLiquidationMapClient';

type ISettings = Required<IPerpsLiquidationMapSettings>;
// The map's switch and its presets are one choice: off, a preset, or, once a
// setting a preset covers is changed, the user's own.
type IMode = 'off' | IPerpLiquidationMapPreset | 'custom';

function useSettingsCopy() {
  const intl = useIntl();
  return useMemo(() => {
    const text = (id: ETranslations) => intl.formatMessage({ id });
    return {
      title: text(ETranslations.perp_liquidation_map__title),
      modes: {
        off: text(ETranslations.defi_emode_off),
        minimal: text(ETranslations.perp_liquidation_map_preset_minimal__title),
        standard: text(ETranslations.global_standard),
        detailed: text(
          ETranslations.perp_liquidation_map_preset_detailed__title,
        ),
        custom: text(ETranslations.content__custom),
      } satisfies Record<IMode, string>,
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
      legend: text(ETranslations.perp_liquidation_map_legend__desc),
      width: text(ETranslations.perp_liquidation_map_width__title),
      tooltip: text(ETranslations.perp_liquidation_map_hover_details__title),
      tooltipHint: text(ETranslations.perp_liquidation_map_hover_details__desc),
      tools: text(ETranslations.perp_liquidation_map_tools__title),
      whatIf: text(ETranslations.perp_liquidation_map_what_if__title),
      whatIfHint: text(ETranslations.perp_liquidation_map_what_if__desc),
      changes: text(ETranslations.perp_liquidation_map_changes__title),
      changesHint: text(ETranslations.perp_liquidation_map_changes__desc),
      colors: text(ETranslations.market_drawing_color__title),
      palettes: {
        standard: text(ETranslations.global_standard),
        colorBlind: text(
          ETranslations.perp_liquidation_map_palette_color_blind__title,
        ),
      } satisfies Record<ISettings['palette'], string>,
    };
  }, [intl]);
}

// The copy of the key field. English until the translation catalog has it.
const KEY_COPY = {
  title: 'Data source',
  description:
    'Enter a Hydromancer publishable key (pk_…) to show live data. Without a key, the map shows sample data.',
  placeholder: 'pk_…',
  checking: 'Checking…',
  connected: 'Connected. The map shows live data.',
  wrongKind:
    'This is a secret key. Enter a publishable key, which starts with pk_.',
  malformed: 'A publishable key starts with pk_.',
  unrecognized: 'Hydromancer doesn’t recognize this key.',
  originNotAllowed: 'This key isn’t registered for this site: {origin}',
  unreachable: 'Couldn’t reach Hydromancer. Try again later.',
};
// A pause in typing before a key is checked with the provider.
const KEY_CHECK_DELAY_MS = 500;

type IKeyCheckResult = 'connected' | IPerpLiquidationMapClientErrorReason;
type IKeyStatus = {
  tone: 'subdued' | 'success' | 'critical';
  text: string;
};

function getKeyStatus({
  checked,
  draftKey,
}: {
  /** The last key checked with the provider, and how it went. */
  checked: { key: string; result: IKeyCheckResult } | undefined;
  draftKey: string;
}): IKeyStatus | undefined {
  if (!draftKey) return undefined;
  if (isPerpLiquidationMapSecretKey(draftKey)) {
    return { tone: 'critical', text: KEY_COPY.wrongKind };
  }
  if (!isPerpLiquidationMapPublishableKey(draftKey)) {
    return { tone: 'critical', text: KEY_COPY.malformed };
  }
  if (checked?.key !== draftKey) {
    return { tone: 'subdued', text: KEY_COPY.checking };
  }
  switch (checked.result) {
    case 'connected':
      return { tone: 'success', text: KEY_COPY.connected };
    case 'unknownKey':
      return { tone: 'critical', text: KEY_COPY.unrecognized };
    case 'originNotAllowed':
      return {
        tone: 'critical',
        text: KEY_COPY.originNotAllowed.replace(
          '{origin}',
          globalThis.location?.origin ?? '',
        ),
      };
    default:
      return { tone: 'critical', text: KEY_COPY.unreachable };
  }
}

const KEY_STATUS_COLORS = {
  subdued: '$textSubdued',
  success: '$textSuccess',
  critical: '$textCritical',
} as const satisfies Record<IKeyStatus['tone'], string>;

// Grid steps per bar, 0.05% each, as select values.
const GROUPING_STEP_LABELS = {
  '1': '0.05%',
  '2': '0.1%',
  '5': '0.25%',
  '10': '0.5%',
  '20': '1%',
  '50': '2.5%',
} as const;
type IGroupingValue = 'auto' | keyof typeof GROUPING_STEP_LABELS;
const GROUPING_VALUES: readonly IGroupingValue[] = [
  'auto',
  '1',
  '2',
  '5',
  '10',
  '20',
  '50',
];
const WIDTH_VALUES: readonly string[] =
  PERP_LIQUIDATION_MAP_WIDTH_PERCENTS.map(String);
const WIDTH_LABELS = Object.fromEntries(
  WIDTH_VALUES.map((value) => [value, `${value}%`]),
);
// Left to right, as on the chart.
const SIDES = ['left', 'right'] as const satisfies readonly ISettings['side'][];
const CUMULATIVE_STYLES = [
  'line',
  'area',
] as const satisfies readonly ISettings['cumulativeStyle'][];
const PALETTES = [
  'standard',
  'colorBlind',
] as const satisfies readonly ISettings['palette'][];
const LAYOUTS: ISettings['layout'][] = ['dock', 'rail', 'axis', 'ribbons'];
const PRESETS: IPerpLiquidationMapPreset[] = [
  'minimal',
  'standard',
  'detailed',
];
const GLYPH_WIDTH = 60;
const GLYPH_HEIGHT = 38;
const GLYPH_BAR_HEIGHT = 4;
// Bar lengths from the top: liquidated shorts above the price, longs below.
const GLYPH_BARS = [12, 21, 25, 15];
// The rows of the dialog start 20px in.
const ROW_INSET = '$5';

type ISideColors = { longColor: string; shortColor: string };

// A small drawing of each layout: a chart frame, the price, and where the
// bars go, in the map's colors.
function LayoutGlyph({
  layout,
  frameColor,
  longColor,
  shortColor,
}: ISideColors & {
  layout: ISettings['layout'];
  frameColor: '$icon' | '$iconSubdued';
}) {
  const barColor = (index: number) =>
    index < GLYPH_BARS.length / 2 ? shortColor : longColor;
  // Two bars on each side of the price.
  const barTop = (index: number) => 5 + index * 6 + (index >= 2 ? 6 : 0);
  let barsRight = 4;
  let barWidthScale = 1;
  if (layout === 'axis') {
    barsRight = 0;
    barWidthScale = 0.55;
  } else if (layout === 'rail') {
    barsRight = 0;
    barWidthScale = 0.45;
  }
  return (
    <Stack
      width={GLYPH_WIDTH}
      height={GLYPH_HEIGHT}
      borderWidth={1}
      borderColor={frameColor}
      borderRadius={4}
      overflow="hidden"
      position="relative"
    >
      {/* The price, between the two sides. */}
      <Stack
        position="absolute"
        left={0}
        right={0}
        top={GLYPH_HEIGHT / 2 - 1.5}
        height={1}
        bg={frameColor}
        opacity={0.35}
      />
      {layout === 'rail' || layout === 'axis' ? (
        <Stack
          position="absolute"
          right={layout === 'rail' ? 14 : 11}
          top={0}
          bottom={0}
          width={1}
          bg={frameColor}
          opacity={0.6}
        />
      ) : null}
      {layout === 'ribbons' ? (
        <YStack
          position="absolute"
          right={3}
          top={3}
          bottom={3}
          width={6}
          gap={1}
        >
          {GLYPH_BARS.map((value, index) => (
            <Stack
              // The bars of a glyph never reorder.
              // eslint-disable-next-line react/no-array-index-key
              key={index}
              flex={1}
              bg={barColor(index)}
              opacity={0.3 + value / 36}
            />
          ))}
        </YStack>
      ) : (
        GLYPH_BARS.map((value, index) => (
          <Stack
            // The bars of a glyph never reorder.
            // eslint-disable-next-line react/no-array-index-key
            key={index}
            position="absolute"
            right={barsRight}
            top={barTop(index)}
            width={value * barWidthScale}
            height={GLYPH_BAR_HEIGHT}
            borderRadius={1}
            bg={barColor(index)}
          />
        ))
      )}
    </Stack>
  );
}

function ColorDot({ color }: { color: string }) {
  return <Stack width={8} height={8} borderRadius="$full" bg={color} />;
}

// One setting: its name, and what it does, on the left; its control at the
// right edge. Every row of the section is one, so the controls share a column.
function Row({
  children,
  description,
  isDimmed,
  label,
}: {
  children: ReactNode;
  description?: string;
  isDimmed: boolean;
  label: string;
}) {
  return (
    <XStack
      minHeight={38}
      mx="$2.5"
      px="$2.5"
      // Two lines of text need more air around them than a lone label.
      py={description ? '$2' : '$1.5'}
      columnGap="$4"
      alignItems="center"
      justifyContent="space-between"
    >
      <YStack flex={1} gap="$0.5">
        <SizableText
          size="$bodyMdMedium"
          color={isDimmed ? '$textDisabled' : '$text'}
        >
          {label}
        </SizableText>
        {description ? (
          <SizableText
            size="$bodyMd"
            color={isDimmed ? '$textDisabled' : '$textSubdued'}
          >
            {description}
          </SizableText>
        ) : null}
      </YStack>
      {children}
    </XStack>
  );
}

function SwitchRow({
  description,
  disabled,
  label,
  onChange,
  testID,
  value,
}: {
  description?: string;
  disabled: boolean;
  label: string;
  onChange: (value: boolean) => void;
  testID: string;
  value: boolean;
}) {
  return (
    <Row label={label} description={description} isDimmed={disabled}>
      <Switch
        testID={testID}
        size={ESwitchSize.small}
        value={value}
        disabled={disabled}
        onChange={onChange}
      />
    </Row>
  );
}

// A choice between a few options, all of them in view.
function SegmentRow<TValue extends string>({
  disabled,
  label,
  onChange,
  optionLabels,
  options,
  renderOptionLabel,
  testID,
  value,
}: {
  disabled: boolean;
  label: string;
  onChange: (value: TValue) => void;
  optionLabels: Record<TValue, string>;
  options: readonly TValue[];
  renderOptionLabel?: (
    option: TValue,
    state: ISegmentControlLabelState,
  ) => ReactNode;
  testID: string;
  /** `undefined` when no option matches. */
  value: TValue | undefined;
}) {
  return (
    <Row label={label} isDimmed={disabled}>
      <SegmentControl
        // The control aligns itself to the top of a row otherwise.
        alignSelf="center"
        exposePressedState
        value={value ?? ''}
        options={options.map((option) => ({
          label: renderOptionLabel
            ? (state: ISegmentControlLabelState) => (
                <>{renderOptionLabel(option, state)}</>
              )
            : optionLabels[option],
          value: option,
          testID: `${testID}-${option}`,
          disabled,
        }))}
        onChange={(next) => {
          const option = options.find((item) => item === next);
          if (option) onChange(option);
        }}
      />
    </Row>
  );
}

type IDraft = {
  isOn: boolean;
  /** Only what differs from the defaults, as it is saved. */
  settings: IPerpsLiquidationMapSettings | undefined;
  /** The provider key as typed. */
  key: string;
};

/**
 * The liquidation map's section of the chart settings dialog: off or a preset
 * first, then the settings, modeled on the provider's panel, and on web the
 * provider key that turns sample data into live data. Like the dialog's own
 * sections, edits stay in a draft until the dialog confirms.
 */
function PerpLiquidationMapSettingsSection({
  ref,
  isSelected,
  disabled,
}: ITradingViewChartSettingsExtraSectionProps) {
  const copy = useSettingsCopy();
  const [
    {
      liquidationMapPublishableKey,
      liquidationMapSettings,
      showLiquidationMap = false,
    },
    setPerpsCustomSettings,
  ] = usePerpsCustomSettingsAtom();
  const [draft, setDraft] = useState<IDraft>(() => ({
    isOn: showLiquidationMap,
    settings: liquidationMapSettings,
    key: liquidationMapPublishableKey ?? '',
  }));
  const [savedDraft, setSavedDraft] = useState(draft);
  const settings = useMemo(
    () => getPerpLiquidationMapSettings(draft.settings),
    [draft.settings],
  );
  const paletteColors: Record<ISettings['palette'], ISideColors> = {
    standard: usePerpLiquidationMapSideColors('standard'),
    colorBlind: usePerpLiquidationMapSideColors('colorBlind'),
  };
  // The drawings show the colors the draft would give the map.
  const { longColor, shortColor } = paletteColors[settings.palette];
  const handleSettingsChange = useCallback(
    (change: IPerpsLiquidationMapSettings) => {
      setDraft((current) => ({
        ...current,
        settings: { ...current.settings, ...change },
      }));
    },
    [],
  );
  const handleModeChange = useCallback((mode: IMode) => {
    setDraft((current) => {
      if (mode === 'off') {
        return current.isOn ? { ...current, isOn: false } : current;
      }
      if (mode === 'custom') {
        return current.isOn ? current : { ...current, isOn: true };
      }
      return {
        ...current,
        isOn: true,
        settings: {
          ...current.settings,
          ...PERP_LIQUIDATION_MAP_PRESETS[mode],
        },
      };
    });
  }, []);
  const handleKeyChange = useCallback((key: string) => {
    setDraft((current) => ({ ...current, key }));
  }, []);
  const isLiveDataSupported = isPerpLiquidationMapLiveDataSupported();
  const draftKey = normalizePerpLiquidationMapKey(draft.key);
  const isDraftKeyUsable = isPerpLiquidationMapPublishableKey(draftKey);
  const [checkedKey, setCheckedKey] = useState<{
    key: string;
    result: IKeyCheckResult;
  }>();
  // Tells whether the key works on this site before the dialog confirms.
  useEffect(() => {
    if (!isSelected || !isLiveDataSupported || !isDraftKeyUsable) {
      return undefined;
    }
    let isCurrent = true;
    const timer = setTimeout(() => {
      void checkPerpLiquidationMapKey(draftKey).then(
        () => {
          if (isCurrent) setCheckedKey({ key: draftKey, result: 'connected' });
        },
        (error: unknown) => {
          if (isCurrent) {
            setCheckedKey({
              key: draftKey,
              result:
                error instanceof PerpLiquidationMapClientError
                  ? error.reason
                  : 'unexpected',
            });
          }
        },
      );
    }, KEY_CHECK_DELAY_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [draftKey, isDraftKeyUsable, isLiveDataSupported, isSelected]);
  const save = useCallback(
    (next: IDraft) => {
      const key = normalizePerpLiquidationMapKey(next.key);
      // The key is written only when it was edited here: the one this dialog
      // opened with can be older than the saved one.
      const isKeyEdited =
        key !== normalizePerpLiquidationMapKey(savedDraft.key);
      void setPerpsCustomSettings((current) => ({
        ...current,
        showLiquidationMap: next.isOn,
        liquidationMapSettings: next.settings,
        // Only a publishable key is ever saved; anything else typed leaves
        // the saved key as it was.
        ...(isKeyEdited &&
        (key === '' || isPerpLiquidationMapPublishableKey(key))
          ? { liquidationMapPublishableKey: key || undefined }
          : {}),
      }));
      setSavedDraft(next);
    },
    [savedDraft.key, setPerpsCustomSettings],
  );
  useImperativeHandle(
    ref,
    () => ({
      confirm: () => {
        if (draft !== savedDraft) {
          save(draft);
        }
      },
      reset: () => {
        // The key is not a display setting: a reset keeps the saved one.
        const next: IDraft = {
          isOn: false,
          settings: undefined,
          key: savedDraft.key,
        };
        setDraft(next);
        save(next);
      },
    }),
    [draft, save, savedDraft],
  );

  if (!isSelected) return null;
  const preset = getPerpLiquidationMapPreset(settings);
  let mode: IMode = 'off';
  if (draft.isOn) mode = preset ?? 'custom';
  // Settings of the user's own are an option only while there are some, so
  // the map can come back on with them.
  const modes: IMode[] = preset
    ? ['off', ...PRESETS]
    : ['off', ...PRESETS, 'custom'];
  const testID = PerpTestIDs.LiquidationMapSettings;
  // The settings only matter while the map shows.
  const isLocked = disabled || !draft.isOn;
  const keyStatus = getKeyStatus({ checked: checkedKey, draftKey });
  return (
    <YStack testID={`${testID}-section`}>
      <SettingsGroup title={copy.title}>
        <XStack px={ROW_INSET}>
          <SegmentControl
            fullWidth
            exposePressedState
            // Sized by their text first, so five options fit without clipping.
            segmentControlItemStyleProps={{ flexBasis: 'auto' }}
            value={mode}
            options={modes.map((item) => ({
              label: copy.modes[item],
              value: item,
              testID: `${testID}-mode-${item}`,
              disabled,
            }))}
            onChange={(value) => {
              const next = modes.find((item) => item === value);
              if (next) handleModeChange(next);
            }}
          />
        </XStack>
      </SettingsGroup>

      {/* Right under the switch: what the map shows depends on it. */}
      {isLiveDataSupported ? (
        <SettingsGroup
          title={KEY_COPY.title}
          description={KEY_COPY.description}
        >
          <YStack px={ROW_INSET} gap="$2">
            {/* Masked like a password, so it stays out of screen shares. */}
            <Input
              testID={`${testID}-key`}
              size="small"
              value={draft.key}
              placeholder={KEY_COPY.placeholder}
              disabled={disabled}
              error={keyStatus?.tone === 'critical'}
              secureTextEntry
              allowSecureTextEye
              allowClear
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              {...passwordManagerIgnoreProps}
              onChangeText={handleKeyChange}
            />
            {keyStatus ? (
              <SizableText
                testID={`${testID}-key-status`}
                size="$bodyMd"
                color={KEY_STATUS_COLORS[keyStatus.tone]}
              >
                {keyStatus.text}
              </SizableText>
            ) : null}
          </YStack>
        </SettingsGroup>
      ) : null}

      <SettingsGroup title={copy.layout} description={copy.layoutHint}>
        <XStack px={ROW_INSET} pb="$2" gap="$2">
          {LAYOUTS.map((layout) => {
            const isActive = settings.layout === layout;
            return (
              <YStack
                key={layout}
                testID={`${testID}-layout-${layout}`}
                role="button"
                aria-pressed={isActive}
                flex={1}
                py="$3"
                gap="$2"
                alignItems="center"
                borderRadius="$3"
                borderCurve="continuous"
                borderWidth={1}
                borderColor={isActive ? '$borderActive' : '$borderSubdued'}
                bg={isActive ? '$bgActive' : '$transparent'}
                opacity={isLocked ? 0.5 : 1}
                hoverStyle={
                  isActive || isLocked ? undefined : { bg: '$bgHover' }
                }
                cursor="pointer"
                userSelect="none"
                disabled={isLocked}
                aria-disabled={isLocked || undefined}
                disabledStyle={{ cursor: 'default' }}
                onPress={() => handleSettingsChange({ layout })}
              >
                <LayoutGlyph
                  layout={layout}
                  frameColor={isActive ? '$icon' : '$iconSubdued'}
                  longColor={longColor}
                  shortColor={shortColor}
                />
                <SizableText
                  size="$bodyMdMedium"
                  color={isActive ? '$text' : '$textSubdued'}
                >
                  {copy.layouts[layout]}
                </SizableText>
              </YStack>
            );
          })}
        </XStack>
        {/* The axis is on the right only. */}
        {settings.layout === 'axis' ? null : (
          <SegmentRow
            testID={`${testID}-side`}
            label={copy.side}
            value={settings.side}
            options={SIDES}
            optionLabels={copy.sides}
            disabled={isLocked}
            onChange={(side) => handleSettingsChange({ side })}
          />
        )}
        <Row label={copy.width} isDimmed={isLocked}>
          <SettingsSelect
            testID={`${testID}-width`}
            title={copy.width}
            value={String(settings.widthPercent)}
            options={WIDTH_VALUES}
            optionLabels={WIDTH_LABELS}
            disabled={isLocked}
            onChange={(value) =>
              handleSettingsChange({ widthPercent: Number(value) })
            }
          />
        </Row>
      </SettingsGroup>

      <SettingsGroup title={copy.display} description={copy.legend}>
        <Row
          label={copy.grouping}
          description={copy.groupingHint}
          isDimmed={isLocked}
        >
          <SettingsSelect
            testID={`${testID}-grouping`}
            title={copy.grouping}
            value={String(settings.grouping) as IGroupingValue}
            options={GROUPING_VALUES}
            optionLabels={{ ...GROUPING_STEP_LABELS, auto: copy.groupingAuto }}
            disabled={isLocked}
            onChange={(value) =>
              handleSettingsChange({
                grouping: value === 'auto' ? 'auto' : Number(value),
              })
            }
          />
        </Row>
        <SwitchRow
          testID={`${testID}-cumulative`}
          label={copy.cumulative}
          description={copy.cumulativeHint}
          value={settings.cumulative}
          disabled={isLocked}
          onChange={(cumulative) => handleSettingsChange({ cumulative })}
        />
        {settings.cumulative ? (
          <SegmentRow
            testID={`${testID}-cumulative-style`}
            label={copy.cumulativeStyle}
            value={settings.cumulativeStyle}
            options={CUMULATIVE_STYLES}
            optionLabels={copy.cumulativeStyles}
            disabled={isLocked}
            onChange={(cumulativeStyle) =>
              handleSettingsChange({ cumulativeStyle })
            }
          />
        ) : null}
        <SwitchRow
          testID={`${testID}-tooltip`}
          label={copy.tooltip}
          description={copy.tooltipHint}
          value={settings.tooltip}
          disabled={isLocked}
          onChange={(tooltip) => handleSettingsChange({ tooltip })}
        />
        <SegmentRow
          testID={`${testID}-palette`}
          label={copy.colors}
          value={settings.palette}
          options={PALETTES}
          optionLabels={copy.palettes}
          // Each palette shows its own two colors.
          renderOptionLabel={(palette, { color }) => (
            <XStack gap="$1.5" alignItems="center">
              <XStack gap="$0.5">
                <ColorDot color={paletteColors[palette].longColor} />
                <ColorDot color={paletteColors[palette].shortColor} />
              </XStack>
              <SizableText size="$bodyMdMedium" color={color} numberOfLines={1}>
                {copy.palettes[palette]}
              </SizableText>
            </XStack>
          )}
          disabled={isLocked}
          onChange={(palette) => handleSettingsChange({ palette })}
        />
      </SettingsGroup>

      <SettingsGroup title={copy.tools} showDivider={false}>
        <SwitchRow
          testID={`${testID}-what-if`}
          label={copy.whatIf}
          description={copy.whatIfHint}
          value={settings.whatIf}
          disabled={isLocked}
          onChange={(whatIf) => handleSettingsChange({ whatIf })}
        />
        <SwitchRow
          testID={`${testID}-changes`}
          label={copy.changes}
          description={copy.changesHint}
          value={settings.changes}
          disabled={isLocked}
          onChange={(changes) => handleSettingsChange({ changes })}
        />
      </SettingsGroup>
    </YStack>
  );
}

const LIQUIDATION_MAP_SECTION_ID = 'liquidationMap';

/**
 * The chart settings sections the Perps chart adds: the liquidation map's, for
 * perp markets. Only dev mode offers it for now.
 */
export function usePerpLiquidationMapSettingsSections(isPerpMarket: boolean) {
  const intl = useIntl();
  const [devSettings] = useDevSettingsPersistAtom();
  const isOffered = devSettings.enabled && isPerpMarket;
  return useMemo<ITradingViewChartSettingsExtraSection[] | undefined>(
    () =>
      isOffered
        ? [
            {
              id: LIQUIDATION_MAP_SECTION_ID,
              icon: 'AlignLeftOutline',
              label: intl.formatMessage({
                id: ETranslations.perp_liquidation_map__title,
              }),
              Component: PerpLiquidationMapSettingsSection,
            },
          ]
        : undefined,
    [intl, isOffered],
  );
}
