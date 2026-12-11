import {
  BtcFreshAddressSyncError,
  EBtcFreshAddressSyncFailure,
  transformAddress,
} from '@onekeyhq/core/src/chains/btc/sdkBtc/fresh-address';
import { EAddressEncodings } from '@onekeyhq/core/src/types';

import ServiceFreshAddress from './ServiceFreshAddress';

import type { IDBUtxoAccount } from '../dbs/local/types';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: unknown, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('./ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBase {
    backgroundApi: any;

    constructor({ backgroundApi }: { backgroundApi: any }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    AccountRemove: 'AccountRemove',
    AccountUpdate: 'AccountUpdate',
    BtcFreshAddressUpdated: 'BtcFreshAddressUpdated',
    WalletRemove: 'WalletRemove',
    WalletUpdate: 'WalletUpdate',
  },
  appEventBus: {
    emit: jest.fn(),
    on: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: {
    getWalletIdFromAccountId: jest.fn(),
    isEnabledBtcFreshAddress: jest.fn(() => true),
  },
}));

jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: {
    isBTCNetwork: jest.fn(() => true),
  },
}));

const mockBtcFreshAddressSyncFailed = jest.fn();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    account: {
      account: {
        btcFreshAddressSyncFailed: (params: unknown) => {
          mockBtcFreshAddressSyncFailed(params);
        },
      },
    },
  },
}));

// Address derivation is covered by fresh-address.test.ts; here it only has to
// hand back a structure so the cache write can be observed.
jest.mock('@onekeyhq/core/src/chains/btc/sdkBtc/fresh-address', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/core/src/chains/btc/sdkBtc/fresh-address')
  >('@onekeyhq/core/src/chains/btc/sdkBtc/fresh-address'),
  transformAddress: jest.fn(async () => ({
    fresh: { used: [], unused: [] },
    change: { used: [], unused: [] },
  })),
}));

jest.mock('../states/jotai/atoms', () => ({
  settingsPersistAtom: {
    get: jest.fn(async () => ({ enableBTCFreshAddress: true })),
  },
}));

jest.mock('../dbs/local/localDb', () => ({
  __esModule: true,
  default: {},
}));

const mockValidateAddress = jest.fn();
jest.mock('../vaults/factory', () => ({
  vaultFactory: {
    getVault: jest.fn(async () => ({
      getBtcForkNetwork: jest.fn(async () => ({})),
      validateAddress: mockValidateAddress,
    })),
  },
}));

const NETWORK_ID = 'btc--0';
const NESTED_SEGWIT_ACCOUNT_PATH = "m/49'/0'/0'";
const NESTED_SEGWIT_ACCOUNT_ID = `hw-wallet-1--${NESTED_SEGWIT_ACCOUNT_PATH}`;
const TAPROOT_ACCOUNT_ID = "hw-wallet-1--m/86'/0'/0'";
const NESTED_SEGWIT_XPUB = 'ypub-nested-segwit';
const TAPROOT_XPUB = 'xpub-taproot';
const TAPROOT_DESCRIPTOR = `tr([00000000/86'/0'/0']${TAPROOT_XPUB}/<0;1>/*)`;

// Hardware accounts created by app <= v4.0.0 were stored with `xpub` only and
// the v4 -> v5 migration copied them as they were. Realm reads the missing
// field back as '', IndexedDB as undefined.
const LEGACY_XPUB_SEGWIT_VALUES: [string, string | undefined][] = [
  ["'' (Realm)", ''],
  ['undefined (IndexedDB)', undefined],
];

function buildNestedSegwitAccount({
  xpubSegwit,
}: {
  xpubSegwit: string | undefined;
}) {
  return {
    id: NESTED_SEGWIT_ACCOUNT_ID,
    indexedAccountId: 'indexed-account-1',
    path: NESTED_SEGWIT_ACCOUNT_PATH,
    address: 'nested-segwit-address',
    xpub: NESTED_SEGWIT_XPUB,
    xpubSegwit,
  } as unknown as IDBUtxoAccount;
}

function buildTaprootAccount({
  xpubSegwit = TAPROOT_DESCRIPTOR,
}: {
  xpubSegwit?: string;
} = {}) {
  return {
    id: TAPROOT_ACCOUNT_ID,
    indexedAccountId: 'indexed-account-1',
    address: 'taproot-address',
    xpub: TAPROOT_XPUB,
    xpubSegwit,
  } as unknown as IDBUtxoAccount;
}

function buildBackgroundApi({ accounts }: { accounts: IDBUtxoAccount[] }) {
  return {
    serviceAccount: {
      getDBAccountSafe: jest.fn(async ({ accountId }: { accountId: string }) =>
        accounts.find((account) => account.id === accountId),
      ),
      getIndexedAccountSafe: jest.fn(async () => ({ id: 'indexed-account-1' })),
      getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes: jest.fn(),
    },
    serviceAccountProfile: {
      fetchAccountDetails: jest.fn(async () => ({
        transactionCount: 2,
        xpubDerivedTokens: [{ name: 'derived-address-1' }],
      })),
    },
    serviceNotification: {
      registerClientWithAppendAccounts: jest.fn(async () => undefined),
    },
    simpleDb: {
      btcFreshAddress: {
        updateBTCFreshAddresses: jest.fn(async () => undefined),
      },
      btcFreshAddressMeta: {
        getRecord: jest.fn(async () => undefined),
        updateRecord: jest.fn(async () => undefined),
      },
      localHistory: {
        getLocalPendingHistoryByNetwork: jest.fn(async () => ({
          pendingTxs: {},
        })),
      },
    },
  };
}

describe('ServiceFreshAddress legacy accounts that store only xpub', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockValidateAddress.mockResolvedValue({
      encoding: EAddressEncodings.P2SH_P2WPKH,
    });
  });

  it.each(LEGACY_XPUB_SEGWIT_VALUES)(
    'syncs a Nested SegWit account whose xpubSegwit is %s',
    async (_label, xpubSegwit) => {
      const backgroundApi = buildBackgroundApi({
        accounts: [buildNestedSegwitAccount({ xpubSegwit })],
      });
      const service = new ServiceFreshAddress({ backgroundApi });

      await service.syncBTCFreshAddress({
        networkId: NETWORK_ID,
        accountId: NESTED_SEGWIT_ACCOUNT_ID,
        deriveType: 'default',
      });

      expect(
        backgroundApi.serviceAccountProfile.fetchAccountDetails,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: NESTED_SEGWIT_ACCOUNT_ID,
          networkId: NETWORK_ID,
          withXpubDerivedTokens: true,
        }),
      );
      // The BTC vault looks the cache up with `xpubSegwit || xpub`, so for
      // these accounts both the cache and its meta have to live under `xpub`.
      expect(
        backgroundApi.simpleDb.btcFreshAddress.updateBTCFreshAddresses,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: NETWORK_ID,
          xpubSegwit: NESTED_SEGWIT_XPUB,
        }),
      );
      expect(
        backgroundApi.simpleDb.btcFreshAddressMeta.updateRecord,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          networkId: NETWORK_ID,
          xpubSegwit: NESTED_SEGWIT_XPUB,
          patch: expect.objectContaining({ txCount: 2 }),
        }),
      );
    },
  );

  it('still rejects a Taproot account without its descriptor', async () => {
    const backgroundApi = buildBackgroundApi({
      accounts: [buildTaprootAccount({ xpubSegwit: '' })],
    });
    const service = new ServiceFreshAddress({ backgroundApi });

    await expect(
      service.syncBTCFreshAddress({
        networkId: NETWORK_ID,
        accountId: TAPROOT_ACCOUNT_ID,
        deriveType: 'BIP86',
      }),
    ).rejects.toThrow('Account xpub not found');

    expect(
      backgroundApi.serviceAccountProfile.fetchAccountDetails,
    ).not.toHaveBeenCalled();
  });

  it('still rejects an account without xpub', async () => {
    const backgroundApi = buildBackgroundApi({
      accounts: [
        {
          ...buildNestedSegwitAccount({ xpubSegwit: NESTED_SEGWIT_XPUB }),
          xpub: '',
        },
      ],
    });
    const service = new ServiceFreshAddress({ backgroundApi });

    await expect(
      service.syncBTCFreshAddress({
        networkId: NETWORK_ID,
        accountId: NESTED_SEGWIT_ACCOUNT_ID,
        deriveType: 'default',
      }),
    ).rejects.toThrow('Account xpub not found');

    expect(
      backgroundApi.serviceAccountProfile.fetchAccountDetails,
    ).not.toHaveBeenCalled();
  });

  it.each(LEGACY_XPUB_SEGWIT_VALUES)(
    'syncs every derive type of an indexed account when Nested SegWit xpubSegwit is %s',
    async (_label, xpubSegwit) => {
      const backgroundApi = buildBackgroundApi({
        accounts: [
          buildNestedSegwitAccount({ xpubSegwit }),
          buildTaprootAccount(),
        ],
      });
      backgroundApi.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes.mockResolvedValue(
        {
          network: { id: NETWORK_ID },
          networkAccounts: [
            {
              account: { id: NESTED_SEGWIT_ACCOUNT_ID },
              deriveType: 'default',
            },
            { account: { id: TAPROOT_ACCOUNT_ID }, deriveType: 'BIP86' },
          ],
        },
      );
      mockValidateAddress.mockImplementation(async (address: string) => ({
        encoding:
          address === 'taproot-address'
            ? EAddressEncodings.P2TR
            : EAddressEncodings.P2SH_P2WPKH,
      }));
      const service = new ServiceFreshAddress({ backgroundApi });

      await service.syncBTCFreshAddressByIndexedAccountId({
        indexedAccountId: 'indexed-account-1',
        networkId: NETWORK_ID,
      });

      const syncedKeys =
        backgroundApi.simpleDb.btcFreshAddress.updateBTCFreshAddresses.mock.calls.map(
          ([params]: any[]) => params.xpubSegwit as string,
        );
      expect(syncedKeys.toSorted()).toEqual(
        [NESTED_SEGWIT_XPUB, TAPROOT_DESCRIPTOR].toSorted(),
      );
      expect(mockBtcFreshAddressSyncFailed).not.toHaveBeenCalled();
    },
  );

  it('logs a derive type whose sync fails and keeps syncing the others', async () => {
    const backgroundApi = buildBackgroundApi({
      accounts: [
        buildNestedSegwitAccount({ xpubSegwit: '' }),
        buildTaprootAccount({ xpubSegwit: '' }),
      ],
    });
    backgroundApi.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes.mockResolvedValue(
      {
        network: { id: NETWORK_ID },
        networkAccounts: [
          { account: { id: TAPROOT_ACCOUNT_ID }, deriveType: 'BIP86' },
          { account: { id: NESTED_SEGWIT_ACCOUNT_ID }, deriveType: 'default' },
        ],
      },
    );
    const service = new ServiceFreshAddress({ backgroundApi });

    await expect(
      service.syncBTCFreshAddressByIndexedAccountId({
        indexedAccountId: 'indexed-account-1',
        networkId: NETWORK_ID,
      }),
    ).resolves.toBeUndefined();

    expect(mockBtcFreshAddressSyncFailed).toHaveBeenCalledTimes(1);
    expect(mockBtcFreshAddressSyncFailed).toHaveBeenCalledWith({
      networkId: NETWORK_ID,
      accountId: TAPROOT_ACCOUNT_ID,
      deriveType: 'BIP86',
      failureCode: EBtcFreshAddressSyncFailure.AccountXpubNotFound,
    });
    expect(
      backgroundApi.simpleDb.btcFreshAddress.updateBTCFreshAddresses,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ xpubSegwit: NESTED_SEGWIT_XPUB }),
    );
  });

  it('binds the cached paths to the local account path', async () => {
    const backgroundApi = buildBackgroundApi({
      accounts: [buildNestedSegwitAccount({ xpubSegwit: '' })],
    });
    const service = new ServiceFreshAddress({ backgroundApi });

    await service.syncBTCFreshAddress({
      networkId: NETWORK_ID,
      accountId: NESTED_SEGWIT_ACCOUNT_ID,
      deriveType: 'default',
    });

    expect(transformAddress).toHaveBeenCalledWith(
      expect.objectContaining({
        xpub: NESTED_SEGWIT_XPUB,
        accountPath: NESTED_SEGWIT_ACCOUNT_PATH,
      }),
    );
  });

  it.each([
    [
      'a known sync failure',
      new BtcFreshAddressSyncError(
        EBtcFreshAddressSyncFailure.DerivedAddressMismatch,
        'transformAddress: derived address not match',
      ),
      EBtcFreshAddressSyncFailure.DerivedAddressMismatch,
    ],
    [
      'an error whose message carries the xpub',
      new Error(`request failed for ${NESTED_SEGWIT_XPUB}`),
      EBtcFreshAddressSyncFailure.Unknown,
    ],
  ])(
    'logs only the failure code for %s',
    async (_label, error, failureCode) => {
      const backgroundApi = buildBackgroundApi({
        accounts: [buildNestedSegwitAccount({ xpubSegwit: '' })],
      });
      backgroundApi.serviceAccount.getNetworkAccountsInSameIndexedAccountIdWithDeriveTypes.mockResolvedValue(
        {
          network: { id: NETWORK_ID },
          networkAccounts: [
            {
              account: { id: NESTED_SEGWIT_ACCOUNT_ID },
              deriveType: 'default',
            },
          ],
        },
      );
      jest.mocked(transformAddress).mockRejectedValueOnce(error);
      const service = new ServiceFreshAddress({ backgroundApi });

      await service.syncBTCFreshAddressByIndexedAccountId({
        indexedAccountId: 'indexed-account-1',
        networkId: NETWORK_ID,
      });

      expect(mockBtcFreshAddressSyncFailed).toHaveBeenCalledTimes(1);
      expect(mockBtcFreshAddressSyncFailed).toHaveBeenCalledWith({
        networkId: NETWORK_ID,
        accountId: NESTED_SEGWIT_ACCOUNT_ID,
        deriveType: 'default',
        failureCode,
      });
      expect(
        JSON.stringify(mockBtcFreshAddressSyncFailed.mock.calls),
      ).not.toContain(NESTED_SEGWIT_XPUB);
    },
  );
});
