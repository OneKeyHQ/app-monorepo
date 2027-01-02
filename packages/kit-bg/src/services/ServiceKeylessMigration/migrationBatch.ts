import BigNumber from 'bignumber.js';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  computeApprovedMaxFee,
  isMigrationSponsored,
  isMigrationSubmitted,
  migrationFundingKey,
  migrationSpendable,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { getMigrationFeeOrder } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import { migrationNativeRisks } from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import { promiseAllSettledSlidingWindow } from '@onekeyhq/shared/src/utils/promiseAllSettledSlidingWindow';
import { PROMISE_CONCURRENCY_LIMIT } from '@onekeyhq/shared/src/utils/promiseUtils';
import type {
  IFeeInfoUnit,
  IGasAccountUiState,
} from '@onekeyhq/shared/types/fee';
import {
  type IKeylessMigrationAssetItem,
  type IKeylessMigrationNetworkIssue,
  type IKeylessMigrationPlan,
  type IMigrationApprovedFeeCap,
  type IMigrationExecutionRequest,
  type IMigrationNativeReview,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';

import {
  type IMigrationNativeScope,
  confirmedNativeItems,
} from './migrationNativeScope';
import {
  checkedSelection,
  confirmNativeReview,
  type freshMigrationSessions,
  snapshotAsset,
  validateTokenApproval,
} from './migrationSession';
import {
  getPostSweepHold,
  heldSweep,
  waitForSweepRead,
} from './migrationSweepChecks';

import type { INativeSweep } from './migrationExecution';
import type { IBackgroundApi } from '../../apis/IBackgroundApi';

export type IMigrationFeeQuote = {
  item: IKeylessMigrationAssetItem;
  feeInfoUnit?: IFeeInfoUnit;
  gasAccountUiState?: IGasAccountUiState;
  lockedUserNonce?: number;
  utxoMaxGrossAmount?: string;
};

export type IStoredMigrationPlanState = {
  plan: IKeylessMigrationPlan;
  // Keep the full scan available for Back, separate from executable items.
  preview?: IKeylessMigrationPlan;
  networkIssues?: IKeylessMigrationNetworkIssue[];
  selectedItemIds?: Set<string>;
  // Selection resets plan.isFeeEstimated, but a later pass can need a balance refresh.
  hasPriorEstimate?: boolean;
  sourceAssets: IKeylessMigrationAssetItem[];
  isExecuting: boolean;
  sessions: ReturnType<typeof freshMigrationSessions>;
  checkingNative?: { controller: AbortController; requestId?: string };
  nativeScope?: IMigrationNativeScope;
  review?: {
    native: IMigrationNativeReview;
    signOnly: boolean;
    reviewedFailures: ReadonlySet<IKeylessMigrationAssetItem>;
  };
  previewSignOnly?: boolean;
  execution?: {
    runItemIds: string[];
    items: IKeylessMigrationAssetItem[];
    retry: boolean;
    authorized: boolean;
    reservedFailedGasByGroup: Map<string, BigNumber>;
    startRequestId?: string;
    signOnly: boolean;
    includeNativeGasSweep: boolean;
    approvedRiskIds?: string[];
    reviewedFailures?: ReadonlySet<IKeylessMigrationAssetItem>;
  };
  confirmationController?: AbortController;
  pauseRequested?: boolean;
  cancelRequested: boolean;
};

export function sessionFor(
  state: IStoredMigrationPlanState,
  signOnly: boolean,
) {
  return signOnly ? state.sessions.simulation : state.sessions.live;
}

export function migrationLedgerView(
  sessions: IStoredMigrationPlanState['sessions'],
  signOnly: boolean | undefined,
) {
  const ledger = signOnly ? sessions.simulation : sessions.live;
  return {
    signOnly,
    hasModeHistory:
      !!platformEnv.isLocalDevelopmentBuild &&
      Object.values(sessions).some(
        ({ history, retained, feeChoices }) =>
          history.size || retained.size || feeChoices.size,
      ),
    previousItems: Array.from(ledger.history.values(), snapshotAsset),
    feeChoices: Array.from(ledger.feeChoices, ([id, checked]) => ({
      id,
      checked,
    })),
    retainedNative: Array.from(ledger.retained.values(), snapshotAsset),
  };
}

export function canReserveNative(item: IKeylessMigrationAssetItem) {
  return (
    item.isNative &&
    item.isNativeMaxSweep &&
    !!item.targetAddress &&
    (item.status === Status.Ready ||
      item.status === Status.NativeGasReserved) &&
    !!migrationSpendable(item)
  );
}

export function nativeSelection(
  state: IStoredMigrationPlanState,
  signOnly: boolean,
  ids: string[],
) {
  const session = sessionFor(state, signOnly);
  const candidates = new Map(
    Array.from(session.retained, ([id, item]) => [
      id,
      { ...item, status: Status.Ready },
    ]),
  );
  for (const item of state.plan.items) {
    if (canReserveNative(item)) candidates.set(item.id, item);
  }
  return checkedSelection(
    [...candidates.values()],
    ids,
    (item) => !session.completed(item) && canReserveNative(item),
  );
}

export async function prepareNativeTransfers({
  session,
  selected,
  signal,
  assets,
  api,
  risksOnly,
  readNativeBalance,
  prepare,
  assertCurrent,
}: {
  session: ReturnType<typeof sessionFor>;
  selected: IKeylessMigrationAssetItem[];
  signal: AbortSignal;
  assets: IKeylessMigrationAssetItem[];
  api: IBackgroundApi;
  risksOnly?: boolean;
  readNativeBalance: (item: IKeylessMigrationAssetItem) => Promise<BigNumber>;
  prepare: (
    item: IKeylessMigrationAssetItem,
    balance: BigNumber,
  ) => Promise<INativeSweep>;
  assertCurrent: () => void;
}) {
  const send: IKeylessMigrationAssetItem[] = [];
  const reconciled: IKeylessMigrationAssetItem[] = [];
  const blocked: IKeylessMigrationAssetItem[] = [];
  const inventory = risksOnly
    ? new Map(assets.map((asset) => [asset.id, asset]))
    : undefined;
  const checkItem = async (item: IKeylessMigrationAssetItem) => {
    assertCurrent();
    if (!risksOnly && session.isUncertain(item)) {
      // A previously submitted sweep may already have emptied this account.
      try {
        const accepted = await waitForSweepRead(
          session.reconcile(item, api.serviceSend, assertCurrent),
          signal,
        );
        assertCurrent();
        if (accepted) {
          reconciled.push(snapshotAsset(item));
          return;
        }
      } catch {
        assertCurrent();
        blocked.push({
          ...snapshotAsset(item),
          status: Status.Failed,
          failureReason: 'uncertain',
          nativeSkipReason: 'priorNativeUnresolved',
        });
        return;
      }
      assertCurrent();
    }
    // Risk review opens the unpriced inventory, which can differ from the
    // retained row after fees. It must not start a new fee estimate.
    const balance = inventory
      ? new BigNumber(
          inventory.get(item.id)?.balanceParsed ?? item.balanceParsed,
        )
      : await waitForSweepRead(readNativeBalance(item), signal).catch(
          () => undefined,
        );
    assertCurrent();
    if (!balance) {
      blocked.push(heldSweep(item, 'nativeBalanceUnavailable'));
      return;
    }
    const held = await getPostSweepHold(
      api,
      session.broadcasts,
      item,
      balance,
      signal,
    );
    assertCurrent();
    if (held) {
      if (risksOnly) session.retained.set(item.id, held);
      blocked.push(held);
      return;
    }
    if (risksOnly) {
      send.push(snapshotAsset(item));
      return;
    }
    let sweep: INativeSweep;
    try {
      sweep = await waitForSweepRead(prepare(item, balance), signal);
    } catch {
      assertCurrent();
      blocked.push({
        ...snapshotAsset(item),
        status: Status.FeeEstimateFailed,
      });
      return;
    }
    assertCurrent();
    if (new BigNumber(sweep.amount).gt(0)) {
      send.push(snapshotAsset(sweep.item));
    } else {
      blocked.push({
        ...snapshotAsset(sweep.item),
        status: Status.NativeGasReserved,
        nativeSkipReason: 'nativeBalanceBelowFee',
      });
    }
  };
  await promiseAllSettledSlidingWindow(
    selected.map((item) => () => checkItem(item)),
    { concurrency: PROMISE_CONCURRENCY_LIMIT },
  );
  assertCurrent();
  // Eligibility is independent per source. Completion time must not change
  // the order the user reviewed or the sequence of later signatures.
  const order = new Map(selected.map((item, index) => [item.id, index]));
  for (const rows of [send, blocked, reconciled]) {
    rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }
  const review = session.makeReview(send, blocked, assets);
  if (reconciled.length) review.reconciled = reconciled;
  return review;
}

type IExecution = NonNullable<IStoredMigrationPlanState['execution']>;

function freezeApprovedFeeCaps(
  items: IKeylessMigrationAssetItem[],
  approvedFeeCaps?: Record<string, IMigrationApprovedFeeCap>,
) {
  for (const item of items) {
    const backendSponsored = isMigrationSponsored(item);
    const fallbackCap = computeApprovedMaxFee(item);
    const backendMaxStr = backendSponsored
      ? '0'
      : (item.approvedMaxFeeNative ?? fallbackCap?.approvedMaxFeeNative);
    const backendMax = new BigNumber(backendMaxStr ?? '');
    if (!backendMax.isFinite() || backendMax.isNegative()) {
      throw new OneKeyLocalError('Missing migration fee cap.');
    }
    if (approvedFeeCaps) {
      const clientCap = approvedFeeCaps[item.id];
      if (!clientCap) {
        throw new OneKeyLocalError(
          'Missing approved fee cap. Review the network fee again.',
        );
      }
      if (clientCap.sponsored && !backendSponsored) {
        throw new OneKeyLocalError(
          'Fee sponsorship changed. Review the network fee again.',
        );
      }
      const clientMax = clientCap.sponsored
        ? new BigNumber(0)
        : new BigNumber(clientCap.maxFeeNative);
      if (
        !clientMax.isFinite() ||
        clientMax.isNegative() ||
        clientMax.gt(backendMax)
      ) {
        throw new OneKeyLocalError(
          'Approved fee cap exceeded. Review the network fee again.',
        );
      }
      item.approvedMaxFeeNative = clientMax.toFixed();
    } else {
      item.approvedMaxFeeNative = backendMax.toFixed();
      item.approvedMaxFeeFiat ??= fallbackCap?.approvedMaxFeeFiat;
    }
  }
}

// Freeze one explicit set of transfers. A pause can resume that same set,
// but neither a retry nor a selection change can extend its authorization.
// Starting from the fee review temporarily replaces the selected tokens and
// reserves their native coins. Only those choices are provisional. Never roll
// back submissions, reconciled receipts, fee debits or native confirmations.
export function captureMigrationSelection(
  state: IStoredMigrationPlanState,
  signOnly: boolean,
) {
  const session = sessionFor(state, signOnly);
  const tokens = [...session.currentTokenIds];
  const retained = [...session.retained];
  const { execution, previewSignOnly } = state;
  return () => {
    state.execution = execution;
    state.previewSignOnly = previewSignOnly;
    session.currentTokenIds.clear();
    for (const id of tokens) session.currentTokenIds.add(id);
    session.retained.clear();
    for (const [id, item] of retained) session.retained.set(id, item);
  };
}

export function beginMigrationBatch(
  state: IStoredMigrationPlanState,
  request: IMigrationExecutionRequest,
  retry: boolean,
): IExecution {
  const {
    includeNativeGasSweep,
    selectedItemIds = [],
    approvedRiskIds,
    approvedFeeCaps,
  } = request;
  const signOnly = request.signOnly !== false;
  if (signOnly && !platformEnv.isLocalDevelopmentBuild) {
    throw new OneKeyLocalError(
      'Simulation requires a local development build.',
    );
  }
  const session = sessionFor(state, signOnly);
  const previous = state.execution;
  if (state.pauseRequested) {
    if (
      !previous ||
      retry ||
      state.cancelRequested ||
      previous.signOnly !== signOnly ||
      previous.includeNativeGasSweep !== includeNativeGasSweep ||
      (selectedItemIds.length &&
        (selectedItemIds.length !== previous.runItemIds.length ||
          !previous.runItemIds.every((id) => selectedItemIds.includes(id))))
    ) {
      throw new OneKeyLocalError('Migration selection changed');
    }
    return previous;
  }
  if (!state.plan.isFeeEstimated)
    throw new OneKeyLocalError('Estimate network fees first.');
  if (
    (previous && previous.signOnly !== signOnly) ||
    (retry && (includeNativeGasSweep || !previous))
  ) {
    throw new OneKeyLocalError(
      'Migration mode changed. Review the transfer again.',
    );
  }
  let items: IKeylessMigrationAssetItem[];
  let reviewedFailures: IExecution['reviewedFailures'];
  if (includeNativeGasSweep) {
    if (state.nativeScope) {
      items = confirmedNativeItems(state, session, request);
      reviewedFailures = state.nativeScope.reviewedFailures;
    } else {
      const review = confirmNativeReview(
        state.review?.signOnly === signOnly ? state.review.native : undefined,
        request,
      );
      if (review.send.some((row) => session.completed(row)))
        throw new OneKeyLocalError('Transfer already submitted');
      items = review.send.map(snapshotAsset);
      reviewedFailures = state.review?.reviewedFailures;
    }
    // Keep every approved coin until the signer has actually submitted it.
    for (const item of items) {
      if (!session.retained.has(item.id))
        session.retained.set(item.id, snapshotAsset(item));
    }
  } else {
    if (request.nativeConfirmation)
      throw new OneKeyLocalError('Invalid native confirmation');
    const selected = checkedSelection(
      retry ? [...session.history.values()] : state.plan.items,
      selectedItemIds,
      (row) => {
        if (session.completed(row) || !row.targetAddress) return false;
        if (retry) return !row.isNative && row.status === Status.Failed;
        return row.isNative
          ? canReserveNative(row)
          : row.status === Status.Ready;
      },
    );
    validateTokenApproval(selected, approvedRiskIds);
    items = selected.filter((row) => !row.isNative).map((row) => ({ ...row }));
    if (!items.length)
      throw new OneKeyLocalError('Confirm native transfers separately.');
    if (!retry) {
      session.currentTokenIds.clear();
      for (const item of items) session.currentTokenIds.add(item.id);
      for (const item of state.plan.items)
        if (item.isNative) session.retained.delete(item.id);
    }
    for (const row of selected) {
      if (row.isNative) session.retained.set(row.id, snapshotAsset(row));
    }
  }
  freezeApprovedFeeCaps(items, approvedFeeCaps);
  state.review = undefined;
  state.previewSignOnly = signOnly;
  const queue = getMigrationFeeOrder(items);
  return {
    signOnly,
    includeNativeGasSweep,
    items: queue,
    retry,
    authorized: false,
    reservedFailedGasByGroup: new Map(),
    startRequestId: request.startRequestId,
    runItemIds: queue.map((row) => row.id),
    approvedRiskIds,
    reviewedFailures,
  };
}

export function getBatchSnapshot(
  state: IStoredMigrationPlanState,
  execution: IExecution,
  active = false,
) {
  const session = sessionFor(state, execution.signOnly);
  const byId = new Map(
    state.plan.items.map((row) => [
      row.id,
      { ...row, excludedFromRun: true } as IKeylessMigrationAssetItem,
    ]),
  );
  for (const row of session.history.values()) {
    if (
      isMigrationSubmitted(row) ||
      session.currentTokenIds.has(row.id) ||
      session.retained.has(row.id)
    )
      byId.set(row.id, row);
  }
  for (const row of execution.items) {
    // A receipt or a resolved broadcast can supersede the last run's result.
    // While a retry is active, keep its live progress instead.
    if (!session.completed(row)) {
      const settledToken =
        !row.isNative &&
        (isMigrationSubmitted(row) || row.status === Status.Failed);
      const latest = settledToken ? session.history.get(row.id) : undefined;
      byId.set(row.id, latest ?? row);
    }
  }
  const items = [...byId.values()].map((row) => {
    if (!row.excludedFromRun || isMigrationSubmitted(row))
      return snapshotAsset(row);
    const retained = session.retained.has(row.id) && row.isNative;
    return snapshotAsset({
      ...row,
      status: row.status === Status.Ready ? Status.Skipped : row.status,
      nativeSkipReason: retained ? 'keptByUser' : row.nativeSkipReason,
    });
  });
  const activeNativeIds = new Set(
    execution.items
      .filter(
        (item) =>
          item.isNative &&
          item.status !== Status.Failed &&
          item.status !== Status.Skipped &&
          !state.cancelRequested &&
          !state.pauseRequested &&
          active,
      )
      .map((item) => item.id),
  );
  const uncertainSources = new Set(
    Array.from(session.history.values())
      .filter((row) => !row.isNative && row.failureReason === 'uncertain')
      .map(migrationFundingKey),
  );
  const retainedNative = Array.from(session.retained.values(), (item) =>
    uncertainSources.has(migrationFundingKey(item)) ||
    session.broadcasts.hasUnknown(item)
      ? heldSweep(item, 'priorTokenUnresolved')
      : snapshotAsset(item),
  ).filter((item) => !activeNativeIds.has(item.id));
  const reservedHintCounts: {
    reason: 'unselected' | 'failed';
    count: number;
  }[] = [];
  if (retainedNative.length) {
    const left = migrationNativeRisks(
      retainedNative,
      session.nativeAssets(state),
      session.history,
      session.currentTokenIds,
    );
    if (left.omitted.length)
      reservedHintCounts.push({
        reason: 'unselected',
        count: left.omitted.length,
      });
    if (left.failed.length)
      reservedHintCounts.push({ reason: 'failed', count: left.failed.length });
  }
  return {
    items,
    runItemIds: execution.runItemIds,
    ...(execution.authorized &&
    execution.startRequestId &&
    !state.cancelRequested
      ? { authorizedRequestId: execution.startRequestId }
      : undefined),
    retainedNative,
    reservedHintCounts,
  };
}
