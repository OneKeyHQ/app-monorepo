import { WALLET_TYPE_IMPORTED } from '@onekeyhq/shared/src/consts/dbConsts';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import localDb from '../../dbs/local/localDb';
import {
  v4migrationAtom,
  v4migrationPersistAtom,
} from '../../states/jotai/atoms/v4migration';

import ServiceV4Migration from './ServiceV4Migration';

import type { IDBAccount, IDBWallet } from '../../dbs/local/types';

describe('V4 migration after import password setup', () => {
  const previousIsInBackground = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousIsInBackground;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function createService() {
    return new ServiceV4Migration({
      backgroundApi: {
        serviceKeylessCloudSync: {
          syncPersistedCurrentCloudSyncKeylessWalletIdWithWallets: jest
            .fn()
            .mockResolvedValue(undefined),
        },
      },
    });
  }

  function setUpAutoStartCheck() {
    const service = createService();
    jest
      .spyOn(service, 'checkShouldMigrateV4OnMountFn')
      .mockResolvedValue(true);
    const checkMigrationCompleted = jest
      .spyOn(service, 'checkMigrationCompleted')
      .mockResolvedValue(false);
    const saveAutoStartState = jest
      .spyOn(v4migrationPersistAtom, 'set')
      .mockResolvedValue(undefined);
    jest.spyOn(localDb, 'isPasswordSet').mockResolvedValue(true);
    jest.spyOn(localDb, 'getAllWallets').mockResolvedValue({
      wallets: [{ id: WALLET_TYPE_IMPORTED } as IDBWallet],
    });
    const getAllAccounts = jest
      .spyOn(localDb, 'getAllAccounts')
      .mockResolvedValue({ accounts: [] });
    return {
      service,
      checkMigrationCompleted,
      saveAutoStartState,
      getAllAccounts,
    };
  }

  it('keeps auto-migration eligible when the passcode is the only new data', async () => {
    const { service, saveAutoStartState } = setUpAutoStartCheck();

    await expect(service.checkShouldMigrateV4OnMount()).resolves.toBe(true);
    expect(saveAutoStartState).not.toHaveBeenCalled();
  });

  it('disables auto-migration after an account has been imported', async () => {
    const { service, getAllAccounts, saveAutoStartState } =
      setUpAutoStartCheck();
    getAllAccounts.mockResolvedValue({
      accounts: [{ id: 'imported--60--test' } as IDBAccount],
    });

    await expect(service.checkShouldMigrateV4OnMount()).resolves.toBe(false);
    expect(saveAutoStartState).toHaveBeenCalledTimes(1);
  });

  it('disables auto-migration when migration has already been recorded', async () => {
    const { service, checkMigrationCompleted, saveAutoStartState } =
      setUpAutoStartCheck();
    checkMigrationCompleted.mockResolvedValue(true);

    await expect(service.checkShouldMigrateV4OnMount()).resolves.toBe(false);
    expect(saveAutoStartState).toHaveBeenCalledTimes(1);
  });

  it('exports stage counts without account data or exception messages', async () => {
    const service = createService();
    await service.clearV4MigrationLogs();
    jest.spyOn(localDb, 'getAllWallets').mockResolvedValue({ wallets: [] });
    jest
      .spyOn(localDb, 'getAllAccounts')
      .mockResolvedValueOnce({
        accounts: [
          {
            id: 'test-account',
            address: 'test-address',
            xpub: 'test-xpub',
          } as IDBAccount,
        ],
      })
      .mockRejectedValueOnce(new Error('Lookup failed for test-address'));

    try {
      await expect(service.checkV5HasUserData()).resolves.toBe(true);
      await expect(service.checkV5HasUserData()).resolves.toBe(false);
      await expect(service.getV4MigrationLogs()).resolves.toEqual({
        stages: { eligibility: { started: 2, succeeded: 1, failed: 1 } },
      });
    } finally {
      await service.clearV4MigrationLogs();
    }

    await expect(service.getV4MigrationLogs()).resolves.toEqual({ stages: {} });
  });

  it.each([false, true])(
    'only applies V4 security settings when the old passcode was adopted (%s)',
    async (adoptedV4Password) => {
      const setTheme = jest.fn().mockResolvedValue(undefined);
      const setAppLockDuration = jest.fn().mockResolvedValue(undefined);
      const setBiologyAuthSwitchOn = jest.fn().mockResolvedValue(undefined);
      const setProtectCreateTransaction = jest
        .fn()
        .mockResolvedValue(undefined);
      const setProtectCreateOrRemoveWallet = jest
        .fn()
        .mockResolvedValue(undefined);
      const service = new ServiceV4Migration({
        backgroundApi: {
          serviceSetting: {
            setTheme,
            getBiologyAuthSwitchOn: jest.fn().mockResolvedValue(false),
            setBiologyAuthSwitchOn,
            setProtectCreateTransaction,
            setProtectCreateOrRemoveWallet,
          },
          servicePassword: { setAppLockDuration },
        },
      });
      const v4ReduxDb = service.migrationSettings.v4dbHubs.v4reduxDb;
      jest.replaceProperty(
        v4ReduxDb,
        'reduxData',
        Promise.resolve(
          v4ReduxDb.parseReduxData({
            settings: JSON.stringify({
              theme: 'dark',
              enableLocalAuthentication: true,
              enableAppLock: true,
              appLockDuration: 60,
              validationSetting: { Payment: false, Wallet: false },
            }),
            contacts: 'null',
            discover: 'null',
            cloudBackup: 'null',
            tokens: 'null',
          }),
        ),
      );

      jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      jest.spyOn(v4migrationAtom, 'set').mockResolvedValue(undefined);
      jest.spyOn(v4migrationPersistAtom, 'get').mockResolvedValue({
        v4migrationAutoStartDisabled: false,
        v4migrationAutoStartCount: 1,
        downgradeWarningConfirmed: true,
      });
      const persistMigration = jest
        .spyOn(v4migrationPersistAtom, 'set')
        .mockResolvedValue(undefined);
      jest
        .spyOn(service.migrationHistory, 'migrateLocalPendingTxs')
        .mockResolvedValue(undefined);
      jest
        .spyOn(service.migrationAccount, 'migrateV4PasswordToV5')
        .mockResolvedValue(adoptedV4Password);
      const convertSecurePassword = jest
        .spyOn(service.migrationSecurePassword, 'convertV4SecurePasswordToV5')
        .mockResolvedValue(true);
      const writeSecurePassword = jest
        .spyOn(service.migrationSecurePassword, 'writeSecurePasswordToV5')
        .mockResolvedValue(undefined);
      jest.spyOn(service, 'shouldMigratePassword').mockResolvedValue({
        isV4PasswordSet: false,
        isV4AddressBookAvailable: false,
        shouldMigratePassword: false,
      });
      jest
        .spyOn(service.migrationAccount, 'getV4Wallets')
        .mockResolvedValue([]);
      jest
        .spyOn(service.migrationAccount, 'buildV4WalletsForBackup')
        .mockResolvedValue([]);

      await expect(
        service.prepareMigration({ isAutoStartOnMount: true }),
      ).resolves.toMatchObject({
        migrateV4SecurePasswordOk: adoptedV4Password,
      });
      expect(convertSecurePassword).toHaveBeenCalledTimes(
        Number(adoptedV4Password),
      );

      await expect(service.startV4MigrationFlow()).resolves.toBeDefined();
      expect(persistMigration).toHaveBeenCalledTimes(1);
      expect(setTheme).toHaveBeenCalledWith('dark');
      expect(setBiologyAuthSwitchOn.mock.calls).toEqual(
        adoptedV4Password ? [[true]] : [],
      );
      expect(setAppLockDuration.mock.calls).toEqual(
        adoptedV4Password ? [[60]] : [],
      );
      expect(setProtectCreateTransaction.mock.calls).toEqual(
        adoptedV4Password ? [[false]] : [],
      );
      expect(setProtectCreateOrRemoveWallet.mock.calls).toEqual(
        adoptedV4Password ? [[false]] : [],
      );
      expect(writeSecurePassword).toHaveBeenCalledTimes(
        Number(adoptedV4Password),
      );
    },
  );
});
