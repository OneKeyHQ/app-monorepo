import BigNumber from 'bignumber.js';

import { migrationSelfPay, positiveValue } from './keylessMigrationFees';

import type { IKeylessMigrationAssetItem as IAsset } from '../../types/keylessMigration';

export { positiveValue };

export type IPreviewSort = {
  field: 'fiatValue' | 'balanceParsed' | 'fee';
  descending: boolean;
};

// Only compare the amount the sender pays. A zero fee needs no exchange rate.
function selfPaidFeeValue(item: IAsset) {
  const fee = migrationSelfPay(item);
  if (!fee || fee.isZero()) return fee;
  return positiveValue(item.estimatedFeeFiat);
}

function totalFeeValue(items: IAsset[]) {
  let total = new BigNumber(0);
  for (const item of items) {
    const fee = selfPaidFeeValue(item);
    if (!fee) return undefined;
    total = total.plus(fee);
  }
  return total;
}

function sortByFee<T>(
  items: T[],
  amount: (item: T) => BigNumber | undefined,
  descending: boolean,
) {
  return items
    .map((item) => ({ item, value: amount(item) }))
    .toSorted((a, b) => compareValues(a.value, b.value, descending))
    .map(({ item }) => item);
}

export function sumPreviewValue(items: IAsset[]) {
  return items.reduce(
    (sum, item) => sum.plus(positiveValue(item.fiatValue) ?? 0),
    new BigNumber(0),
  );
}

function compareValues(
  a: BigNumber | undefined,
  b: BigNumber | undefined,
  descending: boolean,
) {
  if (!a || !b) return Number(Boolean(b)) - Number(Boolean(a));
  return (a.comparedTo(b) ?? 0) * (descending ? -1 : 1);
}

function groupBy(items: IAsset[], keyOf: (item: IAsset) => string) {
  const groups = new Map<string, IAsset[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return Array.from(groups.values());
}

export function sortMigrationAssets(items: IAsset[], sort: IPreviewSort) {
  const { field } = sort;
  if (field === 'fee')
    return sortByFee(items, selfPaidFeeValue, sort.descending);
  return items.toSorted((a, b) =>
    compareValues(
      positiveValue(a[field]),
      positiveValue(b[field]),
      sort.descending,
    ),
  );
}

export const DEFAULT_MIGRATION_SORT: IPreviewSort = {
  field: 'fiatValue',
  descending: true,
};

// User-selected sort order is independent of fee and transfer queues.
export function getMigrationGroups(items: IAsset[], sort: IPreviewSort) {
  const networks = groupBy(items, (item) => item.networkId).map((assets) => {
    const byAccount = groupBy(
      assets,
      (item) => item.sourceIndexedAccountId ?? item.sourceAccountId,
    );
    const sortGroups = (groups: IAsset[][]) =>
      sort.field === 'fee'
        ? sortByFee(groups, totalFeeValue, sort.descending)
        : groups;
    const addresses = sortGroups(byAccount).flatMap((account) =>
      sortGroups(groupBy(account, (item) => item.sourceAccountId)),
    );
    return { assets, addresses, value: sumPreviewValue(assets) };
  });
  if (sort.field === 'fee')
    return sortByFee(
      networks,
      ({ assets }) => totalFeeValue(assets),
      sort.descending,
    );
  // Quantities have no meaningful sum across different denominations.
  return networks.toSorted((a, b) =>
    compareValues(
      a.value.gt(0) ? a.value : undefined,
      b.value.gt(0) ? b.value : undefined,
      sort.field === 'balanceParsed' || sort.descending,
    ),
  );
}

export function getMigrationFeeOrder(items: IAsset[]) {
  const ordered = getMigrationGroups(items, DEFAULT_MIGRATION_SORT).flatMap(
    ({ addresses }) =>
      addresses.flatMap((address) =>
        sortMigrationAssets(address, DEFAULT_MIGRATION_SORT),
      ),
  );
  return [
    ...ordered.filter((item) => !item.isNative),
    ...ordered.filter((item) => item.isNative),
  ];
}
