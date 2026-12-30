import { SizableText, XStack, YStack } from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import { isMigrationSponsored } from '@onekeyhq/shared/src/utils/keylessMigrationFees';
import { positiveValue } from '@onekeyhq/shared/src/utils/keylessMigrationOrder';
import {
  type IMigrationStage,
  migrationBlock,
} from '@onekeyhq/shared/src/utils/keylessMigrationSelection';

import { getDisplayFeeQuote } from '../migrationPreview';

import {
  type ITransferAsset,
  amountForStage,
  compactTransferFiat,
  formatAssetEstimate,
  getApprovedFeeCapDisplay,
  transferReason,
} from './transferFacts';

import type { ITransferCopy } from './transferCopy';

export function TransferAssetDetail({
  item,
  stage,
  copy,
  inList,
}: {
  item: ITransferAsset;
  stage: IMigrationStage;
  copy: ITransferCopy;
  inList?: boolean;
}) {
  const shown = amountForStage(item, stage);
  const fiat = positiveValue(shown.fiatValue);
  const reason = transferReason(item, stage);
  const heldReason = copy.heldReason(item.nativeSkipReason);
  const quote = getDisplayFeeQuote(item);
  const showFee =
    stage === 'ready' &&
    !heldReason &&
    quote.native !== undefined &&
    !['failed', 'estimateFailed', 'unsupported', 'submitted'].includes(reason);
  const sponsored = isMigrationSponsored(item);
  const cap = showFee ? getApprovedFeeCapDisplay(item) : undefined;
  const unit = item.estimatedFeeSymbol ?? '';
  const status = reason === 'failed' ? reason : migrationBlock(item);
  const source = [
    item.networkName,
    item.sourceAccountName,
    item.sourceDeriveLabel,
  ]
    .filter(Boolean)
    .join(' · ');
  // Long decimal amounts need the full dialog width to keep every digit visible.
  const longAmount = shown.balanceParsed.length > 16;
  const amount = (
    <SizableText
      size={longAmount ? '$bodySmMedium' : '$bodyMdMedium'}
      fontVariant={['tabular-nums']}
      textAlign="right"
    >
      {shown.balanceParsed}
    </SizableText>
  );
  return (
    <YStack testID="migration-asset-detail" py={inList ? '$2' : '$1'} gap="$1">
      <XStack alignItems="center" gap="$2">
        <Token
          tokenImageUri={
            item.logoURI || (item.isNative ? item.networkLogoURI : undefined)
          }
          networkImageUri={item.isNative ? undefined : item.networkLogoURI}
          symbol={item.symbol}
          size="md"
        />
        <YStack flex={1} minWidth={0}>
          <SizableText size="$bodyMdMedium" numberOfLines={1}>
            {item.symbol}
          </SizableText>
          <SizableText size="$bodyXs" color="$textSubdued" numberOfLines={1}>
            {source}
          </SizableText>
        </YStack>
        <YStack alignItems="flex-end">
          {longAmount ? null : amount}
          {fiat || inList ? (
            <SizableText size="$bodyXs" color="$textSubdued" numberOfLines={1}>
              {formatAssetEstimate(fiat)}
            </SizableText>
          ) : null}
        </YStack>
      </XStack>
      {longAmount ? amount : null}
      {showFee ? (
        <XStack testID="migration-detail-fee" alignItems="baseline" gap="$2">
          <SizableText color="$textSubdued" size="$bodySm">
            {copy.fee}
          </SizableText>
          <YStack flex={1} minWidth={0} alignItems="flex-end">
            <SizableText
              size="$bodySm"
              textAlign="right"
              textDecorationLine={sponsored ? 'line-through' : 'none'}
            >
              {quote.native} {unit}
              {quote.fiat ? (
                <SizableText size="$bodyXs" color="$textSubdued">
                  {' '}
                  (≈ {compactTransferFiat(quote.fiat)})
                </SizableText>
              ) : null}
            </SizableText>
            {cap ? (
              <SizableText
                size="$bodyXs"
                color="$textSubdued"
                textAlign="right"
              >
                {copy.maxCapShort(`${cap.maxNative} ${unit}`.trim())}
              </SizableText>
            ) : null}
          </YStack>
        </XStack>
      ) : null}
      {inList && (heldReason || status) ? (
        <SizableText size="$bodyXs" color="$textCaution" textAlign="right">
          {heldReason ?? (status && copy[status])}
        </SizableText>
      ) : null}
    </YStack>
  );
}
