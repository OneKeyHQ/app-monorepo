import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { ICloudPublicAccountSnapshot } from '@onekeyhq/shared/types/prime/publicAccountSnapshot';

import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';

import {
  buildPublicAccountSnapshot,
  getLocalPublicAccountWalletMatchKey,
} from './publicAccountSnapshot';
import { importPublicAccountSnapshots } from './publicAccountSnapshotImport';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';
import type { IDBAccount } from '../../dbs/local/types';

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
    (!accountUtils.isHwWallet({ walletId }) &&
      !accountUtils.isQrWallet({ walletId }))
  ) {
    return;
  }

  try {
    const { localDb, serviceKeylessCloudSync, servicePrimeCloudSync } =
      backgroundApi;
    if (
      typeof localDb?.getWalletSafe !== 'function' ||
      typeof localDb?.getAllWallets !== 'function'
    ) {
      return;
    }

    const sourceWallet = await localDb.getWalletSafe({ walletId });
    const matchKey = sourceWallet
      ? getLocalPublicAccountWalletMatchKey(sourceWallet)
      : undefined;
    if (!sourceWallet || !matchKey) {
      return;
    }

    const { wallets } = await localDb.getAllWallets();
    const hasSibling = wallets.some(
      (candidate) =>
        candidate &&
        candidate.id !== sourceWallet.id &&
        getLocalPublicAccountWalletMatchKey(candidate) === matchKey,
    );
    if (!hasSibling) {
      return;
    }

    const storedRecords =
      typeof localDb.getRecordsByIds === 'function'
        ? (
            await localDb.getRecordsByIds({
              name: ELocalDBStoreNames.Account,
              ids: accounts.map((account) => account.id),
            })
          ).records.filter((record): record is IDBAccount => Boolean(record))
        : [];
    const effectiveAccounts = storedRecords.length ? storedRecords : accounts;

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

    const keyGeneration =
      typeof serviceKeylessCloudSync?.getCloudAccountImportGeneration ===
      'function'
        ? serviceKeylessCloudSync.getCloudAccountImportGeneration()
        : 0;
    const importGeneration =
      typeof servicePrimeCloudSync?.getPublicAccountSnapshotImportGeneration ===
      'function'
        ? servicePrimeCloudSync.getPublicAccountSnapshotImportGeneration()
        : 0;
    const isCurrent = () => {
      const currentKeyGen =
        typeof serviceKeylessCloudSync?.getCloudAccountImportGeneration ===
        'function'
          ? serviceKeylessCloudSync.getCloudAccountImportGeneration()
          : 0;
      const currentImportGen =
        typeof servicePrimeCloudSync?.getPublicAccountSnapshotImportGeneration ===
        'function'
          ? servicePrimeCloudSync.getPublicAccountSnapshotImportGeneration()
          : 0;
      return (
        currentKeyGen === keyGeneration && currentImportGen === importGeneration
      );
    };

    const runImport = async () => {
      if (!isCurrent()) {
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
