/* cspell:ignore Ufvks */

import { isWasmRuntimeError } from '@onekeyhq/core/src/utils/privacyChainWorkerClient';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors/errors/localError';

import {
  isZcashAccountImportCheckpointError,
  isZcashRuntimeError,
  zcashErrorAmount,
} from '../runtimeError';

import {
  forgetOpenWallet,
  forgetWalletRegistrationFailures,
  getRuntime,
  noteNetworkOutcome,
  openWalletDatabase,
  getEndpointHealth as readEndpointHealth,
  recordEndpointHealth,
  recordWalletScanProgress,
  walletDbName,
  walletDbNameForNetwork,
  withWallet,
} from './carrier';
import {
  ALLOW_ZERO_CONF_SHIELDING,
  RUNTIME_HISTORY_PAGE,
  SCAN_YIELD_MS,
  SUBTREE_ROOTS_TTL_MS,
  TRUSTED_CONFIRMATIONS,
  UNTRUSTED_CONFIRMATIONS,
  getZcashRuntimeSyncProfile,
} from './policy';

import type {
  IZcashBalance,
  IZcashHistoryItem,
  IZcashNetwork,
  IZcashSyncProgress,
  IZcashSyncResult,
  IZcashSyncWalletOptions,
  IZcashTxDetails,
  IZcashWalletAccount,
} from '../types/sdk';

// Scheduling lives here, not in the wasm runtime, so each pass is one host call instead of many postMessage round trips.

type IRuntimeSyncStep = {
  transactionsEnhanced?: number;
  enhancementError?: string | null;
  done: boolean;
  batchesDone: number;
  blocksScanned: number;
  remainingBlocks: number;
  remainingRanges: number;
  scannedFrom: number | null;
  scannedTo: number | null;
  scannedPriority: string | null;
  activeAccounts: number;
};

// A reorg is routine, not a failure; left unhandled it is permanent — every
// later sync throws the same error forever and the wallet silently stops updating.
function reorgRewindHeight(e: unknown): number | null {
  if (!isZcashRuntimeError(e, 'REORG_DETECTED')) {
    return null;
  }
  return zcashErrorAmount(e, 'suggestedRewindHeight');
}

type IRuntimeHistoryRow = {
  txid: string;
  minedHeight: number | null;
  blockTime: number | null;
  expiredUnmined: boolean;
  feeZat: number | null;
  balanceDeltaZat: number | null;
  isShielding: boolean;
  sentNoteCount: number;
  receivedNoteCount: number;
  totalSpentZat: number | null;
  totalReceivedZat: number | null;
  poolIds?: number[];
  perPoolBalanceDeltaZat?: Record<string, string>;
  // An explicit node rejection was recorded for this transaction.
  rejected?: boolean;
  recipient?: string | null;
  externalOutputCount: number;
};

type IRuntimeBalancePool = {
  spendable: number;
  pendingChange: number;
  pendingSpendable: number;
  locked: number;
  // Leaves out notes worth <= the ZIP-317 marginal fee; those are `uneconomic`.
  total: number;
  uneconomic: number;
};

type IRuntimeBalance = {
  ready: boolean;
  chainTip: number;
  fullyScannedHeight: number;
  orchard: IRuntimeBalancePool;
  ironwood: IRuntimeBalancePool;
  transparentRegular: IRuntimeBalancePool;
  transparentCoinbase: IRuntimeBalancePool;
  total: number;
};

export function canonicalizeZcashWalletAccounts(
  accounts: IZcashWalletAccount[],
): IZcashWalletAccount[] {
  const canonical = new Map<string, IZcashWalletAccount>();
  for (const account of accounts) {
    const key = `${account.network}:${account.ufvk}`;
    const existing = canonical.get(key);
    if (!existing) {
      canonical.set(key, { ...account });
    } else if (
      account.birthdayHeight !== undefined &&
      (existing.birthdayHeight === undefined ||
        account.birthdayHeight < existing.birthdayHeight)
    ) {
      canonical.set(key, {
        ...existing,
        birthdayHeight: account.birthdayHeight,
      });
    }
  }
  return Array.from(canonical.values());
}

function assertSyncString(value: string | Promise<string>): string {
  if (typeof value !== 'string') {
    throw new OneKeyLocalError(
      'zcash: synchronous read path requires a synchronous runtime handle',
    );
  }
  return value;
}

// Host owns the account set; an orphaned runtime account (lost host record)
// would otherwise be trial-decrypted forever with no way to remove it.
// The opener matches by key (it may predate labels); the rest by label.
// False when any orphan may remain, so the host keeps the pass due.
async function purgeAccountsUnknownToHost(
  rt: Awaited<ReturnType<typeof withWallet>>['rt'],
  known: { ufvks: string[]; labels: string[] },
): Promise<boolean> {
  const lookup = (found: string) =>
    (JSON.parse(found) as { uuid: string } | null)?.uuid;
  let knownUuids: Set<string>;
  try {
    const byUfvk = await Promise.all(
      known.ufvks.map((ufvk) => Promise.resolve(rt.accountByUfvk(ufvk))),
    );
    const byLabel = await Promise.all(
      known.labels.map((label) => Promise.resolve(rt.accountByName(label))),
    );
    knownUuids = new Set(
      [...byUfvk.map(lookup), ...byLabel.map(lookup)].filter(
        (uuid): uuid is string => !!uuid,
      ),
    );
  } catch (e) {
    if (isWasmRuntimeError(e)) throw e;
    // A label the runtime finds twice cannot say which account to keep.
    console.error(
      '[zcash] orphan purge skipped: an account label is ambiguous',
      {
        error: e instanceof Error ? e.message : String(e),
      },
    );
    return false;
  }
  const all = JSON.parse(await rt.listAccounts()) as string[];
  const unknown = all.filter((candidate) => !knownUuids.has(candidate));
  let complete = true;
  for (const uuid of unknown) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await rt.removeAccount(uuid);
    } catch (e) {
      if (isWasmRuntimeError(e)) throw e;
      // Retried on the next orphan cleanup pass.
      complete = false;
      console.error('[zcash] purge of unknown runtime account failed', {
        uuid,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return complete;
}

// Opens the database through `opener`, one the scan registers anyway. Paused
// accounts are outside the scan set, so the host names every label it keeps.
export async function purgeUnknownAccounts(
  opener: IZcashWalletAccount,
  options: { retainedLabels: string[] },
): Promise<boolean> {
  const [account] = canonicalizeZcashWalletAccounts([opener]);
  let rt: Awaited<ReturnType<typeof withWallet>>['rt'];
  try {
    ({ rt } = await withWallet(account, { registerIfMissing: true }));
  } catch (error) {
    // A deferred registration opens nothing, so nothing was purged.
    if (isZcashAccountImportCheckpointError(error)) return false;
    throw error;
  }
  return purgeAccountsUnknownToHost(rt, {
    ufvks: [account.ufvk],
    labels: [...options.retainedLabels, account.label],
  });
}

export async function prepareWalletAccounts(
  accounts: IZcashWalletAccount[],
): Promise<IZcashWalletAccount[]> {
  // Opens and migrates each account's DB up front, one at a time — the runtime holds only one database open.
  const canonical = canonicalizeZcashWalletAccounts(accounts);
  const registered: IZcashWalletAccount[] = [];
  for (const account of canonical) {
    try {
      await withWallet(account, { registerIfMissing: true });
      registered.push(account);
    } catch (error) {
      if (!isZcashAccountImportCheckpointError(error)) throw error;
    }
  }
  return registered;
}

function readScanMark(rt: Awaited<ReturnType<typeof withWallet>>['rt']): {
  chainTip: number | null;
  fullyScanned: number | null;
} {
  try {
    const peek = JSON.parse(assertSyncString(rt.syncPeek())) as {
      chainTip?: number | null;
      fullyScannedHeight?: number | null;
    };
    if (peek.fullyScannedHeight !== undefined) {
      return {
        chainTip: peek.chainTip ?? null,
        fullyScanned: peek.fullyScannedHeight,
      };
    }
    // Older runtimes expose scan heights only through the balance summary.
    const accounts = JSON.parse(
      assertSyncString(rt.listAccounts()),
    ) as string[];
    if (!accounts.length) return { chainTip: null, fullyScanned: null };
    const b = JSON.parse(
      assertSyncString(
        rt.accountBalance(
          accounts[0],
          TRUSTED_CONFIRMATIONS,
          UNTRUSTED_CONFIRMATIONS,
          ALLOW_ZERO_CONF_SHIELDING,
        ),
      ),
    ) as IRuntimeBalance;
    return { chainTip: b.chainTip, fullyScanned: b.fullyScannedHeight };
  } catch (error) {
    if (isWasmRuntimeError(error)) throw error;
    // Before the first scan there is no summary at all; that is not an error.
    return { chainTip: null, fullyScanned: null };
  }
}

async function readScanMarkAsync(
  rt: Awaited<ReturnType<typeof withWallet>>['rt'],
): Promise<{
  chainTip: number | null;
  fullyScanned: number | null;
}> {
  try {
    const peek = JSON.parse(await rt.syncPeek()) as {
      chainTip?: number | null;
      fullyScannedHeight?: number | null;
    };
    if (peek.fullyScannedHeight !== undefined) {
      return {
        chainTip: peek.chainTip ?? null,
        fullyScanned: peek.fullyScannedHeight,
      };
    }
    const accounts = JSON.parse(await rt.listAccounts()) as string[];
    if (!accounts.length) return { chainTip: null, fullyScanned: null };
    const b = JSON.parse(
      await rt.accountBalance(
        accounts[0],
        TRUSTED_CONFIRMATIONS,
        UNTRUSTED_CONFIRMATIONS,
        ALLOW_ZERO_CONF_SHIELDING,
      ),
    ) as IRuntimeBalance;
    return { chainTip: b.chainTip, fullyScanned: b.fullyScannedHeight };
  } catch (error) {
    if (isWasmRuntimeError(error)) throw error;
    return { chainTip: null, fullyScanned: null };
  }
}

function getBackfillProgress(
  birthdayHeight: number,
  chainTip: number | null,
  remainingBlocks: number,
): number | null {
  if (
    chainTip === null ||
    !Number.isSafeInteger(birthdayHeight) ||
    birthdayHeight < 0 ||
    !Number.isSafeInteger(chainTip) ||
    chainTip < birthdayHeight ||
    !Number.isSafeInteger(remainingBlocks) ||
    remainingBlocks < 0
  ) {
    return null;
  }
  const totalBlocks = chainTip - birthdayHeight + 1;
  if (!Number.isSafeInteger(totalBlocks)) return null;
  // Pending ranges account for completed work beyond the contiguous scan cursor.
  return Math.min(
    1,
    Math.max(0, (totalBlocks - remainingBlocks) / totalBlocks),
  );
}

// Per-database TTL for downloaded subtree roots, so backfill doesn't re-pay syncPrepare's full download every round.
const subtreeRootsFreshUntil = new Map<string, number>();

export async function syncWallet(
  account: IZcashWalletAccount,
  options: IZcashSyncWalletOptions,
): Promise<IZcashSyncResult> {
  let networkSucceeded = false;
  let networkFailure: unknown;
  const recordOutcome = (error: unknown | null) => {
    if (error === null) {
      networkSucceeded = true;
    } else if (
      networkFailure === undefined ||
      isZcashRuntimeError(error, 'NETWORK_ERROR')
    ) {
      networkFailure = error;
    }
  };
  const activeUfvks = Array.from(new Set(options.activeUfvks));
  if (activeUfvks.length === 0) {
    const error = new OneKeyLocalError(
      'zcash: no privacy-enabled accounts were supplied for scanning',
    );
    Object.assign(error, { code: 'NO_ACTIVE_ACCOUNTS' });
    throw error;
  }
  const { rt } = await withWallet(account);

  const before = await readScanMarkAsync(rt);

  // Idle fast path: a local syncPeek plus one chainTip call skip the synchronous prepare/step work that blocks the UI thread.
  const queued = JSON.parse(await rt.syncPeek()) as { totalBlocks: number };
  let liveTip: number | null = options?.chainTip ?? null;
  if (liveTip === null) {
    const t = Date.now();
    try {
      liveTip = await rt.chainTip();
    } catch (e) {
      if (isWasmRuntimeError(e)) throw e;
      recordOutcome(e);
      // Offline: fall through and let the real sync path report the failure.
    }
    // Reuses the chainTip call already being made as the latency sample.
    recordEndpointHealth({ ok: liveTip !== null, latencyMs: Date.now() - t });
  }
  if (
    queued.totalBlocks === 0 &&
    liveTip !== null &&
    before.chainTip !== null &&
    liveTip <= before.chainTip
  ) {
    return {
      stateChanged: false,
      chainTip: options?.chainTip ?? before.chainTip,
      fullyScanned: before.fullyScanned,
      backfillRemaining: false,
    };
  }

  // syncPrepare runs only when roots are stale (TTL); syncTip only when the tip moved. Skipping
  // the tip write when unchanged matters: it would requeue a verify range that starves backfill.
  const dbName = walletDbName(account);
  if (Date.now() > (subtreeRootsFreshUntil.get(dbName) ?? 0)) {
    await rt.syncPrepare();
    recordOutcome(null);
    subtreeRootsFreshUntil.set(dbName, Date.now() + SUBTREE_ROOTS_TTL_MS);
  } else if (
    liveTip !== null &&
    (before.chainTip === null || liveTip > before.chainTip)
  ) {
    await rt.syncTip();
    recordOutcome(null);
  }
  let scanned = 0;
  let backfillRemaining = false;

  // Scan priorities, highest first; only queued ranges run.
  // foundNote must not be skipped: an incomplete tree-shard witness leaves a note unspendable.
  const LANES = [
    'verify',
    'chainTip',
    'foundNote',
    'openAdjacent',
    'historic',
  ] as const;
  const syncProfile = getZcashRuntimeSyncProfile(rt.isNativeBridge === true);
  let budget = syncProfile.batchesPerCall;
  const cap = options.maxBlocksPerBatch;
  const blocksPerBatch =
    typeof cap === 'number' && Number.isSafeInteger(cap) && cap > 0
      ? Math.min(syncProfile.blocksPerBatch, cap)
      : syncProfile.blocksPerBatch;

  // Set once a reorg rewinds the DB, to stop this pass — remaining lanes would run against a plan that no longer matches the database.
  let reorgRewoundTo: number | null = null;

  // Wall clock, not batch count: block density varies, and the budget is what stops a dense chain from monopolizing the thread.
  const scanStartedAt = Date.now();
  const deadline = scanStartedAt + syncProfile.timeBudgetMs;

  for (const lane of LANES) {
    if (reorgRewoundTo !== null) break;
    // Every lane gets at least one step per pass, so historic (last in order) can't starve; the deadline caps only additional steps.
    let laneSteps = 0;
    while (budget > 0 && (laneSteps === 0 || Date.now() < deadline)) {
      let r: IRuntimeSyncStep;
      try {
        r = JSON.parse(
          await rt.syncStep(
            blocksPerBatch,
            1,
            lane,
            JSON.stringify(activeUfvks),
          ),
        ) as IRuntimeSyncStep;
      } catch (e) {
        const rewindHeight = reorgRewindHeight(e);
        if (rewindHeight === null) {
          throw e;
        }
        // Destructive by design: everything above this height came from the abandoned chain.
        // The runtime may roll back further than requested; trust its return value, not the request.
        reorgRewoundTo = await rt.rewindTo(rewindHeight);
        break;
      }
      budget -= 1;
      laneSteps += 1;
      scanned += r.blocksScanned;
      if (r.enhancementError) {
        console.warn('[zcash] history enhancement incomplete; will retry', {
          error: r.enhancementError,
        });
      }
      if (r.blocksScanned === 0) break;
      recordWalletScanProgress(account);
      recordOutcome(null);
      if (lane === 'historic' && !r.done) backfillRemaining = true;
      // Yields between batches (setTimeout, not just await) so the synchronous wasm scan doesn't freeze a UI sharing its thread.
      await new Promise((resolve) => {
        setTimeout(resolve, SCAN_YIELD_MS);
      });
    }
  }

  if (reorgRewoundTo !== null) {
    // Rewound ranges are queued again, so this pass ends with work still due.
    backfillRemaining = true;
  }

  const after = await readScanMarkAsync(rt);

  // fullyScanned alone can't tell if THIS account's birthday range was ever queued — an account
  // registered at the tip can report "caught up" while it never scanned its own history.
  let queuedAfter: number | null = null;
  try {
    const peek = JSON.parse(await rt.syncPeek()) as { totalBlocks: number };
    queuedAfter = peek.totalBlocks;
  } catch (e) {
    if (isWasmRuntimeError(e)) throw e;
    console.error('[zcash] scan queue unavailable', e);
  }
  // Queue length is the truth about remaining work; the historic lane alone can report done while a rescan still has queued blocks.
  if (queuedAfter !== null) {
    backfillRemaining = queuedAfter > 0;
  }

  // Transparent balance/history/UTXOs are backend-owned (blockbook) on purpose — asking lightwalletd would leak every transparent address to it.
  // Stored sends are never resubmitted here: an unmined one stays pending until mined or expired.

  // Failure wins over earlier successes; a tip-only or empty pass doesn't prove the endpoint is healthy.
  if (networkFailure !== undefined) {
    noteNetworkOutcome(networkFailure);
  } else if (networkSucceeded) {
    noteNetworkOutcome(null);
  }
  return {
    // Lets the caller skip expensive follow-up work (serialization, list refresh) when nothing changed;
    // compared field by field since readScanMark returns a fresh object each call, so `!==` alone is always true.
    stateChanged:
      scanned > 0 ||
      before.chainTip !== after.chainTip ||
      before.fullyScanned !== after.fullyScanned,
    chainTip: options?.chainTip ?? after.chainTip,
    fullyScanned: after.fullyScanned,
    backfillRemaining,
  };
}

export async function queueRescanFrom(
  account: IZcashWalletAccount,
  params: { fromHeight: number },
): Promise<{ queued: boolean; fromHeight: number; toHeight: number }> {
  const { rt } = await withWallet(account);
  return JSON.parse(await rt.queueRescanFrom(params.fromHeight)) as {
    queued: boolean;
    fromHeight: number;
    toHeight: number;
  };
}

export async function rescanWallet(
  account: IZcashWalletAccount,
): Promise<void> {
  const { rt, accountUuid } = await withWallet(account, {
    registerIfMissing: true,
  });
  const fromHeight =
    account.birthdayHeight ??
    (
      JSON.parse(await rt.accountSyncStatus(accountUuid)) as {
        birthdayHeight: number;
      }
    ).birthdayHeight;
  await rt.rescanAccount(accountUuid, fromHeight);
}

type IRuntimeSyncStatus = {
  birthdayHeight: number;
  chainTip: number | null;
  fullyScannedHeight?: number | null;
  scannedToHeight: number | null;
  remainingBlocks: number;
  isComplete: boolean;
};

function formatSyncProgress(
  status: IRuntimeSyncStatus,
  mark: { chainTip: number | null; fullyScanned: number | null },
): IZcashSyncProgress {
  const birthdayHeight = status.birthdayHeight;
  const chainTip = status.chainTip ?? mark.chainTip;

  // Birthday lane answers whether this wallet knows its full history — the one that decides if the
  // balance can be trusted. Tip lane only answers freshness, and can be caught up while history isn't.
  const backfillTargetHeight = chainTip;
  const backfillScannedHeight = status.scannedToHeight;
  const isBackfillComplete = status.isComplete;

  // The wallet-wide mark is the slowest account's; one with nothing pending has scanned to the tip.
  const tipScannedHeight =
    isBackfillComplete && chainTip !== null ? chainTip : mark.fullyScanned;
  const gap =
    chainTip !== null && tipScannedHeight !== null
      ? Math.max(0, chainTip - tipScannedHeight)
      : null;
  // Pending ranges already run to the tip, so the gap is in remainingBlocks; adding it would count it twice.
  const tipLag = status.remainingBlocks > 0 && gap !== null ? 0 : gap;

  return {
    birthdayHeight,
    backfillScannedHeight,
    backfillTargetHeight,
    backfillProgress: getBackfillProgress(
      birthdayHeight,
      backfillTargetHeight,
      status.remainingBlocks,
    ),
    isBackfillComplete,
    backfillRemainingBlocks: status.remainingBlocks,
    tipScannedHeight,
    chainTip,
    tipLag,
    isTipCaughtUp: gap !== null && gap === 0,
    isSyncing: status.remainingBlocks > 0,
  };
}

// Pure synchronous read, split out so the lock-free fast path and the leased path share one body.
export function readSyncProgress(
  rt: Awaited<ReturnType<typeof withWallet>>['rt'],
  accountUuid: string,
): IZcashSyncProgress {
  const status = JSON.parse(
    assertSyncString(rt.accountSyncStatus(accountUuid)),
  ) as IRuntimeSyncStatus;
  const mark =
    status.fullyScannedHeight !== undefined
      ? {
          chainTip: status.chainTip,
          fullyScanned: status.fullyScannedHeight,
        }
      : readScanMark(rt);
  return formatSyncProgress(status, mark);
}

export async function getSyncProgress(
  account: IZcashWalletAccount,
): Promise<IZcashSyncProgress> {
  const { rt, accountUuid } = await withWallet(account);
  const status = JSON.parse(
    await rt.accountSyncStatus(accountUuid),
  ) as IRuntimeSyncStatus;
  const mark =
    status.fullyScannedHeight !== undefined
      ? {
          chainTip: status.chainTip,
          fullyScanned: status.fullyScannedHeight,
        }
      : await readScanMarkAsync(rt);
  return formatSyncProgress(status, mark);
}

function formatBalance(
  raw: IRuntimeBalance,
  isComplete: boolean,
): IZcashBalance {
  // Dust change still belongs to the user, so it counts toward what is shown;
  // note selection skips it, so it never counts toward spendable.
  const poolTotal = (pool: IRuntimeBalancePool) =>
    BigInt(pool.total) + BigInt(pool.uneconomic);

  // Runtime reports each pool separately (a fact); summing into a total is a policy decision made here.
  const shielded = poolTotal(raw.orchard) + poolTotal(raw.ironwood);
  const pendingChange =
    BigInt(raw.orchard.pendingChange) + BigInt(raw.ironwood.pendingChange);
  const pendingSpendable =
    BigInt(raw.orchard.pendingSpendable) +
    BigInt(raw.ironwood.pendingSpendable);

  // spendable is shielded-only (transparent funds are the backend's to report); coinbase is excluded
  // because this runtime doesn't implement propose_shielding_coinbase. Per-pool figures already apply confirmation thresholds.
  const poolDetail = (pool: IRuntimeBalancePool) => ({
    spendable: String(pool.spendable),
    pendingChange: String(pool.pendingChange),
    pendingSpendable: String(pool.pendingSpendable),
    locked: String(pool.locked),
    total: poolTotal(pool).toString(),
    uneconomic: String(pool.uneconomic),
  });

  const shieldedSpendable =
    BigInt(raw.orchard.spendable) + BigInt(raw.ironwood.spendable);
  const spendable = shieldedSpendable;

  return {
    isComplete,
    shielded: shielded.toString(),
    spendable: spendable.toString(),
    pendingChange: pendingChange.toString(),
    pendingSpendable: pendingSpendable.toString(),
    orchardBalance: poolTotal(raw.orchard).toString(),
    ironwoodBalance: poolTotal(raw.ironwood).toString(),
    shieldedSpendable: shieldedSpendable.toString(),
    poolsDetail: {
      orchard: poolDetail(raw.orchard),
      ironwood: poolDetail(raw.ironwood),
    },
  };
}

// Pure synchronous read (see readSyncProgress above).
export function readBalance(
  rt: Awaited<ReturnType<typeof withWallet>>['rt'],
  accountUuid: string,
): IZcashBalance {
  // NOT_SYNCED must remain unavailable; it is not evidence of an empty wallet.
  const raw = JSON.parse(
    assertSyncString(
      rt.accountBalance(
        accountUuid,
        TRUSTED_CONFIRMATIONS,
        UNTRUSTED_CONFIRMATIONS,
        ALLOW_ZERO_CONF_SHIELDING,
      ),
    ),
  ) as IRuntimeBalance;
  let isComplete = false;
  try {
    const status = JSON.parse(
      assertSyncString(rt.accountSyncStatus(accountUuid)),
    ) as {
      isComplete: boolean;
    };
    isComplete = status.isComplete === true;
  } catch (error) {
    if (isWasmRuntimeError(error)) throw error;
    // The amounts already read are useful, but cannot be presented as totals.
  }
  return formatBalance(raw, isComplete);
}

export async function getBalance(
  account: IZcashWalletAccount,
): Promise<IZcashBalance> {
  const { rt, accountUuid } = await withWallet(account);
  const raw = JSON.parse(
    await rt.accountBalance(
      accountUuid,
      TRUSTED_CONFIRMATIONS,
      UNTRUSTED_CONFIRMATIONS,
      ALLOW_ZERO_CONF_SHIELDING,
    ),
  ) as IRuntimeBalance;
  let isComplete = false;
  try {
    const status = JSON.parse(await rt.accountSyncStatus(accountUuid)) as {
      isComplete: boolean;
    };
    isComplete = status.isComplete === true;
  } catch (error) {
    if (isWasmRuntimeError(error)) throw error;
  }
  return formatBalance(raw, isComplete);
}

function formatHistoryItem(
  r: IRuntimeHistoryRow,
  selfTransferValueZat?: bigint,
): IZcashHistoryItem {
  const delta = BigInt(r.balanceDeltaZat ?? 0);
  const spent = BigInt(r.totalSpentZat ?? 0);
  const received = BigInt(r.totalReceivedZat ?? 0);
  const feeKnown = r.feeZat !== null;
  const external = spent - received - BigInt(r.feeZat ?? 0);

  // Internal move (shield / pool-to-pool / own transparent): decided from output ownership, not
  // spent-received-fee — with the fee unknown that difference equals the fee and mislabels it as a send.
  const isInternalMove =
    r.isShielding || (spent > 0n && r.externalOutputCount === 0);
  let txType: 'received' | 'sent' | 'shielded';
  let valueZat: bigint;
  if (isInternalMove) {
    txType = 'shielded';
    // What arrived in the destination pool; `received` would also count the change note left behind in the source pool.
    const arrived = Object.values(r.perPoolBalanceDeltaZat ?? {})
      .map((v) => BigInt(v))
      .filter((v) => v > 0n)
      .reduce((sum, v) => sum + v, 0n);
    valueZat = arrived > 0n ? arrived : (selfTransferValueZat ?? 0n);
  } else if (spent > 0n) {
    txType = 'sent';
    // After a rescan the fee can be unknown; fall back to the raw delta rather than claim a fee-excluded figure that would be wrong.
    valueZat = feeKnown ? -external : delta;
  } else {
    txType = 'received';
    valueZat = received > 0n ? received : delta;
  }

  return {
    txid: r.txid,
    minedHeight: r.minedHeight,
    timestamp: r.blockTime,
    valueZat: valueZat.toString(),
    fee: r.feeZat === null ? null : String(r.feeZat),
    pending: r.minedHeight === null && !r.expiredUnmined && !r.rejected,
    expired: r.expiredUnmined || (r.minedHeight === null && !!r.rejected),
    txType,
    recipient: r.recipient ?? null,
    poolIds: Array.isArray(r.poolIds)
      ? r.poolIds.filter(Number.isSafeInteger)
      : [],
    perPoolBalanceDeltaZat: r.perPoolBalanceDeltaZat ?? {},
  };
}

function needsSelfTransferOutputs(r: IRuntimeHistoryRow): boolean {
  const spent = BigInt(r.totalSpentZat ?? 0);
  const isInternalMove =
    r.isShielding || (spent > 0n && r.externalOutputCount === 0);
  if (!isInternalMove) return false;
  const arrived = Object.values(r.perPoolBalanceDeltaZat ?? {})
    .map((v) => BigInt(v))
    .filter((v) => v > 0n)
    .reduce((sum, v) => sum + v, 0n);
  return arrived <= 0n;
}

function sumNonChangeOutputs(outputsJson: string): bigint {
  const outputs = JSON.parse(outputsJson) as {
    received: { valueZat: number; isChange: boolean }[];
  };
  return outputs.received
    .filter((output) => !output.isChange)
    .reduce((sum, output) => sum + BigInt(output.valueZat), 0n);
}

// Pure synchronous read (see readSyncProgress); the paging loop must stay synchronous too, or an
// await mid-read would break the atomicity the fast path relies on.
export function readHistory(
  rt: Awaited<ReturnType<typeof withWallet>>['rt'],
  accountUuid: string,
  pagination?: { limit?: number; offset?: number },
): IZcashHistoryItem[] {
  // Runtime caps one call at 500 rows; must page rather than clamp, or a 20001-row request
  // would look complete and silently drop older history.
  const want = pagination?.limit ?? 50;
  const baseOffset = pagination?.offset ?? 0;
  const rows: IRuntimeHistoryRow[] = [];

  for (let fetched = 0; fetched < want;) {
    const pageSize = Math.min(RUNTIME_HISTORY_PAGE, want - fetched);
    const page = JSON.parse(
      assertSyncString(
        rt.transactionHistory(accountUuid, pageSize, baseOffset + fetched),
      ),
    ) as IRuntimeHistoryRow[];
    rows.push(...page);
    fetched += page.length;
    // A short page means there is nothing more to read.
    if (page.length < pageSize) break;
  }

  return rows.map((r) => {
    const selfValue = needsSelfTransferOutputs(r)
      ? sumNonChangeOutputs(
          assertSyncString(rt.transactionOutputs(accountUuid, r.txid)),
        )
      : undefined;
    return formatHistoryItem(r, selfValue);
  });
}

export async function getHistory(
  account: IZcashWalletAccount,
  pagination?: { limit?: number; offset?: number },
): Promise<IZcashHistoryItem[]> {
  const { rt, accountUuid } = await withWallet(account);
  const want = pagination?.limit ?? 50;
  const baseOffset = pagination?.offset ?? 0;
  const rows: IRuntimeHistoryRow[] = [];

  for (let fetched = 0; fetched < want;) {
    const pageSize = Math.min(RUNTIME_HISTORY_PAGE, want - fetched);
    // eslint-disable-next-line no-await-in-loop
    const page = JSON.parse(
      await rt.transactionHistory(accountUuid, pageSize, baseOffset + fetched),
    ) as IRuntimeHistoryRow[];
    rows.push(...page);
    fetched += page.length;
    if (page.length < pageSize) break;
  }

  const items: IZcashHistoryItem[] = [];
  for (const r of rows) {
    const selfValue = needsSelfTransferOutputs(r)
      ? sumNonChangeOutputs(
          // eslint-disable-next-line no-await-in-loop
          await rt.transactionOutputs(accountUuid, r.txid),
        )
      : undefined;
    items.push(formatHistoryItem(r, selfValue));
  }
  return items;
}

export async function getTxDetails(
  account: IZcashWalletAccount,
  params: { txid: string },
): Promise<IZcashTxDetails> {
  const { rt, accountUuid } = await withWallet(account);
  const outputs = JSON.parse(
    await rt.transactionOutputs(accountUuid, params.txid),
  ) as {
    spent: { valueZat: number; poolName: string; address: string | null }[];
    received: {
      valueZat: number;
      poolName: string;
      isChange: boolean;
      memo: string | null;
      memoBinary: { hex: string; hash: string } | null;
      address: string | null;
    }[];
    external: {
      memo?: string | null;
      memoBinary?: { hex: string; hash: string } | null;
      valueZat: number;
      poolName: string;
      address: string | null;
    }[];
  };

  const summary = JSON.parse(
    await rt.transactionDetails(accountUuid, params.txid),
  ) as { feeZat: number | null } | null;

  return {
    spent: outputs.spent.map((o) => ({
      value: String(o.valueZat),
      pool: o.poolName,
      address: o.address,
    })),
    received: outputs.received.map((o) => ({
      value: String(o.valueZat),
      pool: o.poolName,
      internal: o.isChange,
      memo: o.memo,
      memoBinary: o.memoBinary,
      address: o.address,
    })),
    external: outputs.external.map((o) => ({
      address: o.address,
      memo: o.memo,
      memoBinary: o.memoBinary,
      value: String(o.valueZat),
      pool: o.poolName,
    })),
    feeZat: typeof summary?.feeZat === 'number' ? String(summary.feeZat) : null,
  };
}

// What the scanner last observed about its node while doing its normal work.
export async function getEndpointHealth(): Promise<
  | { url: string; ok: boolean; latencyMs: number | null; atMs: number }
  | undefined
> {
  return readEndpointHealth();
}

// Removes the runtime account and its local transaction state; callers must
// preserve pending transaction state required by their lifecycle operation.
// The shared network database remains while other runtime accounts exist.
// Drops an account by its label, so no key is needed; registering it just to
// remove it would rewind the shared database and requeue every other account.
export async function purgeWallet({
  network,
  label,
}: {
  network: IZcashNetwork;
  label: string;
}): Promise<{ removed: boolean }> {
  const rt = await openWalletDatabase(network);
  const found = JSON.parse(await rt.accountByName(label)) as {
    uuid: string;
  } | null;
  if (found) {
    await rt.removeAccount(found.uuid);
  }
  forgetWalletRegistrationFailures(network);

  const remaining = JSON.parse(await rt.listAccounts()) as string[];
  if (remaining.length > 0) return { removed: !!found };

  // Last one out deletes the file: close and clear the carrier's cached handle first, or the next call
  // reuses a handle to deleted bytes. WALLET_BUSY propagates rather than deleting an open database.
  await rt.closeWallet();
  forgetOpenWallet(network);
  // A re-created database starts without subtree roots; the freshness mark must be cleared with the file.
  const dbName = walletDbNameForNetwork(network);
  subtreeRootsFreshUntil.delete(dbName);
  await rt.deleteWallet(dbName);
  return { removed: !!found };
}

// App reset: deletes the per-network database outright; the runtime closes it first if open, and a missing database is not an error.
export async function dropWalletDatabase(
  network: IZcashNetwork,
): Promise<void> {
  const rt = await getRuntime();
  const dbName = walletDbNameForNetwork(network);
  forgetOpenWallet(network);
  subtreeRootsFreshUntil.delete(dbName);
  await rt.deleteWallet(dbName);
}
