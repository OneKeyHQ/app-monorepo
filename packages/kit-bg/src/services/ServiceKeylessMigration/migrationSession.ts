import BigNumber from 'bignumber.js';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  computeApprovedMaxFee,
  isMigrationSponsored,
  isMigrationSubmitted,
  migrationFeeRisk,
  migrationFundingKey,
  migrationSelfPay,
} from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { migrationNativeRisks } from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import {
  type IKeylessMigrationAssetItem as IAsset,
  type IKeylessMigrationChainPlan,
  type IKeylessMigrationPlan,
  type IMigrationExecutionRequest,
  type IMigrationNativeReview,
  EKeylessMigrationItemStatus as Status,
} from '@onekeyhq/shared/types/keylessMigration';

import { ESignedTxBroadcastStatus } from '../../vaults/types';

import {
  type IProtectedBroadcast,
  type IWaitForLookup,
  MigrationBroadcastProtection,
} from './migrationBroadcastProtection';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

export function snapshotAsset({
  gasAccountQuote: _privateQuote,
  ...item
}: IAsset): IAsset {
  return item;
}

export function snapshotPlan(plan: IKeylessMigrationPlan) {
  return {
    ...plan,
    items: plan.items.map(snapshotAsset),
    chains: plan.chains.map((chain) => ({
      ...chain,
      items: chain.items.map(snapshotAsset),
    })),
  };
}

export function checkedSelection(
  items: IAsset[],
  ids: string[],
  canPick: (item: IAsset) => boolean,
) {
  const wanted = new Set(ids);
  const matches = items.filter((item) => wanted.has(item.id) && canPick(item));
  if (
    !wanted.size ||
    wanted.size !== ids.length ||
    matches.length !== wanted.size
  ) {
    throw new OneKeyLocalError('Invalid migration selection');
  }
  return matches;
}

export function validateTokenApproval(
  items: IAsset[],
  approved: string[] = [],
) {
  const allowed = new Set(approved);
  if (
    items.some(
      (row) => !row.isNative && migrationFeeRisk(row) && !allowed.has(row.id),
    )
  ) {
    throw new OneKeyLocalError(
      'Review the transfer value and network fee again.',
    );
  }
}

export function confirmNativeReview(
  review: IMigrationNativeReview | undefined,
  request: IMigrationExecutionRequest,
) {
  const approval = request.nativeConfirmation;
  if (
    !review ||
    !approval ||
    approval.reviewId !== review.id ||
    !review.required.every((check) => approval.checks.includes(check)) ||
    !review.send.length ||
    review.send.length !== request.selectedItemIds?.length ||
    !review.send.every((item) => request.selectedItemIds?.includes(item.id))
  ) {
    throw new OneKeyLocalError('Confirm the native transfers before signing.');
  }
  return review;
}

type IAttempt = {
  uuid: string;
  source: IAsset;
  coveredBalances?: string[];
  sequence?: number;
  uncertain: boolean;
  protection?: IProtectedBroadcast;
};
export function sameDestinationAndAsset(left: IAsset, right: IAsset) {
  return (
    left.sourceWalletId === right.sourceWalletId &&
    left.sourceAccountId === right.sourceAccountId &&
    left.networkId === right.networkId &&
    left.sourceAddress === right.sourceAddress &&
    left.targetAccountId === right.targetAccountId &&
    left.targetAddress === right.targetAddress &&
    left.tokenAddress === right.tokenAddress &&
    left.isNative === right.isNative
  );
}

// Per migration, never per screen or estimate. Signed payloads belong to
// ServiceSend's durable broadcast records, not to the UI or this ledger.
export class MigrationSession {
  constructor(readonly broadcasts = new MigrationBroadcastProtection()) {}

  readonly feeChoices = new Map<string, boolean>();
  readonly history = new Map<string, IAsset>();
  readonly currentTokenIds = new Set<string>();
  readonly retained = new Map<string, IAsset>();
  private retainedChains: IKeylessMigrationChainPlan[] = [];
  readonly lastNonceByGroup = new Map<string, number>();
  private readonly attempts = new Map<string, IAttempt>();
  private readonly paid = new Map<
    string,
    { amount: BigNumber; last: IAsset }
  >();

  get submitted() {
    return [...this.history.values()].filter(isMigrationSubmitted);
  }

  // A follow-up scan can cover only the remaining networks. Carry the
  // original, unpriced rows for retained coins and their sibling tokens.
  keepRetainedChains(preview: IKeylessMigrationPlan) {
    this.retainedChains = this.retained.size
      ? this.nativeChains(preview).filter((chain) =>
          chain.items.some((row) => row.isNative && this.retained.has(row.id)),
        )
      : [];
  }

  nativeChains(preview: IKeylessMigrationPlan) {
    if (!this.retainedChains.length) return preview.chains;
    const chains = new Map(
      this.retainedChains.map((chain) => [chain.groupKey, chain]),
    );
    for (const chain of preview.chains) chains.set(chain.groupKey, chain);
    return [...chains.values()];
  }

  nativeAssets({
    preview,
    sourceAssets,
  }: {
    preview?: IKeylessMigrationPlan;
    sourceAssets: IAsset[];
  }) {
    if (!preview || !this.retainedChains.length)
      return preview?.items ?? sourceAssets;
    return this.nativeChains(preview).flatMap((chain) => chain.items);
  }

  previousNonce(item: IAsset) {
    const local = this.lastNonceByGroup.get(migrationFundingKey(item));
    const shared = this.broadcasts.lastSequence(item);
    return shared === undefined ? local : Math.max(shared, local ?? 0);
  }

  completed(item: IAsset) {
    const old = this.history.get(item.id);
    return !!old && isMigrationSubmitted(old);
  }

  attempt(item: IAsset): IAttempt {
    const existing = this.attempts.get(item.id);
    if (existing) {
      const amountChanged = !new BigNumber(existing.source.balanceParsed).eq(
        item.balanceParsed,
      );
      if (
        existing.uncertain ||
        !sameDestinationAndAsset(existing.source, item) ||
        (amountChanged && !item.isNativeMaxSweep)
      ) {
        throw new OneKeyLocalError(
          'Migration transfer changed. Review it again.',
        );
      }
      if (!amountChanged) {
        existing.source = snapshotAsset(item);
        return existing;
      }
      // A separately approved Max sweep may have a new balance after a
      // rejected signature. Never associate the new amount with the old UUID.
    }
    const attempt = {
      uuid: generateUUID(),
      source: snapshotAsset(item),
      uncertain: false,
    };
    this.attempts.set(item.id, attempt);
    return attempt;
  }

  isUncertain(item: IAsset) {
    return !!this.attempts.get(item.id)?.uncertain;
  }

  ownsBroadcast(record: IProtectedBroadcast) {
    return this.attempts.get(record.token.id)?.protection === record;
  }

  priorSweeps(coin: IAsset) {
    // An attempt on this exact row already follows the normal retry path.
    // A new scan can represent the same address with a different row ID.
    return this.broadcasts
      .nativeSweeps(coin)
      .filter(
        (record) => record.token.id !== coin.id || !this.ownsBroadcast(record),
      );
  }

  completePriorSweeps(coins: IAsset[], evidence: IAsset) {
    // Keep the original payment separate from this target and its fresh balance.
    const completed: IAsset[] = [];
    for (const coin of coins) {
      if (!this.completed(coin)) {
        const row = {
          ...evidence,
          id: coin.id,
          sourceWalletId: coin.sourceWalletId,
          sourceAccountId: coin.sourceAccountId,
          sourceAccountName: coin.sourceAccountName,
          sourceAddress: coin.sourceAddress,
        };
        this.history.set(coin.id, row);
        completed.push(row);
        this.retained.delete(coin.id);
        this.attempts.delete(coin.id);
      }
    }
    return completed;
  }

  // Explicit retry or native review only. Never infer rejection from a missing txid, a
  // lower balance, a timeout or an unavailable lookup.
  async reconcile(
    item: IAsset,
    service: IBackgroundApi['serviceSend'],
    assertCurrent?: () => void,
    wait?: IWaitForLookup,
  ) {
    const previous = this.attempts.get(item.id);
    if (!previous?.uncertain) return false;
    const verdict = previous.protection
      ? await this.broadcasts.resolve(
          previous.protection,
          service,
          assertCurrent,
          wait,
        )
      : await this.broadcasts.lookup(
          previous.uuid,
          previous.source,
          service,
          wait,
        );
    assertCurrent?.();
    if (this.attempts.get(item.id) !== previous)
      throw new OneKeyLocalError('Migration attempt changed.');
    const txid = verdict.txid?.trim() || undefined;
    if (verdict.status === ESignedTxBroadcastStatus.Broadcast && txid) {
      if (previous.sequence !== undefined) {
        const key = migrationFundingKey(item);
        this.lastNonceByGroup.set(
          key,
          Math.max(previous.sequence, this.lastNonceByGroup.get(key) ?? 0),
        );
      }
      Object.assign(item, previous.source, {
        status: Status.Succeeded,
        txid,
        errorMessage: undefined,
        failureReason: undefined,
      });
      this.remember(item);
      return true;
    }
    if (verdict.status !== ESignedTxBroadcastStatus.NotBroadcast)
      throw new OneKeyLocalError('Previous broadcast is unresolved.');
    this.attempts.delete(item.id);
    return false;
  }

  remember(item: IAsset) {
    if (this.completed(item)) return;
    const attempt = this.attempts.get(item.id);
    if (
      (!item.isNative || item.isNativeMaxSweep) &&
      attempt &&
      ((item.status === Status.Failed && attempt.uncertain) ||
        (item.status === Status.Succeeded && item.txid?.trim()))
    ) {
      attempt.protection ??= this.broadcasts.track(
        attempt.uuid,
        item,
        attempt.sequence,
        attempt.coveredBalances,
      );
    }
    if (isMigrationSubmitted(item)) {
      if (item.status === Status.Succeeded && attempt?.sequence !== undefined)
        this.broadcasts.recordSequence(item, attempt.sequence);
      const key = migrationFundingKey(item);
      const fee = migrationSelfPay(item) ?? new BigNumber(0);
      const debit = fee.plus(item.isNative ? item.balanceParsed : 0);
      if (debit.gt(0)) {
        this.paid.set(key, {
          amount: debit.plus(this.paid.get(key)?.amount ?? 0),
          last: snapshotAsset(item),
        });
      }
      this.retained.delete(item.id);
      this.attempts.delete(item.id);
    }
    if (isMigrationSubmitted(item) || item.status === Status.Failed) {
      this.history.set(item.id, snapshotAsset(item));
      if (item.isNative && item.status === Status.Failed)
        this.retained.set(item.id, snapshotAsset(item));
    }
  }

  reverted(item: IAsset) {
    // A receipt recovered from another target can refer to the same asset
    // as a newer local transfer. Keep it as a separate, non-retryable risk
    // without replacing the local submission or its current attempt.
    const current = this.history.get(item.id);
    if (current && current.txid !== item.txid) {
      const id = generateUUID();
      this.history.set(id, {
        ...snapshotAsset(item),
        id,
        status: Status.Failed,
        excludedFromRun: true,
      });
      return;
    }
    if (!item.excludedFromRun) this.currentTokenIds.add(item.id);
    // A matching on-chain revert has consumed this attempt. A future
    // user-authorized send must not replay the reverted transaction.
    this.history.set(item.id, {
      ...snapshotAsset(item),
      status: Status.Failed,
    });
    this.attempts.delete(item.id);
  }

  // Keep the actual immutable ledger entries in the background. A retry or
  // revert replaces an entry, invalidating consent even for the same token ID.
  reviewedFailures(review: IMigrationNativeReview) {
    const approved = new Set<IAsset>();
    for (const token of review.failed) {
      const record = this.history.get(token.id);
      if (
        record?.status === Status.Failed &&
        record.failureReason !== 'uncertain'
      ) {
        approved.add(record);
      }
    }
    return approved;
  }

  available(item: IAsset, initial: string) {
    return BigNumber.maximum(
      0,
      new BigNumber(initial).minus(
        this.paid.get(migrationFundingKey(item))?.amount ?? 0,
      ),
    );
  }

  fundingDebit(item: IAsset) {
    return this.paid.get(migrationFundingKey(item));
  }

  refreshBalance(item: IAsset, verifyAgain: boolean) {
    const key = migrationFundingKey(item);
    const debit = this.paid.get(key);
    // Keep the transaction as a reference until the balance provider
    // catches up. The verified balance already accounts for its fee.
    if (verifyAgain && debit) debit.amount = new BigNumber(0);
    else this.paid.delete(key);
  }

  makeReview(
    send: IAsset[],
    blocked: IAsset[],
    all: IAsset[],
  ): IMigrationNativeReview {
    const { omitted, failed, required } = migrationNativeRisks(
      send,
      all,
      this.history,
    );
    return {
      id: generateUUID(),
      send: send.map(snapshotAsset),
      blocked: blocked.map(snapshotAsset),
      omitted: omitted.map(snapshotAsset),
      failed: failed.map(snapshotAsset),
      required,
      feeEstimatedAt: Date.now(),
    };
  }
}

export function freshMigrationSessions(
  broadcasts?: MigrationBroadcastProtection,
) {
  return {
    live: new MigrationSession(broadcasts),
    simulation: new MigrationSession(),
  };
}

// One migration can scan more networks, return to a prior step, or build a
// new preview. Preserve the ledger across these plan IDs, never across wallets.
type IFlowPlan = {
  sourceWalletId: string;
  targetWalletId: string;
  targetIndexedAccountId?: string;
};
type IFlowHistory = {
  sessions: ReturnType<typeof freshMigrationSessions>;
  previewSignOnly?: boolean;
};
export function createMigrationHistory() {
  const byTarget = new Map<string, IFlowHistory>();
  // Broadcasts and confirmed sweeps outlive the target-specific UI history.
  const broadcasts = new MigrationBroadcastProtection();
  const freshSessions = () => freshMigrationSessions(broadcasts);
  const key = (plan: IFlowPlan) =>
    [
      plan.sourceWalletId,
      plan.targetWalletId,
      plan.targetIndexedAccountId ?? '',
    ].join('|');
  return {
    broadcasts,
    freshSessions,
    keep(
      plan: IKeylessMigrationPlan,
      { sessions, previewSignOnly }: IFlowHistory,
    ) {
      for (const session of Object.values(sessions))
        session.keepRetainedChains(plan);
      byTarget.set(key(plan), { sessions, previewSignOnly });
    },
    restore(plan: IKeylessMigrationPlan): IFlowHistory {
      const saved = byTarget.get(key(plan));
      if (!saved) return { sessions: freshSessions() };
      const { live } = saved.sessions;
      for (const coin of plan.items.filter(
        (row) => row.isNative && live.completed(row),
      )) {
        // Row IDs are stable across scans. Reopen only the native row.
        // The source-wide broadcast and its receipt still gate the review.
        const old = live.history.get(coin.id);
        const latest = broadcasts.latestSweep(coin)?.token;
        if (
          broadcasts.hasNewNativeBalance(coin) ||
          (latest && latest.txid !== old?.txid)
        ) {
          live.history.delete(coin.id);
          if (
            live.fundingDebit(coin)?.last.isNative &&
            broadcasts.confirmedSweep(coin)
          )
            live.refreshBalance(coin, false);
        }
      }
      return saved;
    },
    clear: () => byTarget.clear(),
  };
}

export function resetMigrationQuote(item: IAsset): IAsset {
  return {
    ...item,
    payer: 'user',
    gasAccountQuote: undefined,
    sponsoredFee: undefined,
    usesTronEnergySubsidy: undefined,
    estimatedFeeFiat: undefined,
    estimatedFeeNative: undefined,
    estimatedFeeSymbol: undefined,
    fixedFeeNative: undefined,
    approvedMaxFeeNative: undefined,
    approvedMaxFeeFiat: undefined,
    approvedGrossBalance: undefined,
    feeEstimatedAt: undefined,
    requiredEmergencyNativeGasAmount: undefined,
    failureReason: undefined,
    errorMessage: undefined,
    status: Status.Ready,
    txid: undefined,
    excludedFromRun: undefined,
  };
}

export function reviewNativeAmount(
  item: IAsset,
  amount: string,
  feeNative: string | undefined,
  unitPrice?: string | number,
  options?: {
    grossBalance?: string;
    feeDecimals?: number;
    feeEstimatedAt?: number;
  },
) {
  const quotedPrice = new BigNumber(unitPrice ?? 0);
  const price = quotedPrice.gt(0)
    ? quotedPrice
    : new BigNumber(item.fiatValue).div(item.balanceParsed);
  const priceKnown = price.isFinite() && price.gt(0);
  const reviewed: IAsset = {
    ...item,
    estimatedFeeNative: feeNative,
    estimatedFeeFiat:
      !isMigrationSponsored(item) && priceKnown && feeNative
        ? price.times(feeNative).toFixed()
        : undefined,
    isNetAmount: true,
    balanceParsed: amount,
    fiatValue: priceKnown ? price.times(amount).toFixed() : '0',
    status: Status.Ready,
    errorMessage: undefined,
    failureReason: undefined,
    nativeSkipReason: undefined,
    excludedFromRun: undefined,
    approvedGrossBalance: options?.grossBalance ?? item.approvedGrossBalance,
    feeEstimatedAt: options?.feeEstimatedAt ?? Date.now(),
  };
  const cap = computeApprovedMaxFee(reviewed, {
    feeDecimals: options?.feeDecimals ?? item.decimals,
    nativeTokenPrice: priceKnown ? price.toFixed() : undefined,
  });
  return {
    ...reviewed,
    approvedMaxFeeNative: cap?.approvedMaxFeeNative,
    approvedMaxFeeFiat: cap?.approvedMaxFeeFiat,
  };
}

export function subsidyExpiration(item: IAsset) {
  const expires = item.gasAccountQuote?.expiresAt;
  if (item.payer !== 'gasAccount') return undefined;
  const value = Number(expires);
  // Gas Account can return a Unix deadline in seconds. Compare in milliseconds
  // without reinterpreting older millisecond deadlines as future seconds.
  if (Number.isFinite(value)) return value < 1e10 ? value * 1000 : value;
  const time = Date.parse(expires ?? '');
  return Number.isFinite(time) ? time : 0;
}
