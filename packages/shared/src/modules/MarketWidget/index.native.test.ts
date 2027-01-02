import { NativeModules, Platform } from 'react-native';

import platformEnv from '../../platformEnv';
import { travelModeManager } from '../../travelMode';

import marketWidget from './index.native';

jest.mock('react-native', () => ({
  NativeModules: {},
  Platform: { Version: '17.0' },
}));

jest.mock('../../platformEnv', () => ({
  __esModule: true,
  default: { isNativeIOS: true, isNativeBackgroundThread: false },
}));
jest.mock('../../travelMode', () => ({
  travelModeManager: {
    ready: Promise.resolve(),
    isMaskingDataSync: () => false,
    getRuntimeStateSync: () => 'inactive',
  },
}));

describe('market widget editor bridge availability', () => {
  const profile = {
    id: '4bdfeb88-a55d-4a91-bedb-df13acfaea39',
    name: 'Favorites',
    kind: 'list' as const,
    source: 'watchlist' as const,
  };
  const nativeModule = {
    setConfiguration: jest.fn(async () => undefined),
    getEditorState: jest.fn(async () =>
      JSON.stringify({
        profiles: [profile],
        settings: [profile],
        watchlist: [],
        hot: [],
        privacyMasked: false,
      }),
    ),
    saveProfile: jest.fn(async () => JSON.stringify(profile)),
    saveSettings: jest.fn(async () => JSON.stringify(profile)),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    platformEnv.isNativeIOS = true;
    platformEnv.isNativeAndroid = false;
    platformEnv.isNativeBackgroundThread = false;
    NativeModules.OneKeyMarketWidget = nativeModule;
  });

  it('requires explicit native stock support and does not expose it in the background runtime', () => {
    expect(marketWidget.supportsStockAssets()).toBe(false);
    NativeModules.OneKeyMarketWidget = {
      ...nativeModule,
      stockSupportVersion: 1,
    };
    expect(marketWidget.supportsStockAssets()).toBe(true);
    platformEnv.isNativeBackgroundThread = true;
    expect(marketWidget.supportsStockAssets()).toBe(false);
  });

  it('only enables chart-mode quotes on iOS shells with mode-aware storage', () => {
    expect(marketWidget.supportsChartModeQuotes?.()).toBe(false);
    NativeModules.OneKeyMarketWidget = {
      ...nativeModule,
      syncQuote: jest.fn(async () => true),
      setChartMode: jest.fn(async () => undefined),
    };
    expect(marketWidget.supportsChartModeQuotes?.()).toBe(true);
    platformEnv.isNativeIOS = false;
    platformEnv.isNativeAndroid = true;
    expect(marketWidget.supportsChartModeQuotes?.()).toBe(false);
  });

  it('reads installed instances on supported iOS shells and hides results if travel mode starts', async () => {
    const instance = {
      id: profile.id,
      kind: 'list',
      instanceNumber: 1,
      symbols: ['BTC', 'ETH'],
    };
    await expect(marketWidget.getInstalledInstances?.()).resolves.toEqual([]);
    let complete = () => {};
    const getInstalledWidgetInstances = jest
      .fn(async () => JSON.stringify([instance]))
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            complete = () => resolve(JSON.stringify([instance]));
          }),
      );
    NativeModules.OneKeyMarketWidget = {
      ...nativeModule,
      getInstalledWidgetInstances,
    };
    const result = marketWidget.getInstalledInstances?.();
    await Promise.resolve();
    const masking = jest
      .spyOn(travelModeManager, 'isMaskingDataSync')
      .mockReturnValue(true);
    complete();
    await expect(result).resolves.toEqual([]);
    masking.mockReturnValue(false);
    await expect(marketWidget.getInstalledInstances?.()).resolves.toEqual([
      instance,
    ]);
    platformEnv.isNativeAndroid = true;
    platformEnv.isNativeIOS = false;
    await expect(marketWidget.getInstalledInstances?.()).resolves.toEqual([]);
    expect(getInstalledWidgetInstances).toHaveBeenCalledTimes(2);
  });

  it('routes iOS draft, search, save and cleanup through one ephemeral native session', async () => {
    const token = 'ios-session';
    const getWidgetEditorState = jest.fn(async () =>
      nativeModule.getEditorState(),
    );
    const setWidgetEditorDraft = jest.fn(async () =>
      nativeModule.getEditorState(),
    );
    const searchWidgetAssets = jest.fn(async () =>
      nativeModule.getEditorState(),
    );
    const saveWidgetSettings = jest.fn(async () => JSON.stringify(profile));
    const finishWidgetEditing = jest.fn(async () => undefined);
    NativeModules.OneKeyMarketWidget = {
      ...nativeModule,
      beginWidgetEditing: async () => token,
      getWidgetEditorState,
      setWidgetEditorDraft,
      searchWidgetAssets,
      saveWidgetSettings,
      finishWidgetEditing,
    };
    expect(await marketWidget.beginEditing?.()).toBe(token);
    expect(marketWidget.supportsAssetSearch?.()).toBe(true);
    await marketWidget.getEditorState(token);
    await marketWidget.setEditorDraft?.([], token);
    await marketWidget.searchAssets?.('QQQ', token);
    await marketWidget.saveSettings(profile, token);
    await marketWidget.finishEditing?.(token, false);
    expect(getWidgetEditorState).toHaveBeenCalledWith(token);
    expect(setWidgetEditorDraft).toHaveBeenCalledWith(
      token,
      JSON.stringify({ assets: [], visibleAssets: [] }),
    );
    expect(searchWidgetAssets).toHaveBeenCalledWith(token, 'QQQ');
    expect(saveWidgetSettings).toHaveBeenCalledWith(
      token,
      JSON.stringify(profile),
    );
    expect(finishWidgetEditing).toHaveBeenCalledWith(token, false);
    expect(nativeModule.saveSettings).not.toHaveBeenCalled();
  });

  it('does not open the shared editor for a bound widget on an older iOS binary', async () => {
    const beginWidgetEditing = jest.fn(async () => 'shared');
    NativeModules.OneKeyMarketWidget = { ...nativeModule, beginWidgetEditing };
    await expect(
      marketWidget.beginEditing?.({ id: profile.id, kind: profile.kind }),
    ).rejects.toThrow('Widget instance editing is unavailable');
    expect(beginWidgetEditing).not.toHaveBeenCalled();
  });

  it('allows configuration writes only from the background runtime', async () => {
    const configuration = {
      schemaVersion: 1 as const,
      assets: [],
      greenUp: true,
      locale: 'en-US',
    };
    await expect(marketWidget.setConfiguration(configuration)).rejects.toThrow(
      'background runtime',
    );
    expect(nativeModule.setConfiguration).not.toHaveBeenCalled();
    platformEnv.isNativeBackgroundThread = true;
    await marketWidget.setConfiguration(configuration);
    expect(nativeModule.setConfiguration).toHaveBeenCalledWith(
      JSON.stringify(configuration),
    );
  });

  it('routes Android reads and saves through the same native-validated session', async () => {
    platformEnv.isNativeIOS = false;
    platformEnv.isNativeAndroid = true;
    const token = '4bdfeb88-a55d-4a91-bedb-df13acfaea39';
    const getWidgetEditorState = jest.fn(async () =>
      nativeModule.getEditorState(),
    );
    const saveWidgetSettings = jest.fn(async () => JSON.stringify(profile));
    const finishWidgetEditing = jest.fn(async () => undefined);
    NativeModules.OneKeyMarketWidget = {
      ...nativeModule,
      getWidgetEditorState,
      saveWidgetSettings,
      finishWidgetEditing,
    };
    expect(marketWidget.supportsSettingsEditing()).toBe(true);
    await expect(marketWidget.getEditorState()).rejects.toThrow('session');
    await marketWidget.getEditorState(token);
    expect(getWidgetEditorState).toHaveBeenCalledWith(token);
    await marketWidget.saveSettings(profile, token);
    expect(saveWidgetSettings).toHaveBeenCalledWith(
      token,
      JSON.stringify(profile),
    );
    expect(nativeModule.saveSettings).not.toHaveBeenCalled();
    await marketWidget.finishEditing?.(token, true);
    expect(finishWidgetEditing).toHaveBeenCalledWith(token, true);
    platformEnv.isNativeBackgroundThread = true;
    expect(marketWidget.supportsSettingsEditing()).toBe(false);
    await expect(marketWidget.saveSettings(profile, token)).rejects.toThrow(
      'session',
    );
  });

  it('preserves the native-assigned profile ID when reading and saving', async () => {
    expect(marketWidget.supportsProfileEditing()).toBe(true);
    expect(await marketWidget.getEditorState()).toMatchObject({
      profiles: [profile],
    });
    expect(await marketWidget.saveProfile(profile)).toEqual(profile);
    expect(nativeModule.saveProfile).toHaveBeenCalledWith(
      JSON.stringify(profile),
    );
  });

  it('uses the iOS stock search bridge without a widget session', async () => {
    const searchStocks = jest.fn(async () => nativeModule.getEditorState());
    NativeModules.OneKeyMarketWidget = { ...nativeModule, searchStocks };
    await marketWidget.searchAssets?.('QQQ');
    expect(searchStocks).toHaveBeenCalledWith('QQQ');
    platformEnv.isNativeBackgroundThread = true;
    await expect(marketWidget.searchAssets?.('AAPL')).rejects.toThrow(
      'unavailable',
    );
    expect(searchStocks).toHaveBeenCalledTimes(1);
  });

  it('retains Android session validation for stock search', async () => {
    platformEnv.isNativeIOS = false;
    platformEnv.isNativeAndroid = true;
    const searchWidgetStocks = jest.fn(async () =>
      nativeModule.getEditorState(),
    );
    NativeModules.OneKeyMarketWidget = { ...nativeModule, searchWidgetStocks };
    await expect(marketWidget.searchAssets?.('QQQ')).rejects.toThrow('session');
    await marketWidget.searchAssets?.('AAPL', 'session');
    expect(searchWidgetStocks).toHaveBeenCalledWith('session', 'AAPL');
  });

  describe('search text', () => {
    const PHRASE = `${'abandon '.repeat(11)}about`;
    const HEX_32 = `${'0'.repeat(63)}1`;
    const WIF = '5HpHagT65TZzG1PH3CSu63k8DbpvD8s5ip4nEB3kEsreAnchuDf';
    const contract = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
    const search = jest.fn<Promise<string>, string[]>(async () =>
      nativeModule.getEditorState(),
    );

    beforeEach(() => search.mockClear());

    it.each([
      ['iOS', 'searchWidgetAssets', 'session'],
      ['iOS', 'searchWidgetStocks', 'session'],
      ['iOS', 'searchStocks', undefined],
      ['Android', 'searchWidgetStocks', 'session'],
    ])(
      'on %s passes only searchable text to %s',
      async (platform, method, session) => {
        platformEnv.isNativeIOS = platform === 'iOS';
        platformEnv.isNativeAndroid = platform === 'Android';
        NativeModules.OneKeyMarketWidget = {
          ...nativeModule,
          getWidgetEditorState: async () => nativeModule.getEditorState(),
          [method]: search,
        };
        const sent = async (text: string) => {
          search.mockClear();
          await expect(
            marketWidget.searchAssets?.(text, session),
          ).resolves.toMatchObject({ profiles: [profile] });
          return search.mock.calls.length === 1;
        };
        // Widget asset search has no single 32-byte-contract network scope,
        // so both bare and 0x-prefixed 32-byte hex values are not sent.
        for (const text of [PHRASE, HEX_32, `0x${HEX_32}`, WIF]) {
          expect([text, await sent(text)]).toEqual([text, false]);
        }
        for (const text of ['apple', contract]) {
          expect([text, await sent(text)]).toEqual([text, true]);
        }
      },
    );
  });

  it('saves type settings without requiring a configuration identity', async () => {
    expect(marketWidget.supportsSettingsEditing()).toBe(true);
    const input = {
      name: profile.name,
      kind: profile.kind,
      source: profile.source,
    };
    await expect(marketWidget.saveSettings(input)).resolves.toEqual(profile);
    expect(nativeModule.saveSettings).toHaveBeenCalledWith(
      JSON.stringify(input),
    );
    expect(nativeModule.saveProfile).not.toHaveBeenCalled();
  });

  it('does not advertise direct settings on a binary that only supports bound profiles', async () => {
    NativeModules.OneKeyMarketWidget = {
      ...nativeModule,
      saveSettings: undefined,
    };
    expect(marketWidget.supportsSettingsEditing()).toBe(false);
    await expect(marketWidget.saveSettings(profile)).rejects.toThrow(
      'unavailable',
    );
    expect(nativeModule.saveProfile).not.toHaveBeenCalled();
  });

  it('keeps configuration sync on older shells but rejects unsupported editing', async () => {
    NativeModules.OneKeyMarketWidget = {
      setConfiguration: nativeModule.setConfiguration,
    };
    expect(marketWidget.isSupported()).toBe(true);
    expect(marketWidget.supportsProfileEditing()).toBe(false);
    await expect(marketWidget.saveProfile(profile)).rejects.toThrow(
      'unavailable',
    );
    expect(nativeModule.saveProfile).not.toHaveBeenCalled();
  });

  it('refreshes metadata separately from reading the local snapshot', async () => {
    const refreshEditorState = jest.fn(async () =>
      nativeModule.getEditorState(),
    );
    NativeModules.OneKeyMarketWidget = { ...nativeModule, refreshEditorState };
    await marketWidget.getEditorState();
    expect(refreshEditorState).not.toHaveBeenCalled();
    await expect(marketWidget.refreshEditorState?.()).resolves.toMatchObject({
      profiles: [profile],
    });
    expect(refreshEditorState).toHaveBeenCalledTimes(1);
  });

  it('keeps editor refresh compatible with a shell without the optional refresh method', async () => {
    await expect(marketWidget.refreshEditorState?.()).resolves.toMatchObject({
      profiles: [profile],
    });
    expect(nativeModule.getEditorState).toHaveBeenCalledTimes(1);
  });

  it('does not expose the UI-owned module in the native background runtime', async () => {
    platformEnv.isNativeBackgroundThread = true;
    expect(marketWidget.supportsProfileEditing()).toBe(false);
    await expect(marketWidget.getEditorState()).rejects.toThrow('unavailable');
    expect(nativeModule.getEditorState).not.toHaveBeenCalled();
  });

  it('does not expose profile editing on Android or pre-AppIntent iOS', () => {
    platformEnv.isNativeIOS = false;
    expect(marketWidget.supportsProfileEditing()).toBe(false);
    platformEnv.isNativeIOS = true;
    jest.replaceProperty(Platform, 'Version', '16.4');
    expect(marketWidget.supportsProfileEditing()).toBe(false);
  });

  it('masks through the background bridge and fails closed when the native mask API is missing', async () => {
    await expect(marketWidget.maskForTravelMode()).rejects.toThrow(
      'background runtime',
    );
    platformEnv.isNativeBackgroundThread = true;
    await expect(marketWidget.maskForTravelMode()).rejects.toThrow(
      'privacy masking is unavailable',
    );
    const maskForTravelMode = jest.fn(async () => undefined);
    NativeModules.OneKeyMarketWidget = { ...nativeModule, maskForTravelMode };
    await marketWidget.maskForTravelMode();
    expect(maskForTravelMode).toHaveBeenCalledTimes(1);
    expect(nativeModule.getEditorState).not.toHaveBeenCalled();
  });
});
