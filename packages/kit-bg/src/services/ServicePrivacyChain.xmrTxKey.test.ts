// cspell:ignore randMult
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import { EHardwareCallContext } from '@onekeyhq/shared/types/device';

import { SimpleDbEntityPrivacyChainXmrSent } from '../dbs/simple/entity/SimpleDbEntityPrivacyChainXmrSent';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators');

const mockGetVault = jest.fn();
jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    getChainOnlyVault: jest.fn(),
    getVault: mockGetVault,
  },
}));
jest.mock('../vaults/settings', () => ({
  getVaultSettings: jest.fn(),
}));
jest.mock('../states/jotai/atoms', () => ({
  privacyChainAtom: { set: jest.fn(async () => undefined) },
}));

const ServicePrivacyChain = require('./ServicePrivacyChain')
  .default as typeof import('./ServicePrivacyChain').default;

const XMR_NETWORK_ID = 'xmr--0';
const HD_ACCOUNT_ID = "hd-1--m/44'/128'/0'";
const HW_ACCOUNT_ID = "hw-1--m/44'/128'/0'";
const TXID = 'ab'.repeat(32);
const SOFTWARE_KEYS = {
  txKey: '22'.repeat(32),
  additionalTxKeys: ['33'.repeat(32)],
};
const DEVICE_MATERIAL = {
  salt: '11'.repeat(32),
  randMult: '12'.repeat(32),
  txEncKeys: 'cd'.repeat(76),
  txPrefixHash: '56'.repeat(32),
};

function createXmrSentDb() {
  const storage = createMemoryStorage(null);
  const entity = new SimpleDbEntityPrivacyChainXmrSent();
  Reflect.set(entity, 'appStorage', storage);
  return entity;
}

function createService() {
  const privacyChainXmrSent = createXmrSentDb();
  const deviceParams = {
    dbDevice: { connectId: 'connect-1', deviceId: 'device-1' },
    deviceCommonParams: {},
  };
  const getWalletDeviceParams = jest.fn(async () => deviceParams);
  const withHardwareProcessing = jest.fn(async (fn: () => Promise<unknown>) =>
    fn(),
  );
  const backgroundApi = {
    simpleDb: {
      privacyChainXmrSent,
    },
    serviceAccount: {
      getWalletDeviceParams,
    },
    serviceHardwareUI: {
      withHardwareProcessing,
    },
  };
  const service = Object.assign(
    Object.create(ServicePrivacyChain.prototype) as object,
    { backgroundApi },
  ) as unknown as InstanceType<typeof ServicePrivacyChain>;
  return {
    service,
    privacyChainXmrSent,
    deviceParams,
    getWalletDeviceParams,
    withHardwareProcessing,
  };
}

describe('ServicePrivacyChain XMR tx keys', () => {
  beforeEach(() => {
    mockGetVault.mockReset();
  });

  it('returns status none for non-XMR networks, empty inputs, or missing records', async () => {
    const { service, withHardwareProcessing } = createService();

    await expect(
      service.getXmrSentTxKeyStatus({
        networkId: 'evm--1',
        accountId: HD_ACCOUNT_ID,
        txid: TXID,
      }),
    ).resolves.toEqual({ status: 'none' });

    await expect(
      service.getXmrSentTxKeyStatus({
        networkId: XMR_NETWORK_ID,
        accountId: HD_ACCOUNT_ID,
        txid: '   ',
      }),
    ).resolves.toEqual({ status: 'none' });

    await expect(
      service.getXmrSentTxKeyStatus({
        networkId: XMR_NETWORK_ID,
        accountId: HD_ACCOUNT_ID,
        txid: TXID,
      }),
    ).resolves.toEqual({ status: 'none' });

    expect(withHardwareProcessing).not.toHaveBeenCalled();
  });

  it('returns software tx keys directly without touching hardware', async () => {
    const { service, privacyChainXmrSent, withHardwareProcessing } =
      createService();
    await privacyChainXmrSent.recordXmrSent({
      accountId: HD_ACCOUNT_ID,
      txid: TXID,
      recipient: '4recipient',
      txKeys: SOFTWARE_KEYS,
    });

    await expect(
      service.getXmrSentTxKeyStatus({
        networkId: XMR_NETWORK_ID,
        accountId: HD_ACCOUNT_ID,
        txid: TXID.toUpperCase(),
      }),
    ).resolves.toEqual({
      status: 'available',
      ...SOFTWARE_KEYS,
    });

    expect(withHardwareProcessing).not.toHaveBeenCalled();
  });

  it('reports requiresDevice for hardware records without prompting hardware on read', async () => {
    const {
      service,
      privacyChainXmrSent,
      getWalletDeviceParams,
      withHardwareProcessing,
    } = createService();
    await privacyChainXmrSent.recordXmrSent({
      accountId: HW_ACCOUNT_ID,
      txid: TXID,
      recipient: '4recipient',
      txKeys: { device: DEVICE_MATERIAL },
    });

    await expect(
      service.getXmrSentTxKeyStatus({
        networkId: XMR_NETWORK_ID,
        accountId: HW_ACCOUNT_ID,
        txid: TXID,
      }),
    ).resolves.toEqual({ status: 'requiresDevice' });

    expect(getWalletDeviceParams).not.toHaveBeenCalled();
    expect(withHardwareProcessing).not.toHaveBeenCalled();
  });

  it('reveals hardware tx keys ephemerally via withHardwareProcessing and keeps sealed storage intact', async () => {
    const {
      service,
      privacyChainXmrSent,
      deviceParams,
      getWalletDeviceParams,
      withHardwareProcessing,
    } = createService();
    await privacyChainXmrSent.recordXmrSent({
      accountId: HW_ACCOUNT_ID,
      txid: TXID,
      recipient: '4recipient',
      txKeys: { device: DEVICE_MATERIAL },
    });

    const revealed = {
      txKey: '99'.repeat(32),
      additionalTxKeys: [],
    };
    const xmrGetTxKeysFromDevice = jest.fn(async () => revealed);
    mockGetVault.mockResolvedValue({ xmrGetTxKeysFromDevice });

    await expect(
      service.revealXmrHardwareTxKeys({
        networkId: XMR_NETWORK_ID,
        accountId: HW_ACCOUNT_ID,
        txid: TXID.toUpperCase(),
      }),
    ).resolves.toEqual(revealed);

    expect(getWalletDeviceParams).toHaveBeenCalledWith({
      walletId: 'hw-1',
      hardwareCallContext: EHardwareCallContext.USER_INTERACTION,
    });
    expect(withHardwareProcessing).toHaveBeenCalledWith(expect.any(Function), {
      deviceParams,
      debugMethodName: 'privacyChain.revealXmrTxKeys',
    });
    expect(xmrGetTxKeysFromDevice).toHaveBeenCalledWith({
      deviceParams,
      deviceMaterial: DEVICE_MATERIAL,
    });
    // Plaintext hardware tx keys must never be written back to SimpleDb.
    await expect(
      privacyChainXmrSent.getXmrSentTxKeys({
        accountId: HW_ACCOUNT_ID,
        txid: TXID,
      }),
    ).resolves.toEqual({ device: DEVICE_MATERIAL });
  });
});
