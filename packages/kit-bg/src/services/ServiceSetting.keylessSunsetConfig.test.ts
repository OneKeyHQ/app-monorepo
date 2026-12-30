/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return */

import {
  EKeylessSunsetPhase,
  type IKeylessSunsetConfig,
} from '@onekeyhq/shared/types/setting';

const mockSettingsPersistAtom = {
  get: jest.fn(),
  set: jest.fn(),
};

const mockDevSettingsPersistAtom = {
  get: jest.fn(),
  set: jest.fn(),
};

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => {
  function createLoggerProxy(): any {
    return new Proxy(jest.fn(), {
      get: () => createLoggerProxy(),
    });
  }
  return { defaultLogger: createLoggerProxy() };
});

jest.mock('../states/jotai/atoms/prime', () => ({
  primePersistAtom: { get: jest.fn() },
}));

jest.mock('../states/jotai/atoms/settings', () => ({
  inscriptionProtectionControlPersistAtom: { get: jest.fn(), set: jest.fn() },
  settingsPersistAtom: mockSettingsPersistAtom,
  settingsFiatPaySiteWhitelistPersistAtom: {},
  settingsLastActivityAtom: {},
  termsConsentPersistAtom: { get: jest.fn(), set: jest.fn() },
}));

jest.mock('../states/jotai/atoms', () => ({
  appUpdatePersistAtom: {},
  currencyPersistAtom: {},
  desktopBluetoothAtom: {},
}));

jest.mock('../states/jotai/atoms/devSettings', () => ({
  devSettingsPersistAtom: mockDevSettingsPersistAtom,
}));

jest.mock('@onekeyhq/shared/src/appApiClient/appApiClient', () => ({
  appApiClient: {
    getClient: jest.fn(),
    getRawDataClient: jest.fn(),
  },
}));

jest.mock('../endpoints', () => ({
  getEndpointInfo: jest.fn(),
}));

const { default: ServiceSetting, parseKeylessSunsetConfig } =
  require('./ServiceSetting') as typeof import('./ServiceSetting');

function createService({
  initialConfig,
  devSettings = { enabled: false, settings: {} },
}: {
  initialConfig?: IKeylessSunsetConfig;
  devSettings?: {
    enabled: boolean;
    settings?: {
      keylessSunsetPhaseOverride?: EKeylessSunsetPhase | 'remote';
    };
  };
} = {}) {
  let settingsState: { keylessSunsetConfig?: IKeylessSunsetConfig } = {
    keylessSunsetConfig: initialConfig,
  };
  const get = jest.fn();
  const service = new ServiceSetting({
    backgroundApi: {
      simpleDb: { appStatus: {} },
      serviceAccount: { getAccount: jest.fn() },
    },
  });

  mockSettingsPersistAtom.get.mockImplementation(async () => settingsState);
  mockSettingsPersistAtom.set.mockImplementation(
    async (builder: (value: typeof settingsState) => typeof settingsState) => {
      settingsState = builder(settingsState);
      return settingsState;
    },
  );
  mockDevSettingsPersistAtom.get.mockImplementation(async () => devSettings);
  jest.spyOn(service, 'getClient').mockResolvedValue({ get } as never);

  return {
    get,
    getConfigState: () =>
      settingsState.keylessSunsetConfig ?? {
        phase: EKeylessSunsetPhase.Active,
      },
    service,
  };
}

describe('ServiceSetting keyless sunset config', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('parses active, recovery_only, and retired phases with optional sunsetTimestamp', () => {
    expect(parseKeylessSunsetConfig('{"phase":"active"}')).toEqual({
      phase: EKeylessSunsetPhase.Active,
    });
    expect(
      parseKeylessSunsetConfig(
        '{"phase":"recovery_only","sunsetTimestamp":1798761600000}',
      ),
    ).toEqual({
      phase: EKeylessSunsetPhase.RecoveryOnly,
      sunsetTimestamp: 1_798_761_600_000,
    });
    expect(parseKeylessSunsetConfig('{"phase":"retired"}')).toEqual({
      phase: EKeylessSunsetPhase.Retired,
    });
    expect(parseKeylessSunsetConfig('{"phase":"unknown"}')).toBeUndefined();
    expect(
      parseKeylessSunsetConfig(
        '{"phase":"recovery_only","sunsetTimestamp":-1}',
      ),
    ).toBeUndefined();
    expect(parseKeylessSunsetConfig('not-json')).toBeUndefined();
  });

  it('persists server config and supports rollback from recovery_only to active', async () => {
    const { get, getConfigState, service } = createService();
    get
      .mockResolvedValueOnce({
        data: {
          data: [
            {
              key: 'KEYLESS_SUNSET_CONFIG',
              value:
                '{"phase":"recovery_only","sunsetTimestamp":1798761600000}',
            },
          ],
        },
      })
      .mockResolvedValueOnce({
        data: {
          data: [
            {
              key: 'KEYLESS_SUNSET_CONFIG',
              value: '{"phase":"active"}',
            },
          ],
        },
      });

    await service.fetchKeylessSunsetConfig();
    expect(get).toHaveBeenCalledWith('/utility/v1/setting', {
      params: { key: 'KEYLESS_SUNSET_CONFIG' },
    });
    expect(getConfigState()).toEqual({
      phase: EKeylessSunsetPhase.RecoveryOnly,
      sunsetTimestamp: 1_798_761_600_000,
    });

    await service.fetchKeylessSunsetConfig({ forceRefresh: true });
    expect(getConfigState()).toEqual({
      phase: EKeylessSunsetPhase.Active,
    });
  });

  it('keeps the last persisted config when request fails or response is invalid', async () => {
    const { get, getConfigState, service } = createService({
      initialConfig: {
        phase: EKeylessSunsetPhase.RecoveryOnly,
        sunsetTimestamp: 1_798_761_600_000,
      },
    });
    get.mockRejectedValueOnce(new Error('network error'));

    await service.fetchKeylessSunsetConfig();
    expect(mockSettingsPersistAtom.set).not.toHaveBeenCalled();
    expect(getConfigState()).toEqual({
      phase: EKeylessSunsetPhase.RecoveryOnly,
      sunsetTimestamp: 1_798_761_600_000,
    });

    get.mockResolvedValueOnce({
      data: {
        data: [{ key: 'KEYLESS_SUNSET_CONFIG', value: '{"phase":"bad"}' }],
      },
    });
    await service.fetchKeylessSunsetConfig();
    expect(mockSettingsPersistAtom.set).not.toHaveBeenCalled();
    expect(getConfigState().phase).toBe(EKeylessSunsetPhase.RecoveryOnly);
  });

  it.each([EKeylessSunsetPhase.RecoveryOnly, EKeylessSunsetPhase.Retired])(
    'can force %s without a cached config or a working server',
    async (phase) => {
      const { service, get } = createService({
        devSettings: {
          enabled: true,
          settings: { keylessSunsetPhaseOverride: phase },
        },
      });
      await expect(service.getEffectiveKeylessSunsetConfig()).resolves.toEqual({
        phase,
      });
      expect(get).not.toHaveBeenCalled();
      get.mockRejectedValueOnce(new Error('Server setting unavailable'));
      await service.fetchKeylessSunsetConfig();
      await expect(service.getEffectiveKeylessSunsetConfig()).resolves.toEqual({
        phase,
      });
      expect(mockSettingsPersistAtom.set).not.toHaveBeenCalled();
    },
  );

  it('isolates forced phases from server dates and restores the latest server config on demand', async () => {
    const { service, get } = createService({
      devSettings: {
        enabled: true,
        settings: {
          keylessSunsetPhaseOverride: EKeylessSunsetPhase.RecoveryOnly,
        },
      },
      initialConfig: { phase: EKeylessSunsetPhase.Retired, sunsetTimestamp: 1 },
    });
    await expect(service.getEffectiveKeylessSunsetConfig()).resolves.toEqual({
      phase: EKeylessSunsetPhase.RecoveryOnly,
    });
    get.mockResolvedValueOnce({
      data: {
        data: [{ key: 'KEYLESS_SUNSET_CONFIG', value: '{"phase":"active"}' }],
      },
    });
    await service.fetchKeylessSunsetConfig();
    await expect(service.getEffectiveKeylessSunsetConfig()).resolves.toEqual({
      phase: EKeylessSunsetPhase.RecoveryOnly,
    });
    mockDevSettingsPersistAtom.get.mockResolvedValue({
      enabled: true,
      settings: { keylessSunsetPhaseOverride: 'remote' },
    });
    await expect(service.getEffectiveKeylessSunsetConfig()).resolves.toEqual({
      phase: EKeylessSunsetPhase.Active,
    });
  });

  it('applies devSettings override only when dev mode is enabled', async () => {
    const { service: devEnabledService } = createService({
      initialConfig: { phase: EKeylessSunsetPhase.Active },
      devSettings: {
        enabled: true,
        settings: {
          keylessSunsetPhaseOverride: EKeylessSunsetPhase.Retired,
        },
      },
    });
    await expect(
      devEnabledService.getEffectiveKeylessSunsetConfig(),
    ).resolves.toEqual({
      phase: EKeylessSunsetPhase.Retired,
    });

    const { service: devDisabledService } = createService({
      initialConfig: { phase: EKeylessSunsetPhase.Active },
      devSettings: {
        enabled: false,
        settings: {
          keylessSunsetPhaseOverride: EKeylessSunsetPhase.Retired,
        },
      },
    });
    await expect(
      devDisabledService.getEffectiveKeylessSunsetConfig(),
    ).resolves.toEqual({
      phase: EKeylessSunsetPhase.Active,
    });
  });
});
