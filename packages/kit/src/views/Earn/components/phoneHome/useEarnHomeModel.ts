import { useEffect, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';

import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import {
  getBorrowBalanceRawAmount,
  hasPositiveBorrowBalance,
} from '../../../Borrow/components/borrowBalance.utils';
import { usesDesktopEarnReads } from '../../hooks/useEarnLayout';
import { filterHomeLendingSupplies } from '../../pages/EarnPositions/mobile/earnLendingPositions';
import {
  buildProtocolShares,
  collectTileRows,
  computeNetWorth,
  deriveLendingSupply,
  getAirdropPrincipal,
  isHomeSubtotalUpdating,
  sumBorrowedFiat,
  sumPortfolioDeposits,
} from '../desktopHome/earnDesktopHome.utils';
import {
  clearHomeNetWorth,
  getHomeNetWorthAccountKey,
  publishHomeNetWorth,
} from '../desktopHome/earnNetWorthStore';
import { useContentStable } from '../desktopHome/useContentStable';
import { useEarnDesktopHoldData } from '../desktopHome/useEarnDesktopHoldData';
import { useEarnPageAvailableAssets } from '../desktopHome/useEarnPageAvailableAssets';
import { useEarnAccountTotalEarned } from '../EarnTotalEarned/useEarnAccountTotalEarned';

import type { IUseEarnPortfolioReturn } from '../../hooks/useEarnPortfolio';

// Whether an account held tokens for Earns on your holding when the phone
// layout last loaded: while it loads again, the section keeps placeholder
// rows unless the account is known to have none, so they don't show and
// then leave
const hadHoldRowsByAccount = new Map<string, boolean>();

export type IEarnHomeModelParams = {
  portfolioData: IUseEarnPortfolioReturn;
  displayTotalFiatValue?: string;
  displayEarnings24h?: string;
  /** The page is on screen: the reads run and poll only while it is */
  isActive: boolean;
  /** Use the wide product directory. */
  desktopCatalog?: boolean;
  previousDesktopDesign?: boolean;
  /** Whether Total earned is enabled for the active layout */
  totalEarnedEnabled?: boolean;
  /** The page's refresh (pull or a settled Earn transaction) asks this too */
  onRegisterRefresh?: (handler: (() => Promise<void>) | null) => void;
  /** Asked once a Borrow transaction on one of these networks settles */
  onRegisterBorrowRefresh?: (handler: (() => Promise<void>) | null) => void;
  onBorrowNetworksChange?: (networkIds: string[]) => void;
};

/**
 * The DeFi home's figures and lists, shared by its layouts: the wide desktop
 * home and the phone design's home on native and narrow web. Net Worth
 * counts the Earn positions, the lending supply and the loans; the hero's
 * states, the holdings and the offers wait for the same reads in every
 * layout
 */
export function useEarnHomeModel({
  portfolioData,
  displayTotalFiatValue,
  displayEarnings24h,
  isActive,
  desktopCatalog = false,
  previousDesktopDesign,
  totalEarnedEnabled = true,
  onRegisterRefresh,
  onRegisterBorrowRefresh,
  onBorrowNetworksChange,
}: IEarnHomeModelParams) {
  const {
    trendingAssets,
    fixedRateAssets,
    trendingLoading: isAssetsLoading,
    fixedRateLoading: isFixedRateLoading,
    hasAssetError,
    hasMissingAssetError,
    isRetryingAssets,
    catalogRows,
    tableStates,
    retryAssets,
  } = useEarnPageAvailableAssets({ enabled: isActive, desktopCatalog });
  const {
    availableInvestments,
    isSettled: isPortfolioSettled,
    refresh,
  } = portfolioData;
  const desktopReads = usesDesktopEarnReads(desktopCatalog);
  // The full list can retain a failed vault's previous balances and rewards.
  const showAvailableInvestments =
    desktopReads && availableInvestments !== undefined;
  const investments = useContentStable(
    showAvailableInvestments ? availableInvestments : portfolioData.investments,
  );
  const { activeAccount } = useActiveAccount({ num: 0 });
  // With no wallet there is nothing held or deposited to wait for: the hero
  // and the offer cards show as they are, not under a wallet's skeletons
  const hasNoWallet =
    activeAccount.ready &&
    !activeAccount.account &&
    !activeAccount.indexedAccount;
  // Total earned in the 24h estimate's place once the server counts every
  // position (PORT-01)
  const { totalEarned, refreshTotalEarned } = useEarnAccountTotalEarned(
    activeAccount,
    { enabled: totalEarnedEnabled },
  );

  const {
    isAccountAligned,
    marketList,
    markets,
    isMarketsLoaded,
    hasListError,
    retryList,
    retryFailedReserves,
    accountMarkets,
    wallet,
    lending,
    lendingOffers,
    hold,
  } = useEarnDesktopHoldData({
    desktopCatalog,
    isActive,
    investments,
    trendingAssets,
    fixedRateAssets,
    isAssetsLoading: isAssetsLoading || isFixedRateLoading,
  });

  const refreshAccountMarkets = accountMarkets.refresh;
  const refreshWallet = wallet.refresh;
  const refreshHold = hold.retry;
  const [refreshGeneration, setRefreshGeneration] = useState(0);
  useEffect(() => {
    // A settled transaction moves the wallet's balances as well as the
    // lending positions
    const handler = async () => {
      if (desktopCatalog) setRefreshGeneration((n) => n + 1);
      await Promise.all([
        ...(desktopCatalog ? [retryAssets(), refreshHold()] : []),
        refreshAccountMarkets(),
        refreshWallet(),
        refreshTotalEarned(),
      ]);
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
    desktopCatalog,
    refreshHold,
    retryAssets,
    refreshAccountMarkets,
    refreshTotalEarned,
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

  const airdropPrincipal = useMemo(
    () => getAirdropPrincipal(investments),
    [investments],
  );
  const visibleInvestments = showAvailableInvestments
    ? investments
    : (availableInvestments ?? investments);
  const availableAirdropPrincipal = useMemo(
    () =>
      visibleInvestments === investments
        ? airdropPrincipal
        : getAirdropPrincipal(visibleInvestments),
    [visibleInvestments, investments, airdropPrincipal],
  );
  const useVerifiedMarketEntries =
    !accountMarkets.hasPositionSnapshot || accountMarkets.hasError;
  const currentMarkets = useMemo(() => {
    if (desktopReads && hasListError) return [];
    return useVerifiedMarketEntries
      ? accountMarkets.entries.filter(
          (entry) =>
            !entry.accountDataUnavailable && !entry.accountIdentityUnverified,
        )
      : accountMarkets.entries;
  }, [
    accountMarkets.entries,
    useVerifiedMarketEntries,
    desktopReads,
    hasListError,
  ]);
  const { reportedPositions } = portfolioData;
  const visibleLending = useMemo(() => {
    if (reportedPositions) {
      return deriveLendingSupply({
        entries: filterHomeLendingSupplies(reportedPositions, currentMarkets),
        investments: [],
      });
    }
    return currentMarkets === accountMarkets.entries &&
      visibleInvestments === investments
      ? lending
      : deriveLendingSupply({
          entries: currentMarkets,
          investments: visibleInvestments,
        });
  }, [
    reportedPositions,
    currentMarkets,
    accountMarkets.entries,
    visibleInvestments,
    investments,
    lending,
  ]);
  const valuedSupply = visibleLending.lendingTotal;
  const currentLoans =
    currentMarkets !== accountMarkets.entries
      ? currentMarkets
      : accountMarkets.loans;
  const valuedDebt = useMemo(
    () => sumBorrowedFiat(currentLoans),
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
  const positionsSettled =
    isPortfolioSettled &&
    portfolioData.principalRead !== 'pending' &&
    (accountMarkets.hasPositionSnapshot || accountMarkets.hasError);
  // The positions reader drops unavailable vaults from its detail rows. Those
  // rows alone cannot establish account totals or a verified empty account.
  const hasPartialPrincipal = Boolean(
    desktopReads &&
    (portfolioData.hasRetainedPrincipal ||
      portfolioData.hasIncompletePrincipal),
  );
  const canPublishEarnings =
    !portfolioData.hasUnavailableEarnings &&
    !hasPartialPrincipal &&
    (!portfolioData.hasRetainedPrincipal ||
      visibleInvestments.length > 0 ||
      valuedSupply > 0 ||
      valuedDebt.gt(0)) &&
    isPortfolioSettled &&
    (portfolioData.principalRead === 'complete' ||
      (!desktopReads && portfolioData.principalRead === 'airdropIncomplete')) &&
    accountMarkets.hasPositionSnapshot &&
    !accountMarkets.hasError;
  const earnings24h = canPublishEarnings
    ? new BigNumber(displayEarnings24h ?? 0)
        .plus(visibleLending.interest24h)
        .toFixed()
    : undefined;
  const hasCurrentDesktopOwner = Boolean(
    activeAccount.ready &&
    isAccountAligned &&
    (!wallet.isExternalOwner || (wallet.ownerToken && wallet.isOwnerCurrent())),
  );
  // The catalog reads individual deposits independently of the hero.
  const showAccountPositions = !platformEnv.isDesktop || hasCurrentDesktopOwner;
  const portfolioDeposits = useMemo(
    () => sumPortfolioDeposits(showAccountPositions ? investments : []),
    [investments, showAccountPositions],
  );
  // The rewards ready to claim now, the largest first
  const claimableRewards = useMemo(
    () =>
      portfolioData.positionClaims ??
      collectTileRows(investments).rewards.rows.filter(
        (row) => !row.isPending && row.action,
      ),
    [investments, portfolioData.positionClaims],
  );
  const positionMarkets = desktopReads
    ? currentMarkets
    : accountMarkets.entries;
  const positionLending = desktopReads ? visibleLending : lending;
  const hasUnpricedLending = positionMarkets.some(({ market, reserves }) => {
    const marketKey = buildBorrowMarketKey(market);
    return (
      reserves?.supplied?.assets?.some(
        (asset) =>
          positionLending.supplied.has(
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
  const hasPositions =
    (desktopReads
      ? !!portfolioData.hasUnpricedPrincipal
      : !!portfolioData.hasRetainedPrincipal) ||
    airdropPrincipal.hasPrincipal ||
    positionLending.lendingTotal > 0 ||
    investments.some(
      (investment) =>
        investment.assets.length > 0 ||
        new BigNumber(investment.totalFiatValue).gt(0),
    ) ||
    positionMarkets.some(
      ({ reserves }) =>
        reserves?.supplied?.assets?.some((asset) =>
          hasPositiveBorrowBalance(asset.suppliedAmount),
        ) ||
        reserves?.borrowed?.assets?.some((asset) =>
          hasPositiveBorrowBalance(asset.borrowedAmount),
        ),
    );
  const isPrincipalVerified =
    portfolioData.principalRead === 'complete' && !hasPartialPrincipal;
  const hasPrincipalError =
    hasPartialPrincipal ||
    portfolioData.principalRead === 'failed' ||
    portfolioData.principalRead === 'airdropIncomplete';
  // Electron keeps one reader across widths, but changes owner on account
  // switches. Cached principal can be 'complete' before that owner's new
  // positions and debt have both arrived. Web still switches readers on resize.
  // The selector may already have B's markets while positions still belong
  // to A. Never settle B with that combination, even on a cache hit.
  const desktopOwner = hasCurrentDesktopOwner
    ? accountMarkets.accountScope
    : undefined;
  const reader = platformEnv.isDesktop ? desktopOwner : desktopReads;
  const [settledReader, setSettledReader] = useState<
    string | boolean | undefined
  >(
    platformEnv.isDesktop
      ? reader
      : usesDesktopEarnReads(previousDesktopDesign ?? desktopCatalog),
  );
  const isChangingReader =
    settledReader !== reader &&
    !hasNoWallet &&
    (!positionsSettled ||
      portfolioData.hasSettledRead === false ||
      portfolioData.isLoading ||
      (!accountMarkets.isLoaded && !accountMarkets.hasError));
  // Returning to A before B settles must also wait for both sources.
  const nextReader = isChangingReader ? undefined : reader;
  if (settledReader !== nextReader) setSettledReader(nextReader);

  const hasUnavailableTotal =
    hasUnpricedLending ||
    airdropPrincipal.hasMissingPrice ||
    portfolioData.hasRetainedPrincipal ||
    portfolioData.hasIncompletePrincipal ||
    portfolioData.hasUnpricedPrincipal ||
    hasPrincipalError ||
    accountMarkets.hasError;

  const hasPricedPrincipal =
    availableAirdropPrincipal.value.gt(0) ||
    valuedSupply > 0 ||
    valuedDebt.gt(0) ||
    new BigNumber(displayTotalFiatValue ?? 0).gt(0);
  const isValueUpdating = isHomeSubtotalUpdating({
    canDisplay: hasCurrentDesktopOwner && !hasNoWallet && !isChangingReader,
    hasPricedPrincipal,
    principalRead: portfolioData.principalRead,
    isPortfolioSettled,
    hasPositionSnapshot: accountMarkets.hasPositionSnapshot,
    hasReadError: accountMarkets.hasError,
  });

  // Wait for both reads before showing the empty home. A failed read keeps
  // its failure status for refresh, the guide and cross-page caching.
  const isEmptyPortfolio =
    !isChangingReader &&
    hasCurrentDesktopOwner &&
    !hasPositions &&
    !portfolioData.hasIncompletePrincipal &&
    (hasNoWallet ||
      (isPortfolioSettled &&
        isPrincipalVerified &&
        accountMarkets.hasPositionSnapshot &&
        !accountMarkets.hasError));
  // Whether the account's positions are known, read or failed. Until then the
  // tiles slot keeps its skeleton rather than offer cards a position would
  // take back
  const arePositionsSettled = hasNoWallet || hasPositions || positionsSettled;
  // Publishing the account total still requires every source to settle.
  const isHeroLoading =
    !hasNoWallet &&
    (!isPortfolioSettled ||
      !isPrincipalVerified ||
      !accountMarkets.isLoaded ||
      (!desktopReads &&
        !hasPositions &&
        !hasMissingAssetError &&
        !hold.isLoaded));
  // Publishing wallet net worth still waits for the current account-market
  // read.
  const isHeroDisplayLoading =
    !hasNoWallet &&
    !isValueUpdating &&
    (!isPortfolioSettled ||
      !isPrincipalVerified ||
      !accountMarkets.hasPositionSnapshot ||
      (!desktopReads &&
        !hasPositions &&
        !isEmptyPortfolio &&
        !hasMissingAssetError &&
        !hold.isLoaded));
  const isBalanceLoading =
    isChangingReader ||
    !hasCurrentDesktopOwner ||
    (desktopReads && !arePositionsSettled) ||
    (isHeroDisplayLoading && !hasPrincipalError && !accountMarkets.hasError);

  // What the tiles slot shows: the holdings section (loading or loaded) or,
  // for a wallet with nothing to earn on, the offer cards
  const hideUnavailableHoldings = !hasNoWallet && hold.isDisplayUnavailable;
  const showsHoldings =
    !hideUnavailableHoldings &&
    !isEmptyPortfolio &&
    ((!hasNoWallet && !hold.isLoaded) || hold.rows.length > 0);
  // My portfolio's total shows this figure, once it is whole
  const netWorthAccountKey = getHomeNetWorthAccountKey({
    desktopReads,
    accountId: activeAccount.account?.id,
    indexedAccountId:
      activeAccount.account?.indexedAccountId ||
      activeAccount.indexedAccount?.id,
    accountMarketsScope: accountMarkets.accountScope,
  });
  const { id: netWorthCurrencyId } = useCurrency();
  useEffect(() => {
    if (!hasCurrentDesktopOwner || isChangingReader) return;
    if (
      hasUnavailableTotal &&
      netWorthAccountKey &&
      canPublishEarnings &&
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
      });
    }
  }, [
    canPublishEarnings,
    earnings24h,
    hasNoWallet,
    hasPositions,
    hasCurrentDesktopOwner,
    hasUnavailableTotal,
    isChangingReader,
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
  const canShowPortfolioValue =
    isEmptyPortfolio ||
    isValueUpdating ||
    (hasCurrentDesktopOwner &&
      !hasNoWallet &&
      isPortfolioSettled &&
      hasPricedPrincipal &&
      (isPrincipalVerified || hasPrincipalError));
  const hasHeroReadError = accountMarkets.hasError || hasPrincipalError;
  const isHeroReadFailed =
    hasHeroReadError &&
    hasCurrentDesktopOwner &&
    positionsSettled &&
    (desktopReads || earnings24h === undefined);
  // Failed vaults are already excluded from the positions subtotal.
  // Check that every priced debt was deducted and no loan is missing a price.
  const canShowPartialNetWorth =
    desktopReads &&
    hasPrincipalError &&
    hasPricedPrincipal &&
    accountMarkets.hasPositionSnapshot &&
    !accountMarkets.hasError &&
    !positionMarkets.some((entry) =>
      entry.reserves?.borrowed?.assets?.some(({ borrowedAmount }) => {
        const value = new BigNumber(borrowedAmount.fiatValue ?? 0);
        if (value.isFinite() && value.gt(0)) {
          return !currentLoans.includes(entry);
        }
        return value.lt(0) || getBorrowBalanceRawAmount(borrowedAmount) !== '0';
      }),
    );

  return {
    refreshGeneration,
    // The Earn lists
    trendingAssets,
    fixedRateAssets,
    isAssetsLoading,
    isFixedRateLoading,
    hasAssetError,
    hasMissingAssetError,
    isRetryingAssets,
    catalogRows,
    tableStates,
    retryAssets,
    // The account
    activeAccount,
    currencyId: netWorthCurrencyId,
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
    // The hero
    shares,
    totalFiatValue,
    earnings24h,
    portfolioDeposits,
    claimableRewards,
    positionReadState: showAccountPositions
      ? portfolioData.positionReadState
      : undefined,
    rewardsReadOnly:
      !portfolioData.positionClaims &&
      portfolioData.principalRead === 'failed' &&
      !showAvailableInvestments,
    hasPositions,
    isPrincipalVerified,
    hasPrincipalError,
    hasUnavailableTotal,
    hasPricedPrincipal: desktopReads
      ? (hasPricedPrincipal && !hasHeroReadError) || canShowPartialNetWorth
      : hasPricedPrincipal,
    canShowPartialNetWorth,
    hasCurrentDesktopOwner,
    isValueUpdating,
    isEmptyPortfolio,
    arePositionsSettled,
    isBalanceLoading,
    canShowPortfolioValue,
    hasHeroReadError,
    isHeroReadFailed,
    // The holdings
    hideUnavailableHoldings,
    showsHoldings,
    phoneShowsHoldings,
  };
}

export type IEarnHomeModel = ReturnType<typeof useEarnHomeModel>;
