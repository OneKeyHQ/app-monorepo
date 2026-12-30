import BigNumber from 'bignumber.js';

import {
  type IKeylessMigrationAssetItem as IAsset,
  type IMigrationNativeCheck,
  EKeylessMigrationItemStatus as Status,
} from '../../types/keylessMigration';

import {
  computeApprovedMaxFee,
  isMigrationSponsored,
  isMigrationSubmitted,
  migrationFeeRisk,
  migrationFundingKey,
  migrationNetAsset,
  migrationSelfPay,
  migrationSpendable,
} from './keylessMigrationFees';
import { allocateMigrationFees } from './keylessMigrationFunding';
import { positiveValue } from './keylessMigrationOrder';

export type IMigrationStage =
  | 'preview'
  | 'estimating'
  | 'ready'
  | 'executing'
  | 'paused'
  | 'result';
export type IMigrationFilter =
  | 'all'
  | 'selected'
  | 'unselected'
  | 'small'
  | 'native'
  | 'token'
  | 'sponsored'
  | 'uneconomic'
  | 'unpriced'
  | 'blocked'
  | 'insufficient'
  | 'low'
  | 'estimateFailed'
  | 'failed';
export type IMigrationReviewGroup = {
  key: 'uneconomic' | 'unpriced' | 'blocked';
  items: IAsset[];
};
export type IMigrationChoice = ReadonlyMap<string, boolean>;

export function migrationBlock(item: IAsset) {
  if (item.status === Status.UnsupportedTarget) return 'unsupported';
  if (
    item.status === Status.FeeEstimateFailed ||
    (item.status === Status.NativeGasReserved &&
      !migrationSelfPay(item) &&
      !item.nativeSkipReason)
  )
    return 'estimateFailed';
  if (item.status === Status.InsufficientGas) return 'insufficient';
  if (
    item.isNative &&
    (item.nativeSkipReason === 'nativeBalanceBelowFee' ||
      (item.estimatedFeeNative !== undefined && !migrationSpendable(item)))
  )
    return 'low';
  return undefined;
}

export function migrationCanCheck(item: IAsset, stage: IMigrationStage) {
  if (stage === 'result')
    return !item.isNative && item.status === Status.Failed;
  if (stage !== 'preview' && stage !== 'ready') return false;
  const block = migrationBlock(item);
  if (block === 'insufficient')
    return stage === 'ready' && !item.isNative && !!migrationSelfPay(item);
  if (block) return false;
  if (stage === 'preview') return item.status === Status.Ready;
  if (!migrationSelfPay(item)) return false;
  return (
    item.status === Status.Ready ||
    (item.status === Status.NativeGasReserved && item.isNative)
  );
}

// Network fee availability affects execution, never the user's selection.
export function evaluateMigrationSelection(
  items: IAsset[],
  choices: IMigrationChoice = new Map(),
  balances: ReadonlyMap<string, string> = new Map(),
) {
  const eligible = items.filter((item) => migrationCanCheck(item, 'ready'));
  const selected = new Set(
    eligible
      .filter((item) => choices.get(item.id) ?? !migrationFeeRisk(item))
      .map((item) => item.id),
  );
  const { unavailable, shortfalls } = allocateMigrationFees(
    eligible,
    selected,
    balances,
  );
  const rows = items.map((row) =>
    unavailable.has(row.id) ? { ...row, status: Status.InsufficientGas } : row,
  );
  const payable = eligible.filter(
    (row) => selected.has(row.id) && !unavailable.has(row.id),
  );
  return { rows, selected, payable, shortfalls };
}

function blocksSelection(item: IAsset) {
  return !!migrationBlock(item) && !migrationCanCheck(item, 'ready');
}

export function filterMigrationRows(
  items: IAsset[],
  selected: ReadonlySet<string>,
  filter: IMigrationFilter,
  smallThreshold = '1',
  stage: IMigrationStage = 'ready',
) {
  return items.filter((item) => {
    switch (filter) {
      case 'selected':
        return selected.has(item.id);
      case 'unselected':
        return !selected.has(item.id);
      case 'small': {
        const shown = stage === 'ready' ? migrationNetAsset(item) : item;
        return !!positiveValue(shown.fiatValue)?.lt(smallThreshold);
      }
      case 'native':
        return item.isNative;
      case 'token':
        return !item.isNative;
      case 'failed':
        return item.status === Status.Failed;
      case 'sponsored':
        return isMigrationSponsored(item);
      case 'blocked':
        return blocksSelection(item);
      case 'estimateFailed':
      case 'insufficient':
      case 'low':
        return migrationBlock(item) === filter;
      case 'uneconomic':
        return (
          !blocksSelection(item) && migrationFeeRisk(item) === 'uneconomic'
        );
      case 'unpriced':
        // A pending quote is not a missing exchange rate. Only a known,
        // self-paid network fee needs a fiat price after estimation.
        return (
          !positiveValue(item.fiatValue) ||
          (stage !== 'preview' &&
            !!migrationSelfPay(item)?.gt(0) &&
            !positiveValue(item.estimatedFeeFiat))
        );
      default:
        return true;
    }
  });
}

export function migrationRiskGroups(
  items: IAsset[],
  selected: ReadonlySet<string>,
) {
  const send: IMigrationReviewGroup[] = [];
  const skip: IMigrationReviewGroup[] = [];
  for (const key of ['uneconomic', 'unpriced', 'blocked'] as const) {
    // The list can expose missing prices on any asset. Confirmation keeps
    // blocked assets in their own group and native transfers in their own flow.
    const group =
      key === 'unpriced'
        ? items.filter((item) => {
            if (blocksSelection(item)) return false;
            const risk = migrationFeeRisk(item);
            return risk === 'feeUnpriced' || risk === 'assetUnpriced';
          })
        : filterMigrationRows(items, selected, key);
    const included = group.filter((item) => selected.has(item.id));
    const excluded = group.filter((item) => !selected.has(item.id));
    if (included.length) send.push({ key, items: included });
    if (excluded.length) skip.push({ key, items: excluded });
  }
  return { send, skip };
}

export function migrationFilterGroups(stage: IMigrationStage) {
  const filters: {
    label: 'selection' | 'assets' | 'valuation' | 'fee' | 'outcome';
    keys: IMigrationFilter[];
  }[] = [];
  if (stage === 'preview' || stage === 'ready' || stage === 'result')
    filters.push({
      label: 'selection',
      keys: ['all', 'selected', 'unselected'],
    });
  filters.push(
    { label: 'assets', keys: ['token', 'native'] },
    {
      label: 'valuation',
      keys:
        stage === 'ready'
          ? ['small', 'unpriced', 'uneconomic']
          : ['small', 'unpriced'],
    },
  );
  if (stage === 'ready')
    filters.push({
      label: 'fee',
      keys: ['sponsored', 'insufficient', 'estimateFailed', 'low'],
    });
  if (stage === 'result' || stage === 'preview')
    filters.push({
      label: 'outcome',
      keys: stage === 'preview' ? ['blocked', 'failed'] : ['failed'],
    });
  return filters;
}

export function migrationSummary(items: IAsset[]) {
  let amount = new BigNumber(0);
  let fee = new BigNumber(0);
  let maxFee = new BigNumber(0);
  let unknownFee = false;
  let unknownMaxFee = false;
  let unpricedAssetCount = 0;
  let selfPayCount = 0;
  let sponsoredCount = 0;
  let zeroFeeCount = 0;
  let unpricedFeeCount = 0;
  for (const item of items) {
    const value = positiveValue(migrationNetAsset(item).fiatValue);
    if (value) amount = amount.plus(value);
    else unpricedAssetCount += 1;
    const sponsored = isMigrationSponsored(item);
    if (sponsored) {
      sponsoredCount += 1;
      zeroFeeCount += 1;
    } else {
      const selfPay = migrationSelfPay(item);
      if (selfPay?.isZero()) {
        zeroFeeCount += 1;
      } else {
        if (selfPay?.gt(0)) selfPayCount += 1;
        const priced = positiveValue(item.estimatedFeeFiat);
        if (priced) {
          fee = fee.plus(priced);
          const itemMaxFiat =
            positiveValue(
              item.approvedMaxFeeFiat ??
                computeApprovedMaxFee(item)?.approvedMaxFeeFiat,
            ) ?? priced;
          maxFee = maxFee.plus(itemMaxFiat);
        } else {
          unknownFee = true;
          unknownMaxFee = true;
          unpricedFeeCount += 1;
        }
      }
    }
  }
  return {
    amount,
    fee,
    maxFee,
    unknownFee,
    unknownMaxFee,
    unpricedAssetCount,
    unknownValue: unpricedAssetCount > 0,
    hasSelfPay: selfPayCount > 0,
    hasSponsored: sponsoredCount > 0,
    selfPayCount,
    sponsoredCount,
    zeroFeeCount,
    unpricedFeeCount,
  };
}

// Native fees are shared by tokens on one network and full source
// address. Account labels and shortened addresses never identify funds.
export function migrationNativeRisks(
  coins: IAsset[],
  all: IAsset[],
  history: ReadonlyMap<string, IAsset>,
  pending?: ReadonlySet<string>,
) {
  const sources = new Set(coins.map(migrationFundingKey));
  const omitted: IAsset[] = [];
  // The current scan can omit a token from a previous round. An unresolved
  // broadcast cannot be waived by accepting the known failures.
  const failed = Array.from(history.values()).filter(
    (item) =>
      !item.isNative &&
      item.status === Status.Failed &&
      item.failureReason !== 'uncertain' &&
      sources.has(migrationFundingKey(item)),
  );
  for (const item of all) {
    if (!item.isNative && sources.has(migrationFundingKey(item))) {
      const previous = history.get(item.id);
      if (
        previous?.status !== Status.Failed &&
        !(previous && isMigrationSubmitted(previous)) &&
        !pending?.has(item.id)
      )
        omitted.push(item);
    }
  }
  const required: IMigrationNativeCheck[] = [];
  if (omitted.length) required.push('omitted');
  if (failed.length) required.push('failed');
  required.push('external', 'networkFee');
  return { omitted, failed, required };
}

export function migrationPendingRows(items: IAsset[]) {
  return items.filter(
    (row) =>
      !row.excludedFromRun &&
      !row.isNative &&
      !isMigrationSubmitted(row) &&
      row.status === Status.Failed,
  );
}
