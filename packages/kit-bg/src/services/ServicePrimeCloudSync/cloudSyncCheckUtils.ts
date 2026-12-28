import { sha512ProSync } from '@onekeyhq/core/src/secret/hash';
import { HARDWARE_CLOUD_SYNC_DEK_PWDHASH_PREFIX } from '@onekeyhq/shared/src/consts/hardwareCloudSyncConsts';
import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import systemTimeUtils from '@onekeyhq/shared/src/utils/systemTimeUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import type { IDBCloudSyncItem } from '../../dbs/local/types';

// The server suppresses missing remote records for these types.
// Wallet-scoped types (Wallet, Account, IndexedAccount, QrWallet) and Lock
// require an existing local counterpart or deterministic local wallet key
// (e.g. wallet-accounts-v4) so non-local wallets and legacy scattered records
// are never downloaded during full reconciliation.
const FULL_DB_CHECK_LOCAL_DATA_TYPES: EPrimeCloudSyncDataType[] = [
  EPrimeCloudSyncDataType.Lock,
  EPrimeCloudSyncDataType.Wallet,
  EPrimeCloudSyncDataType.Account,
  EPrimeCloudSyncDataType.IndexedAccount,
  EPrimeCloudSyncDataType.QrWallet,
];

const ALL_CHECK_LOCAL_DATA_TYPES = Object.values(EPrimeCloudSyncDataType);
const SUPPORTED_DATA_TYPES: ReadonlySet<string> = new Set(
  ALL_CHECK_LOCAL_DATA_TYPES,
);
export const CLOUD_SYNC_DATA_TIME_FUTURE_TOLERANCE_MS =
  timerUtils.getTimeDurationMs({ minute: 10 });

export function isSupportedCloudSyncDataType(
  dataType: unknown,
): dataType is EPrimeCloudSyncDataType {
  return typeof dataType === 'string' && SUPPORTED_DATA_TYPES.has(dataType);
}

export function buildOnlyCheckLocalDataTypes({
  isFullDBChecking,
}: {
  isFullDBChecking?: boolean;
}): EPrimeCloudSyncDataType[] {
  return [
    ...(isFullDBChecking
      ? FULL_DB_CHECK_LOCAL_DATA_TYPES
      : ALL_CHECK_LOCAL_DATA_TYPES),
  ];
}

// An old-space version must not be re-encrypted, replayed, pruned or
// overwritten by a response for the active hardware key.
export function isInactiveHardwareWalletAccount(
  item: Pick<IDBCloudSyncItem, 'pwdHash' | 'dataType'>,
  activePwdHash: string,
): boolean {
  return (
    activePwdHash.startsWith(HARDWARE_CLOUD_SYNC_DEK_PWDHASH_PREFIX) &&
    !!item.pwdHash &&
    item.pwdHash !== activePwdHash &&
    (item.dataType === EPrimeCloudSyncDataType.Wallet ||
      item.dataType === EPrimeCloudSyncDataType.QrWallet ||
      item.dataType === EPrimeCloudSyncDataType.Account)
  );
}

// A settled remote copy is not a pending local action. Leave it under its
// original key until that space is selected again. Its rawData is only a cache.
export function isRetainedHardwareCloudCopy(
  item: IDBCloudSyncItem,
  activePwdHash: string,
): boolean {
  return (
    isInactiveHardwareWalletAccount(item, activePwdHash) &&
    !!item.data &&
    item.serverUploaded &&
    // A tombstone may still need scene application even after server ACK.
    (!item.isDeleted || item.localSceneUpdated) &&
    !item.pendingPublicAccountDeletionAt
  );
}

function isHardwareDekHash(pwdHash: string): boolean {
  return (
    pwdHash.startsWith(HARDWARE_CLOUD_SYNC_DEK_PWDHASH_PREFIX) &&
    /^[a-f0-9]{64}$/.test(
      pwdHash.slice(HARDWARE_CLOUD_SYNC_DEK_PWDHASH_PREFIX.length),
    )
  );
}

function hasGcmCiphertextShape(data: string | undefined): boolean {
  return (
    !!data &&
    data.length >= 56 &&
    data.length % 2 === 0 &&
    !/[^a-f0-9]/i.test(data)
  );
}

function isPositiveVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isCrossSpaceDeletionType(type: EPrimeCloudSyncDataType) {
  return (
    type === EPrimeCloudSyncDataType.AddressBook ||
    type === EPrimeCloudSyncDataType.BrowserBookmark ||
    type === EPrimeCloudSyncDataType.CustomNetwork ||
    type === EPrimeCloudSyncDataType.CustomRpc ||
    type === EPrimeCloudSyncDataType.MarketWatchList
  );
}

export function isComparableCloudSyncDataTime(value: unknown): value is number {
  return (
    isPositiveVersion(value) &&
    !systemTimeUtils.isCloudSyncDataTimeFuturePoisoned({
      dataTime: value,
      tolerance: CLOUD_SYNC_DATA_TIME_FUTURE_TOLERANCE_MS,
    })
  );
}

export function isCloudSyncDeletionNewer(
  deletionTime: unknown,
  otherTime: unknown,
): deletionTime is number {
  return (
    isComparableCloudSyncDataTime(deletionTime) &&
    isComparableCloudSyncDataTime(otherTime) &&
    deletionTime > otherTime
  );
}

export function isForeignCloudSyncDeletion(
  item: Pick<IDBCloudSyncItem, 'dataType' | 'isDeleted' | 'pwdHash'>,
  activePwdHash: string,
) {
  return (
    isCrossSpaceDeletionType(item.dataType) &&
    item.isDeleted &&
    !!item.pwdHash &&
    !!activePwdHash &&
    item.pwdHash !== activePwdHash
  );
}

export function isForeignLiveCloudSyncItem(
  item: Pick<
    IDBCloudSyncItem,
    'dataType' | 'isDeleted' | 'pwdHash' | 'localSceneUpdated'
  >,
  activePwdHash: string,
) {
  return (
    isCrossSpaceDeletionType(item.dataType) &&
    !item.isDeleted &&
    item.localSceneUpdated &&
    !!item.pwdHash &&
    !!activePwdHash &&
    item.pwdHash !== activePwdHash
  );
}

// Skipping an unreadable local edit is not proof that its bytes belong to
// the selected source. This is only an admission check for re-signing.
export function isUnverifiedPendingHardwareWalletCopy(
  item: IDBCloudSyncItem,
): boolean {
  return (
    item.dataType === EPrimeCloudSyncDataType.Wallet &&
    item.serverUploaded === false &&
    item.localSceneUpdated === true &&
    !item.isDeleted &&
    item.pendingPublicAccountDeletionAt === undefined &&
    !item.pendingPublicAccountDeletionHash &&
    isHardwareDekHash(item.pwdHash) &&
    !!item.rawKey &&
    sha512ProSync({ data: item.rawKey }) === item.id &&
    isPositiveVersion(item.dataTime) &&
    hasGcmCiphertextShape(item.data)
  );
}

// Only a settled foreign Account cache can vacate its wire ID. Intent and
// unapplied scenes/tombstones stay in their original pool row.
export function canArchiveForeignAccountCopy(
  item: IDBCloudSyncItem,
  activePwdHash: string,
): boolean {
  return (
    item.dataType === EPrimeCloudSyncDataType.Account &&
    !item.isDeleted &&
    item.localSceneUpdated &&
    !item.pendingPublicAccountDeletionHash &&
    isRetainedHardwareCloudCopy(item, activePwdHash)
  );
}

// A recognized, already-applied live cache may give way to a newer copy
// only after the current snapshot and the local business identity are verified.
export function canReplaceSettledPublicAccountCache(
  previous: IDBCloudSyncItem,
  incoming: IDBCloudSyncItem,
  verifiedRawKey: string,
  // Only the detached, exact-lineage hardware bootstrap may opt into a tie.
  verifiedEqualRotation = false,
): boolean {
  return (
    canArchiveForeignAccountCopy(previous, incoming.pwdHash) &&
    isHardwareDekHash(previous.pwdHash) &&
    hasGcmCiphertextShape(previous.data) &&
    previous.serverUploaded === true &&
    previous.localSceneUpdated === true &&
    previous.isDeleted === false &&
    previous.pendingPublicAccountDeletionAt === undefined &&
    previous.pendingPublicAccountDeletionHash === undefined &&
    previous.rawData === '' &&
    previous.remoteHardwareAccountTombstoneProof === undefined &&
    !!verifiedRawKey &&
    previous.rawKey === verifiedRawKey &&
    previous.id === sha512ProSync({ data: verifiedRawKey }) &&
    incoming.id === previous.id &&
    incoming.dataType === EPrimeCloudSyncDataType.Account &&
    incoming.serverUploaded === true &&
    incoming.isDeleted === false &&
    incoming.pendingPublicAccountDeletionHash === undefined &&
    incoming.pendingPublicAccountDeletionAt === undefined &&
    !!incoming.data &&
    isPositiveVersion(previous.dataTime) &&
    isPositiveVersion(incoming.dataTime) &&
    (verifiedEqualRotation
      ? incoming.dataTime >= previous.dataTime
      : incoming.dataTime > previous.dataTime)
  );
}

export function buildRemoteHardwareAccountTombstoneProof({
  id,
  pwdHash,
  data,
  dataTime,
}: Pick<IDBCloudSyncItem, 'id' | 'pwdHash' | 'data' | 'dataTime'>): string {
  return sha512ProSync({
    // Keep the v1 primitive tuple in its original wire order.
    data: stableStringify([
      'remote-hardware-account-tombstone-v1',
      id,
      pwdHash,
      dataTime,
      data,
    ]),
  });
}

const remoteTombstonePromotions = new WeakSet<object>();

export function rememberRemoteHardwareTombstonePromotion<T extends object>(
  row: T,
): T {
  remoteTombstonePromotions.add(row);
  return row;
}

export function consumeRemoteHardwareTombstonePromotion(row: object): boolean {
  return remoteTombstonePromotions.delete(row);
}

export function isProvenSettledRemoteHardwareAccountTombstone(
  item: unknown,
): boolean {
  return (
    !!item &&
    typeof item === 'object' &&
    'id' in item &&
    typeof item.id === 'string' &&
    !!item.id &&
    'isDeleted' in item &&
    item.isDeleted === true &&
    'dataType' in item &&
    item.dataType === EPrimeCloudSyncDataType.Account &&
    'pwdHash' in item &&
    typeof item.pwdHash === 'string' &&
    item.pwdHash.startsWith(HARDWARE_CLOUD_SYNC_DEK_PWDHASH_PREFIX) &&
    'serverUploaded' in item &&
    item.serverUploaded === true &&
    'localSceneUpdated' in item &&
    item.localSceneUpdated === true &&
    (!('pendingPublicAccountDeletionAt' in item) ||
      item.pendingPublicAccountDeletionAt === undefined) &&
    (!('pendingPublicAccountDeletionHash' in item) ||
      item.pendingPublicAccountDeletionHash === undefined) &&
    'dataTime' in item &&
    isPositiveVersion(item.dataTime) &&
    'data' in item &&
    typeof item.data === 'string' &&
    item.data.length >= 32 &&
    item.data.length % 2 === 0 &&
    /^[0-9a-f]+$/i.test(item.data) &&
    'remoteHardwareAccountTombstoneProof' in item &&
    typeof item.remoteHardwareAccountTombstoneProof === 'string' &&
    item.remoteHardwareAccountTombstoneProof ===
      buildRemoteHardwareAccountTombstoneProof({
        id: item.id,
        pwdHash: item.pwdHash,
        dataTime: item.dataTime,
        data: item.data,
      })
  );
}

// Only authenticated remote handoffs may move another hardware space's fully
// applied deletion into the archive. Local mutation fallback stays live-only.
export function canArchiveSettledForeignAccountHandoff(
  item: IDBCloudSyncItem,
  activePwdHash: string,
): boolean {
  if (!item.isDeleted) return canArchiveForeignAccountCopy(item, activePwdHash);
  return (
    isInactiveHardwareWalletAccount(item, activePwdHash) &&
    isProvenSettledRemoteHardwareAccountTombstone(item)
  );
}
