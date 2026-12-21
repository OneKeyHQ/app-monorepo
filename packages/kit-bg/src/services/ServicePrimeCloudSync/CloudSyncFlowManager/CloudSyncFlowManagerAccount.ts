import {
  EPrimeCloudSyncDataType,
  PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
} from '@onekeyhq/shared/src/consts/primeConsts';
import { IncorrectMasterPassword } from '@onekeyhq/shared/src/errors';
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
import { EIndexedDBBucketNames } from '../../../dbs/local/types';
import { logHardwareCloudSyncDiagnostic } from '../../ServiceKeylessCloudSync/hardwareCloudSyncLog';
import {
  extractSafeAccountSnapshotMetadata,
  logCloudSyncAccountSnapshotUnsupported,
} from '../cloudSyncDiagnosticLog';
import cloudSyncItemBuilder from '../cloudSyncItemBuilder';
import { isPublicAccountCreationContext } from '../publicAccountCreationContext';
import {
  PUBLIC_ACCOUNT_IMPORT_BATCH_SIZE,
  PUBLIC_ACCOUNT_SNAPSHOT_PREFIX,
  PublicAccountSnapshotUnsupportedError,
  buildPublicAccountSnapshot,
  getLocalPublicAccountWalletMatchKey,
  getPublicAccountSnapshotId,
  getPublicAccountWalletMatchKey,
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
} from '../publicAccountSnapshotWriteGuard';
import { isEligibleSyncedQrWallet } from '../qrWalletSyncUtils';
import {
  type IWalletAccountsV4Bundle,
  type IWalletAccountsV4KeyInfo,
  WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX,
  WALLET_ACCOUNTS_V4_MAX_COMPRESSED_B64_CHARS,
  buildWalletAccountsV4AccountKeyFromAccount,
  buildWalletAccountsV4KeyInfo,
  buildWalletAccountsV4Record,
  buildWalletAccountsV4WalletDescriptor,
  coalesceWalletAccountsV4Items,
  getWalletAccountsV4KeyInfoForWallet,
  isWalletAccountsV4Payload,
  isWalletAccountsV4Tombstone,
  nextWalletAccountsV4EntryTime,
  parseWalletAccountsV4AccountKey,
  parseWalletAccountsV4Record,
  snapshotToWalletAccountsV4Entry,
  walletAccountsV4EntryToSnapshot,
} from '../walletAccountsV4';

import { CloudSyncFlowManagerBase } from './CloudSyncFlowManagerBase';

import type {
  IDBAccount,
  IDBCloudSyncItem,
  IDBDevice,
  IDBIndexedAccount,
  IDBWallet,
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

  async isEligibleWalletForV4Sync(
    wallet: IDBWallet,
    byDevice?: ReadonlyMap<string, IDBDevice>,
  ): Promise<boolean> {
    if (wallet.isMocked || wallet.isTemp) return false;
    const isHw = accountUtils.isHwWallet({ walletId: wallet.id });
    const isQr = accountUtils.isQrWallet({ walletId: wallet.id });
    const isHd =
      accountUtils.isHdWallet({ walletId: wallet.id }) &&
      !accountUtils.isBotWallet({ walletId: wallet.id });
    if (!isHw && !isQr && !isHd) return false;
    if (!getWalletAccountsV4KeyInfoForWallet(wallet)) return false;
    if (isHw || isQr) {
      const device =
        (wallet.associatedDevice
          ? (byDevice?.get(wallet.associatedDevice) ??
            (await this.backgroundApi.localDb.getDeviceSafe(
              wallet.associatedDevice,
            )))
          : undefined) ?? undefined;
      if (isQr) {
        return isEligibleSyncedQrWallet({
          wallet,
          dbDevice: device,
          requireDevice: false,
        });
      }
      if (
        !device ||
        (device.vendor ?? EHardwareVendor.onekey) !== EHardwareVendor.onekey
      ) {
        return false;
      }
    }
    return true;
  }

  private async readLocalWalletV4State({
    key,
    syncCredential,
  }: {
    key: string;
    syncCredential: ICloudSyncCredential | undefined;
  }): Promise<{
    existing: IDBCloudSyncItem | undefined;
    bundle: IWalletAccountsV4Bundle | undefined;
  }> {
    const existing = await this.backgroundApi.localDb.getSyncItemSafe({
      id: key,
    });
    if (!existing) return { existing: undefined, bundle: undefined };
    try {
      let raw: unknown;
      if (existing.rawData && !existing.data) {
        raw = JSON.parse(existing.rawData);
      } else if (existing.data && syncCredential) {
        const activePwdHash = cloudSyncItemBuilder.getPwdHash(syncCredential);
        if (!existing.pwdHash || existing.pwdHash === activePwdHash) {
          raw = (
            await cloudSyncItemBuilder.decryptSyncItem({
              item: { ...existing },
              syncCredential,
            })
          ).rawDataJson;
        }
      }
      if (raw) {
        const { bundle } = parseWalletAccountsV4Record(raw);
        return { existing, bundle };
      }
    } catch {
      // Unreadable or non-v4 row; caller will rebuild from local state when appropriate.
    }
    return { existing, bundle: undefined };
  }

  private async buildLocalWalletAccountsV4Baseline({
    wallet,
    accounts,
    indexedAccountIds,
    entryTime,
    legacyDeletedSnapshotTimes,
    legacyDeletedAccountTimes,
  }: {
    wallet: IDBWallet;
    accounts?: IDBAccount[];
    indexedAccountIds?: ReadonlySet<string>;
    entryTime: number;
    legacyDeletedSnapshotTimes?: ReadonlyMap<string, number>;
    legacyDeletedAccountTimes?: ReadonlyMap<string, number>;
  }): Promise<IWalletAccountsV4Bundle | undefined> {
    const walletDesc = buildWalletAccountsV4WalletDescriptor(wallet);
    if (!walletDesc) return undefined;
    const localAccounts =
      accounts ??
      (
        (await this.backgroundApi.localDb.getAllAccounts?.())?.accounts ?? []
      ).filter(
        (acc) =>
          accountUtils.getWalletIdFromAccountId({ accountId: acc.id }) ===
          wallet.id,
      );
    const allIndexedForWallet = (
      (await this.backgroundApi.localDb.getAllIndexedAccounts?.())
        ?.indexedAccounts ?? []
    ).filter((ia) => ia.walletId === wallet.id);
    const validIndexedIds =
      indexedAccountIds ?? new Set(allIndexedForWallet.map((ia) => ia.id));

    const iaMap: NonNullable<IWalletAccountsV4Bundle['ia']> = {};
    for (const ia of allIndexedForWallet) {
      if (Number.isSafeInteger(ia.index) && ia.index >= 0) {
        iaMap[String(ia.index)] = { t: entryTime, n: ia.name };
      }
    }

    const bundle: IWalletAccountsV4Bundle = {
      v: 4,
      w: walletDesc,
      a: {},
      ...(Object.keys(iaMap).length > 0 ? { ia: iaMap } : {}),
    };
    for (const account of localAccounts) {
      if (
        !account.indexedAccountId ||
        validIndexedIds.has(account.indexedAccountId)
      ) {
        try {
          const snapshot = buildPublicAccountSnapshot({ wallet, account });
          if (snapshot) {
            const { accountKey, entry } = snapshotToWalletAccountsV4Entry(
              snapshot,
              entryTime,
            );
            const legacyKey = legacyDeletedSnapshotTimes?.size
              ? this.rawKeyToHashKey(
                  `${EPrimeCloudSyncDataType.Account} >> ${getPublicAccountSnapshotId(snapshot)}`,
                )
              : undefined;
            const deletedTime = legacyKey
              ? legacyDeletedSnapshotTimes?.get(legacyKey)
              : undefined;
            if (deletedTime !== undefined) {
              bundle.a[accountKey] = {
                t: Math.max(entryTime, deletedTime),
                d: 1,
              };
            } else {
              bundle.a[accountKey] = entry;
            }
          }
        } catch {
          // Skip unsupported accounts in this wallet.
        }
      }
    }
    if (legacyDeletedAccountTimes?.size) {
      for (const [accountKey, deletedTime] of legacyDeletedAccountTimes) {
        if (!Object.prototype.hasOwnProperty.call(bundle.a, accountKey)) {
          bundle.a[accountKey] = {
            t: Math.max(entryTime, deletedTime),
            d: 1,
          };
        }
      }
    }
    return bundle;
  }

  async buildWalletAccountsV4SyncItemForWallet({
    wallet,
    allDevices,
    accounts,
    indexedAccountIds,
    syncCredential,
    initDataTime,
    skipIfExistsForPwdHash = true,
    legacyDeletedSnapshotTimes,
    legacyDeletedAccountTimes,
  }: {
    wallet: IDBWallet;
    allDevices?: IDBDevice[];
    accounts?: IDBAccount[];
    indexedAccountIds?: ReadonlySet<string>;
    syncCredential: ICloudSyncCredential | undefined;
    initDataTime: number | undefined;
    skipIfExistsForPwdHash?: boolean;
    legacyDeletedSnapshotTimes?: ReadonlyMap<string, number>;
    legacyDeletedAccountTimes?: ReadonlyMap<string, number>;
  }): Promise<IDBCloudSyncItem | undefined> {
    const byDevice = allDevices
      ? new Map(allDevices.map((d) => [d.id, d]))
      : undefined;
    if (!(await this.isEligibleWalletForV4Sync(wallet, byDevice))) {
      return undefined;
    }
    const keyInfo = getWalletAccountsV4KeyInfoForWallet(wallet);
    if (!keyInfo) return undefined;
    const existing = await this.backgroundApi.localDb.getSyncItemSafe({
      id: keyInfo.key,
    });
    const activePwdHash = cloudSyncItemBuilder.getPwdHash(syncCredential);
    if (
      skipIfExistsForPwdHash &&
      existing &&
      (!activePwdHash || existing.pwdHash === activePwdHash) &&
      (existing.data || existing.rawData)
    ) {
      return undefined;
    }

    const entryTime =
      typeof initDataTime === 'number' && initDataTime > 0
        ? initDataTime
        : PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME;
    const bundle = await this.buildLocalWalletAccountsV4Baseline({
      wallet,
      accounts,
      indexedAccountIds,
      entryTime,
      legacyDeletedSnapshotTimes,
      legacyDeletedAccountTimes,
    });
    if (!bundle) return undefined;

    let rawDataJson: ReturnType<
      typeof buildWalletAccountsV4Record
    >['rawDataJson'];
    try {
      ({ rawDataJson } = buildWalletAccountsV4Record(bundle));
    } catch {
      return undefined;
    }
    const item = await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
      key: keyInfo.key,
      rawDataJson,
      syncCredential,
      dataTime: initDataTime,
    });
    item.localSceneUpdated = true;
    item.serverUploaded = false;
    item.isDeleted = false;
    if (item.data) {
      item.rawData = '';
    }
    return item;
  }

  private async applyWalletAccountsV4Mutation({
    walletDesc,
    keyInfo,
    wallet,
    syncCredential,
    dataTime,
    allowHistoricalTime,
    existingDataTime,
    preserveUndefinedDataTime,
    dataTimeScope,
    isDeleted,
    targetEntryKey,
    mutate,
  }: {
    walletDesc: IWalletAccountsV4Bundle['w'];
    keyInfo: IWalletAccountsV4KeyInfo;
    wallet: IDBWallet | undefined;
    syncCredential: ICloudSyncCredential | undefined;
    dataTime: number | undefined;
    allowHistoricalTime?: boolean;
    existingDataTime?: number;
    preserveUndefinedDataTime?: boolean;
    dataTimeScope?: string;
    isDeleted?: boolean;
    targetEntryKey?: { kind: 'a' | 'ia'; key: string };
    mutate: (
      bundle: IWalletAccountsV4Bundle,
      mutationTime: number,
    ) => IWalletAccountsV4Bundle | undefined;
  }): Promise<IDBCloudSyncItem | undefined> {
    const { existing, bundle: existingBundle } =
      await this.readLocalWalletV4State({
        key: keyInfo.key,
        syncCredential,
      });

    // Never overwrite an existing encrypted pool row whose v4 payload cannot
    // be read with the current credential (missing/mismatched key or future
    // unsupported snapshot format).
    if (existing?.data && !existingBundle) {
      return undefined;
    }

    const isHistoricalNonDelete =
      !isDeleted &&
      Boolean(allowHistoricalTime) &&
      typeof dataTime === 'number';
    const isHistoricalDelete =
      Boolean(isDeleted) &&
      Boolean(allowHistoricalTime) &&
      typeof dataTime === 'number';

    // When deleting an account with a historical action time (`requestedAt`)
    // and the outer wallet bundle timestamp has already been advanced by an
    // unrelated sibling entry, compare against the target entry's own `t` and
    // advance the outer bundle timestamp monotonically instead of dropping the
    // deletion (OK-69412).
    let allowAdvanceOuterForUnrelatedDelete = false;
    if (
      isHistoricalDelete &&
      existingBundle &&
      existing?.dataTime &&
      existing.dataTime >= dataTime &&
      targetEntryKey
    ) {
      const targetEntry =
        targetEntryKey.kind === 'a'
          ? existingBundle.a[targetEntryKey.key]
          : existingBundle.ia?.[targetEntryKey.key];
      const targetIsOlder = !targetEntry || targetEntry.t < dataTime;
      const hasNewerUnrelatedEntry =
        Object.entries(existingBundle.a).some(
          ([k, entry]) =>
            (targetEntryKey.kind !== 'a' || k !== targetEntryKey.key) &&
            entry.t >= dataTime,
        ) ||
        Object.entries(existingBundle.ia ?? {}).some(
          ([k, entry]) =>
            (targetEntryKey.kind !== 'ia' || k !== targetEntryKey.key) &&
            entry.t >= dataTime,
        );
      if (targetIsOlder && hasNewerUnrelatedEntry) {
        allowAdvanceOuterForUnrelatedDelete = true;
      }
    }

    const syncItemKey = dataTimeScope
      ? `${dataTimeScope}:${keyInfo.key}`
      : keyInfo.key;
    if (isHistoricalDelete) {
      const validatedDeleteTime =
        await this.backgroundApi.servicePrimeCloudSync.getCloudSyncDataTime({
          syncItemKey,
          existingDataTime: 0,
          explicitHistoricalTime: dataTime,
          allowHistoricalTime: true,
        });
      if (validatedDeleteTime !== dataTime) {
        return undefined;
      }
      if (
        !allowAdvanceOuterForUnrelatedDelete &&
        existing?.dataTime &&
        dataTime <= existing.dataTime
      ) {
        return undefined;
      }
    }

    const useMonotonicOuterTime =
      isHistoricalNonDelete || allowAdvanceOuterForUnrelatedDelete;
    let finalDataTime: number | undefined;
    if (preserveUndefinedDataTime && dataTime === undefined) {
      finalDataTime = undefined;
    } else if (isHistoricalDelete && !allowAdvanceOuterForUnrelatedDelete) {
      finalDataTime = dataTime;
    } else {
      finalDataTime =
        await this.backgroundApi.servicePrimeCloudSync.getCloudSyncDataTime({
          syncItemKey,
          existingDataTime: Math.max(
            existing?.dataTime ?? 0,
            existingDataTime ?? 0,
          ),
          explicitHistoricalTime: useMonotonicOuterTime ? undefined : dataTime,
          allowHistoricalTime: useMonotonicOuterTime
            ? false
            : allowHistoricalTime,
        });
    }
    let mutationTime: number;
    if (
      (isHistoricalNonDelete || allowAdvanceOuterForUnrelatedDelete) &&
      typeof dataTime === 'number'
    ) {
      mutationTime = dataTime;
    } else if (typeof finalDataTime === 'number' && finalDataTime > 0) {
      mutationTime = finalDataTime;
    } else {
      mutationTime = Date.now();
    }

    let bundle = existingBundle;
    if (!bundle) {
      if (wallet) {
        bundle = await this.buildLocalWalletAccountsV4Baseline({
          wallet,
          entryTime: PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
        });
      }
      if (!bundle) {
        bundle = {
          v: 4,
          w: walletDesc,
          a: {},
        };
      }
    }

    const nextBundle = mutate(bundle, mutationTime);
    if (!nextBundle) {
      return undefined;
    }
    let rawDataJson: ReturnType<
      typeof buildWalletAccountsV4Record
    >['rawDataJson'];
    try {
      ({ rawDataJson } = buildWalletAccountsV4Record(nextBundle));
    } catch {
      // Never let bundle payload capacity errors escape and block local writes.
      return undefined;
    }
    const built = await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
      key: keyInfo.key,
      rawDataJson,
      syncCredential,
      dataTime: finalDataTime,
    });
    built.localSceneUpdated = true;
    built.serverUploaded = false;
    // The wallet aggregate record itself remains live; individual deletions are
    // represented as minimal tombstones inside the bundle map.
    built.isDeleted = false;
    if (built.data) {
      built.rawData = '';
    }
    const guarded = rememberPublicAccountSnapshotWrite(built, existing);
    if (isDeleted && built.data) {
      rememberPreparedAccountDeletion(guarded);
    }
    return guarded;
  }

  async buildWalletAccountsV4ItemForIndexedAccountMutation({
    indexedAccount,
    wallet,
    isDeleted,
    syncCredential,
    dataTime,
    allowHistoricalTime,
    existingDataTime,
    preserveUndefinedDataTime,
    dataTimeScope,
  }: {
    indexedAccount: Pick<
      IDBIndexedAccount,
      'id' | 'walletId' | 'index' | 'name'
    >;
    wallet: IDBWallet;
    isDeleted: boolean;
    syncCredential: ICloudSyncCredential | undefined;
    dataTime: number | undefined;
    allowHistoricalTime?: boolean;
    existingDataTime?: number;
    preserveUndefinedDataTime?: boolean;
    dataTimeScope?: string;
  }): Promise<IDBCloudSyncItem | undefined> {
    if (!(await this.isEligibleWalletForV4Sync(wallet))) {
      return undefined;
    }
    const walletDesc = buildWalletAccountsV4WalletDescriptor(wallet);
    const keyInfo = getWalletAccountsV4KeyInfoForWallet(wallet);
    if (!walletDesc || !keyInfo) return undefined;
    if (
      !Number.isSafeInteger(indexedAccount.index) ||
      indexedAccount.index < 0
    ) {
      return undefined;
    }

    const idxKey = String(indexedAccount.index);
    return this.applyWalletAccountsV4Mutation({
      walletDesc,
      keyInfo,
      wallet,
      syncCredential,
      dataTime,
      allowHistoricalTime,
      existingDataTime,
      preserveUndefinedDataTime,
      dataTimeScope,
      isDeleted,
      targetEntryKey: { kind: 'ia', key: idxKey },
      mutate: (bundle, mutationTime) => {
        const prevIa = bundle.ia?.[idxKey];
        if (allowHistoricalTime && prevIa && prevIa.t >= mutationTime) {
          return undefined;
        }
        const nextEntryTime = nextWalletAccountsV4EntryTime(
          mutationTime,
          prevIa?.t,
        );
        return {
          ...bundle,
          v: 4,
          w: bundle.w,
          a: bundle.a,
          ia: {
            ...bundle.ia,
            [idxKey]: isDeleted
              ? ({ t: nextEntryTime, d: 1 } as const)
              : { t: nextEntryTime, n: indexedAccount.name },
          },
        };
      },
    });
  }

  private async buildWalletAccountsV4ItemForTargetMutation({
    snapshot,
    wallet,
    isDeleted,
    syncCredential,
    dataTime,
    allowHistoricalTime,
    existingDataTime,
    preserveUndefinedDataTime,
    dataTimeScope,
    minEntryTime,
  }: {
    snapshot: ICloudPublicAccountSnapshot;
    wallet: IDBWallet | undefined;
    isDeleted: boolean;
    syncCredential: ICloudSyncCredential | undefined;
    dataTime: number | undefined;
    allowHistoricalTime?: boolean;
    existingDataTime?: number;
    preserveUndefinedDataTime?: boolean;
    dataTimeScope?: string;
    minEntryTime?: number;
  }): Promise<IDBCloudSyncItem | undefined> {
    const walletMatchKey = getPublicAccountWalletMatchKey(snapshot.wallet);
    const keyInfo = buildWalletAccountsV4KeyInfo(walletMatchKey);
    const { accountKey: targetAccountKey } = snapshotToWalletAccountsV4Entry(
      snapshot,
      0,
    );

    return this.applyWalletAccountsV4Mutation({
      walletDesc: snapshot.wallet,
      keyInfo,
      wallet,
      syncCredential,
      dataTime,
      allowHistoricalTime,
      existingDataTime,
      preserveUndefinedDataTime,
      dataTimeScope,
      isDeleted,
      targetEntryKey: { kind: 'a', key: targetAccountKey },
      mutate: (bundle, mutationTime) => {
        const { accountKey, entry } = snapshotToWalletAccountsV4Entry(
          snapshot,
          mutationTime,
        );
        const prevEntry = bundle.a[accountKey];
        if (
          allowHistoricalTime &&
          !minEntryTime &&
          prevEntry &&
          prevEntry.t >= mutationTime
        ) {
          return undefined;
        }
        const nextEntryTime = Math.max(
          nextWalletAccountsV4EntryTime(mutationTime, prevEntry?.t),
          minEntryTime ?? 0,
        );
        return {
          ...bundle,
          v: 4,
          w: bundle.w,
          a: {
            ...bundle.a,
            [accountKey]: isDeleted
              ? { t: nextEntryTime, d: 1 }
              : { ...entry, t: nextEntryTime },
          },
          ...(bundle.ia ? { ia: bundle.ia } : {}),
        };
      },
    });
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
    if (snapshot) {
      const walletId = accountUtils.getWalletIdFromAccountId({
        accountId: params.target.account.id,
      });
      const wallet =
        params.target.wallet ??
        (walletId
          ? await this.backgroundApi.localDb.getWalletSafe({ walletId })
          : undefined);
      return this.buildWalletAccountsV4ItemForTargetMutation({
        snapshot,
        wallet,
        isDeleted: Boolean(params.isDeleted),
        syncCredential: params.syncCredential,
        dataTime: params.resolveHistoricalDataTime?.() ?? params.dataTime,
        allowHistoricalTime:
          params.resolveHistoricalDataTime !== undefined ||
          params.allowHistoricalTime,
        existingDataTime: params.existingDataTime,
        preserveUndefinedDataTime: params.preserveUndefinedDataTime,
        dataTimeScope: params.dataTimeScope,
      });
    }
    return super.buildSyncItem(params);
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
    const walletId = accountUtils.getWalletIdFromAccountId({
      accountId: target.account.id,
    });
    const wallet =
      target.wallet ??
      (walletId
        ? await this.backgroundApi.localDb.getWalletSafe({ walletId })
        : undefined);
    const walletMatchKey = getPublicAccountWalletMatchKey(snapshot.wallet);
    const v4KeyInfo = buildWalletAccountsV4KeyInfo(walletMatchKey);
    const { existing: v4Existing, bundle: v4Bundle } =
      await this.readLocalWalletV4State({
        key: v4KeyInfo.key,
        syncCredential,
      });
    const { accountKey } = snapshotToWalletAccountsV4Entry(
      snapshot,
      requestedAt ?? Date.now(),
    );
    const v4PrevEntry = v4Bundle?.a[accountKey];
    const hasV4Tombstone = Boolean(
      v4PrevEntry && isWalletAccountsV4Tombstone(v4PrevEntry),
    );
    if (hasV4Tombstone && v4PrevEntry) {
      const existingDataTime = Math.max(
        v4Existing?.dataTime ?? 0,
        v4PrevEntry.t,
      );
      const minEntryTime = Math.max(v4PrevEntry.t + 1, existingDataTime + 1);
      let name = snapshot.account.name;
      const v4IaEntry = v4Bundle?.ia?.[String(snapshot.account.pathIndex)];
      if (v4IaEntry && !isWalletAccountsV4Tombstone(v4IaEntry) && v4IaEntry.n) {
        name = v4IaEntry.n;
      }
      const revivedSnapshot: ICloudPublicAccountSnapshot = {
        ...snapshot,
        account: {
          ...snapshot.account,
          name,
        },
      };
      const item = await this.buildWalletAccountsV4ItemForTargetMutation({
        snapshot: revivedSnapshot,
        wallet,
        isDeleted: false,
        syncCredential,
        dataTime: requestedAt,
        allowHistoricalTime: requestedAt !== undefined,
        existingDataTime,
        minEntryTime,
      });
      if (!item) {
        onDeferred?.(v4KeyInfo.key);
        return undefined;
      }
      const observed = observedVersions?.get(v4KeyInfo.key);
      if (observed) {
        advanceLocalAccountEditTime(item, observed, v4Existing);
      }
      return { item, name };
    }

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
      if (error instanceof PublicAccountSnapshotUnsupportedError)
        return buildLocalCreation('unsupported_snapshot');
      reportDeferred('unsupported_snapshot');
      return undefined;
    }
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
    if (indexedManager && wallet) {
      try {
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

    // 1. Build deterministic wallet-accounts-v4 aggregate items for every
    //    eligible local wallet (HD / HW / QR), including wallets with 0 accounts
    //    so their deterministic key participates in full reconciliation check.
    const accountsByWalletId = new Map<string, IDBAccount[]>();
    for (const account of accounts) {
      const walletId = accountUtils.getWalletIdFromAccountId({
        accountId: account.id,
      });
      if (walletId) {
        const list = accountsByWalletId.get(walletId);
        if (list) list.push(account);
        else accountsByWalletId.set(walletId, [account]);
      }
    }
    let builtV4: IDBCloudSyncItem[] = [];
    const activePwdHash = cloudSyncItemBuilder.getPwdHash(syncCredential);
    for (const wallet of wallets) {
      if (!isCurrent()) return [];
      const keyInfo = getWalletAccountsV4KeyInfoForWallet(wallet);
      if (keyInfo) {
        const old = existing.get(keyInfo.key);
        if (
          !(old && old.pwdHash === activePwdHash && (old.data || old.rawData))
        ) {
          const v4Item = await this.buildWalletAccountsV4SyncItemForWallet({
            wallet,
            allDevices,
            accounts: accountsByWalletId.get(wallet.id) ?? [],
            indexedAccountIds,
            syncCredential,
            initDataTime: initDataTime ?? PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
            skipIfExistsForPwdHash: true,
          });
          if (v4Item) {
            builtV4.push(v4Item);
          }
        }
      }
    }
    if (builtV4.length > 1) {
      builtV4 = await coalesceWalletAccountsV4Items({
        items: builtV4,
        syncCredential,
        decryptSyncItem: (p) => cloudSyncItemBuilder.decryptSyncItem(p),
        buildSyncItemFromRawDataJson: (p) =>
          cloudSyncItemBuilder.buildSyncItemFromRawDataJson(p),
      });
    }
    built.push(...builtV4);

    // 2. Keep legacy single-record sync only for watching / imported accounts.
    const legacyAccounts = accounts.filter(
      (account) =>
        accountUtils.isWatchingAccount({ accountId: account.id }) ||
        accountUtils.isImportedAccount({ accountId: account.id }),
    );
    const buildEachLegacy = async (account: IDBAccount) => {
      const target: ICloudSyncTargetAccount = {
        targetId: account.id,
        dataType: this.dataType,
        account,
      };
      if (!(await this.isSupportSync(target)) || !isCurrent()) return;
      const keyInfo = await this.buildSyncKeyInfo({ target });
      if (!keyInfo || !isCurrent()) return;
      const old = existing.get(keyInfo.key);
      if (old && old.pwdHash === activePwdHash) return;
      const item = await super.buildSyncItem({
        target,
        dataTime: initDataTime,
        allowHistoricalTime:
          initDataTime === PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
        preserveUndefinedDataTime: true,
        syncCredential,
      });
      if (item) {
        built.push(item);
      }
    };
    for (
      let offset = 0;
      offset < legacyAccounts.length;
      offset += PUBLIC_ACCOUNT_IMPORT_BATCH_SIZE
    ) {
      for (const account of legacyAccounts.slice(
        offset,
        offset + PUBLIC_ACCOUNT_IMPORT_BATCH_SIZE,
      )) {
        if (!isCurrent()) return [];
        await buildEachLegacy(account);
      }
      if (offset + PUBLIC_ACCOUNT_IMPORT_BATCH_SIZE < legacyAccounts.length)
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
    const v4Bundles: {
      item: IDBCloudSyncItem;
      bundle: IWalletAccountsV4Bundle;
      keyInfo: IWalletAccountsV4KeyInfo;
    }[] = [];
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
    const maxV4WireLength =
      WALLET_ACCOUNTS_V4_MAX_COMPRESSED_B64_CHARS * 2 + 8192;
    const scanEach = async (item: IDBCloudSyncItem) => {
      const isHintedV4 = item.rawKey?.startsWith(
        WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX,
      );
      const hardLimit = isHintedV4 ? maxV4WireLength : maxV4WireLength;
      if (
        (item.data?.length ?? 0) > hardLimit ||
        (item.rawData?.length ?? 0) > hardLimit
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
      let rawDataJsonForDiagnostic: unknown;
      try {
        const { decrypted } = await this.readItemForScene({
          item,
          syncCredential,
          isCurrent,
          localOnly,
        });
        rawDataJsonForDiagnostic = decrypted.rawDataJson;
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
        if (isWalletAccountsV4Payload(payload)) {
          // A locally authored, not-yet-uploaded v4 bundle already reflects
          // local state and does not need to be replayed back into local DB.
          if (
            !decrypted.dbItem.serverUploaded &&
            decrypted.dbItem.localSceneUpdated
          ) {
            issues.set(item.id, undefined);
            return;
          }
          const parsedV4 = parseWalletAccountsV4Record(decrypted.rawDataJson);
          if (item.id !== parsedV4.keyInfo.key) {
            rejected += 1;
            issues.set(item.id, 'rejected');
            return;
          }
          v4Bundles.push({
            item: decrypted.dbItem,
            bundle: parsedV4.bundle,
            keyInfo: parsedV4.keyInfo,
          });
          return;
        }
        if (
          (item.data?.length ?? 0) > 64 * 1024 ||
          (item.rawData?.length ?? 0) > 64 * 1024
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
          logCloudSyncAccountSnapshotUnsupported({
            source: 'syncToScene',
            ...extractSafeAccountSnapshotMetadata(rawDataJsonForDiagnostic),
            isDeleted: Boolean(item.isDeleted),
            serverUploaded: Boolean(item.serverUploaded),
            localSceneUpdated: Boolean(item.localSceneUpdated),
            hasRawKey: Boolean(item.rawKey),
          });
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
    if (
      !legacy.length &&
      !v4Bundles.length &&
      !candidates.length &&
      !tombstones.length &&
      !ignored.length &&
      !issues.size
    ) {
      return;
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

      // Apply wallet-accounts-v4 aggregate bundles for locally present wallets.
      const acknowledgedV4Items: { item: IDBCloudSyncItem; rawKey: string }[] =
        [];
      if (v4Bundles.length && isCurrent()) {
        const { wallets: localWallets } =
          (await this.backgroundApi.localDb.getAllWallets?.()) ?? {
            wallets: [],
          };
        const { accounts: localAccounts } =
          (await this.backgroundApi.localDb.getAllAccounts?.()) ?? {
            accounts: [],
          };
        const walletsByMatchKey = new Map<string, IDBWallet[]>();
        for (const w of localWallets) {
          const mk = getLocalPublicAccountWalletMatchKey(w);
          if (mk) {
            const list = walletsByMatchKey.get(mk);
            if (list) list.push(w);
            else walletsByMatchKey.set(mk, [w]);
          }
        }
        const accountsByWalletId = new Map<string, IDBAccount[]>();
        for (const acc of localAccounts) {
          const wId = accountUtils.getWalletIdFromAccountId({
            accountId: acc.id,
          });
          if (wId) {
            const list = accountsByWalletId.get(wId);
            if (list) list.push(acc);
            else accountsByWalletId.set(wId, [acc]);
          }
        }

        const { importPublicAccountSnapshots } =
          await import('../publicAccountSnapshotImport');

        const runV4Import = async (
          v4Item: IDBCloudSyncItem,
          snaps: ICloudPublicAccountSnapshot[],
          action: 'copy' | 'delete',
        ): Promise<{
          pending: number;
          conflicts: number;
          rejected: number;
          cancelled: boolean;
        }> => {
          if (!snaps.length || !isCurrent()) {
            return {
              pending: 0,
              conflicts: 0,
              rejected: 0,
              cancelled: !isCurrent(),
            };
          }
          const appliedV4 = await importPublicAccountSnapshots({
            backgroundApi: this.backgroundApi,
            syncCredential,
            snapshots: snaps,
            sourceItemsBySnapshotId: new Map(
              snaps.map((s) => [getPublicAccountSnapshotId(s), v4Item]),
            ),
            action,
            isCurrent,
            foreignAccountsByWireId,
          });
          result = {
            appliedSnapshotIds: [
              ...result.appliedSnapshotIds,
              ...appliedV4.appliedSnapshotIds,
            ],
            added: result.added + appliedV4.added,
            unchanged: result.unchanged + appliedV4.unchanged,
            pending: result.pending + appliedV4.pending,
            conflicts: result.conflicts + appliedV4.conflicts,
            rejected: result.rejected + appliedV4.rejected,
            cancelled: result.cancelled || appliedV4.cancelled,
          };
          updated += appliedV4.updated ?? 0;
          deleted += appliedV4.deleted;
          indexedAccountsChanged ||= appliedV4.indexedAccountsChanged;
          skippedAccountCount += appliedV4.skippedSnapshotIds.length;
          return {
            pending: appliedV4.pending,
            conflicts: appliedV4.conflicts,
            rejected: appliedV4.rejected,
            cancelled: appliedV4.cancelled,
          };
        };

        for (let v4Index = 0; v4Index < v4Bundles.length; v4Index += 1) {
          const { item: v4Item, bundle, keyInfo } = v4Bundles[v4Index];
          if (!isCurrent()) break;
          const matchedWallets = walletsByMatchKey.get(keyInfo.walletMatchKey);
          if (!matchedWallets?.length) {
            issues.set(v4Item.id, undefined);
            acknowledgedV4Items.push({ item: v4Item, rawKey: keyInfo.rawKey });
          } else {
            const copySnapshots: ICloudPublicAccountSnapshot[] = [];
            const deleteSnapshots: ICloudPublicAccountSnapshot[] = [];
            const v4TombstoneKeys = new Set<string>();

            let v4RejectedCount = 0;
            for (const [accountKey, entry] of Object.entries(bundle.a)) {
              if (isWalletAccountsV4Tombstone(entry)) {
                if (parseWalletAccountsV4AccountKey(accountKey)) {
                  v4TombstoneKeys.add(accountKey);
                }
              } else if (!networkUtils.isLightningNetworkByImpl(entry.i)) {
                try {
                  const snap = walletAccountsV4EntryToSnapshot(bundle.w, entry);
                  copySnapshots.push(snap);
                } catch {
                  rejected += 1;
                  v4RejectedCount += 1;
                }
              }
            }

            if (v4TombstoneKeys.size) {
              for (const w of matchedWallets) {
                const wAccounts = accountsByWalletId.get(w.id) ?? [];
                for (const acc of wAccounts) {
                  const accKey =
                    buildWalletAccountsV4AccountKeyFromAccount(acc);
                  if (accKey && v4TombstoneKeys.has(accKey)) {
                    try {
                      const delSnap = buildPublicAccountSnapshot({
                        wallet: w,
                        account: acc,
                      });
                      if (delSnap) deleteSnapshots.push(delSnap);
                    } catch {
                      // Ignore unsupported local accounts.
                    }
                  }
                }
              }
            }

            let v4PendingCount = 0;
            let v4ConflictCount = 0;
            let v4Cancelled = false;
            if (copySnapshots.length) {
              const copyOutcome = await runV4Import(
                v4Item,
                copySnapshots,
                'copy',
              );
              v4PendingCount += copyOutcome.pending;
              v4ConflictCount += copyOutcome.conflicts;
              v4RejectedCount += copyOutcome.rejected;
              v4Cancelled ||= copyOutcome.cancelled;
            }
            if (deleteSnapshots.length) {
              const deleteOutcome = await runV4Import(
                v4Item,
                deleteSnapshots,
                'delete',
              );
              v4PendingCount += deleteOutcome.pending;
              v4ConflictCount += deleteOutcome.conflicts;
              v4RejectedCount += deleteOutcome.rejected;
              v4Cancelled ||= deleteOutcome.cancelled;
            }
            const v4Incomplete =
              v4PendingCount > 0 ||
              v4Cancelled ||
              v4ConflictCount > 0 ||
              v4RejectedCount > 0;
            let v4Issue: 'pending' | 'conflicts' | 'rejected' | undefined;
            if (v4PendingCount > 0 || v4Cancelled) {
              v4Issue = 'pending';
            } else if (v4ConflictCount > 0) {
              v4Issue = 'conflicts';
            } else if (v4RejectedCount > 0) {
              v4Issue = 'rejected';
            }

            // Replay IndexedAccount names/tombstones bundled inside wallet-accounts-v4.
            if (bundle.ia && isCurrent()) {
              const iaTombstoneIndexes: number[] = [];
              for (const [idxStr, iaEntry] of Object.entries(bundle.ia)) {
                if (!isCurrent()) break;
                const index = Number(idxStr);
                if (Number.isSafeInteger(index) && index >= 0) {
                  if (isWalletAccountsV4Tombstone(iaEntry)) {
                    iaTombstoneIndexes.push(index);
                  } else if (
                    typeof this.backgroundApi.serviceAccount
                      ?.setUniversalIndexedAccountName === 'function'
                  ) {
                    await this.backgroundApi.serviceAccount
                      .setUniversalIndexedAccountName({
                        indexedAccountId: undefined,
                        cloudSyncSource: v4Item,
                        index,
                        walletXfp: bundle.w.xfp,
                        name: iaEntry.n,
                        skipSaveLocalSyncItem: true,
                        skipEventEmit: true,
                      })
                      .catch(() => undefined);
                    indexedAccountsChanged = true;
                  }
                }
              }
              if (iaTombstoneIndexes.length && isCurrent()) {
                const latestAccounts =
                  (await this.backgroundApi.localDb.getAllAccounts?.())
                    ?.accounts ?? [];
                const activeIndexedIds = new Set(
                  latestAccounts
                    .map((acc) => acc.indexedAccountId)
                    .filter((id): id is string => Boolean(id)),
                );
                const emptyIndexedIdsToRemove: string[] = [];
                for (const w of matchedWallets) {
                  for (const index of iaTombstoneIndexes) {
                    const indexedAccountId = accountUtils.buildIndexedAccountId(
                      {
                        walletId: w.id,
                        index,
                      },
                    );
                    if (!activeIndexedIds.has(indexedAccountId)) {
                      const existingIa =
                        await this.backgroundApi.localDb.getIndexedAccountSafe?.(
                          { id: indexedAccountId },
                        );
                      if (existingIa) {
                        emptyIndexedIdsToRemove.push(indexedAccountId);
                      }
                    }
                  }
                }
                if (
                  emptyIndexedIdsToRemove.length &&
                  isCurrent() &&
                  typeof this.backgroundApi.localDb.withTransaction ===
                    'function'
                ) {
                  await this.backgroundApi.localDb
                    .withTransaction(
                      EIndexedDBBucketNames.account,
                      async (tx) => {
                        // Re-check inside the transaction so concurrently
                        // created accounts referencing an index are never orphaned.
                        const { records: txAccounts } =
                          await this.backgroundApi.localDb.txGetAllRecords({
                            tx,
                            name: ELocalDBStoreNames.Account,
                          });
                        const txActiveIndexedIds = new Set(
                          txAccounts
                            .map((acc) => acc?.indexedAccountId)
                            .filter((id): id is string => Boolean(id)),
                        );
                        const safeToRemove = emptyIndexedIdsToRemove.filter(
                          (id) => !txActiveIndexedIds.has(id),
                        );
                        if (!safeToRemove.length) return;
                        await this.backgroundApi.localDb.txRemoveRecords({
                          tx,
                          name: ELocalDBStoreNames.IndexedAccount,
                          ids: safeToRemove,
                        });
                      },
                    )
                    .catch(() => undefined);
                  indexedAccountsChanged = true;
                }
              }
            }

            // Auto-migrate local-only active accounts & indexed account names
            // (e.g. upgraded device whose local wallet already had accounts or
            // custom indexed names not yet present in cloud v4 bundle).
            let migratedLocalAccounts = false;
            if (!localOnly && !foreignAccountsByWireId?.has(v4Item.id)) {
              const extraLocalEntries: Record<
                string,
                ReturnType<typeof snapshotToWalletAccountsV4Entry>['entry']
              > = {};
              const extraLocalIaEntries: NonNullable<
                IWalletAccountsV4Bundle['ia']
              > = {};
              const migrationTime =
                await this.backgroundApi.servicePrimeCloudSync.getCloudSyncDataTime(
                  {
                    syncItemKey: keyInfo.key,
                    existingDataTime: v4Item.dataTime,
                  },
                );
              const allLocalIndexedAccounts =
                (await this.backgroundApi.localDb.getAllIndexedAccounts?.())
                  ?.indexedAccounts ?? [];
              const activeLocalIndexedIds = new Set(
                allLocalIndexedAccounts.map((ia) => ia.id),
              );
              for (const w of matchedWallets) {
                const wAccounts = accountsByWalletId.get(w.id) ?? [];
                for (const acc of wAccounts) {
                  if (
                    !acc.indexedAccountId ||
                    activeLocalIndexedIds.has(acc.indexedAccountId)
                  ) {
                    const accKey =
                      buildWalletAccountsV4AccountKeyFromAccount(acc);
                    if (
                      accKey &&
                      !Object.prototype.hasOwnProperty.call(bundle.a, accKey)
                    ) {
                      try {
                        const snap = buildPublicAccountSnapshot({
                          wallet: w,
                          account: acc,
                        });
                        if (snap) {
                          const converted = snapshotToWalletAccountsV4Entry(
                            snap,
                            migrationTime,
                          );
                          extraLocalEntries[converted.accountKey] =
                            converted.entry;
                        }
                      } catch {
                        // Ignore unsupported local accounts.
                      }
                    }
                  }
                }
                for (const ia of allLocalIndexedAccounts) {
                  if (
                    ia.walletId === w.id &&
                    Number.isSafeInteger(ia.index) &&
                    ia.index >= 0
                  ) {
                    const idxKey = String(ia.index);
                    if (
                      !bundle.ia ||
                      !Object.prototype.hasOwnProperty.call(bundle.ia, idxKey)
                    ) {
                      extraLocalIaEntries[idxKey] = {
                        t: migrationTime,
                        n: ia.name,
                      };
                    }
                  }
                }
              }
              if (
                (Object.keys(extraLocalEntries).length > 0 ||
                  Object.keys(extraLocalIaEntries).length > 0) &&
                isCurrent()
              ) {
                const mergedIa =
                  bundle.ia || Object.keys(extraLocalIaEntries).length > 0
                    ? {
                        ...bundle.ia,
                        ...extraLocalIaEntries,
                      }
                    : undefined;
                const mergedBundle: IWalletAccountsV4Bundle = {
                  v: 4,
                  w: bundle.w,
                  a: {
                    ...bundle.a,
                    ...extraLocalEntries,
                  },
                  ...(mergedIa ? { ia: mergedIa } : {}),
                };
                let rawDataJson:
                  | ReturnType<
                      typeof buildWalletAccountsV4Record
                    >['rawDataJson']
                  | undefined;
                try {
                  ({ rawDataJson } = buildWalletAccountsV4Record(mergedBundle));
                } catch {
                  rawDataJson = undefined;
                }
                if (rawDataJson) {
                  const mergedItem =
                    await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
                      key: keyInfo.key,
                      rawDataJson,
                      syncCredential,
                      dataTime: migrationTime,
                    });
                  mergedItem.localSceneUpdated = !v4Incomplete;
                  mergedItem.serverUploaded = false;
                  mergedItem.isDeleted = false;
                  if (mergedItem.data) {
                    mergedItem.rawData = '';
                  }
                  await this.backgroundApi.localDb.addAndUpdateSyncItems({
                    items: [mergedItem],
                    skipUploadToServer: false,
                  });
                  issues.set(v4Item.id, v4Issue);
                  migratedLocalAccounts = true;
                }
              }
            }

            if (!migratedLocalAccounts) {
              if (v4Incomplete) {
                issues.set(v4Item.id, v4Issue);
              } else {
                issues.set(v4Item.id, undefined);
                if (!foreignAccountsByWireId?.has(v4Item.id)) {
                  acknowledgedV4Items.push({
                    item: v4Item,
                    rawKey: keyInfo.rawKey,
                  });
                }
              }
            }
          }
          if (v4Index + 1 < v4Bundles.length) {
            await timerUtils.wait(0);
          }
        }
      }

      const applied = new Set(result.appliedSnapshotIds);
      const byKey = new Map<string, { item: IDBCloudSyncItem; rawKey: string }>(
        [
          ...[...tombstones, ...candidates]
            .filter((candidate) =>
              applied.has(getPublicAccountSnapshotId(candidate.snapshot)),
            )
            .map((candidate) => ({
              item: candidate.item,
              rawKey: candidate.rawKey,
            })),
          ...ignored.map((candidate) => ({
            item: candidate.item,
            rawKey: candidate.rawKey,
          })),
          ...acknowledgedV4Items,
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
