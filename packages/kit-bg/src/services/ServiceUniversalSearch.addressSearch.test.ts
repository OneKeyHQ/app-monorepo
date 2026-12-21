import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import type { IAddressValidation } from '@onekeyhq/shared/types/address';

import ServiceUniversalSearch from './ServiceUniversalSearch';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

jest.mock('../vaults/settings', () => ({
  getVaultSettings: jest.fn(async () => ({ watchingAccountEnabled: true })),
}));

const TRON = { id: 'tron--0x2b6653dc', impl: 'tron', backendIndex: true };
const NEO = { id: 'neo--860833102', impl: 'neo', backendIndex: false };
const ETH = { id: 'evm--1', impl: 'evm', backendIndex: true };
const OTHER_EVM = { id: 'evm--204', impl: 'evm', backendIndex: false };
const TRON_ADDRESS = 'TPJkcqRHFfuE2xfgVzs6AA6tbJowz9pmH1';

function makeService({
  networks,
  accounts = [],
}: {
  networks: Array<{ id: string; impl: string; backendIndex?: boolean }>;
  accounts?: Array<{ id: string; impl: string }>;
}) {
  const valid = async ({
    address,
  }: {
    address: string;
  }): Promise<IAddressValidation> => ({
    isValid: true,
    displayAddress: address,
    normalizedAddress: address,
  });
  const validateAddressBatch = jest.fn(
    async ({ networkIdList }: { networkIdList: string[] }) => ({
      isValid: true,
      networkIds: networkIdList,
    }),
  );
  const serviceAccount = {
    getAllIndexedAccounts: jest.fn().mockResolvedValue({ indexedAccounts: [] }),
    getAllAccounts: jest.fn().mockResolvedValue({ accounts }),
    getAccountNameFromAddress: jest.fn().mockResolvedValue([]),
    getIndexedAccount: jest.fn().mockResolvedValue({ id: 'hd-1--0' }),
    getAccountsInSameIndexedAccountId: jest.fn().mockResolvedValue({
      accounts: [{ id: 'hd-1--0--tron', address: TRON_ADDRESS }],
    }),
    getAccount: jest.fn().mockResolvedValue({ id: 'hd-1--0--tron' }),
    getWalletSafe: jest.fn().mockResolvedValue({ id: 'hd-1' }),
  };
  const service = new ServiceUniversalSearch({
    backgroundApi: {
      serviceAccount,
      serviceNetwork: {
        getAllNetworks: jest.fn().mockResolvedValue({ networks }),
        getNetworkSafe: jest.fn(async ({ networkId }: { networkId: string }) =>
          networks.find((network) => network.id === networkId),
        ),
      },
      serviceValidator: {
        localValidateAddress: jest.fn(valid),
        localValidateWatchingAddress: jest.fn(valid),
        validateAddressBatch,
      },
      serviceAccountProfile: {
        getAllNetworkAccountsValueByAddress: jest.fn(),
      },
      serviceDeFi: { getAccountsLocalDeFiOverview: jest.fn() },
      simpleDb: { deFi: { getRawData: jest.fn() } },
    },
  });
  return { service, serviceAccount, validateAddressBatch };
}

describe('universal address search', () => {
  test('offers a new address only on indexed networks', async () => {
    const { service, validateAddressBatch } = makeService({
      networks: [NEO, TRON],
    });
    const result = await service.universalSearchOfAddress({
      input: TRON_ADDRESS,
    });
    expect(validateAddressBatch).toHaveBeenCalledWith({
      networkIdList: [TRON.id],
      accountAddress: TRON_ADDRESS,
    });
    expect(result.items).toMatchObject([{ payload: { network: TRON } }]);
  });

  test('offers a new Solana address from the real preset in both entrypoints', async () => {
    const { service, validateAddressBatch } = makeService({
      networks: [presetNetworksMap.sol],
    });
    const input = 'So11111111111111111111111111111111111111112';
    const expected = [{ payload: { network: { id: 'sol--101' } } }];
    expect(
      (await service.universalSearchOfAddress({ input })).items,
    ).toMatchObject(expected);
    expect((await service.searchUrlAccount({ input })).items).toMatchObject(
      expected,
    );
    expect(validateAddressBatch).toHaveBeenCalledTimes(2);
  });

  test('resolves an address-only account link on networks without an index', async () => {
    const { service, validateAddressBatch } = makeService({
      networks: [NEO, TRON],
    });
    await service.universalSearchOfAddress({
      input: TRON_ADDRESS,
      includeAllNetworks: true,
    });
    expect(validateAddressBatch).toHaveBeenCalledWith({
      networkIdList: [NEO.id, TRON.id],
      accountAddress: TRON_ADDRESS,
    });
  });

  test('finds an added account without the server format check', async () => {
    const { service, serviceAccount, validateAddressBatch } = makeService({
      networks: [TRON],
      accounts: [{ id: 'hd-1--0--tron', impl: 'tron' }],
    });
    serviceAccount.getAccountNameFromAddress.mockResolvedValue([
      { accountId: 'hd-1--0', walletName: 'Wallet', accountName: 'Account' },
    ]);
    validateAddressBatch.mockRejectedValue(new Error('offline'));
    const result = await service.universalSearchOfAddress({
      input: TRON_ADDRESS,
    });
    expect(result.items).toMatchObject([
      { payload: { accountInfo: { accountId: 'hd-1--0' }, network: TRON } },
    ]);
    expect(validateAddressBatch).not.toHaveBeenCalled();
  });

  test('ignores a saved address index entry that maps another chain to this network', async () => {
    const { service, serviceAccount } = makeService({
      networks: [NEO],
      accounts: [{ id: 'hd-1--0--neo', impl: 'neo' }],
    });
    serviceAccount.getAccountNameFromAddress.mockResolvedValue([
      { accountId: 'hd-1--0', walletName: 'Wallet', accountName: 'Account' },
    ]);
    serviceAccount.getAccountsInSameIndexedAccountId.mockResolvedValue({
      accounts: [
        { id: 'hd-1--0--tron', impl: 'tron', address: TRON_ADDRESS },
        { id: 'hd-1--0--neo', impl: 'neo', address: 'NeoAddress' },
      ],
    });
    const result = await service.universalSearchOfAddress({
      input: TRON_ADDRESS,
    });
    expect(result.items).toEqual([]);
  });

  test('keeps a new EVM address on an indexed network when the current one is not', async () => {
    const { service } = makeService({ networks: [OTHER_EVM, ETH] });
    const result = await service.universalSearchOfAddress({
      input: '0x5618207d27d78f09f61a5d92190d58c453feb4b7',
      networkId: OTHER_EVM.id,
    });
    expect(result.items).toMatchObject([{ payload: { network: ETH } }]);
  });

  test('asks every network for the bare 32-byte hex of a "Look up by address" press', async () => {
    const { service, validateAddressBatch } = makeService({
      networks: [NEO, TRON],
    });
    // secp256k1 private key 1: public, and the shape of an Aptos address.
    const lookup = {
      input: `0x${'0'.repeat(63)}1`,
      isHex64AddressLookup: true,
    };
    const result = await service.searchUrlAccount(lookup);
    expect(validateAddressBatch).toHaveBeenLastCalledWith({
      networkIdList: [NEO.id, TRON.id],
      accountAddress: lookup.input,
      allowHex64Address: true,
    });
    expect(result.items).toMatchObject([
      { payload: { network: NEO } },
      { payload: { network: TRON } },
    ]);
    // Any other text keeps the indexed networks, whatever the caller sets.
    await service.searchUrlAccount({ ...lookup, input: TRON_ADDRESS });
    expect(validateAddressBatch).toHaveBeenLastCalledWith({
      networkIdList: [TRON.id],
      accountAddress: TRON_ADDRESS,
      allowHex64Address: false,
    });
    // A failed check reaches the caller, which offers the row again.
    validateAddressBatch.mockRejectedValue(new Error('offline'));
    await expect(service.searchUrlAccount(lookup)).rejects.toThrow('offline');
  });
});
