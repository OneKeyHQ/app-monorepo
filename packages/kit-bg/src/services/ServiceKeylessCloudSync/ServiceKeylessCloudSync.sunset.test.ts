import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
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

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  function setupMigration(retireOnSwitch = false) {
    const context = setup(Active);
    const { service } = context;
    const walletId = 'hd-keyless-1';
    let state: IPrimeCloudSyncPersistAtomData = {
      isCloudSyncEnabled: true,
      isCloudSyncEnabledKeyless: false,
      currentCloudSyncKeylessWalletId: walletId,
    };
    let persisted = state;
    const persistEnable = jest.fn(async () => undefined);
    const enabledWrites: boolean[] = [];
    mockSync.get.mockImplementation(async () => state);
    mockSync.set.mockImplementation(
      async (update: (v: typeof state) => typeof state) => {
        state = update(state);
        enabledWrites.push(!!state.isCloudSyncEnabledKeyless);
        if (retireOnSwitch && state.isCloudSyncEnabledKeyless) {
          context.getEffectiveKeylessSunsetConfig.mockResolvedValue({
            phase: Retired,
          });
        }
        if (state.isCloudSyncEnabledKeyless) await persistEnable();
        persisted = state;
      },
    );
    const clearLocalMasterPassword = jest.fn(async () => undefined);
    const closing = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    // Pause cache invalidation while the legacy mode is still available.
    const prime = Object.assign(
      Object.create(ServicePrimeCloudSync.prototype) as InstanceType<
        typeof ServicePrimeCloudSync
      >,
      {
        backgroundApi: service.backgroundApi,
        startServerSyncFlow: context.startServerSyncFlow,
        cancelPublicAccountSnapshotImport: jest.fn(),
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
    mockStorage.getCredential.mockResolvedValue(null);
    return {
      ...context,
      closing,
      release,
      clearLocalMasterPassword,
      enabledWrites,
      getState: () => state,
      getPersisted: () => persisted,
      persistEnable,
      prime,
    };
  }

  it.each([RecoveryOnly, Retired, Active])(
    'rechecks %s after preparing the switch and before committing software sync',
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

  it.each(['hydration', 'dialog', 'mode write', 'first sync'] as const)(
    'preserves OneKey ID when sunset interrupts the %s',
    async (stage) => {
      const migration = setupMigration(stage === 'mode write');
      const { service, getEffectiveKeylessSunsetConfig } = migration;
      migration.release.resolve();
      if (stage === 'hydration') {
        mockStorage.getCredential.mockImplementationOnce(async () => {
          expect(migration.getState().isCloudSyncEnabled).toBe(true);
          getEffectiveKeylessSunsetConfig.mockResolvedValue({
            phase: RecoveryOnly,
          });
          return null;
        });
      } else if (stage === 'first sync') {
        migration.startServerSyncFlow.mockImplementationOnce(async () => {
          getEffectiveKeylessSunsetConfig.mockResolvedValue({ phase: Retired });
          await service.disableSoftwareKeylessCloudSyncIfSunset();
        });
      } else if (stage === 'dialog') {
        jest
          .spyOn(service, 'showDialogLoading')
          .mockImplementation(async () => {
            getEffectiveKeylessSunsetConfig.mockResolvedValue({
              phase: Retired,
            });
          });
      }
      await expect(
        service.toggleCloudSyncKeyless({
          enabled: true,
          silentEnable: stage !== 'dialog',
          forceEnable: stage !== 'dialog',
        }),
      ).resolves.toBe(false);
      expect(migration.getState()).toMatchObject({
        isCloudSyncEnabled: true,
        isCloudSyncEnabledKeyless: false,
      });
      expect(migration.clearLocalMasterPassword).not.toHaveBeenCalled();
      expect(migration.startServerSyncFlow).toHaveBeenCalledTimes(
        stage === 'first sync' ? 1 : 0,
      );
    },
  );

  it.each([
    { silentEnable: false, retireOnSwitch: true },
    { silentEnable: true, retireOnSwitch: false },
  ])(
    'rolls back a failed mode write (silent: $silentEnable, retired: $retireOnSwitch)',
    async ({ silentEnable, retireOnSwitch }) => {
      const migration = setupMigration(retireOnSwitch);
      const error = new Error('mode write failed');
      migration.persistEnable.mockRejectedValueOnce(error);
      migration.release.resolve();
      await expect(
        migration.service.toggleCloudSyncKeyless({
          enabled: true,
          silentEnable,
          forceEnable: silentEnable,
        }),
      ).rejects.toBe(error);
      expect(migration.getState()).toMatchObject({
        isCloudSyncEnabled: true,
        isCloudSyncEnabledKeyless: false,
      });
      expect(migration.getPersisted()).toEqual(migration.getState());
      expect(migration.clearLocalMasterPassword).not.toHaveBeenCalled();
      expect(migration.startServerSyncFlow).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    'retries only password cleanup after a forced migration (repeat enable: %s)',
    async (repeat) => {
      const migration = setupMigration();
      const { clearLocalMasterPassword, startServerSyncFlow } = migration;
      migration.release.resolve();
      if (repeat) {
        startServerSyncFlow.mockImplementationOnce(async () => {
          await migration.service.setCloudSyncEnabledKeyless(true);
        });
      }
      clearLocalMasterPassword.mockRejectedValueOnce(
        new Error('storage write failed'),
      );
      await migration.service.toggleCloudSyncKeyless({
        enabled: true,
        silentEnable: true,
        forceEnable: true,
      });
      expect(startServerSyncFlow).toHaveBeenCalledTimes(1);
      expect(clearLocalMasterPassword).toHaveBeenCalledTimes(2);
      expect(clearLocalMasterPassword).toHaveBeenLastCalledWith({
        skipDisableCloudSync: true,
      });
      expect(migration.getState().isCloudSyncEnabledKeyless).toBe(true);
    },
  );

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
      expect(setEnabled.mock.calls.map(([enabled]) => enabled)).toEqual([
        true,
        false,
      ]);
    },
  );
});
