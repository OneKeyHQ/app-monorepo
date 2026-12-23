import { Semaphore } from 'async-mutex';
import { bech32, bech32m } from 'bech32';

import { decodeSensitiveTextAsync } from '@onekeyhq/core/src/secret';
import { hash160 } from '@onekeyhq/core/src/secret/hash';
import {
  backgroundClass,
  backgroundMethod,
  toastIfError,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { getRetiredPresetNetwork } from '@onekeyhq/shared/src/config/presetNetworks';
import {
  IMPL_ADA,
  IMPL_BCH,
  IMPL_BTC,
  IMPL_CFX,
  IMPL_CKB,
  IMPL_COSMOS,
  IMPL_KASPA,
  IMPL_LTC,
  IMPL_NEXA,
  IMPL_SCDO,
  IMPL_TBTC,
  IMPL_TON,
  IMPL_ZCASH,
} from '@onekeyhq/shared/src/engine/engineConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EChangeHistoryContentType,
  EChangeHistoryEntityType,
} from '@onekeyhq/shared/src/types/changeHistory';
import bufferUtils from '@onekeyhq/shared/src/utils/bufferUtils';
import { getUnsupportedMemoAddressMessageKey } from '@onekeyhq/shared/src/utils/memoAddressPolicyUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IAddressItem,
  IAddressNetworkItem,
} from '@onekeyhq/shared/types/addressBook';

import { type IDBCloudSyncItem } from '../dbs/local/types';
import { addressBookPersistAtom } from '../states/jotai/atoms/addressBooks';
import { localWalletText } from '../vaults/localWallet/messages';

import ServiceBase from './ServiceBase';

const HEX_ADDRESS = /^0x[0-9a-f]+$/i;
// Networks that write addresses in bech32, where one address is valid in
// lower case and in capitals (as a QR code writes it) and in no mix of them.
const BECH32_ADDRESS_IMPLS = new Set<string>([
  IMPL_BTC,
  IMPL_TBTC,
  IMPL_LTC,
  IMPL_COSMOS,
  IMPL_ADA,
  IMPL_CKB,
  IMPL_ZCASH,
]);
// Above any address here (BIP-173's own 90 is short of Cardano's and Nervos').
const BECH32_LENGTH_LIMIT = 1023;
// Read by its checksum, not by how the text looks: a base58 key can be written
// in one case throughout too.
const isBech32Text = (text: string) =>
  Boolean(
    bech32.decodeUnsafe(text, BECH32_LENGTH_LIMIT) ??
    bech32m.decodeUnsafe(text, BECH32_LENGTH_LIMIT),
  );
// Networks that write addresses as `prefix:payload` in base32 (CashAddr, and
// Conflux's CIP-37), which their validators take in lower case and in capitals
// and in no mix of them. The prefix sets these apart from the base58 legacy
// addresses of the same networks, which never carry one.
const PREFIXED_BASE32_ADDRESS_IMPLS = new Set<string>([
  IMPL_BCH,
  IMPL_NEXA,
  IMPL_KASPA,
  IMPL_CFX,
]);
const PREFIXED_BASE32_ADDRESS = /^[a-z\d.]+(:[a-z\d.]+)+$/i;
const isPrefixedBase32Text = (text: string) =>
  PREFIXED_BASE32_ADDRESS.test(text) &&
  (text === text.toLowerCase() || text === text.toUpperCase());
// TON's raw form, `workchain:hex`: hex without the 0x.
const TON_RAW_ADDRESS = /^-?\d+:[\da-f]{64}$/i;
// SCDO's own form, the shard and `S` ahead of hex without the 0x: its
// validator takes the letters in either case and reads no checksum from it.
const SCDO_ADDRESS = /^\ds[\da-f]{40}$/i;

function isCaseFoldedAddressPair(impl: string, saved: string, address: string) {
  if (BECH32_ADDRESS_IMPLS.has(impl)) {
    return isBech32Text(saved) && isBech32Text(address);
  }
  if (PREFIXED_BASE32_ADDRESS_IMPLS.has(impl)) {
    return isPrefixedBase32Text(saved) && isPrefixedBase32Text(address);
  }
  if (impl === IMPL_TON) {
    return TON_RAW_ADDRESS.test(saved) && TON_RAW_ADDRESS.test(address);
  }
  if (impl === IMPL_SCDO) {
    return SCDO_ADDRESS.test(saved) && SCDO_ADDRESS.test(address);
  }
  return false;
}

// Whether `address` names the address a contact holds, asked before the
// contact's name or allow-list status is put on an address it was not saved
// with. Case folds only where the encoding of the saved record's network
// carries none: 0x hex (EVM and the hex addresses of other networks), and
// bech32, prefixed base32, TON's raw hex and SCDO's hex on the networks that
// write addresses in them. Everywhere else it is part of the key: Solana takes any
// 32 bytes as a public key, so a string that differs from a contact's in case
// alone is another account, even when both are written in one case throughout,
// and must not be given the contact's name. Which contact a record is stays the lowercased address, as the sync
// key and the bulk import count it: see `strictAddressMatch`.
export function isContactAddress(
  contact: Pick<IAddressItem, 'address' | 'networkId'>,
  address: string,
) {
  const saved = contact.address;
  if (saved === address) {
    return true;
  }
  if (saved.toLowerCase() !== address.toLowerCase()) {
    return false;
  }
  if (HEX_ADDRESS.test(saved) && HEX_ADDRESS.test(address)) {
    return true;
  }
  return isCaseFoldedAddressPair(
    networkUtils.getNetworkImpl({ networkId: contact.networkId }),
    saved,
    address,
  );
}

@backgroundClass()
class ServiceAddressBook extends ServiceBase {
  mutex = new Semaphore(1);

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  // ---------------------------------------------------------------------------
  // Core data access (no password required)
  // ---------------------------------------------------------------------------

  private async setItems({
    items,
    skipEventEmit,
  }: {
    items: IAddressItem[];
    skipEventEmit?: boolean;
  }): Promise<void> {
    const { simpleDb } = this.backgroundApi;
    await simpleDb.addressBook.updateItems(items);

    if (!skipEventEmit) {
      await addressBookPersistAtom.set((prev) => ({
        ...prev,
        updateTimestamp: Date.now(),
      }));
    }

    void this.backgroundApi.serviceCloudBackup.requestAutoBackup();
  }

  private async getRawItems(): Promise<IAddressItem[]> {
    const { simpleDb } = this.backgroundApi;
    return simpleDb.addressBook.getItems();
  }

  // ---------------------------------------------------------------------------
  // Public read methods
  // ---------------------------------------------------------------------------

  @backgroundMethod()
  @toastIfError()
  async getNetworkItems(params?: {
    networkId?: string;
    exact?: boolean;
    includeRetiredNetworks?: boolean;
  }): Promise<{ items: IAddressNetworkItem[] }> {
    const { networkId, exact, includeRetiredNetworks } = params ?? {};
    let rawItems = await this.getRawItems();
    if (networkId) {
      if (exact) {
        rawItems = rawItems.filter((item) => item.networkId === networkId);
      } else {
        const [impl] = networkId.split('--');
        rawItems = rawItems.filter((item) =>
          item.networkId.startsWith(`${impl}--`),
        );
      }
    }
    const networkById = new Map<
      string,
      ReturnType<typeof this.backgroundApi.serviceNetwork.getNetworkSafe>
    >();
    const vaultSettingsById = new Map<
      string,
      ReturnType<typeof this.backgroundApi.serviceNetwork.getVaultSettings>
    >();
    const watchingRegexByPattern = new Map<string, RegExp>();

    const getNetworkCached = (id: string) => {
      let cached = networkById.get(id);
      if (!cached) {
        cached = this.backgroundApi.serviceNetwork.getNetworkSafe({
          networkId: id,
        });
        networkById.set(id, cached);
      }
      return cached;
    };

    const getVaultSettingsCached = (id: string) => {
      let cached = vaultSettingsById.get(id);
      if (!cached) {
        cached = this.backgroundApi.serviceNetwork.getVaultSettings({
          networkId: id,
        });
        vaultSettingsById.set(id, cached);
      }
      return cached;
    };

    const getWatchingRegex = (pattern: string) => {
      let regex = watchingRegexByPattern.get(pattern);
      if (!regex) {
        regex = new RegExp(pattern);
        watchingRegexByPattern.set(pattern, regex);
      }
      return regex;
    };

    const promises = rawItems.map(async (item) => {
      const retiredNetwork = getRetiredPresetNetwork(item.networkId);
      const network = retiredNetwork
        ? includeRetiredNetworks && retiredNetwork
        : await getNetworkCached(item.networkId);
      if (!network) {
        return undefined;
      }
      let isPortfolioSupported = false;
      if (!retiredNetwork) {
        try {
          const vaultSettings = await getVaultSettingsCached(item.networkId);
          if (vaultSettings.watchingAccountEnabled) {
            const watchingPattern =
              vaultSettings.localWallet?.watchingAddressPattern ??
              vaultSettings.localWallet?.publicAddressPattern;
            isPortfolioSupported = watchingPattern
              ? getWatchingRegex(watchingPattern).test(item.address.trim())
              : true;
          }
        } catch {
          isPortfolioSupported = false;
        }
      }
      return {
        ...item,
        network,
        isPortfolioSupported,
      };
    });
    const items = (await Promise.all(promises)).filter(Boolean);
    return { items };
  }

  @backgroundMethod()
  public async findItem(params: {
    networkImpl?: string;
    networkId?: string;
    address?: string;
    name?: string;
    // Set where the contact vouches for the address (its name, its allow-list
    // status). Left out where the record itself is looked for (duplicates,
    // sync), which goes by the lowercased address.
    strictAddressMatch?: boolean;
  }): Promise<IAddressItem | undefined> {
    const items = await this.getRawItems();
    return this._findItemByConditions({ items, ...params });
  }

  @backgroundMethod()
  public async findItemById({
    id,
  }: {
    id: string;
  }): Promise<IAddressItem | undefined> {
    const items = await this.getRawItems();
    return items.find((i) => i.id === id);
  }

  @backgroundMethod()
  async getItemsByNetwork(params: {
    networkId?: string;
  }): Promise<IAddressItem[]> {
    const { networkId } = params;
    const items = await this.getRawItems();
    if (!networkId) {
      return items;
    }
    if (networkUtils.isEvmNetwork({ networkId })) {
      return items.filter((item) =>
        networkUtils.isEvmNetwork({ networkId: item.networkId }),
      );
    }
    return items.filter((item) => item.networkId === networkId);
  }

  // ---------------------------------------------------------------------------
  // Validation
  // ---------------------------------------------------------------------------

  private async validateItem(item: IAddressItem, isUpdate = false) {
    const { serviceValidator } = this.backgroundApi;
    if (item.name.length > 24) {
      throw new OneKeyLocalError('Name is too long');
    }
    let result = await this.findItem({ address: item.address });
    if (result && (!item.id || result.id !== item.id)) {
      throw new OneKeyLocalError('Address already exist');
    }
    result = await this.findItem({ name: item.name });
    if (result && (!item.id || result.id !== item.id)) {
      throw new OneKeyLocalError('Name already exist');
    }
    const { networkId, address } = item;
    if (getRetiredPresetNetwork(networkId)) {
      const previous =
        isUpdate && item.id && (await this.findItemById({ id: item.id }));
      if (
        !previous ||
        previous.networkId !== networkId ||
        previous.address !== address ||
        !(await serviceValidator.localValidateAddress({ networkId, address }))
          .isValid
      ) {
        throw new OneKeyLocalError('Invalid address');
      }
      return;
    }
    if (
      (await serviceValidator.validateAddress({ networkId, address })) !==
      'valid'
    ) {
      throw new OneKeyLocalError('Invalid address');
    }
    if (item.memo) {
      const vaultSettings =
        await this.backgroundApi.serviceNetwork.getVaultSettings({
          networkId: item.networkId,
        });
      const unsupportedMemoKey = getUnsupportedMemoAddressMessageKey({
        vaultSettings,
        address: item.address,
        memo: item.memo,
      });
      if (unsupportedMemoKey) {
        const existing = item.id
          ? await this.findItemById({ id: item.id })
          : undefined;
        if (!existing || existing.memo !== item.memo) {
          throw new OneKeyLocalError({
            key: unsupportedMemoKey,
            message: localWalletText(unsupportedMemoKey),
          });
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Cloud sync helpers
  // ---------------------------------------------------------------------------

  async buildAddressBookSyncItems({
    items,
    isDeleted,
  }: {
    items: IAddressItem[];
    isDeleted: boolean | undefined;
  }): Promise<IDBCloudSyncItem[]> {
    const syncManagers = this.backgroundApi.servicePrimeCloudSync.syncManagers;
    const syncCredential =
      await this.backgroundApi.servicePrimeCloudSync.getSyncCredentialSafe();

    const syncItems = (
      await Promise.all(
        items.map(async (item) => {
          return syncManagers.addressBook.buildSyncItemByDBQuery({
            syncCredential,
            dbRecord: item,
            isDeleted,
            dataTime: undefined,
          });
        }),
      )
    ).filter(Boolean);
    return syncItems;
  }

  async withAddressBookCloudSync({
    fn,
    items,
    isDeleted,
    skipSaveLocalSyncItem,
  }: {
    fn: () => Promise<void>;
    items: IAddressItem[];
    isDeleted: boolean | undefined;
    skipSaveLocalSyncItem: boolean | undefined;
    skipEventEmit: boolean | undefined;
  }) {
    let syncItems: IDBCloudSyncItem[] = [];
    if (!skipSaveLocalSyncItem) {
      syncItems = await this.buildAddressBookSyncItems({
        items,
        isDeleted,
      });
    }
    await this.backgroundApi.localDb.addAndUpdateFreshSyncItems({
      items: syncItems,
      fn,
    });
  }

  // ---------------------------------------------------------------------------
  // Write operations (no password required)
  // ---------------------------------------------------------------------------

  async addItemFn(
    newObj: IAddressItem,
    options: {
      skipSaveLocalSyncItem: boolean | undefined;
      skipEventEmit: boolean | undefined;
    },
  ) {
    await this.mutex.runExclusive(async () => {
      const items = await this.getRawItems();
      newObj.id = newObj.id || generateUUID();
      newObj.createdAt = newObj.createdAt || Date.now();
      newObj.updatedAt = newObj.updatedAt || Date.now();
      items.push(newObj);

      await this.withAddressBookCloudSync({
        fn: async () => {
          await this.setItems({
            items,
            skipEventEmit: options.skipEventEmit,
          });
          defaultLogger.setting.page.addAddressBook({
            network: newObj.networkId,
          });
        },
        items: [newObj],
        isDeleted: false,
        skipSaveLocalSyncItem: options.skipSaveLocalSyncItem,
        skipEventEmit: options.skipEventEmit,
      });
    });
  }

  @backgroundMethod()
  public async addItem(
    newObj: IAddressItem,
    options: {
      skipSaveLocalSyncItem?: boolean;
      skipEventEmit?: boolean;
    } = {},
  ) {
    await this.validateItem(newObj);

    await this.addItemFn(newObj, {
      skipSaveLocalSyncItem: options.skipSaveLocalSyncItem,
      skipEventEmit: options.skipEventEmit,
    });
  }

  async updateItemFn(
    obj: IAddressItem,
    options: {
      skipSaveLocalSyncItem: boolean | undefined;
      skipEventEmit: boolean | undefined;
    },
  ) {
    await this.mutex.runExclusive(async () => {
      const items = await this.getRawItems();
      const dataIndex = items.findIndex((i) => i.id === obj.id);
      if (dataIndex >= 0) {
        const data = items[dataIndex];

        const newObj = { ...data, ...obj };
        newObj.updatedAt = newObj.updatedAt || Date.now();
        items[dataIndex] = newObj;

        await this.withAddressBookCloudSync({
          fn: async () => {
            await this.setItems({
              items,
              skipEventEmit: options.skipEventEmit,
            });
            // Check if name is changing and record history if it is
            if (obj.id && obj.name && data.name !== obj.name) {
              await this.backgroundApi.simpleDb.changeHistory.addChangeHistory({
                items: [
                  {
                    entityType: EChangeHistoryEntityType.AddressBook,
                    entityId: obj.id,
                    contentType: EChangeHistoryContentType.Name,
                    oldValue: data.name,
                    value: obj.name,
                  },
                ],
              });
            }
          },
          items: [newObj],
          isDeleted: false,
          skipSaveLocalSyncItem: options.skipSaveLocalSyncItem,
          skipEventEmit: options.skipEventEmit,
        });
      } else {
        throw new OneKeyLocalError(
          `Failed to find item with id = ${obj.id || ''}`,
        );
      }
    });
  }

  @backgroundMethod()
  public async updateItem(
    obj: IAddressItem,
    options: {
      skipSaveLocalSyncItem?: boolean;
      skipEventEmit?: boolean;
    } = {},
  ) {
    if (!obj.id) {
      throw new OneKeyLocalError('Missing id');
    }

    await this.validateItem(obj, true);

    await this.updateItemFn(obj, {
      skipSaveLocalSyncItem: options.skipSaveLocalSyncItem,
      skipEventEmit: options.skipEventEmit,
    });
  }

  async removeItemFn(
    removedItem: IAddressItem,
    options: {
      skipSaveLocalSyncItem: boolean | undefined;
      skipEventEmit: boolean | undefined;
    },
  ) {
    await this.mutex.runExclusive(async () => {
      const items = await this.getRawItems();
      await this.withAddressBookCloudSync({
        fn: async () => {
          const data = items.filter((i) => i.id !== removedItem.id);
          await this.setItems({
            items: data,
            skipEventEmit: options.skipEventEmit,
          });
          const remove = items.filter((i) => i.id === removedItem.id);
          if (remove.length > 0) {
            remove.forEach((o) => {
              defaultLogger.setting.page.removeAddressBook({
                network: o.networkId,
              });
            });
          }
        },
        items: [removedItem],
        isDeleted: true,
        skipSaveLocalSyncItem: options.skipSaveLocalSyncItem,
        skipEventEmit: options.skipEventEmit,
      });
    });
  }

  @backgroundMethod()
  public async removeItem(
    id: string,
    options: {
      skipSaveLocalSyncItem?: boolean;
      skipEventEmit?: boolean;
    } = {},
  ) {
    const items = await this.getRawItems();
    const removedItem = items.find((i) => i.id === id);
    if (!removedItem) {
      throw new OneKeyLocalError(`Failed to find item with id = ${id}`);
    }

    return this.removeItemFn(removedItem, {
      skipSaveLocalSyncItem: options.skipSaveLocalSyncItem,
      skipEventEmit: options.skipEventEmit,
    });
  }

  @backgroundMethod()
  async clearAllItems() {
    await this.mutex.runExclusive(async () => {
      await this.setItems({ items: [] });
    });
  }

  // ---------------------------------------------------------------------------
  // Bulk import (for migration & backup restore)
  // ---------------------------------------------------------------------------

  @backgroundMethod()
  async bulkSetItemsWithUniq(items: IAddressItem[]) {
    await this.mutex.runExclusive(async () => {
      const currentItems = await this.getRawItems();
      const currentAddressSet = new Set(
        currentItems.map((i) => i.address.toLowerCase()),
      );
      const currentNameSet = new Set(
        currentItems.map((i) => i.name.toLowerCase()),
      );
      const itemsUniq: IAddressItem[] = [];
      for (let i = 0; i < items.length; i += 1) {
        const o = items[i];
        const lowerCaseAddress = o.address.toLowerCase();
        const lowerCaseName = o.name.toLowerCase();
        if (!currentAddressSet.has(lowerCaseAddress)) {
          if (currentNameSet.has(lowerCaseName)) {
            await timerUtils.wait(5);
            o.name = `${o.name} (${Date.now()})`;
          }
          itemsUniq.push(o);
          currentAddressSet.add(lowerCaseAddress);
          currentNameSet.add(o.name.toLowerCase());
        }
      }
      const itemsToAdd = currentItems.concat(itemsUniq);
      await this.setItems({ items: itemsToAdd });
    });
  }

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  _findItemByConditions({
    items,
    networkId,
    networkImpl,
    address,
    name,
    strictAddressMatch,
  }: {
    items: IAddressItem[];
    networkId?: string;
    networkImpl?: string;
    address?: string;
    name?: string;
    strictAddressMatch?: boolean;
  }): IAddressItem | undefined {
    return items.find((item) => {
      const conditions = [];

      if (networkId) {
        conditions.push(() => item.networkId === networkId);
      }

      if (networkImpl) {
        conditions.push(() => {
          const impl = networkUtils.getNetworkImpl({
            networkId: item.networkId,
          });
          return impl === networkImpl;
        });
      }

      if (address) {
        conditions.push(() =>
          strictAddressMatch
            ? isContactAddress(item, address)
            : item.address.toLowerCase() === address.toLowerCase(),
        );
      }

      if (name) {
        conditions.push(() => item.name.toLowerCase() === name.toLowerCase());
      }

      if (conditions.length === 0) {
        return false;
      }

      return conditions.every((condition) => condition());
    });
  }

  @backgroundMethod()
  public async stringifyItems() {
    const { serviceNetwork } = this.backgroundApi;
    const rawItems = await this.getRawItems();
    const result: string[] = [];
    for (let i = 0; i < rawItems.length; i += 1) {
      const item = rawItems[i];
      const network = await serviceNetwork.getNetworkSafe({
        networkId: item.networkId,
      });
      if (network) {
        const title = network.id.startsWith('evm--') ? 'EVM' : network.name;
        const text = `${title} ${item.name} ${item.address}`;
        result.push(text);
      }
    }
    return result.join('\n');
  }

  @backgroundMethod()
  public async hideDialogInfo() {
    await addressBookPersistAtom.set((prev) => ({
      ...prev,
      hideDialogInfo: true,
    }));
  }

  // ---------------------------------------------------------------------------
  // Migration: remove hash verification (run once at app unlock)
  // ---------------------------------------------------------------------------

  @backgroundMethod()
  async migrateRemoveHash({ password }: { password: string }) {
    await this.mutex.runExclusive(async () => {
      const { simpleDb } = this.backgroundApi;
      const { items, hash } = await simpleDb.addressBook.getItemsAndHash();

      // Already migrated or fresh install
      if (!hash) {
        return;
      }

      // Verify hash one last time (best effort, never lose data)
      try {
        const isValid = await this._verifyHashLegacy({
          itemsToVerify: items,
          password,
        });
        if (!isValid) {
          console.warn(
            'Address book hash mismatch during migration, keeping items',
          );
        }
      } catch (e) {
        console.warn(
          'Address book hash verification failed during migration',
          e,
        );
      }

      // Clear hash and backup hash, items are preserved
      await simpleDb.addressBook.updateItemsAndHash({ items, hash: '' });
      await simpleDb.addressBook.clearBackupHash();
    });
  }

  // Legacy hash helpers (kept only for migration)

  private async _computeItemsHashLegacy(
    items: IAddressItem[],
    password: string,
  ): Promise<string> {
    const salt = await decodeSensitiveTextAsync({ encodedText: password });
    const itemString = stableStringify(items);
    return bufferUtils.bytesToHex(
      await hash160(bufferUtils.toBuffer(`${itemString}${salt}`, 'utf-8')),
    );
  }

  private async _verifyHashLegacy({
    itemsToVerify,
    password,
  }: {
    itemsToVerify: IAddressItem[];
    password: string;
  }): Promise<boolean> {
    const { simpleDb } = this.backgroundApi;
    const { hash } = await simpleDb.addressBook.getItemsAndHash();
    if (itemsToVerify.length === 0) {
      return true;
    }
    const itemsHash = await this._computeItemsHashLegacy(
      itemsToVerify,
      password,
    );
    if (itemsHash === hash) {
      return true;
    }
    const backupHash = await simpleDb.addressBook.getBackupHash();
    if (itemsHash === backupHash) {
      return true;
    }
    return false;
  }
}

export default ServiceAddressBook;
