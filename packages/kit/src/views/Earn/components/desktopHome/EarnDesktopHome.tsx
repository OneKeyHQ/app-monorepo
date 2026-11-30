import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import { SizableText, XStack, YStack, useMedia } from '@onekeyhq/components';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPageBannerListItem } from '@onekeyhq/shared/types/earn';

import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { hasPositiveBorrowBalance } from '../../../Borrow/components/borrowBalance.utils';
import { EarnNavigation } from '../../earnUtils';
import { EarnHomeBanner } from '../EarnHomeBanner';
import { FAQContent } from '../FAQContent';
import { PortfolioPendingTxsProvider } from '../PortfolioTabContent';

import { EarnAccountMarketsError } from './EarnAccountMarketsError';
import {
  EarnDesktopBorrowTab,
  useEarnDesktopOpenLoanPair,
} from './EarnDesktopBorrowTab';
import { EarnDesktopEarnTab } from './EarnDesktopEarnTab';
import { EarnDesktopGuideCard } from './EarnDesktopGuideCard';
import { EarnDesktopGuideController } from './EarnDesktopGuideController';
import { EarnDesktopHero } from './EarnDesktopHero';
import {
  buildProtocolShares,
  collectTileRows,
  computeNetWorth,
  deriveLendingSupply,
  estimateBorrowInterest24h,
  getAirdropPrincipal,
  isHomeSubtotalUpdating,
  sumBorrowedFiat,
  sumPortfolioDeposits,
} from './earnDesktopHome.utils';
import { buildKeyboardPressProps } from './earnDesktopPressable';
import { EarnDesktopRewardPills } from './EarnDesktopRewardPills';
import { EarnDesktopTiles } from './EarnDesktopTiles';
import { useEarnDesktopOpenYourLoan } from './EarnDesktopYourLoans';
import {
  clearHomeNetWorth,
  getHomeNetWorthAccountKey,
  publishHomeNetWorth,
} from './earnNetWorthStore';
import { EarnPhoneHome } from './EarnPhoneHome';
import { useContentStable } from './useContentStable';
import { useEarnDesktopFadeIn } from './useEarnDesktopFadeIn';
import { useEarnDesktopGuide } from './useEarnDesktopGuide';
import { useEarnDesktopGuideScope } from './useEarnDesktopGuideScope';
import {
  useEarnDesktopHoldData,
  useEarnDesktopOpenHoldRow,
  useReadyToEarnSummary,
} from './useEarnDesktopHoldData';
import { useEarnGuideScroll } from './useEarnGuideScroll';
import { useEarnGuideSelectorGuard } from './useEarnGuideSelectorGuard';
import { useEarnPageAvailableAssets } from './useEarnPageAvailableAssets';
import { useEarnRouterEntries } from './useEarnRouterEntries';

import type { IEarnDesktopCategoryRequest } from './EarnDesktopEarnTab';
import type { IEarnDesktopOpenRequest } from './earnDesktopHome.utils';
import type { IUseEarnPortfolioReturn } from '../../hooks/useEarnPortfolio';

type IHomeTab = 'earn' | 'loans';

// Whether an account held tokens for Earns on your holding when the phone
// layout last loaded: while it loads again, the section keeps placeholder
// rows unless the account is known to have none, so they don't show and
// then leave
const hadHoldRowsByAccount = new Map<string, boolean>();

const BROWSE_ANCHOR_ID = 'earn-desktop-browse';
const BANNER_WIDTH = 460;
// The banner block's own room around its card, each side
const BANNER_INSET = 20;
// Web matches the measured hero height. Desktop uses the portfolio state.
const DESKTOP_POSITION_BANNER_HEIGHT = 264;
const BANNER_CARD_HEIGHT = 232;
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
  onRegisterGuideScroll,
  openRequest,
  loansRequestAt,
}: {
  portfolioData: IUseEarnPortfolioReturn;
  displayTotalFiatValue?: string;
  displayEarnings24h?: string;
  bannerList: IEarnPageBannerListItem[];
  isBannerLoading: boolean;
  faqList: Array<{ question: string; answer: string }>;
  isFaqLoading: boolean;
  isActive: boolean;
  isRefreshing?: boolean;
  onOpenPortfolio: () => void;
  /** The page's refresh, for the button beside Net Worth */
  onRefresh?: () => void;
  /** The page's refresh (pull or a settled Earn transaction) asks this too */
  onRegisterRefresh?: (handler: (() => Promise<void>) | null) => void;
  /** Asked once a Borrow transaction on one of these networks settles */
  onRegisterBorrowRefresh?: (handler: (() => Promise<void>) | null) => void;
  onBorrowNetworksChange?: (networkIds: string[]) => void;
  onRegisterGuideScroll?: (handler: ((offset: number) => void) | null) => void;
  /** A token's breadcrumb on its pages: its row opens in the Earn tab */
  openRequest?: IEarnDesktopOpenRequest;
  /**
   * A link that asked for the borrow side (a notification, the retired
   * market page's address): the Loans tab opens; the time tells one request
   * from the next
   */
  loansRequestAt?: number;
}) {
  const intl = useIntl();
  const media = useMedia();
  const navigation = useAppNavigation();
  const {
    trendingAssets,
    fixedRateAssets,
    trendingLoading: isAssetsLoading,
    fixedRateLoading: isFixedRateLoading,
    hasAssetError,
    hasMissingAssetError,
    isRetryingAssets,
    tableStates,
    retryAssets,
  } = useEarnPageAvailableAssets({ isHome: true, enabled: isActive });
  const { isSettled: isPortfolioSettled, refresh } = portfolioData;
  const investments = useContentStable(portfolioData.investments);
  const { activeAccount } = useActiveAccount({ num: 0 });
  // With no wallet there is nothing held or deposited to wait for: the hero
  // and the offer cards show as they are, not under a wallet's skeletons
  const hasNoWallet =
    activeAccount.ready &&
    !activeAccount.account &&
    !activeAccount.indexedAccount;

  const {
    isAccountAligned,
    marketList,
    markets,
    isMarketsLoaded,
    hasFailedReserves,
    hasListError,
    retryList,
    retryFailedReserves,
    accountMarkets,
    wallet,
    lending,
    lendingOffers,
    hold,
  } = useEarnDesktopHoldData({
    isActive,
    investments,
    trendingAssets,
    fixedRateAssets,
    isAssetsLoading: isAssetsLoading || isFixedRateLoading,
  });

  const refreshAccountMarkets = accountMarkets.refresh;
  const refreshWallet = wallet.refresh;
  useEffect(() => {
    // A settled transaction moves the wallet's balances as well as the
    // lending positions
    const handler = async () => {
      await Promise.all([refreshAccountMarkets(), refreshWallet()]);
    };
    onRegisterRefresh?.(handler);
    onRegisterBorrowRefresh?.(handler);
    return () => {
      onRegisterRefresh?.(null);
      onRegisterBorrowRefresh?.(null);
    };
  }, [
    onRegisterBorrowRefresh,
    onRegisterRefresh,
    refreshAccountMarkets,
    refreshWallet,
  ]);
  const marketNetworksKey = Array.from(
    new Set(marketList.map((market) => market.networkId)),
  ).join(',');
  useEffect(() => {
    onBorrowNetworksChange?.(
      marketNetworksKey ? marketNetworksKey.split(',') : [],
    );
  }, [marketNetworksKey, onBorrowNetworksChange]);

  const isWideDesktop = platformEnv.isDesktop && media.gtMd;
  const airdropPrincipal = useMemo(
    () => getAirdropPrincipal(platformEnv.isDesktop ? investments : []),
    [investments],
  );
  const availableAirdropPrincipal = useMemo(
    () =>
      portfolioData.availableInvestments
        ? getAirdropPrincipal(portfolioData.availableInvestments)
        : airdropPrincipal,
    [portfolioData.availableInvestments, airdropPrincipal],
  );
  const hasMarketReadError = Boolean(
    platformEnv.isDesktop && accountMarkets.hasError,
  );
  const useVerifiedMarketEntries =
    platformEnv.isDesktop &&
    (!accountMarkets.hasPositionSnapshot || hasMarketReadError);
  const visibleInvestments = platformEnv.isDesktop
    ? (portfolioData.availableInvestments ?? investments)
    : investments;
  const currentMarkets = useMemo(
    () =>
      useVerifiedMarketEntries
        ? accountMarkets.entries.filter(
            (entry) =>
              !entry.accountDataUnavailable && !entry.accountIdentityUnverified,
          )
        : accountMarkets.entries,
    [accountMarkets.entries, useVerifiedMarketEntries],
  );
  const visibleLending = useMemo(
    () =>
      useVerifiedMarketEntries || portfolioData.availableInvestments
        ? deriveLendingSupply({
            entries: currentMarkets,
            investments: visibleInvestments,
          })
        : lending,
    [
      useVerifiedMarketEntries,
      portfolioData.availableInvestments,
      currentMarkets,
      visibleInvestments,
      lending,
    ],
  );
  const valuedSupply = visibleLending.lendingTotal;
  const currentLoans = useVerifiedMarketEntries
    ? currentMarkets
    : accountMarkets.loans;
  const valuedDebt = useMemo(
    () => sumBorrowedFiat(currentLoans),
    [currentLoans],
  );
  const borrowInterest24h = useMemo(
    () => estimateBorrowInterest24h(currentLoans),
    [currentLoans],
  );
  const shares = useMemo(
    () =>
      buildProtocolShares({
        investments: visibleInvestments.map((investment) => {
          const extra = availableAirdropPrincipal.byInvestment.get(investment);
          return extra
            ? {
                ...investment,
                totalFiatValue: extra
                  .plus(investment.totalFiatValue || 0)
                  .toFixed(),
              }
            : investment;
        }),
        lendingSupplies: visibleLending.lendingSupplies,
      }),
    [
      visibleInvestments,
      visibleLending.lendingSupplies,
      availableAirdropPrincipal,
    ],
  );
  const totalFiatValue = computeNetWorth({
    depositsFiatValue: availableAirdropPrincipal.value
      .plus(displayTotalFiatValue || 0)
      .toFixed(),
    lendingTotal: valuedSupply,
    borrowedTotal: valuedDebt,
  });
  // The supply counted in net worth earns too
  // Airdrop details can contain principal or rewards, but never contribute
  // estimated daily yield. Only normal positions and lending supply own it.
  const earningsAvailable =
    !platformEnv.isDesktop ||
    (isPortfolioSettled &&
      (portfolioData.principalRead === 'complete' ||
        portfolioData.principalRead === 'airdropIncomplete') &&
      accountMarkets.hasPositionSnapshot &&
      !hasMarketReadError);
  const earnings24h = earningsAvailable
    ? new BigNumber(displayEarnings24h ?? 0)
        .plus(visibleLending.interest24h)
        .toFixed()
    : undefined;
  const portfolioDeposits = useMemo(
    () => sumPortfolioDeposits(investments),
    [investments],
  );
  // The rewards ready to claim now, the largest first
  const claimableRewards = useMemo(
    () =>
      collectTileRows(investments).rewards.rows.filter(
        (row) => !row.isPending && row.action,
      ),
    [investments],
  );
  const hasUnpricedLending =
    platformEnv.isDesktop &&
    accountMarkets.entries.some(({ market, reserves }) => {
      const marketKey = buildBorrowMarketKey(market);
      return (
        reserves?.supplied?.assets?.some(
          (asset) =>
            lending.supplied.has(
              `${marketKey}:${asset.reserveAddress.toLowerCase()}`,
            ) &&
            hasPositiveBorrowBalance(asset.suppliedAmount) &&
            !new BigNumber(asset.suppliedAmount.fiatValue ?? '').gt(0),
        ) ||
        reserves?.borrowed?.assets?.some(
          (asset) =>
            hasPositiveBorrowBalance(asset.borrowedAmount) &&
            !new BigNumber(asset.borrowedAmount.fiatValue ?? '').gt(0),
        )
      );
    });
  const hasPositions = platformEnv.isDesktop
    ? airdropPrincipal.hasPrincipal ||
      lending.lendingTotal > 0 ||
      investments.some(
        (investment) =>
          investment.assets.length > 0 ||
          new BigNumber(investment.totalFiatValue).gt(0),
      ) ||
      accountMarkets.entries.some(({ reserves }) =>
        reserves?.supplied?.assets?.some((asset) =>
          hasPositiveBorrowBalance(asset.suppliedAmount),
        ),
      ) ||
      accountMarkets.loans.length > 0
    : investments.length > 0 ||
      lending.lendingTotal > 0 ||
      accountMarkets.loans.length > 0;
  const isPrincipalVerified =
    !platformEnv.isDesktop || portfolioData.principalRead === 'complete';
  const hasPrincipalError =
    platformEnv.isDesktop &&
    (portfolioData.principalRead === 'failed' ||
      portfolioData.principalRead === 'airdropIncomplete');
  const hasUnavailableTotal =
    hasUnpricedLending ||
    airdropPrincipal.hasMissingPrice ||
    portfolioData.hasUnpricedPrincipal ||
    hasPrincipalError ||
    hasMarketReadError;

  const hasPricedPrincipal =
    availableAirdropPrincipal.value.gt(0) ||
    valuedSupply > 0 ||
    valuedDebt.gt(0) ||
    new BigNumber(displayTotalFiatValue ?? 0).gt(0);
  const hasCurrentDesktopOwner = Boolean(
    platformEnv.isDesktop &&
    activeAccount.ready &&
    isAccountAligned &&
    (!wallet.isExternalOwner || (wallet.ownerToken && wallet.isOwnerCurrent())),
  );
  const isValueUpdating = isHomeSubtotalUpdating({
    canDisplay: hasCurrentDesktopOwner && !hasNoWallet,
    hasPricedPrincipal,
    principalRead: portfolioData.principalRead,
    isPortfolioSettled,
    hasPositionSnapshot: accountMarkets.hasPositionSnapshot,
    hasReadError: hasMarketReadError,
  });

  // The wide desktop's empty portfolio is independent of the guide's
  // visibility and of the separate wallet holdings lookup.
  const showEmptyPortfolioHome =
    isWideDesktop &&
    hasCurrentDesktopOwner &&
    !hasPositions &&
    (hasNoWallet ||
      (isPortfolioSettled &&
        isPrincipalVerified &&
        accountMarkets.hasPositionSnapshot &&
        !accountMarkets.hasError));
  const canShowReadyToEarn =
    !isWideDesktop &&
    !hasPositions &&
    isPrincipalVerified &&
    isPortfolioSettled &&
    hold.isLoaded &&
    hold.rows.length > 0 &&
    !hasAssetError &&
    !hold.failedSymbols?.length &&
    !hasFailedReserves &&
    !accountMarkets.hasError &&
    !wallet.hasError;
  const marketsPending = !isMarketsLoaded || !accountMarkets.isLoaded;
  const readyToEarn = useReadyToEarnSummary({
    rows: hold.rows,
    scope: hold.summaryScope,
    canDisplay: canShowReadyToEarn,
    marketsPending,
  });
  // Publishing the account total still requires every source to settle.
  const isHeroLoading =
    !hasNoWallet &&
    (!isPortfolioSettled ||
      !isPrincipalVerified ||
      !accountMarkets.isLoaded ||
      (!hasPositions && !hasMissingAssetError && !hold.isLoaded));
  // A retained Ready to earn total is for this hero only. Publishing wallet
  // net worth still waits for the current account-market read.
  const isHeroDisplayLoading = platformEnv.isDesktop
    ? !hasNoWallet &&
      !readyToEarn &&
      !isValueUpdating &&
      (!isPortfolioSettled ||
        !isPrincipalVerified ||
        !accountMarkets.hasPositionSnapshot ||
        (!hasPositions &&
          !showEmptyPortfolioHome &&
          !hasMissingAssetError &&
          !hold.isLoaded))
    : !readyToEarn && (isHeroLoading || (canShowReadyToEarn && marketsPending));
  const isBalanceLoading =
    (platformEnv.isDesktop && !hasCurrentDesktopOwner) ||
    (isHeroDisplayLoading && !hasPrincipalError && !hasMarketReadError);
  const { scope: currentGuideScope, isPending: isGuideScopePending } =
    useEarnDesktopGuideScope({
      accountId: activeAccount.account?.id,
      indexedAccountId: activeAccount.indexedAccount?.id,
    });
  const guidePositionsLoading = platformEnv.isDesktop
    ? !hasCurrentDesktopOwner ||
      !isPortfolioSettled ||
      !isPrincipalVerified ||
      !accountMarkets.hasPositionSnapshot
    : isHeroLoading;
  const { guide, handleOpenGuide } = useEarnDesktopGuide({
    accountId: activeAccount.account?.id,
    indexedAccountId: activeAccount.indexedAccount?.id,
    walletId: activeAccount.wallet?.id,
    hasWallet: !hasNoWallet,
    hasPositions,
    isLoading:
      !activeAccount.ready ||
      (!hasNoWallet && (guidePositionsLoading || !wallet.isLoaded)),
    walletNetworkGroups: wallet.networkGroups,
    isActive,
    isWide: media.gtMd,
    resolvedScope: currentGuideScope,
    isScopePending: isGuideScopePending,
  });
  const guideSelectorGuard = useEarnGuideSelectorGuard({
    scope: guide.scope,
    currentScope: currentGuideScope,
    isScopePending: isGuideScopePending,
  });
  useEarnGuideScroll({
    currentScope: currentGuideScope,
    isActive,
    selectorGuard: guideSelectorGuard,
    onRegister: onRegisterGuideScroll,
  });
  // This controller stays mounted while the modal covers the home.
  const floatingGuide = platformEnv.isDesktop ? (
    <EarnDesktopGuideController
      guide={guide}
      currentScope={currentGuideScope}
      isScopePending={isGuideScopePending}
      isActive={isActive}
      onOpenPortfolio={onOpenPortfolio}
    />
  ) : null;

  // What the tiles slot shows: the holdings section (loading or loaded) or,
  // for a wallet with nothing to earn on, the offer cards
  const hideUnavailableHoldings = !hasNoWallet && hold.isDisplayUnavailable;
  const showsHoldings =
    !hideUnavailableHoldings &&
    !showEmptyPortfolioHome &&
    ((!hasNoWallet && !hold.isLoaded) || hold.rows.length > 0);
  // My portfolio's total shows this figure, once it is whole
  const netWorthAccountKey = getHomeNetWorthAccountKey({
    accountId: activeAccount.account?.id,
    indexedAccountId:
      activeAccount.account?.indexedAccountId ||
      activeAccount.indexedAccount?.id,
    accountMarketsScope: accountMarkets.accountScope,
  });
  const { id: netWorthCurrencyId } = useCurrency();
  useEffect(() => {
    if (platformEnv.isDesktop && !hasCurrentDesktopOwner) return;
    if (
      hasUnavailableTotal &&
      netWorthAccountKey &&
      earnings24h !== undefined &&
      hasPositions
    ) {
      publishHomeNetWorth({
        accountKey: netWorthAccountKey,
        currencyId: netWorthCurrencyId,
        earnings24h,
      });
    } else if (hasUnavailableTotal && netWorthAccountKey) {
      clearHomeNetWorth(netWorthAccountKey, netWorthCurrencyId);
    } else if (!isHeroLoading && !hasNoWallet && netWorthAccountKey) {
      publishHomeNetWorth({
        accountKey: netWorthAccountKey,
        currencyId: netWorthCurrencyId,
        value: totalFiatValue,
        earnings24h,
        change24h:
          (new BigNumber(earnings24h ?? 0).toNumber() || 0) - borrowInterest24h,
      });
    }
  }, [
    borrowInterest24h,
    earnings24h,
    hasNoWallet,
    hasPositions,
    hasCurrentDesktopOwner,
    hasUnavailableTotal,
    isHeroLoading,
    netWorthAccountKey,
    netWorthCurrencyId,
    totalFiatValue,
  ]);
  const holdAccountKey = `${activeAccount.account?.id ?? ''}|${
    activeAccount.indexedAccount?.id ?? ''
  }`;
  useEffect(() => {
    if (hold.isLoaded) {
      hadHoldRowsByAccount.set(holdAccountKey, hold.rows.length > 0);
    }
  }, [hold.isLoaded, hold.rows.length, holdAccountKey]);
  // The phone layout has nothing to put in the section's place
  const phoneShowsHoldings =
    hold.rows.length > 0 ||
    (!hasNoWallet &&
      !hold.isLoaded &&
      hadHoldRowsByAccount.get(holdAccountKey) !== false);

  const [tab, setTab] = useState<IHomeTab>('earn');
  // Earn mounts with the page, Loans once its markets are in and the page
  // has a quiet moment, or the first time it's pointed at or chosen if that
  // comes sooner. Mounted hidden, it reads its rows' logos ahead, so they
  // paint in its first frame. A mounted tab stays and hides while the other
  // shows, so switching back costs a display change instead of building
  // fifty rows again
  const [isLoansMounted, setIsLoansMounted] = useState(false);
  if (tab === 'loans' && !isLoansMounted) {
    setIsLoansMounted(true);
  }
  useEffect(() => {
    if (
      !isActive ||
      !isMarketsLoaded ||
      isLoansMounted ||
      typeof requestIdleCallback !== 'function'
    ) {
      return undefined;
    }
    const idleId = requestIdleCallback(() => setIsLoansMounted(true));
    return () => cancelIdleCallback(idleId);
  }, [isActive, isLoansMounted, isMarketsLoaded]);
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
  const [heroHeight, setHeroHeight] = useState<number>();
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
  const handleOpenHoldRow = useEarnDesktopOpenHoldRow(wallet, hold);
  const handleOpenYourLoan = useEarnDesktopOpenYourLoan();
  const handleOpenLoanPair = useEarnDesktopOpenLoanPair();
  // The account's loans over the Loans list, each opening its market's card
  // on My portfolio
  const yourLoans = useMemo(
    () => ({
      loans: accountMarkets.loans,
      isLoaded: accountMarkets.isLoaded,
      hasError: accountMarkets.hasError,
      onRetry: accountMarkets.refresh,
      accountScope: accountMarkets.accountScope,
      onOpenMarket: handleOpenYourLoan,
    }),
    [
      accountMarkets.accountScope,
      accountMarkets.isLoaded,
      accountMarkets.hasError,
      accountMarkets.refresh,
      accountMarkets.loans,
      handleOpenYourLoan,
    ],
  );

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
  const isWideHome = media.gtMd;
  const handledLoansRequestRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!loansRequestAt || handledLoansRequestRef.current === loansRequestAt) {
      return;
    }
    handledLoansRequestRef.current = loansRequestAt;
    if (isWideHome) {
      handleOpenLoansTab();
    } else {
      handleOpenLoansPage();
    }
  }, [handleOpenLoansPage, handleOpenLoansTab, isWideHome, loansRequestAt]);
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
  // A share of the split opens My portfolio at its protocols' cards
  const handleOpenProtocols = useCallback(
    (protocols: string[]) =>
      EarnNavigation.pushToEarnPositions(navigation, {
        focusProtocols: protocols,
      }),
    [navigation],
  );
  const bannerCount = bannerList.filter(
    (banner) =>
      Boolean(banner.bannerId) && Boolean(banner.backgroundImage?.trim()),
  ).length;
  const hasBannerContent = isBannerLoading || bannerCount > 0;
  // Beside the hero from 1024 up. Below, the hero needs the whole row and the
  // banner goes under it, as on the phone
  const hasBanner = media.gtLg && hasBannerContent;
  const hasStackedBanner = !media.gtLg && hasBannerContent;
  const desktopBannerHeight = showEmptyPortfolioHome
    ? BANNER_MIN_HEIGHT
    : DESKTOP_POSITION_BANNER_HEIGHT;
  const bannerCardHeight = platformEnv.isDesktop
    ? desktopBannerHeight
    : Math.max(heroHeight ?? BANNER_CARD_HEIGHT, BANNER_MIN_HEIGHT);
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
  const pendingTxsValue = useMemo(() => ({ onRefresh: refresh }), [refresh]);
  // One element across renders, so the memoized hero keeps it
  const rewardsReadOnly = Boolean(
    platformEnv.isDesktop && portfolioData.principalRead === 'failed',
  );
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

  const hasHoldError = Boolean(hold.failedSymbols?.length);
  const assetError =
    hasAssetError || hasHoldError || hasFailedReserves ? (
      <EarnAccountMarketsError
        testID="earn-assets-retry"
        details={hold.failedSymbols?.join(', ')}
        onRetry={async () => {
          await Promise.all([
            ...(hasAssetError ? [retryAssets()] : []),
            ...(hasHoldError ? [hold.retry()] : []),
            ...(hasFailedReserves ? [retryFailedReserves()] : []),
          ]);
        }}
        isRetrying={isRetryingAssets || hold.isRetrying}
      />
    ) : null;
  const canShowPortfolioValue =
    isValueUpdating ||
    (hasCurrentDesktopOwner &&
      !hasNoWallet &&
      isPortfolioSettled &&
      hasPricedPrincipal &&
      (isPrincipalVerified || hasPrincipalError));
  const replaceHeroWithReadError =
    (accountMarkets.hasError && !canShowPortfolioValue) ||
    (wallet.hasError && !canShowPortfolioValue && media.gtMd);
  const homeReadError =
    (accountMarkets.hasError || wallet.hasError || hasPrincipalError) &&
    (replaceHeroWithReadError || !canShowPortfolioValue || !onRefresh) ? (
      <EarnAccountMarketsError
        testID="earn-home-data-retry"
        onRetry={async () => {
          await Promise.all([
            ...(accountMarkets.hasError ? [accountMarkets.refresh()] : []),
            ...(wallet.hasError ? [wallet.refresh()] : []),
            ...(hasPrincipalError ? [refresh()] : []),
          ]);
        }}
      />
    ) : null;
  // A phone-wide screen gets the phone's arrangement of the same data
  if (!media.gtMd) {
    const phoneHero = replaceHeroWithReadError ? (
      homeReadError
    ) : (
      <EarnDesktopHero
        totalFiatValue={totalFiatValue}
        hasUnpricedPosition={hasUnavailableTotal}
        isValueUpdating={isValueUpdating}
        hasPricedPrincipal={hasPricedPrincipal}
        earnings24h={earnings24h}
        borrowInterest24h={borrowInterest24h}
        shares={shares}
        readyToEarn={readyToEarn}
        isLoading={isBalanceLoading}
        isRefreshing={isRefreshing}
        hasPositions={hasPositions}
        isActive={isActive}
        onOpenPortfolio={onOpenPortfolio}
        onRefresh={onRefresh}
        rewards={rewardPills}
        hidesSplit
      />
    );
    return (
      <PortfolioPendingTxsProvider value={pendingTxsValue}>
        {floatingGuide}
        <EarnPhoneHome
          headerKind={
            !platformEnv.isDesktop && guide.isShown ? 'guide' : 'totals'
          }
          header={
            !platformEnv.isDesktop && guide.isShown ? (
              <EarnDesktopGuideCard
                state={guide.state}
                onOpen={handleOpenGuide}
              />
            ) : (
              <>
                {phoneHero}
                {!replaceHeroWithReadError ? homeReadError : null}
              </>
            )
          }
          banner={
            hasBannerContent ? (
              // Capped as under the hero on a wider screen, so the art keeps
              // its proportions and the card its weight; centered there, so
              // the space beside it is even
              <YStack
                w="100%"
                maxWidth={BANNER_WIDTH}
                alignSelf="center"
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
            ) : null
          }
          assetsError={assetError}
          showsHoldings={
            phoneShowsHoldings &&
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
    );
  }

  const desktopHero = replaceHeroWithReadError ? (
    homeReadError
  ) : (
    <EarnDesktopHero
      totalFiatValue={totalFiatValue}
      hasUnpricedPosition={hasUnavailableTotal}
      isValueUpdating={isValueUpdating}
      hasPricedPrincipal={hasPricedPrincipal}
      earnings24h={earnings24h}
      borrowInterest24h={borrowInterest24h}
      shares={shares}
      readyToEarn={readyToEarn}
      isLoading={isBalanceLoading}
      isRefreshing={isRefreshing}
      hasPositions={hasPositions}
      isActive={isActive}
      isEmptyPortfolio={showEmptyPortfolioHome}
      minHeight={hasBanner ? BANNER_MIN_HEIGHT : undefined}
      onOpenPortfolio={onOpenPortfolio}
      onRefresh={onRefresh}
      rewards={rewardPills}
      onOpenProtocols={handleOpenProtocols}
      onHeightChange={platformEnv.isDesktop ? undefined : setHeroHeight}
      useDesktopHomeHint={Boolean(platformEnv.isDesktop)}
    />
  );
  return (
    <PortfolioPendingTxsProvider value={pendingTxsValue}>
      {floatingGuide}
      <YStack px="$pagePadding" pt="$2" pb="$10">
        {/* Sections sit the same distance apart: from the last line of one to
            the title of the next is 48 px, here and before the tabs below */}
        <YStack gap="$8">
          {/* The dots sit below the card, outside the height of this row. */}
          <XStack gap="$5" ai="flex-start">
            {!platformEnv.isDesktop && guide.isShown ? (
              <EarnDesktopGuideCard
                state={guide.state}
                minHeight={hasBanner ? BANNER_MIN_HEIGHT : undefined}
                onOpen={handleOpenGuide}
                onHeightChange={setHeroHeight}
              />
            ) : (
              desktopHero
            )}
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
          {!replaceHeroWithReadError ? homeReadError : null}
          {assetError}
          {showEmptyPortfolioHome || !hideUnavailableHoldings ? (
            <EarnDesktopTiles
              holdRows={showEmptyPortfolioHome ? [] : hold.rows}
              isLoading={
                !showEmptyPortfolioHome && !hasNoWallet && !hold.isDisplayReady
              }
              markets={markets}
              isMarketsLoaded={isMarketsLoaded}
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
            />
          ) : null}
        </YStack>
        {/* 28 px, plus the room under the "N more" line and over the tab
            labels in their boxes, makes the same 48 px */}
        <YStack id={BROWSE_ANCHOR_ID} gap="$5" mt="$7">
          <HomeTabs
            value={tab}
            onChange={setTab}
            onPreload={handlePreloadTab}
          />
          <YStack ref={earnPanelRef} display={tab === 'earn' ? 'flex' : 'none'}>
            <EarnDesktopEarnTab
              catalogStates={tableStates}
              trendingAssets={trendingAssets}
              fixedRateAssets={fixedRateAssets}
              deposits={portfolioDeposits}
              lendingOffers={lendingOffers}
              walletHoldings={wallet.holdings}
              accountRankReady={
                hasNoWallet ||
                (isPortfolioSettled && (wallet.isLoaded || wallet.hasError))
              }
              showWalletColumn={
                !hasNoWallet && (!platformEnv.isDesktop || hasPositions)
              }
              openRequest={openRequest}
              categoryRequest={categoryRequest}
            />
          </YStack>
          {isLoansMounted ? (
            <YStack
              ref={loansPanelRef}
              display={tab === 'loans' ? 'flex' : 'none'}
            >
              <EarnDesktopBorrowTab
                markets={markets}
                isLoaded={isMarketsLoaded}
                hasListError={hasListError}
                retryList={retryList}
                retryFailedReserves={retryFailedReserves}
                isActive={tab === 'loans'}
                walletNetworkGroups={wallet.networkGroups}
                isWalletLoaded={!platformEnv.isDesktop || wallet.isLoaded}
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
            gap="$3"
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
  );
}
