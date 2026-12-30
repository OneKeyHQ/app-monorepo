import { useCallback, useEffect, useMemo, useRef } from 'react';

import pLimit from 'p-limit';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IBorrowMarketItem,
  IBorrowReserveItem,
} from '@onekeyhq/shared/types/staking';

import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { isBorrowReservesPayloadUsable } from '../../../Borrow/hooks/useBorrowReserves';
import {
  MARKET_POLLING_INTERVAL,
  useEarnDesktopMarkets,
} from '../../components/desktopHome/useEarnDesktopHomeData';
import {
  isLeadLoanAlone,
  isLeadLoanMarket,
  isLeadLoanPick,
} from '../../utils/loanLeadMarket';

import {
  buildLoanRoutesForPicks,
  changeLoanPickNetwork,
  listLoanMarkets,
  listPickMarkets,
  scopeLoanPick,
} from './loanRouter.utils';

import type { ILoanMarket } from './loanRouter.utils';
import type { IEarnAssetPick } from '../EarnAssetSelect/earnAssetSelect.utils';

const REQUEST_CONCURRENCY = 4;
const LOADING_ROWS = 3;

const isLead = ({ market }: ILoanMarket) => isLeadLoanMarket(market);

/**
 * The markets the window lends in and, of them, the routes of its two picks.
 * Each of Morpho's pairs is a market here: a network's one answer lists them
 * all, which is what the selectors need, and the ones the picks take in are
 * read in full, as Aave's and Kamino's markets are.
 *
 * The network filter also folds the list of the pair with a leading market:
 * that market's network lists it alone, every network brings the others
 */
export function useLoanMarkets({
  collateral,
  borrow,
  networkId,
  isAutoLeadNetwork = false,
  stableSymbols,
  directoryRouteKey,
  openedRouteKey = directoryRouteKey,
  borrowReserveKey,
}: {
  collateral: IEarnAssetPick;
  borrow: IEarnAssetPick;
  /** The network filter's; none, every network */
  networkId?: string;
  /** Whether Base was selected automatically for the leading pair */
  isAutoLeadNetwork?: boolean;
  stableSymbols: Set<string>;
  directoryRouteKey?: string;
  /** The opened route while it remains the active pick */
  openedRouteKey?: string;
  borrowReserveKey?: string;
}) {
  const source = useEarnDesktopMarkets({
    isActive: true,
    useStrictDesktop: true,
  });
  const listed = useMemo(
    () => listLoanMarkets(source.markets),
    [source.markets],
  );
  // What lends the pair, on every network
  const offers = useMemo(
    () =>
      listPickMarkets({
        markets: listed,
        collateral: changeLoanPickNetwork(collateral),
        borrow: changeLoanPickNetwork(borrow),
        stableSymbols,
        directoryRouteKey,
      }),
    [borrow, collateral, directoryRouteKey, listed, stableSymbols],
  );

  const isLeadPick = isLeadLoanPick(collateral, borrow);
  const isLeadAlone = isLeadLoanAlone({
    collateral,
    borrow,
    networkId,
    openedKey: openedRouteKey,
  });
  const hasLead =
    offers.some(isLead) ||
    listed.some((item) => item.reservesUnavailable && isLead(item));
  const isFolded = isLeadAlone && (hasLead || !source.isLoaded);
  // A pair its leading market no longer lends is compared on every network,
  // as any other, unless the user explicitly filtered to that network
  const scopeNetworkId =
    isLeadAlone &&
    !isFolded &&
    (isAutoLeadNetwork ||
      !offers.some(({ market }) => market.networkId === networkId))
      ? undefined
      : networkId;
  const isInScope = useCallback(
    (item: ILoanMarket) =>
      isFolded
        ? isLead(item)
        : !scopeNetworkId || item.market.networkId === scopeNetworkId,
    [isFolded, scopeNetworkId],
  );

  const pairsToRead = offers.filter((item) => item.listing && isInScope(item));
  const pairsKey = pairsToRead
    .map(({ market }) => buildBorrowMarketKey(market))
    .join();
  // A failed read keeps the pair's last good reserves
  const lastGoodRef = useRef(new Map<string, IBorrowReserveItem>());
  const { result: pairReads, run: readPairs } = usePromiseResult(
    async () => {
      const limit = pLimit(REQUEST_CONCURRENCY);
      const reads = await Promise.all(
        pairsToRead.map(({ market }) =>
          limit(async () => {
            const key = buildBorrowMarketKey(market);
            const reserves = await backgroundApiProxy.serviceStaking
              .getBorrowReserves({
                provider: market.provider,
                networkId: market.networkId,
                marketAddress: market.marketAddress,
                ...(platformEnv.isDesktop ? { shareDisplayRead: true } : {}),
              })
              .catch(() => undefined);
            if (isBorrowReservesPayloadUsable(reserves)) {
              lastGoodRef.current.set(key, reserves);
              return [key, { reserves }] as const;
            }
            return [
              key,
              {
                reserves: lastGoodRef.current.get(key),
                reservesUnavailable: true as const,
              },
            ] as const;
          }),
        ),
      );
      return new Map<string, Omit<ILoanMarket, 'market' | 'listing'>>(reads);
    },
    // pairsKey stands in for the list, which is rebuilt on every poll
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pairsKey],
    // The picks change in a window over this one
    { checkIsFocused: false, pollingInterval: MARKET_POLLING_INTERVAL },
  );
  const markets = useMemo(
    () =>
      listed.map(
        (item): ILoanMarket =>
          item.listing
            ? { ...item, ...pairReads?.get(buildBorrowMarketKey(item.market)) }
            : item,
      ),
    [listed, pairReads],
  );
  const unreadCount = pairsToRead.filter(
    ({ market }) => !pairReads?.has(buildBorrowMarketKey(market)),
  ).length;

  const collateralScoped = useMemo(
    () => scopeLoanPick(collateral, scopeNetworkId),
    [collateral, scopeNetworkId],
  );
  const borrowScoped = useMemo(
    () => scopeLoanPick(borrow, scopeNetworkId),
    [borrow, scopeNetworkId],
  );
  const readRoutes = useMemo(
    () =>
      buildLoanRoutesForPicks({
        markets: markets.filter(isInScope),
        collateral: collateralScoped,
        borrow: borrowScoped,
        stableSymbols,
        directoryRouteKey,
        borrowReserveKey,
      }),
    [
      borrowReserveKey,
      borrowScoped,
      collateralScoped,
      directoryRouteKey,
      isInScope,
      markets,
      stableSymbols,
    ],
  );
  // The cards come in together: while a pair is read, only the ones already
  // up stay
  const shownKeysRef = useRef(new Set<string>());
  const routes = useMemo(
    () =>
      unreadCount
        ? readRoutes.filter((route) => shownKeysRef.current.has(route.key))
        : readRoutes,
    [readRoutes, unreadCount],
  );
  useEffect(() => {
    shownKeysRef.current = new Set(routes.map((route) => route.key));
  }, [routes]);
  const isLoaded = source.isLoaded && !(unreadCount && !routes.length);
  const loadingRows = isFolded ? 1 : LOADING_ROWS;

  const { isPublicMarketCurrent: isSourceCurrent } = source;
  const isPublicMarketCurrent = useCallback(
    (market: IBorrowMarketItem) => {
      const key = buildBorrowMarketKey(market);
      const pair = markets.find(
        (item) => item.listing && buildBorrowMarketKey(item.market) === key,
      );
      return pair?.listing
        ? Boolean(pair.reserves && !pair.reservesUnavailable) &&
            isSourceCurrent(pair.listing.entry)
        : isSourceCurrent(market);
    },
    [isSourceCurrent, markets],
  );
  const { retryFailedReserves: retrySource } = source;
  const retryFailedReserves = useCallback(async () => {
    await Promise.all([retrySource(), readPairs()]);
  }, [readPairs, retrySource]);

  const offerKeys = useMemo(
    () => new Set(offers.map(({ market }) => buildBorrowMarketKey(market))),
    [offers],
  );
  const otherCount = offers.filter((item) => !isLead(item)).length;
  return {
    ...source,
    markets,
    routes,
    isLoaded,
    isPublicMarketCurrent,
    retryFailedReserves,
    failedMarkets: useMemo(
      () =>
        markets
          .filter(
            (item) =>
              item.reservesUnavailable &&
              isInScope(item) &&
              (!item.listing ||
                offerKeys.has(buildBorrowMarketKey(item.market))),
          )
          .map((item) => item.market),
      [isInScope, markets, offerKeys],
    ),
    // The cards still on their way, or that stand in for the list
    comingCount:
      source.isLoaded || routes.length
        ? readRoutes.length + unreadCount - routes.length
        : loadingRows,
    scopeNetworkId,
    collateralScoped,
    borrowScoped,
    isFolded,
    // The pair's markets under "Show N more", or out over "Show less"
    foldCount:
      isLeadPick && hasLead && (isFolded || !scopeNetworkId) ? otherCount : 0,
  };
}
