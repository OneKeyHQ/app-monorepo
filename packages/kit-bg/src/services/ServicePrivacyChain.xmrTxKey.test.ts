// cspell:ignore randMult
import { createMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import { EHardwareCallContext } from '@onekeyhq/shared/types/device';

import { SimpleDbEntityPrivacyChainXmrSent } from '../dbs/simple/entity/SimpleDbEntityPrivacyChainXmrSent';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators');
const mockGetVault = jest.fn();
jest.mock('../vaults/factory', () => ({
  vaultFactory: { getChainOnlyVault: jest.fn(), getVault: mockGetVault },
}));
jest.mock('../vaults/settings', () => ({ getVaultSettings: jest.fn() }));
jest.mock('../states/jotai/atoms', () => ({
  privacyChainAtom: { set: jest.fn(async () => undefined) },
}));

const ServicePrivacyChain = require('./ServicePrivacyChain')
  .default as typeof import('./ServicePrivacyChain').default;

const NET = 'xmr--0';
const HD = "hd-1--m/44'/128'/0'";
const HW = "hw-1--m/44'/128'/0'";
const TXID = 'ab'.repeat(32);
const SOFT_KEYS = {
  txKey: '22'.repeat(32),
  additionalTxKeys: ['33'.repeat(32)],
};
const DEVICE = {
  salt: '11'.repeat(32),
  randMult: '12'.repeat(32),
  txEncKeys: 'cd'.repeat(76),
  txPrefixHash: '56'.repeat(32),
};

function createService() {
  const privacyChainXmrSent = new SimpleDbEntityPrivacyChainXmrSent();
  Reflect.set(privacyChainXmrSent, 'appStorage', createMemoryStorage(null));
  const deviceParams = {
    dbDevice: { connectId: 'connect-1', deviceId: 'device-1' },
    deviceCommonParams: {},
  };
  const getWalletDeviceParams = jest.fn(async () => deviceParams);
  const withHardwareProcessing = jest.fn(async (fn: () => Promise<unknown>) =>
    fn(),
  );
  const service = Object.assign(
    Object.create(ServicePrivacyChain.prototype) as object,
    {
      backgroundApi: {
        simpleDb: { privacyChainXmrSent },
        serviceAccount: { getWalletDeviceParams },
        serviceHardwareUI: { withHardwareProcessing },
      },
    },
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
  beforeEach(() => mockGetVault.mockReset());

  it('returns none for non-XMR, blank txid, or missing records and reads software keys without hardware', async () => {
    const { service, privacyChainXmrSent, withHardwareProcessing } =
      createService();
    for (const args of [
      { networkId: 'evm--1', accountId: HD, txid: TXID },
      { networkId: NET, accountId: HD, txid: '   ' },
      { networkId: NET, accountId: HD, txid: TXID },
    ]) {
      // eslint-disable-next-line no-await-in-loop
      await expect(service.getXmrSentTxKeyStatus(args)).resolves.toEqual({
        status: 'none',
      });
    }
    await privacyChainXmrSent.recordXmrSent({
      accountId: HD,
      txid: TXID,
      recipient: '4r',
      txKeys: SOFT_KEYS,
    });
    await expect(
      service.getXmrSentTxKeyStatus({
        networkId: NET,
        accountId: HD,
        txid: TXID.toUpperCase(),
      }),
    ).resolves.toEqual({ status: 'available', ...SOFT_KEYS });
    expect(withHardwareProcessing).not.toHaveBeenCalled();
  });

  it('reports requiresDevice on read and reveals hardware keys ephemerally without persisting plaintext', async () => {
    const {
      service,
      privacyChainXmrSent,
      deviceParams,
      getWalletDeviceParams,
      withHardwareProcessing,
    } = createService();
    await privacyChainXmrSent.recordXmrSent({
      accountId: HW,
      txid: TXID,
      recipient: '4r',
      txKeys: { device: DEVICE },
    });

    await expect(
      service.getXmrSentTxKeyStatus({
        networkId: NET,
        accountId: HW,
        txid: TXID,
      }),
    ).resolves.toEqual({ status: 'requiresDevice' });
    expect(getWalletDeviceParams).not.toHaveBeenCalled();
    expect(withHardwareProcessing).not.toHaveBeenCalled();

    const revealed = { txKey: '99'.repeat(32), additionalTxKeys: [] };
    const xmrGetTxKeysFromDevice = jest.fn(async () => revealed);
    mockGetVault.mockResolvedValue({ xmrGetTxKeysFromDevice });

    await expect(
      service.revealXmrHardwareTxKeys({
        networkId: NET,
        accountId: HW,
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
      deviceMaterial: DEVICE,
    });
    await expect(
      privacyChainXmrSent.getXmrSentTxKeys({ accountId: HW, txid: TXID }),
    ).resolves.toEqual({ device: DEVICE });
  });
});
