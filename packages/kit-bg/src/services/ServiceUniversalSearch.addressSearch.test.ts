import { presetNetworksMap } from '@onekeyhq/shared/src/config/presetNetworks';
import { BaseScene } from '@onekeyhq/shared/src/logger/base/baseScene';
import type { IAddressValidation } from '@onekeyhq/shared/types/address';

import VaultAptos from '../vaults/impls/aptos/Vault';
import VaultBfc from '../vaults/impls/bfc/Vault';
import VaultNear from '../vaults/impls/near/Vault';
import VaultStarknet from '../vaults/impls/starknet/Vault';
import VaultSui from '../vaults/impls/sui/Vault';
import { getVaultSettings } from '../vaults/settings';

import ServiceUniversalSearch from './ServiceUniversalSearch';

import type { VaultBaseChainOnly } from '../vaults/base/VaultBase';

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
// Public contracts: LayerZero USDC on Aptos, a value over the Starknet field,
// and the ETH token on Starknet, a value inside it.
const APTOS_USDC =
  'f22bede237a07e121b56d91a491eb7bcdfd1f5907926a9e58338f964a01b17fa';
const STARKNET_ETH =
  '049d36570d4e46f48e99674bd3fcc84644ddd6b96f7c741b1562b82f9e004dc7';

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

  test('checks the bare 32-byte hex of a "Look up by address" press on the device', async () => {
    const rows = ['aptos', 'near', 'sui', 'bfc', 'starknet'].map((impl) => ({
      id: `${impl}--1`,
      impl,
    }));
    const { service, validateAddressBatch } = makeService({
      networks: [ETH, ...rows.toReversed(), TRON],
    });
    // A value that each of these chain types takes, typed in upper case.
    const hex = STARKNET_ETH;
    const lookup = {
      input: ` 0X${hex.toUpperCase()} `,
      isHex64AddressLookup: true,
    };
    const result = await service.searchUrlAccount(lookup);
    // No request: the chain types that take this format, in a fixed order,
    // each asked with the lower-case spelling.
    expect(validateAddressBatch).not.toHaveBeenCalled();
    expect(result.items).toMatchObject(
      rows.map((network) => ({
        payload: { network, addressInfo: { displayAddress: `0x${hex}` } },
      })),
    );
    // Any other text keeps the request to the indexed networks, whatever the
    // caller sets.
    await service.searchUrlAccount({ ...lookup, input: TRON_ADDRESS });
    expect(validateAddressBatch).toHaveBeenLastCalledWith({
      networkIdList: [ETH.id, TRON.id],
      accountAddress: TRON_ADDRESS,
    });
    // A check that cannot load reaches the caller, which offers the row again.
    jest.mocked(getVaultSettings).mockRejectedValueOnce(new Error('chunk'));
    await expect(service.searchUrlAccount(lookup)).rejects.toThrow('chunk');
  });

  test('lists what each chain type\'s own address check takes for a "Look up by address" press', async () => {
    const vaults = {
      aptos: VaultAptos,
      near: VaultNear,
      sui: VaultSui,
      bfc: VaultBfc,
      starknet: VaultStarknet,
    };
    const { service } = makeService({
      networks: Object.keys(vaults).map((impl) => ({ id: `${impl}--1`, impl })),
    });
    // The real checks, in place of the one above that takes everything.
    jest
      .spyOn(
        service.backgroundApi.serviceValidator,
        'localValidateWatchingAddress',
      )
      .mockImplementation(async ({ networkId, address }) => {
        const impl = networkId.split('--')[0] as keyof typeof vaults;
        const vault = Object.create(
          vaults[impl].prototype,
        ) as VaultBaseChainOnly;
        return vault.validateWatchingAddress(address);
      });
    const expectRows = async (hex: string, impls: string[]) => {
      for (const input of [`0x${hex}`, hex, `0X${hex.toUpperCase()}`]) {
        const { items } = await service.searchUrlAccount({
          input,
          isHex64AddressLookup: true,
        });
        expect(items).toMatchObject(
          impls.map((impl) => ({ payload: { network: { impl } } })),
        );
      }
    };
    await expectRows(APTOS_USDC, ['aptos', 'near', 'sui', 'bfc']);
    await expectRows(STARKNET_ETH, ['aptos', 'near', 'sui', 'bfc', 'starknet']);
  });

  test('writes nothing with the text of a "Look up by address" press to the console or the log', async () => {
    const { service } = makeService({
      networks: [{ id: 'aptos--1', impl: 'aptos' }],
    });
    const hex = APTOS_USDC;
    const written: unknown[][] = [];
    const keep = (...args: unknown[]) => {
      written.push(args);
    };
    const spies = [
      ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
        jest.spyOn(console, method).mockImplementation(keep),
      ),
      jest.spyOn(BaseScene.prototype, '_emitLog').mockImplementation(keep),
    ];
    const result = await service.searchUrlAccount({
      input: `0x${hex}`,
      isHex64AddressLookup: true,
    });
    spies.forEach((spy) => spy.mockRestore());
    expect(result.items).toHaveLength(1);
    expect(JSON.stringify(written)).not.toContain(hex);
  });
});
