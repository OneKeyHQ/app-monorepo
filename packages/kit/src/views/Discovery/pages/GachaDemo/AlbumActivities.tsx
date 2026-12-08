import { memo, useCallback, useMemo } from 'react';

import { z } from 'zod';

import {
  Empty,
  ListView,
  SizableText,
  Spinner,
  XStack,
  YStack,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { formatDateFns } from '@onekeyhq/shared/src/utils/dateUtils';

import { AlbumLoading } from './AlbumLoading';
import { CroppedCardImage } from './CroppedCardImage';
import { formatUsdtAmount } from './formatUsdtAmount';
import { GachaLoadError } from './GachaLoadError';
import { networks, proxyUrl, renaiss } from './renaissNetwork';
import { UsdtAmount } from './UsdtAmount';
import { usePagedItems } from './usePagedItems';

import type { IRenaissNetwork } from './renaissNetwork';

const types = [
  'gacha-v3-pull',
  'gacha-v3-buyback',
  'gacha-v3-release-token',
  'buy',
  'sell',
  'transfer',
  'mint',
  'burn',
  'redeem-request',
  'redeem-cancel',
  'redeem-dispatch',
] as const;
const labels: Record<(typeof types)[number], string> = {
  'gacha-v3-pull': '开包',
  'gacha-v3-buyback': '回购',
  'gacha-v3-release-token': '卡片到账',
  buy: '买入',
  sell: '卖出',
  transfer: '转移',
  mint: '铸造',
  burn: '销毁',
  'redeem-request': '申请兑换',
  'redeem-cancel': '取消兑换',
  'redeem-dispatch': '兑换已发货',
};

const ACTIVITY_TYPES_PARAM = types.join(',');
const units = z.string().regex(/^\d+$/);
const activityPage = z.object({
  nextCursor: units.nullable(),
  activities: z.array(
    z.object({
      type: z.enum(types),
      txHash: z.string(),
      timestamp: units,
      token: z.string().optional(),
      erc20Token: z.string().optional(),
      totalAmount: units.optional(),
      priceInUsdt: units.optional(),
      amount: units.optional(),
      item: z
        .object({
          title: z.string(),
          subtitle: z.string(),
          imageUrl: z.string(),
        })
        .optional(),
      collectibles: z
        .array(
          z.object({
            name: z.string(),
            subtitle: z.string(),
            frontImageUrl: z.string(),
          }),
        )
        .optional(),
    }),
  ),
});

type IActivity = z.infer<typeof activityPage>['activities'][number];

const extractActivityKey = (item: IActivity, index: number) =>
  `${item.txHash}-${item.type}-${index}`;

const ActivityRow = memo(function ActivityRow({
  activity,
  network,
}: {
  activity: IActivity;
  network: IRenaissNetwork;
}) {
  const cards = activity.collectibles;
  const first = cards?.[0];
  const title = first?.name || activity.item?.title;
  const subtitle = first?.subtitle || activity.item?.subtitle;
  const image = first?.frontImageUrl || activity.item?.imageUrl;
  const token = activity.token ?? activity.erc20Token;
  const amount =
    token?.toLowerCase() === networks[network].usdt
      ? (activity.totalAmount ?? activity.priceInUsdt ?? activity.amount)
      : undefined;
  return (
    <YStack pt="$4" pb="$8" gap="$3">
      <XStack ai="center" gap="$3">
        <YStack flex={1} minWidth={0} gap="$1.5">
          <SizableText size="$bodyMdMedium" color="$textSubdued">
            {labels[activity.type]}
          </SizableText>
          {title ? (
            <SizableText size="$headingMd" maxWidth="90%" numberOfLines={2}>
              {title}
              {cards && cards.length > 1 ? ` 等 ${cards.length} 张` : ''}
            </SizableText>
          ) : null}
          {subtitle ? (
            <SizableText size="$bodySm" color="$textSubdued" numberOfLines={1}>
              {subtitle}
            </SizableText>
          ) : null}
        </YStack>
        {image?.startsWith('https://') ? (
          <CroppedCardImage uri={image} maxWidth={64} maxHeight={88} />
        ) : null}
      </XStack>
      {amount !== undefined ? (
        <XStack jc="space-between" ai="center">
          <SizableText size="$bodyMd" color="$textSubdued">
            金额
          </SizableText>
          <UsdtAmount
            amount={formatUsdtAmount(amount, { grouped: true })}
            size="$bodyMdMedium"
          />
        </XStack>
      ) : null}
      <XStack jc="space-between" gap="$2">
        <SizableText size="$bodyMd" color="$textSubdued">
          时间
        </SizableText>
        <SizableText size="$bodyMd">
          {formatDateFns(new Date(Number(activity.timestamp) * 1000))}
        </SizableText>
      </XStack>
    </YStack>
  );
});

export const AlbumActivities = memo(function AlbumActivities({
  active,
  owner,
  network,
}: {
  active: boolean;
  owner: string;
  network: IRenaissNetwork;
}) {
  const { bottom } = useSafeAreaInsets();
  const load = useCallback(
    async (cursor: string | null, signal: AbortSignal) => {
      const response = await renaiss.get<unknown>(
        `${proxyUrl(network)}/users/${owner}/activities`,
        {
          signal,
          params: {
            cursor: cursor ?? undefined,
            limit: 20,
            types: ACTIVITY_TYPES_PARAM,
          },
        },
      );
      const page = activityPage.parse(response.data);
      return { items: page.activities, next: page.nextCursor };
    },
    [owner, network],
  );
  const { items, loading, failed, retry, loadMore } = usePagedItems(load);
  const renderItem = useCallback(
    ({ item }: { item: IActivity }) => (
      <ActivityRow activity={item} network={network} />
    ),
    [network],
  );
  const listContentStyle = useMemo(
    () => ({ px: '$5' as const, pb: bottom + 16 }),
    [bottom],
  );
  const loadError = failed ? (
    <GachaLoadError
      title={items.length ? '更多活动记录加载失败' : '活动记录加载失败'}
      testID="gacha-retry-activities"
      compact={items.length > 0}
      onRetry={retry}
    />
  ) : null;
  if (!items.length) {
    if (failed) return loadError;
    if (loading) return <AlbumLoading activities />;
    return (
      <Empty
        flex={1}
        illustration="Orders"
        title="暂无活动记录"
        description="这个钱包的开包、回购和卡片流转记录会显示在这里。"
      />
    );
  }
  const footer = loading ? <Spinner /> : null;
  return (
    <ListView
      data={items}
      estimatedItemSize={184}
      contentContainerStyle={listContentStyle}
      keyExtractor={extractActivityKey}
      renderItem={renderItem}
      onEndReached={active ? loadMore : undefined}
      onEndReachedThreshold={0.4}
      ListFooterComponent={loadError ?? footer}
    />
  );
});
