import type { ITVLine } from '@onekeyhq/kit/src/components/TradingView/TradingViewPerpsV2/types';
import type { IPerpsCustomSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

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

/**
 * Whether the layout has a liquidation line switch of its own: only the
 * desktop layout does, in its chart menu. The chart reads its lines by this
 * and the switches write by it.
 */
export function hasPerpsChartLiquidationLineSwitch({
  gtMd,
}: {
  gtMd: boolean;
}): boolean {
  return gtMd && !platformEnv.isNative;
}

/**
 * The lines a chart shows. Layouts without a liquidation line switch have one
 * switch for both, so a value set for that line elsewhere does not apply.
 */
export function getPerpsChartLineVisibility(
  settings: IStoredPerpsChartTradeSettings,
  { hasLiquidationLineSwitch }: { hasLiquidationLineSwitch: boolean },
): Pick<IPerpsChartTradeSettings, 'showChartLines' | 'showLiquidationLine'> {
  const { showChartLines, showLiquidationLine } =
    getPerpsChartTradeSettings(settings);
  return {
    showChartLines,
    showLiquidationLine: hasLiquidationLineSwitch
      ? showLiquidationLine
      : showChartLines,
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
 * The settings panels' switch for positions and orders. Layouts without a
 * liquidation line switch leave the value the others keep for that line.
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
    : { ...settings, showChartLines: value };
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
