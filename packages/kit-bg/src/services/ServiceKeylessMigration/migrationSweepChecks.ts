import BigNumber from 'bignumber.js';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { isMigrationSubmitted } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { resolveBeforeTimeout } from '@onekeyhq/shared/src/utils/timerUtils';
import {
  EKeylessMigrationConfirmationError as ConfirmationError,
  type IKeylessMigrationAssetItem as IAsset,
  type IMigrationSweepHold,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';

import { readEvmReceipt } from './evmSweepConfirmation';
import {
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
  tokens: IAsset[];
  remaining: number;
  lastBlock?: BigNumber;
  hold?: IMigrationSweepHold;
};

type IContext = {
  api: IBackgroundApi;
  planId: string;
  session: MigrationSession;
  signal: AbortSignal;
  stage: 'review' | 'execution';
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

async function readTokenReceipt(
  { api, signal }: IContext,
  native: IAsset,
  token: IAsset,
): Promise<IReceipt> {
  if (networkUtils.isEvmNetwork(token)) {
    return readEvmReceipt({ backgroundApi: api, native, signal }, token);
  }
  return readNonEvmReceipt(api, token);
}

export function heldSweep(coin: IAsset, reason: IMigrationSweepHold): IAsset {
  const errors = {
    priorTokenTransferFailed: ConfirmationError.Reverted,
    priorTokenPending: ConfirmationError.Timeout,
    priorTokenUnavailable: ConfirmationError.Unavailable,
    priorTokenUnresolved: ConfirmationError.Unavailable,
    nativeBalanceUnavailable: ConfirmationError.BalanceUnavailable,
  };
  return {
    ...snapshotAsset(coin),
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
  return coins.map((coin): ICheck => {
    const prior = bySource.get(sweepSourceKey(coin)) ?? [];
    const tokens = prior.filter(isMigrationSubmitted);
    const group: ICheck = { coin, tokens, remaining: tokens.length };
    if (
      prior.some(
        (row) =>
          row.failureReason === 'uncertain' || context.session.isUncertain(row),
      )
    ) {
      group.hold = 'priorTokenUnresolved';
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
  consume: (group: ICheck) => Promise<'held' | 'proceed'>,
) {
  const { signal, stage, session, planId } = context;
  const started = Date.now();
  const groups = new Set(groupChecks(coins, context));
  let wake: (() => void) | undefined;
  let closed = false;
  let reviewHeld = 0;
  let reverted = 0;
  const interrupted = () => wake?.();
  signal.addEventListener('abort', interrupted, { once: true });
  const active = (group: ICheck) =>
    !closed && !signal.aborted && groups.has(group) && group.remaining > 0;

  function record(
    group: ICheck,
    token: IAsset,
    receipt: IReceipt | 'unavailable',
  ) {
    if (!active(group)) return;
    if (
      receipt &&
      receipt !== 'unavailable' &&
      (receipt.reverted || stage === 'execution')
    ) {
      session.broadcasts.settled(token);
    }
    if (receipt === 'unavailable') group.hold ??= 'priorTokenUnavailable';
    else if (!receipt) group.hold ??= 'priorTokenPending';
    else if (receipt.reverted) {
      session.reverted({ ...token, errorMessage: ConfirmationError.Reverted });
      group.hold = 'priorTokenTransferFailed';
      reverted += 1;
    } else if (receipt.block) {
      group.lastBlock = BigNumber.max(group.lastBlock ?? 0, receipt.block);
    }
    group.remaining -= 1;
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
      if (receipt === null && stage === 'execution') return 'retry';
      record(group, token, receipt);
      return 'done';
    },
  });
  try {
    // Only time with no ready signer counts. More receipts may arrive while
    // the user is signing. Never grant another 15 seconds for each new group.
    let budget = stage === 'review' ? POLL_MS : MAX_IDLE_MS;
    while (groups.size && !signal.aborted) {
      if (budget <= 0) {
        for (const group of groups) {
          if (group.remaining) {
            group.hold ??= 'priorTokenPending';
            group.remaining = 0;
          }
        }
      }
      const next = Array.from(groups).find((group) => !group.remaining);
      if (next) {
        groups.delete(next);
        // Review can allow a first pending receipt, while execution can
        // discover a balance problem only after every receipt succeeded.
        // eslint-disable-next-line no-await-in-loop
        const decision = await consume(next);
        if (stage === 'review' && decision === 'held') reviewHeld += 1;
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
}

// A user-initiated review can resolve a lost response, never resend it.
// An unknown verdict (including a missing original record) stays protected.
export async function reviewSweepSources(
  context: IContext,
  selected: IAsset[],
  risksOnly: boolean,
  assertCurrent: () => void,
) {
  const { session, api, signal } = context;
  const sources = new Set(selected.map(sweepSourceKey));
  const uncertain = [...session.history.values()].filter(
    (row) =>
      !row.isNative &&
      sources.has(sweepSourceKey(row)) &&
      session.isUncertain(row),
  );
  const foreign = session.broadcasts
    .forSources(selected)
    .filter((record) => !record.result && !session.ownsBroadcast(record));
  const reconciled: IAsset[] = [];
  if (uncertain.length || foreign.length) {
    const review = createBroadcastReview(api.serviceSend, signal);
    const check = () => {
      if (!review.active())
        throw new OneKeyLocalError(ConfirmationError.Unavailable);
      assertCurrent();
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
    assertCurrent();
  }
  const blocked = new Map<string, IAsset>();
  const unresolved = new Set(
    [...session.history.values()]
      .filter(
        (row) =>
          !row.isNative &&
          (session.isUncertain(row) || row.failureReason === 'uncertain'),
      )
      .map(sweepSourceKey),
  );
  const checks = risksOnly
    ? selected
    : selected.filter(
        (coin) =>
          unresolved.has(sweepSourceKey(coin)) ||
          session.broadcasts.hasUnknown(coin),
      );
  if (checks.length) {
    await checkNativeSweeps(context, checks, async ({ coin, hold }) => {
      assertCurrent();
      const previous = session.retained.get(coin.id);
      // An ordinary broadcast can still settle during review and signing of
      // other coins. After a timeout, avoid another trip through selection
      // until Continue finds a result. An unknown broadcast never enters here.
      if (hold === 'priorTokenPending' && !previous?.nativeSkipReason)
        return 'proceed';
      // If the first lookup already reveals a revert, include it in the new
      // risk review. Only the user can approve leaving that token behind.
      if (hold) {
        const row = heldSweep(coin, hold);
        if (hold !== 'priorTokenTransferFailed') blocked.set(coin.id, row);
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
    });
    assertCurrent();
  }
  return {
    allowed: selected.filter((coin) => !blocked.has(coin.id)),
    blocked: selected.flatMap((coin) => blocked.get(coin.id) ?? []),
    reconciled,
  };
}
