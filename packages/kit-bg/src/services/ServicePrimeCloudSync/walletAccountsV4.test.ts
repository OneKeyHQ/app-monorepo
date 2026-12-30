import { deflateSync } from 'fflate';

import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import systemTimeUtils from '@onekeyhq/shared/src/utils/systemTimeUtils';
import type { ICloudPublicAccountSnapshot } from '@onekeyhq/shared/types/prime/publicAccountSnapshot';

import {
  PublicAccountSnapshotUnsupportedError,
  normalizePublicAccountSnapshot,
} from './publicAccountSnapshot';
import {
  type IWalletAccountsV4Bundle,
  WALLET_ACCOUNTS_V4_ACCOUNT_ID_PREFIX,
  WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX,
  WALLET_ACCOUNTS_V4_MAX_WRITE_COMPRESSED_B64_CHARS,
  buildWalletAccountsV4AccountKey,
  buildWalletAccountsV4KeyInfo,
  buildWalletAccountsV4Record,
  coalesceWalletAccountsV4Items,
  decodeWalletAccountsV4Bundle,
  encodeWalletAccountsV4Bundle,
  getWalletAccountsV4KeyInfoForWallet,
  isWalletAccountsV4EntryTimeFuturePoisoned,
  isWalletAccountsV4Payload,
  isWalletAccountsV4Tombstone,
  mergeTwoWalletAccountsV4Items,
  mergeWalletAccountsV4Bundles,
  nextWalletAccountsV4EntryTime,
  parseWalletAccountsV4AccountKey,
  parseWalletAccountsV4Record,
  snapshotToWalletAccountsV4Entry,
  walletAccountsV4EntryToSnapshot,
} from './walletAccountsV4';

import type { IDBWallet } from '../../dbs/local/types';

const TEST_XFP = `12345678--${'a'.repeat(111)}`;

function makeEvmSnapshot(
  index: number,
  name = `EVM #${index + 1}`,
  kind: 'hd' | 'hardware' | 'qr' = 'hd',
): ICloudPublicAccountSnapshot {
  const addrHex = index.toString(16).padStart(40, '0');
  const pubHex = `02${index.toString(16).padStart(64, 'a')}`;
  return {
    schema: 'onekey-public-account',
    version: kind === 'qr' ? 3 : 1,
    capabilities: [kind === 'qr' ? 'account-copy-v3' : 'account-copy-v1'],
    wallet: {
      kind,
      xfp: TEST_XFP,
      hidden: false,
    },
    account: {
      impl: 'evm',
      type: 'simple',
      networkId: 'evm--1',
      coinType: '60',
      path: `m/44'/60'/0'/0/${index}`,
      pathIndex: index,
      template: "m/44'/60'/0'/0/$$INDEX$$",
      name,
      address: `0x${addrHex}`,
      pub: pubHex,
    },
  };
}

describe('walletAccountsV4', () => {
  it('derives deterministic wallet-accounts-v4 keys for HD, HW, and QR wallets', () => {
    const hdWallet = {
      id: 'hd-1',
      type: 'hd',
      xfp: TEST_XFP,
      passphraseState: '',
      isMocked: false,
      isTemp: false,
    } as unknown as IDBWallet;
    const hwWallet = {
      id: 'hw-1',
      type: 'hw',
      xfp: TEST_XFP,
      passphraseState: 'pass-1',
      isMocked: false,
      isTemp: false,
    } as unknown as IDBWallet;
    const qrWallet = {
      id: 'qr-1',
      type: 'qr',
      xfp: TEST_XFP,
      passphraseState: '',
      isMocked: false,
      isTemp: false,
    } as unknown as IDBWallet;
    const mockedWallet = {
      ...hdWallet,
      isMocked: true,
    } as unknown as IDBWallet;

    const hdInfo = getWalletAccountsV4KeyInfoForWallet(hdWallet);
    const hwInfo = getWalletAccountsV4KeyInfoForWallet(hwWallet);
    const qrInfo = getWalletAccountsV4KeyInfoForWallet(qrWallet);

    expect(hdInfo).toBeDefined();
    expect(hdInfo?.rawKey).toBe(
      `${WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX}hd__${TEST_XFP}__false`,
    );
    expect(hdInfo?.accountId).toBe(
      `${WALLET_ACCOUNTS_V4_ACCOUNT_ID_PREFIX}hd__${TEST_XFP}__false`,
    );
    expect(hdInfo?.key).toBe(
      buildWalletAccountsV4KeyInfo(`hd__${TEST_XFP}__false`).key,
    );

    expect(hwInfo?.rawKey).toBe(
      `${WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX}hardware__${TEST_XFP}__true`,
    );
    expect(qrInfo?.rawKey).toBe(
      `${WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX}qr__${TEST_XFP}__false`,
    );
    expect(new Set([hdInfo?.key, hwInfo?.key, qrInfo?.key]).size).toBe(3);
    expect(getWalletAccountsV4KeyInfoForWallet(mockedWallet)).toBeUndefined();
  });

  it('round-trips compact entries to canonical snapshots for HD and QR wallets', () => {
    const hdSnap = makeEvmSnapshot(0, 'Primary EVM', 'hd');
    const { accountKey, entry } = snapshotToWalletAccountsV4Entry(
      hdSnap,
      1_700_000_000_000,
    );
    const parsedKey = parseWalletAccountsV4AccountKey(accountKey);
    expect(parsedKey).toEqual({
      impl: 'evm',
      template: "m/44'/60'/0'/0/$$INDEX$$",
      pathIndex: 0,
      idSuffix: undefined,
      networks: undefined,
    });
    const restored = walletAccountsV4EntryToSnapshot(hdSnap.wallet, entry);
    expect(restored).toEqual(hdSnap);

    const qrSnap = makeEvmSnapshot(2, 'QR EVM', 'qr');
    const qrConverted = snapshotToWalletAccountsV4Entry(
      qrSnap,
      1_700_000_000_100,
    );
    const qrRestored = walletAccountsV4EntryToSnapshot(
      qrSnap.wallet,
      qrConverted.entry,
    );
    expect(qrRestored).toEqual(qrSnap);
  });

  it('compresses 100 accounts well below 15 KB and triggers PublicAccountSnapshotUnsupportedError on legacy parsers', () => {
    const bundle: IWalletAccountsV4Bundle = {
      v: 4,
      w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
      a: {},
    };
    for (let i = 0; i < 100; i += 1) {
      const snap = makeEvmSnapshot(i, `Account #${i + 1}`, 'hd');
      const { accountKey, entry } = snapshotToWalletAccountsV4Entry(
        snap,
        1_700_000_000_000 + i,
      );
      bundle.a[accountKey] = entry;
    }

    const encoded = encodeWalletAccountsV4Bundle(bundle);
    // 100 accounts compressed with Deflate + Base64 must stay compact (< 15 KB)
    expect(encoded.length).toBeLessThan(15 * 1024);

    const decoded = decodeWalletAccountsV4Bundle(encoded);
    expect(decoded).toEqual(bundle);

    const { keyInfo, rawDataJson } = buildWalletAccountsV4Record(bundle);
    expect(rawDataJson.dataType).toBe(EPrimeCloudSyncDataType.Account);
    expect(isWalletAccountsV4Payload(rawDataJson.payload)).toBe(true);
    expect(parseWalletAccountsV4Record(rawDataJson)).toEqual({
      keyInfo,
      bundle,
    });

    // Legacy client compatibility: older clients pass payload.publicAccountSnapshot
    // into normalizePublicAccountSnapshot and must receive PublicAccountSnapshotUnsupportedError
    // so they display the native "Update required" banner without errors.
    expect(() =>
      normalizePublicAccountSnapshot(rawDataJson.payload.publicAccountSnapshot),
    ).toThrow(PublicAccountSnapshotUnsupportedError);
  });

  it('merges concurrent multi-device edits and minimal tombstones via CRDT LWW-Element-Set', () => {
    const snap0 = makeEvmSnapshot(0, 'Account 0', 'hd');
    const snap1 = makeEvmSnapshot(1, 'Account 1', 'hd');
    const snap2 = makeEvmSnapshot(2, 'Account 2', 'hd');

    const e0Old = snapshotToWalletAccountsV4Entry(snap0, 1000);
    const e0Renamed = snapshotToWalletAccountsV4Entry(
      makeEvmSnapshot(0, 'Account 0 Renamed', 'hd'),
      2000,
    );
    const e1Live = snapshotToWalletAccountsV4Entry(snap1, 1500);
    const e2RemoteAdded = snapshotToWalletAccountsV4Entry(snap2, 1800);

    const localBundle: IWalletAccountsV4Bundle = {
      v: 4,
      w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
      a: {
        [e0Renamed.accountKey]: e0Renamed.entry, // locally renamed at t=2000
        [e1Live.accountKey]: { t: 2500, d: 1 }, // locally deleted at t=2500 (minimal tombstone)
      },
    };
    const remoteBundle: IWalletAccountsV4Bundle = {
      v: 4,
      w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
      a: {
        [e0Old.accountKey]: e0Old.entry, // stale remote at t=1000
        [e1Live.accountKey]: e1Live.entry, // stale live remote at t=1500
        [e2RemoteAdded.accountKey]: e2RemoteAdded.entry, // added on another device at t=1800
      },
    };

    const forward = mergeWalletAccountsV4Bundles(localBundle, remoteBundle);
    const reverse = mergeWalletAccountsV4Bundles(remoteBundle, localBundle);

    // Commutativity: merge(A, B) === merge(B, A)
    expect(forward.merged).toEqual(reverse.merged);
    expect(forward.changedFromLocal).toBe(true);
    expect(forward.changedFromRemote).toBe(true);

    // Account 0 keeps newer rename (t=2000)
    const merged0 = forward.merged.a[e0Old.accountKey];
    expect(isWalletAccountsV4Tombstone(merged0)).toBe(false);
    if (!isWalletAccountsV4Tombstone(merged0)) {
      expect(merged0.n).toBe('Account 0 Renamed');
    }

    // Account 1 keeps minimal tombstone (t=2500) with zero business payload
    const merged1 = forward.merged.a[e1Live.accountKey];
    expect(merged1).toEqual({ t: 2500, d: 1 });

    // Account 2 added on remote device is preserved
    const merged2 = forward.merged.a[e2RemoteAdded.accountKey];
    expect(merged2).toEqual(e2RemoteAdded.entry);

    // Equal timestamp tie-breaker: tombstone beats live deterministically
    const tieKey = buildWalletAccountsV4AccountKey({
      impl: 'evm',
      template: "m/44'/60'/0'/0/$$INDEX$$",
      pathIndex: 5,
    });
    const tieLive = snapshotToWalletAccountsV4Entry(
      makeEvmSnapshot(5, 'Tie', 'hd'),
      3000,
    );
    const tieA: IWalletAccountsV4Bundle = {
      v: 4,
      w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
      a: { [tieKey]: tieLive.entry },
    };
    const tieB: IWalletAccountsV4Bundle = {
      v: 4,
      w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
      a: { [tieKey]: { t: 3000, d: 1 } },
    };
    expect(mergeWalletAccountsV4Bundles(tieA, tieB).merged.a[tieKey]).toEqual({
      t: 3000,
      d: 1,
    });
    expect(mergeWalletAccountsV4Bundles(tieB, tieA).merged.a[tieKey]).toEqual({
      t: 3000,
      d: 1,
    });
  });

  it('bundles and CRDT-merges IndexedAccount create/rename/delete entries inside wallet-accounts-v4', () => {
    const localBundle: IWalletAccountsV4Bundle = {
      v: 4,
      w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
      a: {},
      ia: {
        '0': { t: 2000, n: 'Local Vault #1' },
        '1': { t: 2500, d: 1 },
      },
    };
    const remoteBundle: IWalletAccountsV4Bundle = {
      v: 4,
      w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
      a: {},
      ia: {
        '0': { t: 1000, n: 'Old Name' },
        '1': { t: 1500, n: 'Deleted Index' },
        '2': { t: 1800, n: 'Remote Index #3' },
      },
    };

    const { merged } = mergeWalletAccountsV4Bundles(localBundle, remoteBundle);
    const reverse = mergeWalletAccountsV4Bundles(remoteBundle, localBundle);
    expect(merged).toEqual(reverse.merged);
    expect(merged.ia).toEqual({
      '0': { t: 2000, n: 'Local Vault #1' },
      '1': { t: 2500, d: 1 },
      '2': { t: 1800, n: 'Remote Index #3' },
    });

    const encoded = encodeWalletAccountsV4Bundle(merged);
    expect(decodeWalletAccountsV4Bundle(encoded)).toEqual(merged);
  });

  it('rejects oversized inflated payloads during streaming decompression and enforces writer entry limits', () => {
    // Highly compressible >2 MiB zeros payload should be rejected without OOM.
    const bomb = Buffer.from(
      deflateSync(new Uint8Array(2 * 1024 * 1024 + 4096)),
    ).toString('base64');
    expect(() => decodeWalletAccountsV4Bundle(bomb)).toThrow(/exceeds limit/i);

    const oversizedAccounts: Record<string, { t: number; d: 1 }> = {};
    for (let i = 0; i < 2001; i += 1) {
      oversizedAccounts[`evm:0:m/44'/60'/0'/0/${i}:`] = { t: 1000 + i, d: 1 };
    }
    expect(() =>
      encodeWalletAccountsV4Bundle({
        v: 4,
        w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
        a: oversizedAccounts,
      }),
    ).toThrow(/entry count exceeds limit/i);
  });

  it('recovers from future-poisoned per-entry timestamps and guards MAX_SAFE_INTEGER', () => {
    const now = Date.now();
    const farFuture = now + 365 * 24 * 60 * 60 * 1000;
    expect(isWalletAccountsV4EntryTimeFuturePoisoned(farFuture, now)).toBe(
      true,
    );
    expect(nextWalletAccountsV4EntryTime(now, farFuture, now)).toBe(now);
    expect(
      nextWalletAccountsV4EntryTime(now, Number.MAX_SAFE_INTEGER, now),
    ).toBe(now);

    const key = "evm:0:m/44'/60'/0'/0/0:";
    const poisoned: IWalletAccountsV4Bundle = {
      v: 4,
      w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
      a: { [key]: { t: farFuture, d: 1 } },
      ia: { '0': { t: farFuture, n: 'Poisoned' } },
    };
    const valid: IWalletAccountsV4Bundle = {
      v: 4,
      w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
      a: {
        [key]: {
          t: now - 1000,
          i: 'evm',
          n: 'Recovered',
          nid: 'evm--1',
          tpl: "m/44'/60'/0'/0/$$INDEX$$",
          pi: 0,
          addr: '0x1111111111111111111111111111111111111111',
        },
      },
      ia: { '0': { t: now - 1000, n: 'Recovered Index' } },
    };
    const { merged } = mergeWalletAccountsV4Bundles(poisoned, valid, now);
    expect(isWalletAccountsV4Tombstone(merged.a[key])).toBe(false);
    expect(merged.ia?.['0']).toEqual({ t: now - 1000, n: 'Recovered Index' });
  });

  it('respects corrected systemTimeUtils clock on slow-clock devices during merge', () => {
    const rawNow = Date.now();
    // Simulate a device clock 30 minutes behind real/server time.
    const validServerDeletionTime = rawNow + 30 * 60 * 1000;
    const spy = jest
      .spyOn(systemTimeUtils, 'isCloudSyncDataTimeFuturePoisoned')
      .mockReturnValue(false);
    try {
      expect(
        isWalletAccountsV4EntryTimeFuturePoisoned(validServerDeletionTime),
      ).toBe(false);
      const key = "evm:0:m/44'/60'/0'/0/0:";
      const local: IWalletAccountsV4Bundle = {
        v: 4,
        w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
        a: {
          [key]: {
            t: rawNow,
            i: 'evm',
            n: 'Old Live',
            nid: 'evm--1',
            tpl: "m/44'/60'/0'/0/$$INDEX$$",
            pi: 0,
            addr: '0x1111111111111111111111111111111111111111',
          },
        },
      };
      const remote: IWalletAccountsV4Bundle = {
        v: 4,
        w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
        a: { [key]: { t: validServerDeletionTime, d: 1 } },
      };
      const { merged } = mergeWalletAccountsV4Bundles(local, remote);
      expect(isWalletAccountsV4Tombstone(merged.a[key])).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps unreadable duplicate v4 items intact instead of dropping them during coalesce', async () => {
    const keyInfo = buildWalletAccountsV4KeyInfo(`hd:${TEST_XFP}:0`);
    const readable = {
      id: keyInfo.key,
      rawKey: keyInfo.rawKey,
      dataType: EPrimeCloudSyncDataType.Account,
      rawData: JSON.stringify(
        buildWalletAccountsV4Record({
          v: 4,
          w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
          a: {},
        }).rawDataJson,
      ),
      data: '',
      dataTime: 100,
      isDeleted: false,
      pwdHash: 'pwd',
      localSceneUpdated: true,
      serverUploaded: false,
    };
    const unreadable = {
      ...readable,
      rawData: '',
      data: 'encrypted-hex-blob',
      dataTime: 200,
    };
    const result = await coalesceWalletAccountsV4Items({
      items: [readable, unreadable],
      syncCredential: undefined,
      decryptSyncItem: jest.fn(),
      buildSyncItemFromRawDataJson: jest.fn(),
    });
    expect(result).toHaveLength(2);
    expect(
      WALLET_ACCOUNTS_V4_MAX_WRITE_COMPRESSED_B64_CHARS,
    ).toBeLessThanOrEqual(128 * 1024);
  });

  it('distinguishes failed, unchanged, and merged states in mergeTwoWalletAccountsV4Items', async () => {
    const keyInfo = buildWalletAccountsV4KeyInfo(`hd:${TEST_XFP}:0`);
    const makeItem = (
      bundle: IWalletAccountsV4Bundle,
      dataTime: number,
    ): any => ({
      id: keyInfo.key,
      rawKey: keyInfo.rawKey,
      dataType: EPrimeCloudSyncDataType.Account,
      rawData: JSON.stringify(buildWalletAccountsV4Record(bundle).rawDataJson),
      data: '',
      dataTime,
      isDeleted: false,
      pwdHash: 'pwd',
      localSceneUpdated: true,
      serverUploaded: false,
    });
    const baseBundle: IWalletAccountsV4Bundle = {
      v: 4,
      w: { kind: 'hd', xfp: TEST_XFP, hidden: false },
      a: {},
    };
    const readable = makeItem(baseBundle, 100);
    const unreadable = {
      ...readable,
      rawData: '',
      data: 'unreadable-cipher',
    };
    const failed = await mergeTwoWalletAccountsV4Items({
      localItem: readable,
      remoteItem: unreadable,
      syncCredential: {} as any,
      decryptSyncItem: jest.fn().mockRejectedValue(new Error('decrypt failed')),
      buildSyncItemFromRawDataJson: jest.fn(),
      requireChange: 'fromLocal',
      mergedDataTime: 200,
    });
    expect(failed.status).toBe('failed');

    const unchanged = await mergeTwoWalletAccountsV4Items({
      localItem: readable,
      remoteItem: readable,
      syncCredential: {} as any,
      decryptSyncItem: jest.fn(),
      buildSyncItemFromRawDataJson: jest.fn(),
      requireChange: 'fromLocal',
      mergedDataTime: 200,
    });
    expect(unchanged).toEqual({ status: 'unchanged' });
  });
});
