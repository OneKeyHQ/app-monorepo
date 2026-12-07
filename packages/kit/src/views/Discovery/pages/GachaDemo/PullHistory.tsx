import { useCallback, useImperativeHandle, useState } from 'react';
import type { Ref } from 'react';

import {
  Button,
  Empty,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';

import { formatUsdCents, loadPullHistory } from './catalog';
import { CroppedCardImage } from './CroppedCardImage';
import { PackSkeleton } from './PackSkeleton';
import { useRenaissNetwork } from './renaissNetwork';
import { UsdtAmount } from './UsdtAmount';
import { useLoadable } from './useLoadable';

type IHistoryPage = Awaited<ReturnType<typeof loadPullHistory>>;

export function PullHistory({
  slug,
  nextPageRef,
}: {
  slug: string;
  nextPageRef: Ref<() => void>;
}) {
  const network = useRenaissNetwork();
  const [pulls, setPulls] = useState<IHistoryPage['pulls']>([]);
  const [offset, setOffset] = useState(0);
  const load = useCallback(
    async (signal: AbortSignal) => ({
      ...(await loadPullHistory(slug, signal, offset, network)),
      offset,
    }),
    [slug, network, offset],
  );
  const append = useCallback((page: IHistoryPage) => {
    setPulls((previous) => [...previous, ...page.pulls]);
  }, []);
  const { data: page, failed, retry } = useLoadable(load, append);
  const loading = page?.offset !== offset;
  useImperativeHandle(
    nextPageRef,
    () => () => {
      if (
        !failed &&
        !loading &&
        page?.pagination.hasMore &&
        page.pulls.length
      ) {
        setOffset(pulls.length);
      }
    },
    [failed, loading, page, pulls.length],
  );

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
        <Button
          testID="gacha-retry-history"
          alignSelf="flex-start"
          size="small"
          variant="tertiary"
          onPress={retry}
        >
          重新加载记录
        </Button>
      ) : null}
      {!failed && loading ? <Spinner /> : null}
    </YStack>
  );
}
