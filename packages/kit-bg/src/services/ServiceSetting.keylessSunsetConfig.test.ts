import {
  EKeylessSunsetPhase,
  type IKeylessSunsetConfig,
} from '@onekeyhq/shared/types/setting';

import { devSettingsPersistAtom } from '../states/jotai/atoms/devSettings';
import { settingsPersistAtom } from '../states/jotai/atoms/settings';
import { globalJotaiStorageReadyHandler } from '../states/jotai/jotaiStorage';
import { jotaiDefaultStore } from '../states/jotai/utils/jotaiDefaultStore';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators');
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { setting: { page: { consoleError: jest.fn() } } },
}));

const { default: ServiceSetting, parseKeylessSunsetConfig } =
  require('./ServiceSetting') as typeof import('./ServiceSetting');

const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
const recovery = { phase: RecoveryOnly, sunsetTimestamp: 1_798_761_600_000 };
const key = 'KEYLESS_SUNSET_CONFIG';

function response(value: string) {
  return { data: { data: [{ key, value }] } };
}

function override(phase: EKeylessSunsetPhase | 'remote', enabled = true) {
  jotaiDefaultStore.set(devSettingsPersistAtom.atom(), {
    enabled,
    settings: { keylessSunsetPhaseOverride: phase },
  });
}

function setup(initial?: IKeylessSunsetConfig) {
  jotaiDefaultStore.set(settingsPersistAtom.atom(), (prev) => ({
    ...prev,
    keylessSunsetConfig: initial,
  }));
  override('remote', false);
  const get = jest.fn();
  const disableSoftwareKeylessCloudSyncIfSunset = jest.fn(async () => true);
  const service = new ServiceSetting({
    backgroundApi: {
      simpleDb: { appStatus: {} },
      serviceKeylessCloudSync: { disableSoftwareKeylessCloudSyncIfSunset },
    },
  });
  jest.spyOn(service, 'getClient').mockResolvedValue({ get } as never);
  return {
    service,
    get,
    disableSync: disableSoftwareKeylessCloudSyncIfSunset,
    persisted: () =>
      jotaiDefaultStore.get(settingsPersistAtom.atom()).keylessSunsetConfig,
    effective: () => service.getEffectiveKeylessSunsetConfig(),
  };
}

describe('ServiceSetting keyless sunset config', () => {
  beforeAll(() => globalJotaiStorageReadyHandler.resolveReady(true));
  beforeEach(() => {
    jest.spyOn(settingsPersistAtom, 'set');
  });
  afterEach(() => jest.restoreAllMocks());

  it('sees retirement synchronously on publication and honors the current developer override', async () => {
    const { service, get, effective } = setup(recovery);
    expect(await effective()).toEqual(recovery);
    get.mockResolvedValueOnce(response('{"phase":"retired"}'));
    const published = jest.fn(() =>
      service.getEffectiveKeylessSunsetConfigSync(),
    );
    const unsubscribe = settingsPersistAtom.sub(published);
    try {
      await service.fetchKeylessSunsetConfig();
      expect(published).toHaveReturnedWith({ phase: Retired });
      override(RecoveryOnly);
      expect(service.getEffectiveKeylessSunsetConfigSync()).toEqual({
        phase: RecoveryOnly,
      });
      override(RecoveryOnly, false);
      expect(service.getEffectiveKeylessSunsetConfigSync()).toEqual({
        phase: Retired,
      });
    } finally {
      unsubscribe();
    }
  });

  it.each([{ phase: Active }, recovery, { phase: Retired }])(
    'accepts a valid $phase configuration',
    (config) => {
      expect(parseKeylessSunsetConfig(JSON.stringify(config))).toEqual(config);
    },
  );

  it.each([
    'not-json',
    'null',
    '{"phase":"unknown"}',
    '{"phase":"recovery_only","sunsetTimestamp":-1}',
    '{"phase":"retired","sunsetTimestamp":"1"}',
  ])('rejects %s', (value) => {
    expect(parseKeylessSunsetConfig(value)).toBeUndefined();
  });

  it('persists the server config, caches it and supports forced rollback', async () => {
    const { service, get, persisted, disableSync } = setup();
    get
      .mockResolvedValueOnce(response(JSON.stringify(recovery)))
      .mockResolvedValueOnce(response('{"phase":"active"}'));

    await service.fetchKeylessSunsetConfig();
    expect(get).toHaveBeenCalledWith('/utility/v1/setting', {
      params: { key },
    });
    expect(persisted()).toEqual(recovery);
    await service.fetchKeylessSunsetConfig();
    expect(get).toHaveBeenCalledTimes(1);
    await service.fetchKeylessSunsetConfig({ forceRefresh: true });
    expect(persisted()).toEqual({ phase: Active });
    expect(disableSync).toHaveBeenCalledTimes(1);
  });

  it.each([
    [Retired, Active, 0],
    [Active, Retired, 1],
    [Retired, RecoveryOnly, 1],
  ] as const)(
    'ignores a late %s response after a forced %s refresh',
    async (older, latest, calls) => {
      const { service, get, persisted, disableSync } = setup({
        phase: Retired,
      });
      const first = Promise.withResolvers<ReturnType<typeof response>>();
      const second = Promise.withResolvers<ReturnType<typeof response>>();
      get
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      const slow = service.fetchKeylessSunsetConfig();
      const fast = service.fetchKeylessSunsetConfig({ forceRefresh: true });
      second.resolve(response(JSON.stringify({ phase: latest })));
      await fast;
      first.resolve(response(JSON.stringify({ phase: older })));
      await slow;
      await service.fetchKeylessSunsetConfig();
      expect(get).toHaveBeenCalledTimes(2);
      expect(persisted()).toEqual({ phase: latest });
      expect(settingsPersistAtom.set).toHaveBeenCalledTimes(1);
      expect(disableSync).toHaveBeenCalledTimes(calls);
    },
  );

  it('does not evict a newer cached rollback when a superseded request fails', async () => {
    const { service, get, persisted, disableSync } = setup({ phase: Retired });
    const first = Promise.withResolvers<ReturnType<typeof response>>();
    get
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(response('{"phase":"active"}'));
    const slow = service.fetchKeylessSunsetConfig();
    await service.fetchKeylessSunsetConfig({ forceRefresh: true });
    first.reject(new Error('offline'));
    await slow;
    await service.fetchKeylessSunsetConfig();
    expect(get).toHaveBeenCalledTimes(2);
    expect(persisted()).toEqual({ phase: Active });
    expect(disableSync).not.toHaveBeenCalled();
  });

  it('keeps the last config and retries after failed and invalid responses', async () => {
    const { service, get, persisted } = setup(recovery);
    get
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response('{"phase":"bad"}'));
    await service.fetchKeylessSunsetConfig();
    expect(persisted()).toEqual(recovery);
    await service.fetchKeylessSunsetConfig();
    expect(get).toHaveBeenCalledTimes(2);
    expect(settingsPersistAtom.set).not.toHaveBeenCalled();
    expect(persisted()).toEqual(recovery);
  });

  it.each([RecoveryOnly, Retired])(
    'forces %s without a cache or server',
    async (phase) => {
      const { service, get, effective } = setup();
      override(phase);
      expect(await effective()).toEqual({ phase });
      expect(get).not.toHaveBeenCalled();
      get.mockRejectedValueOnce(new Error('offline'));
      await service.fetchKeylessSunsetConfig();
      expect(await effective()).toEqual({ phase });
      expect(settingsPersistAtom.set).not.toHaveBeenCalled();
    },
  );

  it('isolates the deadline and returns to the latest server phase', async () => {
    const { service, get, effective } = setup({
      phase: Retired,
      sunsetTimestamp: 1,
    });
    override(RecoveryOnly);
    expect(await effective()).toEqual({ phase: RecoveryOnly });
    get.mockResolvedValueOnce(response('{"phase":"active"}'));
    await service.fetchKeylessSunsetConfig();
    expect(await effective()).toEqual({ phase: RecoveryOnly });
    override('remote');
    expect(await effective()).toEqual({ phase: Active });
  });

  it('uses the override only in developer mode', async () => {
    const { effective } = setup({ phase: Active });
    override(Retired);
    expect(await effective()).toEqual({ phase: Retired });
    override(Retired, false);
    expect(await effective()).toEqual({ phase: Active });
  });
});
