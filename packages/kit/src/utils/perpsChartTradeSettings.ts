import type { ITVLine } from '@onekeyhq/kit/src/components/TradingView/TradingViewPerpsV2/types';
import type { IPerpsCustomSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

export type IPerpsChartTradeSettingKey =
  | 'showTradeMarks'
  | 'showChartLines'
  | 'showLiquidationLine'
  | 'enableChartQuickOrder';

type IPerpsChartTradeSettings = Record<IPerpsChartTradeSettingKey, boolean>;

type IStoredPerpsChartTradeSettings = Partial<
  Pick<IPerpsCustomSettings, IPerpsChartTradeSettingKey>
>;

// Settings saved before a switch existed have no value for it.
export function getPerpsChartTradeSettings(
  settings: IStoredPerpsChartTradeSettings,
): IPerpsChartTradeSettings {
  const showChartLines = settings.showChartLines ?? true;
  return {
    showTradeMarks: settings.showTradeMarks ?? true,
    showChartLines,
    showLiquidationLine: settings.showLiquidationLine ?? showChartLines,
    enableChartQuickOrder: settings.enableChartQuickOrder ?? true,
  };
}

export function setPerpsChartTradeSetting<
  T extends IStoredPerpsChartTradeSettings,
>(settings: T, key: IPerpsChartTradeSettingKey, value: boolean): T {
  return {
    ...settings,
    // The liquidation line still follows this switch when it was never set on
    // its own; pin it so only positions and orders change.
    ...(key === 'showChartLines'
      ? {
          showLiquidationLine:
            getPerpsChartTradeSettings(settings).showLiquidationLine,
        }
      : {}),
    [key]: value,
  };
}

/**
 * The settings panels' switch for positions and orders. Where the chart has no
 * liquidation line switch of its own, it is the only one and covers that line
 * too.
 */
export function setPerpsChartLinesSetting<
  T extends IStoredPerpsChartTradeSettings,
>(
  settings: T,
  value: boolean,
  { hasLiquidationLineSwitch }: { hasLiquidationLineSwitch: boolean },
): T {
  return hasLiquidationLineSwitch
    ? setPerpsChartTradeSetting(settings, 'showChartLines', value)
    : { ...settings, showChartLines: value, showLiquidationLine: undefined };
}

export function filterPerpsChartLines(
  lines: ITVLine[],
  {
    showChartLines,
    showLiquidationLine,
  }: Pick<IPerpsChartTradeSettings, 'showChartLines' | 'showLiquidationLine'>,
): ITVLine[] {
  if (showChartLines && showLiquidationLine) return lines;
  if (!showChartLines && !showLiquidationLine) return [];
  return lines.filter((line) =>
    line.kind === 'liquidation' ? showLiquidationLine : showChartLines,
  );
}
