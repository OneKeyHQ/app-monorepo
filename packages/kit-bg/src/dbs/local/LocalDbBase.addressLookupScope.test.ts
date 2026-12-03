import cacheUtils from '@onekeyhq/shared/src/utils/cacheUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { EDBAccountType } from './consts';
import { LocalDbBase } from './LocalDbBase';

import type { IDBAccount, IDBIndexedAccount, IDBWallet } from './types';

const TRON_ADDRESS = 'TPJkcqRHFfuE2xfgVzs6AA6tbJowz9pmH1';
const TRON_NETWORK_ID = 'tron--0x2b6653dc';
const NEO_NETWORK_ID = 'neo--3';

function buildDb() {
  const tronAccount: IDBAccount = {
    id: "hd-1--m/44'/195'/0'/0/0",
    name: 'Account #1',
    type: EDBAccountType.SIMPLE,
    coinType: '195',
    impl: 'tron',
    address: TRON_ADDRESS,
    indexedAccountId: 'hd-1--0',
    pub: '',
    path: "m/44'/195'/0'/0/0",
  };
  const wallet = {
    id: 'hd-1',
    name: 'Wallet 1',
    type: 'hd',
  } as IDBWallet;
  const indexedAccount = {
    id: 'hd-1--0',
    name: 'Account #1',
    walletId: 'hd-1',
  } as IDBIndexedAccount;

  const saveAccountAddresses = jest.fn().mockResolvedValue(undefined);
  const db = Object.create(LocalDbBase.prototype) as LocalDbBase;
  Object.assign(db, {
    scanAccountMissCache: new cacheUtils.LRUCache<string, true>({
      max: 100,
      ttl: timerUtils.getTimeDurationMs({ seconds: 30 }),
    }),
    getAddressByNetworkId: jest.fn().mockResolvedValue(undefined),
    getAddressByNetworkImpl: jest.fn().mockResolvedValue(undefined),
    getAllAccounts: jest.fn().mockResolvedValue({ accounts: [tronAccount] }),
    saveAccountAddresses,
    getWallet: jest.fn().mockResolvedValue(wallet),
    getIndexedAccount: jest.fn().mockResolvedValue(indexedAccount),
    isTempWalletRemoved: jest.fn(() => false),
  });

  return { db, saveAccountAddresses };
}

describe('LocalDbBase.getAccountNameFromAddress network compatibility scope', () => {
  it('does not match or backfill a Tron SIMPLE account when scanning under Neo N3', async () => {
    const { db, saveAccountAddresses } = buildDb();

    await expect(
      db.getAccountNameFromAddress({
        networkId: NEO_NETWORK_ID,
        address: TRON_ADDRESS,
        normalizedAddress: TRON_ADDRESS,
      }),
    ).resolves.toEqual([]);

    expect(saveAccountAddresses).not.toHaveBeenCalled();
  });

  it('matches and backfills the Tron SIMPLE account when scanning under Tron', async () => {
    const { db, saveAccountAddresses } = buildDb();

    await expect(
      db.getAccountNameFromAddress({
        networkId: TRON_NETWORK_ID,
        address: TRON_ADDRESS,
        normalizedAddress: TRON_ADDRESS,
      }),
    ).resolves.toMatchObject([
      {
        walletId: 'hd-1',
        accountId: 'hd-1--0',
        walletName: 'Wallet 1',
        accountName: 'Account #1',
      },
    ]);

    expect(saveAccountAddresses).toHaveBeenCalledWith(
      expect.objectContaining({
        networkId: TRON_NETWORK_ID,
      }),
    );
  });
});
