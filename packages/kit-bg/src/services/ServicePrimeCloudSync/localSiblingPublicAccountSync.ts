import { DEV_UNKNOWN_AVATAR_DEVICE_ID } from '@onekeyhq/shared/src/consts/dbConsts';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import type { ICloudPublicAccountSnapshot } from '@onekeyhq/shared/types/prime/publicAccountSnapshot';

import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';

import {
  buildPublicAccountSnapshot,
  getLocalPublicAccountWalletMatchKey,
  publicAccountSnapshotToAccount,
  publicAccountSyncIdentityEqual,
} from './publicAccountSnapshot';
import { importPublicAccountSnapshots } from './publicAccountSnapshotImport';
import { isEligibleSyncedQrWallet } from './qrWalletSyncUtils';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';
import type {
  IDBAccount,
  IDBIndexedAccount,
  IDBWallet,
} from '../../dbs/local/types';

function isSupportedSiblingWalletId(walletId: string): boolean {
  return (
    accountUtils.isHwWallet({ walletId }) ||
    accountUtils.isQrWallet({ walletId })
  );
}

async function isEligibleSiblingDevice({
  backgroundApi,
  wallet,
}: {
  backgroundApi: IBackgroundApi;
  wallet: IDBWallet;
}): Promise<boolean> {
  if (wallet.isMocked || wallet.isTemp || !wallet.associatedDevice) {
    return false;
  }
  const device =
    typeof backgroundApi.localDb?.getDeviceSafe === 'function'
      ? await backgroundApi.localDb.getDeviceSafe(wallet.associatedDevice)
      : undefined;
  if (!device) {
    return false;
  }
  if (accountUtils.isQrWallet({ walletId: wallet.id })) {
    return (
      Boolean(device.deviceId) &&
      device.deviceId !== DEV_UNKNOWN_AVATAR_DEVICE_ID &&
      isEligibleSyncedQrWallet({
        wallet,
        dbDevice: device,
        requireDevice: false,
      })
    );
  }
  return (device.vendor ?? EHardwareVendor.onekey) === EHardwareVendor.onekey;
}

async function findLocalSiblingWallets({
  backgroundApi,
  walletId,
}: {
  backgroundApi: IBackgroundApi;
  walletId: string;
}): Promise<{ sourceWallet: IDBWallet; siblings: IDBWallet[] } | undefined> {
  const { localDb } = backgroundApi;
  if (
    typeof localDb?.getWalletSafe !== 'function' ||
    typeof localDb?.getAllWallets !== 'function'
  ) {
    return undefined;
  }
  const sourceWallet = await localDb.getWalletSafe({ walletId });
  const matchKey = sourceWallet
    ? getLocalPublicAccountWalletMatchKey(sourceWallet)
    : undefined;
  if (!sourceWallet || !matchKey) {
    return undefined;
  }
  const { wallets } = await localDb.getAllWallets();
  const candidates = wallets.filter(
    (candidate) =>
      candidate &&
      candidate.id !== sourceWallet.id &&
      getLocalPublicAccountWalletMatchKey(candidate) === matchKey,
  );
  if (!candidates.length) {
    return undefined;
  }
  if (
    !(await isEligibleSiblingDevice({ backgroundApi, wallet: sourceWallet }))
  ) {
    return undefined;
  }
  const siblings: IDBWallet[] = [];
  for (const candidate of candidates) {
    if (await isEligibleSiblingDevice({ backgroundApi, wallet: candidate })) {
      siblings.push(candidate);
    }
  }
  if (!siblings.length) {
    return undefined;
  }
  return { sourceWallet, siblings };
}

export async function syncCreatedPublicAccountsToLocalSiblings({
  backgroundApi,
  walletId,
  accounts,
  skipEventEmit,
  applyRestoreSyncPolicy,
}: {
  backgroundApi: IBackgroundApi;
  walletId: string;
  accounts: readonly IDBAccount[];
  skipEventEmit?: boolean;
  applyRestoreSyncPolicy?: boolean;
}): Promise<void> {
  if (
    applyRestoreSyncPolicy ||
    !accounts.length ||
    !isSupportedSiblingWalletId(walletId)
  ) {
    return;
  }

  try {
    const { localDb, serviceKeylessCloudSync, servicePrimeCloudSync } =
      backgroundApi;
    const initialMatch = await findLocalSiblingWallets({
      backgroundApi,
      walletId,
    });
    if (!initialMatch) {
      return;
    }

    const importGeneration =
      typeof servicePrimeCloudSync?.getPublicAccountSnapshotImportGeneration ===
      'function'
        ? servicePrimeCloudSync.getPublicAccountSnapshotImportGeneration()
        : 0;
    const isCurrent = () => {
      const currentImportGen =
        typeof servicePrimeCloudSync?.getPublicAccountSnapshotImportGeneration ===
        'function'
          ? servicePrimeCloudSync.getPublicAccountSnapshotImportGeneration()
          : 0;
      return currentImportGen === importGeneration;
    };

    const runImport = async () => {
      if (!isCurrent()) {
        return;
      }
      // Re-verify source wallet and created accounts after acquiring the import
      // lock so accounts deleted while waiting for the lock are not resurrected.
      const currentMatch = await findLocalSiblingWallets({
        backgroundApi,
        walletId,
      });
      if (!currentMatch || !isCurrent()) {
        return;
      }
      const { sourceWallet } = currentMatch;

      const effectiveAccounts =
        typeof localDb.getRecordsByIds === 'function'
          ? (
              await localDb.getRecordsByIds({
                name: ELocalDBStoreNames.Account,
                ids: accounts.map((account) => account.id),
              })
            ).records.filter((record): record is IDBAccount => Boolean(record))
          : accounts;
      if (!effectiveAccounts.length || !isCurrent()) {
        return;
      }

      const snapshots: ICloudPublicAccountSnapshot[] = [];
      for (const account of effectiveAccounts) {
        try {
          const snapshot = buildPublicAccountSnapshot({
            wallet: sourceWallet,
            account,
          });
          if (snapshot) {
            snapshots.push(snapshot);
          }
        } catch {
          // Unsupported chains or transient malformed metadata never block creation.
        }
      }
      if (!snapshots.length) {
        return;
      }

      const syncCredential =
        typeof serviceKeylessCloudSync?.getLocalMutationSyncCredential ===
        'function'
          ? await serviceKeylessCloudSync
              .getLocalMutationSyncCredential()
              .catch(() => undefined)
          : undefined;
      if (!isCurrent()) {
        return;
      }
      const applied = await importPublicAccountSnapshots({
        backgroundApi,
        snapshots,
        syncCredential,
        action: 'copy',
        isCurrent,
      });
      if (
        !skipEventEmit &&
        (applied.added > 0 || applied.indexedAccountsChanged)
      ) {
        appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
      }
    };

    if (
      typeof serviceKeylessCloudSync?.runWithCloudAccountImportLock ===
      'function'
    ) {
      await serviceKeylessCloudSync.runWithCloudAccountImportLock(runImport);
    } else {
      await runImport();
    }
  } catch {
    // Best-effort local sibling replay must never fail or disrupt account creation.
  }
}

export type ILocalSiblingAccountRemovalPlan = {
  expectedAccountsByWalletId: Map<string, IDBAccount[]>;
  indexedAccountIdsToRemove: string[];
};

export async function prepareLocalSiblingAccountRemoval({
  backgroundApi,
  walletId,
  account,
  indexedAccount,
}: {
  backgroundApi: IBackgroundApi;
  walletId: string;
  account?: IDBAccount;
  indexedAccount?: IDBIndexedAccount;
}): Promise<ILocalSiblingAccountRemovalPlan | undefined> {
  if (!walletId || !isSupportedSiblingWalletId(walletId)) {
    return undefined;
  }
  if (!account && !indexedAccount) {
    return undefined;
  }

  try {
    const match = await findLocalSiblingWallets({ backgroundApi, walletId });
    if (!match) {
      return undefined;
    }
    const { sourceWallet, siblings } = match;
    const { localDb } = backgroundApi;

    // Only project Account rows when removing an individual account.
    // Removing an IndexedAccount mirrors LocalDbBase.removeIndexedAccount,
    // which deletes only the IndexedAccount row and keeps child Account rows
    // (preserving claimed UTXO/Bitcoin addresses on re-add).
    const snapshots: ICloudPublicAccountSnapshot[] = [];
    if (account) {
      const storedAccount =
        typeof localDb.getAccountSafe === 'function'
          ? await localDb.getAccountSafe({ accountId: account.id })
          : undefined;
      try {
        const snapshot = buildPublicAccountSnapshot({
          wallet: sourceWallet,
          account: storedAccount ?? account,
        });
        if (snapshot) {
          snapshots.push(snapshot);
        }
      } catch {
        // Unsupported chains remain untouched.
      }
    }

    const expectedAccountsByWalletId = new Map<string, IDBAccount[]>();
    const indexedAccountIdsToRemove = new Set<string>();

    for (const sibling of siblings) {
      if (indexedAccount) {
        indexedAccountIdsToRemove.add(
          accountUtils.buildIndexedAccountId({
            walletId: sibling.id,
            index: indexedAccount.index,
          }),
        );
      }
      if (snapshots.length) {
        const projected = snapshots.map((snapshot) =>
          publicAccountSnapshotToAccount(snapshot, sibling.id),
        );
        expectedAccountsByWalletId.set(sibling.id, projected);
      }
    }

    if (!expectedAccountsByWalletId.size && !indexedAccountIdsToRemove.size) {
      return undefined;
    }

    return {
      expectedAccountsByWalletId,
      indexedAccountIdsToRemove: Array.from(indexedAccountIdsToRemove),
    };
  } catch {
    return undefined;
  }
}

export async function applyLocalSiblingAccountRemoval({
  backgroundApi,
  plan,
}: {
  backgroundApi: IBackgroundApi;
  plan: ILocalSiblingAccountRemovalPlan | undefined;
}): Promise<void> {
  if (!plan) {
    return;
  }

  try {
    const { localDb, serviceKeylessCloudSync, serviceDApp } = backgroundApi;
    if (
      typeof localDb?.withSpaceFreeingTransaction !== 'function' &&
      typeof localDb?.withTransaction !== 'function'
    ) {
      return;
    }

    const removedAccountIds: string[] = [];
    const removedIndexedAccountIds: string[] = [];

    const runRemoval = async () => {
      const executeRemovalTx = async (
        tx: Parameters<Parameters<typeof localDb.withTransaction>[1]>[0],
      ) => {
        const allProjectedIds = Array.from(
          plan.expectedAccountsByWalletId.values(),
        )
          .flat()
          .map((item) => item.id);

        const toRemoveByWalletId = new Map<string, Set<string>>();
        const toRemoveIds = new Set<string>();

        if (allProjectedIds.length) {
          const { records: existingRecords } = await localDb.txGetRecordsByIds({
            tx,
            name: ELocalDBStoreNames.Account,
            ids: allProjectedIds,
          });
          const existingById = new Map<string, IDBAccount>();
          for (const record of existingRecords) {
            if (record) {
              existingById.set(record.id, record);
            }
          }

          for (const [
            siblingWalletId,
            projectedList,
          ] of plan.expectedAccountsByWalletId) {
            for (const projected of projectedList) {
              const existing = existingById.get(projected.id);
              if (
                existing &&
                publicAccountSyncIdentityEqual(existing, projected)
              ) {
                toRemoveIds.add(existing.id);
                const set =
                  toRemoveByWalletId.get(siblingWalletId) || new Set();
                set.add(existing.id);
                toRemoveByWalletId.set(siblingWalletId, set);
              }
            }
          }
        }

        if (toRemoveIds.size) {
          const idsList = Array.from(toRemoveIds);
          await localDb.txRemoveRecords({
            tx,
            name: ELocalDBStoreNames.Account,
            ids: idsList,
            ignoreNotFound: true,
          });
          removedAccountIds.push(...idsList);

          const { records: existingWallets } = await localDb.txGetRecordsByIds({
            tx,
            name: ELocalDBStoreNames.Wallet,
            ids: Array.from(toRemoveByWalletId.keys()),
          });
          for (const existingWallet of existingWallets) {
            if (existingWallet) {
              const ids = toRemoveByWalletId.get(existingWallet.id);
              const currentAccounts = Array.from(existingWallet.accounts || []);
              if (ids && currentAccounts.some((id) => ids.has(id))) {
                await localDb.txUpdateWallet({
                  tx,
                  walletId: existingWallet.id,
                  updater: (wallet) => {
                    wallet.accounts = Array.from(wallet.accounts || []).filter(
                      (id) => !ids.has(id),
                    );
                    return wallet;
                  },
                });
              }
            }
          }
        }

        if (plan.indexedAccountIdsToRemove.length) {
          const { records: existingIndexed } = await localDb.txGetRecordsByIds({
            tx,
            name: ELocalDBStoreNames.IndexedAccount,
            ids: plan.indexedAccountIdsToRemove,
          });
          const removableIndexedIds = existingIndexed
            .filter((item): item is IDBIndexedAccount => Boolean(item))
            .map((item) => item.id);
          if (removableIndexedIds.length) {
            await localDb.txRemoveRecords({
              tx,
              name: ELocalDBStoreNames.IndexedAccount,
              ids: removableIndexedIds,
              ignoreNotFound: true,
            });
            removedIndexedAccountIds.push(...removableIndexedIds);
          }
        }
      };

      // Removing records frees space, so stay available when the disk-full guard is raised.
      if (typeof localDb.withSpaceFreeingTransaction === 'function') {
        await localDb.withSpaceFreeingTransaction(
          EIndexedDBBucketNames.account,
          executeRemovalTx,
          { skipCloudCredentialWarmup: true },
        );
      } else {
        await localDb.withTransaction(
          EIndexedDBBucketNames.account,
          executeRemovalTx,
          { skipCloudCredentialWarmup: true, allowWhenStorageFull: true },
        );
      }

      if (
        typeof serviceDApp?.removeDappConnectionAfterAccountRemove ===
        'function'
      ) {
        for (const accountId of removedAccountIds) {
          await serviceDApp
            .removeDappConnectionAfterAccountRemove({ accountId })
            .catch(() => undefined);
        }
        for (const indexedAccountId of removedIndexedAccountIds) {
          await serviceDApp
            .removeDappConnectionAfterAccountRemove({ indexedAccountId })
            .catch(() => undefined);
        }
      }
    };

    if (
      typeof serviceKeylessCloudSync?.runWithCloudAccountImportLock ===
      'function'
    ) {
      await serviceKeylessCloudSync.runWithCloudAccountImportLock(runRemoval);
    } else {
      await runRemoval();
    }
  } catch {
    // Best-effort local sibling removal must never fail or disrupt account deletion.
  }
}
