import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  TRADING_VIEW_NATIVE_CHART_SETTINGS_SCHEMA_VERSION,
  TRADING_VIEW_NATIVE_THEME_COLORS,
  createTradingViewNativeChartSettings,
} from '@onekeyhq/shared/types/tradingViewNative';

import { createTradingViewChartSettingsValue } from '../TradingViewChartControls/chartSettings';

import {
  getTradingViewChartSettingsValue,
  getTradingViewNativeChartSettings,
  normalizeTradingViewNativeChartSettings,
} from './chartSettingsAdapter';

// Runs `test` as in the iOS and Android apps, or as elsewhere.
function onPlatform(isNative: boolean, test: () => void) {
  const platform = jest.replaceProperty(platformEnv, 'isNative', isNative);
  try {
    test();
  } finally {
    platform.restore();
  }
}

describe('TradingViewNative chart settings adapter', () => {
  it.each([true, false])(
    'keeps the panel defaults aligned with the persisted defaults (apps: %s)',
    (isNative) =>
      onPlatform(isNative, () => {
        expect(
          getTradingViewChartSettingsValue(
            createTradingViewNativeChartSettings(),
          ),
        ).toEqual(createTradingViewChartSettingsValue());
        expect(
          createTradingViewNativeChartSettings().options.navigationButtons,
        ).toBe(false);
      }),
  );

  it.each([true, false])(
    'shows the crosshair on tap by default only in the apps (apps: %s)',
    (isNative) =>
      onPlatform(isNative, () => {
        expect(
          createTradingViewNativeChartSettings().options.clickInteraction,
        ).toBe(isNative);
        expect(
          createTradingViewChartSettingsValue().options.clickInteraction,
        ).toBe(isNative);
      }),
  );

  it.each([true, false])(
    'gives settings saved by schema version 6 the tap-to-show default (apps: %s)',
    (isNative) =>
      onPlatform(isNative, () => {
        const previousSettings = createTradingViewNativeChartSettings();

        // The app saved the default of that schema, off, at first launch.
        const migrated = normalizeTradingViewNativeChartSettings({
          ...previousSettings,
          schemaVersion: 6,
          options: { ...previousSettings.options, clickInteraction: false },
        });

        expect(migrated.schemaVersion).toBe(
          TRADING_VIEW_NATIVE_CHART_SETTINGS_SCHEMA_VERSION,
        );
        expect(migrated.options.clickInteraction).toBe(isNative);
      }),
  );

  it.each([false, true])(
    'preserves the tap-to-show preference saved since: %s',
    (clickInteraction) => {
      const currentSettings = createTradingViewNativeChartSettings();

      expect(
        normalizeTradingViewNativeChartSettings({
          ...currentSettings,
          options: { ...currentSettings.options, clickInteraction },
        }).options.clickInteraction,
      ).toBe(clickInteraction);
    },
  );

  it('round-trips supported chart settings without the countdown option', () => {
    const currentSettings = createTradingViewNativeChartSettings();
    currentSettings.chartType = 'area';
    currentSettings.options.yAxis = false;
    const value = getTradingViewChartSettingsValue(currentSettings);
    expect(value.chartType).toBe('area');
    const candleSection = value.appearanceSections.find(
      (section) => section.id === 'candles',
    );
    const body = candleSection?.items.find((item) => item.id === 'body');
    if (body) {
      body.enabled = false;
      body.upColor = '#112233';
    }
    value.options.yAxis = true;
    value.chartType = 'line';
    value.options.countdown = false;
    value.options.latestPrice = false;
    value.options.previousClose = true;
    value.options.navigationButtons = true;
    value.latestPriceLine.upColor = '#123456';
    value.latestPriceLine.downColor = '#654321';
    value.background.style = 'gradient';
    value.background.colors = ['#010203', '#040506'];

    const nextSettings = getTradingViewNativeChartSettings({
      currentSettings,
      value,
    });

    expect(nextSettings.chartType).toBe('line');
    expect(nextSettings.options.yAxis).toBe(true);
    expect(nextSettings.options).not.toHaveProperty('countdown');
    expect(nextSettings.options.latestPrice).toBe(false);
    expect(nextSettings.options.previousClose).toBe(true);
    expect(nextSettings.options.navigationButtons).toBe(true);
    expect(nextSettings.latestPriceLine).toEqual({
      ...currentSettings.latestPriceLine,
      upColor: '#123456',
      downColor: '#654321',
    });
    expect(nextSettings.candles.body).toEqual({
      enabled: false,
      upColor: '#112233',
      downColor: TRADING_VIEW_NATIVE_THEME_COLORS.negative,
    });
    expect(nextSettings.background).toEqual({
      style: 'gradient',
      colors: ['#010203', '#040506'],
    });
  });

  it('migrates the previous copied defaults to OneKey theme colors', () => {
    const legacySettings = createTradingViewNativeChartSettings();
    Object.assign(legacySettings, {
      schemaVersion: 1,
      candles: {
        body: { enabled: true, upColor: '#219D46', downColor: '#C33759' },
        border: { enabled: true, upColor: '#219D46', downColor: '#C33759' },
        wick: { enabled: true, upColor: '#219D46', downColor: '#C33759' },
      },
      background: { style: 'solid', colors: ['#000000', '#171717'] },
      grid: {
        style: 'both',
        horizontalColor: '#171717',
        verticalColor: '#171717',
      },
      crossLine: { color: '#BFC3CF', style: 'dashed' },
      latestPriceLine: {
        upColor: '#219D46',
        downColor: '#C33759',
        style: 'dashed',
      },
    });

    const migrated = normalizeTradingViewNativeChartSettings(legacySettings);

    expect(migrated).toEqual(createTradingViewNativeChartSettings());
  });

  it('does not repeat the theme migration for schema version 2 settings', () => {
    const previousSettings = createTradingViewNativeChartSettings();
    Object.assign(previousSettings, {
      schemaVersion: 2,
      background: { style: 'solid', colors: ['#000000', '#171717'] },
      grid: {
        style: 'both',
        horizontalColor: '#171717',
        verticalColor: '#171717',
      },
    });

    const migrated = normalizeTradingViewNativeChartSettings(previousSettings);

    expect(migrated.schemaVersion).toBe(
      TRADING_VIEW_NATIVE_CHART_SETTINGS_SCHEMA_VERSION,
    );
    expect(migrated.background.colors).toEqual(['#000000', '#171717']);
    expect(migrated.grid.horizontalColor).toBe('#171717');
    expect(migrated.grid.verticalColor).toBe('#171717');
  });

  it('keeps the previous-close line hidden when migrating schema version 3 settings', () => {
    const previousSettings = createTradingViewNativeChartSettings();
    const { previousClose: _previousClose, ...legacyOptions } =
      previousSettings.options;

    const migrated = normalizeTradingViewNativeChartSettings({
      ...previousSettings,
      schemaVersion: 3,
      options: legacyOptions,
    });

    expect(migrated.schemaVersion).toBe(
      TRADING_VIEW_NATIVE_CHART_SETTINGS_SCHEMA_VERSION,
    );
    expect(migrated.options.previousClose).toBe(false);
  });

  it('keeps navigation buttons hidden when migrating schema version 4 settings', () => {
    const previousSettings = createTradingViewNativeChartSettings();
    const { navigationButtons: _navigationButtons, ...legacyOptions } =
      previousSettings.options;

    const migrated = normalizeTradingViewNativeChartSettings({
      ...previousSettings,
      schemaVersion: 4,
      options: legacyOptions,
    });

    expect(migrated.schemaVersion).toBe(
      TRADING_VIEW_NATIVE_CHART_SETTINGS_SCHEMA_VERSION,
    );
    expect(migrated.options.navigationButtons).toBe(false);
  });

  it('resets navigation buttons saved by schema version 5 to hidden', () => {
    const previousSettings = createTradingViewNativeChartSettings();

    const migrated = normalizeTradingViewNativeChartSettings({
      ...previousSettings,
      schemaVersion: 5,
      options: { ...previousSettings.options, navigationButtons: true },
    });

    expect(migrated.schemaVersion).toBe(
      TRADING_VIEW_NATIVE_CHART_SETTINGS_SCHEMA_VERSION,
    );
    expect(migrated.options.navigationButtons).toBe(false);
  });

  it.each([false, true])(
    'preserves the saved navigation buttons preference: %s',
    (navigationButtons) => {
      const settings = createTradingViewNativeChartSettings();
      settings.options.navigationButtons = navigationButtons;

      expect(
        normalizeTradingViewNativeChartSettings(settings).options
          .navigationButtons,
      ).toBe(navigationButtons);
    },
  );

  it('sanitizes malformed nested values in the current persisted schema', () => {
    const fallback = createTradingViewNativeChartSettings();
    const normalized = normalizeTradingViewNativeChartSettings({
      schemaVersion: fallback.schemaVersion,
      chartType: 'unsupported',
      candles: null,
      options: {
        yAxis: false,
      },
      latestPriceLine: {
        upColor: '#123456',
        downColor: 'not-a-color',
        style: 'dotted',
      },
      background: {
        colors: null,
        style: 'pattern',
      },
      grid: null,
      crossLine: {
        color: 42,
        style: 'solid',
      },
      colorMode: 'unknown',
      priceColorMode: 'redUpGreenDown',
    });

    expect(normalized).toEqual({
      ...fallback,
      options: {
        ...fallback.options,
        yAxis: false,
      },
      latestPriceLine: {
        ...fallback.latestPriceLine,
        upColor: '#123456',
      },
      crossLine: {
        ...fallback.crossLine,
        style: 'solid',
      },
      priceColorMode: 'redUpGreenDown',
    });
  });

  it.each([
    ['settings saved before the option existed', undefined, 'window'],
    ['an unknown style', 'sidebar', 'window'],
    ['the top style', 'top', 'top'],
    ['no data panel', 'none', 'none'],
  ])('reads the data panel style of %s', (_name, dataPanel, expected) => {
    const { dataPanel: _default, ...saved } =
      createTradingViewNativeChartSettings();

    expect(
      normalizeTradingViewNativeChartSettings({
        ...saved,
        ...(dataPanel === undefined ? {} : { dataPanel }),
      }).dataPanel,
    ).toBe(expected);
  });

  it('carries the data panel style to the settings form and back', () => {
    const currentSettings = {
      ...createTradingViewNativeChartSettings(),
      dataPanel: 'top' as const,
    };
    const value = getTradingViewChartSettingsValue(currentSettings);

    expect(value.dataPanel).toBe('top');
    expect(
      getTradingViewNativeChartSettings({
        currentSettings,
        value: { ...value, dataPanel: 'none' },
      }).dataPanel,
    ).toBe('none');
  });

  it.each([true, false])(
    'keeps vibration off by default (apps: %s)',
    (isNative) =>
      onPlatform(isNative, () => {
        expect(createTradingViewNativeChartSettings().options.vibration).toBe(
          false,
        );
        expect(createTradingViewChartSettingsValue().options.vibration).toBe(
          false,
        );
      }),
  );

  it.each([
    ['settings saved before the option existed', undefined, false],
    ['a value that is not a boolean', 'on', false],
    ['vibration on', true, true],
    ['vibration off', false, false],
  ])('reads the vibration of %s', (_name, vibration, expected) => {
    const settings = createTradingViewNativeChartSettings();
    const { vibration: _default, ...savedOptions } = settings.options;

    expect(
      normalizeTradingViewNativeChartSettings({
        ...settings,
        options: {
          ...savedOptions,
          ...(vibration === undefined ? {} : { vibration }),
        },
      }).options.vibration,
    ).toBe(expected);
  });

  it('carries vibration to the settings form and back', () => {
    const currentSettings = createTradingViewNativeChartSettings();
    currentSettings.options.vibration = true;
    const value = getTradingViewChartSettingsValue(currentSettings);

    expect(value.options.vibration).toBe(true);
    expect(
      getTradingViewNativeChartSettings({
        currentSettings,
        value: {
          ...value,
          options: { ...value.options, vibration: false },
        },
      }).options.vibration,
    ).toBe(false);
  });

  it('falls back safely when the persisted root is invalid', () => {
    expect(normalizeTradingViewNativeChartSettings(null)).toEqual(
      createTradingViewNativeChartSettings(),
    );
  });
});
