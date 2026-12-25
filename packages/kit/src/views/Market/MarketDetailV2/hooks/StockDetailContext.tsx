import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PropsWithChildren } from 'react';

import { NavigationContext } from '@react-navigation/core';
import { isEqual } from 'lodash';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useLocaleVariant } from '@onekeyhq/kit/src/hooks/useLocaleVariant';
import { usePromiseResult } from '@onekeyhq/kit/src/hooks/usePromiseResult';
import {
  useSwapStockFundedNetworks,
  useSwapStockFundingAccount,
} from '@onekeyhq/kit/src/views/Swap/hooks/useSwapStockFundedNetworks';
import {
  getSwapStockFundingOwnerKey,
  getTradableStockVariantNetworkIds,
  peekStockFundedNetworkIds,
} from '@onekeyhq/kit/src/views/Swap/utils/swapStockFundedNetworks';
import { useSwapStockIssuerPreferencePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import {
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import {
  equalTokenNoCaseSensitive,
  normalizeTokenContractAddress,
} from '@onekeyhq/shared/src/utils/tokenUtils';
import type {
  IMarketStockDetailPreview,
  IMarketStockPublicDetail,
  IMarketStockTokenVariant,
} from '@onekeyhq/shared/types/marketV2';

import {
  findStockRouteTokenVariant,
  isStockTokenVariantTradable,
  resolveStockTokenVariantSelection,
} from '../utils/stockTokenVariant';

import { useStockPriceSourceState } from './stockPriceSourceState';

import type { IStockSimpleChartSelection } from '../components/StockSimpleChart/stockSimpleChartData';

export { isStockTokenVariantTradable } from '../utils/stockTokenVariant';

export type IStockChartSelectionRef = {
  current?: IStockSimpleChartSelection;
};

type ITabNavigationState = {
  type?: string;
  index?: number;
  key?: string;
  routes?: Array<{
    key?: string;
    state?: { key?: string };
  }>;
};

type ITabAwareNavigation = {
  getParent?: () => ITabAwareNavigation | undefined;
  getState?: () => ITabNavigationState | undefined;
  addListener?: (event: 'state', listener: () => void) => () => void;
};

function findTabNavigator(
  navigation: ITabAwareNavigation | undefined,
): { tabNavigation: ITabAwareNavigation; childStateKey?: string } | undefined {
  let child: ITabAwareNavigation | undefined = navigation;
  let parent = navigation?.getParent?.();
  while (parent) {
    if (parent.getState?.()?.type === 'tab') {
      return {
        tabNavigation: parent,
        childStateKey: child?.getState?.()?.key,
      };
    }
    child = parent;
    parent = parent.getParent?.();
  }
  return undefined;
}

function getActiveTabKey(state: ITabNavigationState | undefined) {
  if (typeof state?.index !== 'number') {
    return undefined;
  }
  return state.routes?.[state.index]?.key;
}

type IStockDetailEntry = {
  stockId?: string;
  enteredAt: number;
  chartSelectionRef: IStockChartSelectionRef;
};

function createStockDetailEntry(stockId?: string): IStockDetailEntry {
  return {
    stockId,
    enteredAt: Date.now(),
    chartSelectionRef: {},
  };
}

type IStockDetailContextValue = {
  stockId?: string;
  priceSource: ReturnType<typeof useStockPriceSourceState>;
  isStockRoute: boolean;
  stockPreview?: IMarketStockDetailPreview;
  stockDetail?: IMarketStockPublicDetail | null;
  stockEnteredAt?: number;
  stockChartSelectionRef?: IStockChartSelectionRef;
  stockQuoteFetchedAt?: number;
  isStockDetailReady: boolean;
  isStockDetailLoading: boolean;
  isStockDetailError: boolean;
  isStockDetailStatusError: boolean;
  retryStockDetail: () => Promise<void>;
  tokenVariants: IMarketStockTokenVariant[];
  isTokenVariantsLoading: boolean;
  isTokenVariantPending: boolean;
  isTokenVariantsError: boolean;
  // True once this mount fetched the current stock's list from the network;
  // a cached snapshot alone can be stale about which variants still trade.
  isTokenVariantsFresh: boolean;
  defaultTokenId?: string;
  retryTokenVariants: () => Promise<void>;
  selectedTokenId?: string;
  selectedTokenVariant?: IMarketStockTokenVariant;
  setSelectedTokenId: (tokenId: string) => void;
  // Network the detail page's account portfolio is fetched for. Consumers need
  // it to tell whether a portfolio entry can legitimately belong to a given
  // variant because `IMarketAccountPortfolioItem` carries no `networkId`.
  portfolioNetworkId?: string;
};

const StockDetailContext = createContext<IStockDetailContextValue>({
  priceSource: {
    priceMode: 'token',
    sharePriceAvailable: false,
    isPriceSourceReady: true,
    handlePriceModeChange: () => undefined,
  },
  isStockRoute: false,
  isStockDetailReady: false,
  isStockDetailLoading: false,
  isStockDetailError: false,
  isStockDetailStatusError: false,
  retryStockDetail: async () => undefined,
  tokenVariants: [],
  isTokenVariantsLoading: false,
  isTokenVariantPending: false,
  isTokenVariantsError: false,
  isTokenVariantsFresh: false,
  retryTokenVariants: async () => undefined,
  setSelectedTokenId: () => undefined,
});

// The detail endpoint carries the quote the header renders, so it has to keep
// refreshing while the page stays open. 15s: a stock quote does not need the
// 6s cadence the on-chain token detail polls at.
const STOCK_DETAIL_POLLING_INTERVAL = 15 * 1000;
// Four polling ticks tolerate transient failures without trusting an old session.
const STOCK_DETAIL_STATUS_TTL_MS = 60 * 1000;
const stockDetailSessionId = generateUUID();

export type IStockDetailRequestResult = {
  stockId?: string;
  data?: IMarketStockPublicDetail | null;
  failed?: boolean;
  requestFailed?: boolean;
  // SWR re-stamps fallback writes, so freshness belongs to the real response.
  fetchedAt?: number;
  requestStartedAt?: number;
  fetchedInSession?: string;
};

function isStockDetailStatusFresh(
  result?: IStockDetailRequestResult,
  now = Date.now(),
) {
  const age = now - (result?.fetchedAt ?? 0);
  return Boolean(
    result?.data &&
    !result.failed &&
    result.fetchedInSession === stockDetailSessionId &&
    result.fetchedAt !== undefined &&
    age >= 0 &&
    age < STOCK_DETAIL_STATUS_TTL_MS,
  );
}

export type IStockTokenVariantsRequestResult = {
  stockId?: string;
  items: IMarketStockTokenVariant[];
  defaultTokenId?: string;
  failed?: boolean;
};

// The variant list backs the token selector and the tradable-variant checks,
// so it keeps the 6s cadence the rest of the detail page polls at.
const STOCK_TOKEN_VARIANTS_POLLING_INTERVAL = 6000;

export function StockDetailProvider({
  stockId,
  initialStockPreview,
  initialNetworkId,
  initialTokenAddress,
  preserveInitialToken = false,
  children,
}: PropsWithChildren<{
  stockId?: string;
  initialStockPreview?: IMarketStockDetailPreview;
  initialNetworkId?: string;
  initialTokenAddress?: string;
  // Trading pages must keep showing the actual selected token even when paused.
  preserveInitialToken?: boolean;
}>) {
  const normalizedStockId = stockId?.trim().toUpperCase() || undefined;
  const navigation = useContext(NavigationContext) as
    | ITabAwareNavigation
    | undefined;
  // Quote loading can start before the price source is ready to mount the chart.
  const [storedStockEntry, setStockEntry] = useState<IStockDetailEntry>(() =>
    createStockDetailEntry(normalizedStockId),
  );
  const stockEntry =
    storedStockEntry.stockId === normalizedStockId
      ? storedStockEntry
      : createStockDetailEntry(normalizedStockId);
  if (stockEntry !== storedStockEntry) {
    setStockEntry(stockEntry);
  }
  // Tab switches retain the Market stack without unmounting this provider, so
  // returning from another tab starts a fresh chart entry while modals and
  // in-page Simple <-> Pro switches keep the current one.
  useEffect(() => {
    if (!normalizedStockId) {
      return;
    }
    const tabMatch = findTabNavigator(navigation);
    const tabNavigation = tabMatch?.tabNavigation;
    if (!tabNavigation?.addListener || !tabNavigation.getState) {
      return;
    }
    const initialState = tabNavigation.getState();
    const ownerTabKey =
      (tabMatch?.childStateKey
        ? initialState?.routes?.find(
            (route) => route.state?.key === tabMatch.childStateKey,
          )?.key
        : undefined) ?? getActiveTabKey(initialState);
    if (!ownerTabKey) {
      return;
    }
    let leftOwnerTab = getActiveTabKey(initialState) !== ownerTabKey;
    return tabNavigation.addListener('state', () => {
      const activeTabKey = getActiveTabKey(tabNavigation.getState?.());
      if (!activeTabKey) {
        return;
      }
      if (activeTabKey !== ownerTabKey) {
        leftOwnerTab = true;
        return;
      }
      if (leftOwnerTab) {
        leftOwnerTab = false;
        setStockEntry(createStockDetailEntry(normalizedStockId));
      }
    });
  }, [navigation, normalizedStockId]);
  const stockPreview =
    initialStockPreview?.stockId.trim().toUpperCase() === normalizedStockId
      ? initialStockPreview
      : undefined;
  // Stock copy (about, trading-hour reasons) is localized.
  const locale = useLocaleVariant().toLowerCase();
  const [{ issuer: preferredIssuer }] =
    useSwapStockIssuerPreferencePersistAtom();
  const fundingAccount = useSwapStockFundingAccount();
  const stockDetailSwrKey = normalizedStockId
    ? swrKeys.marketStockDetail({ stockId: normalizedStockId, locale })
    : undefined;
  const tokenVariantsSwrKey = normalizedStockId
    ? swrKeys.marketStockTokenVariants({ stockId: normalizedStockId, locale })
    : undefined;
  const tokenRouteKey = JSON.stringify([
    normalizedStockId,
    initialNetworkId,
    initialNetworkId
      ? normalizeTokenContractAddress({
          networkId: initialNetworkId,
          contractAddress: initialTokenAddress,
        })
      : initialTokenAddress,
  ]);
  // Pick the variant from cached variants during the first render, so a
  // revisit knows its token identity before any request settles.
  const [initialSelectedTokenId] = useState(() => {
    if (!tokenVariantsSwrKey) return undefined;
    const cached =
      swrCacheUtils.get<IStockTokenVariantsRequestResult>(tokenVariantsSwrKey);
    if (!cached || cached.failed || cached.stockId !== normalizedStockId) {
      return undefined;
    }
    // A trading page shows the token it was given, and a route's own token
    // needs no balances. Any other first pick waits for them (the effect
    // below) rather than render a variant the balance rule may replace.
    const fundedNetworkIds = preserveInitialToken
      ? undefined
      : peekStockFundedNetworkIds({
          account: fundingAccount,
          networkIds: getTradableStockVariantNetworkIds(cached.items),
        });
    if (
      !preserveInitialToken &&
      !fundedNetworkIds &&
      !findStockRouteTokenVariant({
        variants: cached.items,
        routeNetworkId: initialNetworkId,
        routeTokenAddress: initialTokenAddress,
      })
    ) {
      return undefined;
    }
    return resolveStockTokenVariantSelection({
      variants: cached.items,
      defaultTokenId: cached.defaultTokenId,
      routeNetworkId: initialNetworkId,
      routeTokenAddress: initialTokenAddress,
      preferredIssuer,
      fundedNetworkIds,
    })?.tokenId;
  });
  const [selectedTokenId, setSelectedTokenId] = useState<string | undefined>(
    initialSelectedTokenId,
  );
  // A cached list is enough to pick a token to render, but not enough to call
  // the route handled: the snapshot can predate the route's variant, and
  // marking it applied here made the effect below skip the fetched list that
  // finally contained it.
  const appliedTokenRouteRef = useRef<string | undefined>(undefined);
  // Set only where a variant list actually came back from the network, which
  // is the one thing that may retire the route.
  const fetchedTokenVariantsStockIdRef = useRef<string | undefined>(undefined);
  // Keep the last successful detail per stock so a superseded response cannot
  // replace the fallback used by the currently selected stock. Seeded from the
  // same cache usePromiseResult replays, so a first fetch that fails on a
  // revisit falls back to what the page is already showing instead of
  // replacing it with an error.
  const [successfulStockDetails] = useState(() => {
    const seeded = new Map<string, IStockDetailRequestResult>();
    const cached = stockDetailSwrKey
      ? swrCacheUtils.get<IStockDetailRequestResult>(stockDetailSwrKey)
      : undefined;
    if (
      normalizedStockId &&
      stockDetailSwrKey &&
      cached &&
      !cached.failed &&
      cached.data &&
      cached.stockId === normalizedStockId
    ) {
      seeded.set(stockDetailSwrKey, cached);
    }
    return seeded;
  });
  // Same idea for the variant list, kept per stock because a failed fetch here
  // must not drop the token the user already selected.
  const [successfulTokenVariants] = useState(() => {
    const seeded = new Map<string, IStockTokenVariantsRequestResult>();
    const cached = tokenVariantsSwrKey
      ? swrCacheUtils.get<IStockTokenVariantsRequestResult>(tokenVariantsSwrKey)
      : undefined;
    if (
      normalizedStockId &&
      tokenVariantsSwrKey &&
      cached &&
      !cached.failed &&
      cached.stockId === normalizedStockId
    ) {
      seeded.set(tokenVariantsSwrKey, cached);
    }
    return seeded;
  });
  const stockDetailRequestNonceRef = useRef(0);
  const tokenVariantsRequestNonceRef = useRef(0);
  const lastTokenVariantsFailedRef = useRef(false);
  const [isTokenVariantsLoading, setIsTokenVariantsLoading] = useState(false);
  const handleTokenVariantsLoadingChange = useCallback(
    (loading: boolean) => {
      if (!loading) {
        setIsTokenVariantsLoading(false);
        return;
      }
      const hasFreshLoadedVariants =
        Boolean(tokenVariantsSwrKey) &&
        successfulTokenVariants.has(tokenVariantsSwrKey!) &&
        fetchedTokenVariantsStockIdRef.current === normalizedStockId &&
        !lastTokenVariantsFailedRef.current;
      if (!hasFreshLoadedVariants) {
        setIsTokenVariantsLoading(true);
      }
    },
    [normalizedStockId, successfulTokenVariants, tokenVariantsSwrKey],
  );

  const {
    result: stockDetailResult,
    isLoading: isStockDetailLoading,
    run: retryStockDetail,
  } = usePromiseResult<IStockDetailRequestResult>(
    async () => {
      if (!normalizedStockId || !stockDetailSwrKey) return {};
      stockDetailRequestNonceRef.current += 1;
      const requestNonce = stockDetailRequestNonceRef.current;
      const requestStartedAt = Date.now();
      try {
        const data =
          await backgroundApiProxy.serviceMarketV2.fetchMarketStockDetail({
            stockId: normalizedStockId,
          });
        if (data === null) {
          return { stockId: normalizedStockId, failed: true };
        }
        const previous = successfulStockDetails.get(stockDetailSwrKey);
        const stableData =
          previous?.stockId === normalizedStockId &&
          previous.data &&
          isEqual(previous.data, data)
            ? previous.data
            : data;
        const result: IStockDetailRequestResult = {
          stockId: normalizedStockId,
          data: stableData,
          fetchedAt: Date.now(),
          requestStartedAt,
          fetchedInSession: stockDetailSessionId,
        };
        // Retry can finish before an older request; only its result owns fallback.
        if (requestNonce === stockDetailRequestNonceRef.current) {
          successfulStockDetails.set(stockDetailSwrKey, result);
        }
        return result;
      } catch (_error) {
        // Preserve display data, but a fallback must not refresh its successful
        // timestamp or grant status readiness to a cold or expired snapshot.
        const cached =
          swrCacheUtils.get<IStockDetailRequestResult>(stockDetailSwrKey);
        const lastStockDetail =
          successfulStockDetails.get(stockDetailSwrKey) ??
          (cached?.stockId === normalizedStockId && !cached.failed
            ? cached
            : undefined);
        if (lastStockDetail) {
          return { ...lastStockDetail, requestFailed: true };
        }
        return { stockId: normalizedStockId, failed: true };
      }
    },
    // The map is useState-stable, so naming it here never re-runs the request.
    [normalizedStockId, stockDetailSwrKey, successfulStockDetails],
    {
      watchLoading: true,
      // `checkIsFocused` stays at the repo default (true). It is what gates the
      // polling loop: usePromiseResult parks the pending tick on its deferred
      // promise while the route is blurred and releases it the moment focus
      // returns. Setting it to false disables that whole effect, which is what
      // kept this 15s quote refresh running for every stock detail page still
      // sitting in the navigation stack.
      //
      // `revalidateOnFocus` is deliberately omitted. With `pollingInterval` set
      // the parked tick already re-fetches immediately on refocus, while the
      // focus-triggered run reuses the current polling nonce — so each
      // blur/focus cycle would leave one more polling chain alive.
      pollingInterval: normalizedStockId
        ? STOCK_DETAIL_POLLING_INTERVAL
        : undefined,
      runImmediatelyOnPollingIntervalChange: true,
      revalidateOnReconnect: true,
      swrKey: stockDetailSwrKey,
      swrShouldPersist: (r) => !r.failed && !r.requestFailed && Boolean(r.data),
    },
  );

  const { result: tokenVariantResult, run: retryTokenVariants } =
    usePromiseResult<IStockTokenVariantsRequestResult>(
      async () => {
        tokenVariantsRequestNonceRef.current += 1;
        const requestNonce = tokenVariantsRequestNonceRef.current;
        if (!normalizedStockId || !tokenVariantsSwrKey) return { items: [] };
        try {
          const response =
            await backgroundApiProxy.serviceMarketV2.fetchMarketStockTokenVariants(
              { stockId: normalizedStockId },
            );
          const previous = successfulTokenVariants.get(tokenVariantsSwrKey);
          const wasFetchedForStock =
            fetchedTokenVariantsStockIdRef.current === normalizedStockId;
          const isUnchanged =
            wasFetchedForStock &&
            previous !== undefined &&
            previous.stockId === normalizedStockId &&
            previous.defaultTokenId === response.defaultTokenId &&
            isEqual(previous.items, response.items);
          const result = isUnchanged
            ? previous
            : {
                stockId: normalizedStockId,
                items: response.items,
                defaultTokenId: response.defaultTokenId,
              };
          // A newer retry or reconnect can finish before an older poll; only
          // the latest request owns failure/cache/freshness ref updates.
          if (requestNonce === tokenVariantsRequestNonceRef.current) {
            lastTokenVariantsFailedRef.current = false;
            if (!isUnchanged) {
              successfulTokenVariants.set(tokenVariantsSwrKey, result);
            }
            fetchedTokenVariantsStockIdRef.current = normalizedStockId;
          }
          return result;
        } catch (_error) {
          if (requestNonce === tokenVariantsRequestNonceRef.current) {
            lastTokenVariantsFailedRef.current = true;
          }
          const cached = tokenVariantsSwrKey
            ? swrCacheUtils.get<IStockTokenVariantsRequestResult>(
                tokenVariantsSwrKey,
              )
            : undefined;
          const cachedResult =
            successfulTokenVariants.get(tokenVariantsSwrKey) ??
            (cached?.stockId === normalizedStockId && !cached.failed
              ? cached
              : undefined);
          return {
            stockId: normalizedStockId,
            items: cachedResult?.items ?? [],
            defaultTokenId: cachedResult?.defaultTokenId,
            failed: true,
          };
        }
      },
      [normalizedStockId, successfulTokenVariants, tokenVariantsSwrKey],
      {
        onIsLoadingChange: handleTokenVariantsLoadingChange,
        // Same focus contract as the detail request above, and `revalidateOnFocus`
        // is left off for the same reason: it would stack an extra polling chain
        // on top of the one the focus gate already resumes.
        pollingInterval: normalizedStockId
          ? STOCK_TOKEN_VARIANTS_POLLING_INTERVAL
          : undefined,
        runImmediatelyOnPollingIntervalChange: true,
        revalidateOnReconnect: true,
        swrKey: tokenVariantsSwrKey,
        swrShouldPersist: (r) => !r.failed,
      },
    );

  const currentStockDetail =
    stockDetailResult?.stockId === normalizedStockId
      ? stockDetailResult?.data
      : undefined;
  const [statusNow, setStatusNow] = useState(() => Date.now());
  const stockDetailStatusNow = Math.max(statusNow, Date.now());
  const isStockDetailReady = Boolean(
    normalizedStockId &&
    stockDetailResult?.stockId === normalizedStockId &&
    isStockDetailStatusFresh(stockDetailResult, stockDetailStatusNow),
  );
  const statusFetchedAt = stockDetailResult?.fetchedAt;
  useEffect(() => {
    if (!isStockDetailReady || statusFetchedAt === undefined) return;
    // Expire status even when the next request hangs instead of settling a poll.
    const timer = setTimeout(
      () => setStatusNow(Date.now()),
      Math.max(0, statusFetchedAt + STOCK_DETAIL_STATUS_TTL_MS - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [isStockDetailReady, statusFetchedAt, stockDetailSwrKey]);
  const isStockDetailStatusExpired = Boolean(
    stockDetailResult?.fetchedInSession === stockDetailSessionId &&
    statusFetchedAt !== undefined &&
    stockDetailStatusNow - statusFetchedAt >= STOCK_DETAIL_STATUS_TTL_MS,
  );
  const isStockDetailStatusError = Boolean(
    normalizedStockId &&
    stockDetailResult?.stockId === normalizedStockId &&
    !isStockDetailReady &&
    (stockDetailResult.failed ||
      stockDetailResult.requestFailed ||
      isStockDetailStatusExpired),
  );
  const hasCurrentTokenVariants =
    tokenVariantResult?.stockId === normalizedStockId;
  const tokenVariants = useMemo(
    () => (hasCurrentTokenVariants ? (tokenVariantResult?.items ?? []) : []),
    [hasCurrentTokenVariants, tokenVariantResult?.items],
  );
  // Where the account can already pay shapes the default variant only. A
  // trading page never picks a default here, so it does not ask.
  const { fundedNetworkIds, isSettled: isFundedNetworksSettled } =
    useSwapStockFundedNetworks({
      networkIds: getTradableStockVariantNetworkIds(tokenVariants),
      enabled: !preserveInitialToken && Boolean(normalizedStockId),
    });
  // The balances the default for a route was first decided with. Later
  // re-resolutions against a fetched list reuse them, so balances that arrive
  // late never move a variant the page already showed.
  const fundedDecisionRef = useRef<
    { routeKey: string; fundedNetworkIds?: ReadonlySet<string> } | undefined
  >(undefined);
  // The account a default was last picked for. Another account pays from
  // other networks, so its default is picked again; a token the route names
  // is no default and stays. Not the account key: its derive type follows the
  // selected network, and a network change is not another account.
  const fundingAccountKey = getSwapStockFundingOwnerKey(fundingAccount);
  const decidedAccountKeyRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (preserveInitialToken) return;
    if (!normalizedStockId) {
      appliedTokenRouteRef.current = undefined;
      setSelectedTokenId(undefined);
      return;
    }
    if (!hasCurrentTokenVariants) return;
    const hasCurrentToken = tokenVariants.some(
      (item) => item.tokenId === selectedTokenId,
    );
    // A failed refresh still carries the last good list. That list may fill
    // in a first pick that was waiting for balances, and moves nothing shown.
    if (
      tokenVariantResult?.failed &&
      (hasCurrentToken || !tokenVariants.length)
    ) {
      return;
    }

    // Apply explicit navigation once; polling must preserve manual selection.
    const routeChanged = appliedTokenRouteRef.current !== tokenRouteKey;
    const routeToken = findStockRouteTokenVariant({
      variants: tokenVariants,
      routeNetworkId: initialNetworkId,
      routeTokenAddress: initialTokenAddress,
    });
    const accountChanged =
      !routeToken &&
      decidedAccountKeyRef.current !== undefined &&
      decidedAccountKeyRef.current !== fundingAccountKey;
    if (!routeChanged && !accountChanged && hasCurrentToken) return;

    // A default needs to know where the account can pay. Until that answer or
    // the end of its wait, keep what is shown (the pending state, when nothing
    // is) instead of picking a variant that is about to change.
    if (!routeToken && !isFundedNetworksSettled) return;
    if (
      accountChanged ||
      fundedDecisionRef.current?.routeKey !== tokenRouteKey
    ) {
      fundedDecisionRef.current = { routeKey: tokenRouteKey, fundedNetworkIds };
    }
    decidedAccountKeyRef.current = fundingAccountKey;

    // Resolving against a cached list only picks something to render. Until a
    // fetched list has been resolved against, the route stays outstanding so a
    // later list carrying its variant is still applied.
    if (fetchedTokenVariantsStockIdRef.current === normalizedStockId) {
      appliedTokenRouteRef.current = tokenRouteKey;
    }
    setSelectedTokenId(
      resolveStockTokenVariantSelection({
        variants: tokenVariants,
        defaultTokenId: tokenVariantResult?.defaultTokenId,
        routeNetworkId: initialNetworkId,
        routeTokenAddress: initialTokenAddress,
        preferredIssuer,
        fundedNetworkIds: fundedDecisionRef.current.fundedNetworkIds,
      })?.tokenId,
    );
  }, [
    fundedNetworkIds,
    fundingAccountKey,
    hasCurrentTokenVariants,
    initialNetworkId,
    initialTokenAddress,
    isFundedNetworksSettled,
    preferredIssuer,
    preserveInitialToken,
    normalizedStockId,
    selectedTokenId,
    tokenVariantResult?.defaultTokenId,
    tokenVariantResult?.failed,
    tokenVariants,
    tokenRouteKey,
  ]);

  const selectedTokenVariant = useMemo(
    () =>
      tokenVariants.find((item) =>
        preserveInitialToken
          ? equalTokenNoCaseSensitive({
              token1: item,
              token2: {
                networkId: initialNetworkId,
                contractAddress: initialTokenAddress,
              },
            })
          : item.tokenId === selectedTokenId,
      ),
    [
      initialNetworkId,
      initialTokenAddress,
      preserveInitialToken,
      selectedTokenId,
      tokenVariants,
    ],
  );
  const isPreservedTokenResolutionPending = Boolean(
    preserveInitialToken &&
    initialNetworkId &&
    initialTokenAddress &&
    !tokenVariantResult?.failed &&
    tokenVariants.some(isStockTokenVariantTradable) &&
    !selectedTokenVariant &&
    fetchedTokenVariantsStockIdRef.current !== normalizedStockId,
  );
  const handleSetSelectedTokenId = useCallback(
    (tokenId: string) => {
      const token = tokenVariants.find((item) => item.tokenId === tokenId);
      if (token && isStockTokenVariantTradable(token)) {
        // A hand pick is final for this route and account: neither a later
        // variant list nor balances that arrive afterwards may replace it.
        appliedTokenRouteRef.current = tokenRouteKey;
        decidedAccountKeyRef.current = fundingAccountKey;
        setSelectedTokenId(tokenId);
      }
    },
    [fundingAccountKey, tokenRouteKey, tokenVariants],
  );

  const isStockDetailError = Boolean(
    normalizedStockId &&
    stockDetailResult?.stockId === normalizedStockId &&
    stockDetailResult.failed,
  );
  const stockQuoteFetchedAt = isStockDetailReady
    ? stockDetailResult?.requestStartedAt
    : undefined;

  const priceSource = useStockPriceSourceState({
    stockId: normalizedStockId,
    stockDetail: currentStockDetail,
    isStockDetailError,
    // A cached quote can be ready to show yet predate an open or close, so only
    // a request made during this visit settles the default.
    isMarketStatusFresh:
      stockQuoteFetchedAt !== undefined &&
      stockQuoteFetchedAt >= stockEntry.enteredAt,
  });

  const value = useMemo<IStockDetailContextValue>(
    () => ({
      stockId: normalizedStockId,
      priceSource,
      isStockRoute: Boolean(normalizedStockId),
      stockPreview,
      stockDetail: currentStockDetail,
      stockEnteredAt: stockEntry.enteredAt,
      stockChartSelectionRef: normalizedStockId
        ? stockEntry.chartSelectionRef
        : undefined,
      stockQuoteFetchedAt,
      isStockDetailReady,
      isStockDetailLoading: Boolean(normalizedStockId && isStockDetailLoading),
      isStockDetailError,
      isStockDetailStatusError,
      retryStockDetail,
      tokenVariants,
      isTokenVariantPending: Boolean(
        normalizedStockId &&
        (!hasCurrentTokenVariants ||
          (!preserveInitialToken &&
            !tokenVariantResult?.failed &&
            tokenVariants.some(isStockTokenVariantTradable) &&
            !selectedTokenVariant) ||
          isPreservedTokenResolutionPending),
      ),
      isTokenVariantsLoading: Boolean(
        normalizedStockId && isTokenVariantsLoading,
      ),
      isTokenVariantsError: Boolean(
        normalizedStockId &&
        tokenVariantResult?.stockId === normalizedStockId &&
        tokenVariantResult.failed,
      ),
      isTokenVariantsFresh: Boolean(
        normalizedStockId &&
        hasCurrentTokenVariants &&
        !tokenVariantResult?.failed &&
        fetchedTokenVariantsStockIdRef.current === normalizedStockId,
      ),
      defaultTokenId: tokenVariantResult?.defaultTokenId,
      retryTokenVariants,
      selectedTokenId: preserveInitialToken
        ? selectedTokenVariant?.tokenId
        : selectedTokenId,
      selectedTokenVariant,
      setSelectedTokenId: handleSetSelectedTokenId,
      portfolioNetworkId: selectedTokenVariant?.networkId ?? initialNetworkId,
    }),
    [
      hasCurrentTokenVariants,
      initialNetworkId,
      isStockDetailLoading,
      isStockDetailError,
      priceSource,
      isStockDetailReady,
      isStockDetailStatusError,
      isTokenVariantsLoading,
      isPreservedTokenResolutionPending,
      handleSetSelectedTokenId,
      normalizedStockId,
      preserveInitialToken,
      retryStockDetail,
      retryTokenVariants,
      selectedTokenId,
      selectedTokenVariant,
      stockEntry.chartSelectionRef,
      stockEntry.enteredAt,
      stockPreview,
      stockQuoteFetchedAt,
      tokenVariantResult?.defaultTokenId,
      tokenVariantResult?.failed,
      tokenVariantResult?.stockId,
      currentStockDetail,
      tokenVariants,
    ],
  );

  return (
    <StockDetailContext.Provider value={value}>
      {children}
    </StockDetailContext.Provider>
  );
}

export function useStockDetail() {
  return useContext(StockDetailContext);
}
