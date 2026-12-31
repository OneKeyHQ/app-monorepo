import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { useStore } from 'jotai';
import { debounce, isEqual } from 'lodash';

import {
  usePerpsTokenSearchAliasesAtom,
  usePerpsTokenSelectorUniverseAtom,
  useSimpleMarketAssetCtxs,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { usePerpsTradingUiMode } from '@onekeyhq/kit/src/views/Perp/hooks/usePerpsTradingUiMode';
import {
  type ISpotAssetCtxsMap,
  spotAssetCtxsMapAtom,
  usePerpTokenSelectorConfigPersistAtom,
  usePerpsActiveAccountAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { findTokensByAlias } from '@onekeyhq/shared/src/utils/perpsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { DEFAULT_PERP_TOKEN_ACTIVE_TAB } from '@onekeyhq/shared/types/hyperliquid/perp.constants';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';

import type { ITokenSelectorListItem } from '../components/TokenSelector/PerpTokenSelector';

export interface ITokenItem {
  coin: string;
  symbol: string;
  name?: string;
  lastPrice?: string;
  change24h?: string;
}

export interface IPerpTokenSelectorReturn {
  tokens: Array<
    ITokenItem & {
      displayPrice: string;
      displayChange: string;
      displayVolume: string;
      changeColor: 'green' | 'red' | 'gray';
      isPopular: boolean;
    }
  >;
  currentToken: string;
  searchQuery: string;
  filteredTokens: ITokenItem[];
  popularTokens: ITokenItem[];
  setSearchQuery: (query: string) => void;
  selectToken: (symbol: string) => Promise<void>;
  clearSearch: () => void;
  isLoading: boolean;
}

let lastRefreshTradingMetaTime = 0;

// The bg returns a fresh copy on every read. Keeping the old reference when the
// content is unchanged stops each selector open from re-sorting the whole list.
export function keepPerpTokenSelectorValueIfEqual<T>(prev: T, next: T): T {
  return isEqual(prev, next) ? prev : next;
}

function normalizeSearchQuery(query: string) {
  return query.trim().slice(0, 64);
}

export function usePerpTokenSelector() {
  const tradingUiMode = usePerpsTradingUiMode();
  const [activePerpsAccount] = usePerpsActiveAccountAtom();
  const [searchQuery, setSearchQueryInternal] = useState('');
  const [universe, setUniverse] = usePerpsTokenSelectorUniverseAtom();
  const [aliases, setAliases] = usePerpsTokenSearchAliasesAtom();
  const [selectorConfig] = usePerpTokenSelectorConfigPersistAtom();

  const assetsByDex = useMemo(() => {
    const query = searchQuery.toLowerCase();
    const aliasMatches = new Set(
      query ? findTokensByAlias(query, aliases) : [],
    );
    return universe.map((assets) =>
      assets.filter(
        (asset) =>
          !asset.isDelisted &&
          (!query ||
            asset.name.toLowerCase().includes(query) ||
            aliasMatches.has(asset.name)),
      ),
    );
  }, [aliases, searchQuery, universe]);

  const refreshAllAssets = useCallback(async () => {
    const [{ universesByDex }, tokenSearchAliases] = await Promise.all([
      backgroundApiProxy.serviceHyperliquid.getTradingUniverse(),
      backgroundApiProxy.serviceHyperliquid.getTokenSearchAliases(),
    ]);
    const nextUniverse = universesByDex ?? [];
    setUniverse((prev) =>
      keepPerpTokenSelectorValueIfEqual(prev, nextUniverse),
    );
    if (tokenSearchAliases !== undefined) {
      setAliases((prev) =>
        keepPerpTokenSelectorValueIfEqual(prev, tokenSearchAliases),
      );
    }
  }, [setAliases, setUniverse]);

  useEffect(() => {
    void refreshAllAssets();
    const now = Date.now();
    if (
      now - lastRefreshTradingMetaTime >
      timerUtils.getTimeDurationMs({
        minute: 5,
      })
    ) {
      lastRefreshTradingMetaTime = now;
      // The refreshAllAssets() above serves the persisted universe, which is one
      // dex short right after a release registers a new sub-DEX.
      void backgroundApiProxy.serviceHyperliquid
        .refreshTradingMeta()
        .then(() => refreshAllAssets())
        .catch((error) => {
          // The throttle is claimed before the request, so a transient failure
          // would pin the stale dex set for the full window.
          lastRefreshTradingMetaTime = 0;
          defaultLogger.perp.hyperliquid.coldStartInitializationError({
            type: 'refresh_trading_meta',
            error,
          });
        });
    }
  }, [refreshAllAssets]);

  const clearSearch = useCallback(() => {
    setSearchQueryInternal('');
  }, []);

  const setSearchQuery = useCallback((query: string) => {
    setSearchQueryInternal(normalizeSearchQuery(query));
  }, []);

  const lastLoggedRef = useRef<{
    query: string;
    activeTab: string;
    sortField: string;
    sortDirection: string;
  } | null>(null);

  const logSearchEvent = useMemo(
    () =>
      debounce(
        (params: {
          query: string;
          activeTab: string;
          sortField: string;
          sortDirection: string;
          resultCount: number;
        }) => {
          const queryLength = params.query.length;
          if (queryLength < 1 || queryLength > 10) {
            return;
          }

          lastLoggedRef.current = {
            query: params.query,
            activeTab: params.activeTab,
            sortField: params.sortField,
            sortDirection: params.sortDirection,
          };

          defaultLogger.perp.tokenSelector.perpTokenSelectorSearch({
            tradingUiMode,
            resultCount: params.resultCount,
            activeTab: params.activeTab,
            sortField: params.sortField,
            sortDirection: params.sortDirection,
            walletType: activePerpsAccount.walletType ?? 'unknown',
          });
        },
        500,
      ),
    [tradingUiMode, activePerpsAccount.walletType],
  );

  useEffect(() => {
    const activeTab =
      selectorConfig?.activeTab ?? DEFAULT_PERP_TOKEN_ACTIVE_TAB;
    const sortField = selectorConfig?.field ?? '';
    const sortDirection = selectorConfig?.direction ?? 'desc';

    const current = {
      query: searchQuery,
      activeTab,
      sortField,
      sortDirection,
    };

    const prev = lastLoggedRef.current;
    const shouldLog =
      !prev ||
      prev.query !== current.query ||
      (current.query.length > 0 &&
        (prev.activeTab !== current.activeTab ||
          prev.sortField !== current.sortField ||
          prev.sortDirection !== current.sortDirection));

    if (!shouldLog || current.query.length === 0) {
      return;
    }

    const perDexCounts = (assetsByDex ?? []).map((items) => items?.length ?? 0);
    const resultCount = perDexCounts.reduce((sum, count) => sum + count, 0);

    logSearchEvent({
      query: current.query,
      activeTab,
      sortField,
      sortDirection,
      resultCount,
    });
  }, [
    assetsByDex,
    searchQuery,
    logSearchEvent,
    selectorConfig?.activeTab,
    selectorConfig?.direction,
    selectorConfig?.field,
  ]);

  useEffect(
    () => () => {
      logSearchEvent.cancel();
    },
    [logSearchEvent],
  );

  return {
    assetsByDex,
    searchQuery,
    setSearchQuery,
    clearSearch,
    refreshAllAssets,
  };
}

const EMPTY_SPOT_QUOTES: ISpotAssetCtxsMap = {};

// The modal freezes sort order. Wake it for the first prices, then read the
// latest snapshot on the next user action without following every tick.
export function useTokenSelectorSpotQuotes(
  mode: 'live' | 'initial' | 'paused' | 'off',
) {
  const store = useStore();
  const atom = spotAssetCtxsMapAtom.atom();
  const getSnapshot = useCallback(
    () => (mode === 'off' ? EMPTY_SPOT_QUOTES : store.get(atom)),
    [atom, mode, store],
  );
  const subscribeToQuotes =
    mode === 'live' ||
    (mode === 'initial' && !Object.keys(getSnapshot()).length);
  const subscribe = useCallback(
    (notify: () => void) =>
      subscribeToQuotes ? store.sub(atom, notify) : () => {},
    [atom, store, subscribeToQuotes],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useTokenSelectorListQuotes(
  items: ITokenSelectorListItem[],
  visible = true,
) {
  const { hasPerps, hasSpot } = useMemo(
    () => ({
      hasPerps: items.some((item) => !item.spotUniverse),
      hasSpot: items.some((item) => Boolean(item.spotUniverse)),
    }),
    [items],
  );
  const assetCtxsByDex = useSimpleMarketAssetCtxs(visible && hasPerps);
  const spotMode = visible ? 'live' : 'paused';
  const spotPriceMap = useTokenSelectorSpotQuotes(hasSpot ? spotMode : 'off');
  return { assetCtxsByDex, spotPriceMap };
}
