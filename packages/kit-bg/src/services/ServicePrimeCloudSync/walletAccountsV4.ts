import { Inflate, deflateSync } from 'fflate';

import { sha512ProSync } from '@onekeyhq/core/src/secret/hash';
import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import systemTimeUtils from '@onekeyhq/shared/src/utils/systemTimeUtils';
import { normalizeFullWalletXfp } from '@onekeyhq/shared/src/utils/walletXfpUtils';
import type {
  ICloudSyncCredential,
  ICloudSyncPayloadAccount,
  ICloudSyncRawDataJson,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';
import type {
  ICloudPublicAccountImpl,
  ICloudPublicAccountSnapshot,
  ICloudPublicAccountSnapshotV4Shell,
  ICloudPublicAccountWalletKind,
} from '@onekeyhq/shared/types/prime/publicAccountSnapshot';

import { CLOUD_SYNC_DATA_TIME_FUTURE_TOLERANCE_MS } from './cloudSyncCheckUtils';
import {
  PUBLIC_ACCOUNT_SNAPSHOT_PREFIX,
  getLocalPublicAccountWalletMatchKey,
  getPublicAccountWalletMatchKey,
  normalizePublicAccountSnapshot,
  normalizePublicAccountSnapshotRecord,
} from './publicAccountSnapshot';
import {
  PUBLIC_ACCOUNT_CHAIN_POLICIES,
  isPublicAccountSnapshotImpl,
} from './publicAccountSnapshotV2';
import { copyPublicAccountSnapshotWriteGuard } from './publicAccountSnapshotWriteGuard';

import type {
  IDBAccount,
  IDBCloudSyncItem,
  IDBWallet,
} from '../../dbs/local/types';

export const WALLET_ACCOUNTS_V4_CAPABILITY = 'wallet-accounts-v4' as const;
export const WALLET_ACCOUNTS_V4_RAW_KEY_PREFIX = 'wallet-accounts-v4 >> ';
export const WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX = `${EPrimeCloudSyncDataType.Account} >> ${WALLET_ACCOUNTS_V4_RAW_KEY_PREFIX}`;
export const WALLET_ACCOUNTS_V4_ACCOUNT_ID_PREFIX = `${PUBLIC_ACCOUNT_SNAPSHOT_PREFIX}v4:`;
export const WALLET_ACCOUNTS_V4_MAX_COMPRESSED_B64_CHARS = 512 * 1024;
// AES-GCM hex encoding doubles byte size; cap outgoing compressed Base64 so
// the encrypted envelope stays safely below CLOUD_SYNC_UPLOAD_MAX_BYTES (256 KiB).
export const WALLET_ACCOUNTS_V4_MAX_WRITE_COMPRESSED_B64_CHARS = 112 * 1024;
export const WALLET_ACCOUNTS_V4_MAX_INFLATED_BYTES = 2 * 1024 * 1024;
export const WALLET_ACCOUNTS_V4_MAX_ENTRIES = 2000;

export type IWalletAccountsV4Wallet = {
  kind: ICloudPublicAccountWalletKind;
  xfp: string;
  hidden: boolean;
};

export type IWalletAccountsV4TombstoneEntry = {
  t: number;
  d: 1;
};

export type IWalletAccountsV4LiveEntry = {
  t: number;
  d?: undefined;
  i: ICloudPublicAccountImpl;
  n: string;
  nid: string;
  tpl: string;
  pi: number;
  addr: string;
  s?: string; // idSuffix only when differing from chain.templates[tpl]
  pub?: string;
  xp?: string;
  xps?: string;
  rp?: string;
  am?: Record<string, string>;
  nets?: string[];
  cn?: string;
};

export type IWalletAccountsV4Entry =
  | IWalletAccountsV4TombstoneEntry
  | IWalletAccountsV4LiveEntry;

export type IWalletAccountsV4IndexedTombstone = {
  t: number;
  d: 1;
};

export type IWalletAccountsV4IndexedLive = {
  t: number;
  d?: undefined;
  n: string;
};

export type IWalletAccountsV4IndexedEntry =
  | IWalletAccountsV4IndexedTombstone
  | IWalletAccountsV4IndexedLive;

export type IWalletAccountsV4Bundle = {
  v: 4;
  w: IWalletAccountsV4Wallet;
  a: Record<string, IWalletAccountsV4Entry>;
  // IndexedAccount map keyed by String(index), merged by per-index updatedAt.
  ia?: Record<string, IWalletAccountsV4IndexedEntry>;
};

export type IWalletAccountsV4KeyInfo = {
  walletMatchKey: string;
  rawKeyBody: string;
  rawKey: string;
  key: string;
  accountId: string;
};

export function isWalletAccountsV4Tombstone(
  entry: IWalletAccountsV4Entry | IWalletAccountsV4IndexedEntry,
): entry is IWalletAccountsV4TombstoneEntry {
  return entry.d === 1;
}

export function buildWalletAccountsV4KeyInfo(
  walletMatchKey: string,
): IWalletAccountsV4KeyInfo {
  const rawKeyBody = `${WALLET_ACCOUNTS_V4_RAW_KEY_PREFIX}${walletMatchKey}`;
  const rawKey = `${EPrimeCloudSyncDataType.Account} >> ${rawKeyBody}`;
  const key = sha512ProSync({ data: rawKey });
  const accountId = `${WALLET_ACCOUNTS_V4_ACCOUNT_ID_PREFIX}${walletMatchKey}`;
  return {
    walletMatchKey,
    rawKeyBody,
    rawKey,
    key,
    accountId,
  };
}

export function getWalletAccountsV4KeyInfoForWallet(
  wallet: IDBWallet,
): IWalletAccountsV4KeyInfo | undefined {
  const matchKey = getLocalPublicAccountWalletMatchKey(wallet);
  if (!matchKey) return undefined;
  return buildWalletAccountsV4KeyInfo(matchKey);
}

export function buildWalletAccountsV4WalletDescriptor(
  wallet: IDBWallet,
): IWalletAccountsV4Wallet | undefined {
  const matchKey = getLocalPublicAccountWalletMatchKey(wallet);
  if (!matchKey) return undefined;
  const parts = matchKey.split('__');
  if (parts.length !== 3) return undefined;
  const [kind, xfp, hiddenStr] = parts;
  if (kind !== 'hd' && kind !== 'hardware' && kind !== 'qr') return undefined;
  return {
    kind,
    xfp,
    hidden: hiddenStr === 'true',
  };
}

/**
 * Deterministic, compact, human-readable per-account map key inside a wallet bundle.
 * Structured so Deflate compresses shared impl/template prefixes heavily, and
 * tombstones can locate local accounts without storing any business payload.
 */
export function buildWalletAccountsV4AccountKey(params: {
  impl: string;
  template: string;
  pathIndex: number;
  idSuffix?: string;
  networks?: string[];
}): string {
  const sortedNets = params.networks?.length
    ? [...new Set(params.networks)].toSorted().join(',')
    : '';
  const suffix = params.idSuffix ?? '';
  return `${params.impl}|${params.template}|${params.pathIndex}|${suffix}|${sortedNets}`;
}

export function parseWalletAccountsV4AccountKey(accountKey: string):
  | {
      impl: string;
      template: string;
      pathIndex: number;
      idSuffix: string | undefined;
      networks: string[] | undefined;
    }
  | undefined {
  const parts = accountKey.split('|');
  if (parts.length !== 5) return undefined;
  const [impl, template, pathIndexStr, suffixStr, netsStr] = parts;
  if (!impl || !template || !/^\d+$/.test(pathIndexStr)) return undefined;
  const pathIndex = Number(pathIndexStr);
  if (!Number.isSafeInteger(pathIndex) || pathIndex < 0 || pathIndex >= 2 ** 31)
    return undefined;
  return {
    impl,
    template,
    pathIndex,
    idSuffix: suffixStr || undefined,
    networks: netsStr ? netsStr.split(',').filter(Boolean) : undefined,
  };
}

export function buildWalletAccountsV4AccountKeyFromAccount(
  account: Pick<
    IDBAccount,
    'id' | 'impl' | 'template' | 'pathIndex' | 'networks'
  >,
): string | undefined {
  if (
    !account.impl ||
    !account.template ||
    typeof account.pathIndex !== 'number' ||
    !Number.isSafeInteger(account.pathIndex)
  ) {
    return undefined;
  }
  const { idSuffix } = accountUtils.parseAccountId({ accountId: account.id });
  return buildWalletAccountsV4AccountKey({
    impl: account.impl,
    template: account.template,
    pathIndex: account.pathIndex,
    idSuffix,
    networks: account.networks,
  });
}

export function snapshotToWalletAccountsV4Entry(
  snapshot: ICloudPublicAccountSnapshot,
  updatedAt: number,
): { accountKey: string; entry: IWalletAccountsV4LiveEntry } {
  const normalized = normalizePublicAccountSnapshot(snapshot);
  const a = normalized.account;
  const chain = PUBLIC_ACCOUNT_CHAIN_POLICIES[a.impl];
  const defaultSuffix = chain?.templates[a.template];
  const accountKey = buildWalletAccountsV4AccountKey({
    impl: a.impl,
    template: a.template,
    pathIndex: a.pathIndex,
    idSuffix: a.idSuffix,
    networks: a.networks,
  });
  const entry: IWalletAccountsV4LiveEntry = {
    t: updatedAt,
    i: a.impl,
    n: a.name,
    nid: a.networkId,
    tpl: a.template,
    pi: a.pathIndex,
    addr: a.address,
    ...(a.idSuffix !== defaultSuffix && a.idSuffix !== undefined
      ? { s: a.idSuffix }
      : {}),
    ...(a.pub ? { pub: a.pub } : {}),
    ...(a.xpub !== undefined ? { xp: a.xpub } : {}),
    ...(a.xpubSegwit !== undefined ? { xps: a.xpubSegwit } : {}),
    ...(a.relPath !== undefined ? { rp: a.relPath } : {}),
    ...(a.addresses !== undefined && Object.keys(a.addresses).length > 0
      ? { am: a.addresses }
      : {}),
    ...(a.networks !== undefined && a.networks.length > 0
      ? { nets: [...a.networks].toSorted() }
      : {}),
    ...(a.createAtNetwork !== undefined ? { cn: a.createAtNetwork } : {}),
  };
  return { accountKey, entry };
}

export function walletAccountsV4EntryToSnapshot(
  wallet: IWalletAccountsV4Wallet,
  entry: IWalletAccountsV4LiveEntry,
): ICloudPublicAccountSnapshot {
  if (!isPublicAccountSnapshotImpl(entry.i)) {
    throw new OneKeyLocalError(
      `Unsupported v4 account impl: ${String(entry.i)}`,
    );
  }
  const chain = PUBLIC_ACCOUNT_CHAIN_POLICIES[entry.i];
  const expectedPath = accountUtils.buildPathFromTemplate({
    template: entry.tpl,
    index: entry.pi,
  });
  const accountScope =
    (chain.type === 'utxo' && entry.i !== 'dynex') ||
    (['lightning', 'tlightning'].includes(entry.i) &&
      wallet.kind === 'hardware');
  const path = accountScope
    ? expectedPath.replace(/\/0\/0$/, '')
    : expectedPath;
  const idSuffix = entry.s !== undefined ? entry.s : chain.templates[entry.tpl];

  const baseAccount = {
    impl: entry.i,
    type: chain.type,
    networkId: entry.nid,
    coinType: chain.coinType,
    path,
    pathIndex: entry.pi,
    template: entry.tpl,
    idSuffix,
    name: entry.n,
    address: entry.addr,
    pub: entry.pub ?? '',
    ...(entry.xp !== undefined ? { xpub: entry.xp } : {}),
    ...(entry.xps !== undefined ? { xpubSegwit: entry.xps } : {}),
    ...(entry.rp !== undefined ? { relPath: entry.rp } : {}),
    ...(entry.am !== undefined ? { addresses: entry.am } : {}),
    ...(entry.nets !== undefined ? { networks: entry.nets } : {}),
    ...(entry.cn !== undefined ? { createAtNetwork: entry.cn } : {}),
  };

  if (wallet.kind === 'qr') {
    return normalizePublicAccountSnapshot({
      schema: 'onekey-public-account',
      version: 3,
      capabilities: ['account-copy-v3'],
      wallet,
      account: baseAccount,
    });
  }

  if (['btc', 'evm', 'sol'].includes(entry.i)) {
    try {
      return normalizePublicAccountSnapshot({
        schema: 'onekey-public-account',
        version: 1,
        capabilities: ['account-copy-v1'],
        wallet,
        account: baseAccount,
      });
    } catch {
      // Fall through to v2 for test/custom networks or non-v1 templates.
    }
  }

  return normalizePublicAccountSnapshot({
    schema: 'onekey-public-account',
    version: 2,
    capabilities: ['account-copy-v2'],
    wallet,
    account: baseAccount,
  });
}

export function isWalletAccountsV4ShellSnapshot(
  value: unknown,
): value is ICloudPublicAccountSnapshotV4Shell {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    v.schema === 'onekey-public-account' &&
    v.version === 4 &&
    Array.isArray(v.capabilities) &&
    v.capabilities.length === 1 &&
    v.capabilities[0] === WALLET_ACCOUNTS_V4_CAPABILITY &&
    typeof v.z === 'string' &&
    v.z.length > 0 &&
    v.z.length <= WALLET_ACCOUNTS_V4_MAX_COMPRESSED_B64_CHARS
  );
}

export function isWalletAccountsV4Payload(
  payload: unknown,
): payload is ICloudSyncPayloadAccount & {
  publicAccountSnapshot: ICloudPublicAccountSnapshotV4Shell;
} {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    return false;
  const p = payload as Record<string, unknown>;
  return (
    typeof p.accountId === 'string' &&
    p.accountId.startsWith(WALLET_ACCOUNTS_V4_ACCOUNT_ID_PREFIX) &&
    isWalletAccountsV4ShellSnapshot(p.publicAccountSnapshot)
  );
}

export function isWalletAccountsV4EntryTimeFuturePoisoned(
  entryTime: number,
  now?: number,
): boolean {
  if (typeof now === 'number') {
    return entryTime > now + CLOUD_SYNC_DATA_TIME_FUTURE_TOLERANCE_MS;
  }
  return systemTimeUtils.isCloudSyncDataTimeFuturePoisoned({
    dataTime: entryTime,
    tolerance: CLOUD_SYNC_DATA_TIME_FUTURE_TOLERANCE_MS,
  });
}

export function nextWalletAccountsV4EntryTime(
  mutationTime: number,
  prevTime?: number,
  now?: number,
): number {
  const safeMutationTime =
    typeof mutationTime === 'number' &&
    Number.isSafeInteger(mutationTime) &&
    mutationTime >= 0 &&
    !isWalletAccountsV4EntryTimeFuturePoisoned(mutationTime, now)
      ? mutationTime
      : Math.max(1, Math.floor(now ?? Date.now()));
  if (
    typeof prevTime !== 'number' ||
    !Number.isSafeInteger(prevTime) ||
    prevTime < 0 ||
    prevTime >= Number.MAX_SAFE_INTEGER ||
    isWalletAccountsV4EntryTimeFuturePoisoned(prevTime, now)
  ) {
    return safeMutationTime;
  }
  return Math.max(safeMutationTime, prevTime + 1);
}

function compareWalletAccountsV4EntryTimes(
  localTime: number,
  remoteTime: number,
  now?: number,
): number {
  const localPoisoned = isWalletAccountsV4EntryTimeFuturePoisoned(
    localTime,
    now,
  );
  const remotePoisoned = isWalletAccountsV4EntryTimeFuturePoisoned(
    remoteTime,
    now,
  );
  if (localPoisoned && !remotePoisoned) return -1;
  if (!localPoisoned && remotePoisoned) return 1;
  if (localTime > remoteTime) return 1;
  if (remoteTime > localTime) return -1;
  return 0;
}

const INFLATE_CHUNK_BYTES = 16 * 1024;

function inflateWithByteLimit(
  compressed: Uint8Array,
  maxBytes: number,
): Uint8Array {
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let overflowed = false;
  let streamError: unknown;
  const inflater = new Inflate((chunk) => {
    if (overflowed) return;
    totalBytes += chunk.byteLength;
    if (totalBytes > maxBytes) {
      overflowed = true;
      return;
    }
    chunks.push(chunk);
  });
  try {
    for (
      let offset = 0;
      offset < compressed.byteLength;
      offset += INFLATE_CHUNK_BYTES
    ) {
      if (overflowed) break;
      const end = Math.min(offset + INFLATE_CHUNK_BYTES, compressed.byteLength);
      inflater.push(
        compressed.subarray(offset, end),
        end >= compressed.byteLength,
      );
    }
    if (compressed.byteLength === 0) {
      inflater.push(compressed, true);
    }
  } catch (error) {
    streamError = error;
  }
  if (overflowed) {
    throw new OneKeyLocalError(
      'wallet-accounts-v4 inflated payload exceeds limit',
    );
  }
  if (streamError) {
    throw streamError;
  }
  const output = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const chunk of chunks) {
    output.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return output;
}

export function encodeWalletAccountsV4Bundle(
  bundle: IWalletAccountsV4Bundle,
): string {
  if (Object.keys(bundle.a).length > WALLET_ACCOUNTS_V4_MAX_ENTRIES) {
    throw new OneKeyLocalError('wallet-accounts-v4 entry count exceeds limit');
  }
  if (
    bundle.ia &&
    Object.keys(bundle.ia).length > WALLET_ACCOUNTS_V4_MAX_ENTRIES
  ) {
    throw new OneKeyLocalError(
      'wallet-accounts-v4 indexed entry count exceeds limit',
    );
  }
  const json = stringUtils.stableStringify(bundle);
  const rawBytes = Buffer.from(json, 'utf8');
  if (rawBytes.byteLength > WALLET_ACCOUNTS_V4_MAX_INFLATED_BYTES) {
    throw new OneKeyLocalError(
      'wallet-accounts-v4 inflated payload exceeds limit',
    );
  }
  const compressed = deflateSync(rawBytes, { level: 6 });
  const encoded = Buffer.from(compressed).toString('base64');
  if (encoded.length > WALLET_ACCOUNTS_V4_MAX_WRITE_COMPRESSED_B64_CHARS) {
    throw new OneKeyLocalError(
      'wallet-accounts-v4 compressed payload exceeds limit',
    );
  }
  return encoded;
}

export function decodeWalletAccountsV4Bundle(
  compressedB64: string,
): IWalletAccountsV4Bundle {
  if (
    typeof compressedB64 !== 'string' ||
    !compressedB64 ||
    compressedB64.length > WALLET_ACCOUNTS_V4_MAX_COMPRESSED_B64_CHARS
  ) {
    throw new OneKeyLocalError('Invalid wallet-accounts-v4 compressed payload');
  }
  const compressed = Buffer.from(compressedB64, 'base64');
  const inflated = inflateWithByteLimit(
    compressed,
    WALLET_ACCOUNTS_V4_MAX_INFLATED_BYTES,
  );
  const parsed = JSON.parse(Buffer.from(inflated).toString('utf8')) as Record<
    string,
    unknown
  >;
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    parsed.v !== 4 ||
    !parsed.w ||
    typeof parsed.w !== 'object' ||
    Array.isArray(parsed.w) ||
    !parsed.a ||
    typeof parsed.a !== 'object' ||
    Array.isArray(parsed.a)
  ) {
    throw new OneKeyLocalError('Invalid wallet-accounts-v4 bundle structure');
  }

  const w = parsed.w as Record<string, unknown>;
  if (
    (w.kind !== 'hd' && w.kind !== 'hardware' && w.kind !== 'qr') ||
    typeof w.xfp !== 'string' ||
    typeof w.hidden !== 'boolean'
  ) {
    throw new OneKeyLocalError('Invalid wallet-accounts-v4 wallet descriptor');
  }
  const normalizedWallet: IWalletAccountsV4Wallet = {
    kind: w.kind,
    xfp: normalizeFullWalletXfp(w.xfp),
    hidden: w.hidden,
  };

  const rawAccounts = parsed.a as Record<string, unknown>;
  const entries = Object.entries(rawAccounts);
  if (entries.length > WALLET_ACCOUNTS_V4_MAX_ENTRIES) {
    throw new OneKeyLocalError('wallet-accounts-v4 entry count exceeds limit');
  }

  const normalizedAccounts: Record<string, IWalletAccountsV4Entry> = {};
  for (const [accountKey, rawEntry] of entries) {
    if (
      rawEntry &&
      typeof rawEntry === 'object' &&
      !Array.isArray(rawEntry) &&
      parseWalletAccountsV4AccountKey(accountKey)
    ) {
      const e = rawEntry as Record<string, unknown>;
      const t = e.t;
      if (typeof t === 'number' && Number.isSafeInteger(t) && t >= 0) {
        if (e.d === 1) {
          normalizedAccounts[accountKey] = { t, d: 1 };
        } else if (
          typeof e.i === 'string' &&
          isPublicAccountSnapshotImpl(e.i) &&
          typeof e.n === 'string' &&
          typeof e.nid === 'string' &&
          typeof e.tpl === 'string' &&
          typeof e.pi === 'number' &&
          Number.isSafeInteger(e.pi) &&
          typeof e.addr === 'string'
        ) {
          const live: IWalletAccountsV4LiveEntry = {
            t,
            i: e.i,
            n: e.n,
            nid: e.nid,
            tpl: e.tpl,
            pi: e.pi,
            addr: e.addr,
            ...(typeof e.s === 'string' ? { s: e.s } : {}),
            ...(typeof e.pub === 'string' && e.pub ? { pub: e.pub } : {}),
            ...(typeof e.xp === 'string' ? { xp: e.xp } : {}),
            ...(typeof e.xps === 'string' ? { xps: e.xps } : {}),
            ...(typeof e.rp === 'string' ? { rp: e.rp } : {}),
            ...(e.am && typeof e.am === 'object' && !Array.isArray(e.am)
              ? { am: e.am as Record<string, string> }
              : {}),
            ...(Array.isArray(e.nets) ? { nets: e.nets as string[] } : {}),
            ...(typeof e.cn === 'string' ? { cn: e.cn } : {}),
          };
          normalizedAccounts[accountKey] = live;
        }
      }
    }
  }

  let normalizedIndexed:
    | Record<string, IWalletAccountsV4IndexedEntry>
    | undefined;
  if (parsed.ia && typeof parsed.ia === 'object' && !Array.isArray(parsed.ia)) {
    const rawIa = parsed.ia as Record<string, unknown>;
    const iaEntries = Object.entries(rawIa);
    if (iaEntries.length <= WALLET_ACCOUNTS_V4_MAX_ENTRIES) {
      const iaMap: Record<string, IWalletAccountsV4IndexedEntry> = {};
      for (const [idxStr, rawEntry] of iaEntries) {
        if (
          /^\d+$/.test(idxStr) &&
          rawEntry &&
          typeof rawEntry === 'object' &&
          !Array.isArray(rawEntry)
        ) {
          const e = rawEntry as Record<string, unknown>;
          const t = e.t;
          if (typeof t === 'number' && Number.isSafeInteger(t) && t >= 0) {
            if (e.d === 1) {
              iaMap[idxStr] = { t, d: 1 };
            } else if (typeof e.n === 'string' && e.n.length <= 256) {
              iaMap[idxStr] = { t, n: e.n };
            }
          }
        }
      }
      if (Object.keys(iaMap).length > 0) {
        normalizedIndexed = iaMap;
      }
    }
  }

  return {
    v: 4,
    w: normalizedWallet,
    a: normalizedAccounts,
    ...(normalizedIndexed ? { ia: normalizedIndexed } : {}),
  };
}

export function buildWalletAccountsV4Record(bundle: IWalletAccountsV4Bundle): {
  keyInfo: IWalletAccountsV4KeyInfo;
  rawDataJson: {
    dataType: EPrimeCloudSyncDataType.Account;
    rawKey: string;
    payload: ICloudSyncPayloadAccount;
  };
} {
  const walletMatchKey = getPublicAccountWalletMatchKey(bundle.w);
  const keyInfo = buildWalletAccountsV4KeyInfo(walletMatchKey);
  const z = encodeWalletAccountsV4Bundle(bundle);
  const shell: ICloudPublicAccountSnapshotV4Shell = {
    schema: 'onekey-public-account',
    version: 4,
    capabilities: [WALLET_ACCOUNTS_V4_CAPABILITY],
    z,
  };
  return {
    keyInfo,
    rawDataJson: {
      dataType: EPrimeCloudSyncDataType.Account,
      rawKey: keyInfo.rawKey,
      payload: {
        name: '',
        accountId: keyInfo.accountId,
        publicAccountSnapshot: shell,
      },
    },
  };
}

export function parseWalletAccountsV4Record(value: unknown): {
  keyInfo: IWalletAccountsV4KeyInfo;
  bundle: IWalletAccountsV4Bundle;
} {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new OneKeyLocalError('Invalid wallet-accounts-v4 record');
  }
  const record = value as Record<string, unknown>;
  if (
    record.dataType !== EPrimeCloudSyncDataType.Account ||
    typeof record.rawKey !== 'string' ||
    !isWalletAccountsV4Payload(record.payload)
  ) {
    throw new OneKeyLocalError('Invalid wallet-accounts-v4 record envelope');
  }
  const bundle = decodeWalletAccountsV4Bundle(
    record.payload.publicAccountSnapshot.z,
  );
  const walletMatchKey = getPublicAccountWalletMatchKey(bundle.w);
  const keyInfo = buildWalletAccountsV4KeyInfo(walletMatchKey);
  if (
    record.rawKey !== keyInfo.rawKey ||
    record.payload.accountId !== keyInfo.accountId
  ) {
    throw new OneKeyLocalError('wallet-accounts-v4 key mismatch');
  }
  return { keyInfo, bundle };
}

/**
 * Deterministic CRDT LWW-Element-Set merge by per-account `t` (updatedAt).
 * On exact timestamp tie: tombstone wins over live entry; between two live entries,
 * lexicographically larger canonical serialization wins to guarantee convergence
 * regardless of merge order (commutativity, associativity, idempotence).
 */
export function mergeWalletAccountsV4Bundles(
  local: IWalletAccountsV4Bundle,
  remote: IWalletAccountsV4Bundle,
  now?: number,
): {
  merged: IWalletAccountsV4Bundle;
  changedFromLocal: boolean;
  changedFromRemote: boolean;
} {
  if (
    getPublicAccountWalletMatchKey(local.w) !==
    getPublicAccountWalletMatchKey(remote.w)
  ) {
    throw new OneKeyLocalError(
      'Cannot merge wallet-accounts-v4 bundles for different wallets',
    );
  }
  const allKeys = new Set([...Object.keys(local.a), ...Object.keys(remote.a)]);
  const mergedAccounts: Record<string, IWalletAccountsV4Entry> = {};
  let changedFromLocal = false;
  let changedFromRemote = false;

  for (const key of Array.from(allKeys).toSorted()) {
    const l = local.a[key];
    const r = remote.a[key];
    if (l && !r) {
      mergedAccounts[key] = l;
      changedFromRemote = true;
    } else if (!l && r) {
      mergedAccounts[key] = r;
      changedFromLocal = true;
    } else if (l && r) {
      const timeOrder = compareWalletAccountsV4EntryTimes(l.t, r.t, now);
      if (timeOrder > 0) {
        mergedAccounts[key] = l;
        changedFromRemote = true;
      } else if (timeOrder < 0) {
        mergedAccounts[key] = r;
        changedFromLocal = true;
      } else {
        // Equal timestamp tie-breaker: tombstone beats live; otherwise stableStringify order.
        const lJson = stringUtils.stableStringify(l);
        const rJson = stringUtils.stableStringify(r);
        if (lJson === rJson) {
          mergedAccounts[key] = l;
        } else if (
          isWalletAccountsV4Tombstone(l) &&
          !isWalletAccountsV4Tombstone(r)
        ) {
          mergedAccounts[key] = l;
          changedFromRemote = true;
        } else if (
          !isWalletAccountsV4Tombstone(l) &&
          isWalletAccountsV4Tombstone(r)
        ) {
          mergedAccounts[key] = r;
          changedFromLocal = true;
        } else if (lJson > rJson) {
          mergedAccounts[key] = l;
          changedFromRemote = true;
        } else {
          mergedAccounts[key] = r;
          changedFromLocal = true;
        }
      }
    }
  }

  const localIa = local.ia ?? {};
  const remoteIa = remote.ia ?? {};
  const allIaKeys = new Set([
    ...Object.keys(localIa),
    ...Object.keys(remoteIa),
  ]);
  const mergedIa: Record<string, IWalletAccountsV4IndexedEntry> = {};
  for (const key of Array.from(allIaKeys).toSorted()) {
    const l = localIa[key];
    const r = remoteIa[key];
    if (l && !r) {
      mergedIa[key] = l;
      changedFromRemote = true;
    } else if (!l && r) {
      mergedIa[key] = r;
      changedFromLocal = true;
    } else if (l && r) {
      const timeOrder = compareWalletAccountsV4EntryTimes(l.t, r.t, now);
      if (timeOrder > 0) {
        mergedIa[key] = l;
        changedFromRemote = true;
      } else if (timeOrder < 0) {
        mergedIa[key] = r;
        changedFromLocal = true;
      } else {
        const lJson = stringUtils.stableStringify(l);
        const rJson = stringUtils.stableStringify(r);
        if (lJson === rJson) {
          mergedIa[key] = l;
        } else if (
          isWalletAccountsV4Tombstone(l) &&
          !isWalletAccountsV4Tombstone(r)
        ) {
          mergedIa[key] = l;
          changedFromRemote = true;
        } else if (
          !isWalletAccountsV4Tombstone(l) &&
          isWalletAccountsV4Tombstone(r)
        ) {
          mergedIa[key] = r;
          changedFromLocal = true;
        } else if (lJson > rJson) {
          mergedIa[key] = l;
          changedFromRemote = true;
        } else {
          mergedIa[key] = r;
          changedFromLocal = true;
        }
      }
    }
  }

  return {
    merged: {
      v: 4,
      w: local.w,
      a: mergedAccounts,
      ...(Object.keys(mergedIa).length > 0 ? { ia: mergedIa } : {}),
    },
    changedFromLocal,
    changedFromRemote,
  };
}

export type IParsedAccountSnapshotOrV4Record =
  | {
      kind: 'v4';
      rawKey: string;
      key: string;
      accountId: string;
      bundle: IWalletAccountsV4Bundle;
      keyInfo: IWalletAccountsV4KeyInfo;
    }
  | {
      kind: 'snapshot';
      rawKey: string;
      payload: ReturnType<
        typeof normalizePublicAccountSnapshotRecord
      >['payload'];
      snapshot: ICloudPublicAccountSnapshot;
    };

/**
 * Unified Account snapshot / wallet-accounts-v4 parser shared across scene
 * replay, offline rawData encryption fill, mode-switch re-encryption, and
 * hardware space key-rotation handoff verification.
 */
export function parseAccountSnapshotOrV4Record(
  rawDataJson: unknown,
): IParsedAccountSnapshotOrV4Record {
  const rec = rawDataJson as { payload?: unknown } | undefined;
  if (isWalletAccountsV4Payload(rec?.payload)) {
    const { bundle, keyInfo } = parseWalletAccountsV4Record(rawDataJson);
    return {
      kind: 'v4',
      rawKey: keyInfo.rawKey,
      key: keyInfo.key,
      accountId: keyInfo.accountId,
      bundle,
      keyInfo,
    };
  }
  const parsed = normalizePublicAccountSnapshotRecord(rawDataJson);
  return {
    kind: 'snapshot',
    rawKey: parsed.rawKey,
    payload: parsed.payload,
    snapshot: parsed.snapshot,
  };
}

export function isWalletAccountsV4SyncItem(
  item: Pick<IDBCloudSyncItem, 'dataType' | 'isDeleted' | 'rawKey'> | undefined,
): boolean {
  return Boolean(
    item &&
    item.dataType === EPrimeCloudSyncDataType.Account &&
    !item.isDeleted &&
    item.rawKey?.startsWith(WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX),
  );
}

export async function readWalletAccountsV4BundleFromItem({
  item,
  syncCredential,
  decryptSyncItem,
}: {
  item: IDBCloudSyncItem;
  syncCredential: ICloudSyncCredential | undefined;
  decryptSyncItem: (params: {
    item: IDBCloudSyncItem;
    syncCredential: ICloudSyncCredential;
  }) => Promise<{ rawDataJson?: ICloudSyncRawDataJson }>;
}): Promise<{
  bundle: IWalletAccountsV4Bundle;
  keyInfo: IWalletAccountsV4KeyInfo;
} | null> {
  try {
    let raw: unknown;
    if (item.rawData && !item.data) {
      raw = JSON.parse(item.rawData);
    } else if (item.data && syncCredential) {
      raw = (
        await decryptSyncItem({
          item: { ...item, rawData: '', rawDataJson: undefined },
          syncCredential,
        })
      ).rawDataJson;
    }
    if (!raw) return null;
    return parseWalletAccountsV4Record(raw);
  } catch {
    return null;
  }
}

export type IMergeWalletAccountsV4Result =
  | { status: 'merged'; item: IDBCloudSyncItem }
  | { status: 'unchanged' }
  | { status: 'failed'; reason: string; error?: unknown };

export async function mergeTwoWalletAccountsV4Items({
  localItem,
  remoteItem,
  syncCredential,
  decryptSyncItem,
  buildSyncItemFromRawDataJson,
  requireChange,
  mergedDataTime,
}: {
  localItem: IDBCloudSyncItem;
  remoteItem: IDBCloudSyncItem;
  syncCredential: ICloudSyncCredential;
  decryptSyncItem: (params: {
    item: IDBCloudSyncItem;
    syncCredential: ICloudSyncCredential;
  }) => Promise<{ rawDataJson?: ICloudSyncRawDataJson }>;
  buildSyncItemFromRawDataJson: (params: {
    key: string;
    rawDataJson: ICloudSyncRawDataJson;
    syncCredential: ICloudSyncCredential | undefined;
    dataTime: number | undefined;
  }) => Promise<IDBCloudSyncItem>;
  requireChange: 'fromLocal' | 'fromRemote';
  mergedDataTime: number;
}): Promise<IMergeWalletAccountsV4Result> {
  try {
    const localParsed = await readWalletAccountsV4BundleFromItem({
      item: localItem,
      syncCredential,
      decryptSyncItem,
    });
    const remoteParsed = await readWalletAccountsV4BundleFromItem({
      item: remoteItem,
      syncCredential,
      decryptSyncItem,
    });
    if (
      !localParsed ||
      !remoteParsed ||
      localParsed.keyInfo.key !== remoteParsed.keyInfo.key
    ) {
      return { status: 'failed', reason: 'unreadable_or_key_mismatch' };
    }
    const { merged, changedFromLocal, changedFromRemote } =
      mergeWalletAccountsV4Bundles(localParsed.bundle, remoteParsed.bundle);
    if (requireChange === 'fromLocal' && !changedFromLocal) {
      return { status: 'unchanged' };
    }
    if (requireChange === 'fromRemote' && !changedFromRemote) {
      return { status: 'unchanged' };
    }
    const { keyInfo, rawDataJson } = buildWalletAccountsV4Record(merged);
    const rebuilt = await buildSyncItemFromRawDataJson({
      key: keyInfo.key,
      rawDataJson,
      syncCredential,
      dataTime: mergedDataTime,
    });
    rebuilt.localSceneUpdated = false;
    rebuilt.serverUploaded = false;
    rebuilt.isDeleted = false;
    if (rebuilt.data) rebuilt.rawData = '';
    return { status: 'merged', item: rebuilt };
  } catch (error) {
    return { status: 'failed', reason: 'merge_or_encode_failed', error };
  }
}

/**
 * Coalesce multiple wallet-accounts-v4 sync items targeting the same wallet key
 * within a single batch/transaction using CRDT bundle merging so multi-account
 * creates/deletes and indexed-account updates never overwrite each other.
 */
export async function coalesceWalletAccountsV4Items({
  items,
  syncCredential,
  decryptSyncItem,
  buildSyncItemFromRawDataJson,
}: {
  items: IDBCloudSyncItem[];
  syncCredential: ICloudSyncCredential | undefined;
  decryptSyncItem: (params: {
    item: IDBCloudSyncItem;
    syncCredential: ICloudSyncCredential;
  }) => Promise<{ rawDataJson?: ICloudSyncRawDataJson }>;
  buildSyncItemFromRawDataJson: (params: {
    key: string;
    rawDataJson: ICloudSyncRawDataJson;
    syncCredential: ICloudSyncCredential | undefined;
    dataTime: number | undefined;
  }) => Promise<IDBCloudSyncItem>;
}): Promise<IDBCloudSyncItem[]> {
  if (items.length <= 1) return items;

  const v4IndicesById = new Map<string, number[]>();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (isWalletAccountsV4SyncItem(item)) {
      const list = v4IndicesById.get(item.id);
      if (list) list.push(i);
      else v4IndicesById.set(item.id, [i]);
    }
  }

  let hasDuplicates = false;
  for (const list of v4IndicesById.values()) {
    if (list.length > 1) {
      hasDuplicates = true;
      break;
    }
  }
  if (!hasDuplicates) return items;

  const mergedByFirstIndex = new Map<number, IDBCloudSyncItem>();
  const skipIndices = new Set<number>();

  for (const indices of v4IndicesById.values()) {
    if (indices.length > 1) {
      let mergedBundle: IWalletAccountsV4Bundle | undefined;
      let maxDataTime: number | undefined;
      let allLocalSceneUpdated = true;
      let allServerUploaded = true;
      let matchedKeyInfo: IWalletAccountsV4KeyInfo | undefined;
      let allReadable = true;

      for (const idx of indices) {
        const candidate = items[idx];
        if (typeof candidate.dataTime === 'number') {
          maxDataTime =
            maxDataTime === undefined
              ? candidate.dataTime
              : Math.max(maxDataTime, candidate.dataTime);
        }
        if (!candidate.localSceneUpdated) allLocalSceneUpdated = false;
        if (!candidate.serverUploaded) allServerUploaded = false;

        const parsed = await readWalletAccountsV4BundleFromItem({
          item: candidate,
          syncCredential,
          decryptSyncItem,
        });
        if (!parsed) {
          allReadable = false;
          break;
        }
        matchedKeyInfo = parsed.keyInfo;
        mergedBundle = mergedBundle
          ? mergeWalletAccountsV4Bundles(mergedBundle, parsed.bundle).merged
          : parsed.bundle;
      }

      if (allReadable && mergedBundle && matchedKeyInfo) {
        const { rawDataJson } = buildWalletAccountsV4Record(mergedBundle);
        const rebuilt = await buildSyncItemFromRawDataJson({
          key: matchedKeyInfo.key,
          rawDataJson,
          syncCredential,
          dataTime: maxDataTime,
        });
        rebuilt.localSceneUpdated = allLocalSceneUpdated;
        rebuilt.serverUploaded = allServerUploaded;
        rebuilt.isDeleted = false;
        if (rebuilt.data) {
          rebuilt.rawData = '';
        }
        copyPublicAccountSnapshotWriteGuard(rebuilt, items[indices[0]]);
        mergedByFirstIndex.set(indices[0], rebuilt);
        for (let j = 1; j < indices.length; j += 1) {
          skipIndices.add(indices[j]);
        }
      }
    }
  }

  const result: IDBCloudSyncItem[] = [];
  for (let i = 0; i < items.length; i += 1) {
    if (!skipIndices.has(i)) {
      result.push(mergedByFirstIndex.get(i) ?? items[i]);
    }
  }
  return result;
}
