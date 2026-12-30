import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { promiseAllSettledSlidingWindow } from '@onekeyhq/shared/src/utils/promiseAllSettledSlidingWindow';
import { PROMISE_CONCURRENCY_LIMIT } from '@onekeyhq/shared/src/utils/promiseUtils';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationAssetItem,
  type IKeylessMigrationPlan,
  type IKeylessMigrationTargetRecipient,
  type IKeylessNonDirectHoldingsSummary,
} from '@onekeyhq/shared/types/keylessMigration';

import { checkedSelection, snapshotAsset } from './migrationSession';

import type { IMigrationFeeQuote } from './migrationBatch';

export type IMigrationPlanInput = {
  sourceWalletId: string;
  sourceWalletName?: string;
  sourceAccountCount?: number;
  sourceAssets: IKeylessMigrationAssetItem[];
  targetWalletId: string;
  targetIndexedAccountId?: string;
  nonDirectHoldings?: IKeylessNonDirectHoldingsSummary;
  skipAutoCreateMissingAccounts?: boolean;
  reusePlanId?: string;
  signOnly?: boolean;
  skipSubsidy?: boolean;
};

// A partial refresh never changes the destination or the original selection.
// Keep previously estimated display amounts only. Signing has its own fresh
// estimate and never consumes a quote from this plan.
export function migrationFeeRefresh(
  plan: IKeylessMigrationPlan,
  ids: string[],
) {
  if (!plan.isFeeEstimated)
    throw new OneKeyLocalError('Estimate network fees first.');
  const rows = checkedSelection(plan.items, ids, (row) => !!row.targetAddress);
  const selected = new Set(rows.map((item) => item.id));
  const recipients: Record<string, IKeylessMigrationTargetRecipient> = {};
  for (const chain of plan.chains) {
    recipients[chain.networkId] = {
      networkId: chain.networkId,
      address: chain.targetAddress,
      accountId: chain.targetAccountId,
      unsupported: !!chain.unsupportedTarget,
      unsupportedTargetReason: chain.items[0]?.unsupportedTargetReason,
    };
  }
  const previous = new Map(plan.items.map((row) => [row.id, row]));
  const prepareQueue = (items: IKeylessMigrationAssetItem[]) => {
    if (items.length !== previous.size)
      throw new OneKeyLocalError('Migration selection changed');
    const queue = items.filter((item) => {
      const old = previous.get(item.id);
      if (
        !old ||
        old.targetAddress !== item.targetAddress ||
        old.sourceAddress !== item.sourceAddress ||
        old.networkId !== item.networkId
      )
        throw new OneKeyLocalError('Migration selection changed');
      if (selected.has(item.id)) return true;
      // Chain-level affordability and native reserves are recalculated below.
      if (old.status === EKeylessMigrationItemStatus.FeeEstimateFailed)
        item.status = old.status;
      if (old.isNative && old.approvedGrossBalance !== undefined) {
        item.approvedGrossBalance = old.approvedGrossBalance;
        item.balanceParsed = old.balanceParsed;
        item.fiatValue = old.fiatValue;
        item.nativeSkipReason = old.nativeSkipReason;
      }
      item.payer = old.payer;
      item.estimatedFeeNative = old.estimatedFeeNative;
      item.estimatedFeeFiat = old.estimatedFeeFiat;
      item.estimatedFeeSymbol = old.estimatedFeeSymbol;
      item.fixedFeeNative = old.fixedFeeNative;
      item.approvedMaxFeeNative = old.approvedMaxFeeNative;
      item.approvedMaxFeeFiat = old.approvedMaxFeeFiat;
      item.feeEstimatedAt = old.feeEstimatedAt;
      item.sponsoredFee = old.sponsoredFee;
      item.usesTronEnergySubsidy = old.usesTronEnergySubsidy;
      return false;
    });
    if (queue.length !== selected.size)
      throw new OneKeyLocalError('Migration selection changed');
    return queue;
  };
  return { recipients, prepareQueue, selected };
}

// A plan ID can span multiple estimates. Only release the gate of the pass
// that the user actually sees. Already dispatched fee queries are read-only.
export function createFeePass(planId: string) {
  let paused: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  // A second pause may arrive before the resumed workers get their turn.
  const wait = (): Promise<void> =>
    paused ? paused.promise.then(wait) : Promise.resolve();
  return {
    planId,
    estimateId: generateUUID(),
    pause: () => {
      paused ??= Promise.withResolvers<void>();
    },
    resume: () => {
      paused?.resolve();
      paused = undefined;
    },
    wait,
  };
}
export type IMigrationFeePass = ReturnType<typeof createFeePass>;

export async function runMigrationFeeQueue({
  queue,
  pass,
  quote,
  assertCurrentEstimate,
  publishEstimate,
}: {
  queue: IKeylessMigrationAssetItem[];
  pass: IMigrationFeePass;
  quote: (item: IKeylessMigrationAssetItem) => Promise<IMigrationFeeQuote>;
  assertCurrentEstimate: () => void;
  publishEstimate: (
    activeIds: string[],
    items: IKeylessMigrationAssetItem[],
  ) => Promise<void>;
}) {
  const processed = new Map<string, IKeylessMigrationAssetItem>();
  const active = new Set(
    queue.slice(0, PROMISE_CONCURRENCY_LIMIT).map((item) => item.id),
  );
  let nextIndex = active.size;
  if (active.size) await publishEstimate([...active], []);

  // Coalesce concurrent completions and serialize bridge writes. A queued
  // write reads the latest state only once the previous write has finished.
  let scheduled = false;
  let writes = Promise.resolve();
  let progressError: unknown;
  const onSettled = (result: IMigrationFeeQuote | null, index: number) => {
    if (!result) return;
    processed.set(result.item.id, snapshotAsset(result.item));
    active.delete(queue[index].id);
    const next = queue[nextIndex];
    if (next) {
      active.add(next.id);
      nextIndex += 1;
    }
    if (scheduled || !active.size || progressError) return;
    scheduled = true;
    writes = writes
      .then(async () => {
        scheduled = false;
        if (!active.size || progressError) return;
        const items = queue.flatMap(({ id }) => processed.get(id) ?? []);
        await publishEstimate([...active], items);
      })
      .catch((error: unknown) => {
        progressError = error;
      });
  };
  const factories = queue.map((item) => async () => {
    await pass.wait();
    assertCurrentEstimate();
    let execution: IMigrationFeeQuote;
    try {
      execution = await quote(item);
      // Only the fresh pre-sign quote can authorize a subsidy.
      item.gasAccountQuote = undefined;
    } catch {
      assertCurrentEstimate();
      item.status = EKeylessMigrationItemStatus.FeeEstimateFailed;
      execution = { item };
    }
    assertCurrentEstimate();
    return execution;
  });
  const results = await promiseAllSettledSlidingWindow(factories, {
    concurrency: PROMISE_CONCURRENCY_LIMIT,
    onSettled,
  });
  await writes;
  if (progressError) throw progressError;
  await pass.wait();
  assertCurrentEstimate();
  // The callback is best-effort. Validate actual worker outcomes even
  // when a progress notification was dropped. No unsigned tx is cached.
  const decimals = new Map<string, number>();
  for (const result of results) {
    if (!result) throw new OneKeyLocalError('Missing migration fee result');
    const precision = result.feeInfoUnit?.common.nativeDecimals;
    if (precision !== undefined) decimals.set(result.item.id, precision);
  }
  return decimals;
}
