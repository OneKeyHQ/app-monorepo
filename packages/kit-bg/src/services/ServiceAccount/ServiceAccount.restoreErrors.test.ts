import { encodeAddress } from '@polkadot/util-crypto';

import { WALLET_TYPE_WATCHING } from '@onekeyhq/shared/src/consts/dbConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IPrimeTransferAccount } from '@onekeyhq/shared/types/prime/primeTransferTypes';

import { EDBAccountType } from '../../dbs/local/consts';
import localDb from '../../dbs/local/localDb';
import { vaultFactory } from '../../vaults/factory';
import { KeyringWatching } from '../../vaults/impls/dot/KeyringWatching';
import VaultDot from '../../vaults/impls/dot/Vault';

import ServiceAccount from './ServiceAccount';

import type { IDBAccount } from '../../dbs/local/types';
import type { IAccountDeriveTypes } from '../../vaults/types';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => {
  const passthrough =
    () =>
    (...args: unknown[]) =>
      args.length === 1 ? args[0] : args[2];
  return {
    backgroundClass: passthrough,
    backgroundMethod: passthrough,
    backgroundMethodForDev: passthrough,
    toastIfError: passthrough,
  };
});
jest.mock('../ServiceBase', () => ({
  __esModule: true,
  default: class {
    backgroundApi: unknown;
    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));
jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: { addAccountsToWallet: jest.fn() },
}));

const account: IPrimeTransferAccount = {
  id: 'synthetic-account',
  name: 'synthetic account',
  address: '',
  version: 1,
  type: EDBAccountType.SIMPLE,
  createAtNetwork: 'evm--1',
  impl: 'evm',
  coinType: '60',
  template: undefined,
  path: undefined,
  networks: undefined,
  accountOrder: undefined,
  accountOrderSaved: undefined,
  pub: undefined,
  xpub: undefined,
  xpubSegwit: undefined,
};
const restoredAccount: IDBAccount = {
  id: 'restored-account',
  name: 'restored account',
  address: 'synthetic address',
  pub: 'synthetic pub',
  addresses: {},
  type: EDBAccountType.SIMPLE,
  path: '',
  coinType: '60',
  impl: 'evm',
};

function setup(kind: 'private' | 'watching') {
  const addAccount = jest.fn(async () => ({ accounts: [restoredAccount] }));
  const deriveTypes = jest.fn(
    async (): Promise<IAccountDeriveTypes[]> => ['default'],
  );
  const service = new ServiceAccount({
    backgroundApi: {
      serviceAccount: {
        addImportedAccountWithCredentialBase: addAccount,
        addWatchingAccountBase: addAccount,
      },
      serviceNetwork: {
        getAccountImportingDeriveTypes: deriveTypes,
        getDeriveTypeByAddress: jest.fn(async () => 'default'),
      },
      servicePassword: {
        encodeSensitiveText: jest.fn(async () => 'synthetic encoded input'),
      },
      servicePrimeTransfer: {
        recordImportBatchCreateTrace: jest.fn(async () => undefined),
      },
    },
  });
  const onError = jest.fn<void, [{ stage: string; error: unknown }]>();
  const run = (importedAccount = account, networkId = 'evm--1') =>
    kind === 'private'
      ? service.restoreImportedAccountByInput({
          importedAccount,
          input: 'synthetic input',
          privateKey: 'synthetic key',
          networkId,
          onError,
        })
      : service.restoreWatchingAccountByInput({
          watchingAccount: account,
          input: 'synthetic input',
          networkId: 'evm--1',
          onError,
        });
  return { run, addAccount, deriveTypes, onError };
}

it('restores a Prime Transfer import on its recorded retired network', async () => {
  const { run, addAccount, onError } = setup('private');
  const networkId = 'dot--manta';

  await expect(
    run({ ...account, createAtNetwork: networkId }, networkId),
  ).resolves.toEqual({
    addedAccounts: [restoredAccount],
  });
  expect(addAccount).toHaveBeenCalledWith(
    expect.objectContaining({ networkId }),
    { allowRetiredNetwork: true },
  );
  expect(onError).not.toHaveBeenCalled();
});

it('restores an Atlantic watch account with its original SS58 prefix', async () => {
  const networkId = 'dot--manta';
  const publicKey = new Uint8Array(32).fill(42);
  const address = encodeAddress(publicKey, 77);
  const getNetwork = jest.fn(async () => {
    throw new OneKeyLocalError('Network not found');
  });
  const backgroundApi = {
    serviceAccount: {},
    serviceNetwork: {
      getNetwork,
      getDeriveTypeByAddress: async () => 'default',
      getDeriveInfoOfNetwork: async () => undefined,
    },
    servicePassword: {
      decodeSensitiveText: async ({ encodedText }: { encodedText: string }) =>
        encodedText,
    },
  };
  const service = new ServiceAccount({ backgroundApi });
  backgroundApi.serviceAccount = service;
  const vault = new VaultDot({
    backgroundApi: service.backgroundApi,
    walletId: WALLET_TYPE_WATCHING,
    networkId,
    accountId: '',
    isWalletOnly: true,
  });
  vault.keyring = new KeyringWatching(vault);
  const getWalletOnlyVault = jest
    .spyOn(vaultFactory, 'getWalletOnlyVault')
    .mockResolvedValue(vault);
  const addAccounts = jest.spyOn(localDb, 'addAccountsToWallet');
  addAccounts.mockResolvedValue({
    isOverrideAccounts: false,
    existsAccounts: [],
  });
  const onError = jest.fn();
  const restore = (input: string) =>
    service.restoreWatchingAccountByInput({
      watchingAccount: {
        ...account,
        address: input,
        createAtNetwork: networkId,
      },
      input,
      networkId,
      skipEventEmit: true,
      onError,
    });

  try {
    await expect(restore(address)).resolves.toEqual({
      addedAccounts: [
        expect.objectContaining({
          address,
          createAtNetwork: networkId,
          networks: [networkId],
        }),
      ],
    });
    expect(onError).not.toHaveBeenCalled();
    expect(getNetwork).not.toHaveBeenCalled();
    await expect(restore(encodeAddress(publicKey, 0))).resolves.toEqual({
      addedAccounts: [],
    });
    expect(onError).toHaveBeenCalledWith({
      stage: 'addWatchingAccount',
      error: expect.objectContaining({ message: 'input not valid' }),
    });
    await expect(
      service.addWatchingAccount({ input: address, networkId }),
    ).rejects.toThrow('Network not found');
    expect(addAccounts).toHaveBeenCalledTimes(1);
  } finally {
    addAccounts.mockRestore();
    getWalletOnlyVault.mockRestore();
  }
});

for (const kind of ['private', 'watching'] as const) {
  describe(`${kind} restore error propagation`, () => {
    it('reports a failed DB insertion through the caller error callback', async () => {
      const { run, addAccount, onError } = setup(kind);
      const error = new OneKeyLocalError('synthetic rejected account');
      addAccount.mockRejectedValueOnce(error);
      await expect(run()).resolves.toEqual({ addedAccounts: [] });
      expect(onError).toHaveBeenCalledWith({
        stage:
          kind === 'private'
            ? 'addImportedAccountWithCredential'
            : 'addWatchingAccount',
        error,
      });
    });

    it('preserves a successful alternative derivation and reports the failed attempt', async () => {
      const { run, addAccount, deriveTypes, onError } = setup(kind);
      deriveTypes.mockResolvedValueOnce(['BIP44', 'BIP84']);
      addAccount.mockRejectedValueOnce(new Error('unsupported derivation'));
      await expect(run()).resolves.toEqual({
        addedAccounts: [restoredAccount],
      });
      expect(addAccount).toHaveBeenCalledTimes(2);
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it('keeps an intentional empty result without an exception as a no-op', async () => {
      const { run, addAccount, onError } = setup(kind);
      addAccount.mockResolvedValueOnce({ accounts: [] });
      await expect(run()).resolves.toEqual({ addedAccounts: [] });
      expect(onError).not.toHaveBeenCalled();
    });

    it('does not swallow cancellation rethrown by the caller error policy', async () => {
      const { run, addAccount, deriveTypes, onError } = setup(kind);
      const cancellation = new Error('synthetic cancellation');
      deriveTypes.mockResolvedValueOnce(['BIP44', 'BIP84']);
      addAccount.mockRejectedValueOnce(cancellation);
      onError.mockImplementationOnce(({ error }) => {
        throw error;
      });
      await expect(run()).rejects.toBe(cancellation);
      expect(addAccount).toHaveBeenCalledTimes(1);
    });

    it('reports a failed derivation lookup while allowing the default fallback', async () => {
      const { run, deriveTypes, onError } = setup(kind);
      const error = new Error('synthetic lookup failure');
      deriveTypes.mockRejectedValueOnce(error);
      await expect(run()).resolves.toEqual({
        addedAccounts: [restoredAccount],
      });
      expect(onError).toHaveBeenCalledWith({
        stage: 'resolveRestoreDeriveTypesByInput',
        error,
      });
    });
  });
}
