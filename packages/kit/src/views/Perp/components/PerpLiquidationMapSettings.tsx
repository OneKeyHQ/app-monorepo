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
import {
  getDevSettingsPerpsLiquidationMapEnabled,
  useDevSettingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { usePerpLiquidationMapColors } from '../hooks/usePerpsNativeChartLiquidationMap';
import { PerpTestIDs } from '../testIDs';
import {
  PERP_LIQUIDATION_MAP_WIDTH_PERCENTS,
  getPerpLiquidationMapOverrides,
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

import type { IPerpLiquidationMapClientErrorReason } from '../utils/perpLiquidationMapClient';

type ISettings = Required<IPerpsLiquidationMapSettings>;
type ILayout = Exclude<ISettings['layout'], 'axis'>;
type ICumulativeMode = 'off' | ISettings['cumulativeStyle'];

function useSettingsCopy() {
  const intl = useIntl();
  return useMemo(() => {
    const text = (id: ETranslations) => intl.formatMessage({ id });
    return {
      title: text(ETranslations.perp_liquidation_map__title),
      layout: text(ETranslations.perp_liquidation_map_layout__title),
      layouts: {
        dock: text(ETranslations.perp_liquidation_map_layout_dock__title),
        rail: text(ETranslations.perp_liquidation_map_layout_rail__title),
        ribbons: text(ETranslations.perp_liquidation_map_layout_ribbons__title),
      } satisfies Record<ILayout, string>,
      side: text(ETranslations.perp_liquidation_map_side__title),
      sides: {
        right: text(ETranslations.market_drawing_right__title),
        left: text(ETranslations.market_drawing_left__title),
      } satisfies Record<ISettings['side'], string>,
      grouping: text(ETranslations.perp_liquidation_map_grouping__title),
      groupingAuto: text(ETranslations.global_auto),
      groupingHint: text(ETranslations.perp_liquidation_map_grouping__desc),
      cumulative: text(
        ETranslations.perp_liquidation_map_cumulative_total__title,
      ),
      cumulativeHint: text(
        ETranslations.perp_liquidation_map_cumulative_total__desc,
      ),
      cumulativeStyles: {
        off: text(ETranslations.defi_emode_off),
        line: text(ETranslations.market_line),
        area: text(ETranslations.market_area),
      } satisfies Record<ICumulativeMode, string>,
      width: text(ETranslations.perp_liquidation_map_width__title),
      tooltip: text(ETranslations.perp_liquidation_map_hover_details__title),
      tooltipHint: text(ETranslations.perp_liquidation_map_hover_details__desc),
      whatIf: text(ETranslations.perp_liquidation_map_what_if__title),
      whatIfHint: text(ETranslations.perp_liquidation_map_what_if__desc),
      changes: text(ETranslations.perp_liquidation_map_changes__title),
      changesHint: text(ETranslations.perp_liquidation_map_changes__desc),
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
  'off',
  'line',
  'area',
] as const satisfies readonly ICumulativeMode[];
const LAYOUTS: ILayout[] = ['dock', 'rail', 'ribbons'];
const SELECTED_BORDER_WIDTH = 1.5;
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
  side,
  frameColor,
  longColor,
  shortColor,
}: ISideColors & {
  layout: ILayout;
  side: ISettings['side'];
  frameColor: '$icon' | '$iconSubdued';
}) {
  const atEdge = (inset: number) =>
    side === 'left' ? { left: inset } : { right: inset };
  const barColor = (index: number) =>
    index < GLYPH_BARS.length / 2 ? shortColor : longColor;
  // Two bars on each side of the price.
  const barTop = (index: number) => 5 + index * 6 + (index >= 2 ? 6 : 0);
  const barInset = layout === 'rail' ? 0 : 4;
  const barWidthScale = layout === 'rail' ? 0.45 : 1;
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
      {layout === 'rail' ? (
        <Stack
          position="absolute"
          {...atEdge(14)}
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
          {...atEdge(3)}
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
            {...atEdge(barInset)}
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
        aria-label={label}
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
  description,
  disabled,
  label,
  onChange,
  optionLabels,
  options,
  testID,
  value,
}: {
  description?: string;
  disabled: boolean;
  label: string;
  onChange: (value: TValue) => void;
  optionLabels: Record<TValue, string>;
  options: readonly TValue[];
  testID: string;
  value: TValue;
}) {
  return (
    <Row label={label} description={description} isDimmed={disabled}>
      <SegmentControl
        // The control aligns itself to the top of a row otherwise.
        alignSelf="center"
        exposePressedState
        value={value}
        options={options.map((option) => ({
          label: optionLabels[option],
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

// Keep edits in the dialog draft until confirmation.
function PerpLiquidationMapSettingsSection({
  ref,
  isSelected,
  disabled,
}: ITradingViewChartSettingsExtraSectionProps) {
  const copy = useSettingsCopy();
  // The dialog keeps the sections it opened with. Should the developer
  // setting go off while it is open, e.g. from the page under a floating
  // window, the section locks, checks no key, and confirm and reset leave
  // the saved map settings alone.
  const [devSettings] = useDevSettingsPersistAtom();
  const isOffered = getDevSettingsPerpsLiquidationMapEnabled(devSettings);
  const isDisabled = disabled || !isOffered;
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
    settings: getPerpLiquidationMapOverrides(liquidationMapSettings),
    key: liquidationMapPublishableKey ?? '',
  }));
  const [savedDraft, setSavedDraft] = useState(draft);
  const settings = useMemo(
    () => getPerpLiquidationMapSettings(draft.settings),
    [draft.settings],
  );
  const { longColor, shortColor } = usePerpLiquidationMapColors();
  const handleSettingsChange = useCallback(
    (change: IPerpsLiquidationMapSettings) => {
      setDraft((current) => ({
        ...current,
        settings: { ...current.settings, ...change },
      }));
    },
    [],
  );
  const handleEnabledChange = useCallback((isOn: boolean) => {
    setDraft((current) => ({ ...current, isOn }));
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
    if (
      !isOffered ||
      !isSelected ||
      !isLiveDataSupported ||
      !isDraftKeyUsable
    ) {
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
  }, [draftKey, isDraftKeyUsable, isLiveDataSupported, isOffered, isSelected]);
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
        if (isOffered && draft !== savedDraft) {
          save(draft);
        }
      },
      reset: () => {
        if (!isOffered) return;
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
    [draft, isOffered, save, savedDraft],
  );

  if (!isSelected) return null;
  const isRibbon = settings.layout === 'ribbons';
  const testID = PerpTestIDs.LiquidationMapSettings;
  // The settings only matter while the map shows.
  const isLocked = isDisabled || !draft.isOn;
  const keyStatus = getKeyStatus({ checked: checkedKey, draftKey });
  return (
    <YStack testID={`${testID}-section`}>
      <SettingsGroup>
        <SwitchRow
          testID={`${testID}-enabled`}
          label={copy.title}
          value={draft.isOn}
          disabled={isDisabled}
          onChange={handleEnabledChange}
        />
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
              disabled={isDisabled}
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

      <SettingsGroup title={copy.layout} showDivider={false}>
        <XStack px={ROW_INSET} py="$1.5" gap="$2">
          {LAYOUTS.map((layout) => {
            const isActive = settings.layout === layout;
            const borderWidth = isActive ? SELECTED_BORDER_WIDTH : 1;
            return (
              <YStack
                key={layout}
                testID={`${testID}-layout-${layout}`}
                role="button"
                aria-pressed={isActive}
                flex={1}
                // Keep the preview and label stationary as the border thickens.
                py={13 - borderWidth}
                px={SELECTED_BORDER_WIDTH - borderWidth}
                gap="$2"
                alignItems="center"
                borderRadius="$3"
                borderCurve="continuous"
                borderWidth={borderWidth}
                borderColor={isActive ? '$borderActive' : '$borderSubdued'}
                bg="$transparent"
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
                  side={settings.side}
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
        <SegmentRow
          testID={`${testID}-side`}
          label={copy.side}
          value={settings.side}
          options={SIDES}
          optionLabels={copy.sides}
          disabled={isLocked}
          onChange={(side) => handleSettingsChange({ side })}
        />
        {settings.layout === 'dock' ? (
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
        ) : null}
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
          testID={`${testID}-tooltip`}
          label={copy.tooltip}
          description={copy.tooltipHint}
          value={settings.tooltip}
          disabled={isLocked}
          onChange={(tooltip) => handleSettingsChange({ tooltip })}
        />
        {/* Ribbons have no cumulative curve or per-bar change markers. */}
        {isRibbon ? null : (
          <>
            <SegmentRow
              testID={`${testID}-cumulative-style`}
              label={copy.cumulative}
              description={copy.cumulativeHint}
              value={settings.cumulative ? settings.cumulativeStyle : 'off'}
              options={CUMULATIVE_STYLES}
              optionLabels={copy.cumulativeStyles}
              disabled={isLocked}
              onChange={(style) =>
                handleSettingsChange(
                  style === 'off'
                    ? { cumulative: false }
                    : { cumulative: true, cumulativeStyle: style },
                )
              }
            />
            <SwitchRow
              testID={`${testID}-changes`}
              label={copy.changes}
              description={copy.changesHint}
              value={settings.changes}
              disabled={isLocked}
              onChange={(changes) => handleSettingsChange({ changes })}
            />
          </>
        )}
        <SwitchRow
          testID={`${testID}-what-if`}
          label={copy.whatIf}
          description={copy.whatIfHint}
          value={settings.whatIf}
          disabled={isLocked}
          onChange={(whatIf) => handleSettingsChange({ whatIf })}
        />
      </SettingsGroup>
    </YStack>
  );
}

const LIQUIDATION_MAP_SECTION_ID = 'liquidationMap';

/**
 * The chart settings sections the Perps chart adds: the liquidation map's, for
 * perp markets. Only the developer setting `enablePerpsLiquidationMap` offers
 * it for now.
 */
export function usePerpLiquidationMapSettingsSections(isPerpMarket: boolean) {
  const intl = useIntl();
  const [devSettings] = useDevSettingsPersistAtom();
  const isOffered =
    getDevSettingsPerpsLiquidationMapEnabled(devSettings) && isPerpMarket;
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
