import {
  getListedNetworkMap,
  getNetworkIdsMap,
} from '@onekeyhq/shared/src/config/networkIds';
import { positiveValue } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import {
  EKeylessMigrationItemStatus,
  type IKeylessMigrationFailedScan,
  type IKeylessMigrationReview,
} from '@onekeyhq/shared/types/keylessMigration';

import { formatPreviewValue } from './migrationPreview';

import type { getKeylessMigrationCopy } from './keylessSunsetCopy';
type ICopy = ReturnType<typeof getKeylessMigrationCopy>;
type IReviewAsset = IKeylessMigrationReview['assets'][number];
type IReviewMessage = ICopy['progress']['review'];

export type IReviewRow =
  | { type: 'reviewAsset'; id: string; asset: IReviewAsset }
  | {
      type: 'reviewNetwork';
      id: string;
      name: string;
      logoURI?: string;
      hint: string;
      failedScans?: IKeylessMigrationFailedScan[];
    }
  | {
      type: 'reviewHolding';
      id: 'defi' | 'nft' | 'perps';
      title: string;
      value: string;
      hint: string;
    };

export function groupFailedScans(scans: IKeylessMigrationFailedScan[] = []) {
  const groups = new Map<string, IKeylessMigrationFailedScan[]>();
  for (const scan of scans) {
    const group = groups.get(scan.networkId);
    if (group) group.push(scan);
    else groups.set(scan.networkId, [scan]);
  }
  return groups;
}

export function holdingRows(
  holdings: IKeylessMigrationReview['holdings'],
  copy: IReviewMessage,
) {
  const rows: IReviewRow[] = [];
  if (!holdings?.hasAny) return rows;
  const { defiPositionCount, defiFiatValue, perpsEquityUsd, nftCount } =
    holdings;
  if (defiPositionCount > 0 || positiveValue(defiFiatValue)) {
    rows.push({
      type: 'reviewHolding',
      id: 'defi',
      title: 'DeFi / Earn',
      value: positiveValue(defiFiatValue)
        ? formatPreviewValue(defiFiatValue)
        : copy.positionCount(defiPositionCount),
      hint: copy.defi,
    });
  }
  if (positiveValue(perpsEquityUsd)) {
    rows.push({
      type: 'reviewHolding',
      id: 'perps',
      title: copy.perps,
      value: formatPreviewValue(perpsEquityUsd),
      hint: copy.perpsHint,
    });
  }
  if (nftCount > 0) {
    rows.push({
      type: 'reviewHolding',
      id: 'nft',
      title: 'NFT',
      value: copy.nftCount(nftCount),
      hint: copy.nft,
    });
  }
  return rows;
}

// These read-only details are separate from the retry list. Choosing
// one never extends the selected transfers or changes the batch totals.
export function getMigrationReviews(
  review: IKeylessMigrationReview | undefined,
  copy: ICopy,
) {
  const hints = copy.progress.review;
  const groups = {
    unsupportedNetworks: [] as IReviewRow[],
    unsupported_target: [] as IReviewRow[],
    noAddress: [] as IReviewRow[],
    remainingNetworks: [] as IReviewRow[],
    failedNetworks: [] as IReviewRow[],
    holdings: holdingRows(review?.holdings, hints),
  };
  const catalog = getListedNetworkMap();
  for (const { code, name } of copy.progress.manualNetworks) {
    const networkId = getNetworkIdsMap()[code];
    const row: IReviewRow = {
      type: 'reviewNetwork',
      id: networkId ?? code,
      name,
      logoURI: catalog[networkId]?.logoURI,
      hint: hints.manual,
    };
    groups.unsupportedNetworks.push(row);
  }
  for (const issue of review?.networks ?? []) {
    const { networkId, networkName, networkLogoURI, failed, remaining } = issue;
    const hint = failed ? hints.failed : hints.remaining;
    const row: IReviewRow = {
      type: 'reviewNetwork',
      id: networkId,
      name:
        networkName === networkId
          ? (catalog[networkId]?.name ?? networkName)
          : networkName,
      logoURI: networkLogoURI ?? catalog[networkId]?.logoURI,
      hint: failed && remaining ? hints.failedAndRemaining : hint,
    };
    if (failed)
      groups.failedNetworks.push({
        ...row,
        failedScans: issue.failedScans ?? [],
      });
    if (remaining) groups.remainingNetworks.push(row);
  }

  for (const asset of review?.assets ?? []) {
    if (asset.status === EKeylessMigrationItemStatus.UnsupportedTarget) {
      const rows =
        asset.unsupportedTargetReason === 'incompatibleNetwork'
          ? groups.unsupported_target
          : groups.noAddress;
      rows.push({ type: 'reviewAsset', id: asset.id, asset });
    }
  }
  return (Object.keys(groups) as (keyof typeof groups)[]).flatMap((key) =>
    groups[key].length
      ? [{ key, title: copy.progress.resultStatuses[key], rows: groups[key] }]
      : [],
  );
}
