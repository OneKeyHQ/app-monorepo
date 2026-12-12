import { memo, useCallback, useImperativeHandle } from 'react';
import type { Ref } from 'react';

import {
  Image,
  ScrollView,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';

import { CardTile } from './CardTile';
import { formatUsdCents, loadContents } from './catalog';
import { GachaLoadError } from './GachaLoadError';
import { useRenaissNetwork } from './renaissNetwork';
import { TierBadge } from './TierBadge';
import { usePagedItems } from './usePagedItems';

import type { loadPackMetrics } from './catalog';

const PAGE_SIZE = 12;
type ITiers = Awaited<ReturnType<typeof loadPackMetrics>>['tiers'];

export const PrizePreview = memo(function PrizePreview({
  slug,
  tier,
  visible = true,
  nextPageRef,
}: {
  slug: string;
  tier?: string;
  visible?: boolean;
  nextPageRef?: Ref<() => void>;
}) {
  const network = useRenaissNetwork();
  const load = useCallback(
    async (cursor: number | null, signal: AbortSignal) => {
      const offset = cursor ?? 0;
      const { collectibles, pagination } = await loadContents(
        slug,
        signal,
        PAGE_SIZE,
        offset,
        tier,
        network,
      );
      if (!signal.aborted && offset === 0 && collectibles.length) {
        void Image.preloadImages(
          collectibles.slice(0, 2).map((card) => ({
            uri: card.frontImageUrl,
            optimize: false as const,
          })),
        );
      }
      const end = offset + collectibles.length;
      return {
        items: collectibles,
        next: collectibles.length && end < pagination.total ? end : null,
      };
    },
    [slug, tier, network],
  );
  const {
    items: cards,
    failed,
    loading,
    retry,
    loadMore,
  } = usePagedItems(load);
  useImperativeHandle(visible ? nextPageRef : undefined, () => loadMore, [
    loadMore,
  ]);

  if (!visible) return null;
  return (
    <YStack gap="$3">
      <XStack flexWrap="wrap" jc="space-between" rowGap="$4">
        {cards.map((card) => (
          <CardTile key={card.tokenId} card={card} width="48%" />
        ))}
      </XStack>
      {loading ? <Spinner /> : null}
      {failed ? (
        <GachaLoadError
          title={cards.length ? '更多卡片加载失败' : '卡池加载失败'}
          testID="gacha-retry-preview"
          compact={cards.length > 0}
          onRetry={retry}
        />
      ) : null}
      {!loading && !failed && !cards.length ? (
        <SizableText size="$bodyMd" color="$textSubdued">
          暂无卡片
        </SizableText>
      ) : null}
    </YStack>
  );
});

export const TierSelector = memo(function TierSelector({
  tiers,
  active,
  onSelect,
}: {
  tiers: ITiers;
  active?: string;
  onSelect: (name: string) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} mb="$2">
      <XStack px="$5" gap="$1.5" accessibilityRole="tablist">
        {tiers.map(({ name, priceRangeInUsd, chance }) => {
          const focused = name === active;
          return (
            <YStack
              key={name}
              testID={`gacha-tier-${name}`}
              accessible
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              onPress={() => onSelect(name)}
              width={144}
              minHeight={44}
              jc="center"
              flexShrink={0}
              bg={focused ? '$bgStrong' : '$transparent'}
              borderRadius="$2"
              px="$2.5"
              py="$1.5"
              gap="$0.5"
            >
              <TierBadge tier={name} inline />
              <XStack flexWrap="wrap" columnGap="$1.5">
                <SizableText
                  size="$bodyXs"
                  color="$textSubdued"
                  maxWidth="100%"
                  fontVariant={['tabular-nums']}
                >
                  ${formatUsdCents(priceRangeInUsd.min)}
                  {priceRangeInUsd.min !== priceRangeInUsd.max
                    ? ` – $${formatUsdCents(priceRangeInUsd.max)}`
                    : ''}
                </SizableText>
                <SizableText size="$bodyXs" color="$textSubdued">
                  {chance === 'UNDER-1-PERCENT' ? '<1%' : `${chance}%`}
                </SizableText>
              </XStack>
            </YStack>
          );
        })}
      </XStack>
    </ScrollView>
  );
});
