import { Fragment, memo, useEffect, useState } from 'react';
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
import { GachaTab } from './GachaTab';
import { PackRules } from './PackRules';
import { PrizePreview, TierSelector } from './PrizePreview';
import { PullHistory } from './PullHistory';
import { useRenaissNetwork } from './renaissNetwork';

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

type IPackMetrics = Awaited<ReturnType<typeof loadPackMetrics>>;
export type IPackView = {
  metrics?: IPackMetrics | null;
  section?: (typeof sections)[number]['value'];
  tier?: string;
};

type IUpdatePackView = (slug: string, changes: Partial<IPackView>) => void;

export const PackSummary = memo(function PackSummary({
  slug,
  visible,
  metrics,
  updateView,
}: {
  slug: string;
  visible: boolean;
  metrics: IPackView['metrics'];
  updateView: IUpdatePackView;
}) {
  const network = useRenaissNetwork();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const publish = (result: IPackMetrics | null) => {
      if (!controller.signal.aborted) updateView(slug, { metrics: result });
    };
    void loadPackMetrics(slug, controller.signal, network).then(publish, () =>
      publish(null),
    );
    return () => controller.abort();
  }, [slug, network, attempt, updateView]);
  if (!visible) return null;
  return (
    <YStack px="$5" gap="$3" pb="$5">
      <XStack ai="center" pb="$5">
        {columns.map(([field, label], index) => (
          <Fragment key={field}>
            {index > 0 ? <Divider vertical h="$3" alignSelf="center" /> : null}
            <YStack flex={1} minWidth={0} ai="center" gap="$1" px="$1">
              <SizableText
                size="$headingMd"
                textAlign="center"
                fontVariant={['tabular-nums']}
              >
                {metrics && field !== 'firstOffer' && metrics[field] !== '—'
                  ? `$${metrics[field]}`
                  : (metrics?.[field] ?? '--')}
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
      {metrics === null ? (
        <Button
          testID="gacha-retry-metrics"
          size="small"
          variant="tertiary"
          alignSelf="center"
          onPress={() => {
            updateView(slug, { metrics: undefined });
            setAttempt((value) => value + 1);
          }}
        >
          重新加载属性
        </Button>
      ) : null}
    </YStack>
  );
});

export const PackControls = memo(function PackControls({
  slug,
  view,
  updateView,
}: {
  slug: string;
  view?: IPackView;
  updateView: IUpdatePackView;
}) {
  const section = view?.section ?? 'pool';
  const tiers = view?.metrics?.tiers;
  return (
    <YStack gap="$3">
      <XStack accessibilityRole="tablist" px="$5" gap="$5" flexWrap="wrap">
        {sections.map(({ label, value, testID }) => (
          <GachaTab
            key={value}
            testID={testID}
            label={label}
            selected={section === value}
            onPress={() => updateView(slug, { section: value })}
          />
        ))}
      </XStack>

      {section === 'pool' && tiers?.length ? (
        <TierSelector
          tiers={tiers}
          active={view?.tier ?? tiers[0]?.name}
          onSelect={(tier) => updateView(slug, { tier })}
        />
      ) : null}
    </YStack>
  );
});

export const PackOverview = memo(function PackOverview({
  pack,
  view,
  visible,
  nextPageRef,
}: {
  pack: IGachaDemoPack;
  view?: IPackView;
  visible: boolean;
  nextPageRef: Ref<() => void>;
}) {
  const section = view?.section ?? 'pool';
  const metrics = view?.metrics;
  const tier = view?.tier ?? metrics?.tiers[0]?.name;
  return (
    <YStack display={visible ? 'flex' : 'none'} px="$5" pb="$6">
      {visible && section === 'pool' && metrics?.tiers.length === 0 ? (
        <SizableText size="$bodySm" color="$textSubdued" mb="$4">
          本包暂无分档数据。
        </SizableText>
      ) : null}
      {metrics !== undefined ? (
        <PrizePreview
          key={tier ?? 'all'}
          slug={pack.slug}
          tier={tier}
          visible={visible && section === 'pool'}
          nextPageRef={nextPageRef}
        />
      ) : null}
      {visible && section === 'history' ? (
        <PullHistory slug={pack.slug} nextPageRef={nextPageRef} />
      ) : null}
      {visible && section === 'rules' ? (
        <PackRules pack={pack} metrics={metrics} />
      ) : null}
    </YStack>
  );
});
