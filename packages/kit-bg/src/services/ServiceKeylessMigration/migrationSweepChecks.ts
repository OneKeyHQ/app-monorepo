import BigNumber from 'bignumber.js';
import { debounce, groupBy, uniqBy } from 'lodash';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  isMigrationSubmitted,
  positiveValue,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { resolveBeforeTimeout } from '@onekeyhq/shared/src/utils/timerUtils';
import {
  EKeylessMigrationConfirmationError as ConfirmationError,
  type IKeylessMigrationAssetItem as IAsset,
  type IMigrationSweepHold,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import { readConfirmedBalance, readEvmReceipt } from './evmSweepConfirmation';
import {
  type IProtectedBroadcast,
  createBroadcastReview,
  sweepSourceKey,
} from './migrationBroadcastProtection';
import { scheduleSweepReceipts } from './migrationReceiptScheduler';
import { MigrationInterrupted } from './migrationSendGuard';
import { type MigrationSession, snapshotAsset } from './migrationSession';
import { readNonEvmReceipt } from './nonEvmSweepConfirmation';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

const POLL_MS = 3000;
const MAX_IDLE_MS = 15_000;

type ICheck = {
  coin: IAsset;
  coins: IAsset[];
  tokens: IAsset[];
  remaining: number;
  remainingTokens: number;
  lastBlock?: BigNumber;
  hold?: IMigrationSweepHold;
  reverted?: boolean;
};

type IContext = {
  api: IBackgroundApi;
  assets: IAsset[];
  planId: string;
  session: MigrationSession;
  signal: AbortSignal;
  stage: 'review' | 'execution';
  reviewRequestId?: string;
  reviewedFailures?: ReadonlySet<IAsset>;
};

type IReceipt = { reverted: boolean; block?: BigNumber } | null;

// Only race read-only preparation. An in-flight signature or broadcast must
// settle so its actual outcome can be recorded before another run starts.
export async function waitForSweepRead<T>(
  read: Promise<T>,
  signal?: AbortSignal,
) {
  if (!signal) return read;
  let stop: () => void = () => undefined;
  const cancelled = new Promise<never>((_, reject) => {
    stop = () => reject(new MigrationInterrupted());
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
  });
  try {
    return await Promise.race([read, cancelled]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

export function readBeforeDeadline<T>(read: Promise<T>, signal: AbortSignal) {
  return resolveBeforeTimeout(waitForSweepRead(read, signal), POLL_MS).catch(
    () => undefined,
  );
}

async function readConfirmedInflow(
  api: IBackgroundApi,
  native: IAsset,
  txid: string,
) {
  const { networkId, sourceAddress, sourceAccountId } = native;
  const { txs } = await api.serviceHistory.fetchAccountOnChainHistory({
    accountId: sourceAccountId,
    accountAddress: sourceAddress,
    networkId,
    isManualRefresh: true,
  });
  const settled = txs.flatMap((row) => {
    const tx = row?.decodedTx;
    return tx?.networkId === networkId &&
      tx.accountId === sourceAccountId &&
      (tx.status === EDecodedTxStatus.Confirmed ||
        tx.status === EDecodedTxStatus.Failed)
      ? [tx]
      : [];
  });
  const sweptAt = settled.find(
    (tx) => tx.txid === txid && tx.status === EDecodedTxStatus.Confirmed,
  )?.updatedAt;
  if (!sweptAt) return undefined;
  // History can contain repeated rows. Only net native funds received
  // after the most recent sweep can explain a repeated full balance.
  let net = new BigNumber(0);
  for (const tx of uniqBy(settled, 'txid')) {
    if (tx.txid && tx.txid !== txid && (tx.updatedAt ?? 0) > sweptAt) {
      // A mined failure charges the sender, but none of its transfers settled.
      if (tx.signer === sourceAddress && tx.totalFeeInNative !== undefined)
        net = net.minus(new BigNumber(tx.totalFeeInNative).abs());
      const actions =
        tx.status === EDecodedTxStatus.Confirmed ? tx.actions : [];
      for (const { assetTransfer } of actions) {
        for (const row of assetTransfer?.receives ?? []) {
          if (
            row.isNative &&
            !row.isChange &&
            row.from !== sourceAddress &&
            (row.to === sourceAddress || row.isOwn)
          )
            net = net.plus(positiveValue(row.amount) ?? 0);
        }
        for (const row of assetTransfer?.sends ?? []) {
          if (row.isNative && (row.from === sourceAddress || row.isOwn))
            net = net.minus(new BigNumber(row.amount ?? '').abs());
        }
      }
    }
  }
  return net.isFinite() ? net : undefined;
}

async function readPostSweepFunds(
  api: IBackgroundApi,
  native: IAsset,
  sweep: IAsset,
  signal: AbortSignal,
  lastBlock?: BigNumber,
) {
  if (!sweep.txid || signal.aborted) return undefined;
  if (!networkUtils.isEvmNetwork(native))
    return readConfirmedInflow(api, native, sweep.txid);
  const context = { backgroundApi: api, native, signal };
  const receipt = await readEvmReceipt(context, sweep);
  if (!receipt || receipt.reverted) return undefined;
  // A later token transfer may have consumed gas since the native sweep.
  return readConfirmedBalance(
    context,
    BigNumber.max(receipt.block, lastBlock ?? 0),
  );
}

// Each decision needs its own evidence. Never write back a review or signing
// read to the shared scan record, even if a cancelled read finishes late.
export async function getPostSweepHold(
  api: IBackgroundApi,
  broadcasts: MigrationSession['broadcasts'],
  native: IAsset,
  balance: BigNumber,
  signal?: AbortSignal,
  lastBlock?: BigNumber,
) {
  const sweep = broadcasts.confirmedSweep(native);
  if (!sweep) return undefined;
  const activeSignal = signal ?? new AbortController().signal;
  const live = await readBeforeDeadline(
    readPostSweepFunds(api, native, sweep, activeSignal, lastBlock),
    activeSignal,
  );
  if (
    activeSignal.aborted ||
    broadcasts.confirmedSweep(native) !== sweep ||
    !balance.isFinite() ||
    balance.isNegative() ||
    !live?.isFinite()
  )
    return heldSweep(native, 'nativeBalanceUnavailable');
  // A repeated EVM amount must match exactly. For a new amount or a net
  // inflow, the chain must at least cover the proposed gross debit.
  if (live.lt(balance))
    return heldSweep(native, 'nativeBalanceUnavailable', live);
  if (
    networkUtils.isEvmNetwork(native) &&
    broadcasts.latestSweep(native)?.coveredBalances?.has(balance.toFixed()) &&
    !live.eq(balance)
  )
    return heldSweep(native, 'nativeBalanceUnavailable');
  return undefined;
}

// A rescan can find a deposit exactly equal to the old balance. A cached
// token list alone cannot distinguish it from the original funds.
export async function verifyRescannedBalance(
  api: IBackgroundApi,
  broadcasts: MigrationSession['broadcasts'],
  native: IAsset,
  signal: AbortSignal,
) {
  const prior = broadcasts.latestSweep(native);
  if (!prior?.token.txid) return;
  const evm = networkUtils.isEvmNetwork(native);
  if (
    evm &&
    !prior.coveredBalances?.has(new BigNumber(native.balanceParsed).toFixed())
  )
    return;
  const live = await readBeforeDeadline(
    readPostSweepFunds(api, native, prior.token, signal),
    signal,
  );
  if (signal.aborted) return;
  if (evm) prior.replenishedBalance = live?.toFixed();
  else prior.confirmedInflow = live ?? new BigNumber(0);
}

// Receipts and account advancement share one deadline, but only physical
// receipt reads own txid slots. Native sweeps still settle the records.
export async function waitForTokenReceipts(
  api: IBackgroundApi,
  tokens: IAsset[],
  signal: AbortSignal,
  sequenceReady: () => Promise<boolean>,
) {
  const done = Promise.withResolvers<boolean>();
  let remaining = tokens.length;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const active = () => !closed && !signal.aborted;
  async function pollSequence() {
    if (!active()) return;
    const ready = await sequenceReady().catch(() => false);
    if (!active()) return;
    if (ready) done.resolve(true);
    else timer = setTimeout(() => void pollSequence(), POLL_MS);
  }
  let stopReceipts: (() => void) | undefined;
  if (remaining) {
    stopReceipts = scheduleSweepReceipts({
      api,
      sources: new Set([{ coin: tokens[0], tokens }]),
      active,
      pollMs: POLL_MS,
      read: async (_, token) => {
        const receipt = await readNonEvmReceipt(api, token).catch(() => null);
        return receipt ? 'done' : 'retry';
      },
      onReceiptDone: () => {
        remaining -= 1;
        if (remaining) return;
        stopReceipts?.();
        stopReceipts = undefined;
        void pollSequence();
      },
    });
  } else void pollSequence();
  try {
    return await resolveBeforeTimeout(
      waitForSweepRead(done.promise, signal),
      MAX_IDLE_MS,
    ).catch(() => false);
  } finally {
    closed = true;
    clearTimeout(timer);
    done.resolve(false);
    stopReceipts?.();
  }
}

async function readTokenReceipt(
  { api, signal, session }: IContext,
  native: IAsset,
  token: IAsset,
): Promise<IReceipt> {
  if (networkUtils.isEvmNetwork(token)) {
    return readEvmReceipt({ backgroundApi: api, native, signal }, token);
  }
  const receipt = await readNonEvmReceipt(api, token);
  if (token.isNative && receipt && !receipt.reverted && !signal.aborted) {
    // A lost broadcast response may only acquire its txid during review.
    // In that case the scan could not yet anchor the account history.
    const prior = session.broadcasts.latestSweep(native);
    if (prior && prior.token.txid === token.txid && !prior.confirmedInflow)
      await verifyRescannedBalance(api, session.broadcasts, native, signal);
  }
  return receipt;
}

export function heldSweep(
  coin: IAsset,
  reason: IMigrationSweepHold,
  live?: BigNumber,
) {
  const errors = {
    priorNativePending: ConfirmationError.NativePending,
    priorNativeUnresolved: ConfirmationError.NativeUnresolved,
    priorTokenTransferFailed: ConfirmationError.Reverted,
    priorTokenPending: ConfirmationError.Timeout,
    priorTokenUnavailable: ConfirmationError.Unavailable,
    priorTokenUnresolved: ConfirmationError.Unavailable,
    nativeBalanceUnavailable: ConfirmationError.BalanceUnavailable,
  };
  const item = snapshotAsset(coin);
  if (reason === 'nativeBalanceUnavailable') {
    item.approvedGrossBalance = undefined;
    if (live) {
      // Update the blocked row only. Keep the original inventory for retry.
      const remaining = BigNumber.max(0, live);
      const price = new BigNumber(coin.fiatValue).div(coin.balanceParsed);
      item.balance = remaining.shiftedBy(coin.decimals).toFixed();
      item.balanceParsed = remaining.toFixed();
      item.fiatValue =
        price.isFinite() && price.gt(0)
          ? price.times(remaining).toFixed()
          : '0';
      item.isNetAmount = false;
    }
  }
  return {
    ...item,
    status: Status.Skipped,
    nativeSkipReason: reason,
    errorMessage: errors[reason],
    failureReason: undefined,
  };
}

function groupChecks(coins: IAsset[], context: IContext) {
  const bySource = new Map<string, IAsset[]>();
  for (const token of context.session.history.values()) {
    if (!token.isNative) {
      const key = sweepSourceKey(token);
      const list = bySource.get(key) ?? [];
      list.push(token);
      bySource.set(key, list);
    }
  }
  for (const { token } of context.session.broadcasts.forSources(coins)) {
    const key = sweepSourceKey(token);
    const rows = bySource.get(key) ?? [];
    // Prefer the local ledger row if this UUID was reconciled here.
    if (
      !token.txid ||
      !rows.some((row) => row.txid === token.txid && isMigrationSubmitted(row))
    ) {
      rows.push(token);
      bySource.set(key, rows);
    }
  }
  // One receipt queue per source. A provider can return a stale pending
  // result if two account IDs query the same already-mined transaction.
  const sources = groupBy(coins, sweepSourceKey);
  return Object.entries(sources).map(([key, rows]): ICheck => {
    const prior = bySource.get(key) ?? [];
    const sweeps = Array.from(
      new Set(rows.flatMap((row) => context.session.priorSweeps(row))),
    );
    const tokens = [...sweeps.map(({ token }) => token), ...prior].filter(
      isMigrationSubmitted,
    );
    const group: ICheck = {
      coin: rows[0],
      coins: rows,
      tokens,
      remaining: tokens.length,
      remainingTokens: tokens.filter((row) => !row.isNative).length,
    };
    if (
      prior.some(
        (row) =>
          row.failureReason === 'uncertain' || context.session.isUncertain(row),
      )
    ) {
      group.hold = 'priorTokenUnresolved';
    } else if (sweeps.some((record) => !record.result)) {
      group.hold = 'priorNativeUnresolved';
    } else if (
      context.stage === 'execution' &&
      prior.some(
        (row) =>
          row.status === Status.Failed && !context.reviewedFailures?.has(row),
      )
    ) {
      group.hold = 'priorTokenTransferFailed';
    }
    if (group.hold) group.remaining = 0;
    return group;
  });
}

// One read pool for the whole batch. Readers only collect evidence, never
// build or sign a transaction. The single consumer owns the signing queue.
export async function checkNativeSweeps(
  context: IContext,
  coins: IAsset[],
  consume: (coin: IAsset, check: ICheck) => Promise<'held' | 'proceed'>,
) {
  const { signal, stage, session, planId, reviewRequestId } = context;
  const started = Date.now();
  if (stage === 'execution') {
    // Review is not a lock on this source. Check again before entering the signer.
    await resolveBroadcasts(
      context,
      coins.flatMap((coin) => session.priorSweeps(coin)),
    );
  }
  const groups = new Set(groupChecks(coins, context));
  const completed: IAsset[] = [];
  let nativeBySource: Record<string, IAsset[]> | undefined;
  let wake: (() => void) | undefined;
  let closed = false;
  let reviewHeld = 0;
  let reverted = 0;
  const interrupted = () => wake?.();
  signal.addEventListener('abort', interrupted, { once: true });
  const active = (group: ICheck) =>
    !closed && !signal.aborted && groups.has(group) && group.remaining > 0;

  function applyConfirmedSweep(group: ICheck, evidence: IAsset) {
    // The next selection can use another ID from this scan or a restored session.
    // Prefer each ID's unpriced scan over its net payment or retained copy.
    nativeBySource ??= groupBy(
      uniqBy(
        [
          ...context.assets,
          ...session.retained.values(),
          ...session.history.values(),
          ...coins,
        ].filter((row) => row.isNative && row.isNativeMaxSweep),
        'id',
      ),
      sweepSourceKey,
    );
    const aliases = nativeBySource[sweepSourceKey(group.coin)] ?? [];
    const covered = aliases.filter(
      (row) => !session.broadcasts.hasNewNativeBalance(row),
    );
    completed.push(...session.completePriorSweeps(covered, evidence));
    return group.coins.every((coin) => session.completed(coin));
  }

  let remainingTokens = 0;
  for (const group of groups) {
    const confirmed = session.broadcasts.confirmedSweep(group.coin);
    if (confirmed && !signal.aborted && applyConfirmedSweep(group, confirmed)) {
      group.remaining = 0;
    } else if (active(group)) {
      remainingTokens += group.remainingTokens;
    }
  }
  // Coalesce receipts that settle together. Only the originating page
  // needs the count, never the transaction IDs or addresses.
  const notify = (remaining: number) => {
    if (reviewRequestId && !signal.aborted)
      appEventBus.emit(EAppEventBusNames.KeylessMigrationTokenConfirmations, {
        reviewRequestId,
        remaining,
      });
  };
  const reportWaiting =
    remainingTokens && reviewRequestId ? debounce(notify) : undefined;
  reportWaiting?.(remainingTokens);

  function record(
    group: ICheck,
    token: IAsset,
    receipt: IReceipt | 'unavailable',
  ) {
    if (!active(group)) return;
    if (
      receipt &&
      receipt !== 'unavailable' &&
      (receipt.reverted || (!token.isNative && stage === 'execution'))
    ) {
      session.broadcasts.settled(token);
    }
    if (receipt === 'unavailable') {
      group.hold ??= token.isNative
        ? 'priorNativeUnresolved'
        : 'priorTokenUnavailable';
    } else if (!receipt) {
      group.hold ??= token.isNative
        ? 'priorNativePending'
        : 'priorTokenPending';
    } else if (token.isNative && !receipt.reverted) {
      applyConfirmedSweep(group, token);
      session.broadcasts.recordConfirmedSweep(token);
    } else if (receipt.reverted) {
      // A failed sweep paid no recipient. A different target may make a
      // fresh approval, but never retry the old target's transfer.
      if (!token.isNative)
        session.reverted({
          ...token,
          errorMessage: ConfirmationError.Reverted,
        });
      // In review, consent to a revert can never waive a missing receipt
      // for another token at this source. Execution still holds on any revert.
      if (stage === 'execution') group.hold = 'priorTokenTransferFailed';
      else group.reverted = true;
      reverted += 1;
    } else if (receipt.block) {
      group.lastBlock = BigNumber.max(group.lastBlock ?? 0, receipt.block);
    }
    group.remaining -= 1;
    if (!token.isNative) {
      group.remainingTokens -= 1;
      remainingTokens -= 1;
      reportWaiting?.(remainingTokens);
    }
    if (!group.remaining) wake?.();
  }

  const waitForChange = (ms: number) =>
    resolveBeforeTimeout(
      new Promise<void>((resolve) => {
        wake = resolve;
      }),
      ms,
    );

  let status: 'completed' | 'error' = 'error';
  const stopReads = scheduleSweepReceipts({
    api: context.api,
    sources: groups,
    active,
    pollMs: POLL_MS,
    read: async (group, token) => {
      const receipt = await readTokenReceipt(context, group.coin, token).catch(
        () => 'unavailable' as const,
      );
      if (receipt === null && (stage === 'execution' || !token.isNative))
        return 'retry';
      record(group, token, receipt);
      return 'done';
    },
  });
  try {
    // Only time with no ready signer counts. More receipts may arrive while
    // the user is signing. Never grant another 15 seconds for each new group.
    let budget = stage === 'review' && !remainingTokens ? POLL_MS : MAX_IDLE_MS;
    while (groups.size && !signal.aborted) {
      if (budget <= 0) {
        for (const group of groups) {
          if (group.remaining) {
            group.hold ??= group.remainingTokens
              ? 'priorTokenPending'
              : 'priorNativePending';
            group.remaining = 0;
          }
        }
      }
      const next = Array.from(groups).find((group) => !group.remaining);
      if (next) {
        groups.delete(next);
        if (next.reverted) next.hold ??= 'priorTokenTransferFailed';
        for (const coin of next.coins) {
          if (signal.aborted) break;
          // eslint-disable-next-line no-await-in-loop
          const decision = await consume(coin, next);
          if (stage === 'review' && decision === 'held') reviewHeld += 1;
        }
      } else {
        const idle = Date.now();
        // eslint-disable-next-line no-await-in-loop
        await waitForChange(budget);
        wake = undefined;
        budget -= Math.max(0, Date.now() - idle);
      }
    }
    status = 'completed';
  } finally {
    closed = true;
    stopReads();
    reportWaiting?.cancel();
    // Fee and balance checks can continue after the last receipt.
    if (reportWaiting) notify(0);
    signal.removeEventListener('abort', interrupted);
    // An interrupted execution can retain coins that never reached consume.
    // A review instead counts only blocked selections, not existing reserves.
    const held =
      stage === 'execution'
        ? coins.filter((coin) => session.retained.has(coin.id)).length
        : reviewHeld;
    defaultLogger.wallet.keylessMigration.sweepConfirmationFinished({
      planId,
      stage,
      checked: coins.length,
      held,
      reverted,
      status: signal.aborted ? 'interrupted' : status,
      durationMs: Date.now() - started,
    });
  }
  return completed;
}

async function resolveBroadcasts(
  context: IContext,
  records: IProtectedBroadcast[],
  uncertain: IAsset[] = [],
  assertCurrent?: () => void,
) {
  const { session, api, signal } = context;
  const foreign = Array.from(new Set(records)).filter(
    (record) =>
      !record.result &&
      (record.token.isNative || !session.ownsBroadcast(record)),
  );
  const reconciled: IAsset[] = [];
  if (uncertain.length || foreign.length) {
    const review = createBroadcastReview(api.serviceSend, signal);
    const check = () => {
      if (!review.active())
        throw new OneKeyLocalError(ConfirmationError.Unavailable);
      assertCurrent?.();
    };
    try {
      // Only the shared pool starts provider calls. Waiting for each logical
      // result here also permits a new review to join an older physical read.
      await readBeforeDeadline(
        Promise.allSettled([
          ...foreign.map((record) =>
            session.broadcasts.resolve(
              record,
              api.serviceSend,
              check,
              review.wait,
            ),
          ),
          ...uncertain.map(async (row) => {
            check();
            const token = snapshotAsset(row);
            const accepted = await session.reconcile(
              token,
              api.serviceSend,
              check,
              review.wait,
            );
            check();
            if (accepted) reconciled.push(token);
            else {
              // Only an explicit NotBroadcast verdict permits ordinary failure consent.
              session.remember({
                ...token,
                failureReason: undefined,
                errorMessage: undefined,
              });
            }
          }),
        ]),
        signal,
      );
    } finally {
      review.close();
    }
  }
  return reconciled;
}

// A user-initiated review can resolve a lost response, never resend it.
// An unknown verdict (including a missing original record) stays protected.
export async function reviewSweepSources(
  context: IContext,
  selected: IAsset[],
  assertCurrent: () => void,
) {
  const { session } = context;
  const sources = new Set(selected.map(sweepSourceKey));
  const uncertain = [...session.history.values()].filter(
    (row) =>
      !row.isNative &&
      sources.has(sweepSourceKey(row)) &&
      session.isUncertain(row),
  );
  const shared = session.broadcasts.forSources(selected);
  const reconciled = await resolveBroadcasts(
    context,
    [...shared, ...selected.flatMap((coin) => session.priorSweeps(coin))],
    uncertain,
    assertCurrent,
  );
  assertCurrent();
  const blocked = new Map<string, IAsset>();
  // Both review paths need the same evidence, including local submissions
  // and txids recovered by the UUID lookup above.
  const completed = await checkNativeSweeps(
    context,
    selected,
    async (coin, { hold }) => {
      assertCurrent();
      if (session.completed(coin)) return 'proceed';
      const previous = session.retained.get(coin.id);
      const pendingSweep = session.priorSweeps(coin).length > 0;
      if (hold) {
        const row = heldSweep(coin, hold);
        if (pendingSweep || hold !== 'priorTokenTransferFailed')
          blocked.set(coin.id, row);
        session.retained.set(coin.id, row);
      } else if (previous?.status === Status.Skipped) {
        session.retained.set(coin.id, {
          ...snapshotAsset(coin),
          status: Status.Ready,
          nativeSkipReason: undefined,
          errorMessage: undefined,
        });
      }
      return blocked.has(coin.id) ? 'held' : 'proceed';
    },
  );
  assertCurrent();
  return {
    allowed: selected.filter(
      (coin) => !blocked.has(coin.id) && !session.completed(coin),
    ),
    blocked: selected.flatMap((coin) => blocked.get(coin.id) ?? []),
    // A recovered txid can already have reverted in this same review.
    reconciled: [...reconciled, ...completed].map((row) =>
      snapshotAsset(session.history.get(row.id) ?? row),
    ),
  };
}
