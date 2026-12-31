import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import type { IPrimeCloudSyncPersistAtomData } from '../../states/jotai/atoms/prime';

const mockSync = { get: jest.fn(), set: jest.fn() };
const mockStorage = {
  getCredential: jest.fn(),
  getPendingHardwareKeyMigration: jest.fn(async () => null),
  removeAllCredentials: jest.fn(async () => undefined),
};

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators');
jest.mock('../../states/jotai/atoms', () => ({
  primeCloudSyncPersistAtom: mockSync,
}));
jest.mock('../ServiceKeylessWallet/utils/keylessSyncCredentialStorage', () => ({
  __esModule: true,
  default: mockStorage,
}));

const ServiceKeylessCloudSync = require('./ServiceKeylessCloudSync')
  .default as typeof import('./ServiceKeylessCloudSync').default;

const ServicePrimeCloudSync =
  require('../ServicePrimeCloudSync/ServicePrimeCloudSync')
    .default as typeof import('../ServicePrimeCloudSync/ServicePrimeCloudSync').default;

const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
const hardware = { type: 'hardware', credentialId: 'hw-cred-1' };

describe('ServiceKeylessCloudSync software-source shutdown', () => {
  beforeEach(() => jest.clearAllMocks());

  it('does not clear a hardware source published while the credential read was pending', async () => {
    const clearCachedSyncCredential = jest.fn(async () => undefined);
    const service = new ServiceKeylessCloudSync({
      backgroundApi: {
        serviceSetting: {
          getEffectiveKeylessSunsetConfig: async () => ({
            phase: RecoveryOnly,
          }),
        },
        servicePrimeCloudSync: { clearCachedSyncCredential },
      },
    });
    const clear = jest.spyOn(service.keylessCloudSyncCredentialCache, 'clear');
    const before = {
      isCloudSyncEnabledKeyless: true,
      currentCloudSyncKeylessWalletId: 'hd-keyless-1',
    };
    const committed = {
      ...before,
      currentCloudSyncKeylessWalletId: hardware.credentialId,
      hardwareCloudSyncKeySource: hardware,
    };
    let state = before;
    mockSync.get.mockImplementation(async () => state);
    mockSync.set.mockImplementation(
      async (update: (value: typeof before) => typeof before) => {
        state = update(state);
      },
    );
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    mockStorage.getCredential.mockImplementationOnce(async () => {
      entered.resolve();
      await release.promise;
      return { source: { type: 'keyless' } };
    });
    const cleanup = service.disableSoftwareKeylessCloudSyncIfSunset();
    await entered.promise;
    state = committed;
    service.currentCloudSyncKeylessWalletIdCache = hardware.credentialId;
    release.resolve();

    await expect(cleanup).resolves.toBe(false);
    expect(state).toEqual(committed);
    expect(service.currentCloudSyncKeylessWalletIdCache).toBe(
      hardware.credentialId,
    );
    expect(clear).not.toHaveBeenCalled();
    expect(clearCachedSyncCredential).not.toHaveBeenCalled();
    expect(mockStorage.removeAllCredentials).not.toHaveBeenCalled();
  });

  it.each([
    [RecoveryOnly, 'software', true],
    [Retired, 'software', true],
    [Active, 'software', false],
    [Retired, 'already disabled', false],
    [RecoveryOnly, 'credential read failed', false],
    [Retired, 'hardware', false],
    [RecoveryOnly, 'hardware credential only', false],
  ] as const)(
    '%s with %s sync disables=%s',
    async (phase, source, shouldDisable) => {
      const clearCachedSyncCredential = jest.fn(async () => undefined);
      const service = new ServiceKeylessCloudSync({
        backgroundApi: {
          serviceSetting: {
            getEffectiveKeylessSunsetConfig: async () => ({ phase }),
          },
          servicePrimeCloudSync: { clearCachedSyncCredential },
        },
      });
      const isHardware = source.startsWith('hardware');
      const walletId = isHardware ? hardware.credentialId : 'hd-keyless-1';
      const initial = {
        isCloudSyncEnabledKeyless: source !== 'already disabled',
        currentCloudSyncKeylessWalletId: walletId,
        hardwareCloudSyncKeySource:
          source === 'hardware' ? hardware : undefined,
      };
      let state = initial;
      mockSync.get.mockImplementation(async () => state);
      mockSync.set.mockImplementation(
        async (update: (prev: typeof state) => typeof state) => {
          state = update(state);
          return state;
        },
      );
      mockStorage.getCredential.mockResolvedValue({
        keylessWalletId: walletId,
        source: isHardware ? hardware : undefined,
      });
      if (source === 'credential read failed') {
        mockStorage.getCredential.mockRejectedValueOnce(
          new Error('read failed'),
        );
      }

      expect(await service.disableSoftwareKeylessCloudSyncIfSunset()).toBe(
        shouldDisable,
      );
      if (shouldDisable) {
        expect(state.isCloudSyncEnabledKeyless).toBe(false);
        expect(state.currentCloudSyncKeylessWalletId).toBeNull();
      } else {
        expect(mockSync.set).not.toHaveBeenCalled();
        expect(state).toEqual(initial);
      }
      expect(clearCachedSyncCredential).toHaveBeenCalledTimes(
        shouldDisable ? 1 : 0,
      );
      expect(mockStorage.removeAllCredentials).toHaveBeenCalledTimes(
        shouldDisable ? 1 : 0,
      );
    },
  );
});

describe('admitting a new sync', () => {
  function setup(phase: EKeylessSunsetPhase, hardwareSource = false) {
    const getEffectiveKeylessSunsetConfig = jest.fn(async () => ({ phase }));
    const startServerSyncFlow = jest.fn(async () => undefined);
    const service = new ServiceKeylessCloudSync({
      backgroundApi: {
        serviceSetting: { getEffectiveKeylessSunsetConfig },
        servicePrimeCloudSync: { startServerSyncFlow },
        servicePrime: { apiFetchPrimeUserInfo: jest.fn() },
      },
    });
    mockSync.get.mockResolvedValue({
      isCloudSyncEnabled: !hardwareSource,
      isCloudSyncEnabledKeyless: false,
      hardwareCloudSyncKeySource: hardwareSource ? hardware : undefined,
    });
    const prepare = jest
      .spyOn(service, 'prepareCloudSyncKeyless')
      .mockResolvedValue({ success: true });
    return {
      service,
      getEffectiveKeylessSunsetConfig,
      prepare,
      startServerSyncFlow,
    };
  }

  beforeEach(() => jest.clearAllMocks());

  function setupMigration() {
    const context = setup(Active);
    const { service } = context;
    const walletId = 'hd-keyless-1';
    let state: IPrimeCloudSyncPersistAtomData = {
      isCloudSyncEnabled: true,
      isCloudSyncEnabledKeyless: false,
      currentCloudSyncKeylessWalletId: walletId,
    };
    const enabledWrites: boolean[] = [];
    mockSync.get.mockImplementation(async () => state);
    mockSync.set.mockImplementation(
      async (update: (v: typeof state) => typeof state) => {
        state = update(state);
        enabledWrites.push(!!state.isCloudSyncEnabledKeyless);
      },
    );
    const clearLocalMasterPassword = jest.fn(async () => undefined);
    const closing = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    // Pause the real OneKey ID disable after its persisted write.
    const prime = Object.assign(
      Object.create(ServicePrimeCloudSync.prototype) as InstanceType<
        typeof ServicePrimeCloudSync
      >,
      {
        backgroundApi: service.backgroundApi,
        startServerSyncFlow: context.startServerSyncFlow,
        clearCachedSyncCredential: async () => {
          closing.resolve();
          await release.promise;
        },
      },
    );
    Object.assign(service.backgroundApi, {
      serviceAccount: { getKeylessWallet: async () => ({ id: walletId }) },
      serviceMasterPassword: { clearLocalMasterPassword },
      servicePrimeCloudSync: prime,
    });
    const hydrate = jest
      .spyOn(service, 'hydrateKeylessSyncCredentialFromStorageIfNeeded')
      .mockResolvedValue(undefined);
    return {
      ...context,
      closing,
      release,
      hydrate,
      clearLocalMasterPassword,
      enabledWrites,
      getState: () => state,
      prime,
    };
  }

  it.each([RecoveryOnly, Retired, Active])(
    'rechecks %s after disabling OneKey ID and before committing software sync',
    async (phase) => {
      const migration = setupMigration();
      const result = migration.service.toggleCloudSyncKeyless({
        enabled: true,
        silentEnable: true,
        forceEnable: true,
      });
      await migration.closing.promise;
      migration.getEffectiveKeylessSunsetConfig.mockResolvedValue({ phase });
      migration.release.resolve();
      await result;
      const allowed = phase === Active;
      expect(migration.enabledWrites.includes(true)).toBe(allowed);
      expect(migration.getState()).toMatchObject({
        isCloudSyncEnabled: !allowed,
        isCloudSyncEnabledKeyless: allowed,
      });
      expect(migration.clearLocalMasterPassword).toHaveBeenCalledTimes(
        allowed ? 1 : 0,
      );
      expect(migration.startServerSyncFlow).toHaveBeenCalledTimes(
        allowed ? 1 : 0,
      );
    },
  );

  it('does not restore OneKey ID over an explicit disable during migration', async () => {
    const migration = setupMigration();
    const result = migration.service.toggleCloudSyncKeyless({
      enabled: true,
      silentEnable: true,
    });
    await migration.closing.promise;
    const disable = migration.prime.toggleCloudSync({ enabled: false });
    migration.getEffectiveKeylessSunsetConfig.mockResolvedValue({
      phase: Retired,
    });
    migration.release.resolve();
    await disable;
    await expect(result).resolves.toBe(false);
    expect(migration.getState().isCloudSyncEnabled).toBe(false);
    expect(migration.enabledWrites).not.toContain(true);
    expect(migration.startServerSyncFlow).not.toHaveBeenCalled();
  });

  it('does not launch software sync if the phase changes during credential hydration', async () => {
    const migration = setupMigration();
    mockStorage.getCredential.mockResolvedValue(null);
    migration.hydrate.mockImplementationOnce(async () => {
      migration.getEffectiveKeylessSunsetConfig.mockResolvedValue({
        phase: RecoveryOnly,
      });
    });
    migration.release.resolve();
    await expect(
      migration.service.toggleCloudSyncKeyless({
        enabled: true,
        silentEnable: true,
      }),
    ).resolves.toBe(false);
    expect(migration.startServerSyncFlow).not.toHaveBeenCalled();
    expect(migration.getState().isCloudSyncEnabledKeyless).toBe(false);
  });

  it.each([RecoveryOnly, Retired])(
    'rejects both software entrypoints in %s before any prompt or migration',
    async (phase) => {
      const { service, prepare, startServerSyncFlow } = setup(phase);
      await expect(
        service.toggleCloudSyncKeyless({ enabled: true, forceEnable: true }),
      ).resolves.toBe(false);
      await service.enableKeylessCloudSyncWithMigrationIfNeeded({
        showLoading: true,
      });
      expect(prepare).not.toHaveBeenCalled();
      expect(startServerSyncFlow).not.toHaveBeenCalled();
      expect(mockSync.set).not.toHaveBeenCalled();
      expect(mockStorage.removeAllCredentials).not.toHaveBeenCalled();
    },
  );

  it('fails closed on a phase read failure without changing the saved selection', async () => {
    const { service, getEffectiveKeylessSunsetConfig, prepare } = setup(Active);
    getEffectiveKeylessSunsetConfig.mockRejectedValue(new Error('unavailable'));
    await expect(
      service.toggleCloudSyncKeyless({ enabled: true }),
    ).resolves.toBe(false);
    expect(prepare).not.toHaveBeenCalled();
    expect(mockSync.set).not.toHaveBeenCalled();
  });

  it('does not sync or disable OneKey ID if software enable is vetoed after preparation', async () => {
    const {
      service,
      getEffectiveKeylessSunsetConfig,
      prepare,
      startServerSyncFlow,
    } = setup(Active);
    prepare.mockImplementationOnce(async () => {
      getEffectiveKeylessSunsetConfig.mockResolvedValue({ phase: Retired });
      return { success: true };
    });
    await expect(
      service.toggleCloudSyncKeyless({
        enabled: true,
        silentEnable: true,
        forceEnable: true,
      }),
    ).resolves.toBe(false);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(startServerSyncFlow).not.toHaveBeenCalled();
    expect(mockSync.set).not.toHaveBeenCalled();
  });

  it('preserves hardware selected while software preparation was pending', async () => {
    const { service, prepare, startServerSyncFlow } = setup(Active);
    prepare.mockImplementationOnce(async () => {
      mockSync.get.mockResolvedValue({
        hardwareCloudSyncKeySource: hardware,
        isCloudSyncEnabledKeyless: true,
      });
      return { success: false };
    });
    await expect(
      service.toggleCloudSyncKeyless({ enabled: true }),
    ).resolves.toBe(false);
    expect(mockSync.set).not.toHaveBeenCalled();
    expect(mockStorage.removeAllCredentials).not.toHaveBeenCalled();
    expect(startServerSyncFlow).not.toHaveBeenCalled();
  });

  it.each([RecoveryOnly, Retired])(
    'retains hardware enable and disable in %s and rejects switching to software',
    async (phase) => {
      const { service, prepare, startServerSyncFlow } = setup(phase, true);
      const setEnabled = jest
        .spyOn(service, 'setCloudSyncEnabledKeyless')
        .mockImplementation(async (enabled) => enabled);
      await service.toggleCloudSyncKeyless({
        enabled: true,
        silentEnable: true,
      });
      expect(prepare).toHaveBeenCalledTimes(1);
      expect(startServerSyncFlow).toHaveBeenCalledTimes(1);
      await expect(service.selectKeylessCloudSyncKey()).resolves.toBe(false);
      expect(mockStorage.removeAllCredentials).not.toHaveBeenCalled();
      await service.toggleCloudSyncKeyless({ enabled: false });
      expect(setEnabled.mock.calls).toEqual([[true], [false]]);
    },
  );
});
