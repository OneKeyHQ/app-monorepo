import VaultBtc from './Vault';

import type { IDBUtxoAccount } from '../../../dbs/local/types';

const NETWORK_ID = 'btc--0';
const WALLET_ID = 'hw-wallet-1';
const ACCOUNT_PATH = "m/49'/0'/0'";
const ACCOUNT_XPUB = 'ypub-nested-segwit';
const ACCOUNT_ADDRESS = 'account-address';
const CHANGE_ADDRESS = 'change-address-1-3';

const dbAccount = {
  id: `${WALLET_ID}--${ACCOUNT_PATH}`,
  path: ACCOUNT_PATH,
  address: ACCOUNT_ADDRESS,
  addressDetail: { masterAddress: ACCOUNT_ADDRESS },
  addresses: { '0/0': ACCOUNT_ADDRESS },
  xpub: ACCOUNT_XPUB,
  xpubSegwit: '',
} as unknown as IDBUtxoAccount;

type IChangeAddressVault = {
  getChangeAddress: (params: {
    dbAccount: IDBUtxoAccount;
  }) => Promise<{ address: string; path: string }>;
};

function createVault({ cachedChangePath }: { cachedChangePath: string }) {
  const updateBTCFreshAddresses = jest.fn(async () => undefined);
  const memoizedDeriveReceiveAddress = jest.fn(async () => CHANGE_ADDRESS);
  // Skip the constructor: only the change address lookup matters here.
  const vault = Object.create(VaultBtc.prototype) as VaultBtc;
  Object.assign(vault, {
    networkId: NETWORK_ID,
    walletId: WALLET_ID,
    memoizedDeriveReceiveAddress,
    validateAddress: jest.fn(async () => ({ encoding: 'P2SH_P2WPKH' })),
    backgroundApi: {
      serviceSetting: { getEnableBTCFreshAddress: jest.fn(async () => true) },
      simpleDb: {
        btcFreshAddress: {
          getBTCFreshAddresses: jest.fn(async () => ({
            fresh: { used: [], unused: [] },
            change: {
              used: [],
              unused: [
                {
                  address: CHANGE_ADDRESS,
                  name: CHANGE_ADDRESS,
                  path: cachedChangePath,
                  transfers: 0,
                  isDerivedByApp: true,
                },
              ],
            },
          })),
          updateBTCFreshAddresses,
        },
      },
    },
  });
  return {
    vault: vault as unknown as IChangeAddressVault,
    memoizedDeriveReceiveAddress,
    updateBTCFreshAddresses,
  };
}

describe('VaultBtc change address path', () => {
  it('returns the cached path when it already belongs to the signing account', async () => {
    const { vault, updateBTCFreshAddresses } = createVault({
      cachedChangePath: `${ACCOUNT_PATH}/1/3`,
    });

    await expect(vault.getChangeAddress({ dbAccount })).resolves.toEqual({
      address: CHANGE_ADDRESS,
      path: `${ACCOUNT_PATH}/1/3`,
    });
    expect(updateBTCFreshAddresses).not.toHaveBeenCalled();
  });

  it('roots a cached path from another account on the signing account', async () => {
    const { vault, memoizedDeriveReceiveAddress, updateBTCFreshAddresses } =
      createVault({ cachedChangePath: "m/49'/0'/5'/1/3" });

    await expect(vault.getChangeAddress({ dbAccount })).resolves.toEqual({
      address: CHANGE_ADDRESS,
      path: `${ACCOUNT_PATH}/1/3`,
    });
    expect(memoizedDeriveReceiveAddress).toHaveBeenCalledWith(
      expect.objectContaining({
        deriveXpub: ACCOUNT_XPUB,
        fullPath: `${ACCOUNT_PATH}/1/3`,
        relativePath: '1/3',
      }),
    );
    // The stale row is rewritten so later reads see the bound path.
    expect(updateBTCFreshAddresses).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: NETWORK_ID,
        xpubSegwit: ACCOUNT_XPUB,
        value: expect.objectContaining({
          change: expect.objectContaining({
            unused: [
              expect.objectContaining({
                address: CHANGE_ADDRESS,
                path: `${ACCOUNT_PATH}/1/3`,
              }),
            ],
          }),
        }),
      }),
    );
  });

  it.each([
    ['a receive branch', `${ACCOUNT_PATH}/0/3`],
    ['a third branch', `${ACCOUNT_PATH}/2/3`],
    ['a hardened index', `${ACCOUNT_PATH}/1/3'`],
    ['a short path', `${ACCOUNT_PATH}/1`],
  ])('rejects a cached change path with %s', async (_label, cachedPath) => {
    const { vault, memoizedDeriveReceiveAddress } = createVault({
      cachedChangePath: cachedPath,
    });

    await expect(vault.getChangeAddress({ dbAccount })).rejects.toThrow(
      'Change address path invalid, please contact support.',
    );
    expect(memoizedDeriveReceiveAddress).not.toHaveBeenCalled();
  });
});
