// cspell:ignore MACD
import type {
  ITradingViewIndicatorSettingsValue,
  ITradingViewSettingsMockIndicator,
} from './TradingViewSettingsMockState';

/** Most panes one sub-indicator can be shown in, its first one included. */
export const TRADING_VIEW_MAX_INDICATOR_INSTANCES = 5;

type IIndicatorIdentity = Pick<
  ITradingViewSettingsMockIndicator,
  'id' | 'instanceOf'
>;

/** The indicator an entry shows: its own, or the one it is another instance of. */
export function getTradingViewIndicatorTypeId(indicator: IIndicatorIdentity) {
  return indicator.instanceOf ?? indicator.id;
}

/**
 * Place of an entry among the entries of its indicator, counted from 1 in list
 * order. Read from the list each time, so the numbers leave no gap after an
 * instance in the middle is removed.
 */
export function getTradingViewIndicatorInstanceNumber(
  indicators: readonly IIndicatorIdentity[],
  indicator: IIndicatorIdentity,
) {
  const typeId = getTradingViewIndicatorTypeId(indicator);
  let instanceNumber = 0;
  for (const item of indicators) {
    if (getTradingViewIndicatorTypeId(item) === typeId) {
      instanceNumber += 1;
      if (item.id === indicator.id) {
        return instanceNumber;
      }
    }
  }
  return 1;
}

/** `MACD` for the first MACD entry, `MACD 2` for the next one. */
export function getTradingViewIndicatorInstanceLabel(
  indicators: readonly IIndicatorIdentity[],
  indicator: ITradingViewSettingsMockIndicator,
) {
  const instanceNumber = getTradingViewIndicatorInstanceNumber(
    indicators,
    indicator,
  );
  return instanceNumber > 1
    ? `${indicator.label} ${instanceNumber}`
    : indicator.label;
}

/** The entry's title with its numbered label in place of the plain one. */
export function getTradingViewIndicatorInstanceTitle(
  indicators: readonly IIndicatorIdentity[],
  indicator: ITradingViewSettingsMockIndicator,
) {
  const label = getTradingViewIndicatorInstanceLabel(indicators, indicator);
  // A title leads with the label, e.g. `MACD (Moving Average ...)`. One that
  // does not has no place for the number and is shown as it is.
  return label !== indicator.label &&
    indicator.title.startsWith(indicator.label)
    ? `${label}${indicator.title.slice(indicator.label.length)}`
    : indicator.title;
}

export function canAddTradingViewIndicatorInstance(
  indicators: readonly IIndicatorIdentity[],
  indicator: IIndicatorIdentity,
  maxInstanceCount = TRADING_VIEW_MAX_INDICATOR_INSTANCES,
) {
  const typeId = getTradingViewIndicatorTypeId(indicator);
  return (
    indicators.filter((item) => getTradingViewIndicatorTypeId(item) === typeId)
      .length < maxInstanceCount
  );
}

function createInstanceId(
  indicators: readonly IIndicatorIdentity[],
  typeId: string,
) {
  const usedIds = new Set(indicators.map((indicator) => indicator.id));
  let instanceNumber = 2;
  while (usedIds.has(`${typeId}#${instanceNumber}`)) {
    instanceNumber += 1;
  }
  return `${typeId}#${instanceNumber}`;
}

/**
 * Adds another, active instance of an entry's indicator after the instances it
 * already has. The new one starts from the indicator's default settings, as an
 * indicator added to a chart for the first time does.
 */
export function addTradingViewIndicatorInstance({
  defaultState,
  indicatorId,
  maxInstanceCount = TRADING_VIEW_MAX_INDICATOR_INSTANCES,
  state,
}: {
  defaultState: ITradingViewIndicatorSettingsValue;
  indicatorId: string;
  maxInstanceCount?: number;
  state: ITradingViewIndicatorSettingsValue;
}): { instanceId: string; state: ITradingViewIndicatorSettingsValue } | null {
  const sourceIndicator = state.indicators.find(
    (indicator) => indicator.id === indicatorId,
  );
  if (
    !sourceIndicator ||
    !canAddTradingViewIndicatorInstance(
      state.indicators,
      sourceIndicator,
      maxInstanceCount,
    )
  ) {
    return null;
  }

  const typeId = getTradingViewIndicatorTypeId(sourceIndicator);
  const template =
    defaultState.indicators.find((indicator) => indicator.id === typeId) ??
    sourceIndicator;
  const instanceId = createInstanceId(state.indicators, typeId);
  const instance: ITradingViewSettingsMockIndicator = {
    ...template,
    ...(template.opacityColors
      ? { opacityColors: { ...template.opacityColors } }
      : {}),
    parameters: template.parameters?.map((parameter) => ({ ...parameter })),
    lines: template.lines.map((line) => ({ ...line })),
    id: instanceId,
    instanceOf: typeId,
    active: true,
  };
  const lastInstanceIndex = state.indicators.findLastIndex(
    (indicator) => getTradingViewIndicatorTypeId(indicator) === typeId,
  );
  const indicators = [...state.indicators];
  indicators.splice(lastInstanceIndex + 1, 0, instance);
  return { instanceId, state: { ...state, indicators } };
}

/** Removes an added instance. An indicator's first entry always stays. */
export function removeTradingViewIndicatorInstance(
  state: ITradingViewIndicatorSettingsValue,
  indicatorId: string,
): ITradingViewIndicatorSettingsValue {
  const indicators = state.indicators.filter(
    (indicator) =>
      indicator.id !== indicatorId || indicator.instanceOf === undefined,
  );
  return indicators.length === state.indicators.length
    ? state
    : { ...state, indicators };
}
