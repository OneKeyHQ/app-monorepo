import { useCallback, useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import { SizableText, XStack, YStack, useMedia } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IEarnPageBannerListItem } from '@onekeyhq/shared/types/earn';

import { getEarnHomeLayout } from '../../EarnHome.utils';
import { useEarnPhonePhase } from '../../earnPhoneRollout';
import { EarnNavigation } from '../../earnUtils';
import { useIsEarnDesktopDesign } from '../../hooks/useEarnLayout';
import { EarnHomeBanner } from '../EarnHomeBanner';
import { EarnEarningsPeriodProvider } from '../EarnTotalEarned/EarnEarningsPeriodContext';
import { FAQContent } from '../FAQContent';
import {
  answerEarnHomeRequest,
  isEarnHomeRequestAnswered,
} from '../phoneHome/earnHomeRequestStore';
import { EarnPhoneHomePage } from '../phoneHome/EarnPhoneHomePage';
import { EarnPhoneHomeLoansTab } from '../phoneHome/EarnPhoneLoansTab';
import { useEarnHomeModel } from '../phoneHome/useEarnHomeModel';
import { PortfolioPendingTxsProvider } from '../PortfolioTabContent';

import { EarnAccountMarketsError } from './EarnAccountMarketsError';
import {
  EarnDesktopBorrowTab,
  useEarnDesktopOpenLoanPair,
} from './EarnDesktopBorrowTab';
import { EarnDesktopEarnTab } from './EarnDesktopEarnTab';
import { EarnDesktopGuideController } from './EarnDesktopGuideController';
import { EarnDesktopHero } from './EarnDesktopHero';
import {
  earnDesktopHomeSnapshotStore,
  getEarnDesktopHomeSnapshotScope,
  useEarnDesktopHomeSnapshot,
} from './earnDesktopHomeSnapshotStore';
import { buildKeyboardPressProps } from './earnDesktopPressable';
import { EarnDesktopRewardPills } from './EarnDesktopRewardPills';
import { EarnDesktopTiles } from './EarnDesktopTiles';
import { useEarnDesktopYourLoansProps } from './EarnDesktopYourLoans';
import { EarnPhoneHome } from './EarnPhoneHome';
import { EarnPhoneLoansPreview } from './EarnPhoneLoansPreview';
import { useEarnDesktopFadeIn } from './useEarnDesktopFadeIn';
import { useEarnDesktopOpenHoldRow } from './useEarnDesktopHoldData';
import { useEarnGuideHome } from './useEarnGuideHome';
import { useEarnHomeCategoryRequest } from './useEarnHomeCategoryRequest';
import { useEarnRouterEntries } from './useEarnRouterEntries';

import type { IEarnDesktopCategoryRequest } from './EarnDesktopEarnTab';
import type { IEarnDesktopOpenRequest } from './earnDesktopHome.utils';
import type { IEarnDesktopHomeCategoryRequest } from './useEarnHomeCategoryRequest';
import type { IUseEarnPortfolioReturn } from '../../hooks/useEarnPortfolio';

type IHomeTab = 'earn' | 'loans';

const BROWSE_ANCHOR_ID = 'earn-desktop-browse';
const BANNER_WIDTH = 460;
// The banner block's own room around its card, each side
const BANNER_INSET = 20;
// Beside the hero of an account with positions
const DESKTOP_POSITION_BANNER_HEIGHT = 264;
// The banner art's own height: a shorter hero (an account without positions)
// must not crop it
const BANNER_MIN_HEIGHT = 200;
// The banner art's proportions (700 x 400)
const BANNER_ART_RATIO = 7 / 4;
// Where the banner's dots, when there are several, end under its card
const BANNER_DOTS_HEIGHT = 14;
// The selected tab's line slides to the next one, as the app's tab bars do
// on a press
const TAB_LINE_TRANSITION = ['smooth', { duration: 220 }] as [
  'smooth',
  { duration: number },
];
const TAB_LINE_ANIMATE_ONLY = ['transform', 'width'];

type ITabPlace = { x: number; width: number };

function HomeTab({
  value,
  label,
  isActive,
  hasLine,
  onPress,
  onPlace,
  onPreload,
}: {
  value: IHomeTab;
  label: string;
  isActive: boolean;
  /** The tabs' one sliding line draws the selection instead of the border */
  hasLine: boolean;
  onPress: () => void;
  onPlace: (value: IHomeTab, place: ITabPlace) => void;
  /** Pointed at: the tab's contents can be built before the press */
  onPreload: (value: IHomeTab) => void;
}) {
  // The shared TabBar's colors: subdued until hovered or selected
  const [isHovered, setIsHovered] = useState(false);
  return (
    <YStack
      testID={`earn-desktop-tab-${value}`}
      role="tab"
      aria-selected={isActive}
      h={44}
      jc="center"
      borderBottomWidth={2}
      borderBottomColor={isActive && !hasLine ? '$text' : '$transparent'}
      cursor="pointer"
      userSelect="none"
      onHoverIn={() => {
        setIsHovered(true);
        onPreload(value);
      }}
      onHoverOut={() => setIsHovered(false)}
      onFocus={() => onPreload(value)}
      onPressIn={() => onPreload(value)}
      onPress={onPress}
      onLayout={(event) =>
        onPlace(value, {
          x: event.nativeEvent.layout.x,
          width: event.nativeEvent.layout.width,
        })
      }
      {...buildKeyboardPressProps(onPress, 2)}
    >
      <SizableText
        size="$headingXl"
        color={isActive || isHovered ? '$text' : '$textSubdued'}
      >
        {label}
      </SizableText>
    </YStack>
  );
}

function HomeTabs({
  value,
  onChange,
  onPreload,
}: {
  value: IHomeTab;
  onChange: (value: IHomeTab) => void;
  onPreload: (value: IHomeTab) => void;
}) {
  const intl = useIntl();
  const reduceMotion = useReducedMotion();
  const tabs: { value: IHomeTab; label: string }[] = [
    {
      value: 'earn',
      label: intl.formatMessage({ id: ETranslations.earn_title }),
    },
    {
      // Same words as the phone's Loans entry
      value: 'loans',
      label: intl.formatMessage({ id: ETranslations.earn_loans__action }),
    },
  ];
  const [places, setPlaces] = useState<Partial<Record<IHomeTab, ITabPlace>>>(
    {},
  );
  const handlePlace = useCallback((tab: IHomeTab, place: ITabPlace) => {
    setPlaces((prev) =>
      prev[tab]?.x === place.x && prev[tab]?.width === place.width
        ? prev
        : { ...prev, [tab]: place },
    );
  }, []);
  // Once every tab is measured; until then each draws its own border
  const line = tabs.every((tab) => places[tab.value])
    ? places[value]
    : undefined;
  return (
    <XStack gap="$8" role="tablist" position="relative">
      {tabs.map((tab) => (
        <HomeTab
          key={tab.value}
          value={tab.value}
          label={tab.label}
          isActive={tab.value === value}
          hasLine={!!line}
          onPress={() => onChange(tab.value)}
          onPlace={handlePlace}
          onPreload={onPreload}
        />
      ))}
      {line ? (
        <YStack
          position="absolute"
          left={0}
          bottom={0}
          h={2}
          borderRadius={1}
          bg="$text"
          width={line.width}
          x={line.x}
          pointerEvents="none"
          transition={reduceMotion ? undefined : TAB_LINE_TRANSITION}
          animateOnly={TAB_LINE_ANIMATE_ONLY}
        />
      ) : null}
    </XStack>
  );
}

export function EarnDesktopHome({
  previousDesktopDesign,
  portfolioData,
  displayTotalFiatValue,
  displayEarnings24h,
  bannerList,
  isBannerLoading,
  faqList,
  isFaqLoading,
  isActive,
  isRefreshing,
  onOpenPortfolio,
  onRefresh,
  onRegisterRefresh,
  onRegisterBorrowRefresh,
  onBorrowNetworksChange,
  openRequest,
  earnRequestAt,
  loansRequestAt,
  openCategoryRequest,
}: {
  previousDesktopDesign?: boolean;
  portfolioData: IUseEarnPortfolioReturn;
  displayTotalFiatValue?: string;
  displayEarnings24h?: string;
  bannerList: IEarnPageBannerListItem[];
  isBannerLoading: boolean;
  faqList: Array<{ question: string; answer: string }>;
  isFaqLoading: boolean;
  isActive: boolean;
  isRefreshing?: boolean;
  onOpenPortfolio: (options?: { focusProtocols?: string[] }) => void;
  /** The page's refresh, for the button beside Net Worth */
  onRefresh?: () => void;
  /** The page's refresh (pull or a settled Earn transaction) asks this too */
  onRegisterRefresh?: (handler: (() => Promise<void>) | null) => void;
  /** Asked once a Borrow transaction on one of these networks settles */
  onRegisterBorrowRefresh?: (handler: (() => Promise<void>) | null) => void;
  onBorrowNetworksChange?: (networkIds: string[]) => void;
  /** A token's breadcrumb on its pages: its row opens in the Earn tab */
  openRequest?: IEarnDesktopOpenRequest;
  /** The extension opened the plain home: select the Earn tab. */
  earnRequestAt?: number;
  /**
   * A link that asked for the borrow side (a notification, the retired
   * market page's address): the Loans tab opens; the time tells one request
   * from the next
   */
  loansRequestAt?: number;
  /**
   * A link that asked for one kind of token (the Earn window's Compare
   * all): the Earn tab opens on that category
   */
  openCategoryRequest?: IEarnDesktopHomeCategoryRequest;
}) {
  const intl = useIntl();
  const media = useMedia();
  const navigation = useAppNavigation();
  const isWideDesktop = useIsEarnDesktopDesign();
  // The phone design's home below 768 px once its phase is on (Phase 4);
  // today's phone-wide home until then
  const isPhoneHome = useEarnPhonePhase('home');
  const isLoansPhase = useEarnPhonePhase('loans');
  const isPhoneLayout =
    getEarnHomeLayout({ isDesktopDesign: isWideDesktop, isPhoneHome }) ===
    'phone';
  const model = useEarnHomeModel({
    previousDesktopDesign,
    desktopCatalog: isWideDesktop,
    portfolioData,
    displayTotalFiatValue,
    displayEarnings24h,
    isActive,
    totalEarnedEnabled: isWideDesktop || isPhoneLayout,
    onRegisterRefresh,
    onRegisterBorrowRefresh,
    onBorrowNetworksChange,
  });
  const {
    trendingAssets,
    fixedRateAssets,
    isAssetsLoading,
    isFixedRateLoading,
    hasAssetError,
    hasMissingAssetError,
    isRetryingAssets,
    tableStates,
    catalogRows,
    retryAssets,
    hasNoWallet,
    isPortfolioSettled,
    refresh,
    totalEarned,
    markets,
    isMarketsLoaded,
    hasListError,
    retryList,
    retryFailedReserves,
    accountMarkets,
    wallet,
    lendingOffers,
    hold,
    shares,
    totalFiatValue,
    earnings24h,
    portfolioDeposits,
    claimableRewards,
    rewardsReadOnly,
    hasPositions,
    hasPrincipalError,
    hasUnavailableTotal,
    hasPricedPrincipal,
    canShowPartialNetWorth,
    isValueUpdating,
    isEmptyPortfolio,
    arePositionsSettled,
    isBalanceLoading,
    canShowPortfolioValue,
    hasHeroReadError,
    isHeroReadFailed,
    hideUnavailableHoldings,
    showsHoldings,
    phoneShowsHoldings,
  } = model;
  // The guide: always in the desktop design; in the phone design with its
  // phase (PHONE-BUILD-PLAN Phase 6)
  const isGuidePhase = useEarnPhonePhase('guide');
  const guideHome = useEarnGuideHome({
    model,
    isActive,
    enabled: isWideDesktop || (isPhoneLayout && isGuidePhase),
  });

  const [tab, setTab] = useState<IHomeTab>('earn');
  // Earn mounts with the page; Loans mounts the first time its tab is pointed
  // at, focused, pressed, or selected so cold start does not build a hidden
  // twenty-row table and preload off-screen logos on the main thread. Once
  // mounted, a tab stays and hides while the other shows so switching back
  // costs only a display change.
  const [isLoansMounted, setIsLoansMounted] = useState(false);
  if (tab === 'loans' && !isLoansMounted) {
    setIsLoansMounted(true);
  }
  const handlePreloadTab = useCallback((value: IHomeTab) => {
    if (value === 'loans') {
      setIsLoansMounted(true);
    }
  }, []);
  // The table coming in fades in over the quick fade as the tab line slides;
  // Loans mounting as it's chosen fades in too
  const earnPanelRef = useEarnDesktopFadeIn(tab, { isEnabled: tab === 'earn' });
  const loansPanelRef = useEarnDesktopFadeIn(tab, {
    isEnabled: tab === 'loans',
    fadesOnMount: true,
  });
  const faqRef = useEarnDesktopFadeIn(tab, { isEnabled: tab === 'earn' });
  const [stackedBannerWidth, setStackedBannerWidth] = useState<number>();

  const scrollToBrowse = useCallback(() => {
    // This layout only renders on web and desktop, where the page's scroll
    // view is the document, so the browser scrolls the tabs into view
    globalThis.document
      ?.getElementById(BROWSE_ANCHOR_ID)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
  const handleOpenTokens = useCallback(() => {
    setTab('earn');
    scrollToBrowse();
  }, [scrollToBrowse]);
  // The Fixed Income card's title: the Earn tab showing Fixed Income, as
  // the Trending card's title shows the Earn tab
  const [categoryRequest, setCategoryRequest] =
    useState<IEarnDesktopCategoryRequest>();
  const handleOpenFixedIncome = useCallback(() => {
    setTab('earn');
    setCategoryRequest({ category: 'fixedIncome', at: Date.now() });
    scrollToBrowse();
  }, [scrollToBrowse]);
  // The Loans card's title, as the Trending card's opens the Earn tab
  const handleOpenLoansTab = useCallback(() => {
    setTab('loans');
    scrollToBrowse();
  }, [scrollToBrowse]);
  // The row asked for is in the Earn tab
  useEffect(() => {
    if (openRequest) {
      setTab('earn');
    }
  }, [openRequest]);
  useEffect(() => {
    if (earnRequestAt !== undefined) {
      setTab('earn');
    }
  }, [earnRequestAt]);
  const handleOpenHoldRow = useEarnDesktopOpenHoldRow(wallet, hold);
  const handleOpenLoanPair = useEarnDesktopOpenLoanPair();
  // The account's loans over the Loans list, each opening its market's card
  // on My portfolio
  const yourLoans = useEarnDesktopYourLoansProps(accountMarkets);

  // The "+N" reward pill: My portfolio on its Rewards tab, where the rest
  // of the rewards are (demo 10-29)
  const onOpenRewards = useCallback(
    () =>
      EarnNavigation.pushToEarnPositions(navigation, { focusTab: 'rewards' }),
    [navigation],
  );

  // The phone layout's entries and its sections' full lists are pages
  const handleOpenTokensPage = useCallback(
    () => EarnNavigation.pushToEarnTokens(navigation),
    [navigation],
  );
  const handleOpenLoansPage = useCallback(
    () => EarnNavigation.pushToEarnLoans(navigation),
    [navigation],
  );
  // A link that asked for the borrow side opens the Loans tab, and at a
  // phone's width, where the home has no tabs, the Loans page (demo 11-10:
  // the market's own page, where such links went, is retired)
  useEffect(() => {
    if (!loansRequestAt || isEarnHomeRequestAnswered('loans', loansRequestAt)) {
      return;
    }
    answerEarnHomeRequest('loans', loansRequestAt);
    if (isWideDesktop) {
      handleOpenLoansTab();
    } else if (!isPhoneLayout) {
      // The phone design's home opens its own Loans tab
      handleOpenLoansPage();
    }
  }, [
    handleOpenLoansPage,
    handleOpenLoansTab,
    isPhoneLayout,
    isWideDesktop,
    loansRequestAt,
  ]);
  // A link that asked for one kind of token opens the Earn tab on it, the
  // other filters let go. Compare all comes back to the list its window
  // opened over: the tab keeps the row open there in place, or shows the
  // list (OK-69081)
  const handleOpenCategory = useCallback(
    (request: IEarnDesktopHomeCategoryRequest) => {
      setTab('earn');
      setCategoryRequest({
        category: request.category,
        at: request.at,
        keepsPlace: true,
      });
    },
    [],
  );
  useEarnHomeCategoryRequest({
    // The phone design's home opens the kind's list itself
    request: isPhoneLayout ? undefined : openCategoryRequest,
    isWide: isWideDesktop,
    onOpenTab: handleOpenCategory,
    onOpenTokensPage: handleOpenTokensPage,
  });
  const handleOpenProtocolsPage = useCallback(
    () => EarnNavigation.pushToEarnAllProtocols(navigation),
    [navigation],
  );
  const handleOpenHoldingsPage = useCallback(
    () => EarnNavigation.pushToEarnHoldings(navigation),
    [navigation],
  );
  // The routers' quick entries: the phone's Earn and Loans tiles. The wide
  // home has none: its holdings and Loans rows open the routers themselves
  const { openEarnRouter, openLoansRouter } = useEarnRouterEntries({
    holdRows: hold.rows,
    walletGroups: wallet.networkGroups,
    markets,
  });
  const bannerCount = bannerList.filter(
    (banner) =>
      Boolean(banner.bannerId) && Boolean(banner.backgroundImage?.trim()),
  ).length;
  const hasBannerContent = isBannerLoading || bannerCount > 0;
  // Beside the hero from 1024 up. Below, the hero needs the whole row and the
  // banner goes under it, as on the phone
  const hasBanner = media.gtLg && hasBannerContent;
  const hasStackedBanner = !media.gtLg && hasBannerContent;
  const bannerCardHeight = isEmptyPortfolio
    ? BANNER_MIN_HEIGHT
    : DESKTOP_POSITION_BANNER_HEIGHT;
  // Under the hero the card keeps the art's proportions, so the art shows
  // whole: as wide as the page, up to the width of the card beside the hero
  // on a wide screen. Narrower than the art, it keeps the art's height, as
  // the phone app does
  const stackedBannerCardHeight = stackedBannerWidth
    ? Math.max(
        BANNER_MIN_HEIGHT,
        Math.round((stackedBannerWidth - 2 * BANNER_INSET) / BANNER_ART_RATIO),
      )
    : BANNER_MIN_HEIGHT;
  const pendingTxsValue = useMemo(
    () => ({
      onRefresh: refresh,
      positionAssets: portfolioData.positionAssets,
    }),
    [refresh, portfolioData.positionAssets],
  );
  // One element across renders, so the memoized hero keeps it
  const rewardPills = useMemo(
    () => (
      <EarnDesktopRewardPills
        rows={claimableRewards}
        readOnly={rewardsReadOnly}
        onOpenMore={onOpenRewards}
      />
    ),
    [claimableRewards, onOpenRewards, rewardsReadOnly],
  );

  const desktopSnapshotScope =
    isWideDesktop && model.hasCurrentDesktopOwner && !hasNoWallet
      ? getEarnDesktopHomeSnapshotScope({
          accountId: model.activeAccount.account?.id,
          indexedAccountId:
            model.activeAccount.account?.indexedAccountId ||
            model.activeAccount.indexedAccount?.id,
          accountMarketsScope: accountMarkets.accountScope,
          currencyId: model.currencyId,
        })
      : '';
  const cachedHomeSnapshot = useEarnDesktopHomeSnapshot(desktopSnapshotScope);
  const isCompleteHeroValuation =
    Boolean(desktopSnapshotScope) &&
    !isBalanceLoading &&
    !isValueUpdating &&
    !hasUnavailableTotal &&
    !hasHeroReadError &&
    earnings24h !== undefined;
  const isHoldDisplayReady = hold.isLoaded && !hold.isDisplayUnavailable;

  useEffect(() => {
    if (!desktopSnapshotScope) return;
    if (isEmptyPortfolio) {
      earnDesktopHomeSnapshotStore.save(desktopSnapshotScope, {
        hasPositions: false,
        shares: null,
        ...(isHoldDisplayReady ? { holdRows: hold.rows } : {}),
      });
      return;
    }
    if (isCompleteHeroValuation && hasPositions) {
      earnDesktopHomeSnapshotStore.save(desktopSnapshotScope, {
        hasPositions: true,
        shares,
      });
    }
  }, [
    desktopSnapshotScope,
    hasPositions,
    hold.rows,
    isCompleteHeroValuation,
    isEmptyPortfolio,
    isHoldDisplayReady,
    shares,
  ]);

  useEffect(() => {
    if (!desktopSnapshotScope || !isHoldDisplayReady) {
      return;
    }
    if (hasPositions || isEmptyPortfolio) {
      earnDesktopHomeSnapshotStore.save(desktopSnapshotScope, {
        hasPositions,
        ...(isEmptyPortfolio ? { shares: null } : {}),
        holdRows: hold.rows,
      });
    }
  }, [
    desktopSnapshotScope,
    hasPositions,
    hold.rows,
    isEmptyPortfolio,
    isHoldDisplayReady,
  ]);

  const isConfirmedOrCachedEmpty =
    hasNoWallet ||
    isEmptyPortfolio ||
    (!hasPositions &&
      !arePositionsSettled &&
      cachedHomeSnapshot?.hasPositions === false);
  const effectiveDesktopHasPositions =
    !isConfirmedOrCachedEmpty &&
    (hasPositions || cachedHomeSnapshot?.hasPositions === true);

  const cachedReadOnlyHoldRows = useMemo(
    () =>
      cachedHomeSnapshot?.holdRows?.map((row) =>
        row.offersUnavailable ? row : { ...row, offersUnavailable: true },
      ),
    [cachedHomeSnapshot?.holdRows],
  );

  let desktopHoldRows = hold.rows;
  if (hasNoWallet) {
    desktopHoldRows = [];
  } else if (isHoldDisplayReady) {
    desktopHoldRows = hold.rows;
  } else if (cachedReadOnlyHoldRows !== undefined) {
    desktopHoldRows = cachedReadOnlyHoldRows;
  } else {
    desktopHoldRows = [];
  }
  // Never block first-screen browsing with the 5-row Hold-to-Earn skeleton
  // while balance/recommendation reads are in flight (OK-69908). Suppress the
  // empty-account offer tiles only until portfolio positions settle.
  const desktopTilesLoading = false;
  const suppressesDesktopOfferTiles =
    effectiveDesktopHasPositions ||
    (!isConfirmedOrCachedEmpty && !arePositionsSettled);

  const hasHoldError =
    !(
      isWideDesktop &&
      isConfirmedOrCachedEmpty &&
      desktopHoldRows.length === 0
    ) && Boolean(hold.failedSymbols?.length);
  // One Retry for one read (OK-69806): on a wide screen the Earn tab's list
  // says the tokens it is missing and reads them again itself, as the phone
  // home's list does, so this line leaves them to it while that list is in
  // view. Under the Loans tab nothing else says them
  const saysAssetError =
    hasAssetError && !(isWideDesktop && hasMissingAssetError && tab === 'earn');
  const assetError =
    saysAssetError || hasHoldError ? (
      <EarnAccountMarketsError
        testID="earn-assets-retry"
        details={isWideDesktop ? undefined : hold.failedSymbols?.join(', ')}
        onRetry={async () => {
          await Promise.all([
            ...(saysAssetError ? [retryAssets()] : []),
            ...(hasHoldError ? [hold.retry()] : []),
          ]);
        }}
        isRetrying={(saysAssetError && isRetryingAssets) || hold.isRetrying}
      />
    ) : null;
  // A failed read of the hero's own figures says so wherever it leaves them
  // not whole. A wallet balance that failed leaves them whole: beside a value
  // and a refresh button, that needs no line
  const homeReadError =
    isHeroReadFailed ||
    ((accountMarkets.hasError || wallet.hasError || hasPrincipalError) &&
      (!canShowPortfolioValue || !onRefresh)) ? (
      <EarnAccountMarketsError
        testID="earn-home-data-retry"
        title={
          canShowPartialNetWorth
            ? intl.formatMessage({
                id: ETranslations.subsidy_records_partial__msg,
              })
            : undefined
        }
        onRetry={async () => {
          await Promise.all([
            ...(accountMarkets.hasError ? [accountMarkets.refresh()] : []),
            ...(wallet.hasError ? [wallet.refresh()] : []),
            ...(hasPrincipalError
              ? [(portfolioData.retryFailedPositions ?? refresh)()]
              : []),
          ]);
        }}
      />
    ) : null;
  // A phone-wide screen gets the phone's arrangement of the same data
  if (!isWideDesktop) {
    const stackedBanner = hasBannerContent ? (
      // Capped as under the hero on a wider screen, so the art keeps its
      // proportions and the card its weight; centered there, so the space
      // beside it is even
      <YStack
        w="100%"
        maxWidth={BANNER_WIDTH}
        alignSelf="center"
        onLayout={(event) =>
          setStackedBannerWidth(Math.round(event.nativeEvent.layout.width))
        }
      >
        <EarnHomeBanner
          banners={bannerList}
          isLoading={isBannerLoading}
          cardHeight={stackedBannerCardHeight}
        />
      </YStack>
    ) : null;
    if (isPhoneLayout) {
      return (
        <EarnPhoneHomePage
          model={model}
          isActive={isActive}
          guide={guideHome}
          banner={stackedBanner}
          faqList={faqList}
          isFaqLoading={isFaqLoading}
          isRefreshing={isRefreshing}
          onRefresh={onRefresh}
          onOpenPortfolio={onOpenPortfolio}
          // The Loans phase's tab; before it, a preview over the Loans page
          loansContent={
            isLoansPhase ? (
              <EarnPhoneHomeLoansTab model={model} />
            ) : (
              <EarnPhoneLoansPreview
                markets={markets}
                isMarketsLoaded={isMarketsLoaded}
                hasListError={hasListError}
                retryList={retryList}
                retryFailedReserves={retryFailedReserves}
                onOpenPair={handleOpenLoanPair}
                onOpenAll={handleOpenLoansPage}
              />
            )
          }
          earnRequestAt={earnRequestAt}
          loansRequestAt={loansRequestAt}
          openCategoryRequest={openCategoryRequest}
        />
      );
    }
    const phoneHero = (
      <EarnDesktopHero
        totalFiatValue={totalFiatValue}
        hasUnpricedPosition={hasUnavailableTotal}
        isValueUpdating={isValueUpdating}
        hasPricedPrincipal={hasPricedPrincipal}
        earnings24h={earnings24h}
        totalEarned={totalEarned}
        isTotalEarnedPaused={!isActive}
        shares={shares}
        isLoading={isBalanceLoading}
        isRefreshing={isRefreshing}
        hasPositions={hasPositions}
        isEmptyPortfolio={isEmptyPortfolio}
        hasReadError={hasHeroReadError}
        onOpenPortfolio={onOpenPortfolio}
        onRefresh={onRefresh}
        rewards={rewardPills}
        hidesSplit
      />
    );
    return (
      // One Total earned period for the page, back to All once it is left
      <EarnEarningsPeriodProvider>
        <PortfolioPendingTxsProvider value={pendingTxsValue}>
          <EarnPhoneHome
            header={
              <>
                {phoneHero}
                {homeReadError}
              </>
            }
            banner={stackedBanner}
            assetsError={assetError}
            showsHoldings={
              phoneShowsHoldings &&
              !isEmptyPortfolio &&
              !hideUnavailableHoldings &&
              (!hasMissingAssetError || hold.rows.length > 0)
            }
            isHoldLoading={!hasNoWallet && !hold.isDisplayReady}
            holdRows={hold.rows}
            markets={markets}
            isMarketsLoaded={isMarketsLoaded}
            hasListError={hasListError}
            retryList={retryList}
            retryFailedReserves={retryFailedReserves}
            faqList={faqList}
            isFaqLoading={isFaqLoading}
            onOpenTokens={handleOpenTokensPage}
            onOpenLoans={handleOpenLoansPage}
            onOpenEarnRouter={openEarnRouter}
            onOpenLoansRouter={openLoansRouter}
            onOpenProtocols={handleOpenProtocolsPage}
            onOpenHoldRow={handleOpenHoldRow}
            onOpenHoldings={handleOpenHoldingsPage}
            onOpenLoanPair={handleOpenLoanPair}
          />
        </PortfolioPendingTxsProvider>
      </EarnEarningsPeriodProvider>
    );
  }

  const desktopHero = (
    <EarnDesktopHero
      totalFiatValue={totalFiatValue}
      hasUnpricedPosition={hasUnavailableTotal}
      isValueUpdating={isValueUpdating}
      hasPricedPrincipal={hasPricedPrincipal}
      earnings24h={earnings24h}
      totalEarned={totalEarned}
      isTotalEarnedPaused={!isActive}
      shares={shares}
      cachedShares={!isEmptyPortfolio ? cachedHomeSnapshot?.shares : undefined}
      isLoading={isBalanceLoading}
      isRefreshing={isRefreshing}
      hasPositions={hasPositions}
      isEmptyPortfolio={isEmptyPortfolio}
      hasReadError={hasHeroReadError}
      minHeight={hasBanner ? bannerCardHeight : undefined}
      onOpenPortfolio={onOpenPortfolio}
      onRefresh={onRefresh}
      rewards={rewardPills}
      useDesktopHomeHint
    />
  );
  return (
    <EarnEarningsPeriodProvider>
      <PortfolioPendingTxsProvider value={pendingTxsValue}>
        {/* This controller stays mounted while the modal covers the home. */}
        <EarnDesktopGuideController guide={guideHome} />
        <YStack px="$pagePadding" pt="$6" pb="$10">
          {/* Sections sit the same distance apart: from the last line of one to
            the title of the next is 48 px, here and before the tabs below */}
          <YStack gap="$8">
            {/* The dots sit below the card, outside the height of this row. */}
            <XStack gap="$5" ai="flex-start">
              {desktopHero}
              {hasBanner ? (
                // As tall as the card only: the dots under it (several banners)
                // hang into the gap above the tiles instead of pushing them down.
                // The wider right margin puts the card's edge on the tiles' edge
                <YStack
                  w={BANNER_WIDTH}
                  h={bannerCardHeight}
                  flexShrink={0}
                  ml="$-3"
                  mr="$-5"
                  overflow="visible"
                >
                  <EarnHomeBanner
                    banners={bannerList}
                    isLoading={isBannerLoading}
                    cardHeight={bannerCardHeight}
                  />
                </YStack>
              ) : null}
            </XStack>
            {hasStackedBanner ? (
              // The banner block pads itself out to the page edge, so it takes
              // the page padding back; capped, it stays on the page's left edge.
              // It counts as tall as its card, dots included when there are
              // several; the room it keeps under them hangs into the gap, so
              // the offer cards below follow as closely as the banner follows
              // the hero. The holdings section is a titled section of its own
              // and keeps the full gap, as on wide screens
              <YStack
                mx="$-5"
                maxWidth={BANNER_WIDTH}
                mt="$-3"
                mb={showsHoldings ? 0 : '$-3'}
                h={
                  stackedBannerCardHeight +
                  (bannerCount > 1 ? BANNER_DOTS_HEIGHT : 0)
                }
                overflow="visible"
                onLayout={(event) =>
                  setStackedBannerWidth(
                    Math.round(event.nativeEvent.layout.width),
                  )
                }
              >
                <EarnHomeBanner
                  banners={bannerList}
                  isLoading={isBannerLoading}
                  cardHeight={stackedBannerCardHeight}
                />
              </YStack>
            ) : null}
            {homeReadError}
            {assetError}

            <EarnDesktopTiles
              markets={markets}
              isMarketsLoaded={isMarketsLoaded}
              isActive={isActive}
              refreshGeneration={model.refreshGeneration}
              catalogRows={catalogRows}
              holdRows={desktopHoldRows}
              hasPositions={suppressesDesktopOfferTiles}
              isLoading={desktopTilesLoading}
              trendingAssets={trendingAssets}
              fixedRateAssets={fixedRateAssets}
              isTrendingLoading={isAssetsLoading}
              isFixedRateLoading={isFixedRateLoading}
              lendingOffers={lendingOffers}
              onOpenLoans={handleOpenLoansTab}
              onOpenTokens={handleOpenTokens}
              onOpenFixedIncome={handleOpenFixedIncome}
              onOpenHoldRow={handleOpenHoldRow}
              onOpenLoanPair={handleOpenLoanPair}
              guide={guideHome}
            />
          </YStack>
          {/* 40 px, plus the room over the tab labels in their boxes, makes the
            same 48 px */}
          <YStack id={BROWSE_ANCHOR_ID} gap="$5" mt="$10">
            <HomeTabs
              value={tab}
              onChange={setTab}
              onPreload={handlePreloadTab}
            />
            <YStack
              ref={earnPanelRef}
              display={tab === 'earn' ? 'flex' : 'none'}
            >
              <EarnDesktopEarnTab
                refreshGeneration={model.refreshGeneration}
                catalogRows={catalogRows}
                accountEntries={accountMarkets.entries}
                positionReadState={model.positionReadState}
                catalogStates={tableStates}
                onRetryCatalog={retryAssets}
                isRetryingCatalog={isRetryingAssets}
                trendingAssets={trendingAssets}
                fixedRateAssets={fixedRateAssets}
                deposits={portfolioDeposits}
                lendingOffers={lendingOffers}
                walletHoldings={wallet.holdings}
                accountScope={accountMarkets.accountScope}
                accountRankReady={
                  hasNoWallet ||
                  (isPortfolioSettled && (wallet.isLoaded || wallet.hasError))
                }
                accountMarketsSettled={
                  hasNoWallet ||
                  accountMarkets.hasSettled ||
                  accountMarkets.hasError
                }
                showWalletColumn={!hasNoWallet}
                isWalletKnown={wallet.isLoaded && !wallet.hasError}
                openRequest={openRequest}
                categoryRequest={categoryRequest}
                onShowList={scrollToBrowse}
              />
            </YStack>
            {isLoansMounted ? (
              <YStack
                ref={loansPanelRef}
                display={tab === 'loans' ? 'flex' : 'none'}
              >
                <EarnDesktopBorrowTab
                  isActive={isActive}
                  refreshGeneration={model.refreshGeneration}
                  markets={markets}
                  isLoaded={isMarketsLoaded}
                  hasListError={hasListError}
                  retryList={retryList}
                  retryFailedReserves={retryFailedReserves}
                  walletNetworkGroups={wallet.networkGroups}
                  isWalletLoaded={wallet.isLoaded}
                  hasWalletError={wallet.hasError}
                  retryWallet={wallet.refresh}
                  onOpenPair={handleOpenLoanPair}
                  yourLoans={yourLoans}
                />
              </YStack>
            ) : null}
          </YStack>
          {/* The questions are about Earn; Borrow's are per reserve and live on
            its pages */}
          {faqList.length || isFaqLoading ? (
            <YStack
              ref={faqRef}
              gap="$2"
              mt="$10"
              display={tab === 'earn' ? 'flex' : 'none'}
            >
              <SizableText size="$headingXl">
                {intl.formatMessage({ id: ETranslations.global_faqs })}
              </SizableText>
              <FAQContent faqList={faqList} isLoading={isFaqLoading} />
            </YStack>
          ) : null}
        </YStack>
      </PortfolioPendingTxsProvider>
    </EarnEarningsPeriodProvider>
  );
}
