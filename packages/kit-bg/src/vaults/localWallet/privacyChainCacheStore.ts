import { Mutex } from 'async-mutex';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

// The last scanned private balance per account and chain tip per network, so a
// cold start or busy scanner shows it (as not current) instead of a blank.
// ServicePrivacyChain owns the balance lifecycle; pausing keeps it.

// How long a balance shown on a page waits for the scanner before the saved
// value is shown instead.
export const LOCAL_WALLET_DISPLAY_WAIT_MS = 1000;

// Every other read a page makes of a privacy chain's runtime goes through here. A runtime that is
// starting, registering an account or running a scan turn answers late, and a page never waits on
// it longer than the display wait: it gets the last answer, or nothing (shown as unknown, never 0).
// `remember: false` keeps no answer, for reads the scheduler publishes anyway (progress). Keys start
// `${networkId}:`, so a network's data going can forget them.
type IDisplayRead = { value?: unknown; pending?: Promise<unknown> };
const displayReads = new Map<string, IDisplayRead>();

export async function readLocalWalletForDisplay<T>({
  key,
  read,
  remember = true,
}: {
  key: string;
  read: () => Promise<T>;
  remember?: boolean;
}): Promise<T | undefined> {
  let entry = displayReads.get(key);
  if (!entry) {
    entry = {};
    displayReads.set(key, entry);
  }
  const current = entry;
  if (!current.pending) {
    const running: Promise<unknown> = read()
      .then((value) => {
        // A forget while it ran made this answer describe gone data.
        if (remember && displayReads.get(key) === current) {
          current.value = value;
        }
        return value;
      })
      .catch(() => current.value)
      .finally(() => {
        if (current.pending === running) current.pending = undefined;
      });
    current.pending = running;
  }
  const answered = await Promise.race([
    current.pending.then((value) => ({ value })),
    timerUtils.wait(LOCAL_WALLET_DISPLAY_WAIT_MS).then(() => undefined),
  ]);
  return (answered ? answered.value : current.value) as T | undefined;
}

// What reads remembered about a network whose data is now gone or rewound.
export function forgetLocalWalletDisplayReads({
  networkId,
}: {
  networkId: string;
}): void {
  for (const key of displayReads.keys()) {
    if (key.startsWith(`${networkId}:`)) displayReads.delete(key);
  }
}

export type ILocalWalletBalanceRead<T> = {
  value: T;
  // Saved earlier, not read from the scanner just now.
  stale: boolean;
};

type IDisplayBalanceRead = {
  networkId: string;
  accountId: string;
  epoch: string | undefined;
  pending?: Promise<string | null>;
  landed?: { serialized: string | null; at: number };
  needsNotification: boolean;
};
const displayBalanceReads = new WeakMap<
  IBackgroundApi,
  Map<string, IDisplayBalanceRead>
>();
const DISPLAY_BALANCE_HANDOFF_MS = 5000;

// The account's epoch now (see privacyChainState). A value is saved only
// under the epoch read before it was fetched, and read back only under the
// current one.
export async function readLocalWalletCacheEpoch({
  backgroundApi,
  accountId,
}: {
  backgroundApi: IBackgroundApi;
  accountId: string;
}): Promise<string | undefined> {
  return backgroundApi.simpleDb.privacyChainState.getAccountEpoch({
    accountId,
  });
}

export async function isLocalWalletCacheEpochCurrent({
  backgroundApi,
  accountId,
  epoch,
}: {
  backgroundApi: IBackgroundApi;
  accountId: string;
  epoch: string | undefined;
}): Promise<boolean> {
  return (
    (await readLocalWalletCacheEpoch({ backgroundApi, accountId })) === epoch
  );
}

// Best-effort: a stale entry left behind is still ignored by the next read.
function removeStale({
  backgroundApi,
  kind,
  accountId,
  epoch,
}: {
  backgroundApi: IBackgroundApi;
  kind: 'lastBalances' | 'lastPublicBalances';
  accountId: string;
  epoch: string | undefined;
}) {
  void backgroundApi.simpleDb.privacyChainCache
    .removeStaleBalance({ kind, accountId, epoch })
    .catch(() => undefined);
}

async function readSaved({
  backgroundApi,
  networkId,
  accountId,
  epoch,
}: {
  backgroundApi: IBackgroundApi;
  networkId: string;
  accountId: string;
  epoch: string | undefined;
}): Promise<string | undefined> {
  const record = await backgroundApi.simpleDb.privacyChainCache.getLastBalance({
    accountId,
  });
  if (record?.networkId !== networkId) return undefined;
  // Written for scanned data that has since been destroyed.
  if (record.epoch !== epoch) {
    removeStale({
      backgroundApi,
      kind: 'lastBalances',
      accountId,
      epoch: record.epoch,
    });
    return undefined;
  }
  return record.value;
}

async function save({
  backgroundApi,
  networkId,
  accountId,
  epoch,
  serialized,
  shouldSave,
}: {
  backgroundApi: IBackgroundApi;
  networkId: string;
  accountId: string;
  epoch: string | undefined;
  serialized: string;
  shouldSave?: () => boolean;
}): Promise<boolean> {
  if (
    (await readSaved({ backgroundApi, networkId, accountId, epoch })) ===
    serialized
  ) {
    return false;
  }
  return backgroundApi.simpleDb.privacyChainCache.setLastBalance({
    accountId,
    record: { networkId, epoch, value: serialized, savedAt: Date.now() },
    isCurrent: async () =>
      (await isLocalWalletCacheEpochCurrent({
        backgroundApi,
        accountId,
        epoch,
      })) && shouldSave?.() !== false,
  });
}

// Drops the short in-memory display handoff entry so the next display read
// fetches fresh state from the runtime (e.g. right after key-image verification).
export function invalidateLocalWalletDisplayBalance({
  backgroundApi,
  networkId,
  accountId,
}: {
  backgroundApi: IBackgroundApi;
  networkId: string;
  accountId: string;
}): void {
  displayBalanceReads
    .get(backgroundApi)
    ?.delete([networkId, accountId].join(':'));
}

// Single broadcast point for local-wallet balance and verification state
// changes: optionally drops the short display handoff cache so the next read
// hits the runtime, then notifies both targeted local-wallet subscribers
// (`LocalWalletBalanceLanded`) and general token lists (`RefreshTokenList`).
export function notifyLocalWalletBalanceChanged({
  backgroundApi,
  networkId,
  accountId,
  invalidateDisplay = true,
  refreshTokenList = true,
}: {
  backgroundApi: IBackgroundApi;
  networkId: string;
  accountId: string;
  invalidateDisplay?: boolean;
  refreshTokenList?: boolean;
}): void {
  if (invalidateDisplay) {
    invalidateLocalWalletDisplayBalance({
      backgroundApi,
      networkId,
      accountId,
    });
  }
  if (refreshTokenList) {
    appEventBus.emit(EAppEventBusNames.RefreshTokenList, {
      accounts: [{ networkId, accountId }],
    });
  }
  appEventBus.emit(EAppEventBusNames.LocalWalletBalanceLanded, {
    networkId,
    accountId,
  });
}

// For a scanner that holds the runtime for long turns: it saves what it just
// read, so pages answering from disk during the turn are not left behind.
// Pages already showing the old figure are told, but only on a change, so a
// page re-reading during the next turn does not start a loop.
// `epoch` is the account's epoch from before the value was read.
export async function saveLastLocalWalletBalance<T>({
  backgroundApi,
  networkId,
  accountId,
  epoch,
  value,
}: {
  backgroundApi: IBackgroundApi;
  networkId: string;
  accountId: string;
  epoch: string | undefined;
  value: T;
}): Promise<void> {
  const changed = await save({
    backgroundApi,
    networkId,
    accountId,
    epoch,
    serialized: JSON.stringify(value),
  });
  if (!changed) return;
  notifyLocalWalletBalanceChanged({ backgroundApi, networkId, accountId });
}

// `read` resolves null when the account authoritatively has no private
// balance (not scanning, never synced): that is passed through, never
// replaced by a saved value. A throw is a failed read and falls back to it.
export async function readLocalWalletBalanceStaleFirst<T>({
  backgroundApi,
  networkId,
  accountId,
  read,
  liveWaitMs,
  skipLive = false,
}: {
  backgroundApi: IBackgroundApi;
  networkId: string;
  accountId: string;
  read: () => Promise<T | null>;
  // Display reads only. Absent: wait for the scanner however long it takes.
  liveWaitMs?: number;
  // The scanner is busy; answer from disk without queueing behind it.
  skipLive?: boolean;
}): Promise<ILocalWalletBalanceRead<T> | null> {
  // Taken before the live read starts, so its write-back can tell whether
  // the data it read was destroyed meanwhile.
  const epoch = await readLocalWalletCacheEpoch({ backgroundApi, accountId });
  const saved = await readSaved({ backgroundApi, networkId, accountId, epoch });
  const savedRead =
    saved === undefined
      ? null
      : { value: JSON.parse(saved) as T, stale: true as const };
  if (skipLive) return savedRead;

  const readLive = async (shouldSave?: () => boolean) => {
    const value = await read();
    if (value !== null && shouldSave?.() !== false) {
      await save({
        backgroundApi,
        networkId,
        accountId,
        epoch,
        serialized: JSON.stringify(value),
        shouldSave,
      });
    }
    return value;
  };

  let entry: IDisplayBalanceRead | undefined;
  let pending: Promise<string | null> | undefined;
  let live: Promise<T | null>;
  if (liveWaitMs === undefined) {
    live = readLive();
  } else {
    let reads = displayBalanceReads.get(backgroundApi);
    if (!reads) {
      reads = new Map();
      displayBalanceReads.set(backgroundApi, reads);
    }
    const currentReads = reads;
    const key = [networkId, accountId].join(':');
    entry = currentReads.get(key);
    if (!entry || entry.epoch !== epoch) {
      entry = { networkId, accountId, epoch, needsNotification: false };
      currentReads.set(key, entry);
    }
    const current = entry;
    if (!current.pending) {
      const running: Promise<string | null> = readLive(
        () => currentReads.get(key) === current && current.pending === running,
      )
        .then(async (value) => {
          const serialized = value === null ? null : JSON.stringify(value);
          if (
            !(await isLocalWalletCacheEpochCurrent({
              backgroundApi,
              accountId,
              epoch,
            })) ||
            currentReads.get(key) !== current ||
            current.pending !== running
          ) {
            return serialized;
          }
          const previous = current.landed;
          current.pending = undefined;
          current.landed = { serialized, at: Date.now() };
          const notify =
            current.needsNotification ||
            (previous !== undefined && previous.serialized !== serialized);
          current.needsNotification = false;
          if (notify) {
            notifyLocalWalletBalanceChanged({
              backgroundApi,
              networkId,
              accountId,
              invalidateDisplay: false,
              refreshTokenList:
                serialized !== (previous ? previous.serialized : saved),
            });
          }
          return serialized;
        })
        .catch((error: unknown) => {
          if (
            currentReads.get(key) === current &&
            current.pending === running
          ) {
            current.pending = undefined;
            current.needsNotification = false;
          }
          throw error;
        });
      current.pending = running;
    }
    pending = current.pending;
    live = pending.then((serialized) =>
      serialized === null ? null : (JSON.parse(serialized) as T),
    );
    // A handoff never suppresses a live read: a scan may have advanced without changing the epoch.
    if (
      current.landed &&
      Date.now() - current.landed.at < DISPLAY_BALANCE_HANDOFF_MS
    ) {
      void live.catch(() => undefined);
      return current.landed.serialized === null
        ? null
        : { value: JSON.parse(current.landed.serialized) as T, stale: false };
    }
  }

  if (!savedRead) {
    const value = await live;
    return value === null ? null : { value, stale: false };
  }

  const settled = live.then(
    (value) => ({ settled: true as const, failed: false, value }),
    () => ({ settled: true as const, failed: true, value: null }),
  );
  const outcome =
    liveWaitMs === undefined
      ? await settled
      : await Promise.race([
          settled,
          timerUtils.wait(liveWaitMs).then(() => {
            if (entry && entry.pending === pending) {
              entry.needsNotification = true;
            }
            return { settled: false as const };
          }),
        ]);
  if (outcome.settled) {
    if (outcome.failed) return savedRead;
    return outcome.value === null
      ? null
      : { value: outcome.value, stale: false };
  }
  return savedRead;
}

// The public side's last backend figures (base units), for display only.
export type ILocalWalletLastPublicBalance = {
  total: string;
  spendable: string;
};

// A cache miss or a failing store reads as nothing saved; display never
// breaks on it. A pair saved before the account had a state record carries
// no epoch: backend figures, and every destruction deletes them anyway.
export async function readLastLocalWalletPublicBalance({
  backgroundApi,
  networkId,
  accountId,
  epoch,
}: {
  backgroundApi: IBackgroundApi;
  networkId: string;
  accountId: string;
  epoch: string | undefined;
}): Promise<ILocalWalletLastPublicBalance | undefined> {
  try {
    const record =
      await backgroundApi.simpleDb.privacyChainCache.getLastPublicBalance({
        accountId,
      });
    if (record?.networkId !== networkId) return undefined;
    if (record.epoch !== undefined && record.epoch !== epoch) {
      removeStale({
        backgroundApi,
        kind: 'lastPublicBalances',
        accountId,
        epoch: record.epoch,
      });
      return undefined;
    }
    return { total: record.total, spendable: record.spendable };
  } catch {
    return undefined;
  }
}

// `epoch` is the account's epoch from before the value was fetched.
export async function saveLastLocalWalletPublicBalance({
  backgroundApi,
  networkId,
  accountId,
  epoch,
  value,
}: {
  backgroundApi: IBackgroundApi;
  networkId: string;
  accountId: string;
  epoch: string | undefined;
  value: ILocalWalletLastPublicBalance;
}): Promise<void> {
  try {
    const saved = await readLastLocalWalletPublicBalance({
      backgroundApi,
      networkId,
      accountId,
      epoch,
    });
    if (saved?.total === value.total && saved.spendable === value.spendable) {
      return;
    }
    await backgroundApi.simpleDb.privacyChainCache.setLastPublicBalance({
      accountId,
      record: { networkId, epoch, ...value, savedAt: Date.now() },
      isCurrent: () =>
        isLocalWalletCacheEpochCurrent({ backgroundApi, accountId, epoch }),
    });
  } catch (e) {
    console.error('[privacyChain] save last public balance failed', e);
  }
}

// Clears the saved public balance too.
export async function removeLastLocalWalletBalances({
  backgroundApi,
  accountIds,
}: {
  backgroundApi: IBackgroundApi;
  accountIds: string[];
}): Promise<void> {
  if (accountIds.length === 0) return;
  const reads = displayBalanceReads.get(backgroundApi);
  for (const [key, entry] of reads ?? []) {
    if (accountIds.includes(entry.accountId)) reads?.delete(key);
  }
  await backgroundApi.simpleDb.privacyChainCache.removeLastBalances({
    accountIds,
  });
}

export async function removeNetworkLastLocalWalletBalances({
  backgroundApi,
  networkId,
}: {
  backgroundApi: IBackgroundApi;
  networkId: string;
}): Promise<void> {
  const reads = displayBalanceReads.get(backgroundApi);
  for (const [key, entry] of reads ?? []) {
    if (entry.networkId === networkId) reads?.delete(key);
  }
  await backgroundApi.simpleDb.privacyChainCache.removeNetworkLastBalances({
    networkId,
  });
}

export async function clearLocalWalletBalances({
  backgroundApi,
}: {
  backgroundApi: IBackgroundApi;
}): Promise<void> {
  displayBalanceReads.get(backgroundApi)?.clear();
  await backgroundApi.simpleDb.privacyChainCache.clearBalances();
}

export async function listLastLocalWalletBalanceAccountIds({
  backgroundApi,
}: {
  backgroundApi: IBackgroundApi;
}): Promise<string[]> {
  return backgroundApi.simpleDb.privacyChainCache.listLastBalanceAccountIds();
}

const chainTipCaches = new WeakMap<
  IBackgroundApi,
  { savedTips: Map<string, number>; mutex: Mutex }
>();

function getChainTipCache(backgroundApi: IBackgroundApi) {
  let cache = chainTipCaches.get(backgroundApi);
  if (!cache) {
    cache = { savedTips: new Map(), mutex: new Mutex() };
    chainTipCaches.set(backgroundApi, cache);
  }
  return cache;
}

// Last observed tip for display and local scan-data management. Sending and
// normal sync fetch their current chain data from the node.
export async function getLastLocalWalletChainTip({
  backgroundApi,
  networkId,
}: {
  backgroundApi: IBackgroundApi;
  networkId: string;
}): Promise<number | undefined> {
  return backgroundApi.simpleDb.privacyChainCache.getChainTip({ networkId });
}

export async function removeLastLocalWalletChainTips({
  backgroundApi,
  networkId,
}: {
  backgroundApi: IBackgroundApi;
  networkId?: string;
}): Promise<void> {
  const { savedTips, mutex } = getChainTipCache(backgroundApi);
  await mutex.runExclusive(async () => {
    await backgroundApi.simpleDb.privacyChainCache.removeChainTips({
      networkId,
    });
    if (networkId) {
      savedTips.delete(networkId);
    } else {
      savedTips.clear();
    }
  });
}

export async function saveLastLocalWalletChainTip({
  backgroundApi,
  networkId,
  height,
}: {
  backgroundApi: IBackgroundApi;
  networkId: string;
  height: number;
}): Promise<void> {
  const { savedTips, mutex } = getChainTipCache(backgroundApi);
  await mutex.runExclusive(async () => {
    if (savedTips.get(networkId) === height) return;
    const saved = await backgroundApi.simpleDb.privacyChainCache.getChainTip({
      networkId,
    });
    if (saved !== height) {
      await backgroundApi.simpleDb.privacyChainCache.setChainTip({
        networkId,
        height,
      });
    }
    savedTips.set(networkId, height);
  });
}
