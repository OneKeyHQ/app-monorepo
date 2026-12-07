import { useEffect, useImperativeHandle, useState } from 'react';
import type { Ref } from 'react';

import {
  Button,
  Image,
  ScrollView,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';

import { CardTile } from './CardTile';
import { formatUsdCents, loadContents } from './catalog';
import { useRenaissNetwork } from './renaissNetwork';
import { TierBadge } from './TierBadge';

import type { loadPackMetrics } from './catalog';

const PAGE_SIZE = 12;
type ITiers = Awaited<ReturnType<typeof loadPackMetrics>>['tiers'];

export function PrizePreview({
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
  const [contents, setContents] =
    useState<Awaited<ReturnType<typeof loadContents>>>();
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void loadContents(slug, controller.signal, PAGE_SIZE, offset, tier, network)
      .then((page) => {
        if (controller.signal.aborted) return;
        if (offset === 0) {
          void Image.preloadImages(
            page.collectibles.slice(0, 2).map((card) => ({
              uri: card.frontImageUrl,
              optimize: false as const,
            })),
          );
        }
        setContents((previous) => ({
          collectibles: [
            ...(previous?.collectibles ?? []),
            ...page.collectibles,
          ],
          pagination: {
            total: page.collectibles.length ? page.pagination.total : offset,
          },
        }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [slug, tier, offset, attempt, network]);

  const cards = contents?.collectibles ?? [];
  const more = contents && cards.length < contents.pagination.total;
  const loading = !failed && (!contents || (more && offset === cards.length));
  useImperativeHandle(
    visible ? nextPageRef : undefined,
    () => () => {
      if (more && !loading && !failed) setOffset(cards.length);
    },
    [cards.length, failed, loading, more],
  );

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
        <Button
          testID="gacha-retry-preview"
          variant="tertiary"
          onPress={() => setAttempt((v) => v + 1)}
        >
          重新加载预览
        </Button>
      ) : null}
      {contents && !cards.length ? (
        <SizableText size="$bodyMd" color="$textSubdued">
          暂无卡片
        </SizableText>
      ) : null}
    </YStack>
  );
}

export function TierSelector({
  tiers,
  active,
  onSelect,
}: {
  tiers: ITiers;
  active?: string;
  onSelect: (name: string) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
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
}
