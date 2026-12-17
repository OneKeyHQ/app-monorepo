import { memo, useCallback, useEffect } from 'react';
import type { ReactElement } from 'react';

import {
  HeaderScrollGestureWrapper,
  RefreshControl,
  YStack,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPageBannerListItem } from '@onekeyhq/shared/types/earn';

import { useEarnPhonePhase } from '../../earnPhoneRollout';
import { useEarnGuideHome } from '../desktopHome/useEarnGuideHome';
import {
  EARN_HOME_BANNER_BLOCK_HEIGHT,
  EarnHomeBanner,
} from '../EarnHomeBanner';

import {
  clearEarnHomeCategoryRequest,
  clearEarnHomeLoansTabRequest,
  useEarnHomeCategoryRequestStore,
  useEarnHomeLoansTabRequest,
} from './earnHomeRequestStore';
import { EarnPhoneHomePage } from './EarnPhoneHomePage';
import { EarnPhoneHomeLoansTab } from './EarnPhoneLoansTab';
import { useEarnHomeModel } from './useEarnHomeModel';

import type { IEarnHomeModelParams } from './useEarnHomeModel';

/**
 * The phone design's home in the native app's Earn tab: the shared figures
 * (useEarnHomeModel), pull to refresh, room for the tab bar, and the native
 * home's pager behaviors kept from today's home; with the Loans phase, its
 * Loans tab
 */
function BasicEarnPhoneHomeHost({
  bannerList,
  isBannerLoading,
  faqList,
  isFaqLoading,
  isActive,
  bannerAutoPlayEnabled,
  showContent,
  keepHiddenLayout,
  isPullRefreshing,
  onRefresh,
  onRetryCatalog,
  onOpenPortfolio,
  onOpenLoans,
  onHeaderHorizontalSwipe,
  portfolioData,
  displayTotalFiatValue,
  displayEarnings24h,
  onRegisterRefresh,
  onRegisterBorrowRefresh,
  onBorrowNetworksChange,
}: IEarnHomeModelParams & {
  bannerList: IEarnPageBannerListItem[];
  isBannerLoading: boolean;
  faqList: Array<{ question: string; answer: string }>;
  isFaqLoading: boolean;
  bannerAutoPlayEnabled: boolean;
  /** Painted: the outer pager shows this page, or is swiping onto it */
  showContent: boolean;
  /** iOS's outer pager: hidden, the page keeps its layout (see below) */
  keepHiddenLayout: boolean;
  /**
   * User-initiated refresh only: an automatic load must not spin the pull
   * indicator the user never pulled
   */
  isPullRefreshing: boolean;
  /** The page's refresh: the markets and the account with the lists */
  onRefresh: () => Promise<void>;
  /** Reads the token lists again after a failed read */
  onRetryCatalog: () => Promise<void>;
  onOpenPortfolio: () => void;
  /** With the Loans phase off, the Loans tab opens Loans as its own page */
  onOpenLoans: () => void;
  onHeaderHorizontalSwipe?: (direction: 'left' | 'right') => void;
}) {
  const model = useEarnHomeModel({
    portfolioData,
    displayTotalFiatValue,
    displayEarnings24h,
    isActive,
    onRegisterRefresh,
    onRegisterBorrowRefresh,
    onBorrowNetworksChange,
  });
  const tabBarHeight = useScrollContentTabBarOffset();
  const isLoansPhase = useEarnPhonePhase('loans');
  // The guide on the phone home, with its phase (PHONE-BUILD-PLAN Phase 6)
  const isGuidePhase = useEarnPhonePhase('guide');
  const guideHome = useEarnGuideHome({
    model,
    isActive,
    enabled: isGuidePhase,
  });
  // Compare all in the Earn panel asks for a kind's list, a link for the
  // borrow side for the Loans tab; native's way back to the home carries no
  // params (popToEarnHome)
  const categoryRequest = useEarnHomeCategoryRequestStore();
  const loansTabRequestAt = useEarnHomeLoansTabRequest();
  const loansRequestAt = isLoansPhase ? loansTabRequestAt : undefined;
  // The page opened its Loans tab for it (a child's effects run before this
  // one's): a later mount does not open it again
  useEffect(() => {
    if (loansRequestAt) clearEarnHomeLoansTabRequest(loansRequestAt);
  }, [loansRequestAt]);
  const hideRetainedLayout = keepHiddenLayout && !showContent;
  const wrapTop = useCallback(
    (top: ReactElement) => (
      // disableVerticalScroll is required here (OK-59963): this wrapper drives
      // scrolling through CollapsibleTabContext, but the Earn home is a plain
      // list with no Tabs.Container above it, so the context is undefined and
      // the vertical pan swallows the drag (cancelsTouchesInView) without
      // scrolling anything. Only the horizontal tab-switch swipe is wanted
      // here; its failOffsetY lets vertical drags fall through to the list.
      <HeaderScrollGestureWrapper
        onHorizontalSwipe={onHeaderHorizontalSwipe}
        disableVerticalScroll
        // OK-61516: the banner is the bottom-most block inside this wrapper,
        // and the wrapper's horizontal pan (activeOffsetX 10) sits right on
        // top of it, so every banner swipe also armed the top-tab switch.
        // Exclude the banner's own height
        excludeBottomEdgeHeight={EARN_HOME_BANNER_BLOCK_HEIGHT}
      >
        {top}
      </HeaderScrollGestureWrapper>
    ),
    [onHeaderHorizontalSwipe],
  );
  return (
    <YStack
      testID="earn-phone-home-host"
      flex={1}
      // On iOS, display:none detaches nested PagerView children and resets the
      // banner's selected page while the outer pager shows the Browser tab
      display={showContent || keepHiddenLayout ? 'flex' : 'none'}
      opacity={hideRetainedLayout ? 0 : undefined}
      pointerEvents={hideRetainedLayout ? 'none' : undefined}
      collapsable={platformEnv.isNativeAndroid ? false : undefined}
      accessibilityElementsHidden={hideRetainedLayout || undefined}
      importantForAccessibility={
        hideRetainedLayout ? 'no-hide-descendants' : undefined
      }
    >
      <EarnPhoneHomePage
        model={model}
        isActive={isActive}
        banner={
          <EarnHomeBanner
            banners={bannerList}
            isLoading={isBannerLoading}
            autoPlayEnabled={isActive && bannerAutoPlayEnabled}
          />
        }
        wrapTop={wrapTop}
        faqList={faqList}
        isFaqLoading={isFaqLoading}
        onOpenPortfolio={onOpenPortfolio}
        onOpenLoans={onOpenLoans}
        loansContent={
          isLoansPhase ? <EarnPhoneHomeLoansTab model={model} /> : undefined
        }
        loansRequestAt={loansRequestAt}
        openCategoryRequest={categoryRequest}
        onCategoryRequestHandled={clearEarnHomeCategoryRequest}
        onRetryCatalog={onRetryCatalog}
        refreshControl={
          <RefreshControl refreshing={isPullRefreshing} onRefresh={onRefresh} />
        }
        contentBottomInset={tabBarHeight}
        guide={guideHome}
      />
    </YStack>
  );
}

export const EarnPhoneHomeHost = memo(BasicEarnPhoneHomeHost);
