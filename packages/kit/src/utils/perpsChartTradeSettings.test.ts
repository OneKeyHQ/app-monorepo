import type { ITVLine } from '@onekeyhq/kit/src/components/TradingView/TradingViewPerpsV2/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  filterPerpsChartLines,
  getPerpsChartLineVisibility,
  getPerpsChartTradeSettings,
  hasPerpsChartLiquidationLineSwitch,
  setPerpsChartLinesSetting,
  setPerpsChartTradeSetting,
} from './perpsChartTradeSettings';

function line(kind: ITVLine['kind']): ITVLine {
  return { id: kind, symbol: 'BTC', kind, price: '1', version: 1 };
}

const LINES = [
  line('liquidation'),
  line('position'),
  line('order'),
  line('tp'),
  line('sl'),
];

describe('Perps chart trade settings', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    { gtMd: true, isNative: false, expected: true },
    { gtMd: false, isNative: false, expected: false },
    { gtMd: true, isNative: true, expected: false },
    { gtMd: false, isNative: true, expected: false },
  ])(
    'has a liquidation line switch only in the desktop layout: %j',
    ({ gtMd, isNative, expected }) => {
      jest.replaceProperty(platformEnv, 'isNative', isNative);

      expect(hasPerpsChartLiquidationLineSwitch({ gtMd })).toBe(expected);
    },
  );

  it('turns everything on for settings saved before the switches existed', () => {
    expect(getPerpsChartTradeSettings({})).toEqual({
      showTradeMarks: true,
      showChartLines: true,
      showLiquidationLine: true,
      enableChartQuickOrder: true,
    });
  });

  it('keeps the liquidation line with positions and orders until it is set', () => {
    expect(
      getPerpsChartTradeSettings({ showChartLines: false }).showLiquidationLine,
    ).toBe(false);
    expect(
      getPerpsChartTradeSettings({
        showChartLines: false,
        showLiquidationLine: true,
      }).showLiquidationLine,
    ).toBe(true);
    expect(
      getPerpsChartTradeSettings({
        showChartLines: true,
        showLiquidationLine: false,
      }).showLiquidationLine,
    ).toBe(false);
  });

  it('leaves the liquidation line as shown when positions and orders change', () => {
    const hidden = setPerpsChartTradeSetting(
      { showChartLines: true },
      'showChartLines',
      false,
    );
    expect(getPerpsChartTradeSettings(hidden)).toMatchObject({
      showChartLines: false,
      showLiquidationLine: true,
    });

    const shown = setPerpsChartTradeSetting(
      { showChartLines: false },
      'showChartLines',
      true,
    );
    expect(getPerpsChartTradeSettings(shown)).toMatchObject({
      showChartLines: true,
      showLiquidationLine: false,
    });
  });

  it('changes only the named switch otherwise', () => {
    const settings = { showTradeMarks: true, skipOrderConfirm: true };
    expect(
      setPerpsChartTradeSetting(settings, 'showLiquidationLine', false),
    ).toEqual({ ...settings, showLiquidationLine: false });
    expect(
      setPerpsChartTradeSetting(settings, 'enableChartQuickOrder', false),
    ).toEqual({ ...settings, enableChartQuickOrder: false });
    expect(
      setPerpsChartTradeSetting(settings, 'showTradeMarks', false),
    ).toEqual({ ...settings, showTradeMarks: false });
  });

  it.each([true, false])(
    'leaves the liquidation line alone from a settings panel beside its own switch, turned %s',
    (value) => {
      const settings = { showChartLines: !value };
      const next = setPerpsChartLinesSetting(settings, value, {
        hasLiquidationLineSwitch: true,
      });

      expect(next).toEqual(
        setPerpsChartTradeSetting(settings, 'showChartLines', value),
      );
      expect(getPerpsChartTradeSettings(next)).toMatchObject({
        showChartLines: value,
        showLiquidationLine: !value,
      });
    },
  );

  it.each([
    [false, undefined],
    [false, true],
    [false, false],
    [true, undefined],
    [true, true],
    [true, false],
  ])(
    'has one switch for both without the liquidation line switch, turned %s with %s kept for that line',
    (value, showLiquidationLine) => {
      const next = setPerpsChartLinesSetting(
        { showChartLines: !value, showLiquidationLine },
        value,
        { hasLiquidationLineSwitch: false },
      );

      expect(
        getPerpsChartLineVisibility(next, { hasLiquidationLineSwitch: false }),
      ).toEqual({ showChartLines: value, showLiquidationLine: value });
      // The layout with the switch keeps what was set there.
      expect(
        getPerpsChartLineVisibility(next, { hasLiquidationLineSwitch: true }),
      ).toEqual({
        showChartLines: value,
        showLiquidationLine: showLiquidationLine ?? value,
      });
    },
  );

  it.each([
    [true, true, ['liquidation', 'position', 'order', 'tp', 'sl']],
    [true, false, ['position', 'order', 'tp', 'sl']],
    [false, true, ['liquidation']],
    [false, false, []],
  ])(
    'filters lines with positions and orders %s, liquidation %s',
    (showChartLines, showLiquidationLine, kinds) => {
      expect(
        filterPerpsChartLines(LINES, {
          showChartLines,
          showLiquidationLine,
        }).map((item) => item.kind),
      ).toEqual(kinds);
    },
  );
});
