import { Fragment, useEffect, useState } from 'react';
import type { Ref } from 'react';

import {
  Button,
  Divider,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IGachaDemoPack } from '@onekeyhq/shared/src/routes';

import { loadPackMetrics } from './catalog';
import { PrizePreview } from './PrizePreview';
import { PullHistory } from './PullHistory';

const sections = [
  { value: 'pool', label: '卡池一览', testID: 'gacha-tab-pool' },
  { value: 'history', label: '开包记录', testID: 'gacha-tab-history' },
  { value: 'rules', label: '玩法规则', testID: 'gacha-tab-rules' },
] as const;

const columns = [
  ['maxValue', '最高卡值'],
  ['firstOffer', '首档回购比例'],
  ['expectedValue', '卡池期望值'],
] as const;

const contentCardStyle = {
  bg: '$bg',
  '$theme-dark': { bg: '$bgSubdued' },
  borderRadius: '$6',
  p: '$4',
} as const;

function duration(seconds: number) {
  if (seconds > 0 && seconds % 3600 === 0) return `${seconds / 3600} 小时`;
  if (seconds > 0 && seconds % 60 === 0) return `${seconds / 60} 分钟`;
  return `${seconds} 秒`;
}

export function PackOverview({
  pack,
  visible,
  nextPageRef,
}: {
  pack: IGachaDemoPack;
  visible: boolean;
  nextPageRef: Ref<() => void>;
}) {
  const [section, setSection] =
    useState<(typeof sections)[number]['value']>('pool');
  const [metrics, setMetrics] =
    useState<Awaited<ReturnType<typeof loadPackMetrics>>>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void loadPackMetrics(pack.slug, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setMetrics(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [pack.slug, attempt]);

  return (
    <YStack px="$5" gap="$3" display={visible ? 'flex' : 'none'}>
      {visible ? (
        <>
          <XStack ai="center" pb="$5">
            {columns.map(([field, label], index) => (
              <Fragment key={field}>
                {index > 0 ? (
                  <Divider vertical h="$3" alignSelf="center" />
                ) : null}
                <YStack flex={1} minWidth={0} ai="center" gap="$1" px="$1">
                  <SizableText
                    size="$headingMd"
                    textAlign="center"
                    fontVariant={['tabular-nums']}
                  >
                    {metrics?.[field] ?? '—'}
                  </SizableText>
                  <SizableText
                    size="$bodySm"
                    color="$textSubdued"
                    textAlign="center"
                  >
                    {label}
                  </SizableText>
                </YStack>
              </Fragment>
            ))}
          </XStack>
          {failed ? (
            <Button
              testID="gacha-retry-metrics"
              size="small"
              variant="tertiary"
              alignSelf="center"
              onPress={() => setAttempt((value) => value + 1)}
            >
              重新加载属性
            </Button>
          ) : null}
          <XStack accessibilityRole="tablist" gap="$5" flexWrap="wrap">
            {sections.map(({ label, value, testID }) => (
              <XStack
                key={value}
                testID={testID}
                minHeight={44}
                ai="center"
                accessible
                accessibilityRole="tab"
                accessibilityState={{ selected: section === value }}
                onPress={() => setSection(value)}
              >
                <SizableText
                  size="$headingLg"
                  fontWeight={section === value ? '600' : '500'}
                  color={section === value ? '$text' : '$textSubdued'}
                >
                  {label}
                </SizableText>
              </XStack>
            ))}
          </XStack>
        </>
      ) : null}
      <YStack display={section === 'pool' ? 'flex' : 'none'} gap="$3">
        {metrics || failed ? (
          <PrizePreview
            slug={pack.slug}
            tiers={metrics?.tiers}
            visible={visible && section === 'pool'}
            nextPageRef={nextPageRef}
          />
        ) : null}
      </YStack>
      {visible && section === 'history' ? (
        <YStack {...contentCardStyle}>
          <PullHistory slug={pack.slug} />
        </YStack>
      ) : null}
      {visible && section === 'rules' ? (
        <YStack {...contentCardStyle} gap="$6">
          <YStack gap="$2">
            <SizableText size="$headingLg">怎么玩</SizableText>
            <SizableText size="$bodyMd" color="$textSubdued">
              {pack.name} 每包标价 {pack.price}{' '}
              USDT。试玩免费，从卡池中等概率抽取 1 张卡。
            </SizableText>
            <SizableText size="$bodyMd" color="$textSubdued">
              你可以保留卡片，或按基准值模拟回购。本机会保存这个卡包最近一次的试玩结果。
            </SizableText>
          </YStack>
          {metrics?.tiers.length ? (
            <SizableText size="$bodySm" color="$textSubdued">
              卡池占比按整组卡片计算，四舍五入至整数。
            </SizableText>
          ) : null}
          {metrics ? (
            <YStack gap="$2">
              <SizableText size="$headingMd">回购时间表</SizableText>
              {metrics.offers.length ? (
                <YStack bg="$bgSubdued" px="$4" borderRadius="$3">
                  {metrics.offers.map((offer, index) => (
                    <XStack
                      key={offer.buybackExpiredInSeconds}
                      gap="$3"
                      ai="center"
                      jc="space-between"
                      py="$3"
                      borderTopWidth={index ? 1 : 0}
                      borderColor="$borderSubdued"
                    >
                      <SizableText size="$bodyMd" flex={1}>
                        {index
                          ? `超过 ${duration(metrics.offers[index - 1].buybackExpiredInSeconds)}，至 `
                          : '开包后 '}
                        {duration(offer.buybackExpiredInSeconds)}
                        {index ? '' : '内'}
                      </SizableText>
                      <SizableText size="$headingMd">
                        {offer.buybackPercentage}%
                      </SizableText>
                    </XStack>
                  ))}
                </YStack>
              ) : (
                <SizableText size="$bodyMd" color="$textSubdued">
                  本包暂无回购规则。
                </SizableText>
              )}
              <SizableText size="$bodySm" color="$textSubdued">
                卡池数据由 Renaiss 提供。回购比例按卡片基准值计算。
              </SizableText>
            </YStack>
          ) : null}
        </YStack>
      ) : null}
    </YStack>
  );
}
