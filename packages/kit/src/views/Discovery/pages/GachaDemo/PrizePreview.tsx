import { useEffect, useState } from 'react';

import {
  Button,
  Icon,
  Image,
  ScrollView,
  SizableText,
  Spinner,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IIconProps } from '@onekeyhq/components';

import { CardTile } from './CardTile';
import { formatUsdCents, loadContents } from './catalog';

import type { loadPackMetrics } from './catalog';

const PAGE_SIZE = 12;
type ITiers = Awaited<ReturnType<typeof loadPackMetrics>>['tiers'];
const tierColors: Partial<Record<string, IIconProps['color']>> = {
  TOP: '$iconCaution',
  S: '$iconCaution',
  A: '$purple10',
  B: '$iconInfo',
};

function TierCards({
  slug,
  tier,
  visible,
}: {
  slug: string;
  tier?: string;
  visible: boolean;
}) {
  const [contents, setContents] =
    useState<Awaited<ReturnType<typeof loadContents>>>();
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void loadContents(slug, controller.signal, PAGE_SIZE, offset, tier)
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
  }, [slug, tier, offset, attempt]);

  if (!visible) return null;
  const cards = contents?.collectibles ?? [];
  const more = contents && cards.length < contents.pagination.total;
  const loading = !failed && (!contents || (more && offset === cards.length));

  return (
    <YStack gap="$3">
      <XStack flexWrap="wrap" jc="space-between" rowGap="$3">
        {cards.map((card) => (
          <CardTile key={card.tokenId} card={card} inGrid />
        ))}
      </XStack>
      {contents && cards.length ? (
        <SizableText size="$bodySm" color="$textSubdued" textAlign="center">
          已展示 {cards.length} / {contents.pagination.total} 张
        </SizableText>
      ) : null}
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
      {more && !loading && !failed ? (
        <Button
          testID="gacha-preview-more"
          variant="tertiary"
          onPress={() => setOffset(cards.length)}
        >
          查看更多卡片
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

export function PrizePreview({
  slug,
  tiers,
  visible = true,
}: {
  slug: string;
  tiers?: ITiers;
  visible?: boolean;
}) {
  const [selected, setSelected] = useState<string>();
  const active = selected ?? tiers?.[0]?.name;
  return (
    <YStack gap="$4">
      {visible && tiers?.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <XStack gap="$2" accessibilityRole="tablist">
            {tiers.map(({ name, priceRangeInUsd, chance }) => {
              const focused = name === active;
              return (
                <YStack
                  key={name}
                  testID={`gacha-tier-${name}`}
                  accessible
                  accessibilityRole="tab"
                  accessibilityState={{ selected: focused }}
                  onPress={() => setSelected(name)}
                  bg={focused ? '$bgStrong' : '$transparent'}
                  borderRadius="$3"
                  px="$3"
                  py="$2"
                  gap="$1"
                >
                  <XStack ai="center" gap="$1.5">
                    <Icon
                      name="DiamondSolid"
                      size="$4"
                      color={tierColors[name] ?? '$iconSubdued'}
                    />
                    <SizableText size="$headingMd">{name} 档</SizableText>
                  </XStack>
                  <XStack gap="$2">
                    <SizableText size="$bodySm" color="$textSubdued">
                      {formatUsdCents(priceRangeInUsd.min)}
                      {priceRangeInUsd.min !== priceRangeInUsd.max
                        ? ` – ${formatUsdCents(priceRangeInUsd.max)}`
                        : ''}
                    </SizableText>
                    <SizableText size="$bodySm" color="$textSubdued">
                      {chance === 'UNDER-1-PERCENT' ? '<1%' : `${chance}%`}
                    </SizableText>
                  </XStack>
                </YStack>
              );
            })}
          </XStack>
        </ScrollView>
      ) : null}
      {visible && tiers?.length === 0 ? (
        <SizableText size="$bodySm" color="$textSubdued">
          本包暂无分档数据。
        </SizableText>
      ) : null}
      <TierCards
        key={active ?? 'all'}
        slug={slug}
        tier={active}
        visible={visible}
      />
    </YStack>
  );
}
