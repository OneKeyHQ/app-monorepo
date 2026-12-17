import { genAddressFromAddress } from '@onekeyhq/core/src/chains/ton/sdkTon/address';

import { LocalDbBase } from './LocalDbBase';
import { ELocalDBStoreNames } from './localDBStoreNames';

import type { IDBAccount, ILocalDBGetAllRecordsParams } from './types';

const TRON_ADDRESS = 'TPJkcqRHFfuE2xfgVzs6AA6tbJowz9pmH1';

const TRON_ACCOUNT = {
  id: "hd-1--m/44'/195'/0'/0/0",
  name: 'Account #1',
  type: 'simple',
  coinType: '195',
  impl: 'tron',
  address: TRON_ADDRESS,
  indexedAccountId: 'hd-1--0',
} as unknown as IDBAccount;

class ScanTestLocalDb extends LocalDbBase {
  accounts = [TRON_ACCOUNT];

  override readyDb = Promise.resolve(this as any);

  override async reset(): Promise<void> {}

  override async getAllRecords<T extends ELocalDBStoreNames>(
    params: ILocalDBGetAllRecordsParams<T>,
  ): Promise<any> {
    return {
      records: params.name === ELocalDBStoreNames.Account ? this.accounts : [],
    };
  }

  override async saveAccountAddresses(): Promise<void> {}

  scan(networkId: string, address = TRON_ADDRESS, normalizedAddress = address) {
    return (
      this as unknown as {
        scanAccountEntriesByAddress: (params: {
          networkId: string;
          address: string;
          normalizedAddress: string;
        }) => Promise<Array<[string, string]>>;
      }
    ).scanAccountEntriesByAddress({
      networkId,
      address,
      normalizedAddress,
    });
  }
}

describe('LocalDbBase address scan fallback', () => {
  it('matches a restored TON account by its canonical address across friendly forms', async () => {
    const db = new ScanTestLocalDb();
    const { normalAddress, nonBounceAddress, bounceAddress } =
      await genAddressFromAddress(`0:${'1'.repeat(64)}`);
    db.accounts = [
      {
        ...TRON_ACCOUNT,
        impl: 'ton',
        coinType: '607',
        address: nonBounceAddress,
      },
      {
        ...TRON_ACCOUNT,
        id: 'hd-2--0',
        indexedAccountId: 'hd-2--0',
        address: nonBounceAddress,
      },
    ];
    const save = jest.spyOn(db, 'saveAccountAddresses');
    await expect(
      db.scan('ton--mainnet', bounceAddress, normalAddress),
    ).resolves.toEqual([['hd-1', 'hd-1--0']]);
    expect(save).toHaveBeenCalledTimes(1);
    await expect(db.scan('ton--mainnet', 'wrong address')).resolves.toEqual([]);
  });

  it('does not match an account of another chain with the same address', async () => {
    const db = new ScanTestLocalDb();
    await expect(db.scan('neo--860833102')).resolves.toEqual([]);
    await expect(db.scan('tron--0x2b6653dc')).resolves.toEqual([
      ['hd-1', 'hd-1--0'],
    ]);
  });
});
