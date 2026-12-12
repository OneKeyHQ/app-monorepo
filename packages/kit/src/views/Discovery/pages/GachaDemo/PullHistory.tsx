import { memo, useCallback, useImperativeHandle } from 'react';
import type { Ref } from 'react';

import {
  Empty,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';

import { formatUsdCents, loadPullHistory } from './catalog';
import { CroppedCardImage } from './CroppedCardImage';
import { GachaLoadError } from './GachaLoadError';
import { PackSkeleton } from './PackSkeleton';
import { useRenaissNetwork } from './renaissNetwork';
import { UsdtAmount } from './UsdtAmount';
import { usePagedItems } from './usePagedItems';

export const PullHistory = memo(function PullHistory({
  slug,
  nextPageRef,
}: {
  slug: string;
  nextPageRef: Ref<() => void>;
}) {
  const network = useRenaissNetwork();
  const load = useCallback(
    async (cursor: number | null, signal: AbortSignal) => {
      const offset = cursor ?? 0;
      const { pulls, pagination } = await loadPullHistory(
        slug,
        signal,
        offset,
        network,
      );
      return {
        items: pulls,
        next: pagination.hasMore && pulls.length ? offset + pulls.length : null,
      };
    },
    [slug, network],
  );
  const {
    items: pulls,
    loading,
    failed,
    retry,
    loadMore,
  } = usePagedItems(load);
  useImperativeHandle(nextPageRef, () => loadMore, [loadMore]);

  if (!pulls.length && !failed) {
    if (loading) {
      return (
        <YStack
          gap="$4"
          accessibilityState={{ busy: true }}
          accessibilityLabel="正在加载开包记录"
        >
          {[0, 1].map((row) => (
            <XStack key={row} gap="$3" ai="center" py="$1">
              <PackSkeleton width={40} height={52} borderRadius="$1" />
              <YStack flex={1} gap="$2">
                <PackSkeleton width="75%" height="$3" />
                <PackSkeleton width="45%" height="$3" />
              </YStack>
              <PackSkeleton width="$10" height="$3" />
            </XStack>
          ))}
        </YStack>
      );
    }
    return (
      <Empty
        minHeight={240}
        illustration="Orders"
        illustrationProps={{ size: 80 }}
        title="本包暂无公开开包记录"
        titleProps={{ size: '$headingMd' }}
      />
    );
  }

  return (
    <YStack gap="$4">
      {pulls.map((card, index) => (
        <XStack key={`${card.tokenId}-${index}`} gap="$3" ai="center" py="$1">
          <Stack width={40} height={52} ai="center" jc="center">
            <CroppedCardImage
              uri={card.frontImageUrl}
              maxWidth={40}
              maxHeight={52}
            />
          </Stack>
          <SizableText
            size="$bodyMdMedium"
            flexShrink={1}
            minWidth={0}
            maxWidth="60%"
            numberOfLines={2}
          >
            {card.name}
          </SizableText>
          <XStack marginLeft="auto" flexShrink={0}>
            <UsdtAmount
              size="$bodyMdMedium"
              amount={formatUsdCents(card.buybackBaseValueInUsd)}
            />
          </XStack>
        </XStack>
      ))}
      {failed ? (
        <GachaLoadError
          title={pulls.length ? '更多开包记录加载失败' : '开包记录加载失败'}
          testID="gacha-retry-history"
          compact={pulls.length > 0}
          onRetry={retry}
        />
      ) : null}
      {!failed && loading ? <Spinner /> : null}
    </YStack>
  );
});
