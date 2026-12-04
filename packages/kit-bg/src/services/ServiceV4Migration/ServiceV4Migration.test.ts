import {
  DB_MAIN_CONTEXT_ID,
  WALLET_TYPE_IMPORTED,
} from '@onekeyhq/shared/src/consts/dbConsts';
import { PasswordPromptDialogCancel } from '@onekeyhq/shared/src/errors/errors/appErrors';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import localDb from '../../dbs/local/localDb';
import {
  passwordAtomInitialValue,
  passwordPersistAtom,
} from '../../states/jotai/atoms/passwordLock';
import {
  settingsAtomInitialValue,
  settingsPersistAtom,
} from '../../states/jotai/atoms/settings';
import {
  v4migrationAtom,
  v4migrationPersistAtom,
} from '../../states/jotai/atoms/v4migration';
import { biologyAuthUtils } from '../ServicePassword/biologyAuthUtils';

import ServiceV4Migration from './ServiceV4Migration';

import type { IDBAccount, IDBWallet } from '../../dbs/local/types';
import type { IPasswordPersistAtom } from '../../states/jotai/atoms/passwordLock';
import type { ISettingsPersistAtom } from '../../states/jotai/atoms/settings';
import type { IV4MigrationPersistAtom } from '../../states/jotai/atoms/v4migration';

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

  it.each([
    { scenario: 'existing', configured: false, legacyBiometrics: true },
    { scenario: 'existing', configured: true, legacyBiometrics: true },
    { scenario: 'first', configured: false, legacyBiometrics: true },
    { scenario: 'retry', configured: false, legacyBiometrics: false },
  ])(
    'preserves V5 choices and carries forward untouched protections ($scenario, configured=$configured)',
    async ({ scenario, configured, legacyBiometrics }) => {
      const isLegacyPasscode = scenario !== 'existing';
      const setTheme = jest.fn().mockResolvedValue(undefined);
      const promptPasswordVerify = jest
        .fn()
        .mockResolvedValue({ password: 'synthetic-password-response' });
      if (scenario === 'retry') {
        promptPasswordVerify.mockRejectedValueOnce(
          new PasswordPromptDialogCancel(),
        );
      }
      const service = new ServiceV4Migration({
        backgroundApi: {
          serviceSetting: { setTheme },
          servicePassword: {
            promptPasswordVerify,
            unLockApp: jest.fn().mockResolvedValue(undefined),
            getCachedPassword: jest
              .fn()
              .mockResolvedValue('synthetic-password-response'),
          },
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
              enableLocalAuthentication: legacyBiometrics,
              enableAppLock: true,
              appLockDuration: 60,
              validationSetting: { Payment: true, Wallet: true },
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
      let migrationState: IV4MigrationPersistAtom = {
        v4migrationAutoStartDisabled: false,
        v4migrationAutoStartCount: 1,
        downgradeWarningConfirmed: true,
        v4PasswordAdopted: false,
      };
      let settings: ISettingsPersistAtom = {
        ...settingsAtomInitialValue,
        isBiologyAuthSwitchOn: isLegacyPasscode,
        isBiologyAuthConfigured: configured,
        isProtectCreateTransactionConfigured: configured,
        isProtectCreateOrRemoveWalletConfigured: configured,
      };
      let passwordSettings: IPasswordPersistAtom = {
        ...passwordAtomInitialValue,
        isAppLockDurationConfigured: configured,
      };
      jest
        .spyOn(v4migrationPersistAtom, 'get')
        .mockImplementation(() => Promise.resolve(migrationState));
      jest.spyOn(v4migrationPersistAtom, 'set').mockImplementation((update) => {
        migrationState =
          typeof update === 'function' ? update(migrationState) : update;
        return Promise.resolve();
      });
      jest.spyOn(settingsPersistAtom, 'set').mockImplementation((update) => {
        settings = typeof update === 'function' ? update(settings) : update;
        return Promise.resolve();
      });
      jest
        .spyOn(settingsPersistAtom, 'get')
        .mockImplementation(() => Promise.resolve(settings));
      jest.spyOn(passwordPersistAtom, 'set').mockImplementation((update) => {
        passwordSettings =
          typeof update === 'function' ? update(passwordSettings) : update;
        return Promise.resolve();
      });
      jest
        .spyOn(service.migrationHistory, 'migrateLocalPendingTxs')
        .mockResolvedValue(undefined);
      jest
        .spyOn(service.migrationAccount, 'getV4LocalDbContext')
        .mockResolvedValue({
          id: DB_MAIN_CONTEXT_ID,
          nextHD: 1,
          verifyString: 'legacy-verifier-fixture',
          backupUUID: '',
        });
      const adoptVerifier = jest
        .spyOn(localDb, 'adoptV4PasswordVerifier')
        .mockResolvedValue('unchanged');
      if (isLegacyPasscode) {
        adoptVerifier.mockResolvedValueOnce('adopted');
      }
      const convertSecurePassword = jest
        .spyOn(service.migrationSecurePassword, 'convertV4SecurePasswordToV5')
        .mockResolvedValue(true);
      const saveSecurePassword = jest
        .spyOn(biologyAuthUtils, 'savePassword')
        .mockResolvedValue(undefined);
      jest.spyOn(service, 'shouldMigratePassword').mockResolvedValue({
        isV4PasswordSet: true,
        isV4AddressBookAvailable: false,
        shouldMigratePassword: true,
      });
      jest
        .spyOn(service, 'verifyV4PasswordEqualToV5')
        .mockResolvedValue(isLegacyPasscode);
      jest
        .spyOn(service.migrationAccount, 'getV4Wallets')
        .mockResolvedValue([]);
      jest
        .spyOn(service.migrationAccount, 'buildV4WalletsForBackup')
        .mockResolvedValue([]);

      if (scenario === 'retry') {
        await expect(
          service.prepareMigration({ isAutoStartOnMount: true }),
        ).rejects.toBeInstanceOf(PasswordPromptDialogCancel);
        expect(migrationState.v4PasswordAdopted).toBe(true);
      }

      await expect(
        service.prepareMigration({ isAutoStartOnMount: true }),
      ).resolves.toMatchObject({ migrateV4PasswordOk: isLegacyPasscode });
      expect(convertSecurePassword).toHaveBeenCalledTimes(
        Number(isLegacyPasscode),
      );

      await expect(service.startV4MigrationFlow()).resolves.toBeDefined();
      expect(migrationState).toMatchObject({
        v4migrationAutoStartDisabled: true,
        v4PasswordAdopted: false,
      });
      expect(setTheme).toHaveBeenCalledWith('dark');
      expect(settings).toMatchObject({
        isBiologyAuthSwitchOn: isLegacyPasscode && legacyBiometrics,
        protectCreateTransaction: !configured,
        protectCreateOrRemoveWallet: !configured,
      });
      expect(passwordSettings.appLockDuration).toBe(
        configured ? passwordAtomInitialValue.appLockDuration : 60,
      );
      expect(saveSecurePassword).toHaveBeenCalledTimes(
        Number(isLegacyPasscode && legacyBiometrics),
      );
    },
  );
});
