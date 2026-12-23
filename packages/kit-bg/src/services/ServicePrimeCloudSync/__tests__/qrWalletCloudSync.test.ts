import {
  DEV_UNKNOWN_AVATAR_DEVICE_ID,
  WALLET_TYPE_QR,
} from '@onekeyhq/shared/src/consts/dbConsts';
import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import type { ICloudSyncCredential } from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import {
  INDEXED_DB_VERSION,
  REALM_DB_VERSION,
} from '../../../dbs/local/consts';
import { buildOnlyCheckLocalDataTypes } from '../cloudSyncCheckUtils';
import { CloudSyncFlowManagerQrWallet } from '../CloudSyncFlowManager/CloudSyncFlowManagerQrWallet';
import { CloudSyncFlowManagerWallet } from '../CloudSyncFlowManager/CloudSyncFlowManagerWallet';
import { getWalletAccountsV4KeyInfoForWallet } from '../walletAccountsV4';

import type {
  IDBCloudSyncItem,
  IDBDevice,
  IDBWallet,
} from '../../../dbs/local/types';

const TEST_XFP = `12345678--${'a'.repeat(111)}`;

const TEST_CREDENTIAL: ICloudSyncCredential = {
  primeAccountSalt: '',
  securityPasswordR1: '',
  masterPasswordUUID: '',
  keylessCredential: {
    keylessWalletId: 'hd-keyless-1',
    signingPrivateKey: '',
    signingPublicKey: '',
    encryptionKey: '11'.repeat(32),
    pwdHash: 'keyless-qr-retired-test',
  },
};

function makeQrDevice(overrides: Partial<IDBDevice> = {}): IDBDevice {
  return {
    id: 'device-qr-1',
    name: 'OneKey Pro',
    connectId: '',
    uuid: 'uuid-qr-1',
    deviceId: 'pro-device-id-1',
    deviceType: 'pro',
    vendor: EHardwareVendor.onekey,
    features: '{}',
    settingsRaw: '',
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  } as unknown as IDBDevice;
}

function makeQrWallet(overrides: Partial<IDBWallet> = {}): IDBWallet {
  return {
    id: 'qr-1',
    name: 'My Pro QR',
    type: WALLET_TYPE_QR,
    associatedDevice: 'device-qr-1',
    xfp: TEST_XFP,
    passphraseState: '',
    backuped: true,
    accounts: [],
    nextIds: {},
    walletNo: 1,
    isMocked: false,
    isTemp: false,
    ...overrides,
  } as unknown as IDBWallet;
}

describe('QR Wallet Cloud Sync retirement (OK-69412)', () => {
  it('keeps DB schema version unchanged and puts QrWallet, Account, and IndexedAccount into FULL_DB_CHECK_LOCAL_DATA_TYPES', () => {
    expect(INDEXED_DB_VERSION).toBe(21);
    expect(REALM_DB_VERSION).toBe(21);
    const fullCheckLocalTypes = buildOnlyCheckLocalDataTypes({
      isFullDBChecking: true,
    });
    expect(fullCheckLocalTypes).toContain(EPrimeCloudSyncDataType.Lock);
    expect(fullCheckLocalTypes).toContain(EPrimeCloudSyncDataType.Wallet);
    expect(fullCheckLocalTypes).toContain(EPrimeCloudSyncDataType.Account);
    expect(fullCheckLocalTypes).toContain(
      EPrimeCloudSyncDataType.IndexedAccount,
    );
    expect(fullCheckLocalTypes).toContain(EPrimeCloudSyncDataType.QrWallet);
  });

  it('retires QrWallet cross-device wallet creation sync (isSupportSync=false, buildInitSyncDBItems=[], syncToScene=no-op)', async () => {
    const applyCloudSyncQrWalletItem = jest.fn();
    const qrWalletManager = new CloudSyncFlowManagerQrWallet({
      backgroundApi: {
        localDb: { applyCloudSyncQrWalletItem },
      } as any,
    });
    const device = makeQrDevice();
    const wallet = makeQrWallet();

    await expect(
      qrWalletManager.isSupportSync({
        targetId: wallet.id,
        dataType: EPrimeCloudSyncDataType.QrWallet,
        wallet: { ...wallet, avatarInfo: undefined },
        dbDevice: device,
      }),
    ).resolves.toBe(false);

    await expect(
      qrWalletManager.buildInitSyncDBItems({
        dbRecords: [wallet],
        allDevices: [device],
        initDataTime: undefined,
        syncCredential: TEST_CREDENTIAL,
      }),
    ).resolves.toEqual([]);

    const onQrWalletsMaterialized = jest.fn();
    const onQrWalletsChanged = jest.fn();
    await qrWalletManager.syncToScene({
      syncCredential: TEST_CREDENTIAL,
      items: [
        {
          id: 'qr-item-1',
          dataType: EPrimeCloudSyncDataType.QrWallet,
          data: 'deadbeef',
          dataTime: 1000,
          isDeleted: false,
          pwdHash: TEST_CREDENTIAL.keylessCredential!.pwdHash,
          rawKey: '',
          rawData: '',
          localSceneUpdated: false,
          serverUploaded: true,
        } as IDBCloudSyncItem,
      ],
      onQrWalletsMaterialized,
      onQrWalletsChanged,
    });
    expect(applyCloudSyncQrWalletItem).not.toHaveBeenCalled();
    expect(onQrWalletsMaterialized).not.toHaveBeenCalled();
    expect(onQrWalletsChanged).not.toHaveBeenCalled();
  });

  it('retains Wallet name/avatar sync and deterministic wallet-accounts-v4 key for locally existing QR wallets', async () => {
    const walletManager = new CloudSyncFlowManagerWallet({
      backgroundApi: {} as any,
    });
    const device = makeQrDevice();
    const wallet = makeQrWallet();
    const qaDevice = makeQrDevice({ deviceId: DEV_UNKNOWN_AVATAR_DEVICE_ID });

    await expect(
      walletManager.isSupportSync({
        targetId: wallet.id,
        dataType: EPrimeCloudSyncDataType.Wallet,
        wallet: { ...wallet, avatarInfo: undefined },
        dbDevice: device,
      }),
    ).resolves.toBe(true);

    await expect(
      walletManager.isSupportSync({
        targetId: wallet.id,
        dataType: EPrimeCloudSyncDataType.Wallet,
        wallet: { ...wallet, avatarInfo: undefined },
        dbDevice: qaDevice,
      }),
    ).resolves.toBe(false);

    const v4KeyInfo = getWalletAccountsV4KeyInfoForWallet(wallet);
    expect(v4KeyInfo?.rawKey).toBe(
      `Account >> wallet-accounts-v4 >> qr__${TEST_XFP}__false`,
    );
  });
});
