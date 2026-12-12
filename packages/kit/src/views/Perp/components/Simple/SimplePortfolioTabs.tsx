import { useState } from 'react';
import type { ReactNode } from 'react';

import { useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import type { IPerpSimplePortfolioTab } from '@onekeyhq/shared/src/routes/perp';

export function SimplePortfolioTabs({
  positionCount,
  orderCount,
  testIDPrefix,
  initialTab,
  children,
}: {
  positionCount: number;
  orderCount: number;
  testIDPrefix: string;
  initialTab?: IPerpSimplePortfolioTab;
  children: (tab: IPerpSimplePortfolioTab) => ReactNode;
}) {
  const intl = useIntl();
  // A split-pane tap replaces params even when it reopens the same coin and
  // tab. Manual selections belong to that entry and survive quote updates.
  const route = useRoute();
  const entry =
    route.name === EModalPerpRoutes.MobilePerpSimpleMarket
      ? route.params
      : undefined;
  const [selection, setSelection] = useState<{
    entry: typeof entry;
    tab: IPerpSimplePortfolioTab;
  }>();
  const selectedTab =
    selection && selection.entry === entry ? selection.tab : initialTab;
  const counts = { positions: positionCount, orders: orderCount };
  const tabs = (['positions', 'orders'] as const).filter(
    (tab) => counts[tab] > 0,
  );
  const activeTab =
    selectedTab && tabs.includes(selectedTab) ? selectedTab : tabs[0];
  if (!activeTab) return null;
  return (
    <YStack gap="$3">
      <XStack
        gap="$5"
        alignItems="center"
        accessibilityRole="tablist"
        flexWrap="wrap"
      >
        {tabs.map((tab) => (
          <XStack
            key={tab}
            testID={`${testIDPrefix}-${tab}-tab`}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === tab }}
            alignItems="center"
            gap="$2"
            minHeight={44}
            cursor="pointer"
            onPress={() => setSelection({ entry, tab })}
          >
            <SizableText
              size="$headingLg"
              color={activeTab === tab ? '$text' : '$textSubdued'}
            >
              {intl.formatMessage({
                id:
                  tab === 'positions'
                    ? ETranslations.perp_position_title
                    : ETranslations.perp_open_orders_title,
              })}
            </SizableText>
            <SizableText
              size="$bodyMd"
              color={activeTab === tab ? '$text' : '$textSubdued'}
            >
              {counts[tab]}
            </SizableText>
          </XStack>
        ))}
      </XStack>
      <YStack key={activeTab} gap="$3">
        {children(activeTab)}
      </YStack>
    </YStack>
  );
}
