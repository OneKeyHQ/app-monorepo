import { Semaphore } from 'async-mutex';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IAddressItem } from '@onekeyhq/shared/types/addressBook';

import ServiceAddressBook from './ServiceAddressBook';

function createService(existingItems: IAddressItem[] = []) {
  const items = [...existingItems];
  const service = Object.assign(
    Object.create(ServiceAddressBook.prototype) as ServiceAddressBook,
    {
      mutex: new Semaphore(1),
      backgroundApi: {
        simpleDb: {
          addressBook: {
            getItems: jest.fn(async () => items),
            updateItems: jest.fn(async (next: IAddressItem[]) => {
              items.splice(0, items.length, ...next);
            }),
          },
          changeHistory: {
            addChangeHistory: jest.fn(async () => undefined),
          },
        },
        serviceValidator: {
          validateAddress: jest.fn(async () => 'valid'),
          localValidateWatchingAddress: jest.fn(
            async ({
              networkId,
              address,
            }: {
              networkId: string;
              address: string;
            }) => ({
              isValid: networkId === 'zec--0' ? address.startsWith('t1') : true,
              normalizedAddress: address,
              displayAddress: address,
            }),
          ),
        },
        serviceNetwork: {
          getNetworkSafe: jest.fn(
            async ({ networkId }: { networkId: string }) => ({
              id: networkId,
              name: networkId,
            }),
          ),
          getVaultSettings: jest.fn(
            async ({ networkId }: { networkId: string }) => {
              if (networkId === 'xmr--0') {
                return { watchingAccountEnabled: false, localWallet: {} };
              }
              if (networkId === 'zec--0') {
                return {
                  watchingAccountEnabled: true,
                  localWallet: {
                    watchingAddressPattern: '^t1[1-9A-HJ-NP-Za-km-z]{33}$',
                  },
                  withMemo: true,
                  memoAddressPolicy: {
                    supportedAddressPrefixes: ['u1'],
                    unsupportedMessageKey:
                      ETranslations.privacy_memo_shielded_only__msg,
                  },
                };
              }
              return { watchingAccountEnabled: true };
            },
          ),
        },
        servicePrimeCloudSync: {
          syncManagers: {
            addressBook: {
              buildSyncItemByDBQuery: jest.fn(async () => undefined),
            },
          },
          getSyncCredentialSafe: jest.fn(async () => undefined),
        },
        serviceCloudBackup: {
          requestAutoBackup: jest.fn(async () => undefined),
        },
        localDb: {
          addAndUpdateFreshSyncItems: jest.fn(
            async ({ fn }: { fn: () => Promise<void> }) => {
              await fn();
            },
          ),
        },
      },
    },
  );
  return { service, items };
}

describe('ServiceAddressBook Zcash memo validation', () => {
  it('rejects adding a memo on a Zcash transparent address', async () => {
    const { service } = createService();
    await expect(
      service.addItem(
        {
          name: 'ZEC Public',
          networkId: 'zec--0',
          address: 't1abc12345678901234567890123456789',
          memo: 'not allowed',
        },
        { skipSaveLocalSyncItem: true, skipEventEmit: true },
      ),
    ).rejects.toMatchObject({
      key: ETranslations.privacy_memo_shielded_only__msg,
    });
  });

  it('allows adding a Zcash transparent address without a memo and a u1 address with a memo', async () => {
    const { service } = createService();
    await expect(
      service.addItem(
        {
          name: 'ZEC Public',
          networkId: 'zec--0',
          address: 't1abc12345678901234567890123456789',
        },
        { skipSaveLocalSyncItem: true, skipEventEmit: true },
      ),
    ).resolves.toBeUndefined();

    await expect(
      service.addItem(
        {
          name: 'ZEC Private',
          networkId: 'zec--0',
          address: 'u1shieldedaddress1234567890',
          memo: 'allowed',
        },
        { skipSaveLocalSyncItem: true, skipEventEmit: true },
      ),
    ).resolves.toBeUndefined();
  });

  it('still allows renaming a legacy transparent item whose memo was unchanged', async () => {
    const existing: IAddressItem = {
      id: 'legacy-1',
      name: 'Old Name',
      networkId: 'zec--0',
      address: 't1abc12345678901234567890123456789',
      memo: 'legacy memo',
    };
    const { service } = createService([existing]);
    await expect(
      service.updateItem(
        { ...existing, name: 'New Name' },
        { skipSaveLocalSyncItem: true, skipEventEmit: true },
      ),
    ).resolves.toBeUndefined();
  });

  it('marks portfolio unsupported for Monero and Zcash private addresses while keeping Zcash t1 and EVM supported without per-item vault calls', async () => {
    const { service } = createService([
      {
        id: 'xmr-1',
        name: 'Monero',
        networkId: 'xmr--0',
        address:
          '43ZCK1TYn3t4ZYCJyCqG9pV4qyb3io2MEiPG19QA1WXEBa41umJydrAcU5kgRVG9MRGr93uy42SbKQhW9NGgzvSv95kqnFS',
      },
      {
        id: 'zec-private',
        name: 'ZEC Private',
        networkId: 'zec--0',
        address: 'u1shieldedaddress1234567890',
      },
      {
        id: 'zec-public',
        name: 'ZEC Public',
        networkId: 'zec--0',
        address: `t1${'A'.repeat(33)}`,
      },
      {
        id: 'evm-1',
        name: 'ETH',
        networkId: 'evm--1',
        address: '0x1111111111111111111111111111111111111111',
      },
    ]);

    const { items } = await service.getNetworkItems();
    expect(
      items.map(({ id, isPortfolioSupported }) => ({
        id,
        isPortfolioSupported,
      })),
    ).toEqual([
      { id: 'xmr-1', isPortfolioSupported: false },
      { id: 'zec-private', isPortfolioSupported: false },
      { id: 'zec-public', isPortfolioSupported: true },
      { id: 'evm-1', isPortfolioSupported: true },
    ]);

    // Vault settings are deduplicated per networkId (3 unique networks for 4 items)
    // and list reads never invoke the vault-backed watching validator.
    expect(
      service.backgroundApi.serviceNetwork.getVaultSettings,
    ).toHaveBeenCalledTimes(3);
    expect(
      service.backgroundApi.serviceValidator.localValidateWatchingAddress,
    ).not.toHaveBeenCalled();
  });
});
