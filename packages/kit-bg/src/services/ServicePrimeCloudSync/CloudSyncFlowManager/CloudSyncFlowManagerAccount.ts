import {
  EPrimeCloudSyncDataType,
  PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
} from '@onekeyhq/shared/src/consts/primeConsts';
import {
  IncorrectMasterPassword,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { ICloudAccountRestoreDeferredReason } from '@onekeyhq/shared/src/logger/scopes/cloudSync/scenes/account';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import type {
  ICloudSyncCredential,
  ICloudSyncDBRecords,
  ICloudSyncPayloadAccount,
  ICloudSyncTargetAccount,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';
import type {
  ICloudPublicAccountSnapshot,
  ICloudPublicAccountSnapshotResult,
} from '@onekeyhq/shared/types/prime/publicAccountSnapshot';

import { ELocalDBStoreNames } from '../../../dbs/local/localDBStoreNames';
import { logHardwareCloudSyncDiagnostic } from '../../ServiceKeylessCloudSync/hardwareCloudSyncLog';
import cloudSyncItemBuilder from '../cloudSyncItemBuilder';
import { isPublicAccountCreationContext } from '../publicAccountCreationContext';
import {
  PUBLIC_ACCOUNT_IMPORT_BATCH_SIZE,
  PUBLIC_ACCOUNT_SNAPSHOT_PREFIX,
  PublicAccountSnapshotUnsupportedError,
  buildPublicAccountSnapshot,
  getPublicAccountSnapshotId,
  getPublicAccountSnapshotIdentityHash,
  normalizePublicAccountSnapshot,
  normalizePublicAccountSnapshotRecord,
  normalizePublicAccountWalletXfp,
  publicAccountIdentityEqual,
  publicAccountSnapshotToAccount,
} from '../publicAccountSnapshot';
import {
  advanceLocalAccountEditTime,
  rememberLocalAccountRecreation,
  rememberPreparedAccountDeletion,
  rememberPublicAccountSnapshotWrite,
  removeUnsyncedPublicAccountSnapshot,
} from '../publicAccountSnapshotWriteGuard';
import { isEligibleSyncedQrWallet } from '../qrWalletSyncUtils';

import { CloudSyncFlowManagerBase } from './CloudSyncFlowManagerBase';

import type {
  IDBAccount,
  IDBCloudSyncItem,
  IDBDevice,
} from '../../../dbs/local/types';
import type { IPublicAccountCreationContext } from '../publicAccountCreationContext';

export class CloudSyncFlowManagerAccount extends CloudSyncFlowManagerBase<
  EPrimeCloudSyncDataType.Account,
  IDBAccount
> {
  override dataType = EPrimeCloudSyncDataType.Account as any;

  // Retain tombstones after applying account deletion, so replay, legacy
  // clients, or a later initialization cannot resurrect the account.
  override removeSyncItemIfServerDeleted = false;

  private async snapshotForTarget(target: ICloudSyncTargetAccount) {
    const walletId = accountUtils.getWalletIdFromAccountId({
      accountId: target.account.id,
    });
    if (!walletId) return undefined;
    const isHw = accountUtils.isHwWallet({ walletId });
    const isQr = accountUtils.isQrWallet({ walletId });
    const isHd = accountUtils.isHdWallet({ walletId });
    if (!isHw && !isQr && !isHd) return undefined;
    const wallet =
      target.wallet ??
      (await this.backgroundApi.localDb.getWalletSafe({ walletId }));
    if (!wallet || wallet.isMocked || wallet.isTemp) return undefined;
    if (isHw || isQr) {
      const device =
        target.dbDevice ??
        (wallet.associatedDevice
          ? await this.backgroundApi.localDb.getDeviceSafe(
              wallet.associatedDevice,
            )
          : undefined);
      if (
        !device ||
        (isQr
          ? !isEligibleSyncedQrWallet({
              wallet,
              dbDevice: device,
              requireDevice: false,
            })
          : (device.vendor ?? EHardwareVendor.onekey) !==
            EHardwareVendor.onekey)
      )
        return undefined;
    }
    try {
      return buildPublicAccountSnapshot({ wallet, account: target.account });
    } catch {
      return undefined;
    }
  }

  override async isSupportSync(
    target: ICloudSyncTargetAccount,
  ): Promise<boolean> {
    const { account } = target;

    if (
      accountUtils.isUrlAccountFn({ accountId: account.id }) ||
      networkUtils.isLightningNetworkByImpl(account.impl)
    ) {
      return false;
    }

    return (
      !!(await this.snapshotForTarget(target)) ||
      accountUtils.isWatchingAccount({ accountId: account.id }) ||
      accountUtils.isImportedAccount({ accountId: account.id })
    );
  }

  override async buildSyncRawKey({
    target,
  }: {
    target: ICloudSyncTargetAccount;
  }): Promise<string> {
    const { account } = target;
    const snapshot = await this.snapshotForTarget(target);
    return snapshot ? getPublicAccountSnapshotId(snapshot) : account.id;
  }

  override async buildSyncPayload({
    target,
  }: {
    target: ICloudSyncTargetAccount;
  }): Promise<ICloudSyncPayloadAccount> {
    const { account } = target;
    const snapshot = await this.snapshotForTarget(target);
    if (snapshot)
      return {
        name: snapshot.account.name,
        accountId: getPublicAccountSnapshotId(snapshot),
        publicAccountSnapshot: snapshot,
      };
    return {
      name: account.name,
      accountId: account.id,
    };
  }

  private async deferPublicAccountDeletion(
    existing: IDBCloudSyncItem,
    snapshot: ICloudPublicAccountSnapshot,
  ) {
    if (existing.pendingPublicAccountDeletionAt) return undefined;
    const pendingPublicAccountDeletionAt =
      await this.backgroundApi.servicePrimeCloudSync.getCloudSyncDataTime({
        syncItemKey: existing.id,
        existingDataTime: Math.max(
          existing.dataTime ?? 0,
          existing.pendingPublicAccountDeletionAt ?? 0,
        ),
      });
    // Keep the old ciphertext and its version until its key authenticates it.
    return rememberPublicAccountSnapshotWrite(
      {
        ...existing,
        pendingPublicAccountDeletionAt,
        pendingPublicAccountDeletionHash:
          getPublicAccountSnapshotIdentityHash(snapshot),
      },
      existing,
    );
  }

  override async buildSyncItem(
    params: Parameters<
      CloudSyncFlowManagerBase<
        EPrimeCloudSyncDataType.Account,
        IDBAccount
      >['buildSyncItem']
    >[0],
  ) {
    const snapshot = await this.snapshotForTarget(params.target);
    let existing: IDBCloudSyncItem | undefined;
    let hasAuthenticatedDeletionBase = false;
    if (snapshot) {
      const key = this.rawKeyToHashKey(
        `${this.dataType} >> ${getPublicAccountSnapshotId(snapshot)}`,
      );
      existing = await this.backgroundApi.localDb.getSyncItemSafe({ id: key });
      if (params.isDeleted && !params.syncCredential && !existing)
        return undefined;
      if (existing) {
        if (
          !params.isDeleted &&
          (existing.isDeleted || existing.pendingPublicAccountDeletionAt)
        )
          return undefined;
        const canReadCloudSnapshot =
          !!params.syncCredential &&
          !!existing.pwdHash &&
          cloudSyncItemBuilder.getPwdHash(params.syncCredential) ===
            existing.pwdHash;
        if (params.isDeleted && existing.pendingPublicAccountDeletionAt)
          return undefined;
        if (params.isDeleted && !canReadCloudSnapshot) {
          // An unreadable scope is not evidence of where to publish a new
          // deletion. Keep its existing ciphertext and pending edit intact.
          if (existing.data || existing.pwdHash || existing.serverUploaded)
            return undefined;
          if (!params.syncCredential && !existing.serverUploaded)
            return removeUnsyncedPublicAccountSnapshot(existing);
        }
        try {
          const raw =
            existing.rawData && (!existing.data || !params.isDeleted)
              ? (JSON.parse(existing.rawData) as {
                  dataType?: unknown;
                  payload?: { publicAccountSnapshot?: unknown };
                })
              : (
                  await cloudSyncItemBuilder.decryptSyncItem({
                    item: existing,
                    syncCredential: params.syncCredential,
                  })
                ).rawDataJson;
          const parsed = normalizePublicAccountSnapshotRecord(raw);
          if (
            this.rawKeyToHashKey(parsed.rawKey) !== existing.id ||
            (params.isDeleted &&
              getPublicAccountSnapshotIdentityHash(parsed.snapshot) !==
                getPublicAccountSnapshotIdentityHash(snapshot))
          )
            throw new OneKeyLocalError('Invalid public account sync identity');
          hasAuthenticatedDeletionBase =
            !!params.isDeleted &&
            !existing.isDeleted &&
            existing.dataType === EPrimeCloudSyncDataType.Account &&
            !!existing.data &&
            canReadCloudSnapshot;
        } catch (error) {
          if (params.isDeleted) {
            if (
              canReadCloudSnapshot &&
              !existing.isDeleted &&
              existing.data &&
              this.rawKeyToHashKey(existing.rawKey) === existing.id &&
              error instanceof IncorrectMasterPassword
            )
              return this.deferPublicAccountDeletion(existing, snapshot);
            return undefined;
          }
          return undefined;
        }
      }
    }
    // Do not turn preparation latency into a newer business action. This
    // applies only after the existing encrypted Account passed authentication.
    const requestedDeletionTime = hasAuthenticatedDeletionBase
      ? (params.resolveHistoricalDataTime?.() ?? params.dataTime)
      : undefined;
    if (
      requestedDeletionTime !== undefined &&
      (!Number.isSafeInteger(requestedDeletionTime) ||
        requestedDeletionTime <= 0 ||
        requestedDeletionTime <= (existing?.dataTime ?? 0))
    )
      return undefined;
    const built = await super.buildSyncItem({
      ...params,
      dataTime: requestedDeletionTime ?? params.dataTime,
      allowHistoricalTime:
        requestedDeletionTime !== undefined || params.allowHistoricalTime,
      // A downloaded version may be ahead of this process's clock or cache.
      existingDataTime: existing
        ? Math.max(
            existing.dataTime ?? 0,
            existing.pendingPublicAccountDeletionAt ?? 0,
            params.existingDataTime ?? 0,
          )
        : params.existingDataTime,
    });
    // If the existing clock protection cannot use that exact time, the
    // local removal may still proceed but we must not send another version.
    if (
      requestedDeletionTime !== undefined &&
      built?.dataTime !== requestedDeletionTime
    )
      return undefined;
    if (snapshot && built) {
      if (built.data) built.rawData = '';
      rememberPublicAccountSnapshotWrite(built, existing);
      if (requestedDeletionTime !== undefined && built.data)
        rememberPreparedAccountDeletion(built);
    }
    return built;
  }

  async buildSyncItemForExplicitAccountCreation({
    target,
    syncCredential,
    creationContext,
    onDeferred,
    requestedAt,
    observedVersions,
  }: {
    target: ICloudSyncTargetAccount;
    syncCredential: ICloudSyncCredential | undefined;
    creationContext: IPublicAccountCreationContext | undefined;
    onDeferred?: (syncItemId: string) => void;
    requestedAt?: number;
    observedVersions?: ReadonlyMap<string, IDBCloudSyncItem>;
  }): Promise<{ item: IDBCloudSyncItem; name: string } | undefined> {
    if (!isPublicAccountCreationContext(creationContext)) return undefined;
    const snapshot = await this.snapshotForTarget(target);
    if (!snapshot) return undefined;
    const key = this.rawKeyToHashKey(
      `${this.dataType} >> ${getPublicAccountSnapshotId(snapshot)}`,
    );
    const existing = await this.backgroundApi.localDb.getSyncItemSafe({
      id: key,
    });
    if (!existing?.isDeleted && !existing?.pendingPublicAccountDeletionAt)
      return undefined;
    const existingDataTime = Math.max(
      existing.dataTime ?? 0,
      existing.pendingPublicAccountDeletionAt ?? 0,
    );
    const reportDeferred = (
      reason: ICloudAccountRestoreDeferredReason,
      queuedLocalCreation = false,
    ) => {
      defaultLogger.cloudSync.account.restoreDeferred({
        reason,
        hasDeletionMarker: existing.isDeleted,
        hasPendingDeletion: Boolean(existing.pendingPublicAccountDeletionAt),
        queuedLocalCreation,
      });
      if (!queuedLocalCreation) onDeferred?.(key);
    };
    const buildLocalCreation = async (
      reason: ICloudAccountRestoreDeferredReason,
    ) => {
      const name = snapshot.account.name;
      const item = await super.buildSyncItem({
        target: { ...target, account: { ...target.account, name } },
        syncCredential: undefined,
        isDeleted: false,
        dataTime: requestedAt,
        allowHistoricalTime: requestedAt !== undefined,
        existingDataTime,
      });
      const canQueue = Boolean(
        item?.rawData && item.dataTime && item.dataTime > existingDataTime,
      );
      reportDeferred(reason, canQueue);
      if (!item || !canQueue) return undefined;
      return { item: rememberLocalAccountRecreation(item, existing), name };
    };
    if (!syncCredential) {
      return buildLocalCreation('credential_missing');
    }
    if (
      existing.pwdHash &&
      cloudSyncItemBuilder.getPwdHash(syncCredential) !== existing.pwdHash
    ) {
      if (existing.pendingPublicAccountDeletionAt) {
        reportDeferred('credential_mismatch');
        return undefined;
      }
      return buildLocalCreation('credential_mismatch');
    }
    const decrypted = await cloudSyncItemBuilder
      .decryptSyncItem({ item: { ...existing }, syncCredential })
      .catch((error: unknown) => {
        if (!(error instanceof IncorrectMasterPassword)) throw error;
        return undefined;
      });
    if (!decrypted) return buildLocalCreation('decrypt_failed');
    const decryptedRecord = decrypted.rawDataJson;
    if (
      typeof decryptedRecord?.rawKey === 'string' &&
      this.rawKeyToHashKey(decryptedRecord.rawKey) !== key
    ) {
      reportDeferred('snapshot_identity_mismatch');
      return undefined;
    }
    let parsed: ReturnType<typeof normalizePublicAccountSnapshotRecord>;
    try {
      parsed = normalizePublicAccountSnapshotRecord(decryptedRecord);
    } catch (error) {
      // Unknown formats can use this SyncID's fresh local snapshot. A known
      // but invalid record is not a trustworthy deletion base.
      if (error instanceof PublicAccountSnapshotUnsupportedError)
        return buildLocalCreation('unsupported_snapshot');
      reportDeferred('unsupported_snapshot');
      return undefined;
    }
    const walletId = accountUtils.getWalletIdFromAccountId({
      accountId: target.account.id,
    });
    if (
      this.rawKeyToHashKey(parsed.rawKey) !== key ||
      !publicAccountIdentityEqual(
        publicAccountSnapshotToAccount(parsed.snapshot, walletId),
        target.account,
      )
    ) {
      reportDeferred('snapshot_identity_mismatch');
      return undefined;
    }
    let name = parsed.snapshot.account.name;
    const indexedManager =
      this.backgroundApi.servicePrimeCloudSync.syncManagers?.indexedAccount;
    if (indexedManager) {
      try {
        const wallet = await this.backgroundApi.localDb.getWalletSafe({
          walletId,
        });
        if (wallet) {
          const indexedAccount = {
            id: accountUtils.buildIndexedAccountId({
              walletId,
              index: parsed.snapshot.account.pathIndex,
            }),
            walletId,
            index: parsed.snapshot.account.pathIndex,
            name,
            idHash: '',
          };
          const indexedItem = await indexedManager.getSyncItem({
            syncCredential,
            target: {
              dataType: EPrimeCloudSyncDataType.IndexedAccount,
              targetId: indexedAccount.id,
              wallet: { ...wallet, avatarInfo: wallet.avatarInfo },
              indexedAccount,
            },
          });
          if (indexedItem && !indexedItem.isDeleted) {
            const raw = (
              await cloudSyncItemBuilder.decryptSyncItem({
                item: { ...indexedItem },
                syncCredential,
              })
            ).rawDataJson;
            if (
              raw?.dataType === EPrimeCloudSyncDataType.IndexedAccount &&
              raw.payload.index === indexedAccount.index &&
              normalizePublicAccountWalletXfp(raw.payload.walletXfp) ===
                parsed.snapshot.wallet.xfp
            ) {
              name = normalizePublicAccountSnapshot({
                ...parsed.snapshot,
                account: { ...parsed.snapshot.account, name: raw.payload.name },
              }).account.name;
            }
          }
        }
      } catch (_error) {
        // The account tombstone remains the fallback when optional legacy
        // naming metadata is missing or cannot be read with this Cloud key.
      }
    }
    const item = await super.buildSyncItem({
      target: { ...target, account: { ...target.account, name } },
      syncCredential,
      isDeleted: false,
      dataTime: requestedAt,
      allowHistoricalTime: requestedAt !== undefined,
      existingDataTime,
    });
    advanceLocalAccountEditTime(item, observedVersions?.get(key), existing);
    if (!item?.data || !item.dataTime || item.dataTime <= existingDataTime) {
      return buildLocalCreation('timestamp_unavailable');
    }
    item.rawData = '';
    rememberPublicAccountSnapshotWrite(item, existing);
    return { item, name };
  }

  async buildHardwareRestoreLegacyAccountItems({
    items,
    syncCredential,
  }: {
    items: readonly IDBCloudSyncItem[];
    syncCredential: ICloudSyncCredential;
  }) {
    const rawKeyPrefix = `${this.dataType} >> `;
    const legacyAccountIds = new Set<string>();
    const requiredSyncItems = new Map<string, string>();
    for (const { id, rawKey } of items) {
      if (rawKey.startsWith(rawKeyPrefix)) {
        const accountId = rawKey.slice(rawKeyPrefix.length);
        // Only watching/imported accounts have a rawKey derived directly
        // from a local account ID. Public snapshots are deliberately kept
        // opaque by init, even if their local business record still exists.
        if (
          (accountUtils.isWatchingAccount({ accountId }) ||
            accountUtils.isImportedAccount({ accountId })) &&
          this.rawKeyToHashKey(rawKey) === id
        ) {
          legacyAccountIds.add(accountId);
          requiredSyncItems.set(id, rawKey);
        }
      }
    }
    if (!requiredSyncItems.size) return [];
    const { accounts } = await this.backgroundApi.serviceAccount.getAllAccounts(
      {
        ids: [...legacyAccountIds],
      },
    );
    return this._buildInitSyncDBItems({
      dbRecords: accounts,
      initDataTime: undefined,
      syncCredential,
      requiredSyncItems,
    });
  }

  override async buildInitSyncDBItems({
    dbRecords,
    allDevices,
    initDataTime,
    syncCredential,
    isCurrent = () => true,
    lookupIndexedAccountsById = false,
  }: {
    dbRecords: ICloudSyncDBRecords;
    allDevices?: IDBDevice[];
    initDataTime: number | undefined;
    syncCredential: ICloudSyncCredential;
    isCurrent?: () => boolean;
    lookupIndexedAccountsById?: boolean;
  }) {
    if (!isCurrent()) return [];
    const { wallets } = await this.backgroundApi.localDb.getAllWallets();
    if (!isCurrent()) return [];
    const byWallet = new Map(wallets.map((wallet) => [wallet.id, wallet]));
    const byDevice = new Map(allDevices?.map((device) => [device.id, device]));
    const { items } =
      await this.backgroundApi.servicePrimeCloudSync.getAllLocalSyncItems();
    const existing = new Map(items.map((item) => [item.id, item]));
    const built: IDBCloudSyncItem[] = [];
    const accounts = dbRecords as IDBAccount[];
    const localDb = this.backgroundApi.localDb;
    let indexedAccountIds: Set<string>;
    if (lookupIndexedAccountsById) {
      const ids = [
        ...new Set(
          accounts
            .map(({ indexedAccountId }) => indexedAccountId)
            .filter(Boolean),
        ),
      ];
      const records = ids.length
        ? (
            await localDb.getRecordsByIds({
              name: ELocalDBStoreNames.IndexedAccount,
              ids,
            })
          ).records
        : [];
      indexedAccountIds = new Set(records.filter(Boolean).map(({ id }) => id));
    } else {
      const { indexedAccounts } = await localDb.getAllIndexedAccounts();
      indexedAccountIds = new Set(indexedAccounts.map(({ id }) => id));
    }
    const buildEach = async (account: IDBAccount) => {
      // Legacy account removal leaves the network records until cleanup.
      if (
        account.indexedAccountId &&
        !indexedAccountIds.has(account.indexedAccountId)
      ) {
        return;
      }
      const wallet = byWallet.get(
        accountUtils.getWalletIdFromAccountId({ accountId: account.id }) ?? '',
      );
      const target: ICloudSyncTargetAccount = {
        targetId: account.id,
        dataType: this.dataType,
        account,
        wallet,
        dbDevice: byDevice.get(wallet?.associatedDevice ?? ''),
      };
      if (!(await this.isSupportSync(target)) || !isCurrent()) return;
      const keyInfo = await this.buildSyncKeyInfo({ target });
      if (!keyInfo || !isCurrent()) return;
      const old = existing.get(keyInfo.key);
      // Never regenerate an existing snapshot during a full scan. This also
      // preserves unknown future payloads, conflicts, and sticky tombstones.
      if (keyInfo.payload.publicAccountSnapshot && old) return;
      if (
        old &&
        old.pwdHash === cloudSyncItemBuilder.getPwdHash(syncCredential)
      )
        return;
      const item = await super.buildSyncItem({
        target,
        dataTime: initDataTime,
        allowHistoricalTime:
          initDataTime === PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
        preserveUndefinedDataTime: true,
        syncCredential,
      });
      if (item) {
        if (keyInfo.payload.publicAccountSnapshot) {
          if (item.data) item.rawData = '';
          rememberPublicAccountSnapshotWrite(item, old);
        }
        built.push(item);
      }
    };
    for (
      let offset = 0;
      offset < accounts.length;
      offset += PUBLIC_ACCOUNT_IMPORT_BATCH_SIZE
    ) {
      for (const account of accounts.slice(
        offset,
        offset + PUBLIC_ACCOUNT_IMPORT_BATCH_SIZE,
      )) {
        if (!isCurrent()) return [];
        await buildEach(account);
      }
      if (offset + PUBLIC_ACCOUNT_IMPORT_BATCH_SIZE < accounts.length)
        await timerUtils.wait(0);
    }
    return isCurrent() ? built : [];
  }

  override async syncToScene({
    syncCredential,
    items,
    forceSync,
    isCurrent: isOperationCurrent,
    onAccountsChanged,
    foreignAccountsByWireId,
    localOnly = false,
  }: {
    localOnly?: boolean;
    foreignAccountsByWireId?: ReadonlyMap<string, IDBCloudSyncItem>;
    syncCredential: ICloudSyncCredential | undefined;
    items: IDBCloudSyncItem[];
    forceSync?: boolean;
    isCurrent?: () => boolean;
    onAccountsChanged?: () => void;
  }) {
    if (!syncCredential || !items.length) return;
    const keyless = this.backgroundApi.serviceKeylessCloudSync;
    const generation = keyless.getCloudAccountImportGeneration();
    const importGeneration =
      this.backgroundApi.servicePrimeCloudSync.getPublicAccountSnapshotImportGeneration();
    const isCurrent = () =>
      (isOperationCurrent?.() ?? true) &&
      keyless.getCloudAccountImportGeneration() === generation &&
      this.backgroundApi.servicePrimeCloudSync.getPublicAccountSnapshotImportGeneration() ===
        importGeneration;
    const legacy: IDBCloudSyncItem[] = [];
    const candidates: {
      item: IDBCloudSyncItem;
      snapshot: ICloudPublicAccountSnapshot;
      rawKey: string;
    }[] = [];
    const tombstones: typeof candidates = [];
    const ignored: typeof candidates = [];
    let needsUpdate = 0;
    let rejected = 0;
    const issues = new Map<
      string,
      'needsUpdate' | 'pending' | 'conflicts' | 'rejected' | undefined
    >();
    const scanEach = async (item: IDBCloudSyncItem) => {
      if (
        (item.data?.length ?? 0) > 64 * 1024 ||
        (item.rawData?.length ?? 0) > 64 * 1024
      ) {
        rejected += 1;
        issues.set(item.id, 'rejected');
        return;
      }
      if (
        !cloudSyncItemBuilder.canLocalItemSyncToScene({
          item,
          syncCredential,
          forceSync,
        })
      )
        return;
      try {
        const { decrypted } = await this.readItemForScene({
          item,
          syncCredential,
          isCurrent,
          localOnly,
        });
        const payload = decrypted.rawDataJson?.payload;
        if (
          !decrypted.dbItem ||
          decrypted.rawDataJson?.dataType !== this.dataType ||
          !payload ||
          !('accountId' in payload)
        ) {
          rejected += 1;
          issues.set(item.id, 'rejected');
          return;
        }
        if (!payload.accountId.startsWith(PUBLIC_ACCOUNT_SNAPSHOT_PREFIX)) {
          if (!foreignAccountsByWireId?.has(item.id))
            legacy.push(decrypted.dbItem);
          return;
        }
        const { snapshot, rawKey } = normalizePublicAccountSnapshotRecord(
          decrypted.rawDataJson,
        );
        if (item.id !== this.rawKeyToHashKey(rawKey)) {
          rejected += 1;
          issues.set(item.id, 'rejected');
          return;
        }
        // Lightning accounts are excluded from cloud sync; acknowledge legacy
        // remote snapshots without importing/deleting or raising needsUpdate.
        if (networkUtils.isLightningNetworkByImpl(snapshot.account.impl)) {
          ignored.push({
            item: decrypted.dbItem,
            snapshot,
            rawKey,
          });
          issues.set(item.id, undefined);
          return;
        }
        (decrypted.dbItem.isDeleted ? tombstones : candidates).push({
          item: decrypted.dbItem,
          snapshot,
          rawKey,
        });
      } catch (error) {
        if (error instanceof PublicAccountSnapshotUnsupportedError) {
          needsUpdate += 1;
          issues.set(item.id, 'needsUpdate');
        } else {
          rejected += 1;
          issues.set(item.id, 'rejected');
        }
      }
    };
    for (let index = 0; index < items.length; index += 1) {
      if (!isCurrent()) return;
      await scanEach(items[index]);
      if ((index + 1) % PUBLIC_ACCOUNT_IMPORT_BATCH_SIZE === 0)
        await timerUtils.wait(0);
    }
    await keyless.runWithCloudAccountImportLock(async () => {
      if (!isCurrent()) return;
      const selected = localOnly
        ? await keyless.getLocalMutationSyncCredential()
        : await this.backgroundApi.servicePrimeCloudSync.getSyncCredentialSafe();
      if (
        !isCurrent() ||
        cloudSyncItemBuilder.getPwdHash(selected) !==
          cloudSyncItemBuilder.getPwdHash(syncCredential)
      )
        return;
      await super.syncToScene({
        syncCredential,
        items: legacy,
        forceSync,
        isCurrent,
        // The scan already attempted repair before acquiring the import lock.
        localOnly: true,
      });
      if (!isCurrent()) return;
      let result: ICloudPublicAccountSnapshotResult = {
        appliedSnapshotIds: [],
        added: 0,
        unchanged: 0,
        pending: 0,
        conflicts: 0,
        rejected: 0,
        cancelled: false,
      };
      let updated = 0;
      let deleted = 0;
      let indexedAccountsChanged = false;
      let skippedAccountCount = 0;
      const applyCandidates = async (
        entries: typeof candidates,
        action: 'copy' | 'delete',
      ) => {
        if (!entries.length || !isCurrent()) return;
        const { importPublicAccountSnapshots } =
          await import('../publicAccountSnapshotImport');
        const applied = await importPublicAccountSnapshots({
          backgroundApi: this.backgroundApi,
          syncCredential,
          snapshots: entries.map((candidate) => candidate.snapshot),
          sourceItemsBySnapshotId: new Map(
            entries.map((candidate) => [
              getPublicAccountSnapshotId(candidate.snapshot),
              { ...candidate.item },
            ]),
          ),
          action,
          isCurrent,
          foreignAccountsByWireId,
        });
        result = {
          appliedSnapshotIds: [
            ...result.appliedSnapshotIds,
            ...applied.appliedSnapshotIds,
          ],
          added: result.added + applied.added,
          unchanged: result.unchanged + applied.unchanged,
          pending: result.pending + applied.pending,
          conflicts: result.conflicts + applied.conflicts,
          rejected: result.rejected + applied.rejected,
          cancelled: result.cancelled || applied.cancelled,
        };
        updated += applied.updated ?? 0;
        deleted += applied.deleted;
        indexedAccountsChanged ||= applied.indexedAccountsChanged;
        skippedAccountCount += applied.skippedSnapshotIds.length;
        // Clear issues persisted when an absent wallet was treated as pending.
        const clearIssueIds = new Set([
          ...applied.appliedSnapshotIds,
          ...applied.skippedSnapshotIds,
        ]);
        for (const candidate of entries) {
          const id = getPublicAccountSnapshotId(candidate.snapshot);
          issues.set(
            candidate.item.id,
            clearIssueIds.has(id)
              ? undefined
              : (applied.issuesBySnapshotId[id] ?? 'pending'),
          );
        }
      };
      if (candidates.length) {
        await applyCandidates(candidates, 'copy');
      }
      await applyCandidates(tombstones, 'delete');
      const applied = new Set(result.appliedSnapshotIds);
      const byKey = new Map(
        [
          ...[...tombstones, ...candidates].filter((candidate) =>
            applied.has(getPublicAccountSnapshotId(candidate.snapshot)),
          ),
          ...ignored,
        ]
          .filter(
            (candidate) => !foreignAccountsByWireId?.has(candidate.item.id),
          )
          .map((candidate) => [candidate.item.id, candidate]),
      );
      const keys = Array.from(byKey.keys());
      for (
        let offset = 0;
        offset < keys.length && isCurrent();
        offset += PUBLIC_ACCOUNT_IMPORT_BATCH_SIZE
      ) {
        await this.backgroundApi.localDb.updateSyncItem({
          ids: keys.slice(offset, offset + PUBLIC_ACCOUNT_IMPORT_BATCH_SIZE),
          updater: (record) => {
            const candidate = byKey.get(record.id);
            if (
              candidate &&
              record.isDeleted === candidate.item.isDeleted &&
              record.data === candidate.item.data &&
              record.dataTime === candidate.item.dataTime &&
              record.pwdHash === candidate.item.pwdHash &&
              isCurrent()
            ) {
              record.localSceneUpdated = true;
              record.rawData = '';
              record.rawKey = candidate.rawKey;
            }
            return record;
          },
        });
      }
      if (!isCurrent()) return;
      await this.backgroundApi.servicePrimeCloudSync.publishPublicAccountSnapshotStatus(
        {
          syncCredential,
          updates: Array.from(issues, ([id, issue]) => ({ id, issue })),
          counts: {
            needsUpdate,
            rejected: rejected + result.rejected,
            pending: result.pending,
            conflicts: result.conflicts,
            added: result.added,
            unchanged: result.unchanged,
            deleted,
          },
        },
      );
      if (
        skippedAccountCount &&
        syncCredential.keylessCredential?.source?.type === 'hardware'
      )
        logHardwareCloudSyncDiagnostic('account_wallet_missing', {
          skippedAccountCount,
        });
      if (
        legacy.length ||
        result.added ||
        updated ||
        deleted ||
        indexedAccountsChanged
      )
        onAccountsChanged?.();
    });
  }

  override async syncToSceneEachItem(params: {
    item?: IDBCloudSyncItem;
    isCurrent?: () => boolean;
    target: ICloudSyncTargetAccount;
    payload: ICloudSyncPayloadAccount;
  }): Promise<boolean> {
    const { target, payload } = params;
    const renameParams = {
      accountId: target.account.id,
      cloudSyncSource: params.item,
      name: payload.name,
      // avoid infinite loop sync
      skipSaveLocalSyncItem: true,
      skipEventEmit: true,
    };
    if (params.isCurrent) {
      await this.backgroundApi.serviceAccount.setAccountNameFromCloud(
        renameParams,
        params.isCurrent,
      );
    } else {
      await this.backgroundApi.serviceAccount.setAccountName(renameParams);
    }
    return true;
  }

  override async getDBRecordBySyncPayload(params: {
    payload: ICloudSyncPayloadAccount;
  }): Promise<IDBAccount | undefined> {
    const { payload } = params;
    const { accountId } = payload;
    const account = await this.backgroundApi.localDb.getAccountSafe({
      accountId,
    });
    return account;
  }

  override async buildSyncTargetByPayload(params: {
    payload: ICloudSyncPayloadAccount;
  }): Promise<ICloudSyncTargetAccount | undefined> {
    return this.baseBuildSyncTargetByPayload(params);
  }

  override async buildSyncTargetByDBQuery(params: {
    dbRecord: IDBAccount;
    allDevices?: IDBDevice[];
  }): Promise<ICloudSyncTargetAccount> {
    const { dbRecord: account } = params;
    return {
      targetId: account.id,
      dataType: EPrimeCloudSyncDataType.Account,
      account,
    };
  }
}
