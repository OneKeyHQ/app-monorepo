import BigNumber from 'bignumber.js';

import {
  type IKeylessMigrationAssetItem as IAsset,
  EKeylessMigrationItemStatus as Status,
} from '../../types/keylessMigration';

import { migrationFundingKey, migrationSelfPay } from './keylessMigrationFees';
import { getMigrationFeeOrder } from './keylessMigrationOrder';

// Preserve the top-up cushion when recomputing the recommendation for a subset.
export const EMERGENCY_NATIVE_GAS_SAFETY_MULTIPLIER = new BigNumber('1.15');

export function computeRequiredEmergencyNativeGasAmount(params: {
  estimatedTotalGasNative: string;
  currentNativeBalance: string;
  decimals?: number;
}): string {
  const estimated = new BigNumber(params.estimatedTotalGasNative || '0');
  const current = new BigNumber(params.currentNativeBalance || '0');
  const deficit = estimated.minus(current);
  if (!deficit.isFinite() || deficit.lte(0)) {
    return '0';
  }
  const precision = Math.min(Math.max(params.decimals ?? 6, 2), 8);
  return deficit
    .multipliedBy(EMERGENCY_NATIVE_GAS_SAFETY_MULTIPLIER)
    .decimalPlaces(precision, BigNumber.ROUND_CEIL)
    .toFixed();
}

export type IMigrationShortfall = {
  key: string;
  items: IAsset[];
  skipped: IAsset[];
  deficit: string;
};

type IFundingBudget = {
  available: BigNumber;
  remaining: BigNumber;
  total: BigNumber;
  items: IAsset[];
  skipped: IAsset[];
};

// Allocate in execution order, independent of search, group visibility and sort.
// A skipped transfer consumes nothing. Its fee still counts toward the amount
// needed to cover every checked token from the same network and source address.
export function allocateMigrationFees(
  items: IAsset[],
  selected: ReadonlySet<string>,
  balances: ReadonlyMap<string, string>,
) {
  const budgets = new Map<string, IFundingBudget>();
  const unavailable = new Set<string>();
  const allocate = (item: IAsset) => {
    if (item.isNative) return;
    const fee = migrationSelfPay(item);
    if (!fee?.gt(0)) return;
    const key = migrationFundingKey(item);
    const short = item.status === Status.InsufficientGas;
    if (!balances.has(key) && !short) return;
    let budget = budgets.get(key);
    if (!budget) {
      const value = new BigNumber(balances.get(key) ?? 0);
      const available =
        value.isFinite() && value.isPositive() ? value : new BigNumber(0);
      budget = {
        available,
        remaining: available,
        total: new BigNumber(0),
        items: [],
        skipped: [],
      };
      budgets.set(key, budget);
    }
    const cannotPay = short || fee.gt(budget.remaining);
    if (cannotPay) unavailable.add(item.id);
    if (!selected.has(item.id)) return;
    budget.items.push(item);
    budget.total = budget.total.plus(fee);
    if (cannotPay)
      budget.skipped.push({ ...item, status: Status.InsufficientGas });
    else budget.remaining = budget.remaining.minus(fee);
  };
  for (const item of getMigrationFeeOrder(items)) allocate(item);
  const shortfalls: IMigrationShortfall[] = [];
  for (const [key, budget] of budgets) {
    if (budget.skipped.length) {
      shortfalls.push({
        key,
        items: budget.items,
        skipped: budget.skipped,
        deficit: BigNumber.max(
          0,
          budget.total.minus(budget.available),
        ).toFixed(),
      });
    }
  }
  return { unavailable, shortfalls };
}
