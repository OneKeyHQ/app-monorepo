import { memo } from 'react';

import { useIntl } from 'react-intl';

import {
  RefreshControl,
  ScrollView,
  SizableText,
  YStack,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnPageBannerListItem } from '@onekeyhq/shared/types/earn';

import { AvailableAssetsFlatList } from './AvailableAssetsFlatList';
import { EarnHomeBanner } from './EarnHomeBanner';
import { EarnHomeShortcuts } from './EarnHomeShortcuts';
import { EARN_SECTION_GAP } from './earnListRhythm';
import { FAQContent } from './FAQContent';
import { Overview } from './Overview';
import { Recommended } from './Recommended';

function EarnMobileHomeContentComponent({
  bannerList,
  isBannerLoading,
  faqList,
  isFaqLoading,
  isActive,
  bannerAutoPlayEnabled,
  showContent,
  keepHiddenLayout,
  isRefreshing,
  isPullRefreshing,
  displayTotalFiatValue,
  displayEarnings24h,
  onRefresh,
  onOpenBorrow,
  onOpenPortfolio,
  onOpenTokens,
  onOpenProtocols,
}: {
  bannerList: IEarnPageBannerListItem[];
  isBannerLoading: boolean;
  faqList: Array<{ question: string; answer: string }>;
  isFaqLoading: boolean;
  isActive: boolean;
  bannerAutoPlayEnabled: boolean;
  showContent: boolean;
  keepHiddenLayout: boolean;
  /** Any portfolio load — drives the overview number skeletons */
  isRefreshing: boolean;
  /**
   * User-initiated refresh only. The pull-to-refresh spinner must not be
   * driven by background/automatic loads, otherwise simply returning to this
   * page renders a spinner the user never pulled for.
   */
  isPullRefreshing: boolean;
  displayTotalFiatValue?: string;
  displayEarnings24h?: string;
  onRefresh: () => Promise<void>;
  onOpenBorrow: () => void;
  onOpenPortfolio: () => void;
  onOpenTokens: () => void;
  onOpenProtocols: () => void;
}) {
  const intl = useIntl();
  const tabBarHeight = useScrollContentTabBarOffset();
  const hideRetainedLayout = keepHiddenLayout && !showContent;

  return (
    <ScrollView
      flex={1}
      // On iOS, display:none detaches nested PagerView children and resets the
      // banner's selected page while the outer pager shows the Browser tab.
      display={showContent || keepHiddenLayout ? 'flex' : 'none'}
      opacity={hideRetainedLayout ? 0 : undefined}
      pointerEvents={hideRetainedLayout ? 'none' : undefined}
      accessibilityElementsHidden={hideRetainedLayout || undefined}
      importantForAccessibility={
        hideRetainedLayout ? 'no-hide-descendants' : undefined
      }
      showsVerticalScrollIndicator={false}
      nestedScrollEnabled
      contentContainerStyle={{ paddingBottom: tabBarHeight }}
      refreshControl={
        <RefreshControl refreshing={isPullRefreshing} onRefresh={onRefresh} />
      }
    >
      {/* Token spacing, not raw numbers: narrow Android screens scale the
            token scale by 0.9 and a literal would not follow (OK-59904) */}
      <YStack pt="$6" bg="$bgApp" pointerEvents="box-none">
        <YStack px="$pagePadding" pb="$6">
          <Overview
            onRefresh={onRefresh}
            isLoading={isRefreshing}
            displayTotalFiatValue={displayTotalFiatValue}
            displayEarnings24h={displayEarnings24h}
            onPressTotalValue={onOpenPortfolio}
          />
        </YStack>
        <EarnHomeShortcuts
          onOpenLoans={onOpenBorrow}
          onOpenTokens={onOpenTokens}
          onOpenProtocols={onOpenProtocols}
        />
        <EarnHomeBanner
          banners={bannerList}
          isLoading={isBannerLoading}
          autoPlayEnabled={isActive && bannerAutoPlayEnabled}
        />
      </YStack>

      {/* AvailableAssetsFlatList contributes two more sections of its own and
          must keep the same gap, otherwise trending/fixed-rate sit tighter
          than their siblings (OK-59904) */}
      <YStack gap={EARN_SECTION_GAP}>
        <Recommended isActive={isActive} />
        <AvailableAssetsFlatList />
        <YStack px="$pagePadding" gap="$2">
          <SizableText size="$headingLg">
            {intl.formatMessage({ id: ETranslations.global_faqs })}
          </SizableText>
          <FAQContent faqList={faqList} isLoading={isFaqLoading} />
        </YStack>
      </YStack>
    </ScrollView>
  );
}

export const EarnMobileHomeContent = memo(EarnMobileHomeContentComponent);
