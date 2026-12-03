import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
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
  getVaultSettings: jest.fn(async ({ networkId }: { networkId: string }) => ({
    watchingAccountEnabled: networkId !== 'neo--3',
  })),
}));

const TRON_ADDRESS = 'TPJkcqRHFfuE2xfgVzs6AA6tbJowz9pmH1';
const TRON = {
  id: 'tron--0x2b6653dc',
  impl: 'tron',
  shortname: 'TRX',
  backendIndex: true,
};
const NEO_N3 = {
  id: 'neo--3',
  impl: 'neo',
  shortname: 'neon3',
  backendIndex: true,
};

describe('ServiceUniversalSearch cross-chain internal address isolation', () => {
  it('never emits an account-less internal search item for an incompatible network', async () => {
    const tronDbAccount = {
      id: "hd-1--m/44'/195'/0'/0/0",
      impl: 'tron',
      address: TRON_ADDRESS,
    };
    const otherNeoDbAccount = {
      id: "hd-2--m/44'/888'/0'/0/0",
      impl: 'neo',
      address: 'NVguQ1SA5D2a2AuStMgGNCR4MathSc8B25',
    };
    const networks = [TRON, NEO_N3];

    const serviceAccount = {
      getAllIndexedAccounts: jest
        .fn()
        .mockResolvedValue({ indexedAccounts: [] }),
      getAllAccounts: jest
        .fn()
        .mockResolvedValue({ accounts: [tronDbAccount, otherNeoDbAccount] }),
      // Simulate a stale/polluted address index returning hd-1--0 for both networks.
      getAccountNameFromAddress: jest.fn().mockResolvedValue([
        {
          accountId: 'hd-1--0',
          walletName: 'Wallet 1',
          accountName: 'Account #1',
        },
      ]),
      getWalletSafe: jest
        .fn()
        .mockResolvedValue({ id: 'hd-1', name: 'Wallet 1' }),
      getIndexedAccount: jest.fn().mockResolvedValue({ id: 'hd-1--0' }),
      getAccountsInSameIndexedAccountId: jest.fn().mockResolvedValue({
        accounts: [tronDbAccount],
      }),
      getAccount: jest.fn(
        async ({
          accountId,
          networkId,
        }: {
          accountId: string;
          networkId: string;
        }) => {
          if (networkId === TRON.id && accountId === tronDbAccount.id) {
            return tronDbAccount;
          }
          throw new OneKeyLocalError('Account incompatible with network');
        },
      ),
    };

    const localValidateAddress = jest.fn(
      async ({
        address,
      }: {
        address: string;
      }): Promise<IAddressValidation> => ({
        isValid: true,
        displayAddress: address,
        normalizedAddress: address,
      }),
    );

    const service = new ServiceUniversalSearch({
      backgroundApi: {
        serviceAccount,
        serviceNetwork: {
          getAllNetworks: jest.fn().mockResolvedValue({ networks }),
          getNetworkSafe: jest.fn(
            async ({ networkId }: { networkId: string }) =>
              networks.find((n) => n.id === networkId),
          ),
        },
        serviceValidator: {
          localValidateAddress,
          localValidateWatchingAddress: localValidateAddress,
          validateAddressBatch: jest.fn().mockResolvedValue({
            isValid: true,
            networkIds: [TRON.id, NEO_N3.id],
          }),
        },
        serviceAccountProfile: {
          getAllNetworkAccountsValueByAccountId: jest.fn(),
          getAllNetworkAccountsValueByAddress: jest.fn(),
        },
        serviceDeFi: { getAccountsLocalDeFiOverview: jest.fn() },
        simpleDb: { deFi: { getRawData: jest.fn() } },
      },
    });

    const result = await service.universalSearchOfAddress({
      input: TRON_ADDRESS,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.payload).toMatchObject({
      network: TRON,
      account: { id: tronDbAccount.id },
      accountInfo: { accountId: 'hd-1--0' },
    });
  });
});
