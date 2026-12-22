import type { IPerpDynamicTab } from '@onekeyhq/kit-bg/src/services/ServiceWebviewPerp/ServiceWebviewPerp';
import {
  SPOT_SELECTOR_MIN_VOLUME,
  findTokensByAlias,
  formatSpotPairDisplayName,
  getSpotTokenDisplayName,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { ITokenSearchAliases } from '@onekeyhq/shared/src/utils/perpsUtils';
import type {
  IPerpTokenSelectorConfig,
  IPerpTokenSortDirection,
  IPerpTokenSortField,
  ISpotUniverse,
} from '@onekeyhq/shared/types/hyperliquid';
import {
  DEFAULT_PERP_TOKEN_ACTIVE_TAB,
  DEFAULT_PERP_TOKEN_SORT_DIRECTION,
  DEFAULT_PERP_TOKEN_SORT_FIELD,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';

type IFixedTabNames = Record<'favorites' | 'all' | 'perps' | 'spot', string>;
type ITokenSelectorSortValue = string | number | null | undefined;
type IPerpTokenSelectorPrimaryTabId = 'favorites' | 'perps' | 'spot';
type IPerpTokenSelectorSortSnapshotKey = {
  field?: string;
  direction?: string;
  sortSource?: IPerpTokenSelectorConfig['sortSource'];
  sortSourceTab?: IPerpTokenSelectorConfig['sortSourceTab'];
};
type IPerpTokenSelectorDynamicTabItem = {
  tokenName?: string;
};
type IPerpTokenSelectorSpotSearchItem = {
  spotUniverse?: Pick<ISpotUniverse, 'baseName' | 'quoteName'>;
};

const PRIMARY_TAB_IDS = ['favorites', 'perps', 'spot'] as const;
const FIXED_TAB_IDS = ['favorites', 'all', 'perps', 'spot'] as const;
const ALL_TAB_IDS = new Set(['all']);
const HOT_TAB_IDS = new Set(['hot', 'popular', 'trending']);
const HOT_TAB_NAMES = new Set(['hot', 'popular', 'trending', '热门']);
const PERPS_TAB_IDS = new Set(['perps']);
const PRIMARY_TAB_ID_SET = new Set<string>(PRIMARY_TAB_IDS);

function normalizeTabId(tabId: string) {
  return tabId.trim().toLowerCase();
}

function getCanonicalTabId(tabId: string) {
  const normalizedTabId = normalizeTabId(tabId);
  if (
    normalizedTabId === 'favorites' ||
    normalizedTabId === 'all' ||
    normalizedTabId === 'perps' ||
    normalizedTabId === 'spot'
  ) {
    return normalizedTabId;
  }
  return tabId.trim();
}

function buildPrimaryTabs(
  fixedTabNames: IFixedTabNames,
  { includeSpot = true }: { includeSpot?: boolean } = {},
): IPerpDynamicTab[] {
  return PRIMARY_TAB_IDS.filter((tabId) => includeSpot || tabId !== 'spot').map(
    (tabId) => ({
      tabId,
      name: fixedTabNames[tabId],
      tokens: [],
    }),
  );
}

function normalizeServerTabs(serverTabs: IPerpDynamicTab[] | null | undefined) {
  const seenTabIds = new Set<string>();
  return (serverTabs ?? []).reduce<IPerpDynamicTab[]>((result, tab) => {
    const tabId = tab?.tabId?.trim();
    const name = tab?.name?.trim();
    if (!tabId || !name) {
      return result;
    }

    const canonicalTabId = getCanonicalTabId(tabId);
    const normalizedTabId = normalizeTabId(canonicalTabId);
    if (seenTabIds.has(normalizedTabId)) {
      return result;
    }
    seenTabIds.add(normalizedTabId);

    result.push({
      ...tab,
      tabId: canonicalTabId,
      name,
      tokens: Array.isArray(tab.tokens) ? tab.tokens : [],
    });
    return result;
  }, []);
}

function buildPerpTokenSelectorTabs({
  serverTabs,
  fixedTabNames,
  includeSpot = true,
}: {
  serverTabs: IPerpDynamicTab[] | null | undefined;
  fixedTabNames: IFixedTabNames;
  includeSpot?: boolean;
}) {
  const primaryTabs = buildPrimaryTabs(fixedTabNames, { includeSpot });
  const categoryTabs = buildPerpTokenSelectorCategoryTabs({
    serverTabs,
    fixedTabNames,
  });
  return [...primaryTabs, ...categoryTabs];
}

function buildPerpTokenSelectorCategoryTabs({
  serverTabs,
  fixedTabNames,
}: {
  serverTabs: IPerpDynamicTab[] | null | undefined;
  fixedTabNames: IFixedTabNames;
}) {
  const categoryAllTab: IPerpDynamicTab = {
    tabId: 'perps',
    name: fixedTabNames.all,
    tokens: [],
  };
  const normalizedServerTabs = normalizeServerTabs(serverTabs);
  const fixedTabIdSet = new Set<string>(FIXED_TAB_IDS);
  const serverCategoryTabs = normalizedServerTabs.filter(
    (tab) => !fixedTabIdSet.has(tab.tabId),
  );
  return [categoryAllTab, ...serverCategoryTabs];
}

function isPerpTokenSelectorAllTab(tabId: string) {
  return ALL_TAB_IDS.has(normalizeTabId(tabId));
}

function isPerpTokenSelectorPerpsTab(tabId: string) {
  return PERPS_TAB_IDS.has(normalizeTabId(tabId));
}

function isPerpTokenSelectorFavoritesTab(tabId: string) {
  return normalizeTabId(tabId) === 'favorites';
}

function isPerpTokenSelectorSpotTab(tabId: string) {
  return normalizeTabId(tabId) === 'spot';
}

function isPerpTokenSelectorHotTab(
  tab: Pick<IPerpDynamicTab, 'tabId' | 'name'>,
) {
  return (
    HOT_TAB_IDS.has(normalizeTabId(tab.tabId)) ||
    HOT_TAB_NAMES.has(normalizeTabId(tab.name))
  );
}

function getPerpTokenSelectorHotTab(
  serverTabs: IPerpDynamicTab[] | null | undefined,
) {
  return normalizeServerTabs(serverTabs).find((tab) =>
    isPerpTokenSelectorHotTab(tab),
  );
}

function buildSimplePerpMarketTabs({
  serverTabs,
  fixedTabNames,
  availableTokenNames,
}: {
  serverTabs: IPerpDynamicTab[] | null | undefined;
  fixedTabNames: IFixedTabNames;
  availableTokenNames?: readonly string[];
}) {
  const availableTokens = availableTokenNames
    ? new Set(availableTokenNames.map((name) => name.trim()))
    : undefined;
  const tabs = buildPerpTokenSelectorCategoryTabs({
    serverTabs,
    fixedTabNames,
  }).filter(
    (tab) =>
      tab.tabId === 'perps' ||
      tab.tokens.some((token) => {
        const name = token.trim();
        return (
          name && (availableTokens === undefined || availableTokens.has(name))
        );
      }),
  );
  const hot = tabs.find(isPerpTokenSelectorHotTab);
  const newList = tabs.find((tab) => normalizeTabId(tab.tabId) === 'newlist');
  return [
    { tabId: 'favorites', name: fixedTabNames.favorites, tokens: [] },
    ...[hot, newList].filter(
      (tab): tab is IPerpDynamicTab => tab !== undefined,
    ),
    ...tabs.filter(
      (tab) =>
        !isPerpTokenSelectorHotTab(tab) &&
        normalizeTabId(tab.tabId) !== 'newlist',
    ),
  ];
}

function getPerpTokenSelectorFallbackTabId(tabs: IPerpDynamicTab[]) {
  return (
    tabs.find((tab) => isPerpTokenSelectorPerpsTab(tab.tabId))?.tabId ??
    tabs.find((tab) => isPerpTokenSelectorAllTab(tab.tabId))?.tabId ??
    tabs[0]?.tabId ??
    'perps'
  );
}

function getPerpTokenSelectorPrimaryTabId(
  activeTab: string,
): IPerpTokenSelectorPrimaryTabId {
  const normalizedTabId = normalizeTabId(activeTab);
  if (normalizedTabId === 'favorites' || normalizedTabId === 'spot') {
    return normalizedTabId;
  }
  return 'perps';
}

function isPerpTokenSelectorPrimaryTab(tabId: string) {
  return PRIMARY_TAB_ID_SET.has(normalizeTabId(tabId));
}

type IPerpTokenSelectorUserSortParams = {
  activeTab?: string;
  sortSource?: IPerpTokenSelectorConfig['sortSource'];
  sortSourceTab?: IPerpTokenSelectorConfig['sortSourceTab'];
};

function isPerpTokenSelectorTabUserSort({
  activeTab,
  sortSource,
  sortSourceTab,
}: IPerpTokenSelectorUserSortParams) {
  const currentActiveTab = activeTab ?? DEFAULT_PERP_TOKEN_ACTIVE_TAB;
  return (
    sortSource === 'user' &&
    sortSourceTab !== undefined &&
    normalizeTabId(sortSourceTab) === normalizeTabId(currentActiveTab)
  );
}

function isPerpTokenSelectorDynamicTabUserSort(
  params: IPerpTokenSelectorUserSortParams,
) {
  const currentActiveTab = params.activeTab ?? DEFAULT_PERP_TOKEN_ACTIVE_TAB;
  if (isPerpTokenSelectorPrimaryTab(currentActiveTab)) {
    return false;
  }
  return isPerpTokenSelectorTabUserSort(params);
}

// Favorites keep the drag order from the favorites bar unless a header sort
// was clicked on that tab.
function isPerpTokenSelectorFavoritesTabUserSort(
  params: IPerpTokenSelectorUserSortParams,
) {
  const currentActiveTab = params.activeTab ?? DEFAULT_PERP_TOKEN_ACTIVE_TAB;
  if (!isPerpTokenSelectorFavoritesTab(currentActiveTab)) {
    return false;
  }
  return isPerpTokenSelectorTabUserSort(params);
}

function isMissingSortValue(value: ITokenSelectorSortValue) {
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'number' && !Number.isFinite(value)) ||
    (typeof value === 'string' && value.length === 0)
  );
}

function comparePerpTokenSelectorSortValues({
  a,
  b,
  direction,
}: {
  a: ITokenSelectorSortValue;
  b: ITokenSelectorSortValue;
  direction: IPerpTokenSortDirection;
}) {
  const aMissing = isMissingSortValue(a);
  const bMissing = isMissingSortValue(b);
  if (aMissing || bMissing) {
    if (aMissing && bMissing) {
      return 0;
    }
    return aMissing ? 1 : -1;
  }

  const compareResult =
    typeof a === 'string' || typeof b === 'string'
      ? String(a).localeCompare(String(b), undefined, { sensitivity: 'base' })
      : Number(a) - Number(b);
  return direction === 'asc' ? compareResult : -compareResult;
}

function sortPerpTokenSelectorItemsBySortValue<T>({
  items,
  getValue,
  direction,
}: {
  items: T[];
  getValue: (item: T) => ITokenSelectorSortValue;
  direction: IPerpTokenSortDirection;
}) {
  return items
    .map((item, index) => ({
      item,
      index,
      sortValue: getValue(item),
    }))
    .toSorted(
      (a, b) =>
        comparePerpTokenSelectorSortValues({
          a: a.sortValue,
          b: b.sortValue,
          direction,
        }) || a.index - b.index,
    )
    .map(({ item }) => item);
}

function sortPerpTokenSelectorItemsByServerOrder<T>({
  items,
  tokenOrder,
  getTokenName,
}: {
  items: T[];
  tokenOrder: string[];
  getTokenName: (item: T) => string | undefined;
}) {
  const tokenRank = new Map<string, number>();
  tokenOrder.forEach((token, index) => {
    if (!tokenRank.has(token)) {
      tokenRank.set(token, index);
    }
  });
  return items
    .map((item, index) => {
      const tokenName = getTokenName(item);
      return {
        item,
        index,
        rank:
          tokenName && tokenRank.has(tokenName)
            ? (tokenRank.get(tokenName) ?? Number.MAX_SAFE_INTEGER)
            : Number.MAX_SAFE_INTEGER,
      };
    })
    .toSorted((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ item }) => item);
}

function getPerpTokenSelectorDynamicTabItems<
  T extends IPerpTokenSelectorDynamicTabItem,
>({
  items,
  tokens,
  filteredQuery,
  useSortedItemsOrder,
}: {
  items: T[];
  tokens: string[];
  filteredQuery?: string;
  useSortedItemsOrder?: boolean;
}) {
  if (filteredQuery?.trim()) {
    return items;
  }

  const tokenNameSet = new Set(
    tokens.map((token) => token.trim()).filter(Boolean),
  );
  if (useSortedItemsOrder) {
    return items.filter((item) => {
      const tokenName = item.tokenName?.trim();
      return tokenName ? tokenNameSet.has(tokenName) : false;
    });
  }

  const itemsByTokenName = new Map<string, T[]>();
  items.forEach((item) => {
    const tokenName = item.tokenName?.trim();
    if (!tokenName) {
      return;
    }
    const tokenItems = itemsByTokenName.get(tokenName) ?? [];
    tokenItems.push(item);
    itemsByTokenName.set(tokenName, tokenItems);
  });

  const usedItems = new Set<T>();
  return tokens.reduce<T[]>((result, token) => {
    const tokenName = token.trim();
    const tokenItems = tokenName ? itemsByTokenName.get(tokenName) : undefined;
    tokenItems?.forEach((item) => {
      if (!usedItems.has(item)) {
        usedItems.add(item);
        result.push(item);
      }
    });
    return result;
  }, []);
}

function filterPerpTokenSelectorSpotItemsBySearch<
  T extends IPerpTokenSelectorSpotSearchItem,
>({
  items,
  searchQuery,
  tokenSearchAliases,
}: {
  items: T[];
  searchQuery: string;
  tokenSearchAliases?: ITokenSearchAliases;
}): T[] {
  const query = searchQuery.trim().toLowerCase();
  if (!query) {
    return items;
  }
  const aliasMatchedSymbols = new Set(
    findTokensByAlias(query, tokenSearchAliases),
  );
  return items.filter((item) => {
    const spotUniverse = item.spotUniverse;
    if (!spotUniverse) {
      return false;
    }
    const displayBase = getSpotTokenDisplayName(spotUniverse.baseName);
    const pairDisplay = formatSpotPairDisplayName(
      spotUniverse.baseName,
      spotUniverse.quoteName,
    );
    return (
      spotUniverse.baseName.toLowerCase().includes(query) ||
      displayBase.toLowerCase().includes(query) ||
      pairDisplay.toLowerCase().includes(query) ||
      aliasMatchedSymbols.has(spotUniverse.baseName) ||
      aliasMatchedSymbols.has(displayBase)
    );
  });
}

/** A spot pair's 24h volume in USDC; 0 while its context carries none. */
function getSpotTokenSelectorVolume24h(
  ctx: { dayNtlVlm?: string | number } | undefined,
): number {
  return Number(ctx?.dayNtlVlm || 0);
}

/**
 * The spot pairs a token list offers: those trading at least the minimum a
 * day. Every pair while no volume has arrived, so a list never empties for
 * lack of data.
 */
function filterPerpTokenSelectorSpotItemsByVolume<T>({
  items,
  getVolume24h,
}: {
  items: T[];
  getVolume24h: (item: T) => number;
}): T[] {
  if (!items.some((item) => getVolume24h(item) > 0)) {
    return items;
  }
  return items.filter((item) => getVolume24h(item) >= SPOT_SELECTOR_MIN_VOLUME);
}

function isPerpTokenSelectorSortFieldActive({
  activeTab,
  field,
  sortField,
  sortSource,
  sortSourceTab,
}: {
  activeTab?: string;
  field: IPerpTokenSortField;
  sortField?: IPerpTokenSortField;
  sortSource?: IPerpTokenSelectorConfig['sortSource'];
  sortSourceTab?: IPerpTokenSelectorConfig['sortSourceTab'];
}) {
  const currentActiveTab = activeTab ?? DEFAULT_PERP_TOKEN_ACTIVE_TAB;
  const followsUserSortOnly =
    !isPerpTokenSelectorPrimaryTab(currentActiveTab) ||
    isPerpTokenSelectorFavoritesTab(currentActiveTab);
  return (
    sortField === field &&
    (!followsUserSortOnly ||
      isPerpTokenSelectorTabUserSort({
        activeTab: currentActiveTab,
        sortSource,
        sortSourceTab,
      }))
  );
}

function getNextPerpTokenSelectorActiveTabConfig({
  prev,
  tab,
}: {
  prev: IPerpTokenSelectorConfig | null;
  tab: string;
}): IPerpTokenSelectorConfig {
  return {
    field: prev?.field ?? DEFAULT_PERP_TOKEN_SORT_FIELD,
    direction: prev?.direction ?? DEFAULT_PERP_TOKEN_SORT_DIRECTION,
    activeTab: tab,
    sortSource: 'default',
    sortSourceTab: undefined,
  };
}

function getNextPerpTokenSelectorSortConfig({
  prev,
  field,
}: {
  prev: IPerpTokenSelectorConfig | null;
  field: IPerpTokenSortField;
}): IPerpTokenSelectorConfig {
  const activeTab = prev?.activeTab ?? DEFAULT_PERP_TOKEN_ACTIVE_TAB;
  const isCurrentFieldActive = isPerpTokenSelectorSortFieldActive({
    activeTab,
    field,
    sortField: prev?.field,
    sortSource: prev?.sortSource,
    sortSourceTab: prev?.sortSourceTab,
  });

  if (isCurrentFieldActive) {
    if (prev?.direction === 'asc') {
      return {
        field: DEFAULT_PERP_TOKEN_SORT_FIELD,
        direction: DEFAULT_PERP_TOKEN_SORT_DIRECTION,
        activeTab,
        sortSource: 'default',
        sortSourceTab: undefined,
      };
    }
    return {
      field,
      direction: 'asc',
      activeTab,
      sortSource: 'user',
      sortSourceTab: activeTab,
    };
  }

  return {
    field,
    direction: DEFAULT_PERP_TOKEN_SORT_DIRECTION,
    activeTab,
    sortSource: 'user',
    sortSourceTab: activeTab,
  };
}

function getPerpTokenSelectorSortAssetCtxsByDex<T>({
  snapshotAssetCtxsByDex,
}: {
  snapshotAssetCtxsByDex: T;
}) {
  return snapshotAssetCtxsByDex;
}

type IPerpTokenSelectorFrozenSort<Perp, Spot> = {
  key: string;
  sort: IPerpTokenSelectorSortSnapshotKey;
  perp: Perp;
  spotSort: IPerpTokenSelectorSortSnapshotKey;
  spot: Spot | undefined;
};

function getSortKey(sort: IPerpTokenSelectorSortSnapshotKey) {
  return JSON.stringify([
    sort.field,
    sort.direction,
    sort.sortSource,
    sort.sortSourceTab,
  ]);
}

export function capturePerpTokenSelectorFrozenSort<
  Perp extends ReadonlyArray<ReadonlyArray<unknown> | undefined>,
  Spot extends Record<string, unknown>,
>({
  previous,
  sort,
  perp,
  spot,
}: {
  previous?: IPerpTokenSelectorFrozenSort<Perp, Spot>;
  sort: IPerpTokenSelectorSortSnapshotKey;
  perp: Perp;
  spot?: Spot;
}): IPerpTokenSelectorFrozenSort<Perp, Spot> {
  if (!previous)
    return { key: getSortKey(sort), sort, perp, spotSort: sort, spot };

  const refreshPerp = shouldRefreshPerpTokenSelectorSortSnapshot({
    lastSort: previous.sort,
    ...sort,
    snapshotEmpty:
      !previous.perp.some((rows) => rows?.length) &&
      perp.some((rows) => rows?.length),
  });
  const refreshSpot =
    spot !== undefined &&
    shouldRefreshPerpTokenSelectorSortSnapshot({
      lastSort: previous.spotSort,
      // Favorites can switch from manual order to volume without changing direction.
      ...sort,
      snapshotEmpty:
        Object.keys(previous.spot ?? {}).length === 0 &&
        Object.keys(spot).length > 0,
    });
  if (!refreshPerp && !refreshSpot) return previous;

  return {
    key: getSortKey(sort),
    sort,
    perp: refreshPerp ? perp : previous.perp,
    spotSort: refreshSpot ? sort : previous.spotSort,
    spot: refreshSpot ? spot : previous.spot,
  };
}

function shouldRefreshPerpTokenSelectorSortSnapshot({
  lastSort,
  field,
  direction,
  sortSource,
  sortSourceTab,
  snapshotEmpty,
}: {
  lastSort: IPerpTokenSelectorSortSnapshotKey | null;
  field?: string;
  direction?: string;
  sortSource?: IPerpTokenSelectorConfig['sortSource'];
  sortSourceTab?: IPerpTokenSelectorConfig['sortSourceTab'];
  snapshotEmpty: boolean;
}) {
  return (
    lastSort?.field !== field ||
    lastSort?.direction !== direction ||
    lastSort?.sortSource !== sortSource ||
    lastSort?.sortSourceTab !== sortSourceTab ||
    snapshotEmpty
  );
}

export {
  buildPrimaryTabs,
  buildPerpTokenSelectorCategoryTabs,
  buildPerpTokenSelectorTabs,
  buildSimplePerpMarketTabs,
  comparePerpTokenSelectorSortValues,
  filterPerpTokenSelectorSpotItemsBySearch,
  filterPerpTokenSelectorSpotItemsByVolume,
  getPerpTokenSelectorDynamicTabItems,
  getPerpTokenSelectorFallbackTabId,
  getPerpTokenSelectorHotTab,
  getNextPerpTokenSelectorActiveTabConfig,
  getNextPerpTokenSelectorSortConfig,
  getPerpTokenSelectorPrimaryTabId,
  getPerpTokenSelectorSortAssetCtxsByDex,
  getSpotTokenSelectorVolume24h,
  isPerpTokenSelectorDynamicTabUserSort,
  isPerpTokenSelectorAllTab,
  isPerpTokenSelectorFavoritesTab,
  isPerpTokenSelectorFavoritesTabUserSort,
  isPerpTokenSelectorPerpsTab,
  isPerpTokenSelectorPrimaryTab,
  isPerpTokenSelectorSortFieldActive,
  isPerpTokenSelectorSpotTab,
  isPerpTokenSelectorHotTab,
  shouldRefreshPerpTokenSelectorSortSnapshot,
  sortPerpTokenSelectorItemsByServerOrder,
  sortPerpTokenSelectorItemsBySortValue,
};

export type { IPerpTokenSelectorPrimaryTabId };
