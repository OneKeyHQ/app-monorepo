import { useCallback, useState } from 'react';

import {
  Button,
  Image,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';

import { formatUsdCents, loadPullHistory } from './catalog';
import { useLoadable } from './useLoadable';

export function PullHistory({ slug }: { slug: string }) {
  const [expanded, setExpanded] = useState(false);
  const load = useCallback(
    (signal: AbortSignal) => loadPullHistory(slug, signal),
    [slug],
  );
  const { data: pulls, failed, retry } = useLoadable(load);

  return (
    <YStack gap="$2">
      <XStack jc="space-between" ai="center">
        <SizableText size="$headingLg">最近公开开包</SizableText>
        {pulls && pulls.length > 2 ? (
          <Button
            testID="gacha-toggle-history"
            size="small"
            variant="tertiary"
            onPress={() => setExpanded((value) => !value)}
          >
            {expanded ? '收起' : `查看最近 ${pulls.length} 条`}
          </Button>
        ) : null}
      </XStack>
      {pulls?.length
        ? (expanded ? pulls : pulls.slice(0, 2)).map((card, index) => (
            <XStack
              key={`${card.tokenId}-${index}`}
              gap="$3"
              ai="center"
              py="$1"
            >
              <Image
                width={40}
                height={52}
                source={card.frontImageUrl}
                contentFit="contain"
                borderRadius="$1"
              />
              <YStack flex={1} gap="$0.5">
                <SizableText size="$bodyMdMedium" numberOfLines={2}>
                  {card.name}
                </SizableText>
                <SizableText size="$bodySm" color="$textSubdued">
                  稀有度 {card.tier}
                </SizableText>
              </YStack>
              <SizableText size="$bodyMdMedium">
                {formatUsdCents(card.buybackBaseValueInUsd)}
              </SizableText>
            </XStack>
          ))
        : null}
      {pulls ? (
        <SizableText size="$bodySm" color="$textSubdued">
          {pulls.length
            ? '来自 Renaiss 公开记录，金额为回购基准值。'
            : '本包暂无公开开包记录。'}
        </SizableText>
      ) : null}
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
      {!failed && !pulls ? <Spinner /> : null}
    </YStack>
  );
}
