import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useDebounce } from '@onekeyhq/kit/src/hooks/useDebounce';
import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import type {
  IEarnLoanPairs,
  IEarnLoanPairsParams,
} from '@onekeyhq/shared/types/earn/loanPairs';

import { EARN_ASSET_CLASS_ORDER } from '../../pages/EarnAssetSelect/earnAssetSelect.utils';

import { LOAN_SORT_BEST_FIRST } from './earnDesktopHome.utils';
import {
  collectLoanSupplyTokenIds,
  foldLeadPairRows,
  toDirectoryLoanPair,
} from './earnDesktopLoans.utils';
import { useContentStable } from './useContentStable';

import type { IEarnLoanAssetFilter } from './EarnDesktopBorrowTab';
import type {
  IEarnDesktopLoanPair,
  IEarnDesktopLoanSort,
  IEarnDesktopWalletNetworkGroup,
} from './earnDesktopHome.utils';

const PAGE_SIZE = 20;
const SORT_FIELDS = {
  net: 'netApy50Ltv',
  borrow: 'borrowApy',
  supply: 'supplyApy',
} as const;
type IQuery = Omit<IEarnLoanPairsParams, 'page' | 'limit'>;
const INITIAL_QUERY: IQuery = {
  borrowAssetTypes: ['stable'],
  sortBy: 'netApy50Ltv',
  sortOrder: 'desc',
};
type IPage = {
  query: IQuery;
  refreshGeneration: number;
  page: number;
  total: number;
  rows: IEarnDesktopLoanPair[];
  facets: IEarnLoanPairs['facets'];
};

// The preview over the tabs and the Loans table on its default filters read
// one first page. A reader it failed for reads it again when another starts
// reading it (the service shares the request), so one Retry brings both back
const failedFirstPages = new Map<string, Map<object, () => void>>();

// Network facets on the server depend only on collateral/borrow/search filters,
// never on networkIds or sort order. Keeping them across network pill switches
// prevents the network selector from collapsing while a filtered page loads.
function getNetworkFacetScopeKey(query: IQuery | undefined) {
  if (!query) return undefined;
  const {
    networkIds: _networkIds,
    sortBy: _sortBy,
    sortOrder: _sortOrder,
    ...facetScope
  } = query;
  return stableStringify(facetScope);
}

function useLoanPages(
  query: IQuery | undefined,
  refreshGeneration = 0,
  isActive = true,
) {
  const [data, setData] = useState<IPage>();
  const [networkFacets, setNetworkFacets] = useState<{
    scopeKey: string;
    networks: IEarnLoanPairs['facets']['networks'];
  }>();
  const [request, setRequest] = useState<{
    query: IQuery;
    refreshGeneration: number;
    status: 'loading' | 'failed' | 'ready';
  }>();
  const sequence = useRef(0);
  const firstPageKey = query
    ? stableStringify([refreshGeneration, query])
    : undefined;
  const networkFacetScopeKey = getNetworkFacetScopeKey(query);

  const load = useCallback(
    async (previous?: IPage, toldByAnother = false) => {
      if (!query) return;
      sequence.current += 1;
      const id = sequence.current;
      const page = (previous?.page ?? 0) + 1;
      const scopeKey = getNetworkFacetScopeKey(query);
      setRequest({ query, refreshGeneration, status: 'loading' });
      if (!previous && firstPageKey && !toldByAnother) {
        failedFirstPages.get(firstPageKey)?.forEach((readAgain, reader) => {
          if (reader !== sequence) readAgain();
        });
      }
      try {
        const result =
          await backgroundApiProxy.serviceStaking.getBorrowLoanPairs({
            ...query,
            page,
            limit: PAGE_SIZE,
            ...(refreshGeneration && { refreshGeneration }),
          });
        // The directory names its networks by id
        const { networks } =
          await backgroundApiProxy.serviceNetwork.getNetworksByIds({
            networkIds: [
              ...new Set(result.items.map(({ networkId }) => networkId)),
            ],
          });
        if (id !== sequence.current) return;
        // A snapshot can move a pair across the page boundary while scrolling.
        const rows = new Map(previous?.rows.map((row) => [row.key, row]));
        for (const item of result.items) {
          rows.set(item.pairId, toDirectoryLoanPair(item, networks));
        }
        setData({
          query,
          refreshGeneration,
          page,
          total: result.total,
          rows: [...rows.values()],
          facets: result.facets,
        });
        if (scopeKey) {
          setNetworkFacets({
            scopeKey,
            networks: result.facets.networks,
          });
        }
        setRequest({ query, refreshGeneration, status: 'ready' });
      } catch {
        if (id === sequence.current)
          setRequest({ query, refreshGeneration, status: 'failed' });
      }
    },
    [query, refreshGeneration, firstPageKey],
  );

  // Covering the page should not reset pagination. Only invalidate the
  // request when the query or refresh generation changes, or on unmount.
  const started = useRef(false);
  useEffect(
    () => () => {
      sequence.current += 1;
      started.current = false;
    },
    [load],
  );
  useEffect(() => {
    if (!isActive || started.current) return;
    started.current = true;
    void load();
  }, [isActive, load]);

  const current = data?.query === query ? data : undefined;
  const status =
    request?.refreshGeneration === refreshGeneration && request.query === query
      ? request.status
      : undefined;
  // Keep matching rows visible while refreshing. A failed refresh retries
  // page one, whereas a failed append retries the next page.
  const previous =
    current?.refreshGeneration === refreshGeneration ? current : undefined;
  const retry = useCallback(() => load(previous), [previous, load]);
  const firstPageFailed = status === 'failed' && !previous;
  useEffect(() => {
    if (!firstPageKey || !firstPageFailed) return;
    const readers =
      failedFirstPages.get(firstPageKey) ?? new Map<object, () => void>();
    failedFirstPages.set(firstPageKey, readers);
    readers.set(sequence, () => void load(undefined, true));
    return () => {
      readers.delete(sequence);
      if (!readers.size) failedFirstPages.delete(firstPageKey);
    };
  }, [firstPageKey, firstPageFailed, load]);
  const remaining = current ? current.total - current.page * PAGE_SIZE : 0;
  const retainedNetworks =
    networkFacetScopeKey && networkFacets?.scopeKey === networkFacetScopeKey
      ? networkFacets.networks
      : undefined;
  // Under the last row, "Show N more" brings the leading pair's other markets
  const [unfoldedQuery, setUnfoldedQuery] = useState<IQuery>();
  const { rows, foldedCount } = useMemo(() => {
    if (!current) return { rows: [], foldedCount: 0 };
    const isComplete = remaining <= 0;
    const split = foldLeadPairRows({ ...current, isComplete });
    return isComplete && unfoldedQuery === current.query
      ? { rows: [...split.rows, ...split.folded], foldedCount: 0 }
      : { rows: split.rows, foldedCount: isComplete ? split.folded.length : 0 };
  }, [current, remaining, unfoldedQuery]);
  return {
    rows,
    // Category choices are global. Network counts belong to the facet scope.
    categories: data?.facets,
    networks: current?.facets.networks ?? retainedNetworks,
    isLoading: Boolean(query && !current && status !== 'failed'),
    hasError: status === 'failed',
    retry,
    moreCount:
      status === 'ready'
        ? Math.max(0, Math.min(PAGE_SIZE, remaining)) || foldedCount
        : 0,
    showMore: () => {
      if (status !== 'ready') return;
      if (remaining > 0) void load(current);
      else setUnfoldedQuery(query);
    },
  };
}

export function useEarnLoanPreview(
  enabled: boolean,
  count: number,
  refreshGeneration?: number,
) {
  const { rows, isLoading, hasError, retry } = useLoanPages(
    enabled ? INITIAL_QUERY : undefined,
    refreshGeneration,
  );
  const loans = useMemo(() => rows.slice(0, count), [rows, count]);
  return { loans, isLoading, hasError, retry };
}

function category(filter: IEarnLoanAssetFilter) {
  return filter === 'all' || filter === 'wallet' ? undefined : [filter];
}

export function useEarnLoanDirectory({
  isActive,
  refreshGeneration,
  walletNetworkGroups,
  isWalletLoaded = true,
  hasWalletError,
}: {
  isActive?: boolean;
  refreshGeneration?: number;
  walletNetworkGroups: IEarnDesktopWalletNetworkGroup[];
  isWalletLoaded?: boolean;
  hasWalletError?: boolean;
}) {
  const [collateralFilter, pickCollateral] =
    useState<IEarnLoanAssetFilter>('all');
  const [borrowFilter, pickBorrow] = useState<IEarnLoanAssetFilter>('stable');
  const [selectedNetworkIds, selectNetworks] = useState<string[]>([]);
  const [searchText, changeSearch] = useState('');
  const keyword = useDebounce(searchText.trim(), 250);
  const waitingForSearch = searchText.trim() !== keyword;
  const [sort, setSort] = useState<{
    key: IEarnDesktopLoanSort;
    direction: 'asc' | 'desc';
  }>({ key: 'net', direction: LOAN_SORT_BEST_FIRST.net });
  const wallet = collateralFilter === 'wallet';
  const supplyTokenIds = useMemo(
    () => (wallet ? collectLoanSupplyTokenIds(walletNetworkGroups) : undefined),
    [wallet, walletNetworkGroups],
  );
  const supplyAssetTypes = category(collateralFilter);
  const borrowAssetTypes = category(borrowFilter);
  // Omitting supplyTokenIds would select all collateral, including an empty wallet.
  const query = useContentStable<IQuery | undefined>(
    waitingForSearch || supplyTokenIds?.length === 0
      ? undefined
      : {
          ...(supplyTokenIds && { supplyTokenIds }),
          ...(supplyAssetTypes && { supplyAssetTypes }),
          ...(borrowAssetTypes && { borrowAssetTypes }),
          ...(selectedNetworkIds.length && { networkIds: selectedNetworkIds }),
          ...(keyword && { keyword }),
          sortBy: SORT_FIELDS[sort.key],
          sortOrder: sort.direction,
        },
  );
  const {
    rows,
    categories,
    networks,
    isLoading,
    hasError,
    retry,
    moreCount,
    showMore,
  } = useLoanPages(query, refreshGeneration, isActive);
  const availableNetworkIds = useContentStable(
    useMemo(() => networks?.map((item) => item.networkId) ?? [], [networks]),
  );
  const networkPairCounts = useMemo(
    () =>
      Object.fromEntries(
        (networks ?? []).map(({ networkId, count }) => [networkId, count]),
      ),
    [networks],
  );
  useEffect(() => {
    if (!networks?.length || !selectedNetworkIds.length) return;
    if (!selectedNetworkIds.some((id) => availableNetworkIds.includes(id)))
      selectNetworks([]);
  }, [networks, selectedNetworkIds, availableNetworkIds]);

  const collateralOptions: IEarnLoanAssetFilter[] = [
    'all',
    'wallet',
    ...EARN_ASSET_CLASS_ORDER.filter((type) =>
      categories?.supplyAssetTypes.includes(type),
    ),
  ];
  const borrowOptions: IEarnLoanAssetFilter[] = [
    'all',
    ...EARN_ASSET_CLASS_ORDER.filter(
      (type) =>
        type === borrowFilter || categories?.borrowAssetTypes.includes(type),
    ),
  ];
  const walletFilterFailed = wallet && hasWalletError;
  const pending =
    waitingForSearch ||
    isLoading ||
    (wallet && !isWalletLoaded && !hasWalletError && !rows.length);
  const otherFilters = Boolean(
    selectedNetworkIds.length ||
    searchText.trim() ||
    collateralFilter !== 'all',
  );
  return {
    collateralFilter,
    borrowFilter,
    walletFilterFailed,
    hasMarketError: Boolean(hasError || walletFilterFailed),
    hasError,
    retry,
    searchText,
    sort,
    collateralOptions,
    borrowOptions,
    availableNetworkIds,
    networkPairCounts,
    selectedNetworkIds,
    rows,
    isFiltered: otherFilters || borrowFilter !== 'all',
    canReset: otherFilters || borrowFilter !== 'stable',
    isLoading: pending,
    isSearchEmpty: Boolean(!pending && !rows.length && keyword),
    shown: rows,
    moreCount,
    handleSort: (key: IEarnDesktopLoanSort) =>
      setSort((current) =>
        current.key === key
          ? { key, direction: current.direction === 'desc' ? 'asc' : 'desc' }
          : { key, direction: LOAN_SORT_BEST_FIRST[key] },
      ),
    handleResetFilters: () => {
      pickCollateral('all');
      pickBorrow('stable');
      selectNetworks([]);
      changeSearch('');
    },
    pickCollateral,
    pickBorrow,
    selectNetworks,
    changeSearch,
    clearSearch: () => changeSearch(''),
    showMore,
  };
}
