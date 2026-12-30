import { useIntl } from 'react-intl';

import {
  Button,
  SizableText,
  XStack,
  YStack,
  useClipboard,
} from '@onekeyhq/components';
import { NetworkAvatarBase } from '@onekeyhq/kit/src/components/NetworkAvatar';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IMigrationShortfall } from '@onekeyhq/shared/src/utils/keylessMigrationFunding';

import { openKeylessEmergencyGasDialog } from '../openKeylessEmergencyGasDialog';

import type { ITransferCopy } from './transferCopy';

export type IFundingReview = {
  planId: string;
  shortfalls: IMigrationShortfall[];
  refreshed: boolean;
  onManage: () => void;
  onRefresh: (ids: string[]) => void;
  decimals: ReadonlyMap<string, number>;
};

export function useFundAddress(
  planId: string,
  decimals: ReadonlyMap<string, number>,
) {
  const intl = useIntl();
  const { copyText } = useClipboard();
  return (
    shortfall: IMigrationShortfall,
    onDepositedRefresh: () => void | Promise<void>,
  ) =>
    openKeylessEmergencyGasDialog({
      shortfall,
      decimals: decimals.get(shortfall.key),
      planId,
      intl,
      copyText,
      onDepositedRefresh,
    });
}

export function TransferFunding({
  copy,
  funding,
  count,
  canSkip,
  onRefresh,
  onManage,
  onDetails,
}: {
  copy: ITransferCopy;
  funding: IFundingReview;
  count: number;
  canSkip: boolean;
  onRefresh: (groups: IMigrationShortfall[]) => Promise<void>;
  onManage: () => void;
  onDetails: () => void;
}) {
  const fundAddress = useFundAddress(funding.planId, funding.decimals);
  const { shortfalls } = funding;
  const group = shortfalls[0];
  if (!group) return null;
  const multiple = shortfalls.length > 1;
  const source = group.items[0];
  const details = (
    <Button
      size="small"
      variant="tertiary"
      testID="migration-funding-details"
      iconAfter="ChevronRightSmallOutline"
      onPress={onDetails}
    >
      {multiple ? copy.view : `${copy.view} (${count})`}
    </Button>
  );
  return (
    <YStack
      testID="migration-funding-review"
      bg="$bgSubdued"
      borderRadius="$3"
      p="$3"
      mb="$3"
      gap="$2"
    >
      <XStack alignItems="center" gap="$1">
        <YStack flex={1} minWidth={0} gap="$0.5">
          <SizableText size="$headingMd">{copy.insufficient}</SizableText>
          {multiple ? (
            <SizableText
              size="$bodySm"
              color="$textSubdued"
              testID="migration-funding-summary"
            >
              {copy.fundingSummary(
                new Set(shortfalls.map((entry) => entry.items[0].networkId))
                  .size,
                shortfalls.length,
              )}
            </SizableText>
          ) : null}
        </YStack>
        {multiple ? (
          <Button
            size="small"
            variant="secondary"
            testID="migration-funding-open"
            iconAfter="ChevronRightSmallOutline"
            onPress={onManage}
          >
            {copy.manageFunding}
          </Button>
        ) : (
          details
        )}
      </XStack>
      {multiple ? (
        <XStack alignItems="center" gap="$1">
          <SizableText flex={1} size="$bodySmMedium" color="$textCaution">
            {copy.skippedTransfers(count)}
          </SizableText>
          {details}
        </XStack>
      ) : (
        <>
          <YStack gap="$0.5" testID="migration-funding-source">
            <XStack gap="$1.5" alignItems="center">
              <NetworkAvatarBase
                size="$4"
                logoURI={source.networkLogoURI ?? ''}
                networkName={source.networkName}
              />
              <SizableText
                size="$bodySmMedium"
                numberOfLines={1}
                flexShrink={1}
              >
                {source.networkName}
              </SizableText>
              <SizableText
                size="$bodySm"
                flexShrink={2}
                numberOfLines={1}
                color="$textSubdued"
              >
                · {source.sourceAccountName}
              </SizableText>
            </XStack>
            <SizableText size="$bodyXs" color="$textSubdued">
              {accountUtils.shortenAddress({
                address: source.sourceAddress,
                leadingLength: 6,
                trailingLength: 4,
                minLength: 10,
              })}
            </SizableText>
            <XStack
              alignItems="center"
              gap="$2"
              flexWrap="wrap"
              justifyContent="space-between"
            >
              <SizableText
                size="$bodySmMedium"
                color="$textCaution"
                flexShrink={1}
                testID="migration-funding-deficit"
              >
                {copy.missingFee(
                  `${group.deficit} ${source.estimatedFeeSymbol ?? ''}`.trim(),
                )}
              </SizableText>
              {source.sourceAddress && group.deficit !== '0' ? (
                <Button
                  size="small"
                  variant="secondary"
                  testID={`migration-fund-${source.id}`}
                  onPress={() => fundAddress(group, () => onRefresh([group]))}
                >
                  {copy.fund}
                </Button>
              ) : null}
            </XStack>
          </YStack>
          {canSkip ? (
            <XStack alignItems="center" gap="$1">
              <SizableText flex={1} size="$bodySm" color="$textSubdued">
                {copy.unfundedCount(count)}
              </SizableText>
              <Button
                size="small"
                variant="tertiary"
                testID="migration-funding-refresh"
                onPress={() => onRefresh(funding.shortfalls)}
              >
                {copy.refreshBalance}
              </Button>
            </XStack>
          ) : null}
        </>
      )}
    </YStack>
  );
}
