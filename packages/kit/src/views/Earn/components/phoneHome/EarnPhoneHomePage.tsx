import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  ListView,
  SizableText,
  Skeleton,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { IListViewRef } from '@onekeyhq/components';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { EarnNavigation } from '../../earnUtils';
import { useEarnAllProtocols } from '../../hooks/useEarnAllProtocols';
import { isEarnDesktopDesignPlatform } from '../../hooks/useEarnLayout';
import { EARN_ASSET_CLASS_ORDER } from '../../pages/EarnAssetSelect/earnAssetSelect.utils';
import { EarnPhoneContent } from '../../pages/EarnRouter/phone/EarnSheetPhoneLayout';
import { EarnAccountMarketsError } from '../desktopHome/EarnAccountMarketsError';
import {
  buildEarnHomeListRows,
  buildNetworkView,
  buildOfferRows,
  countEarnHomeListNetworks,
  filterEarnHomeListRows,
  getAssetSortApr,
  getEarnHomeListCategories,
  getEarnHomeListRowTarget,
  getEarnHomeListState,
  getLoanAssetType,
  isEarnHomeListRowInCategory,
  pickEarnHomeTrendingRows,
  sortEarnHomeListRows,
  sumEarnHomeDeposits,
} from '../desktopHome/earnDesktopHome.utils';
import { useEarnDesktopHomeCopy } from '../desktopHome/earnDesktopHomeCopy';
import { EarnDesktopRewardPills } from '../desktopHome/EarnDesktopRewardPills';
import { findGuideEntryRowKey } from '../desktopHome/earnGuide.utils';
import { useEarnDesktopOpenHoldRow } from '../desktopHome/useEarnDesktopHoldData';
import { useEarnStableAssetList } from '../desktopHome/useEarnPageAvailableAssets';
import { EarnEmptyState } from '../EarnEmptyState';
import {
  EARN_LIST_ESTIMATED_ITEM_SIZE,
  EARN_LIST_ROW_GAP,
  EARN_SECTION_GAP,
  EarnListRowSeparator,
} from '../earnListRhythm';
import { earnListScrollBehaviorProps } from '../earnListScrollProps';
import { EarnEarningsPeriodProvider } from '../EarnTotalEarned/EarnEarningsPeriodContext';
import { FAQContent } from '../FAQContent';
import { EarnPhoneGuideBar } from '../phoneGuide/EarnPhoneGuideBar';
import { PortfolioPendingTxsProvider } from '../PortfolioTabContent';

import {
  answerEarnHomeRequest,
  isEarnHomeRequestAnswered,
} from './earnHomeRequestStore';
import { EarnPhoneEarnListControls } from './EarnPhoneEarnListControls';
import { EarnPhoneHero } from './EarnPhoneHero';
import { EarnPhoneHoldingSection } from './EarnPhoneHoldingSection';
import { EarnPhoneTokenRow } from './EarnPhoneTokenRow';

import type { IEarnPhoneHoldingSectionMode } from './EarnPhoneHoldingSection';
import type { IEarnHomeModel } from './useEarnHomeModel';
import type {
  IEarnDesktopNetworkView,
  IEarnDesktopOfferRow,
  IEarnHomeListCategory,
  IEarnHomeListRow,
  IEarnHomeListSort,
} from '../desktopHome/earnDesktopHome.utils';
import type { IEarnGuideHome } from '../desktopHome/useEarnGuideHome';
import type { IEarnDesktopHomeCategoryRequest } from '../desktopHome/useEarnHomeCategoryRequest';
import type { RefreshControlProps } from 'react-native';

export type IEarnPhoneHomeTab = 'earn' | 'loans';

const TRENDING_ROW_COUNT = 3;
// The folded guide's bar (P402): 44 tall, 12 over the tab bar, and as much
// room again under the list's end
const GUIDE_BAR_GAP = 12;
const GUIDE_BAR_SPACE = 44 + GUIDE_BAR_GAP * 2;
const LIST_SKELETON_ROWS = [0, 1, 2, 3, 4, 5];
const NO_ROWS: IEarnHomeListRow[] = [];

const keyOfRow = (row: IEarnHomeListRow) => row.key;

// The rows' own outline while the catalog comes in (P477)
function EarnPhoneListSkeleton() {
  return (
    <YStack testID="earn-phone-list-skeleton" gap={EARN_LIST_ROW_GAP}>
      {LIST_SKELETON_ROWS.map((index) => (
        <XStack
          key={index}
          ai="center"
          gap="$3"
          minHeight="$11"
          py="$2"
          px="$pagePadding"
        >
          <Skeleton w="$8" h="$8" radius="round" />
          <YStack flex={1}>
            <Skeleton w={96} h={16} borderRadius="$2" />
          </YStack>
          <Skeleton w={64} h={16} borderRadius="$2" />
        </XStack>
      ))}
    </YStack>
  );
}

function EarnPhoneHomeTabs({
  value,
  onChange,
}: {
  value: IEarnPhoneHomeTab;
  onChange: (tab: IEarnPhoneHomeTab) => void;
}) {
  const intl = useIntl();
  const tabs: { value: IEarnPhoneHomeTab; label: string }[] = [
    {
      value: 'earn',
      label: intl.formatMessage({ id: ETranslations.earn_title }),
    },
    {
      value: 'loans',
      label: intl.formatMessage({ id: ETranslations.earn_loans__action }),
    },
  ];
  return (
    <XStack role="tablist" px="$pagePadding" gap="$6">
      {tabs.map((tab) => {
        const isActive = tab.value === value;
        return (
          <YStack
            key={tab.value}
            testID={`earn-phone-tab-${tab.value}`}
            role="tab"
            aria-selected={isActive}
            h={44}
            jc="center"
            borderBottomWidth={2}
            borderBottomColor={isActive ? '$text' : '$transparent'}
            userSelect="none"
            pressStyle={{ opacity: 0.5 }}
            onPress={() => onChange(tab.value)}
          >
            <SizableText
              size="$headingLg"
              color={isActive ? '$text' : '$textSubdued'}
            >
              {tab.label}
            </SizableText>
          </YStack>
        );
      })}
    </XStack>
  );
}

/**
 * The phone design's DeFi home (P400), on native and below 768 px: the
 * hero, the banner, Earns on your holding (Trending tokens without a
 * position), the Earn and Loans tabs, the tab's list and the questions. The
 * Earn tab lists every token by category, network, rate and words typed
 * (P466 to P476); each row opens the Earn panel on its best offer. The list
 * owns the page's scrolling, so only the rows on screen are drawn
 */
export function EarnPhoneHomePage({
  model,
  isActive,
  banner,
  wrapTop,
  faqList,
  isFaqLoading,
  isRefreshing,
  onRefresh,
  onOpenPortfolio,
  loansContent,
  onOpenLoans,
  earnRequestAt,
  loansRequestAt,
  openCategoryRequest,
  onCategoryRequestHandled,
  onRetryCatalog,
  refreshControl,
  contentBottomInset = 0,
  guide,
}: {
  model: IEarnHomeModel;
  isActive: boolean;
  /** The banner block under the hero */
  banner: ReactNode;
  /** Native: the hero and the banner inside the header's swipe wrapper */
  wrapTop?: (top: ReactElement) => ReactElement;
  faqList: Array<{ question: string; answer: string }>;
  isFaqLoading: boolean;
  isRefreshing?: boolean;
  /** The hero's refresh button, where pulling down does not refresh */
  onRefresh?: () => void;
  onOpenPortfolio: () => void;
  /**
   * The Loans tab's own content (web and the extension). Without it the tab
   * opens Loans as its own page (native, until Phase 5)
   */
  loansContent?: ReactNode;
  onOpenLoans?: () => void;
  /** The extension opened the plain home: select the Earn tab. */
  earnRequestAt?: number;
  /** A link asked for the borrow side: the Loans tab opens */
  loansRequestAt?: number;
  /** Compare all asked for one kind's list (P466) */
  openCategoryRequest?: IEarnDesktopHomeCategoryRequest;
  onCategoryRequestHandled?: (request: IEarnDesktopHomeCategoryRequest) => void;
  /** Reads the token lists again; the shared catalog's retry by default */
  onRetryCatalog?: () => Promise<void>;
  /** Pull to refresh (native) */
  refreshControl?: ReactElement<RefreshControlProps>;
  /** Room under the list for a tab bar over it */
  contentBottomInset?: number;
  /** The guide (PHONE-BUILD-PLAN Phase 6): its entry card and folded bar */
  guide?: IEarnGuideHome;
}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const earnCopy = useEarnDesktopHomeCopy();
  const listRef = useRef<IListViewRef<IEarnHomeListRow> | null>(null);
  const tabsOffsetRef = useRef(0);
  const [tab, setTab] = useState<IEarnPhoneHomeTab>('earn');
  const [category, setCategory] = useState<IEarnHomeListCategory>('all');
  const [sort, setSort] = useState<IEarnHomeListSort>('default');
  const [selectedNetworkIds, setSelectedNetworkIds] = useState<string[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchText, setSearchText] = useState('');
  const {
    trendingAssets,
    fixedRateAssets,
    lendingOffers,
    portfolioDeposits,
    tableStates,
    retryAssets,
  } = model;

  const { stableSymbols, isStableListIn, hasStableListError, retryStableList } =
    useEarnStableAssetList({ enabled: isActive });
  // Every protocol's offers for each token: their TVL orders the rows, and a
  // row opens on its best offer
  const { providers, isSettled: isProtocolsSettled } = useEarnAllProtocols();
  const { symbolTvl, protocolsBySymbol } = useMemo(() => {
    const tvl = new Map<string, number>();
    const protocols = new Map<string, IStakeProtocolListItem[]>();
    providers.forEach(({ tokens }) =>
      tokens.forEach((token) => {
        const key = token.symbol.toLowerCase();
        tvl.set(key, (tvl.get(key) ?? 0) + token.tvlValue);
        protocols.set(key, [...(protocols.get(key) ?? []), token.item]);
      }),
    );
    return { symbolTvl: tvl, protocolsBySymbol: protocols };
  }, [providers]);

  const depositedBySymbol = useMemo(
    () => sumEarnHomeDeposits({ deposits: portfolioDeposits, lendingOffers }),
    [lendingOffers, portfolioDeposits],
  );
  const allRows = useMemo(
    () =>
      buildEarnHomeListRows({
        trendingAssets,
        fixedRateAssets,
        depositedBySymbol,
        lendingOffers,
        symbolTvl,
      }),
    [
      depositedBySymbol,
      fixedRateAssets,
      lendingOffers,
      symbolTvl,
      trendingAssets,
    ],
  );
  const classOf = useCallback(
    (symbol: string) => getLoanAssetType(symbol, stableSymbols),
    [stableSymbols],
  );
  const categories = useMemo(
    () =>
      getEarnHomeListCategories({
        rows: allRows,
        classOf,
        order: EARN_ASSET_CLASS_ORDER,
      }),
    [allRows, classOf],
  );
  const categoryRows = useMemo(
    () =>
      allRows.filter((row) =>
        isEarnHomeListRowInCategory({ row, category, classOf }),
      ),
    [allRows, category, classOf],
  );
  const networkAssetCounts = useMemo(
    () => countEarnHomeListNetworks(categoryRows),
    [categoryRows],
  );
  const availableNetworkIds = useMemo(
    () => Object.keys(networkAssetCounts),
    [networkAssetCounts],
  );
  // A network the category has no token on lets go, so a stale pick never
  // empties the list
  useEffect(() => {
    setSelectedNetworkIds((prev) => {
      if (!prev.length) return prev;
      const next = prev.filter((networkId) =>
        availableNetworkIds.includes(networkId),
      );
      return next.length === prev.length ? prev : next;
    });
  }, [availableNetworkIds]);
  const keptRows = useMemo(
    () =>
      filterEarnHomeListRows(categoryRows, {
        networkIds: selectedNetworkIds,
        keyword: searchText,
      }),
    [categoryRows, searchText, selectedNetworkIds],
  );
  // With a network picked, a row speaks for its offers there alone
  const networkViews = useMemo(() => {
    if (!selectedNetworkIds.length) {
      return undefined;
    }
    return new Map<string, IEarnDesktopNetworkView>(
      keptRows.map((row) => {
        const symbolKey = row.asset.symbol.toLowerCase();
        return [
          row.key,
          buildNetworkView({
            protocols: protocolsBySymbol.get(symbolKey) ?? [],
            lendingOffers: lendingOffers.get(symbolKey) ?? [],
            isFixedRate: row.isFixedRate,
            rowNetworkIds: row.networkIds,
            pickedNetworkIds: selectedNetworkIds,
            badges: row.asset.badges,
          }),
        ];
      }),
    );
  }, [keptRows, lendingOffers, protocolsBySymbol, selectedNetworkIds]);
  // The account's deposits arrive one provider at a time: the catalog's own
  // order until they are in, as the wide table keeps it
  const isRankReady =
    isProtocolsSettled &&
    (model.hasNoWallet ||
      (model.isPortfolioSettled &&
        (model.wallet.isLoaded || model.wallet.hasError)));
  const rows = useMemo(() => {
    if (sort === 'default' && !isRankReady) {
      return keptRows;
    }
    return sortEarnHomeListRows(keptRows, sort, (row) =>
      networkViews
        ? (networkViews.get(row.key)?.aprRange?.max ?? 0)
        : getAssetSortApr(row.asset),
    );
  }, [isRankReady, keptRows, networkViews, sort]);

  const catalogState =
    tableStates[
      category === 'all' || category === 'fixedIncome' ? category : 'trending'
    ];
  const needsClassification = category === 'stable' || category === 'other';
  const hasClassificationError = needsClassification && hasStableListError;
  const listState = getEarnHomeListState({
    catalogState,
    // The app's read of the stable list cannot tell a failure from a wait:
    // there the symbols sort the rows until the list is in
    isClassifying:
      needsClassification && !isStableListIn && isEarnDesktopDesignPlatform(),
    hasClassificationError,
    catalogRowCount: allRows.length,
    rowCount: rows.length,
    keyword: searchText,
  });
  const hasCatalogFailure = catalogState === 'unavailable' || !allRows.length;
  const retryCatalog = onRetryCatalog ?? retryAssets;
  const handleRetryList = useCallback(async () => {
    await Promise.all([
      ...(hasCatalogFailure ? [retryCatalog()] : []),
      ...(hasClassificationError ? [retryStableList()] : []),
    ]);
  }, [
    hasCatalogFailure,
    hasClassificationError,
    retryCatalog,
    retryStableList,
  ]);
  const isFiltered = Boolean(
    searchText.trim() || selectedNetworkIds.length || category !== 'all',
  );
  const handleResetFilters = useCallback(() => {
    setCategory('all');
    setSearchText('');
    setSelectedNetworkIds([]);
  }, []);

  const handleOpenRow = useCallback(
    (row: IEarnHomeListRow) => {
      const symbolKey = row.asset.symbol.toLowerCase();
      const target = getEarnHomeListRowTarget({
        row,
        protocols: protocolsBySymbol.get(symbolKey) ?? [],
        lendingOffers: lendingOffers.get(symbolKey) ?? [],
        pickedNetworkIds: selectedNetworkIds,
      });
      if (!target.networkId) {
        return;
      }
      EarnNavigation.pushToEarnOffersDeposit(navigation, {
        symbol: row.asset.symbol,
        networkId: target.networkId,
        logoURI: row.asset.logoURI,
        offerKey: target.offerKey,
        allNetworks: true,
      });
    },
    [lendingOffers, navigation, protocolsBySymbol, selectedNetworkIds],
  );
  const renderItem = useCallback(
    ({ item }: { item: IEarnHomeListRow }) => (
      <EarnPhoneTokenRow
        row={item}
        view={networkViews?.get(item.key)}
        showsFixedRate={category !== 'fixedIncome'}
        onPress={handleOpenRow}
      />
    ),
    [category, handleOpenRow, networkViews],
  );

  // Under the banner: the holdings, or Trending tokens without a position,
  // the guide's USDC among them while its entry card shows (P456)
  const hasGuideEntry = Boolean(guide?.entry);
  const trendingRows = useMemo(
    () =>
      protocolsBySymbol.size
        ? pickEarnHomeTrendingRows({
            rows: buildOfferRows({
              assets: trendingAssets,
              protocolsBySymbol,
              lendingOffers,
              isFixedRate: false,
            }),
            count: TRENDING_ROW_COUNT,
            findPinnedKey: hasGuideEntry ? findGuideEntryRowKey : undefined,
          })
        : [],
    [hasGuideEntry, lendingOffers, protocolsBySymbol, trendingAssets],
  );
  const handleOpenTrendingRow = useCallback(
    (row: IEarnDesktopOfferRow) =>
      EarnNavigation.pushToEarnOffersDeposit(navigation, {
        symbol: row.asset.symbol,
        networkId: row.networkId,
        logoURI: row.asset.logoURI,
        offerKey: row.offers[0]?.key,
        allNetworks: true,
      }),
    [navigation],
  );
  const handleOpenHoldRow = useEarnDesktopOpenHoldRow(model.wallet, model.hold);
  let sectionMode: IEarnPhoneHoldingSectionMode = 'none';
  if (model.isEmptyPortfolio || model.hasNoWallet) {
    sectionMode = 'trending';
  } else if (
    model.phoneShowsHoldings &&
    !model.hideUnavailableHoldings &&
    (!model.hasMissingAssetError || model.hold.rows.length > 0)
  ) {
    sectionMode = 'holdings';
  }
  const hasHoldError = Boolean(model.hold.failedSymbols?.length);

  // The "+N" reward pill: My portfolio on its Rewards tab
  const handleOpenRewards = useCallback(
    () =>
      EarnNavigation.pushToEarnPositions(navigation, { focusTab: 'rewards' }),
    [navigation],
  );
  const pendingTxsValue = useMemo(
    () => ({ onRefresh: model.refresh }),
    [model.refresh],
  );

  const scrollToTabs = useCallback(() => {
    listRef.current?.scrollToOffset({
      offset: tabsOffsetRef.current,
      animated: true,
    });
  }, []);
  const hasLoansTab = Boolean(loansContent);
  const handleTabChange = useCallback(
    (next: IEarnPhoneHomeTab) => {
      if (next === 'loans' && !hasLoansTab) {
        onOpenLoans?.();
        return;
      }
      setTab(next);
    },
    [hasLoansTab, onOpenLoans],
  );
  useEffect(() => {
    if (earnRequestAt !== undefined) {
      setTab('earn');
    }
  }, [earnRequestAt]);
  // A link that asked for the borrow side opens the Loans tab (acceptance 9)
  useEffect(() => {
    if (!loansRequestAt || isEarnHomeRequestAnswered('loans', loansRequestAt)) {
      return;
    }
    answerEarnHomeRequest('loans', loansRequestAt);
    if (!hasLoansTab) {
      onOpenLoans?.();
      return;
    }
    setTab('loans');
    scrollToTabs();
  }, [hasLoansTab, loansRequestAt, onOpenLoans, scrollToTabs]);
  // Compare all asked for one kind's list (P466): the Earn tab on it, the
  // other filters let go
  useEffect(() => {
    if (
      !openCategoryRequest ||
      isEarnHomeRequestAnswered('category', openCategoryRequest.at)
    ) {
      return;
    }
    answerEarnHomeRequest('category', openCategoryRequest.at);
    setTab('earn');
    setCategory(openCategoryRequest.category);
    setSearchText('');
    setIsSearching(false);
    setSelectedNetworkIds([]);
    scrollToTabs();
    onCategoryRequestHandled?.(openCategoryRequest);
  }, [onCategoryRequestHandled, openCategoryRequest, scrollToTabs]);

  // As the desktop home: a failed read of the hero's own figures says so
  // beside a value too (QA 105)
  const homeReadError =
    model.isHeroReadFailed ||
    ((model.accountMarkets.hasError ||
      model.wallet.hasError ||
      model.hasPrincipalError) &&
      (!model.canShowPortfolioValue || !onRefresh)) ? (
      <EarnAccountMarketsError
        testID="earn-home-data-retry"
        onRetry={async () => {
          await Promise.all([
            ...(model.accountMarkets.hasError
              ? [model.accountMarkets.refresh()]
              : []),
            ...(model.wallet.hasError ? [model.wallet.refresh()] : []),
            ...(model.hasPrincipalError ? [model.refresh()] : []),
          ]);
        }}
      />
    ) : null;

  const top = (
    // Token spacing, not raw numbers: narrow Android screens scale the token
    // scale by 0.9 and a literal would not follow (OK-59904)
    <YStack pt="$6" bg="$bgApp" pointerEvents="box-none">
      <YStack px="$pagePadding" pb="$6" gap="$4">
        <EarnPhoneHero
          totalFiatValue={model.totalFiatValue}
          hasUnpricedPosition={model.hasUnavailableTotal}
          isValueUpdating={model.isValueUpdating}
          hasPricedPrincipal={model.hasPricedPrincipal}
          earnings24h={model.earnings24h}
          totalEarned={model.totalEarned}
          isTotalEarnedPaused={!isActive}
          shares={model.shares}
          isLoading={model.isBalanceLoading}
          isRefreshing={isRefreshing}
          hasPositions={model.hasPositions}
          isEmptyPortfolio={model.isEmptyPortfolio}
          hasReadError={model.hasHeroReadError}
          rewards={
            model.claimableRewards.length ? (
              <EarnDesktopRewardPills
                rows={model.claimableRewards}
                readOnly={model.rewardsReadOnly}
                onOpenMore={handleOpenRewards}
              />
            ) : undefined
          }
          onOpenPortfolio={onOpenPortfolio}
          onRefresh={onRefresh}
        />
        {homeReadError}
      </YStack>
      {banner}
    </YStack>
  );
  const holdingSection =
    sectionMode === 'none' && !guide?.entry ? null : (
      <EarnPhoneHoldingSection
        mode={sectionMode}
        isHoldLoading={!model.hasNoWallet && !model.hold.isDisplayReady}
        holdRows={model.hold.rows}
        onOpenHoldRow={handleOpenHoldRow}
        trendingRows={trendingRows}
        isTrendingLoading={model.isAssetsLoading || !isProtocolsSettled}
        onOpenTrendingRow={handleOpenTrendingRow}
        guide={guide}
      />
    );
  const guideBar = guide?.bar;
  // A wide screen keeps the phone design's column, centered (12-06 Q6); the
  // list stays full width, so a drag anywhere scrolls it
  const header = (
    <EarnPhoneContent>
      {wrapTop ? wrapTop(top) : top}
      {holdingSection || hasHoldError ? (
        <YStack pb={EARN_SECTION_GAP} gap="$3">
          {holdingSection}
          {hasHoldError ? (
            <XStack px="$pagePadding">
              <EarnAccountMarketsError
                testID="earn-assets-retry"
                details={model.hold.failedSymbols?.join(', ')}
                onRetry={async () => {
                  await model.hold.retry();
                }}
                isRetrying={model.hold.isRetrying}
              />
            </XStack>
          ) : null}
        </YStack>
      ) : null}
      {/* Where a request for a tab or a kind's list scrolls to */}
      <YStack
        onLayout={(event) => {
          tabsOffsetRef.current = event.nativeEvent.layout.y;
        }}
      >
        <EarnPhoneHomeTabs value={tab} onChange={handleTabChange} />
      </YStack>
      <YStack pt="$4">
        {tab === 'earn' ? (
          <>
            <EarnPhoneEarnListControls
              categories={categories}
              category={category}
              onCategoryChange={setCategory}
              availableNetworkIds={availableNetworkIds}
              networkAssetCounts={networkAssetCounts}
              selectedNetworkIds={selectedNetworkIds}
              onNetworksChange={setSelectedNetworkIds}
              sort={sort}
              onSortChange={setSort}
              isSearching={isSearching}
              searchText={searchText}
              onSearchTextChange={setSearchText}
              onOpenSearch={() => setIsSearching(true)}
              onCancelSearch={() => {
                setIsSearching(false);
                setSearchText('');
              }}
            />
            {listState === 'rows' &&
            (hasCatalogFailure || hasClassificationError) ? (
              <XStack px="$pagePadding" pb="$2">
                <EarnAccountMarketsError
                  testID="earn-phone-list-partial-retry"
                  title={earnCopy.loadFailed}
                  onRetry={handleRetryList}
                />
              </XStack>
            ) : null}
          </>
        ) : (
          loansContent
        )}
      </YStack>
    </EarnPhoneContent>
  );

  let listEmpty: ReactElement | null = null;
  if (tab === 'earn') {
    if (listState === 'loading') {
      listEmpty = <EarnPhoneListSkeleton />;
    } else if (listState === 'failed') {
      listEmpty = (
        <EarnEmptyState
          testID="earn-phone-list-failed"
          ghost="token"
          // Interim copy until earn_tokens_load_failed__title lands (newCopy)
          title={earnCopy.loadFailed}
          action={{
            label: intl.formatMessage({ id: ETranslations.global_retry }),
            onPress: handleRetryList,
            testID: 'earn-phone-list-retry',
          }}
        />
      );
    } else if (listState === 'noMatch') {
      listEmpty = (
        <EarnEmptyState
          testID="earn-phone-list-no-match"
          ghost="token"
          title={intl.formatMessage(
            { id: ETranslations.earn_search_no_tokens_match__title },
            { query: searchText.trim() },
          )}
          action={{
            label: intl.formatMessage({
              id: ETranslations.earn_clear_search__action,
            }),
            onPress: () => setSearchText(''),
            testID: 'earn-phone-clear-search',
          }}
        />
      );
    } else if (listState === 'empty') {
      listEmpty = (
        <EarnEmptyState
          testID="earn-phone-list-empty"
          ghost="token"
          title={intl.formatMessage({
            id: isFiltered
              ? ETranslations.global_search_no_results_title
              : ETranslations.global_no_data,
          })}
          action={
            isFiltered
              ? {
                  label: intl.formatMessage({ id: ETranslations.global_reset }),
                  onPress: handleResetFilters,
                  testID: 'earn-phone-list-reset',
                }
              : undefined
          }
        />
      );
    }
  }
  const footer =
    faqList.length || isFaqLoading ? (
      <EarnPhoneContent>
        <YStack px="$pagePadding" pt={EARN_SECTION_GAP} pb="$10" gap="$2">
          <SizableText size="$headingLg">
            {intl.formatMessage({ id: ETranslations.global_faqs })}
          </SizableText>
          <FAQContent faqList={faqList} isLoading={isFaqLoading} />
        </YStack>
      </EarnPhoneContent>
    ) : (
      <YStack h="$10" />
    );

  return (
    // One Total earned period for the page, back to All once it is left
    <EarnEarningsPeriodProvider>
      <PortfolioPendingTxsProvider value={pendingTxsValue}>
        <YStack flex={1}>
          <ListView
            ref={listRef}
            flex={1}
            {...earnListScrollBehaviorProps}
            testID="earn-phone-home"
            data={tab === 'earn' && listState === 'rows' ? rows : NO_ROWS}
            estimatedItemSize={EARN_LIST_ESTIMATED_ITEM_SIZE}
            keyExtractor={keyOfRow}
            renderItem={renderItem}
            ItemSeparatorComponent={EarnListRowSeparator}
            ListHeaderComponent={header}
            ListEmptyComponent={
              listEmpty ? (
                <EarnPhoneContent>{listEmpty}</EarnPhoneContent>
              ) : null
            }
            ListFooterComponent={footer}
            refreshControl={refreshControl}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              pb: contentBottomInset + (guideBar ? GUIDE_BAR_SPACE : 0),
            }}
          />
          {guide && guideBar ? (
            <YStack
              position="absolute"
              left={0}
              right={0}
              bottom={contentBottomInset + GUIDE_BAR_GAP}
              ai="center"
              pointerEvents="box-none"
            >
              <EarnPhoneGuideBar
                done={guideBar.done}
                total={guideBar.total}
                onPress={guide.onOpenStep}
                onHide={guide.onHide}
              />
            </YStack>
          ) : null}
        </YStack>
      </PortfolioPendingTxsProvider>
    </EarnEarningsPeriodProvider>
  );
}
