import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

import useAppNavigation from '@onekeyhq/kit/src/hooks/useAppNavigation';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import { useCommittedEarnScopeGuard } from '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';

import { EarnNavigation } from '../../earnUtils';
import { useEarnSelectorRevision } from '../../hooks/useEarnSelectorRevision';
import { earnPortfolioAccountScope } from '../../utils/portfolioAccountScope';

import {
  buildHoldingShares,
  collectLendingOffers,
  deriveLendingSupply,
  getHoldRowTarget,
  sumHoldRows,
} from './earnDesktopHome.utils';
import { useEarnDesktopHoldRows } from './useEarnDesktopHoldRows';
import {
  useEarnDesktopAccountMarkets,
  useEarnDesktopMarkets,
  useEarnDesktopWalletHoldings,
} from './useEarnDesktopHomeData';

import type { IEarnDesktopHoldRow } from './earnDesktopHome.utils';
import type { IEarnDesktopHoldOwner } from './useEarnDesktopHoldRows';
import type { IUseEarnPortfolioReturn } from '../../hooks/useEarnPortfolio';

/**
 * What Earns on your holding is built from: the lending markets and the
 * account's supply in them, the wallet's balances on the networks Earn offers
 * on, and the rows themselves. The DeFi home and the page that lists every
 * row read the same
 */
export function useEarnDesktopHoldData({
  isActive,
  investments,
  trendingAssets,
  fixedRateAssets,
  isAssetsLoading,
}: {
  isActive: boolean;
  investments: IUseEarnPortfolioReturn['investments'];
  trendingAssets: IEarnAvailableAsset[];
  fixedRateAssets: IEarnAvailableAsset[];
  /** Until both Earn lists are in */
  isAssetsLoading: boolean;
}) {
  const {
    marketList,
    marketsKey,
    isListReady,
    markets,
    offerMarkets,
    retainedOfferMarkets,
    hasDisplaySnapshot,
    hasFailedReserves,
    isPublicMarketCurrent,
    isLoaded: isMarketsLoaded,
    listGeneration,
    isListGenerationCurrent,
    hasListError,
    retryList,
    retryFailedReserves,
  } = useEarnDesktopMarkets({ isActive, useStrictDesktop: true });
  // Asked from the market list itself, not after the public reserves
  const accountResult = useEarnDesktopAccountMarkets({
    markets: marketList,
    isListReady,
    isActive,
    listGeneration,
    isListGenerationCurrent,
  });
  const refreshAccount = accountResult.refresh;
  const refresh = useCallback(async () => {
    if (hasListError) await retryList();
    else await refreshAccount();
  }, [hasListError, refreshAccount, retryList]);
  const accountMarkets = useMemo(
    () => ({
      ...accountResult,
      hasError: hasListError || accountResult.hasError,
      refresh,
    }),
    [accountResult, hasListError, refresh],
  );
  // The networks Earn offers on, where the wallet's balances are fetched
  // fresh rather than read from the wallet home's cache alone
  const earnNetworkIds = useMemo(
    () =>
      Array.from(
        new Set([
          ...[...trendingAssets, ...fixedRateAssets].flatMap((asset) =>
            asset.protocols.map((protocol) => protocol.networkId),
          ),
          ...marketList.map((market) => market.networkId),
        ]),
      ).toSorted(),
    [fixedRateAssets, marketList, trendingAssets],
  );
  const wallet = useEarnDesktopWalletHoldings({
    isActive,
    refreshNetworkIds: earnNetworkIds,
  });
  const lending = useMemo(
    () => deriveLendingSupply({ entries: accountMarkets.entries, investments }),
    [accountMarkets.entries, investments],
  );
  const lendingOffers = useMemo(
    () =>
      collectLendingOffers({
        markets: offerMarkets,
        supplied: lending.supplied,
      }),
    [lending.supplied, offerMarkets],
  );
  const retainedLendingOffers = useMemo(
    () => collectLendingOffers({ markets: retainedOfferMarkets }),
    [retainedOfferMarkets],
  );
  const { isAligned: isAccountAligned } = useEarnSelectorRevision();
  const areWalletAssetsReady = wallet.isLoaded && !isAssetsLoading;
  const hold = useEarnDesktopHoldRows({
    networkGroups: wallet.networkGroups,
    accountNetworkIds: wallet.accountNetworkIds,
    trendingAssets,
    fixedRateAssets,
    lendingOffers,
    retainedLendingOffers,
    isActive,
    areWalletAssetsReady,
    isAccountAligned,
    isReady: areWalletAssetsReady && (isMarketsLoaded || hasDisplaySnapshot),
    hasReadError: wallet.hasError || hasListError,
    owner: wallet,
  });
  return {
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
    hold: {
      ...hold,
      summaryScope: JSON.stringify([
        hold.scopeKey,
        accountMarkets.accountScope,
        marketsKey,
      ]),
      isPublicMarketCurrent,
    },
  };
}

/** Only a complete, same-owner total can remain on screen while markets refresh. */
export function useReadyToEarnSummary({
  rows,
  scope,
  canDisplay,
  marketsPending,
}: {
  rows: IEarnDesktopHoldRow[];
  scope: string;
  canDisplay: boolean;
  marketsPending: boolean;
}) {
  const current = useMemo(
    () =>
      canDisplay && !marketsPending && rows.length
        ? { ...sumHoldRows(rows), shares: buildHoldingShares({ rows }) }
        : undefined,
    [canDisplay, marketsPending, rows],
  );
  const last = useRef<
    { scope: string; summary: NonNullable<typeof current> } | undefined
  >(undefined);
  useLayoutEffect(() => {
    if (current) {
      last.current = { scope, summary: current };
    } else if (
      !canDisplay ||
      !marketsPending ||
      last.current?.scope !== scope
    ) {
      last.current = undefined;
    }
  }, [current, canDisplay, marketsPending, scope]);
  return (
    current ??
    (platformEnv.isDesktop &&
    canDisplay &&
    marketsPending &&
    last.current?.scope === scope
      ? last.current.summary
      : undefined)
  );
}

/**
 * A held token opens the deposit modal on the token on all networks, with
 * every way to earn on it there, and the offer whose rate the row showed
 * chosen, on its network
 */
export function useEarnDesktopOpenHoldRow(
  owner: IEarnDesktopHoldOwner,
  hold: {
    rows: IEarnDesktopHoldRow[];
    isLoaded: boolean;
    isPublicMarketCurrent: ReturnType<
      typeof useEarnDesktopMarkets
    >['isPublicMarketCurrent'];
  },
) {
  const navigation = useAppNavigation();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const {
    version: selectorVersion,
    isAligned,
    isCurrent: isSelectorCurrent,
  } = useEarnSelectorRevision();
  const isDesktop = Boolean(platformEnv.isDesktop);
  const {
    isExternalOwner,
    ownerToken,
    ownerRevision,
    isOwnerCurrent,
    verifyOwnerCurrent,
  } = owner;
  const scope = useCommittedEarnScopeGuard(
    isDesktop
      ? JSON.stringify([
          earnPortfolioAccountScope({
            account: activeAccount.account,
            indexedAccountId:
              activeAccount.account?.indexedAccountId ||
              activeAccount.indexedAccount?.id,
          }),
          activeAccount.network?.id,
          selectorVersion,
          isExternalOwner,
          ownerToken,
          ownerRevision,
        ])
      : 'shared',
  );
  const sequenceRef = useRef(0);
  const holdRef = useRef(hold);
  useLayoutEffect(() => {
    holdRef.current = hold;
  }, [hold]);
  return useCallback(
    (row: IEarnDesktopHoldRow) => {
      const { networkId, offerKey } = getHoldRowTarget(row);
      const getCurrentRow = () => {
        if (!holdRef.current.isLoaded) return undefined;
        const latest = holdRef.current.rows.find(
          (item) => item.key === row.key,
        );
        if (
          !latest ||
          latest.offersUnavailable ||
          latest.asset.symbol !== row.asset.symbol
        )
          return undefined;
        const best = latest.offers[0];
        if (
          best?.kind === 'lending' &&
          !holdRef.current.isPublicMarketCurrent(best.offer.market)
        )
          return undefined;
        const target = getHoldRowTarget(latest);
        return target.networkId === networkId && target.offerKey === offerKey
          ? latest
          : undefined;
      };
      const open = (current: IEarnDesktopHoldRow) =>
        EarnNavigation.pushToEarnOffersDeposit(navigation, {
          symbol: current.asset.symbol,
          networkId,
          logoURI: current.asset.logoURI || current.token.logoURI,
          offerKey,
          wide: current.offers.length > 1,
          allNetworks: true,
        });
      if (!isDesktop) {
        open(row);
        return;
      }
      const isScopeCurrent = scope.capture();
      sequenceRef.current += 1;
      const sequence = sequenceRef.current;
      if (
        !isScopeCurrent() ||
        !isAligned ||
        !isSelectorCurrent() ||
        !getCurrentRow()
      )
        return;
      if (!isExternalOwner) {
        const latest = getCurrentRow();
        if (latest) open(latest);
        return;
      }
      if (!ownerToken || !isOwnerCurrent()) return;
      void (async () => {
        try {
          if (
            (await verifyOwnerCurrent()) &&
            isScopeCurrent() &&
            isSelectorCurrent() &&
            sequenceRef.current === sequence &&
            isOwnerCurrent()
          ) {
            const latest = getCurrentRow();
            if (latest) open(latest);
          }
        } catch {
          // A failed owner check cannot authorize navigation.
        }
      })();
    },
    [
      navigation,
      isDesktop,
      scope,
      isExternalOwner,
      ownerToken,
      isOwnerCurrent,
      verifyOwnerCurrent,
      isAligned,
      isSelectorCurrent,
    ],
  );
}
