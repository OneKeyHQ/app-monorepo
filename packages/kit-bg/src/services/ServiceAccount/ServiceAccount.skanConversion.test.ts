import {
  WALLET_TYPE_HD,
  WALLET_TYPE_QR,
} from '@onekeyhq/shared/src/consts/dbConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import {
  ESkanMilestone,
  markSkanMilestones,
} from '@onekeyhq/shared/src/modules/SkanConversion';
import type { IPrimeTransferPublicData } from '@onekeyhq/shared/types/prime/primeTransferTypes';

import localDb from '../../dbs/local/localDb';

import ServiceAccount from './ServiceAccount';

import type { IDBCreateQRWalletParams, IDBWallet } from '../../dbs/local/types';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('@onekeyhq/shared/src/modules/SkanConversion', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/shared/src/modules/SkanConversion')
  >('@onekeyhq/shared/src/modules/SkanConversion'),
  markSkanMilestones: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    createQrWallet: jest.fn(),
    updateWalletsBackupStatus: jest.fn(),
  },
}));

function makeWallet(
  fields: Partial<IDBWallet> & Pick<IDBWallet, 'id'>,
): IDBWallet {
  return {
    name: 'Test wallet',
    type: WALLET_TYPE_HD,
    backuped: false,
    accounts: [],
    nextIds: {},
    walletNo: 1,
    ...fields,
  };
}

function makePublicData(...fingerprints: string[]): IPrimeTransferPublicData {
  return {
    dataTime: 0,
    totalWalletsCount: fingerprints.length,
    totalAccountsCount: 0,
    walletDetails: fingerprints.map((walletXfp) => ({
      name: 'Test wallet',
      avatar: 'bear',
      accountsCount: 0,
      walletXfp,
    })),
  };
}

describe('ServiceAccount SKAN milestones', () => {
  const persistBackupStatus = jest.spyOn(localDb, 'updateWalletsBackupStatus');
  const persistQrWallet = jest.spyOn(localDb, 'createQrWallet');
  let service: ServiceAccount;
  let emit: jest.SpiedFunction<typeof appEventBus.emit>;

  beforeEach(() => {
    jest.clearAllMocks();
    persistBackupStatus.mockReset();
    persistQrWallet.mockReset();
    service = Object.create(ServiceAccount.prototype) as ServiceAccount;
    emit = jest.spyOn(appEventBus, 'emit').mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('verified cloud backup', () => {
    const backupCompleted = ESkanMilestone.BackupCompleted;

    function mockWallets(wallets: IDBWallet[]) {
      jest.spyOn(service, 'getWallets').mockImplementation(async () => ({
        wallets: wallets.map((wallet) => ({ ...wallet })),
      }));
      jest
        .spyOn(service, 'getWalletSafe')
        .mockImplementation(async ({ walletId }) => {
          const wallet = wallets.find(({ id }) => id === walletId);
          return wallet && { ...wallet };
        });
      const persist: typeof localDb.updateWalletsBackupStatus = async (
        updates,
      ) => {
        wallets.forEach((wallet) => {
          const status = updates[wallet.id]?.isBackedUp;
          if (status !== undefined) {
            Object.assign(wallet, { backuped: status });
          }
        });
      };
      persistBackupStatus.mockImplementation(persist);
      return persist;
    }

    it('submits one milestone after persisting all newly backed-up HD wallets', async () => {
      const walletA = makeWallet({ id: 'hd-a', xfp: 'xfp-a' });
      const walletB = makeWallet({ id: 'hd-b', xfp: 'xfp-b' });
      const unrelated = makeWallet({ id: 'hd-c', xfp: 'xfp-c' });
      const persist = mockWallets([walletA, walletB, unrelated]);
      persistBackupStatus.mockImplementationOnce(async (updates) => {
        await Promise.resolve();
        expect(markSkanMilestones).not.toHaveBeenCalled();
        expect(emit).not.toHaveBeenCalled();
        await persist(updates);
      });

      await service.updateHdWalletsBackedUpStatusForCloudBackup({
        publicData: makePublicData('xfp-a', 'xfp-b'),
      });

      expect(persistBackupStatus).toHaveBeenCalledWith({
        'hd-a': { isBackedUp: true },
        'hd-b': { isBackedUp: true },
      });
      expect(walletA.backuped).toBe(true);
      expect(walletB.backuped).toBe(true);
      expect(unrelated.backuped).toBe(false);
      expect(markSkanMilestones).toHaveBeenCalledTimes(1);
      expect(markSkanMilestones).toHaveBeenCalledWith(backupCompleted);
      expect(emit).toHaveBeenCalledWith(
        EAppEventBusNames.WalletUpdate,
        undefined,
      );
    });

    it('does not resubmit for a repeated cloud backup or a subsequent manual confirmation', async () => {
      const wallet = makeWallet({ id: 'hd-a', xfp: 'xfp-a' });
      mockWallets([wallet]);
      const params = { publicData: makePublicData('xfp-a') };

      await service.updateHdWalletsBackedUpStatusForCloudBackup(params);
      expect(wallet.backuped).toBe(true);
      await service.updateHdWalletsBackedUpStatusForCloudBackup(params);
      await service.updateWalletBackupStatus({
        walletId: wallet.id,
        isBackedUp: true,
      });

      expect(markSkanMilestones).toHaveBeenCalledTimes(1);
      expect(markSkanMilestones).toHaveBeenCalledWith(backupCompleted);
    });

    it.each([undefined, makePublicData()])(
      'skips persistence and attribution for empty backup data (%p)',
      async (publicData) => {
        await service.updateHdWalletsBackedUpStatusForCloudBackup({
          publicData,
        });
        expect(persistBackupStatus).not.toHaveBeenCalled();
        expect(markSkanMilestones).not.toHaveBeenCalled();
        expect(emit).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['different fingerprint', { xfp: 'xfp-b' }],
      ['missing fingerprint', { xfp: undefined }],
      ['non-HD wallet', { xfp: 'xfp-a', type: WALLET_TYPE_QR }],
      ['already backed up', { xfp: 'xfp-a', backuped: true }],
    ] as const)('skips attribution for a %s', async (_scenario, fields) => {
      mockWallets([makeWallet({ id: 'wallet-a', ...fields })]);
      await service.updateHdWalletsBackedUpStatusForCloudBackup({
        publicData: makePublicData('xfp-a'),
      });
      expect(persistBackupStatus).toHaveBeenCalledWith({});
      expect(markSkanMilestones).not.toHaveBeenCalled();
      expect(emit).not.toHaveBeenCalled();
    });

    it('does not report a failed cloud backup write and still reports a later manual confirmation', async () => {
      const wallet = makeWallet({ id: 'hd-a', xfp: 'xfp-a' });
      mockWallets([wallet]);
      persistBackupStatus.mockRejectedValueOnce(new Error('write failed'));

      await expect(
        service.updateHdWalletsBackedUpStatusForCloudBackup({
          publicData: makePublicData('xfp-a'),
        }),
      ).rejects.toThrow('write failed');
      expect(wallet.backuped).toBe(false);
      expect(markSkanMilestones).not.toHaveBeenCalled();
      expect(emit).not.toHaveBeenCalled();

      await service.updateWalletBackupStatus({
        walletId: wallet.id,
        isBackedUp: true,
      });
      expect(markSkanMilestones).toHaveBeenCalledTimes(1);
      expect(markSkanMilestones).toHaveBeenCalledWith(backupCompleted);
    });
  });

  describe('QR hardware wallets', () => {
    const qrDevice: IDBCreateQRWalletParams['qrDevice'] = {
      deviceId: 'qr-device',
      name: 'OneKey Pro',
      xfp: 'qr-xfp',
      version: '1',
      buildBy: 'multiAccounts',
    };
    const activationMilestones = [
      ESkanMilestone.WalletActivated,
      ESkanMilestone.HardwareWalletConnected,
    ];

    it.each([
      ['first connection', undefined],
      ['hidden wallet with a simulated parent', '1234abcd'],
    ] as const)(
      'submits both milestones together for a %s',
      async (_scenario, passphraseState) => {
        const name = passphraseState
          ? `${qrDevice.name}-${passphraseState}`
          : qrDevice.name;
        const result = {
          wallet: makeWallet({
            id: 'qr-wallet',
            type: WALLET_TYPE_QR,
            isMocked: false,
            passphraseState,
          }),
          indexedAccount: undefined,
          device: undefined,
          isOverrideWallet: false,
        };
        persistQrWallet.mockImplementationOnce(async () => {
          await Promise.resolve();
          expect(markSkanMilestones).not.toHaveBeenCalled();
          return result;
        });

        await expect(
          service.createQrWallet({
            qrDevice: { ...qrDevice, name },
            airGapAccounts: [],
          }),
        ).resolves.toBe(result);
        expect(persistQrWallet).toHaveBeenCalledTimes(1);
        expect(markSkanMilestones).toHaveBeenCalledTimes(1);
        expect(markSkanMilestones).toHaveBeenCalledWith(
          ...activationMilestones,
        );
        expect(emit).toHaveBeenCalledWith(
          EAppEventBusNames.WalletUpdate,
          undefined,
        );
      },
    );

    it('reports a simulated wallet only when it becomes a real QR wallet', async () => {
      const wallet = makeWallet({
        id: 'qr-wallet',
        type: WALLET_TYPE_QR,
        isMocked: true,
      });
      const result = {
        wallet,
        indexedAccount: undefined,
        device: undefined,
        isOverrideWallet: false,
      };
      persistQrWallet.mockResolvedValueOnce(result).mockResolvedValueOnce({
        ...result,
        wallet: { ...wallet, isMocked: false },
      });

      await service.createQrWallet({
        qrDevice,
        airGapAccounts: [],
        isMockedStandardHwWallet: true,
      });
      expect(markSkanMilestones).not.toHaveBeenCalled();

      await service.createQrWallet({ qrDevice, airGapAccounts: [] });
      expect(markSkanMilestones).toHaveBeenCalledTimes(1);
      expect(markSkanMilestones).toHaveBeenCalledWith(...activationMilestones);
    });

    it.each([
      ['a development simulation', true, true, false],
      ['a persisted simulated wallet', false, true, false],
      ['an account added to an existing real wallet', false, false, true],
    ] as const)(
      'does not report activation for %s',
      async (
        _scenario,
        isMockedStandardHwWallet,
        isMocked,
        isOverrideWallet,
      ) => {
        persistQrWallet.mockResolvedValue({
          wallet: makeWallet({
            id: 'qr-wallet',
            type: WALLET_TYPE_QR,
            isMocked,
          }),
          indexedAccount: undefined,
          device: undefined,
          isOverrideWallet,
        });

        await service.createQrWallet({
          qrDevice,
          airGapAccounts: [],
          isMockedStandardHwWallet,
        });
        expect(markSkanMilestones).not.toHaveBeenCalled();
        expect(emit).toHaveBeenCalledWith(
          EAppEventBusNames.WalletUpdate,
          undefined,
        );
      },
    );

    it('does not report activation or emit a wallet update when creation fails', async () => {
      persistQrWallet.mockRejectedValueOnce(new Error('creation failed'));
      await expect(
        service.createQrWallet({ qrDevice, airGapAccounts: [] }),
      ).rejects.toThrow('creation failed');
      expect(markSkanMilestones).not.toHaveBeenCalled();
      expect(emit).not.toHaveBeenCalled();
    });
  });
});
