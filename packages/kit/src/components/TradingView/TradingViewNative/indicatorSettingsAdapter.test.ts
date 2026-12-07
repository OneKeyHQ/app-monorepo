// cspell:ignore macd VWAP vwap
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  type ITradingViewNativeIndicatorSettings,
  TRADING_VIEW_NATIVE_INDICATOR_SETTINGS_SCHEMA_VERSION,
  TRADING_VIEW_NATIVE_THEME_COLORS,
  createTradingViewNativeIndicatorSettings,
} from '@onekeyhq/shared/types/tradingViewNative';

import { addTradingViewIndicatorInstance } from '../TradingViewChartControls/chartSettings/TradingViewIndicatorInstances';
import {
  toggleTradingViewSettingsMockLine,
  updateTradingViewSettingsMockIndicatorOpacity,
  updateTradingViewSettingsMockIndicatorOpacityColor,
  updateTradingViewSettingsMockIndicatorParameter,
  updateTradingViewSettingsMockLineColor,
  updateTradingViewSettingsMockLineStyle,
} from '../TradingViewChartControls/chartSettings/TradingViewSettingsMockState';

import {
  createTradingViewNativeIndicatorSettingsValue,
  getTradingViewNativeActiveMainIndicators,
  getTradingViewNativeIndicatorSettings,
  getTradingViewNativeIndicatorSettingsValue,
  getTradingViewNativeMainIndicatorSettings,
  getTradingViewNativeSubIndicatorInstances,
  getTradingViewNativeSubIndicatorPaneCounts,
  getTradingViewNativeSubIndicatorPaneLabels,
  normalizeTradingViewNativeIndicatorSettings,
  reconcileTradingViewNativeIndicatorActiveState,
  updateTradingViewNativeIndicatorActiveState,
} from './indicatorSettingsAdapter';
import {
  TRADING_VIEW_NATIVE_ALL_INDICATORS,
  TRADING_VIEW_NATIVE_INDICATORS,
  TRADING_VIEW_NATIVE_SUB_INDICATORS,
} from './utils/chartIndicators';
import { TRADING_VIEW_NATIVE_REFERENCE_CANDLES } from './utils/chartIndicators/referenceCandles.fixture';
import { buildTradingViewNativeIndicatorSeries } from './utils/chartIndicators/series';
import {
  buildTradingViewNativeSubIndicatorRenderPanes,
  calculateTradingViewNativeSubIndicatorsWithCache,
  createTradingViewNativeSubIndicatorCalculationCache,
  getTradingViewNativeSubIndicatorDefinition,
  resolveTradingViewNativeSubIndicatorInstance,
} from './utils/subIndicatorRender';

describe('indicatorSettingsAdapter', () => {
  it('builds settings only for indicators supported by the native renderer', () => {
    const value = getTradingViewNativeIndicatorSettingsValue(
      createTradingViewNativeIndicatorSettings(),
    );

    expect(value.indicators.map((indicator) => indicator.id)).toEqual([
      ...TRADING_VIEW_NATIVE_INDICATORS,
      ...TRADING_VIEW_NATIVE_SUB_INDICATORS,
    ]);
    expect(value.indicators).toHaveLength(
      TRADING_VIEW_NATIVE_ALL_INDICATORS.length,
    );
    expect(value.indicators.every((indicator) => !indicator.active)).toBe(true);
    expect(
      value.indicators.some(
        (indicator) =>
          indicator.scope === 'main' && indicator.label === 'VOLUME',
      ),
    ).toBe(false);
    expect(
      value.indicators.find((indicator) => indicator.id === 'VOL'),
    ).toMatchObject({
      name: 'Volume',
      title: 'VOL (Volume)',
    });
    expect(
      value.indicators.find((indicator) => indicator.id === 'VOL')?.groupLabel,
    ).toBeUndefined();
    expect(
      value.indicators.find((indicator) => indicator.id === 'SAR'),
    ).toMatchObject({
      opacityColors: {
        downColor: TRADING_VIEW_NATIVE_THEME_COLORS.negative,
        upColor: TRADING_VIEW_NATIVE_THEME_COLORS.positive,
      },
      showOpacity: true,
    });
    expect(
      value.indicators
        .find((indicator) => indicator.id === 'SAR')
        ?.lines.find((line) => line.id === 'sar')?.showColor,
    ).toBe(false);
    expect(
      value.indicators
        .find((indicator) => indicator.id === 'BOLL')
        ?.lines.find((line) => line.id === 'background'),
    ).toMatchObject({
      color: TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
      enabled: true,
      showStyle: false,
    });
    expect(
      value.indicators
        .find((indicator) => indicator.id === 'BOLL')
        ?.lines.filter((line) => ['middle', 'upper', 'lower'].includes(line.id))
        .map((line) => line.color),
    ).toEqual([
      TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
      TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
      TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
    ]);
  });

  it('uses the native catalog and defaults for Reset', () => {
    const value = createTradingViewNativeIndicatorSettingsValue();

    expect(value.indicators.map((indicator) => indicator.id)).toEqual([
      ...TRADING_VIEW_NATIVE_INDICATORS,
      ...TRADING_VIEW_NATIVE_SUB_INDICATORS,
    ]);
    expect(value.indicators.every((indicator) => !indicator.active)).toBe(true);
  });

  it('limits only new activations when settings already exceed the cap', () => {
    const activeSubIndicatorIds = new Set<string>([
      'VOL',
      'MACD',
      'RSI',
      'StochRSI',
      'OBV',
    ]);
    const value = createTradingViewNativeIndicatorSettingsValue();
    value.indicators.forEach((indicator) => {
      if (activeSubIndicatorIds.has(indicator.id)) {
        indicator.active = true;
      }
    });
    const settings = getTradingViewNativeIndicatorSettings(value);

    const blockedSettings = updateTradingViewNativeIndicatorActiveState({
      active: true,
      indicator: 'MFI',
      maxSelectableSubIndicatorCount: 4,
      settings,
    });
    const reducedSettings = updateTradingViewNativeIndicatorActiveState({
      active: false,
      indicator: 'OBV',
      maxSelectableSubIndicatorCount: 4,
      settings: blockedSettings,
    });

    expect(
      blockedSettings.subIndicators
        .filter((indicator) => indicator.active)
        .map((indicator) => indicator.id),
    ).toEqual([...activeSubIndicatorIds]);
    expect(
      reducedSettings.subIndicators
        .filter((indicator) => indicator.active)
        .map((indicator) => indicator.id),
    ).toEqual(['VOL', 'MACD', 'RSI', 'StochRSI']);
  });

  it('reconciles a selection above the cap without trimming it', () => {
    const value = createTradingViewNativeIndicatorSettingsValue();
    const initialActiveIndicatorIds = new Set([
      'MA',
      'VOL',
      'MACD',
      'RSI',
      'StochRSI',
      'OBV',
    ]);
    value.indicators.forEach((indicator) => {
      if (initialActiveIndicatorIds.has(indicator.id)) {
        indicator.active = true;
      }
    });
    const settings = getTradingViewNativeIndicatorSettings(value);

    const reconciledSettings = reconcileTradingViewNativeIndicatorActiveState({
      activeIndicatorValues: new Set([
        'MA',
        'VOL',
        'RSI',
        'StochRSI',
        'OBV',
        'MFI',
      ]),
      replaceMainIndicators: false,
      replaceSubIndicators: true,
      settings,
    });

    expect(
      reconciledSettings.mainIndicators
        .filter((indicator) => indicator.active)
        .map((indicator) => indicator.id),
    ).toEqual(['MA']);
    expect(
      reconciledSettings.subIndicators
        .filter((indicator) => indicator.active)
        .map((indicator) => indicator.id),
    ).toEqual(['VOL', 'RSI', 'StochRSI', 'OBV', 'MFI']);
    expect(
      settings.subIndicators.filter((indicator) => indicator.active),
    ).toHaveLength(5);

    const mainOnlySettings = reconcileTradingViewNativeIndicatorActiveState({
      activeIndicatorValues: new Set(['EMA', 'VOL', 'MACD', 'RSI', 'StochRSI']),
      replaceMainIndicators: true,
      replaceSubIndicators: false,
      settings,
    });
    expect(
      mainOnlySettings.mainIndicators
        .filter((indicator) => indicator.active)
        .map((indicator) => indicator.id),
    ).toEqual(['EMA']);
    expect(
      mainOnlySettings.subIndicators
        .filter((indicator) => indicator.active)
        .map((indicator) => indicator.id),
    ).toEqual(['VOL', 'MACD', 'RSI', 'StochRSI', 'OBV']);
  });

  it('does not expose an ineffective single-color control for palette plots', () => {
    const value = createTradingViewNativeIndicatorSettingsValue();
    const volumePlot = value.indicators
      .find((indicator) => indicator.id === 'VOL')
      ?.lines.find((line) => line.id === 'plot:volume');
    const macdHistogram = value.indicators
      .find((indicator) => indicator.id === 'MACD')
      ?.lines.find((line) => line.id === 'plot:histogram');

    expect(volumePlot?.showColor).toBe(false);
    expect(macdHistogram?.showColor).toBe(false);
  });

  it('migrates the legacy single-array persisted shape', () => {
    const value = createTradingViewNativeIndicatorSettingsValue();
    const ma = value.indicators.find((indicator) => indicator.id === 'MA');
    const rsi = value.indicators.find((indicator) => indicator.id === 'RSI');
    expect(ma).toBeDefined();
    expect(rsi).toBeDefined();
    if (!ma || !rsi) {
      return;
    }
    ma.active = true;
    rsi.active = true;
    const currentSettings = getTradingViewNativeIndicatorSettings(value);

    const normalized = normalizeTradingViewNativeIndicatorSettings({
      indicators: [
        ...currentSettings.mainIndicators,
        ...currentSettings.subIndicators,
      ],
      schemaVersion: 1,
    });

    expect(
      normalized.mainIndicators.find((item) => item.id === 'MA')?.active,
    ).toBe(true);
    expect(
      normalized.subIndicators.find((item) => item.id === 'RSI')?.active,
    ).toBe(true);
  });

  it('falls back safely when persisted indicator branches are malformed', () => {
    expect(
      normalizeTradingViewNativeIndicatorSettings({
        mainIndicators: [{ active: true, id: 'MA' }],
        schemaVersion: 1,
        subIndicators: null,
      }),
    ).toEqual(createTradingViewNativeIndicatorSettings());
  });

  it('sanitizes malformed persisted line styles and colors', () => {
    const settings = {
      schemaVersion: 1,
      mainIndicators: [
        {
          active: true,
          id: 'MA',
          lines: {
            'line:0': {
              color: 'not-a-color',
              enabled: true,
              period: 5,
              style: 'zigzag',
            },
          },
          opacityColors: { downColor: null, upColor: false },
          parameters: {},
          transparency: 0,
        },
      ],
      subIndicators: [],
    } as unknown as ITradingViewNativeIndicatorSettings;

    const ma = getTradingViewNativeIndicatorSettingsValue(
      settings,
    ).indicators.find((indicator) => indicator.id === 'MA');

    expect(ma?.lines[0]).toMatchObject({
      color: TRADING_VIEW_NATIVE_THEME_COLORS.brand,
      style: 'solid',
    });
    expect(ma?.opacityColors).toEqual({
      downColor: TRADING_VIEW_NATIVE_THEME_COLORS.negative,
      upColor: TRADING_VIEW_NATIVE_THEME_COLORS.positive,
    });
  });

  it('sanitizes malformed nested values in the current persisted schema', () => {
    const normalized = normalizeTradingViewNativeIndicatorSettings({
      schemaVersion: TRADING_VIEW_NATIVE_INDICATOR_SETTINGS_SCHEMA_VERSION,
      mainIndicators: [
        {
          active: true,
          id: 'MA',
          lines: {
            'line:0': null,
            'line:1': {
              color: TRADING_VIEW_NATIVE_THEME_COLORS.indicatorPrimary,
              enabled: true,
              period: 0,
              style: 'solid',
            },
          },
          opacityColors: { downColor: null, upColor: false },
          parameters: { period: Number.NaN },
          transparency: 500,
        },
      ],
      subIndicators: [],
    });
    const ma = getTradingViewNativeIndicatorSettingsValue(
      normalized,
    ).indicators.find((indicator) => indicator.id === 'MA');

    expect(normalized.mainIndicators[0]).toMatchObject({
      lines: {
        'line:1': {
          period: 0,
        },
      },
      parameters: {},
      transparency: 100,
    });
    expect(normalized.mainIndicators[0]?.lines['line:0']).toBeUndefined();
    expect(normalized.mainIndicators[0]?.opacityColors).toBeUndefined();
    expect(ma?.lines[0]).toMatchObject({
      color: TRADING_VIEW_NATIVE_THEME_COLORS.brand,
      period: 5,
    });
    expect(ma?.lines[1]?.period).toBe(1);
    expect(ma?.opacityColors).toEqual({
      downColor: TRADING_VIEW_NATIVE_THEME_COLORS.negative,
      upColor: TRADING_VIEW_NATIVE_THEME_COLORS.positive,
    });
  });

  it('migrates previous indicator defaults to OneKey theme colors', () => {
    const settings = normalizeTradingViewNativeIndicatorSettings({
      schemaVersion: 1,
      mainIndicators: [
        {
          active: true,
          id: 'MA',
          lines: {
            'line:0': {
              color: '#FF9D22',
              enabled: true,
              period: 5,
              style: 'solid',
            },
          },
          opacityColors: { downColor: '#C33759', upColor: '#219D46' },
          parameters: {},
          transparency: 0,
        },
      ],
      subIndicators: [],
    });

    expect(settings.mainIndicators[0]?.lines['line:0']?.color).toBe(
      TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary,
    );
    expect(settings.mainIndicators[0]?.opacityColors).toEqual({
      downColor: TRADING_VIEW_NATIVE_THEME_COLORS.negative,
      upColor: TRADING_VIEW_NATIVE_THEME_COLORS.positive,
    });
  });

  it('round-trips main and sub indicator settings into renderer configs', () => {
    const value = getTradingViewNativeIndicatorSettingsValue(
      createTradingViewNativeIndicatorSettings(),
    );
    const ma = value.indicators.find((indicator) => indicator.id === 'MA');
    const macd = value.indicators.find((indicator) => indicator.id === 'MACD');
    const volume = value.indicators.find((indicator) => indicator.id === 'VOL');
    expect(ma).toBeDefined();
    expect(macd).toBeDefined();
    expect(volume).toBeDefined();
    if (!ma || !macd || !volume) {
      return;
    }

    ma.active = true;
    const firstMaLine = ma.lines[0];
    expect(firstMaLine).toBeDefined();
    if (firstMaLine) {
      firstMaLine.period = 7;
      firstMaLine.color = '#123456';
      firstMaLine.style = 'bold';
    }
    macd.active = true;
    const fastPeriod = macd.parameters?.find(
      (parameter) => parameter.id === 'fastPeriod',
    );
    const macdLine = macd.lines.find((line) => line.id === 'plot:macd');
    expect(fastPeriod).toBeDefined();
    expect(macdLine).toBeDefined();
    if (fastPeriod) {
      fastPeriod.value = 8;
    }
    if (macdLine) {
      macdLine.color = '#ABCDEF';
      macdLine.style = 'extraBold';
    }
    volume.active = true;
    volume.opacity = 65;
    volume.opacityColors = {
      downColor: '#FF0000',
      upColor: '#00FF00',
    };

    const settings = getTradingViewNativeIndicatorSettings(value);
    const mainSettings = getTradingViewNativeMainIndicatorSettings(settings);
    const subInstances = getTradingViewNativeSubIndicatorInstances(settings);
    const macdInstance = subInstances.find(
      (instance) => instance.indicator === 'MACD',
    );
    const volumeInstance = subInstances.find(
      (instance) => instance.indicator === 'VOL',
    );

    expect(getTradingViewNativeActiveMainIndicators(settings)).toEqual(
      new Set(['MA']),
    );
    expect(mainSettings.MA?.lines['line:0']).toMatchObject({
      color: '#123456',
      period: 7,
      style: 'bold',
    });
    expect(macdInstance?.settings?.inputs?.fastPeriod).toBe(8);
    expect(macdInstance?.settings?.plots?.macd).toMatchObject({
      color: '#ABCDEF',
      lineWidth: 4,
      visible: true,
    });
    expect(volumeInstance?.settings?.palettes?.volume).toEqual([
      '#FF0000',
      '#00FF00',
    ]);
    expect(volumeInstance?.settings?.plots?.volume?.transparency).toBe(65);

    const restoredValue = getTradingViewNativeIndicatorSettingsValue(settings);
    expect(
      restoredValue.indicators.find((indicator) => indicator.id === 'MA')
        ?.lines[0],
    ).toMatchObject({ color: '#123456', period: 7, style: 'bold' });
  });

  it('preserves negative sub-indicator band values through editing and rendering', () => {
    const value = createTradingViewNativeIndicatorSettingsValue();
    const nextValue = updateTradingViewSettingsMockIndicatorParameter(
      value,
      'WR',
      'band:upper',
      -30,
    );
    const wr = nextValue.indicators.find((indicator) => indicator.id === 'WR');
    if (wr) {
      wr.active = true;
    }
    const settings = getTradingViewNativeIndicatorSettings(nextValue);
    const restored = getTradingViewNativeIndicatorSettingsValue(settings);
    const instance = getTradingViewNativeSubIndicatorInstances(settings).find(
      (candidate) => candidate.indicator === 'WR',
    );

    expect(
      wr?.parameters?.find((parameter) => parameter.id === 'band:upper'),
    ).toMatchObject({ min: Number.NEGATIVE_INFINITY, value: -30 });
    expect(
      restored.indicators
        .find((indicator) => indicator.id === 'WR')
        ?.parameters?.find((parameter) => parameter.id === 'band:upper')?.value,
    ).toBe(-30);
    expect(instance?.settings?.bands?.upper?.value).toBe(-30);
  });

  it.each(['MA', 'EMA', 'BOLL'] as const)(
    'preserves %s line patterns and widths from settings through rendering',
    (id) => {
      const value = createTradingViewNativeIndicatorSettingsValue();
      const indicator = value.indicators.find((item) => item.id === id);
      expect(indicator).toBeDefined();
      if (!indicator) {
        return;
      }
      indicator.active = true;
      const lines = indicator.lines.filter((line) => line.showStyle);
      expect(lines).toHaveLength(3);
      for (const line of lines) {
        expect(line.showSecondaryStyle).toBe(true);
        line.secondaryStyle = 'dashed';
        line.style = 'bold';
      }
      const settings = getTradingViewNativeIndicatorSettings(value);
      const restored = getTradingViewNativeIndicatorSettingsValue(
        settings,
      ).indicators.find((item) => item.id === id);
      for (const line of lines) {
        expect(
          restored?.lines.find((item) => item.id === line.id),
        ).toMatchObject({
          id: line.id,
          secondaryStyle: 'dashed',
          style: 'bold',
          showSecondaryStyle: true,
        });
      }
      const series = buildTradingViewNativeIndicatorSeries({
        activeIndicatorValues:
          getTradingViewNativeActiveMainIndicators(settings),
        indicatorSettings: getTradingViewNativeMainIndicatorSettings(settings),
        points: Array.from({ length: 25 }, (_, index) => ({
          c: index + 2,
          h: index + 3,
          l: index,
          o: index + 1,
          t: 1_700_000_000 + index * 3600,
          v: 10,
        })),
      });
      expect(series).toHaveLength(3);
      for (const item of series) {
        expect(item.style).toMatchObject({ lineStyle: 'dashed', lineWidth: 3 });
      }
    },
  );

  it('lets sub-indicator plot patterns change without changing line width', () => {
    const value = createTradingViewNativeIndicatorSettingsValue();
    const obv = value.indicators.find((indicator) => indicator.id === 'OBV');
    const plot = obv?.lines.find((line) => line.id === 'plot:obv');
    expect(plot).toMatchObject({ showStyle: true, showSecondaryStyle: true });
    if (!obv || !plot) {
      return;
    }
    obv.active = true;
    plot.style = 'bold';
    plot.secondaryStyle = 'dashed';

    const settings = getTradingViewNativeIndicatorSettings(value);
    const instance = getTradingViewNativeSubIndicatorInstances(settings).find(
      (candidate) => candidate.indicator === 'OBV',
    );
    expect(instance?.settings?.plots?.obv).toMatchObject({
      lineStyle: 'dashed',
      lineWidth: 3,
    });
    expect(
      getTradingViewNativeIndicatorSettingsValue(settings)
        .indicators.find((indicator) => indicator.id === 'OBV')
        ?.lines.find((line) => line.id === 'plot:obv'),
    ).toMatchObject({ secondaryStyle: 'dashed', style: 'bold' });
  });

  it('keeps sub-indicator band width and line pattern independent', () => {
    for (const secondaryStyle of ['solid', 'dashed'] as const) {
      const value = createTradingViewNativeIndicatorSettingsValue();
      const rsi = value.indicators.find((indicator) => indicator.id === 'RSI');
      const upperBand = rsi?.lines.find((line) => line.id === 'band:upper');
      expect(upperBand).toMatchObject({
        secondaryStyle: 'dashed',
        showSecondaryStyle: true,
        style: 'solid',
      });
      if (!rsi || !upperBand) {
        return;
      }
      rsi.active = true;
      upperBand.style = 'bold';
      upperBand.secondaryStyle = secondaryStyle;

      const settings = getTradingViewNativeIndicatorSettings(value);
      const instance = getTradingViewNativeSubIndicatorInstances(settings).find(
        (candidate) => candidate.indicator === 'RSI',
      );

      expect(instance?.settings?.bands?.upper).toMatchObject({
        lineStyle: secondaryStyle,
        lineWidth: 3,
      });
      expect(
        getTradingViewNativeIndicatorSettingsValue(settings)
          .indicators.find((indicator) => indicator.id === 'RSI')
          ?.lines.find((line) => line.id === 'band:upper'),
      ).toMatchObject({ secondaryStyle, style: 'bold' });
    }
  });

  it('keeps configured values when quick controls toggle an indicator', () => {
    const value = getTradingViewNativeIndicatorSettingsValue(
      createTradingViewNativeIndicatorSettings(),
    );
    const boll = value.indicators.find((indicator) => indicator.id === 'BOLL');
    expect(boll).toBeDefined();
    if (!boll) {
      return;
    }
    const period = boll.parameters?.find(
      (parameter) => parameter.id === 'period',
    );
    expect(period).toBeDefined();
    if (period) {
      period.value = 30;
    }
    const settings = getTradingViewNativeIndicatorSettings(value);

    const activeSettings = updateTradingViewNativeIndicatorActiveState({
      active: true,
      indicator: 'BOLL',
      settings,
    });
    const inactiveSettings = updateTradingViewNativeIndicatorActiveState({
      active: false,
      indicator: 'BOLL',
      settings: activeSettings,
    });
    const restoredBoll = getTradingViewNativeIndicatorSettingsValue(
      inactiveSettings,
    ).indicators.find((indicator) => indicator.id === 'BOLL');

    expect(restoredBoll?.active).toBe(false);
    expect(
      restoredBoll?.parameters?.find((parameter) => parameter.id === 'period')
        ?.value,
    ).toBe(30);
  });

  it('exposes parameters and lines for the added main indicators', () => {
    const value = createTradingViewNativeIndicatorSettingsValue();
    const find = (id: string) =>
      value.indicators.find((indicator) => indicator.id === id);
    const getParameters = (id: string) =>
      (find(id)?.parameters ?? []).map((parameter) => [
        parameter.id,
        parameter.value,
      ]);
    const getLineIds = (id: string) => find(id)?.lines.map((line) => line.id);

    expect(find('WMA')).toMatchObject({
      scope: 'main',
      title: 'WMA (Weighted Moving Average)',
    });
    expect(find('WMA')?.lines.map((line) => [line.label, line.period])).toEqual(
      [
        ['WMA1', 5],
        ['WMA2', 10],
        ['WMA3', 20],
      ],
    );
    expect(getLineIds('VWMA')).toEqual(['line:0', 'line:1', 'line:2']);
    expect(getParameters('SUPERTREND')).toEqual([
      ['atrPeriod', 14],
      ['multiplier', 3],
    ]);
    expect(getLineIds('SUPERTREND')).toEqual(['up', 'down']);
    expect(getParameters('ENV')).toEqual([
      ['bandwidth', 8],
      ['multiplier', 3],
      ['lookback', 100],
    ]);
    expect(getLineIds('ENV')).toEqual(['upper', 'lower', 'background']);
    expect(getParameters('VWAP')).toEqual([['period', 14]]);
    expect(getLineIds('VWAP')).toEqual(['vwap']);
    expect(getParameters('DC')).toEqual([['period', 20]]);
    expect(getLineIds('DC')).toEqual(['basis', 'upper', 'lower', 'background']);
  });

  it('passes edited main indicator parameters through to the renderer', () => {
    const value = createTradingViewNativeIndicatorSettingsValue();
    const vwap = value.indicators.find((indicator) => indicator.id === 'VWAP');
    const envelope = value.indicators.find(
      (indicator) => indicator.id === 'ENV',
    );
    if (!vwap?.parameters?.[0] || !envelope?.parameters?.[2]) {
      throw new OneKeyLocalError('Missing main indicator parameters');
    }
    vwap.active = true;
    vwap.parameters[0].value = 3;
    // The lookback is capped so that the kernel stays cheap to compute.
    envelope.parameters[2].value = 9000;

    const settings = getTradingViewNativeIndicatorSettings(value);
    const mainSettings = getTradingViewNativeMainIndicatorSettings(settings);

    expect(mainSettings.VWAP?.parameters.period).toBe(3);
    expect(mainSettings.ENV?.parameters.lookback).toBe(500);
    expect([...getTradingViewNativeActiveMainIndicators(settings)]).toEqual([
      'VWAP',
    ]);
  });

  it('applies the up and down colors only to the first palette of an indicator', () => {
    const value = createTradingViewNativeIndicatorSettingsValue();
    const squeezeMomentum = value.indicators.find(
      (indicator) => indicator.id === 'SMI',
    );
    if (!squeezeMomentum) {
      throw new OneKeyLocalError('Missing SMI indicator');
    }
    squeezeMomentum.active = true;
    squeezeMomentum.opacityColors = {
      downColor: '#AA0000',
      upColor: '#00AA00',
    };

    const instance = getTradingViewNativeSubIndicatorInstances(
      getTradingViewNativeIndicatorSettings(value),
    ).find(({ indicator }) => indicator === 'SMI');

    // The squeeze palette is still listed so that its theme colors resolve.
    // Down replaces the falling negative color, up the rising positive one.
    expect(instance?.settings?.palettes).toEqual({
      momentum: ['#AA0000', '#00AA00', '$red6', '$green6'],
      squeeze: ['$amber9', '$cyan9', '$neutral9'],
    });
    expect(
      squeezeMomentum.lines.find((line) => line.id === 'plot:squeeze'),
    ).toMatchObject({ showColor: false, showStyle: false });
  });
});

describe('indicatorSettingsAdapter sub-indicator instances', () => {
  const storedMacd = (
    patch: Partial<
      ITradingViewNativeIndicatorSettings['subIndicators'][number]
    > = {},
  ): ITradingViewNativeIndicatorSettings['subIndicators'][number] => ({
    active: true,
    id: 'MACD',
    lines: {},
    parameters: {},
    transparency: 0,
    ...patch,
  });
  const settingsWith = (
    subIndicators: ITradingViewNativeIndicatorSettings['subIndicators'],
  ): ITradingViewNativeIndicatorSettings => ({
    ...createTradingViewNativeIndicatorSettings(),
    subIndicators,
  });
  const twoMacdSettings = settingsWith([
    storedMacd(),
    storedMacd({
      instanceId: 'MACD#2',
      parameters: { fastPeriod: 5, signalPeriod: 5, slowPeriod: 35 },
    }),
  ]);

  it('lists an added instance after its indicator with its own settings', () => {
    const value = getTradingViewNativeIndicatorSettingsValue(twoMacdSettings);
    const subIds = value.indicators
      .filter((indicator) => indicator.scope === 'sub')
      .map((indicator) => indicator.id);

    expect(subIds.slice(0, 4)).toEqual(['VOL', 'MACD', 'MACD#2', 'KDJ']);
    expect(subIds).toHaveLength(TRADING_VIEW_NATIVE_SUB_INDICATORS.length + 1);
    const [macd, secondMacd] = value.indicators.filter(
      (indicator) => indicator.label === 'MACD',
    );
    expect(macd.instanceOf).toBeUndefined();
    expect(secondMacd).toMatchObject({
      active: true,
      id: 'MACD#2',
      instanceOf: 'MACD',
      title: macd.title,
    });
    expect(macd.parameters?.map(({ value: period }) => period)).toEqual([
      12, 26, 9,
    ]);
    expect(secondMacd.parameters?.map(({ value: period }) => period)).toEqual([
      5, 35, 5,
    ]);
  });

  it('gives every instance a pane of its own', () => {
    const instances =
      getTradingViewNativeSubIndicatorInstances(twoMacdSettings);

    expect(
      instances.map(({ id, indicator, settings }) => ({
        id,
        indicator,
        inputs: settings?.inputs,
      })),
    ).toEqual([
      {
        id: 'MACD',
        indicator: 'MACD',
        inputs: { fastPeriod: 12, signalPeriod: 9, slowPeriod: 26 },
      },
      {
        id: 'MACD#2',
        indicator: 'MACD',
        inputs: { fastPeriod: 5, signalPeriod: 5, slowPeriod: 35 },
      },
    ]);
  });

  it('keeps instances through an edit of the settings', () => {
    const value = updateTradingViewSettingsMockIndicatorParameter(
      getTradingViewNativeIndicatorSettingsValue(twoMacdSettings),
      'MACD#2',
      'fastPeriod',
      8,
    );
    const saved = getTradingViewNativeIndicatorSettings(value);
    const macdEntries = saved.subIndicators.filter(({ id }) => id === 'MACD');

    expect(
      macdEntries.map(({ instanceId, parameters }) => ({
        fastPeriod: parameters.fastPeriod,
        instanceId,
      })),
    ).toEqual([
      { fastPeriod: 12, instanceId: undefined },
      { fastPeriod: 8, instanceId: 'MACD#2' },
    ]);
    // The first entry has no instance id at all, as before instances.
    expect(macdEntries[0]).not.toHaveProperty('instanceId');
    expect(
      getTradingViewNativeIndicatorSettingsValue(saved).indicators.map(
        ({ id }) => id,
      ),
    ).toEqual(value.indicators.map(({ id }) => id));
  });

  it('drops stored instances it cannot tell apart from an indicator', () => {
    const normalized = normalizeTradingViewNativeIndicatorSettings({
      schemaVersion: TRADING_VIEW_NATIVE_INDICATOR_SETTINGS_SCHEMA_VERSION,
      mainIndicators: [
        {
          active: true,
          id: 'MA',
          instanceId: 'MA#2',
          lines: {},
          parameters: {},
          transparency: 0,
        },
      ],
      subIndicators: [
        storedMacd(),
        storedMacd({ instanceId: 'MACD#2' }),
        // Reads as the KDJ indicator's own entry.
        storedMacd({ instanceId: 'KDJ' }),
        storedMacd({ instanceId: '' }),
        storedMacd({ instanceId: 'x'.repeat(65) }),
        { ...storedMacd(), instanceId: 2 },
      ],
    });

    expect(normalized.mainIndicators).toEqual([]);
    expect(
      normalized.subIndicators.map(({ instanceId }) => instanceId),
    ).toEqual([undefined, 'MACD#2']);
  });

  it('shows one pane for an instance id stored twice', () => {
    const settings = settingsWith([
      storedMacd(),
      storedMacd({ instanceId: 'MACD#2', parameters: { fastPeriod: 5 } }),
      storedMacd({ instanceId: 'MACD#2', parameters: { fastPeriod: 7 } }),
    ]);

    expect(
      getTradingViewNativeSubIndicatorInstances(settings).map(
        ({ id, settings: instanceSettings }) => [
          id,
          instanceSettings?.inputs?.fastPeriod,
        ],
      ),
    ).toEqual([
      ['MACD', 12],
      ['MACD#2', 5],
    ]);
  });

  it('turns every instance off with its indicator and only its own pane back on', () => {
    const off = updateTradingViewNativeIndicatorActiveState({
      active: false,
      indicator: 'MACD',
      settings: twoMacdSettings,
    });
    expect(getTradingViewNativeSubIndicatorInstances(off)).toEqual([]);
    // The hidden instance keeps its settings for when it is shown again.
    expect(
      off.subIndicators.find(({ instanceId }) => instanceId === 'MACD#2'),
    ).toMatchObject({
      active: false,
      parameters: { fastPeriod: 5, signalPeriod: 5, slowPeriod: 35 },
    });

    const on = updateTradingViewNativeIndicatorActiveState({
      active: true,
      indicator: 'MACD',
      settings: off,
    });
    expect(
      getTradingViewNativeSubIndicatorInstances(on).map(({ id }) => id),
    ).toEqual(['MACD']);
  });

  it('reads an indicator as on while only an added instance is shown', () => {
    const settings = settingsWith([
      storedMacd({ active: false }),
      storedMacd({ instanceId: 'MACD#2' }),
    ]);

    // Already on: turning it on again must not add the indicator's own pane.
    expect(
      updateTradingViewNativeIndicatorActiveState({
        active: true,
        indicator: 'MACD',
        settings,
      }),
    ).toBe(settings);
    expect(
      getTradingViewNativeSubIndicatorInstances(
        updateTradingViewNativeIndicatorActiveState({
          active: false,
          indicator: 'MACD',
          settings,
        }),
      ),
    ).toEqual([]);
  });

  it('reports the panes per indicator only while one has several', () => {
    expect(
      getTradingViewNativeSubIndicatorPaneCounts(
        getTradingViewNativeSubIndicatorInstances(twoMacdSettings),
      ),
    ).toEqual({ MACD: 2 });
    expect(
      getTradingViewNativeSubIndicatorPaneCounts(
        getTradingViewNativeSubIndicatorInstances(settingsWith([storedMacd()])),
      ),
    ).toBeUndefined();
    // A hidden instance takes no pane.
    expect(
      getTradingViewNativeSubIndicatorPaneCounts(
        getTradingViewNativeSubIndicatorInstances(
          settingsWith([
            storedMacd(),
            storedMacd({ active: false, instanceId: 'MACD#2' }),
          ]),
        ),
      ),
    ).toBeUndefined();
  });

  it('names each pane as the indicator settings list it', () => {
    expect(
      getTradingViewNativeSubIndicatorPaneLabels(twoMacdSettings),
    ).toMatchObject({ MACD: 'MACD', 'MACD#2': 'MACD 2', RSI: 'RSI' });
    // The number is the entry's place in the list, whether the entries
    // before it are shown or not, and whatever its instance id.
    expect(
      getTradingViewNativeSubIndicatorPaneLabels(
        settingsWith([
          storedMacd({ active: false }),
          storedMacd({ instanceId: 'MACD#3' }),
        ]),
      ),
    ).toMatchObject({ MACD: 'MACD', 'MACD#3': 'MACD 2' });
  });

  it('counts every pane against the limit on new activations', () => {
    const blocked = updateTradingViewNativeIndicatorActiveState({
      active: true,
      indicator: 'RSI',
      maxSelectableSubIndicatorCount: 2,
      settings: twoMacdSettings,
    });

    expect(
      getTradingViewNativeSubIndicatorInstances(blocked).map(({ id }) => id),
    ).toEqual(['MACD', 'MACD#2']);
  });

  it('keeps the instances of an indicator that stays selected', () => {
    const settings = settingsWith([
      storedMacd({ active: false }),
      storedMacd({ instanceId: 'MACD#2' }),
    ]);
    const reconciled = reconcileTradingViewNativeIndicatorActiveState({
      activeIndicatorValues: new Set(['MACD', 'RSI']),
      replaceMainIndicators: false,
      replaceSubIndicators: true,
      settings,
    });

    expect(
      getTradingViewNativeSubIndicatorInstances(reconciled).map(({ id }) => id),
    ).toEqual(['MACD#2', 'RSI']);
  });

  it('hides every instance of a deselected indicator and shows only the own pane of a selected one', () => {
    const deselected = reconcileTradingViewNativeIndicatorActiveState({
      activeIndicatorValues: new Set(['RSI']),
      replaceMainIndicators: false,
      replaceSubIndicators: true,
      settings: twoMacdSettings,
    });
    expect(
      getTradingViewNativeSubIndicatorInstances(deselected).map(({ id }) => id),
    ).toEqual(['RSI']);

    const selectedAgain = reconcileTradingViewNativeIndicatorActiveState({
      activeIndicatorValues: new Set(['MACD', 'RSI']),
      replaceMainIndicators: false,
      replaceSubIndicators: true,
      settings: deselected,
    });
    expect(
      getTradingViewNativeSubIndicatorInstances(selectedAgain).map(
        ({ id }) => id,
      ),
    ).toEqual(['MACD', 'RSI']);
  });
});

describe('indicatorSettingsAdapter instances of every sub-indicator', () => {
  const buildPanes = (settings: ITradingViewNativeIndicatorSettings) =>
    buildTradingViewNativeSubIndicatorRenderPanes(
      calculateTradingViewNativeSubIndicatorsWithCache({
        cache: createTradingViewNativeSubIndicatorCalculationCache(),
        instances: getTradingViewNativeSubIndicatorInstances(settings).map(
          resolveTradingViewNativeSubIndicatorInstance,
        ),
        points: TRADING_VIEW_NATIVE_REFERENCE_CANDLES,
      }),
    );

  it.each(TRADING_VIEW_NATIVE_SUB_INDICATORS)(
    'keeps every setting of a second %s apart from the first',
    (indicator) => {
      const defaults = createTradingViewNativeIndicatorSettingsValue();
      const shown = {
        ...defaults,
        indicators: defaults.indicators.map((item) =>
          item.id === indicator ? { ...item, active: true } : item,
        ),
      };
      const firstBefore = shown.indicators.find(({ id }) => id === indicator);
      const added = addTradingViewIndicatorInstance({
        defaultState: defaults,
        indicatorId: indicator,
        state: shown,
      });
      if (!added || !firstBefore) {
        throw new OneKeyLocalError(`Expected a second ${indicator}`);
      }
      const { instanceId } = added;
      const template = added.state.indicators.find(
        ({ id }) => id === instanceId,
      );
      if (!template) {
        throw new OneKeyLocalError(`Expected the second ${indicator}`);
      }

      // Change everything the second instance has: each parameter, each
      // line's color, width and visibility, and the opacity with its colors.
      let edited = added.state;
      for (const parameter of template.parameters ?? []) {
        const step = parameter.step ?? 1;
        const raised = parameter.value + step;
        edited = updateTradingViewSettingsMockIndicatorParameter(
          edited,
          instanceId,
          parameter.id,
          parameter.max !== undefined && raised > parameter.max
            ? parameter.value - step
            : raised,
        );
      }
      for (const line of template.lines) {
        edited = updateTradingViewSettingsMockLineColor(
          edited,
          instanceId,
          line.id,
          '#123456',
        );
        edited = updateTradingViewSettingsMockLineStyle(
          edited,
          instanceId,
          line.id,
          line.style === 'bold' ? 'medium' : 'bold',
        );
        edited = toggleTradingViewSettingsMockLine(
          edited,
          instanceId,
          line.id,
          !line.enabled,
        );
      }
      edited = updateTradingViewSettingsMockIndicatorOpacity(
        edited,
        instanceId,
        37,
      );
      edited = updateTradingViewSettingsMockIndicatorOpacityColor(
        edited,
        instanceId,
        'up',
        '#abcdef',
      );
      const secondEdited = edited.indicators.find(
        ({ id }) => id === instanceId,
      );

      // Saved and read back: the first is as it was, the second as edited.
      const saved = getTradingViewNativeIndicatorSettings(edited);
      const reread = getTradingViewNativeIndicatorSettingsValue(saved);
      const first = reread.indicators.find(({ id }) => id === indicator);
      const second = reread.indicators.find(({ id }) => id === instanceId);
      expect(first).toEqual(firstBefore);
      expect(second).toEqual(secondEdited);
      expect(second?.instanceOf).toBe(indicator);
      second?.parameters?.forEach((parameter, index) => {
        expect(parameter.value).not.toBe(first?.parameters?.[index].value);
      });
      second?.lines.forEach((line, index) => {
        expect(line.color).toBe('#123456');
        expect(line.enabled).toBe(!first?.lines[index].enabled);
        expect(line.style).not.toBe(first?.lines[index].style);
      });

      // On the chart: two panes, the first drawn exactly as when it is alone.
      const [paneAlone] = buildPanes(
        getTradingViewNativeIndicatorSettings(shown),
      );
      const panes = buildPanes(saved);
      expect(panes.map((pane) => [pane.indicator, pane.instanceId])).toEqual([
        [indicator, indicator],
        [indicator, instanceId],
      ]);
      expect(panes[0]).toEqual(paneAlone);
      const numericInputs = getTradingViewNativeSubIndicatorDefinition(
        indicator,
      ).inputs.filter(
        (input) => input.type === 'float' || input.type === 'integer',
      );
      numericInputs.forEach((input) => {
        expect(panes[1].inputValues[input.id]).not.toBe(
          panes[0].inputValues[input.id],
        );
      });
      panes[1].series.forEach((series, index) => {
        expect(series.style.visible).toBe(
          !panes[0].series[index].style.visible,
        );
        expect(series.key).not.toBe(panes[0].series[index].key);
      });
    },
  );
});
