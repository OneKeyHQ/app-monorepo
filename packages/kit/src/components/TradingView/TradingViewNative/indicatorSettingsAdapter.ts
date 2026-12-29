// cspell:ignore MACD VWAP VWMA
import { colord } from 'colord';

import {
  type ITradingViewNativeAnyIndicatorId,
  type ITradingViewNativeIndicatorLineSettings,
  type ITradingViewNativeIndicatorSettings,
  type ITradingViewNativeIndicatorSettingsItem,
  type ITradingViewNativeMainIndicatorId,
  TRADING_VIEW_NATIVE_INDICATOR_SETTINGS_SCHEMA_VERSION,
  TRADING_VIEW_NATIVE_THEME_COLORS,
  createTradingViewNativeIndicatorSettings,
} from '@onekeyhq/shared/types/tradingViewNative';

import {
  type ITradingViewIndicatorSettingsItem,
  type ITradingViewIndicatorSettingsLine,
  type ITradingViewIndicatorSettingsNumberParam,
  type ITradingViewIndicatorSettingsValue,
  TRADING_VIEW_SETTINGS_SCHEMA_VERSION,
} from '../TradingViewChartControls/chartSettings';
import { getTradingViewIndicatorInstanceLabel } from '../TradingViewChartControls/chartSettings/TradingViewIndicatorInstances';

import {
  TRADING_VIEW_NATIVE_INDICATORS,
  TRADING_VIEW_NATIVE_SUB_INDICATORS,
  isTradingViewNativeAnyIndicator,
  isTradingViewNativeIndicator,
  isTradingViewNativeSubIndicator,
} from './utils/chartIndicators';
import {
  getTradingViewNativeSubIndicatorDefinition,
  resolveTradingViewNativeSubIndicatorSettings,
} from './utils/subIndicatorRender';

import type { ITradingViewNativeAnyIndicator } from './utils/chartIndicators';
import type {
  ITradingViewNativeSubIndicatorDefinition,
  ITradingViewNativeSubIndicatorInputDefinition,
  ITradingViewNativeSubIndicatorInstanceConfig,
  ITradingViewNativeSubIndicatorLineStyle,
  ITradingViewNativeSubIndicatorSettingsOverrides,
} from './utils/subIndicatorRender';

const MAIN_INDICATOR_LINE_COLORS = [
  TRADING_VIEW_NATIVE_THEME_COLORS.brand,
  TRADING_VIEW_NATIVE_THEME_COLORS.indicatorPrimary,
  TRADING_VIEW_NATIVE_THEME_COLORS.indicatorTertiary,
] as const;
const MAIN_INDICATOR_PERIODS = [5, 10, 20] as const;
const MAIN_INDICATOR_TITLES: Partial<
  Record<ITradingViewNativeMainIndicatorId, string>
> = {
  DC: 'DC (Donchian Channels)',
  ENV: 'ENV (Envelope)',
  VWAP: 'VWAP (Volume Weighted Average Price)',
  VWMA: 'VWMA (Volume Weighted Moving Average)',
  WMA: 'WMA (Weighted Moving Average)',
};
const DEFAULT_UP_COLOR = TRADING_VIEW_NATIVE_THEME_COLORS.positive;
const DEFAULT_DOWN_COLOR = TRADING_VIEW_NATIVE_THEME_COLORS.negative;
const LEGACY_INDICATOR_THEME_COLOR_MAP: Readonly<Record<string, string>> = {
  '#2196F3': TRADING_VIEW_NATIVE_THEME_COLORS.indicatorPrimary,
  '#219D46': TRADING_VIEW_NATIVE_THEME_COLORS.positive,
  '#23BFD5': TRADING_VIEW_NATIVE_THEME_COLORS.quinary,
  '#26A69A': TRADING_VIEW_NATIVE_THEME_COLORS.positive,
  '#27C6DA': TRADING_VIEW_NATIVE_THEME_COLORS.quinary,
  '#30A46C': TRADING_VIEW_NATIVE_THEME_COLORS.positive,
  '#43A047': TRADING_VIEW_NATIVE_THEME_COLORS.positive,
  '#787B86': TRADING_VIEW_NATIVE_THEME_COLORS.band,
  '#7E57C2': TRADING_VIEW_NATIVE_THEME_COLORS.indicatorTertiary,
  '#AB47BC': TRADING_VIEW_NATIVE_THEME_COLORS.indicatorTertiary,
  '#B2DFDB': TRADING_VIEW_NATIVE_THEME_COLORS.positiveSubdued,
  '#C33759': TRADING_VIEW_NATIVE_THEME_COLORS.negative,
  '#E5484D': TRADING_VIEW_NATIVE_THEME_COLORS.negative,
  '#E9386F': TRADING_VIEW_NATIVE_THEME_COLORS.quaternary,
  '#F27206': TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
  '#F50057': TRADING_VIEW_NATIVE_THEME_COLORS.quaternary,
  '#FF5252': TRADING_VIEW_NATIVE_THEME_COLORS.negative,
  '#FF6D00': TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
  '#FF9D22': TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
  '#FFA726': TRADING_VIEW_NATIVE_THEME_COLORS.warning,
  '#FFCDD2': TRADING_VIEW_NATIVE_THEME_COLORS.negativeSubdued,
};
const INDICATOR_LINE_STYLES = new Set<string>([
  'solid',
  'medium',
  'bold',
  'extraBold',
  'dashed',
  'dotted',
]);
const INDICATOR_THEME_COLORS = new Set<string>(
  Object.values(TRADING_VIEW_NATIVE_THEME_COLORS),
);
const SUB_INDICATOR_INSTANCE_ID_MAX_LENGTH = 64;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// An instance id names a pane next to the indicators' own ids, so it must not
// read as one of those.
function isSubIndicatorInstanceId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= SUB_INDICATOR_INSTANCE_ID_MAX_LENGTH &&
    !isTradingViewNativeAnyIndicator(value)
  );
}

/**
 * The indicator a settings entry belongs to: its own id, or for another
 * instance of a sub-indicator the one it is an instance of.
 */
export function getTradingViewNativeIndicatorOfSettingsItem(
  item: Pick<ITradingViewIndicatorSettingsItem, 'id' | 'instanceOf'>,
): ITradingViewNativeAnyIndicator | undefined {
  if (item.instanceOf === undefined) {
    return isTradingViewNativeAnyIndicator(item.id) ? item.id : undefined;
  }
  // Only sub-indicators repeat: each instance gets a pane of its own.
  return isTradingViewNativeSubIndicator(item.instanceOf) &&
    isSubIndicatorInstanceId(item.id)
    ? item.instanceOf
    : undefined;
}

function isIndicatorLineStyle(
  value: unknown,
): value is ITradingViewIndicatorSettingsLine['style'] {
  return typeof value === 'string' && INDICATOR_LINE_STYLES.has(value);
}

function isIndicatorLinePatternStyle(
  value: unknown,
): value is Extract<
  ITradingViewIndicatorSettingsLine['style'],
  'dashed' | 'dotted'
> {
  return value === 'dashed' || value === 'dotted';
}

function isIndicatorLineSecondaryStyle(
  value: unknown,
): value is 'solid' | 'dashed' | 'dotted' {
  return value === 'solid' || isIndicatorLinePatternStyle(value);
}

function isIndicatorColor(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (INDICATOR_THEME_COLORS.has(value) || colord(value).isValid())
  );
}

function normalizeStoredIndicatorLine(
  value: unknown,
): ITradingViewNativeIndicatorLineSettings | undefined {
  if (
    !isRecord(value) ||
    !isIndicatorColor(value.color) ||
    typeof value.enabled !== 'boolean' ||
    typeof value.period !== 'number' ||
    !Number.isFinite(value.period) ||
    !isIndicatorLineStyle(value.style)
  ) {
    return undefined;
  }

  const normalizedPeriod = Math.max(0, value.period);
  const hasInvalidSecondaryStyle =
    value.secondaryStyle !== undefined &&
    !isIndicatorLineStyle(value.secondaryStyle);
  if (!hasInvalidSecondaryStyle && normalizedPeriod === value.period) {
    return value as ITradingViewNativeIndicatorLineSettings;
  }

  return {
    color: value.color,
    enabled: value.enabled,
    period: normalizedPeriod,
    ...(isIndicatorLineStyle(value.secondaryStyle)
      ? { secondaryStyle: value.secondaryStyle }
      : {}),
    style: value.style,
  };
}

function normalizeStoredOpacityColors(value: unknown) {
  if (
    !isRecord(value) ||
    !isIndicatorColor(value.downColor) ||
    !isIndicatorColor(value.upColor)
  ) {
    return undefined;
  }

  return value as { downColor: string; upColor: string };
}

function normalizeStoredIndicatorSettingsItem(
  value: unknown,
): ITradingViewNativeIndicatorSettingsItem | undefined {
  if (!isRecord(value) || typeof value.id !== 'string') {
    return undefined;
  }
  if (
    (!isTradingViewNativeIndicator(value.id) &&
      !isTradingViewNativeSubIndicator(value.id)) ||
    typeof value.active !== 'boolean' ||
    !isRecord(value.lines) ||
    !isRecord(value.parameters) ||
    typeof value.transparency !== 'number' ||
    !Number.isFinite(value.transparency)
  ) {
    return undefined;
  }
  if (
    value.instanceId !== undefined &&
    (!isTradingViewNativeSubIndicator(value.id) ||
      !isSubIndicatorInstanceId(value.instanceId))
  ) {
    return undefined;
  }

  let linesChanged = false;
  const normalizedLineEntries = Object.entries(value.lines).flatMap(
    ([id, line]) => {
      const normalizedLine = normalizeStoredIndicatorLine(line);
      linesChanged = linesChanged || !normalizedLine || normalizedLine !== line;
      return normalizedLine ? [[id, normalizedLine]] : [];
    },
  );
  const lines = linesChanged
    ? Object.fromEntries(normalizedLineEntries)
    : (value.lines as Record<string, ITradingViewNativeIndicatorLineSettings>);
  let parametersChanged = false;
  const normalizedParameterEntries = Object.entries(value.parameters).flatMap(
    ([id, parameter]) => {
      const isValid =
        typeof parameter === 'number' && Number.isFinite(parameter);
      parametersChanged = parametersChanged || !isValid;
      return isValid ? [[id, parameter]] : [];
    },
  );
  const parameters = parametersChanged
    ? Object.fromEntries(normalizedParameterEntries)
    : (value.parameters as Record<string, number>);
  const opacityColors = normalizeStoredOpacityColors(value.opacityColors);
  const transparency = Math.min(100, Math.max(0, value.transparency));
  const opacityColorsChanged =
    value.opacityColors !== undefined && opacityColors !== value.opacityColors;

  if (
    !linesChanged &&
    !parametersChanged &&
    !opacityColorsChanged &&
    transparency === value.transparency
  ) {
    return value as ITradingViewNativeIndicatorSettingsItem;
  }

  return {
    active: value.active,
    id: value.id,
    ...(typeof value.instanceId === 'string'
      ? { instanceId: value.instanceId }
      : {}),
    lines,
    ...(opacityColors ? { opacityColors } : {}),
    parameters,
    transparency,
  };
}

function migrateLegacyIndicatorThemeColor(color: string) {
  return LEGACY_INDICATOR_THEME_COLOR_MAP[color.toUpperCase()] ?? color;
}

function migrateLegacyIndicatorThemeColors(
  indicator: ITradingViewNativeIndicatorSettingsItem,
): ITradingViewNativeIndicatorSettingsItem {
  return {
    ...indicator,
    lines: Object.fromEntries(
      Object.entries(indicator.lines).map(([id, line]) => [
        id,
        {
          ...line,
          color:
            typeof line.color === 'string'
              ? migrateLegacyIndicatorThemeColor(line.color)
              : line.color,
        },
      ]),
    ),
    ...(indicator.opacityColors
      ? {
          opacityColors: {
            downColor:
              typeof indicator.opacityColors.downColor === 'string'
                ? migrateLegacyIndicatorThemeColor(
                    indicator.opacityColors.downColor,
                  )
                : indicator.opacityColors.downColor,
            upColor:
              typeof indicator.opacityColors.upColor === 'string'
                ? migrateLegacyIndicatorThemeColor(
                    indicator.opacityColors.upColor,
                  )
                : indicator.opacityColors.upColor,
          },
        }
      : {}),
  };
}

export function normalizeTradingViewNativeIndicatorSettings(
  value: unknown,
): ITradingViewNativeIndicatorSettings {
  if (!isRecord(value)) {
    return createTradingViewNativeIndicatorSettings();
  }

  const legacyIndicators = Array.isArray(value.indicators)
    ? value.indicators
    : [];
  const rawMainIndicators = Array.isArray(value.mainIndicators)
    ? value.mainIndicators
    : legacyIndicators;
  const rawSubIndicators = Array.isArray(value.subIndicators)
    ? value.subIndicators
    : legacyIndicators;
  const filteredMainIndicators = rawMainIndicators.flatMap((indicator) => {
    const normalizedIndicator = normalizeStoredIndicatorSettingsItem(indicator);
    return normalizedIndicator &&
      isTradingViewNativeIndicator(normalizedIndicator.id)
      ? [normalizedIndicator]
      : [];
  });
  const filteredSubIndicators = rawSubIndicators.flatMap((indicator) => {
    const normalizedIndicator = normalizeStoredIndicatorSettingsItem(indicator);
    return normalizedIndicator &&
      isTradingViewNativeSubIndicator(normalizedIndicator.id)
      ? [normalizedIndicator]
      : [];
  });
  const normalizedMainIndicators =
    filteredMainIndicators.length === rawMainIndicators.length &&
    filteredMainIndicators.every(
      (indicator, index) => indicator === rawMainIndicators[index],
    )
      ? (rawMainIndicators as ITradingViewNativeIndicatorSettingsItem[])
      : filteredMainIndicators;
  const normalizedSubIndicators =
    filteredSubIndicators.length === rawSubIndicators.length &&
    filteredSubIndicators.every(
      (indicator, index) => indicator === rawSubIndicators[index],
    )
      ? (rawSubIndicators as ITradingViewNativeIndicatorSettingsItem[])
      : filteredSubIndicators;
  const shouldMigrateThemeColors =
    value.schemaVersion !==
    TRADING_VIEW_NATIVE_INDICATOR_SETTINGS_SCHEMA_VERSION;
  const mainIndicators = shouldMigrateThemeColors
    ? normalizedMainIndicators.map(migrateLegacyIndicatorThemeColors)
    : normalizedMainIndicators;
  const subIndicators = shouldMigrateThemeColors
    ? normalizedSubIndicators.map(migrateLegacyIndicatorThemeColors)
    : normalizedSubIndicators;

  if (
    !shouldMigrateThemeColors &&
    rawMainIndicators === value.mainIndicators &&
    rawSubIndicators === value.subIndicators &&
    mainIndicators === rawMainIndicators &&
    subIndicators === rawSubIndicators
  ) {
    return value as ITradingViewNativeIndicatorSettings;
  }

  return {
    schemaVersion: TRADING_VIEW_NATIVE_INDICATOR_SETTINGS_SCHEMA_VERSION,
    mainIndicators,
    subIndicators,
  };
}

function normalizeMaxSelectableSubIndicatorCount(value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : undefined;
}

// An indicator's own entry. Further instances of a sub-indicator are stored
// under the same id, told apart by their instance id.
function getStoredIndicator(
  settings: ITradingViewNativeIndicatorSettings,
  id: ITradingViewNativeAnyIndicatorId,
): ITradingViewNativeIndicatorSettingsItem | undefined {
  return (
    isTradingViewNativeIndicator(id)
      ? settings.mainIndicators
      : settings.subIndicators
  ).find(
    (indicator) => indicator.id === id && indicator.instanceId === undefined,
  );
}

function getStoredSubIndicatorInstances(
  settings: ITradingViewNativeIndicatorSettings,
) {
  const instances = new Map<
    ITradingViewNativeAnyIndicatorId,
    ITradingViewNativeIndicatorSettingsItem[]
  >();
  const instanceIds = new Set<string>();
  for (const indicator of settings.subIndicators) {
    const { instanceId } = indicator;
    // A repeated instance id would name two panes alike; the first one wins.
    if (instanceId !== undefined && !instanceIds.has(instanceId)) {
      instanceIds.add(instanceId);
      const indicatorInstances = instances.get(indicator.id);
      if (indicatorInstances) {
        indicatorInstances.push(indicator);
      } else {
        instances.set(indicator.id, [indicator]);
      }
    }
  }
  return instances;
}

function getFiniteNumber(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function getStoredLine(
  storedIndicator: ITradingViewNativeIndicatorSettingsItem | undefined,
  id: string,
  fallback: ITradingViewNativeIndicatorLineSettings,
): ITradingViewNativeIndicatorLineSettings {
  const storedLine = storedIndicator?.lines[id];
  const storedLineStyle = storedLine?.style;
  const storedLineSecondaryStyle = storedLine?.secondaryStyle;
  const fallbackStyle = isIndicatorLinePatternStyle(fallback.style)
    ? 'solid'
    : fallback.style;
  const fallbackSecondaryStyle =
    fallback.secondaryStyle ??
    (isIndicatorLinePatternStyle(fallback.style) ? fallback.style : undefined);
  let storedStyle: ITradingViewIndicatorSettingsLine['style'] = fallbackStyle;
  let storedSecondaryStyle: ITradingViewIndicatorSettingsLine['secondaryStyle'] =
    fallbackSecondaryStyle;
  if (
    isIndicatorLineStyle(storedLineStyle) &&
    !isIndicatorLinePatternStyle(storedLineStyle)
  ) {
    storedStyle = storedLineStyle;
  }
  if (isIndicatorLineSecondaryStyle(storedLineSecondaryStyle)) {
    storedSecondaryStyle = storedLineSecondaryStyle;
  } else if (isIndicatorLinePatternStyle(storedLineStyle)) {
    storedSecondaryStyle = storedLineStyle;
  }
  const storedPeriod = getFiniteNumber(storedLine?.period, fallback.period);
  return {
    color: isIndicatorColor(storedLine?.color)
      ? storedLine.color
      : fallback.color,
    enabled:
      typeof storedLine?.enabled === 'boolean'
        ? storedLine.enabled
        : fallback.enabled,
    period:
      fallback.period > 0
        ? Math.max(1, Math.floor(storedPeriod))
        : fallback.period,
    ...(storedSecondaryStyle
      ? {
          secondaryStyle: storedSecondaryStyle,
        }
      : {}),
    style: storedStyle,
  };
}

function getStoredOpacityColors(
  storedIndicator: ITradingViewNativeIndicatorSettingsItem | undefined,
  fallback: { downColor: string; upColor: string },
) {
  const colors = storedIndicator?.opacityColors;
  return {
    downColor: isIndicatorColor(colors?.downColor)
      ? colors.downColor
      : fallback.downColor,
    upColor: isIndicatorColor(colors?.upColor)
      ? colors.upColor
      : fallback.upColor,
  };
}

function createLine({
  color,
  enabled = true,
  id,
  label,
  period = 0,
  showCheckbox = true,
  showColor = true,
  showPeriod = false,
  showSecondaryStyle = false,
  showStyle = true,
  secondaryStyle,
  storedIndicator,
  style = 'solid',
}: {
  color: string;
  enabled?: boolean;
  id: string;
  label: string;
  period?: number;
  showCheckbox?: boolean;
  showColor?: boolean;
  showPeriod?: boolean;
  showSecondaryStyle?: boolean;
  showStyle?: boolean;
  secondaryStyle?: ITradingViewIndicatorSettingsLine['secondaryStyle'];
  storedIndicator: ITradingViewNativeIndicatorSettingsItem | undefined;
  style?: ITradingViewIndicatorSettingsLine['style'];
}): ITradingViewIndicatorSettingsLine {
  const storedLine = getStoredLine(storedIndicator, id, {
    color,
    enabled,
    period,
    ...(secondaryStyle ? { secondaryStyle } : {}),
    style,
  });
  return {
    id,
    label,
    ...storedLine,
    showCheckbox,
    showColor,
    showPeriod,
    showSecondaryStyle,
    showStyle,
  };
}

function getSettingsLineWidthStyle(
  lineWidth: number,
): ITradingViewIndicatorSettingsLine['style'] {
  if (lineWidth >= 4) {
    return 'extraBold';
  }
  if (lineWidth >= 3) {
    return 'bold';
  }
  if (lineWidth >= 2) {
    return 'medium';
  }
  return 'solid';
}

function createParameter({
  fallbackValue,
  id,
  label,
  max,
  min,
  step,
  storedIndicator,
}: {
  fallbackValue: number;
  id: string;
  label: string;
  max?: number;
  min?: number;
  step?: number;
  storedIndicator: ITradingViewNativeIndicatorSettingsItem | undefined;
}): ITradingViewIndicatorSettingsNumberParam {
  const normalizedMin = typeof min === 'number' ? min : -Infinity;
  const normalizedMax = typeof max === 'number' ? max : Infinity;
  const storedValue = getFiniteNumber(
    storedIndicator?.parameters[id],
    fallbackValue,
  );
  return {
    id,
    label,
    value: Math.min(normalizedMax, Math.max(normalizedMin, storedValue)),
    ...(typeof min === 'number' ? { min } : {}),
    ...(typeof max === 'number' ? { max } : {}),
    ...(typeof step === 'number' ? { step } : {}),
  };
}

function getIndicatorTransparency(
  storedIndicator: ITradingViewNativeIndicatorSettingsItem | undefined,
  fallback: number,
) {
  return Math.min(
    100,
    Math.max(0, getFiniteNumber(storedIndicator?.transparency, fallback)),
  );
}

function createMainIndicator(
  id: ITradingViewNativeMainIndicatorId,
  settings: ITradingViewNativeIndicatorSettings,
): ITradingViewIndicatorSettingsItem {
  const storedIndicator = getStoredIndicator(settings, id);
  const base = {
    active: storedIndicator?.active ?? false,
    id,
    label: id,
    opacity: getIndicatorTransparency(storedIndicator, 0),
    opacityColors: getStoredOpacityColors(storedIndicator, {
      downColor: DEFAULT_DOWN_COLOR,
      upColor: DEFAULT_UP_COLOR,
    }),
    scope: 'main' as const,
    showOpacity: false,
    title: MAIN_INDICATOR_TITLES[id] ?? id,
  };

  if (id === 'MA' || id === 'EMA' || id === 'WMA' || id === 'VWMA') {
    return {
      ...base,
      lines: MAIN_INDICATOR_PERIODS.map((period, index) =>
        createLine({
          color: MAIN_INDICATOR_LINE_COLORS[index],
          enabled: index < 3,
          id: `line:${index}`,
          label: `${id}${index + 1}`,
          period,
          showPeriod: true,
          showSecondaryStyle: true,
          storedIndicator,
        }),
      ),
    };
  }

  if (id === 'BOLL') {
    return {
      ...base,
      parameters: [
        createParameter({
          fallbackValue: 20,
          id: 'period',
          label: 'Length',
          min: 1,
          step: 1,
          storedIndicator,
        }),
        createParameter({
          fallbackValue: 2,
          id: 'deviation',
          label: 'StdDev',
          min: 0,
          step: 0.1,
          storedIndicator,
        }),
      ],
      lines: [
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
          id: 'middle',
          label: 'BOLL',
          showSecondaryStyle: true,
          storedIndicator,
        }),
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
          id: 'upper',
          label: 'UB',
          showSecondaryStyle: true,
          storedIndicator,
        }),
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
          id: 'lower',
          label: 'LB',
          showSecondaryStyle: true,
          storedIndicator,
        }),
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
          id: 'background',
          label: 'Background',
          showStyle: false,
          storedIndicator,
        }),
      ],
    };
  }

  if (id === 'SUPERTREND') {
    return {
      ...base,
      parameters: [
        createParameter({
          fallbackValue: 14,
          id: 'atrPeriod',
          label: 'ATR Length',
          min: 1,
          step: 1,
          storedIndicator,
        }),
        createParameter({
          fallbackValue: 3,
          id: 'multiplier',
          label: 'Multiplier',
          min: 0,
          step: 0.1,
          storedIndicator,
        }),
      ],
      lines: [
        createLine({
          color: DEFAULT_UP_COLOR,
          id: 'up',
          label: 'Up Trend',
          showSecondaryStyle: true,
          storedIndicator,
        }),
        createLine({
          color: DEFAULT_DOWN_COLOR,
          id: 'down',
          label: 'Down Trend',
          showSecondaryStyle: true,
          storedIndicator,
        }),
      ],
    };
  }

  if (id === 'ENV') {
    return {
      ...base,
      parameters: [
        createParameter({
          fallbackValue: 8,
          id: 'bandwidth',
          label: 'Bandwidth',
          min: 0.1,
          step: 0.1,
          storedIndicator,
        }),
        createParameter({
          fallbackValue: 3,
          id: 'multiplier',
          label: 'Multiplier',
          min: 0,
          step: 0.1,
          storedIndicator,
        }),
        createParameter({
          fallbackValue: 100,
          id: 'lookback',
          label: 'Lookback',
          max: 500,
          min: 2,
          step: 1,
          storedIndicator,
        }),
      ],
      lines: [
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.warning,
          id: 'upper',
          label: 'Upper',
          showSecondaryStyle: true,
          storedIndicator,
        }),
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.quaternary,
          id: 'lower',
          label: 'Lower',
          showSecondaryStyle: true,
          storedIndicator,
        }),
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.quinary,
          id: 'background',
          label: 'Background',
          showStyle: false,
          storedIndicator,
        }),
      ],
    };
  }

  if (id === 'VWAP') {
    return {
      ...base,
      parameters: [
        createParameter({
          fallbackValue: 14,
          id: 'period',
          label: 'Length',
          min: 1,
          step: 1,
          storedIndicator,
        }),
      ],
      lines: [
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.quinary,
          id: 'vwap',
          label: 'VWAP',
          showCheckbox: false,
          showSecondaryStyle: true,
          storedIndicator,
        }),
      ],
    };
  }

  if (id === 'DC') {
    return {
      ...base,
      parameters: [
        createParameter({
          fallbackValue: 20,
          id: 'period',
          label: 'Length',
          min: 1,
          step: 1,
          storedIndicator,
        }),
      ],
      lines: [
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
          id: 'basis',
          label: 'Basis',
          showSecondaryStyle: true,
          storedIndicator,
        }),
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
          id: 'upper',
          label: 'Upper',
          showSecondaryStyle: true,
          storedIndicator,
        }),
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
          id: 'lower',
          label: 'Lower',
          showSecondaryStyle: true,
          storedIndicator,
        }),
        createLine({
          color: TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
          id: 'background',
          label: 'Background',
          showStyle: false,
          storedIndicator,
        }),
      ],
    };
  }

  return {
    ...base,
    parameters: [
      createParameter({
        fallbackValue: 0.02,
        id: 'accelerationStart',
        label: 'Start',
        min: 0,
        step: 0.01,
        storedIndicator,
      }),
      createParameter({
        fallbackValue: 0.02,
        id: 'accelerationStep',
        label: 'Increment',
        min: 0,
        step: 0.01,
        storedIndicator,
      }),
      createParameter({
        fallbackValue: 0.2,
        id: 'accelerationMax',
        label: 'Maximum',
        min: 0,
        step: 0.01,
        storedIndicator,
      }),
    ],
    lines: [
      createLine({
        color: TRADING_VIEW_NATIVE_THEME_COLORS.quinary,
        id: 'sar',
        label: 'SAR',
        showCheckbox: false,
        showColor: false,
        showStyle: false,
        storedIndicator,
      }),
    ],
    showOpacity: true,
  };
}

function createSubIndicator(
  definition: ITradingViewNativeSubIndicatorDefinition,
  storedIndicator: ITradingViewNativeIndicatorSettingsItem | undefined,
): ITradingViewIndicatorSettingsItem {
  const { indicator } = definition;
  const instanceId = storedIndicator?.instanceId;
  const resolvedSettings = resolveTradingViewNativeSubIndicatorSettings(
    definition,
    undefined,
  );
  const numericInputs = definition.inputs.filter(
    (
      input,
    ): input is Extract<
      ITradingViewNativeSubIndicatorInputDefinition,
      { type: 'float' | 'integer' }
    > => input.type === 'float' || input.type === 'integer',
  );
  const parameters = numericInputs.map((input) =>
    createParameter({
      fallbackValue: input.defaultValue,
      id: input.id,
      label: input.title,
      max: input.max,
      min: input.min,
      step: input.step ?? (input.type === 'integer' ? 1 : undefined),
      storedIndicator,
    }),
  );
  parameters.push(
    ...definition.bands.map((band) =>
      createParameter({
        fallbackValue: band.defaultStyle.value,
        id: `band:${band.id}`,
        label: band.title,
        min: Number.NEGATIVE_INFINITY,
        storedIndicator,
      }),
    ),
  );

  const plotLines = definition.plots.map((plot) =>
    createLine({
      color: plot.defaultStyle.color,
      enabled: plot.defaultStyle.visible,
      id: `plot:${plot.id}`,
      label: plot.title,
      showColor: !plot.paletteId,
      showStyle: plot.defaultStyle.type === 'line',
      showSecondaryStyle: plot.defaultStyle.type === 'line',
      secondaryStyle: plot.defaultStyle.lineStyle,
      storedIndicator,
      style: getSettingsLineWidthStyle(plot.defaultStyle.lineWidth),
    }),
  );
  const bandLines = definition.bands.map((band) =>
    createLine({
      color: band.defaultStyle.color,
      enabled: band.defaultStyle.visible,
      id: `band:${band.id}`,
      label: band.title,
      showPeriod: false,
      showSecondaryStyle: true,
      secondaryStyle: band.defaultStyle.lineStyle,
      storedIndicator,
      style: getSettingsLineWidthStyle(band.defaultStyle.lineWidth),
    }),
  );
  const fillLines = definition.fills.map((fill) =>
    createLine({
      color: fill.defaultStyle.color,
      enabled: fill.defaultStyle.visible,
      id: `fill:${fill.id}`,
      label: fill.title,
      showStyle: false,
      storedIndicator,
    }),
  );
  const firstPalette = Object.values(resolvedSettings.palettes)[0];
  const opacityColors = getStoredOpacityColors(storedIndicator, {
    downColor: firstPalette?.[0] ?? DEFAULT_DOWN_COLOR,
    upColor: firstPalette?.[1] ?? DEFAULT_UP_COLOR,
  });

  return {
    active: storedIndicator?.active ?? false,
    id: instanceId ?? indicator,
    ...(instanceId === undefined ? {} : { instanceOf: indicator }),
    label: definition.shortTitle,
    lines: [...plotLines, ...bandLines, ...fillLines],
    name: definition.description,
    opacity: getIndicatorTransparency(
      storedIndicator,
      indicator === 'VOL' ? 50 : 0,
    ),
    opacityColors,
    parameters,
    scope: 'sub',
    showOpacity: indicator === 'VOL',
    title:
      definition.shortTitle === definition.title
        ? definition.title
        : `${definition.shortTitle} (${definition.title})`,
  };
}

export function getTradingViewNativeIndicatorSettingsValue(
  settings: ITradingViewNativeIndicatorSettings,
): ITradingViewIndicatorSettingsValue {
  const normalizedSettings =
    normalizeTradingViewNativeIndicatorSettings(settings);
  const subIndicatorInstances =
    getStoredSubIndicatorInstances(normalizedSettings);
  return {
    schemaVersion: TRADING_VIEW_SETTINGS_SCHEMA_VERSION,
    indicators: [
      ...TRADING_VIEW_NATIVE_INDICATORS.map((indicator) =>
        createMainIndicator(indicator, normalizedSettings),
      ),
      // Every sub-indicator has its own entry, followed by the instances
      // added to it.
      ...TRADING_VIEW_NATIVE_SUB_INDICATORS.flatMap((indicator) => {
        const definition =
          getTradingViewNativeSubIndicatorDefinition(indicator);
        return [
          createSubIndicator(
            definition,
            getStoredIndicator(normalizedSettings, indicator),
          ),
          ...(subIndicatorInstances.get(indicator) ?? []).map((instance) =>
            createSubIndicator(definition, instance),
          ),
        ];
      }),
    ],
  };
}

export function createTradingViewNativeIndicatorSettingsValue(): ITradingViewIndicatorSettingsValue {
  return getTradingViewNativeIndicatorSettingsValue(
    createTradingViewNativeIndicatorSettings(),
  );
}

export function getTradingViewNativeIndicatorSettings(
  value: ITradingViewIndicatorSettingsValue,
): ITradingViewNativeIndicatorSettings {
  const indicators = value.indicators.flatMap((indicator) => {
    const id = getTradingViewNativeIndicatorOfSettingsItem(indicator);
    if (!id) {
      return [];
    }

    return [
      {
        active: indicator.active,
        id,
        ...(indicator.instanceOf === undefined
          ? {}
          : { instanceId: indicator.id }),
        lines: Object.fromEntries(
          indicator.lines.map((line) => [
            line.id,
            {
              color: line.color,
              enabled: line.enabled,
              period:
                line.showPeriod === true
                  ? Math.max(1, Math.floor(line.period))
                  : line.period,
              ...(line.secondaryStyle
                ? { secondaryStyle: line.secondaryStyle }
                : {}),
              style: line.style,
            },
          ]),
        ),
        ...(indicator.opacityColors
          ? { opacityColors: { ...indicator.opacityColors } }
          : {}),
        parameters: Object.fromEntries(
          (indicator.parameters ?? []).map((parameter) => [
            parameter.id,
            parameter.value,
          ]),
        ),
        transparency: indicator.opacity,
      },
    ];
  });
  return {
    schemaVersion: TRADING_VIEW_NATIVE_INDICATOR_SETTINGS_SCHEMA_VERSION,
    mainIndicators: indicators.filter((indicator) =>
      isTradingViewNativeIndicator(indicator.id),
    ),
    subIndicators: indicators.filter((indicator) =>
      isTradingViewNativeSubIndicator(indicator.id),
    ),
  };
}

function isVolumeWithHiddenPlots(item: ITradingViewIndicatorSettingsItem) {
  return (
    getTradingViewNativeIndicatorOfSettingsItem(item) === 'VOL' &&
    !item.lines.some((line) => line.enabled)
  );
}

function isIndicatorSelected(
  item: ITradingViewIndicatorSettingsItem,
  requireVisiblePlots: boolean,
) {
  return item.active && !(requireVisiblePlots && isVolumeWithHiddenPlots(item));
}

function activateIndicator(
  item: ITradingViewIndicatorSettingsItem,
  requireVisiblePlots: boolean,
) {
  if (requireVisiblePlots && isVolumeWithHiddenPlots(item)) {
    const volume = item.lines.find((line) => line.id === 'plot:volume');
    if (volume) volume.enabled = true;
  }
  item.active = true;
}

export function updateTradingViewNativeIndicatorActiveState({
  active,
  indicator,
  maxSelectableSubIndicatorCount,
  settings,
  requireVisiblePlots = false,
}: {
  active: boolean;
  indicator: ITradingViewNativeAnyIndicator;
  maxSelectableSubIndicatorCount?: number;
  settings: ITradingViewNativeIndicatorSettings;
  requireVisiblePlots?: boolean;
}): ITradingViewNativeIndicatorSettings {
  const normalizedSettings =
    normalizeTradingViewNativeIndicatorSettings(settings);
  const value = getTradingViewNativeIndicatorSettingsValue(normalizedSettings);
  // A sub-indicator is on while any of its instances has a pane.
  const instances = value.indicators.filter(
    (item) => getTradingViewNativeIndicatorOfSettingsItem(item) === indicator,
  );
  if (
    !instances.length ||
    instances.some((item) => isIndicatorSelected(item, requireVisiblePlots)) ===
      active
  ) {
    return normalizedSettings;
  }
  const normalizedMaxSelectableSubIndicatorCount =
    normalizeMaxSelectableSubIndicatorCount(maxSelectableSubIndicatorCount);
  if (
    active &&
    isTradingViewNativeSubIndicator(indicator) &&
    normalizedMaxSelectableSubIndicatorCount !== undefined &&
    value.indicators.filter(
      (item) =>
        item.scope === 'sub' && isIndicatorSelected(item, requireVisiblePlots),
    ).length >= normalizedMaxSelectableSubIndicatorCount
  ) {
    return normalizedSettings;
  }
  if (active) {
    // Turning an indicator on shows its own pane. Instances added to it stay
    // hidden until they are shown where instances are managed.
    activateIndicator(instances[0], requireVisiblePlots);
  } else {
    instances.forEach((item) => {
      item.active = false;
    });
  }
  const nextSettings = getTradingViewNativeIndicatorSettings(value);
  return isTradingViewNativeIndicator(indicator)
    ? {
        ...normalizedSettings,
        mainIndicators: nextSettings.mainIndicators,
      }
    : {
        ...normalizedSettings,
        subIndicators: nextSettings.subIndicators,
      };
}

export function reconcileTradingViewNativeIndicatorActiveState({
  activeIndicatorValues,
  replaceMainIndicators,
  replaceSubIndicators,
  settings,
  requireVisiblePlots = false,
}: {
  activeIndicatorValues: ReadonlySet<string>;
  replaceMainIndicators: boolean;
  replaceSubIndicators: boolean;
  settings: ITradingViewNativeIndicatorSettings;
  requireVisiblePlots?: boolean;
}): ITradingViewNativeIndicatorSettings {
  const normalizedSettings =
    normalizeTradingViewNativeIndicatorSettings(settings);
  const value = getTradingViewNativeIndicatorSettingsValue(normalizedSettings);
  // The selection names indicators, not their instances: a sub-indicator
  // counts as selected while any of its instances has a pane.
  const shownSubIndicators = new Set(
    value.indicators.flatMap((indicator) =>
      indicator.scope === 'sub' &&
      isIndicatorSelected(indicator, requireVisiblePlots)
        ? [getTradingViewNativeIndicatorOfSettingsItem(indicator)]
        : [],
    ),
  );
  let settingsChanged = false;
  value.indicators.forEach((indicator) => {
    if (
      indicator.scope === 'main'
        ? !replaceMainIndicators
        : !replaceSubIndicators
    ) {
      return;
    }
    const indicatorType =
      getTradingViewNativeIndicatorOfSettingsItem(indicator);
    let active =
      indicatorType !== undefined && activeIndicatorValues.has(indicatorType);
    if (active && indicator.scope === 'sub') {
      // One that stays selected keeps the instances it shows. A newly
      // selected one shows its own pane only.
      active = shownSubIndicators.has(indicatorType)
        ? isIndicatorSelected(indicator, requireVisiblePlots)
        : indicator.instanceOf === undefined;
    }
    if (isIndicatorSelected(indicator, requireVisiblePlots) !== active) {
      if (active) activateIndicator(indicator, requireVisiblePlots);
      else indicator.active = false;
      settingsChanged = true;
    }
  });
  if (!settingsChanged) {
    return normalizedSettings;
  }

  const nextSettings = getTradingViewNativeIndicatorSettings(value);
  const reconciledSettings = {
    ...normalizedSettings,
    ...(replaceMainIndicators
      ? { mainIndicators: nextSettings.mainIndicators }
      : {}),
    ...(replaceSubIndicators
      ? { subIndicators: nextSettings.subIndicators }
      : {}),
  };
  return reconciledSettings;
}

export function getTradingViewNativeActiveMainIndicators(
  settings: ITradingViewNativeIndicatorSettings,
) {
  return new Set(
    getTradingViewNativeIndicatorSettingsValue(settings).indicators.flatMap(
      (indicator) =>
        indicator.active && isTradingViewNativeIndicator(indicator.id)
          ? [indicator.id]
          : [],
    ),
  );
}

function getRuntimeLineStyle(
  style: ITradingViewIndicatorSettingsLine['style'],
): ITradingViewNativeSubIndicatorLineStyle {
  if (style === 'dashed' || style === 'dotted') {
    return style;
  }
  return 'solid';
}

function getRuntimeLineWidth(
  style: ITradingViewIndicatorSettingsLine['style'],
) {
  if (style === 'medium') {
    return 2;
  }
  if (style === 'bold') {
    return 3;
  }
  if (style === 'extraBold') {
    return 4;
  }
  return 1;
}

function getSubIndicatorOverrides(
  indicator: ITradingViewIndicatorSettingsItem,
  definition: ITradingViewNativeSubIndicatorDefinition,
): ITradingViewNativeSubIndicatorSettingsOverrides {
  const lineMap = new Map(indicator.lines.map((line) => [line.id, line]));
  const parameterMap = new Map(
    (indicator.parameters ?? []).map((parameter) => [
      parameter.id,
      parameter.value,
    ]),
  );
  const plots = Object.fromEntries(
    definition.plots.map((plot) => {
      const line = lineMap.get(`plot:${plot.id}`);
      return [
        plot.id,
        {
          color: line?.color ?? plot.defaultStyle.color,
          lineStyle: getRuntimeLineStyle(
            line?.secondaryStyle ??
              (isIndicatorLinePatternStyle(line?.style)
                ? line.style
                : plot.defaultStyle.lineStyle),
          ),
          lineWidth: getRuntimeLineWidth(
            line?.style ??
              getSettingsLineWidthStyle(plot.defaultStyle.lineWidth),
          ),
          transparency:
            definition.indicator === 'VOL'
              ? indicator.opacity
              : plot.defaultStyle.transparency,
          visible: line?.enabled ?? plot.defaultStyle.visible,
        },
      ];
    }),
  );
  const bands = Object.fromEntries(
    definition.bands.map((band) => {
      const line = lineMap.get(`band:${band.id}`);
      return [
        band.id,
        {
          color: line?.color ?? band.defaultStyle.color,
          lineStyle: getRuntimeLineStyle(
            line?.secondaryStyle ??
              (isIndicatorLinePatternStyle(line?.style)
                ? line.style
                : band.defaultStyle.lineStyle),
          ),
          lineWidth: getRuntimeLineWidth(
            line?.style ??
              getSettingsLineWidthStyle(band.defaultStyle.lineWidth),
          ),
          value: parameterMap.get(`band:${band.id}`) ?? band.defaultStyle.value,
          visible: line?.enabled ?? band.defaultStyle.visible,
        },
      ];
    }),
  );
  const fills = Object.fromEntries(
    definition.fills.map((fill) => {
      const line = lineMap.get(`fill:${fill.id}`);
      return [
        fill.id,
        {
          color: line?.color ?? fill.defaultStyle.color,
          transparency: fill.defaultStyle.transparency,
          visible: line?.enabled ?? fill.defaultStyle.visible,
        },
      ];
    }),
  );
  const inputs = Object.fromEntries(
    definition.inputs.flatMap((input) => {
      if (input.type !== 'float' && input.type !== 'integer') {
        return [];
      }
      return [[input.id, parameterMap.get(input.id) ?? input.defaultValue]];
    }),
  );
  // The down/up colors are the first two colors of the first palette, so only
  // that palette takes them. Every other palette is passed on with its own
  // colors so that its theme colors still get resolved with the rest.
  const palettes =
    definition.palettes.length > 0 && indicator.opacityColors
      ? Object.fromEntries(
          definition.palettes.map((palette, index) => [
            palette.id,
            index === 0
              ? [
                  indicator.opacityColors?.downColor ??
                    palette.defaultColors[0],
                  indicator.opacityColors?.upColor ?? palette.defaultColors[1],
                  ...palette.defaultColors.slice(2),
                ]
              : [...palette.defaultColors],
          ]),
        )
      : undefined;

  return {
    bands,
    fills,
    inputs,
    ...(palettes ? { palettes } : {}),
    plots,
  };
}

export function getTradingViewNativeSubIndicatorInstances(
  settings: ITradingViewNativeIndicatorSettings,
): ITradingViewNativeSubIndicatorInstanceConfig[] {
  return getTradingViewNativeIndicatorSettingsValue(
    settings,
  ).indicators.flatMap((indicator) => {
    const indicatorType =
      getTradingViewNativeIndicatorOfSettingsItem(indicator);
    if (
      !indicator.active ||
      !indicatorType ||
      !isTradingViewNativeSubIndicator(indicatorType)
    ) {
      return [];
    }
    const definition =
      getTradingViewNativeSubIndicatorDefinition(indicatorType);
    return [
      {
        // The entry's id: the indicator's own for its first pane, the
        // instance id for each pane added after it.
        id: indicator.id,
        indicator: indicatorType,
        isVisible: true,
        settings: getSubIndicatorOverrides(indicator, definition),
      },
    ];
  });
}

export function isTradingViewNativeSubIndicatorPaneVisible(
  instance: ITradingViewNativeSubIndicatorInstanceConfig,
) {
  if (instance.isVisible === false) return false;
  if (instance.indicator !== 'VOL') return true;
  return getTradingViewNativeSubIndicatorDefinition('VOL').plots.some(
    (plot) =>
      instance.settings?.plots?.[plot.id]?.visible ?? plot.defaultStyle.visible,
  );
}

export function getTradingViewNativeVisibleSubIndicatorCount(
  settings: ITradingViewNativeIndicatorSettings,
) {
  return getTradingViewNativeSubIndicatorInstances(settings).filter(
    isTradingViewNativeSubIndicatorPaneVisible,
  ).length;
}

/**
 * Panes per sub-indicator, for the limit on sub-indicators: it counts panes,
 * and an indicator shown in several takes them all. Nothing while every
 * indicator has one pane at most.
 */
export function getTradingViewNativeSubIndicatorPaneCounts(
  instances: readonly ITradingViewNativeSubIndicatorInstanceConfig[],
): Readonly<Record<string, number>> | undefined {
  const paneCounts: Record<string, number> = {};
  let hasRepeatedIndicator = false;
  for (const instance of instances) {
    if (instance.isVisible !== false) {
      const paneCount = (paneCounts[instance.indicator] ?? 0) + 1;
      paneCounts[instance.indicator] = paneCount;
      hasRepeatedIndicator = hasRepeatedIndicator || paneCount > 1;
    }
  }
  return hasRepeatedIndicator ? paneCounts : undefined;
}

/**
 * What the indicator settings call each sub-indicator pane, by instance id:
 * `MACD` for an indicator's first pane, `MACD 2` for the one added after it.
 */
export function getTradingViewNativeSubIndicatorPaneLabels(
  settings: ITradingViewNativeIndicatorSettings,
): Readonly<Record<string, string>> {
  const { indicators } = getTradingViewNativeIndicatorSettingsValue(settings);
  return Object.fromEntries(
    indicators
      .filter((indicator) => indicator.scope === 'sub')
      .map((indicator) => [
        indicator.id,
        getTradingViewIndicatorInstanceLabel(indicators, indicator),
      ]),
  );
}

export function getTradingViewNativeMainIndicatorSettings(
  settings: ITradingViewNativeIndicatorSettings,
): Partial<
  Record<
    ITradingViewNativeMainIndicatorId,
    ITradingViewNativeIndicatorSettingsItem
  >
> {
  return Object.fromEntries(
    getTradingViewNativeIndicatorSettings(
      getTradingViewNativeIndicatorSettingsValue(settings),
    ).mainIndicators.flatMap((indicator) =>
      isTradingViewNativeIndicator(indicator.id)
        ? [[indicator.id, indicator]]
        : [],
    ),
  );
}
