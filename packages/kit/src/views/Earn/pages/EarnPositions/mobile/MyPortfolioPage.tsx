import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useHeaderHeight } from '@react-navigation/elements';
import { useIsFocused } from '@react-navigation/native';
import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';
import { useReducedMotion } from 'react-native-reanimated';

import {
  IconButton,
  Page,
  RefreshControl,
  ScrollView,
  XStack,
  YStack,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { ANIMATE_ONLY_OPACITY } from '@onekeyhq/components/src/utils/animationConstants';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import {
  useActiveAccount,
  useSelectedAccount,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useWithdrawOrderInWindow } from '@onekeyhq/kit/src/views/Staking/components/EarnWithdrawOrderForm.utils';
import { warmManagePageData } from '@onekeyhq/kit/src/views/Staking/pages/ManagePosition/hooks/useManagePage';
import {
  buildEarnProtocolInfo,
  buildEarnTokenInfo,
  isBorrowTag,
} from '@onekeyhq/kit/src/views/Staking/utils/utils';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EModalRoutes, EModalStakingRoutes } from '@onekeyhq/shared/src/routes';
import defiUtils from '@onekeyhq/shared/src/utils/defiUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { ISupportedSymbol } from '@onekeyhq/shared/types/earn';
import type { IEarnPositionManageTarget } from '@onekeyhq/shared/types/earn/portfolioPositions';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import type {
  IBorrowMarketItem,
  IEarnRewardsPortfolioStage,
} from '@onekeyhq/shared/types/staking';

import { EarnAccountMarketsError } from '../../../components/desktopHome/EarnAccountMarketsError';
import { ANIMATE_ONLY_BG_COLOR } from '../../../components/desktopHome/earnDesktopColorEase';
import {
  getHomeNetWorthAccountKey,
  useHomeNetWorthFigures,
} from '../../../components/desktopHome/earnNetWorthStore';
import { useEarnBorrowMarketList } from '../../../components/desktopHome/useEarnBorrowMarketList';
import { useEarnDesktopAccountMarkets } from '../../../components/desktopHome/useEarnDesktopHomeData';
import { EarnEarningsPeriodProvider } from '../../../components/EarnTotalEarned/EarnEarningsPeriodContext';
import { NetworkFilterControl } from '../../../components/NetworkFilterControl';
import { NetworkFilterPill } from '../../../components/NetworkFilterPill';
import { PortfolioPendingTxsProvider } from '../../../components/PortfolioTabContent';
import { useEarnPhonePhase } from '../../../earnPhoneRollout';
import { EarnNavigation } from '../../../earnUtils';
import {
  isEarnDesktopDesignPlatform,
  usesDesktopEarnReads,
} from '../../../hooks/useEarnLayout';
import { useEarnServerOrderRefresh } from '../../../hooks/useEarnServerOrderRefresh';
import { useHeaderHeightCacheKey } from '../../../hooks/useHeaderHeightCacheKey';
import { useNativeStackHeaderHeightEstimate } from '../../../hooks/useNativeStackHeaderHeightEstimate';
import { usePortfolioEarnings } from '../../../hooks/usePortfolioEarnings';
import { useSettledHeaderHeight } from '../../../hooks/useSettledHeaderHeight';
import {
  STAKING_TX_SETTLE_DELAY_MS,
  useStakingPendingTxsByInfo,
} from '../../../hooks/useStakingPendingTxs';
import { earnPortfolioAccountScope } from '../../../utils/portfolioAccountScope';
import { EarnPhoneContent } from '../../EarnRouter/phone/EarnSheetPhoneLayout';
import { DeFiAssetsDesktopTab } from '../desktop/DeFiAssetsDesktopTab';
import {
  EarnPortfolioDesktopHeader,
  EarnPortfolioRewardsTabFigure,
} from '../desktop/EarnPortfolioDesktopHeader';
import { PortfolioLendingActionsProvider } from '../EarnLendingActions';

import { DeFiAssetsTab } from './DeFiAssetsTab';
import {
  getPortfolioEarnings24h,
  isLendingPendingHistoryAvailable,
  lendingPendingAccountTargets,
  withLendingMarketPositions,
} from './earnLendingPositions';
import {
  EMPTY_POSITIONS_RESPONSE,
  hasReadOnlyPrincipal,
} from './earnPortfolioPositions.utils';
import {
  buildEarnClaimableRewardGroups,
  buildEarnPendingRewardGroups,
  buildEarnPortfolioView,
  countEarnPositionsByNetwork,
  filterEarnProtocolsByNetworks,
  sumEarnClaimableRewards,
} from './earnPositionModel';
import {
  failedLendingMarketKeys,
  findLendingMarketCardKey,
  isFailedLendingMarketPosition,
  markFailedLendingCards,
  positionPendingTag,
  sumRewardsHeaderFiat,
} from './myPortfolio.utils';
import { PortfolioPhoneDesignContext } from './portfolioPhoneDesign';
import { PortfolioPhoneRewardsFigure } from './PortfolioPhoneTop';
import { PortfolioPositionEarningsContext } from './portfolioPositionEarnings';
import { PortfolioTableLayoutContext } from './portfolioTableLayout';
import { PortfolioTotalsHeader } from './PortfolioTotalsHeader';
import { RewardsTab } from './RewardsTab';
import {
  buildSentDepositProtocols,
  sentDepositPendingCounts,
} from './sentDeposits.utils';
import { UnderlineTabs } from './UnderlineTabs';
import { useEarnPortfolioPositions } from './useEarnPortfolioPositions';
import { usePortfolioBorrowRewards } from './usePortfolioBorrowRewards';
import { useRewardsPortfolio } from './useRewardsPortfolio';
import { useSentDepositCards } from './useSentDepositCards';

import type { IRefreshOptions } from '../../../hooks/useEarnPortfolio';
import type { IStakePendingTx } from '../../../hooks/useStakingPendingTxs';
import type { IPortfolioLendingActions } from '../EarnLendingActions';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

type IPrimaryTab = 'assets' | 'rewards';

// One stable empty selection: the rewards request keys on the array.
const ALL_NETWORKS: string[] = [];
const NO_MARKETS: IBorrowMarketItem[] = [];
const NO_MARKET_KEYS: ReadonlySet<string> = new Set();
const NO_PENDING_TXS: IStakePendingTx[] = [];
// A lending transaction's market reads again this long after it settles, as
// the market page waits
const LENDING_TX_SETTLE_DELAY_MS = timerUtils.getTimeDurationMs({
  seconds: 3,
});
const isLendingTxTag = (tag: string) =>
  isBorrowTag(tag) || tag === EEarnLabels.Borrow;
// The wide layout's column, the wallet DeFi Portfolio's desktop width
const TABLE_LAYOUT_MAX_WIDTH = 1140;

// The phone design keeps its column at 640 on a wide screen, centered
// (12-06 Q6); a phone upright is narrower and fills it
function PortfolioColumn({
  isPhoneDesign,
  children,
}: {
  isPhoneDesign: boolean;
  children: ReactNode;
}) {
  return isPhoneDesign ? (
    <EarnPhoneContent>{children}</EarnPhoneContent>
  ) : (
    <>{children}</>
  );
}

/**
 * The phone "My portfolio" page (OK-61377, figma 29180-108096).
 *
 * Two sources, two tabs: the positions endpoint (DeFi Assets, one card per
 * position under one row per protocol per network, the wallet DeFi
 * Portfolio contract) and the ledger rewards endpoint (Rewards, three
 * stages). A card is the detail page's Balance and Rewards (product 10-14):
 * its rows redeem, claim, check and cancel right here, and its header line
 * opens the detail page.
 *
 * Deliberately not here, per product: the hide-small-assets switch (the
 * shared setting still exists for the wide layout; this page never applies
 * it) and the asset status rows (the detail page carries them).
 */
export function MyPortfolioPage({
  tableLayout = false,
  desktopReads = false,
  focusRequest,
  marketRequest,
  tabRequest,
}: {
  desktopReads?: boolean;
  /** The wide layout scrolls to these protocols' cards (the home's split) */
  focusRequest?: { protocols: string[]; at: number };
  /** Scrolls to this lending market's card (a Your loans card), both layouts */
  marketRequest?: { marketKey: string; at: number };
  /** Opens on this tab, its Claimable rewards (the home's "+N" pill) */
  tabRequest?: { tab: 'rewards'; at: number };
  /**
   * The wide layout (the desktop design width, useIsEarnDesktopDesign), the
   * way the wallet DeFi Portfolio lays out on desktop: a centered column, the
   * network filter on the tab row, the allocation overview and open protocol
   * cards with their holdings as tables. The data, the actions and the phone layout stay as they are.
   */
  tableLayout?: boolean;
} = {}) {
  const intl = useIntl();
  const isFocused = useIsFocused();
  const navigation = useAppNavigation();
  // The phone design (P150-P169) once its phase is on: the apps and web
  // under 768 px. Off, those widths keep the earlier phone layout and the
  // apps their earlier data rules (PHONE-BUILD-PLAN §4.6)
  const isPortfolioPhaseOn = useEarnPhonePhase('portfolio');
  const isPhoneDesign = !tableLayout && isPortfolioPhaseOn;
  // The lending markets the positions API leaves out (Aave, Kamino) are read
  // here as the DeFi home reads them for its Net Worth, so the two totals
  // agree: on web, and on the apps in the phone design (§2.2). The apps'
  // earlier layout keeps the API's list
  const readsLendingMarkets = !platformEnv.isNative || isPortfolioPhaseOn;
  const headerHeight = useHeaderHeight();
  const headerHeightCacheKey = useHeaderHeightCacheKey();
  const estimatedHeaderHeight = useNativeStackHeaderHeightEstimate();
  const tabBarHeight = useScrollContentTabBarOffset();
  // The header inset and whether it has settled (OK-59958): the settled
  // height is remembered per device so the body is never hidden a second time.
  const { paddingTop: bodyPaddingTop, isSettled: isHeaderHeightSettled } =
    useSettledHeaderHeight(headerHeight, {
      cacheKey: headerHeightCacheKey,
      estimatedHeaderHeight,
    });

  const [primaryTab, setPrimaryTab] = useState<IPrimaryTab>(
    tabRequest?.tab ?? 'assets',
  );
  // On web a tab once shown stays mounted and hides while the other shows,
  // so coming back to DeFi Assets costs a display change instead of building
  // its cards again. The apps keep mounting the selected tab only
  const [shownTabs, setShownTabs] = useState<IPrimaryTab[]>([primaryTab]);
  if (!shownTabs.includes(primaryTab)) {
    setShownTabs([...shownTabs, primaryTab]);
  }
  const isTabMounted = (tab: IPrimaryTab) =>
    tab === primaryTab || (!platformEnv.isNative && shownTabs.includes(tab));
  const tabDisplay = (tab: IPrimaryTab) =>
    tab === primaryTab ? 'flex' : 'none';
  // The tab picked shows clear for a frame, then fades in over 150 ms
  const reduceMotion = useReducedMotion();
  const [enteringTab, setEnteringTab] = useState<IPrimaryTab | undefined>();
  useEffect(() => {
    if (!enteringTab) {
      return undefined;
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setEnteringTab(undefined));
    });
    return () => cancelAnimationFrame(frame);
  }, [enteringTab]);
  const handleTabChange = (tab: IPrimaryTab) => {
    if (tab === primaryTab) {
      return;
    }
    setPrimaryTab(tab);
    if (!reduceMotion) {
      setEnteringTab(tab);
    }
  };
  const tabMotion = (tab: IPrimaryTab) =>
    reduceMotion
      ? undefined
      : ({
          opacity: tab === enteringTab ? 0 : 1,
          transition: 'quick',
          animateOnly: ANIMATE_ONLY_OPACITY,
        } as const);
  const [stage, setStage] = useState<IEarnRewardsPortfolioStage>('claimable');
  // A later request on the page already open (the home's "+N" pressed again
  // after going back) turns it to Rewards' Claimable too
  const handledTabRequestAtRef = useRef(tabRequest?.at);
  useEffect(() => {
    if (!tabRequest || handledTabRequestAtRef.current === tabRequest.at) {
      return;
    }
    handledTabRequestAtRef.current = tabRequest.at;
    setPrimaryTab(tabRequest.tab);
    setStage('claimable');
  }, [tabRequest]);
  // The network filter belongs to the account it was picked on (OK-64596):
  // another account opens on All networks, in the same render, instead of
  // keeping a network it may hold nothing on. The account is the indexed
  // account when there is one, so changing the wallet's network alone keeps
  // the filter.
  const { activeAccount } = useActiveAccount({ num: 0 });
  const { selectedAccount } = useSelectedAccount({ num: 0 });
  const { id: currencyId } = useCurrency();
  const filterAccountKey =
    activeAccount.account?.indexedAccountId ||
    activeAccount.indexedAccount?.id ||
    activeAccount.account?.id ||
    '';
  // The account with its addresses: an external wallet keeps its id when it
  // moves to another address, whose figures and sent deposits are its own
  const accountScope = earnPortfolioAccountScope({
    account: activeAccount.account,
    indexedAccountId:
      activeAccount.account?.indexedAccountId ||
      activeAccount.indexedAccount?.id,
  });
  const [networkSelection, setNetworkSelection] = useState<{
    accountKey: string;
    networkIds: string[];
  }>({ accountKey: '', networkIds: ALL_NETWORKS });
  const selectedNetworkIds =
    networkSelection.accountKey === filterAccountKey
      ? networkSelection.networkIds
      : ALL_NETWORKS;
  const setSelectedNetworkIds = useCallback(
    (networkIds: string[]) =>
      setNetworkSelection({ accountKey: filterAccountKey, networkIds }),
    [filterAccountKey],
  );
  const clearSelectedNetworks = useCallback(
    () => setSelectedNetworkIds(ALL_NETWORKS),
    [setSelectedNetworkIds],
  );

  const batchRewards = usePortfolioBorrowRewards({
    enabled: desktopReads,
    isFocused,
    accountId: activeAccount.account?.id,
    indexedAccountId:
      activeAccount.account?.indexedAccountId ||
      activeAccount.indexedAccount?.id,
    accountScope,
    currencyId,
  });
  const refreshBatchRewards = batchRewards?.refresh;
  const sharedReads = usesDesktopEarnReads(desktopReads);
  const sharedCurrency = sharedReads ? currencyId : undefined;
  const {
    response: loadedResponse,
    hasIncompletePrincipal,
    requests: positionRequests,
    positionAssets,
    readOnlyPositions,
    isLoading: isPositionsLoading,
    hasError: positionsError,
    refresh: refreshPositions,
  } = useEarnPortfolioPositions({ isActive: isFocused, sharedCurrency });
  const hasRetainedPrincipal =
    sharedReads && hasReadOnlyPrincipal(readOnlyPositions);
  // The account's positions in the lending markets, each market's answer as
  // the home last had it until this page's own lands
  const marketSource = useEarnBorrowMarketList({
    isActive: isFocused && readsLendingMarkets,
  });
  const lendingMarketList = readsLendingMarkets
    ? marketSource.markets
    : NO_MARKETS;
  const lendingMarkets = useEarnDesktopAccountMarkets({
    markets: lendingMarketList,
    sharedCurrency,
    isListReady: readsLendingMarkets ? marketSource.isReady : true,
    isActive: isFocused && readsLendingMarkets,
    listGeneration: marketSource.generation,
    isListGenerationCurrent: marketSource.isGenerationCurrent,
  });
  const homeFigures = useHomeNetWorthFigures(
    getHomeNetWorthAccountKey({
      desktopReads: sharedReads,
      accountId: activeAccount.account?.id,
      indexedAccountId:
        activeAccount.account?.indexedAccountId ||
        activeAccount.indexedAccount?.id,
      accountMarketsScope: lendingMarkets.accountScope,
    }),
    currencyId,
  );
  const homeNetWorth = homeFigures?.value;
  const usesTotalEarned = Boolean(
    (tableLayout && !platformEnv.isNative) || isPortfolioPhaseOn,
  );
  // Total earned (PORT-01) for the networks the page is filtered to: with no
  // filter, the home's own read of the account
  const {
    response: earningsResponse,
    account: totalEarned,
    getPosition: getPositionEarnings,
    refresh: refreshTotalEarned,
  } = usePortfolioEarnings({
    accountId: activeAccount.account?.id,
    networkId: getNetworkIdsMap().onekeyall,
    indexedAccountId:
      activeAccount.account?.indexedAccountId ||
      activeAccount.indexedAccount?.id,
    accountScope,
    networkIds: selectedNetworkIds,
    enabled: usesTotalEarned,
  });
  // The holdings read their own figures once there is an answer (state B)
  const positionEarnings = useMemo(
    () => (earningsResponse ? { getPosition: getPositionEarnings } : undefined),
    [earningsResponse, getPositionEarnings],
  );
  // Totals wait for every market. Once all requests have settled, successful
  // positions can still be managed while the unresolved markets retry.
  const hasLendingSnapshot =
    lendingMarkets.isLoaded || lendingMarkets.hasPositionSnapshot;
  const isFirstLoad =
    isPositionsLoading || (readsLendingMarkets && !hasLendingSnapshot);
  const lendingError =
    readsLendingMarkets && (marketSource.hasError || lendingMarkets.hasError);
  const portfolioError = lendingError || positionsError;
  const isPositionListLoading =
    isPositionsLoading ||
    (readsLendingMarkets && !hasLendingSnapshot && !lendingError);
  const shouldWaitForPositions =
    isPositionsLoading ||
    (readsLendingMarkets &&
      !hasLendingSnapshot &&
      !lendingMarkets.hasSettled &&
      !lendingError &&
      lendingMarkets.entries.length === 0);
  // The account the lending rows' windows open for, the one their markets
  // were read for
  const lendingIndexedAccountId =
    selectedAccount.indexedAccountId || activeAccount.indexedAccount?.id;
  const response = useMemo(() => {
    // The wide table can render completed channels alongside its loading row.
    // Its totals and pending-deposit reconciliation still wait for all reads.
    if (!desktopReads && shouldWaitForPositions) {
      return EMPTY_POSITIONS_RESPONSE;
    }
    return readsLendingMarkets
      ? withLendingMarketPositions({
          response: loadedResponse,
          getRewards: batchRewards?.get,
          entries: lendingMarkets.entries,
          // The desktop app alone adds to a supply from its row. Rows kept
          // from an earlier read show before the current one lands
          supply: platformEnv.isDesktop
            ? { isCurrent: lendingMarkets.hasSettled }
            : undefined,
          indexedAccountId: lendingIndexedAccountId,
        })
      : loadedResponse;
  }, [
    desktopReads,
    shouldWaitForPositions,
    batchRewards,
    readsLendingMarkets,
    lendingIndexedAccountId,
    lendingMarkets.entries,
    lendingMarkets.hasSettled,
    loadedResponse,
  ]);
  const {
    rewards,
    totals: rewardsTotals,
    isLoading: isRewardsLoading,
    isWaitingForFirstRead: isRewardsFirstReadPending,
    hasError: rewardsError,
    isLoadingMore: isRewardsLoadingMore,
    hasMore: hasMoreRewards,
    loadMore: loadMoreRewards,
    refresh: refreshRewards,
  } = useRewardsPortfolio({
    stage,
    networkIds: selectedNetworkIds,
    isActive: isFocused,
  });

  const refreshAccountMarkets = lendingMarkets.refresh;
  const retryMarketList = marketSource.retry;
  const hasMarketListError = marketSource.hasError;
  const refreshLendingMarkets = useCallback(async () => {
    if (hasMarketListError) await retryMarketList();
    else await refreshAccountMarkets();
  }, [hasMarketListError, refreshAccountMarkets, retryMarketList]);
  const refreshAll = useCallback(
    async (options?: IRefreshOptions) => {
      await Promise.all([
        refreshPositions(options),
        refreshBatchRewards?.(),
        refreshRewards(),
        readsLendingMarkets ? refreshLendingMarkets() : undefined,
      ]);
    },
    [
      readsLendingMarkets,
      refreshBatchRewards,
      refreshLendingMarkets,
      refreshPositions,
      refreshRewards,
    ],
  );
  // Retry can be pressed again while one failed source is still reading.
  // The positions reader changes with its account and external address.
  const retryRef = useRef<
    { owner: typeof refreshPositions; promise: Promise<void> } | undefined
  >(undefined);
  const retryPortfolioSources = useCallback(() => {
    if (retryRef.current?.owner === refreshPositions)
      return retryRef.current.promise;
    const promise = Promise.all([
      positionsError ? refreshPositions({ failedOnly: true }) : undefined,
      lendingError ? refreshLendingMarkets() : undefined,
      batchRewards?.hasError ? batchRewards.refresh() : undefined,
    ])
      .then(() => undefined)
      .finally(() => {
        if (retryRef.current?.promise === promise) retryRef.current = undefined;
      });
    retryRef.current = { owner: refreshPositions, promise };
    return promise;
  }, [
    positionsError,
    lendingError,
    refreshLendingMarkets,
    refreshPositions,
    batchRewards,
  ]);

  // The lending cards' own transactions (Withdraw, Repay, collateral,
  // E-Mode), which the Earn filter below never sees: it reads Earn's stake
  // tags only. Each settled one reads the markets and their E-Mode again
  const lendingNetworkIds = useMemo(
    () =>
      Array.from(
        new Set(
          lendingMarkets.entries
            .filter((entry) => entry.accountId)
            .map((entry) => entry.market.networkId),
        ),
      ),
    [lendingMarkets.entries],
  );
  const [lendingSettledCount, setLendingSettledCount] = useState(0);
  const refreshLendingCards = useCallback(async () => {
    setLendingSettledCount((count) => count + 1);
    await Promise.all([refreshLendingMarkets(), refreshBatchRewards?.()]);
  }, [refreshBatchRewards, refreshLendingMarkets]);
  const lendingAccountTargets = useMemo(
    () => lendingPendingAccountTargets(lendingMarkets.entries),
    [lendingMarkets.entries],
  );
  const lendingFocusScope = useMemo(() => ({ isFocused }), [isFocused]);
  const {
    filteredTxs: lendingPendingTxs = NO_PENDING_TXS,
    isPendingHistoryVerified: lendingHistoryVerified,
    pendingHistoryFailedNetworkIds: lendingHistoryFailedNetworks,
  } = useStakingPendingTxsByInfo({
    networkIds: lendingNetworkIds,
    networkAccountTargets: lendingAccountTargets,
    activationScope: lendingFocusScope,
    tagMatcher: isLendingTxTag,
    onRefresh: refreshLendingCards,
    onRefreshDelayMs: LENDING_TX_SETTLE_DELAY_MS,
    isActive: readsLendingMarkets,
  });
  // A lending window (Withdraw, Repay) closes on its transaction's final
  // state, so the page may never see it pending: the cards read their
  // markets again once the page is back from one (their E-Mode reads itself
  // again as the page comes back)
  const lendingWindowOpenedRef = useRef(false);
  const invalidateBatchRewards = batchRewards?.invalidate;
  const handleLendingWindowOpen = useCallback(() => {
    lendingWindowOpenedRef.current = true;
    invalidateBatchRewards?.();
  }, [invalidateBatchRewards]);
  useEffect(() => {
    if (!isFocused || !lendingWindowOpenedRef.current) {
      return;
    }
    lendingWindowOpenedRef.current = false;
    void refreshLendingMarkets();
  }, [isFocused, refreshLendingMarkets]);
  const lendingActions = useMemo<IPortfolioLendingActions>(
    () => ({
      batchRewards,
      pendingTxs: lendingPendingTxs,
      isPendingHistoryAvailable: (networkId) =>
        isLendingPendingHistoryAvailable({
          networkId,
          targets: lendingAccountTargets,
          verified: lendingHistoryVerified,
          failedNetworkIds: lendingHistoryFailedNetworks,
        }),
      refresh: async () => {
        await refreshLendingMarkets();
      },
      settledCount: lendingSettledCount,
      onOpenWindow: handleLendingWindowOpen,
    }),
    [
      handleLendingWindowOpen,
      batchRewards,
      lendingPendingTxs,
      lendingAccountTargets,
      lendingHistoryVerified,
      lendingHistoryFailedNetworks,
      lendingSettledCount,
      refreshLendingMarkets,
    ],
  );

  useEarnServerOrderRefresh({
    accountId: activeAccount.account?.id,
    indexedAccountId:
      activeAccount.account?.indexedAccountId ||
      activeAccount.indexedAccount?.id,
    onRefresh: (order) => {
      void refreshAll(order);
    },
  });

  const translate = useCallback(
    (id: ETranslations) => intl.formatMessage({ id }),
    [intl],
  );
  // A market whose read failed keeps its last rows, read-only, on a card
  // that names it and retries it (PORT-06)
  const failedMarketKeys = useMemo(
    () =>
      lendingError
        ? failedLendingMarketKeys(lendingMarkets.entries)
        : NO_MARKET_KEYS,
    [lendingError, lendingMarkets.entries],
  );
  const view = useMemo(() => {
    let unavailable = readOnlyPositions;
    if (failedMarketKeys.size) {
      const retained = Object.values(response.positions)
        .flat()
        .filter((position) =>
          isFailedLendingMarketPosition(position, failedMarketKeys),
        );
      if (retained.length) {
        unavailable = new Set([...unavailable, ...retained]);
      }
    }
    const built = buildEarnPortfolioView({
      response,
      translate,
      readOnlyPositions: unavailable,
    });
    return {
      ...built,
      protocols: markFailedLendingCards(built.protocols, failedMarketKeys),
    };
  }, [response, translate, readOnlyPositions, failedMarketKeys]);
  const positions = useMemo(
    () => Object.values(response.positions).flat(),
    [response],
  );

  // In-flight badge per provider, and the refresh once those settle — the
  // detail page's settle delay, so a refresh never caches the pre-tx balance.
  const pendingTxsFilter = useCallback(
    (tx: IStakePendingTx) =>
      [
        EEarnLabels.Stake,
        // A deposit the Earn panel swaps into (a Pendle PT)
        EEarnLabels.Buy,
        EEarnLabels.Withdraw,
        EEarnLabels.Sell,
        EEarnLabels.Claim,
      ].includes(tx.stakingInfo.label),
    [],
  );
  const {
    filteredTxs: pendingTxs = NO_PENDING_TXS,
    isLoading: isPendingTxsLoading,
  } = useStakingPendingTxsByInfo({
    filter: pendingTxsFilter,
    networkIds: positionRequests?.map(({ networkId }) => networkId),
    positionAssets,
    onRefresh: refreshAll,
    onRefreshDelayMs: STAKING_TX_SETTLE_DELAY_MS,
  });
  // A first deposit sent and not read yet stands on a Pending card, which no
  // total, split or network count takes in; the card its holding lands on
  // flashes once (D174, D173)
  const isPortfolioSettled =
    !isPositionListLoading &&
    !portfolioError &&
    (!readsLendingMarkets ||
      lendingMarkets.isLoaded ||
      lendingMarkets.hasSettled);
  const { deposits: sentDeposits, landing: landingCardRequest } =
    useSentDepositCards({
      accountKey: accountScope,
      pendingTxs,
      positions,
      protocols: view.protocols,
      // The pending list read too: before it, every kept deposit would look
      // as if it had left it
      isSettled: isPortfolioSettled && !isPendingTxsLoading,
    });
  // Each card's in-flight count, by card key (its protocol on its network): a
  // tx into a holding the page shows counts on that holding's card, a sent
  // deposit on its Pending card's
  const pendingCountByProvider = useMemo(() => {
    const tagToCard = new Map<string, string>();
    Object.entries(response.positions).forEach(([networkId, held]) =>
      held.forEach((position) => {
        tagToCard.set(
          `${networkId}|${positionPendingTag(position)}`,
          defiUtils.buildProtocolMapKey({
            protocol: position.protocol,
            networkId,
          }),
        );
      }),
    );
    const sentTxIds = new Set(sentDeposits.map((deposit) => deposit.tx.id));
    const counts = sentDepositPendingCounts(sentDeposits);
    pendingTxs.forEach((tx) => {
      if (sentTxIds.has(tx.id)) {
        return;
      }
      const card = tx.stakingInfo.tags
        ?.map((tag) => tagToCard.get(`${tx.decodedTx.networkId}|${tag}`))
        .find(Boolean);
      if (card) {
        counts[card] = (counts[card] ?? 0) + 1;
      }
    });
    return counts;
  }, [pendingTxs, response, sentDeposits]);

  const networkAssetCounts = useMemo(
    () => countEarnPositionsByNetwork(view.protocols),
    [view.protocols],
  );
  // The chip offers every network the wallet holds on or has ledger rewards
  // on: a network with rewards but no position would otherwise never be
  // selectable. The ledger's networks accumulate as its reads land (a read
  // under a filter lists the filtered networks only) and start over with
  // the account.
  const [ledgerNetworkIds, setLedgerNetworkIds] = useState<string[]>([]);
  useEffect(() => {
    setLedgerNetworkIds([]);
  }, [filterAccountKey]);
  useEffect(() => {
    if (!rewards) {
      return;
    }
    setLedgerNetworkIds((prev) => {
      const next = new Set(prev);
      rewards.groups.forEach((group) => next.add(group.networkId));
      return next.size === prev.length ? prev : Array.from(next);
    });
  }, [rewards]);
  const availableNetworkIds = useMemo(
    () =>
      Array.from(
        new Set([...Object.keys(networkAssetCounts), ...ledgerNetworkIds]),
      ),
    [networkAssetCounts, ledgerNetworkIds],
  );
  const visibleProtocols = useMemo(
    () => filterEarnProtocolsByNetworks(view.protocols, selectedNetworkIds),
    [view.protocols, selectedNetworkIds],
  );
  const sentDepositCards = useMemo(
    () =>
      filterEarnProtocolsByNetworks(
        buildSentDepositProtocols({
          deposits: sentDeposits,
          translate,
          currencyId,
        }),
        selectedNetworkIds,
      ),
    [currencyId, selectedNetworkIds, sentDeposits, translate],
  );
  // A Your loans card asks for its market: the card of that market's
  // protocol on its network, once the market's rows are in
  const focusCardRequest = useMemo(() => {
    // The apps' earlier layout has no way to a card: it comes with the phone
    // design (useCardFocus.native)
    if (platformEnv.isNative && !isPortfolioPhaseOn) {
      return undefined;
    }
    // Only the Assets tab on screen takes it: a hidden one would use it up
    // and move nothing
    if (primaryTab !== 'assets') {
      return undefined;
    }
    if (!tableLayout && focusRequest && !marketRequest) {
      const cardKeys = visibleProtocols
        .filter((p) =>
          focusRequest.protocols.includes(p.protocol.toLowerCase()),
        )
        .map((p) => p.key);
      return cardKeys.length ? { cardKeys, at: focusRequest.at } : undefined;
    }
    const cardKey = marketRequest
      ? findLendingMarketCardKey(visibleProtocols, marketRequest.marketKey)
      : undefined;
    return marketRequest && cardKey
      ? { cardKeys: [cardKey], at: marketRequest.at }
      : undefined;
  }, [
    focusRequest,
    isPortfolioPhaseOn,
    marketRequest,
    primaryTab,
    tableLayout,
    visibleProtocols,
  ]);
  // A new way to a card (the home's card, a Your loans row) turns the page to
  // Assets, where the card is
  const cardRequestAt = marketRequest?.at ?? focusRequest?.at;
  const handledCardRequestAtRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (
      cardRequestAt === undefined ||
      handledCardRequestAtRef.current === cardRequestAt
    ) {
      return;
    }
    handledCardRequestAtRef.current = cardRequestAt;
    setPrimaryTab('assets');
  }, [cardRequestAt]);
  const claimableGroups = useMemo(
    () => buildEarnClaimableRewardGroups(visibleProtocols),
    [visibleProtocols],
  );
  const pendingGroups = useMemo(
    () => buildEarnPendingRewardGroups(visibleProtocols),
    [visibleProtocols],
  );
  // Count claimable rewards across the wallet, independent of the selected
  // stage, network filter and ledger pagination.
  const rewardsHeaderFiat = useMemo(
    () =>
      sumRewardsHeaderFiat({
        ledgerRewardsFiatValue: rewardsError
          ? undefined
          : rewardsTotals?.claimable,
        borrowRewardsValue: batchRewards?.claimableFiat,
        positionRewardsValue: sumEarnClaimableRewards(view.protocols),
      }),
    [
      rewardsTotals?.claimable,
      rewardsError,
      view.protocols,
      batchRewards?.claimableFiat,
    ],
  );

  // The card's header line opens the position's own detail page, landing on
  // its Portfolio tab. A loan's card has no such line on web: it carries
  // its market's controls itself (demo 11-10)
  const handleManage = useCallback(
    (target: IEarnPositionManageTarget) => {
      void EarnNavigation.pushToEarnProtocolDetails(navigation, {
        ...target,
        fromPortfolio: true,
        scrollToPortfolio: true,
      });
    },
    [navigation],
  );

  // The account the page is on, read after an await: a Redeem whose read
  // outlived an account switch opens nothing of the account it left.
  const filterAccountKeyRef = useRef(filterAccountKey);
  filterAccountKeyRef.current = filterAccountKey;
  const isOrderInWindow = useWithdrawOrderInWindow();

  // A card's Redeem opens the withdrawal the detail page's Redeem opens.
  // Most providers take an amount on the manage page's withdraw tab. A
  // provider that withdraws an order (Stakefish SOL/ETH, Everstake SOL,
  // Babylon) picks it on WithdrawOptions, whose pages read the detail, so
  // the detail is fetched first while the button waits (OK-64782); should
  // that read fail, or leave the picker without the token it lists orders
  // by, the manage page opens and hands off to the picker itself. The
  // card's provider refreshes once the withdrawal is sent.
  const handleRedeem = useCallback(
    async (
      target: IEarnPositionManageTarget,
      { byOrder, tokenImageUri }: { byOrder: boolean; tokenImageUri?: string },
    ) => {
      const onSuccess = () => {
        void refreshAll({ provider: target.provider });
      };
      const openManagePage = () =>
        navigation.pushModal(EModalRoutes.StakingModal, {
          screen: EModalStakingRoutes.ManagePosition,
          params: {
            networkId: target.networkId,
            symbol: target.symbol,
            tokenImageUri,
            provider: target.provider,
            vault: target.vault,
            tab: 'withdraw',
            onStakeWithdrawSuccess: onSuccess,
          },
        });
      // Off native, and on native once the phone's withdraw sheet ships
      // (P252), a per-stake provider lists its stakes in the withdraw sheet
      if (!byOrder || isOrderInWindow(target.provider)) {
        openManagePage();
        return;
      }
      // The account the way the detail page resolves it: an imported or
      // watched wallet's own account, else the indexed account.
      const accountId = selectedAccount.othersWalletAccountId || '';
      const indexedAccountId =
        selectedAccount.indexedAccountId || activeAccount.indexedAccount?.id;
      const accountKeyAtPress = filterAccountKeyRef.current;
      try {
        const [detailInfo, earnAccount] = await Promise.all([
          backgroundApiProxy.serviceStaking.getProtocolDetailsV2({
            accountId,
            indexedAccountId,
            networkId: target.networkId,
            symbol: target.symbol,
            provider: target.provider,
            vault: target.vault,
          }),
          backgroundApiProxy.serviceStaking.getEarnAccount({
            accountId,
            networkId: target.networkId,
            indexedAccountId,
            btcOnlyTaproot: true,
          }),
        ]);
        if (filterAccountKeyRef.current !== accountKeyAtPress) {
          return;
        }
        const vault = detailInfo.protocol?.vault ?? target.vault;
        const protocolInfo = earnAccount
          ? buildEarnProtocolInfo({
              detailInfo,
              earnAccount,
              provider: target.provider,
              symbol: target.symbol,
              vault,
            })
          : undefined;
        const tokenInfo = buildEarnTokenInfo({
          detailInfo,
          networkId: target.networkId,
          provider: target.provider,
          vault,
          accountId: earnAccount?.accountId ?? '',
        });
        if (!earnAccount || !protocolInfo || !tokenInfo) {
          openManagePage();
          return;
        }
        navigation.pushModal(EModalRoutes.StakingModal, {
          screen: EModalStakingRoutes.WithdrawOptions,
          params: {
            accountId: earnAccount.accountId,
            networkId: target.networkId,
            protocolInfo,
            tokenInfo,
            symbol: target.symbol,
            provider: target.provider,
            onSuccess,
          },
        });
      } catch {
        if (filterAccountKeyRef.current === accountKeyAtPress) {
          openManagePage();
        }
      }
    },
    [
      isOrderInWindow,
      navigation,
      refreshAll,
      selectedAccount.othersWalletAccountId,
      selectedAccount.indexedAccountId,
      activeAccount.indexedAccount?.id,
    ],
  );

  // Pointed at or focused, a row's Withdraw reads ahead the manage page its
  // press opens (WD-19), once per row and account on this page, under the
  // ids that page resolves, so it opens on its figures
  const warmedRedeemsRef = useRef(new Set<string>());
  const handleWarmRedeem = useCallback(
    (target: IEarnPositionManageTarget) => {
      const key = [
        filterAccountKeyRef.current,
        target.networkId,
        target.provider,
        target.symbol,
        target.vault ?? '',
      ].join('|');
      if (warmedRedeemsRef.current.has(key)) {
        return;
      }
      warmedRedeemsRef.current.add(key);
      void warmManagePageData({
        accountId: selectedAccount.othersWalletAccountId || '',
        indexedAccountId:
          selectedAccount.indexedAccountId || activeAccount.indexedAccount?.id,
        networkId: target.networkId,
        symbol: target.symbol as ISupportedSymbol,
        provider: target.provider,
        vault: target.vault,
      });
    },
    [
      selectedAccount.othersWalletAccountId,
      selectedAccount.indexedAccountId,
      activeAccount.indexedAccount?.id,
    ],
  );

  // Ledger paging: the next page loads as the Rewards tab nears the bottom
  // (same threshold as the referral reward pages). Only the ledger pages;
  // DeFi Assets holds every position already.
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (primaryTab !== 'rewards' || !hasMoreRewards || isRewardsLoadingMore) {
        return;
      }
      const { contentOffset, contentSize, layoutMeasurement } =
        event.nativeEvent;
      const isCloseToBottom =
        contentOffset.y + layoutMeasurement.height >= contentSize.height - 100;
      if (isCloseToBottom) {
        void loadMoreRewards();
      }
    },
    [primaryTab, hasMoreRewards, isRewardsLoadingMore, loadMoreRewards],
  );

  // One chip, placed by each tab: under the tabs on DeFi Assets, under the
  // stage pills on Rewards (figma 29180-108096 / 29180-109152).
  const networkFilter = (
    <NetworkFilterControl
      availableNetworkIds={availableNetworkIds}
      selectedNetworkIds={selectedNetworkIds}
      networkAssetCounts={networkAssetCounts}
      countLabel={intl.formatMessage({ id: ETranslations.earn_positions })}
      allNetworksCount={Object.values(networkAssetCounts).reduce(
        (total, count) => total + count,
        0,
      )}
      onSelectionChange={setSelectedNetworkIds}
      variant="compact"
      PillComponent={tableLayout ? NetworkFilterPill : undefined}
      keepSheetLayout={platformEnv.isNativeIOS}
    />
  );
  // The lending-market supplement only contributes principal. Ledger totals and
  // priced position rewards can be displayed independently of principal pricing.
  // A stage still on its way leaves the figure whole once the wallet's
  // totals are known: they are the same whatever the stage
  const rewardsIncomplete =
    (isRewardsFirstReadPending && !rewardsTotals) ||
    rewardsError ||
    isPositionsLoading ||
    positionsError;
  const rewardsUnknown =
    rewardsIncomplete && !new BigNumber(rewardsHeaderFiat).gt(0);
  const rewardsReadFailed = rewardsError || positionsError;
  // Unknown only while a source is still being read, none having failed: the
  // phone header keeps its skeleton rather than a dash
  const isRewardsFigureLoading = rewardsUnknown && !rewardsReadFailed;
  // The page's top is Net Worth's: Rewards states its figure in its tab
  // (11-12; P150, P159)
  let rewardsTabFigure: ReactNode;
  if (tableLayout) {
    rewardsTabFigure = (
      <EarnPortfolioRewardsTabFigure
        value={rewardsHeaderFiat}
        isLoading={rewardsUnknown}
        onPress={() => handleTabChange('rewards')}
      />
    );
  } else if (isPhoneDesign) {
    rewardsTabFigure = (
      <PortfolioPhoneRewardsFigure
        value={rewardsHeaderFiat}
        isLoading={rewardsUnknown}
        showInfo={primaryTab === 'rewards'}
      />
    );
  }
  const tabs = (
    <UnderlineTabs<IPrimaryTab>
      tabs={[
        {
          key: 'assets',
          label: intl.formatMessage({
            id: ETranslations.earn_defi_assets__title,
          }),
        },
        {
          key: 'rewards',
          label: intl.formatMessage({
            id: ETranslations.referral_earnings__title,
          }),
          figure: rewardsTabFigure,
        },
      ]}
      value={primaryTab}
      onChange={handleTabChange}
      testID="earn-my-portfolio-tabs"
      bare={tableLayout}
    />
  );

  const retryFromNetWorth = portfolioError && view.protocols.length > 0;
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const handleRefresh = useCallback(async () => {
    setIsManualRefreshing(true);
    try {
      await Promise.all([
        retryFromNetWorth && primaryTab === 'assets'
          ? retryPortfolioSources()
          : refreshAll(),
        // A failed Total earned read keeps the line it shows; the positions'
        // refresh is what the user waits on
        refreshTotalEarned().catch(() => undefined),
      ]);
    } finally {
      setIsManualRefreshing(false);
    }
  }, [
    primaryTab,
    refreshAll,
    refreshTotalEarned,
    retryFromNetWorth,
    retryPortfolioSources,
  ]);

  // A read that failed is known once nothing is still on its way: while the
  // first load runs, one source's failure (or the flag the last visit left)
  // is no failed page yet. It read "Failed, Retry" over the spinner, and
  // righted itself seconds later with nothing retried (QA 041)
  const settledError = portfolioError && !isPositionListLoading;
  const totalsUnavailable =
    settledError ||
    hasRetainedPrincipal ||
    hasIncompletePrincipal ||
    view.principalValue.hasUnavailableValue;
  const hasPartialValue =
    totalsUnavailable && view.principalValue.hasAvailableValue;
  const isValueUnknown = totalsUnavailable && !hasPartialValue;
  const portfolioTotal = String(view.totalValue);
  // The apps' earlier layout states the page's own total and the home's
  // day's earnings as handed over; the other layouts share one rule (§2.2)
  const keepsEarlierNativeFigures = platformEnv.isNative && !isPortfolioPhaseOn;
  const shownNetWorth =
    hasPartialValue || keepsEarlierNativeFigures
      ? portfolioTotal
      : (homeNetWorth ?? portfolioTotal);
  const isEmptyAssets =
    !isPositionListLoading && !portfolioError && !view.protocols.length;
  // Direct navigation may have no figures published by the home page.
  const headerEarnings = useMemo(() => {
    if (keepsEarlierNativeFigures) return homeFigures?.earnings24h;
    // Web's earlier phone layout states none
    if ((!tableLayout && !isPhoneDesign) || isEmptyAssets) return undefined;
    if (
      sharedReads &&
      readOnlyPositions?.size &&
      !isFirstLoad &&
      !portfolioError
    ) {
      return isValueUnknown
        ? undefined
        : getPortfolioEarnings24h(
            loadedResponse,
            lendingMarkets.entries,
            readOnlyPositions,
          );
    }
    if (!isFirstLoad && !portfolioError && !readOnlyPositions?.size) {
      return (
        getPortfolioEarnings24h(loadedResponse, lendingMarkets.entries) ??
        homeFigures?.earnings24h
      );
    }
    return homeFigures?.earnings24h;
  }, [
    keepsEarlierNativeFigures,
    sharedReads,
    isValueUnknown,
    tableLayout,
    isPhoneDesign,
    isEmptyAssets,
    homeFigures?.earnings24h,
    isFirstLoad,
    portfolioError,
    readOnlyPositions,
    loadedResponse,
    lendingMarkets.entries,
  ]);
  const refreshButton = (
    <IconButton
      testID="earn-my-portfolio-refresh"
      hotKey
      aria-label={intl.formatMessage({ id: ETranslations.global_refresh })}
      icon="RefreshCcwOutline"
      variant="tertiary"
      loading={isManualRefreshing}
      transition={reduceMotion ? undefined : 'quick'}
      animateOnly={ANIMATE_ONLY_BG_COLOR}
      onPress={handleRefresh}
    />
  );
  // The apps refresh with a pull (12-06 Q8): there the button only retries
  // a source that failed
  const showsRefreshButton = platformEnv.isNative
    ? retryFromNetWorth
    : !isValueUnknown || retryFromNetWorth || hasRetainedPrincipal;
  const regularHeader =
    tableLayout || isPhoneDesign ? (
      <EarnPortfolioDesktopHeader
        phone={isPhoneDesign}
        netWorth={isValueUnknown ? undefined : shownNetWorth}
        earnings24h={headerEarnings}
        totalEarned={totalEarned}
        isTotalEarnedPaused={!isFocused}
        showEarnings={
          (isPhoneDesign || isEarnDesktopDesignPlatform()) &&
          view.protocols.length > 0
        }
        isLoading={isFirstLoad && !hasPartialValue && !settledError}
        refreshButton={showsRefreshButton ? refreshButton : undefined}
      />
    ) : (
      <PortfolioTotalsHeader
        refreshButton={retryFromNetWorth ? refreshButton : undefined}
        defiAssetsFiatValue={isValueUnknown ? undefined : shownNetWorth}
        rewardsFiatValue={
          rewardsUnknown && rewardsReadFailed ? undefined : rewardsHeaderFiat
        }
        isLoading={isFirstLoad && !hasPartialValue && !settledError}
        isRewardsLoading={isRewardsFigureLoading}
        totalEarned={totalEarned}
        isTotalEarnedPaused={!isFocused}
      />
    );

  return (
    <Page>
      {/* No history icon (product): history stays on each protocol's detail
          page and payouts live under Rewards > Distributed; an account-wide
          DeFi history is a separate requirement. */}
      <Page.Header
        title={intl.formatMessage({
          id: ETranslations.earn_my_portfolio__title,
        })}
      />
      <Page.Body pt={bodyPaddingTop} opacity={isHeaderHeightSettled ? 1 : 0}>
        <ScrollView
          flex={1}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: tabBarHeight }}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl
              refreshing={isManualRefreshing}
              onRefresh={handleRefresh}
            />
          }
        >
          <EarnEarningsPeriodProvider>
            <PortfolioPositionEarningsContext.Provider value={positionEarnings}>
              <PortfolioPendingTxsProvider
                value={{ onRefresh: refreshAll, positionAssets }}
              >
                <PortfolioTableLayoutContext.Provider value={tableLayout}>
                  <PortfolioPhoneDesignContext.Provider value={isPhoneDesign}>
                    <PortfolioColumn isPhoneDesign={isPhoneDesign}>
                      <YStack
                        {...(tableLayout
                          ? {
                              width: '100%',
                              maxWidth: TABLE_LAYOUT_MAX_WIDTH,
                              alignSelf: 'center',
                              py: '$6',
                            }
                          : { py: '$2' })}
                      >
                        {/* DeFi Assets leaves the positions' rewards out; Rewards counts them.
                    On web the total is the home's Net Worth, the same figure
                    under the same name (demo 10-29). A failed read keeps the
                    header, its figures unknown, above the one error line */}
                        {regularHeader}
                        {settledError && !retryFromNetWorth ? (
                          <EarnAccountMarketsError
                            onRetry={retryPortfolioSources}
                          />
                        ) : null}
                        {tableLayout ? (
                          // One row for the tabs and the filter both tabs share
                          <XStack
                            mx="$5"
                            mb="$5"
                            ai="center"
                            jc="space-between"
                            gap="$4"
                            borderBottomWidth="$px"
                            borderBottomColor="$borderSubdued"
                          >
                            {tabs}
                            {isEarnDesktopDesignPlatform() &&
                            primaryTab === 'assets' &&
                            availableNetworkIds.length === 0 &&
                            selectedNetworkIds.length === 0
                              ? null
                              : networkFilter}
                          </XStack>
                        ) : (
                          tabs
                        )}
                        {isTabMounted('assets') ? (
                          <YStack
                            display={tabDisplay('assets')}
                            {...tabMotion('assets')}
                          >
                            <PortfolioLendingActionsProvider
                              value={lendingActions}
                            >
                              {tableLayout ? (
                                <DeFiAssetsDesktopTab
                                  focusRequest={
                                    primaryTab === 'assets'
                                      ? focusRequest
                                      : undefined
                                  }
                                  focusCardRequest={focusCardRequest}
                                  landingCardRequest={landingCardRequest}
                                  protocols={visibleProtocols}
                                  sentDepositCards={sentDepositCards}
                                  isLoading={isPositionListLoading}
                                  isUnavailable={portfolioError}
                                  isNetworkFiltered={
                                    selectedNetworkIds.length > 0
                                  }
                                  onClearNetworkFilter={clearSelectedNetworks}
                                  pendingCountByProvider={
                                    pendingCountByProvider
                                  }
                                  onManage={handleManage}
                                  onRedeem={handleRedeem}
                                  onWarmRedeem={handleWarmRedeem}
                                />
                              ) : (
                                <DeFiAssetsTab
                                  focusCardRequest={focusCardRequest}
                                  landingCardRequest={landingCardRequest}
                                  protocols={visibleProtocols}
                                  sentDepositCards={sentDepositCards}
                                  isLoading={isPositionListLoading}
                                  isUnavailable={portfolioError}
                                  isNetworkFiltered={
                                    selectedNetworkIds.length > 0
                                  }
                                  onClearNetworkFilter={clearSelectedNetworks}
                                  pendingCountByProvider={
                                    pendingCountByProvider
                                  }
                                  networkFilter={networkFilter}
                                  onManage={handleManage}
                                  onRedeem={handleRedeem}
                                  onWarmRedeem={handleWarmRedeem}
                                />
                              )}
                            </PortfolioLendingActionsProvider>
                          </YStack>
                        ) : null}
                        {isTabMounted('rewards') ? (
                          <YStack
                            display={tabDisplay('rewards')}
                            {...tabMotion('rewards')}
                          >
                            <RewardsTab
                              stage={stage}
                              onStageChange={setStage}
                              rewards={rewards}
                              isLoading={
                                isRewardsLoading || isRewardsFirstReadPending
                              }
                              isLedgerUnavailable={rewardsError}
                              isPositionsUnavailable={positionsError}
                              isPositionsLoading={shouldWaitForPositions}
                              onRetryLedger={refreshRewards}
                              // The page's own failure line gives way to the
                              // refresh beside Net Worth once protocols show:
                              // the tab then says a failed read itself
                              onRetryPositions={
                                settledError && retryFromNetWorth
                                  ? retryPortfolioSources
                                  : undefined
                              }
                              isLoadingMore={isRewardsLoadingMore}
                              claimableGroups={claimableGroups}
                              pendingGroups={pendingGroups}
                              positions={positions}
                              networkFilter={tableLayout ? null : networkFilter}
                            />
                          </YStack>
                        ) : null}
                      </YStack>
                    </PortfolioColumn>
                  </PortfolioPhoneDesignContext.Provider>
                </PortfolioTableLayoutContext.Provider>
              </PortfolioPendingTxsProvider>
            </PortfolioPositionEarningsContext.Provider>
          </EarnEarningsPeriodProvider>
        </ScrollView>
      </Page.Body>
    </Page>
  );
}
