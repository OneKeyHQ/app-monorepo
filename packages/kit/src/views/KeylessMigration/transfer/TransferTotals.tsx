import { SizableText, XStack, YStack } from '@onekeyhq/components';
import {
  positiveValue,
  sumPreviewValue,
} from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import { migrationSummary } from '@onekeyhq/shared/src/utils/keylessMigrationSelection';
import type { IKeylessMigrationAssetItem as IAsset } from '@onekeyhq/shared/types/keylessMigration';

import { compactTransferFiat, formatAssetEstimate } from './transferFacts';

import type { ITransferCopy } from './transferCopy';

export function TransferTotals({
  copy,
  items,
  total,
  fee,
}: {
  copy: ITransferCopy;
  items: IAsset[];
  total: number;
  fee?: boolean;
}) {
  const summary = fee ? migrationSummary(items) : undefined;
  const amount = summary?.amount ?? sumPreviewValue(items);
  const unpricedCount =
    summary?.unpricedAssetCount ??
    items.reduce(
      (count, item) => (positiveValue(item.fiatValue) ? count : count + 1),
      0,
    );
  const totalAmount = items.length ? formatAssetEstimate(amount) : '$0.00';
  let feeLine: string;
  if (!summary) {
    feeLine = `${copy.selected} ${items.length}/${total}`;
  } else if (!summary.hasSelfPay && summary.hasSponsored) {
    feeLine = copy.footerSponsoredFee;
  } else if (!summary.hasSelfPay) {
    feeLine = `${copy.fee} $0.00`;
  } else if (summary.unpricedFeeCount === 0) {
    feeLine = copy.footerFeeWithCap(
      compactTransferFiat(summary.fee),
      compactTransferFiat(summary.maxFee),
    );
  } else if (summary.fee.gt(0)) {
    feeLine = copy.footerFeeWithCapPlus(
      compactTransferFiat(summary.fee),
      compactTransferFiat(summary.maxFee),
    );
  } else {
    feeLine = copy.footerUnpricedFee;
  }
  return (
    <YStack
      testID="migration-totals"
      minHeight={38}
      flex={1}
      minWidth={0}
      gap="$0.5"
      justifyContent="center"
      $gtMd={{ gap: 0, maxHeight: 38 }}
    >
      <XStack alignItems="center" gap="$1" minWidth={0}>
        <SizableText
          size="$bodyMdMedium"
          numberOfLines={1}
          flexShrink={1}
          fontVariant={['tabular-nums']}
        >
          {totalAmount}
        </SizableText>
        {unpricedCount > 0 ? (
          <SizableText
            size="$bodyXs"
            color="$textSubdued"
            numberOfLines={1}
            flexShrink={1}
            fontVariant={['tabular-nums']}
          >
            {copy.unpricedAssets(unpricedCount)}
          </SizableText>
        ) : null}
      </XStack>
      <SizableText
        size="$bodyXs"
        color="$textSubdued"
        numberOfLines={1}
        fontVariant={['tabular-nums']}
      >
        {feeLine}
      </SizableText>
    </YStack>
  );
}
