import BigNumber from 'bignumber.js';

import { isMigrationSponsored } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import {
  type IPreviewSort,
  getMigrationGroups,
  positiveValue,
  sortMigrationAssets,
  sumPreviewValue,
} from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationAssetItem as IAsset,
} from '@onekeyhq/shared/types/keylessMigration';

export type { IPreviewSort };
export { sumPreviewValue };

export type IPreviewRow =
  | {
      id: string;
      type: 'network';
      asset: IAsset;
      itemCount: number;
      value: BigNumber;
    }
  | {
      id: string;
      type: 'address';
      asset: IAsset;
    }
  | { id: string; type: 'token'; asset: IAsset; lastInAddress: boolean };

export function isSelectable(item: IAsset) {
  return item.status === EKeylessMigrationItemStatus.Ready;
}

export function getDisplayFeeQuote(item: IAsset) {
  const original = isMigrationSponsored(item) ? item.sponsoredFee : undefined;
  const amount = new BigNumber(
    original?.native ?? item.estimatedFeeNative ?? '',
  );
  const native =
    amount.isFinite() && amount.gte(0) ? amount.toFixed() : undefined;
  const fiat = positiveValue(original ? original.fiat : item.estimatedFeeFiat);
  return { native, fiat, unpriced: !!native && native !== '0' && !fiat };
}

export function formatPreviewValue(
  value: BigNumber | string,
  precision: 'compact' | 'exact' = 'compact',
) {
  const amount = new BigNumber(value);
  if (!amount.isFinite() || amount.lte(0)) return '--';
  if (precision === 'exact' && (amount.decimalPlaces() ?? 0) > 2)
    return `$${amount.toFormat()}`;
  if (amount.lt('0.01')) return '<$0.01';
  return `$${amount.toFormat(2)}`;
}

export function migrationAddressId(asset: IAsset) {
  return `address-${asset.networkId}-${asset.sourceAccountId}`;
}

export function buildPreviewRows({
  items,
  sort,
  flat,
  collapsed,
}: {
  items: IAsset[];
  sort: IPreviewSort;
  flat: boolean;
  collapsed: Set<string>;
}): IPreviewRow[] {
  const rows: IPreviewRow[] = [];
  const appendTokens = (tokens: IAsset[]) => {
    const sorted = sortMigrationAssets(tokens, sort);
    for (const [index, asset] of sorted.entries()) {
      rows.push({
        type: 'token',
        id: asset.id,
        asset,
        lastInAddress: !flat && index === sorted.length - 1,
      });
    }
  };
  if (flat) {
    appendTokens(items);
    return rows;
  }
  for (const { assets, addresses, value } of getMigrationGroups(items, sort)) {
    const first = assets[0];
    rows.push({
      type: 'network',
      id: `network-${first.networkId}`,
      asset: first,
      itemCount: assets.length,
      value,
    });
    if (!collapsed.has(first.networkId)) {
      for (const address of addresses) {
        const asset = address[0];
        const id = migrationAddressId(asset);
        rows.push({
          type: 'address',
          id,
          asset,
        });
        if (!collapsed.has(id)) appendTokens(address);
      }
    }
  }
  return rows;
}

export function filterPreviewItems(items: IAsset[], search: string) {
  const query = search.trim().toLowerCase();
  return items.filter(
    (asset) =>
      !query ||
      [
        asset.networkName,
        asset.sourceAccountName,
        asset.sourceAddress,
        asset.sourceDeriveLabel,
        asset.name,
        asset.symbol,
        asset.tokenAddress,
      ].some((v) => v?.toLowerCase().includes(query)),
  );
}
