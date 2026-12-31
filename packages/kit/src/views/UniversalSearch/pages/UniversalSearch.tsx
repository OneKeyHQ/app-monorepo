import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { noop, sortBy } from 'lodash';
import { useIntl } from 'react-intl';
import { useSharedValue } from 'react-native-reanimated';
import { useDebouncedCallback } from 'use-debounce';

import type { IPageScreenProps } from '@onekeyhq/components';
import {
  Empty,
  Icon,
  Page,
  ScrollView,
  SearchBar,
  SectionList,
  SizableText,
  Skeleton,
  Stack,
  Toast,
  View,
  XStack,
  YStack,
  isLiquidGlassAvailable,
  useMedia,
} from '@onekeyhq/components';
import { TabBar } from '@onekeyhq/components/src/composite/TabBar';
import { DiscoveryBrowserProviderMirror } from '@onekeyhq/kit/src/views/Discovery/components/DiscoveryBrowserProviderMirror';
import {
  TOKEN_SELECTOR_LIST_PADDING_BOTTOM,
  TOKEN_SELECTOR_SEARCH_SECTION_GAP,
  TOKEN_SELECTOR_SEARCH_SECTION_PREVIEW_ROWS,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/constants';
import {
  MarketSearchSectionTitle,
  MarketSearchShowMoreButton,
  MarketSearchStockSection,
  MarketSearchTokenSection,
  SearchResultsSkeleton,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/MarketTokenSelectorSearchResults';
import {
  MobileSelectorSearchSkeleton,
  MobileSelectorStockTable,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/MobileMarketSelectorBrowseLists';
import {
  MobileMarketSearchAllList,
  MobileMarketSearchSectionTitle,
  MobileMarketSearchShowMoreButton,
  MobileMarketSearchStockRows,
  MobileMarketSearchTokenList,
  MobileMarketSearchTokenRows,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/MobileMarketTokenSelectorSearchResults';
import { useMarketStockSelectorList } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/useMarketStockSelectorList';
import { useStockLoadMoreOnScrollEnd } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/useMarketTokenSelectorSearchState';
import type { IMarketToken } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketTokenList/MarketTokenData';
import {
  applyMarketSectionPreview,
  isDetailSearchChainToken,
} from '@onekeyhq/kit/src/views/Market/utils/marketSearchList';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  GOOGLE_LOGO_URL,
  SEARCH_ITEM_ID,
  isGoogleSearchItem,
} from '@onekeyhq/shared/src/consts/discovery';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { getSearchTypeTrackingName } from '@onekeyhq/shared/src/logger/scopes/universalSearch/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import type {
  EUniversalSearchPages,
  IUniversalSearchParamList,
} from '@onekeyhq/shared/src/routes/universalSearch';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { isMarketSearchStockListing } from '@onekeyhq/shared/src/utils/marketSearchStock';
import { isHex64KeyFormat } from '@onekeyhq/shared/src/utils/privateKeyFormatUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import uriUtils from '@onekeyhq/shared/src/utils/uriUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';
import type {
  IUniversalSearchBatchResult,
  IUniversalSearchResultItem,
} from '@onekeyhq/shared/types/search';
import {
  ESearchStatus,
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import { ListItem } from '../../../components/ListItem';
import { useIsMounted } from '../../../hooks/useIsMounted';
import useListenTabFocusState from '../../../hooks/useListenTabFocusState';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { useHomeTokenListSnapshot } from '../../../states/jotai/contexts/tokenList/cells';
import { HomeTokenListProviderMirrorWrapper } from '../../Home/components/HomeTokenListProvider';
import { MarketWatchListProviderMirror } from '../../Market/MarketWatchListProviderMirror';
import { MarketWatchListProviderMirrorV2 } from '../../Market/MarketWatchListProviderMirrorV2';
import { SETTINGS_CONTACT_US_ITEM_ID } from '../../Setting/pages/Tab/settingsSearchUtils';
import { MarketTableHeader } from '../components/MarketTableHeader';
import {
  UniversalSearchAccountAssetItem,
  UniversalSearchAddressItem,
  UniversalSearchCustomerSupportItem,
  UniversalSearchDappItem,
  UniversalSearchHelpCenterItem,
  UniversalSearchPerpItem,
  UniversalSearchSettingsItem,
  UniversalSearchV2MarketTokenItem,
} from '../components/SearchResultItems';
import {
  UniversalSearchAddressLookup,
  UniversalSearchNotSearchedLine,
} from '../components/UniversalSearchAddressLookup';
import {
  UniversalSearchStockTab,
  UniversalSearchTokenTab,
  toUniversalSearchStockItem,
  useUniversalSearchSelectorTokens,
} from '../components/UniversalSearchMarketResults';
import { UniversalSearchTokenCard } from '../components/UniversalSearchTokenCard';
import {
  findContractAddressToken,
  matchContractAddress,
} from '../contractAddressToken';
import { isCustomerSupportSearchQuery } from '../customerSupportSearch';
import { useSettingsSearch } from '../hooks/useSettingsSearch';
import { useUniversalSearchMarketPress } from '../hooks/useUniversalSearchMarketPress';
import { UniversalSearchTestIDs } from '../testIDs';
import { isSearchResponseCurrent } from '../universalSearchRun';
import {
  getUniversalSearchTabIndex,
  prioritizeMarketFocusedSections,
  resolveUniversalSearchInitialTabName,
  shouldPrioritizeMarketSearchSections,
} from '../universalSearchTabs';

import { RecentSearched } from './components/RecentSearched';
import { UniversalSearchProviderMirror } from './UniversalSearchProviderMirror';

import type { LayoutChangeEvent } from 'react-native';

interface IUniversalSection {
  tabIndex: number;
  title: string;
  type: EUniversalSearchType;
  data: IUniversalSearchResultItem[];
  sliceData?: IUniversalSearchResultItem[];
  showMore?: boolean;
}

// Matches the Market detail selector's search delay.
const SEARCH_DEBOUNCE_MS = 500;
// The longest the other results wait for the stock search's first page.
const STOCK_FIRST_PAGE_WAIT_MS = 3000;
// How long, from the start of a search, the results wait for help center
// articles. Articles that land before the other rounds finish are always
// used; a response later than both is left out of that search.
const HELP_CENTER_RESULT_WAIT_MS = 1500;
// The modal width every other modal opens at.
const DEFAULT_MODAL_CONTENT_MAX_WIDTH = 640;
const LIQUID_GLASS_SEARCH_BAR_CONTAINER_PROPS = {
  h: 40,
  alignItems: 'center',
} as const;

const getSearchTypes = (): EUniversalSearchType[] => {
  return [
    !platformEnv.isWebDappMode && EUniversalSearchType.Address,
    EUniversalSearchType.MarketStock,
    EUniversalSearchType.V2MarketToken,
    // Hide AccountAssets search in WebDapp mode
    !platformEnv.isWebDappMode && EUniversalSearchType.AccountAssets,
    !platformEnv.isWebDappMode && EUniversalSearchType.Dapp,
    EUniversalSearchType.Perp,
    EUniversalSearchType.HelpCenter,
  ].filter(Boolean);
};

const PRIMARY_SEARCH_TYPES: EUniversalSearchType[] = [
  EUniversalSearchType.MarketStock,
  EUniversalSearchType.V2MarketToken,
  EUniversalSearchType.Perp,
];

// Stocks come from the Market selector's paged stock search in the page, not
// from the background search rounds, so they keep their market tags and can
// load further pages.
const isBackgroundSearchType = (type: EUniversalSearchType) =>
  type !== EUniversalSearchType.MarketStock;

// Default scope for the global universal search: every bg-searchable category
// plus Settings and customer support, which are injected client-side rather
// than via the bg search types. A caller can pass a narrower `filterTypes`
// (e.g. the browser tab uses `[Dapp]`) to restrict which categories appear.
const getDefaultFilterTypes = (): EUniversalSearchType[] => [
  ...getSearchTypes(),
  EUniversalSearchType.Settings,
  EUniversalSearchType.CustomerSupport,
];

const DEFAULT_SLICE_LIMIT = 5;
// All previews stocks and tokens like the Market detail selector.
const MARKET_PREVIEW_LIMIT = TOKEN_SELECTOR_SEARCH_SECTION_PREVIEW_ROWS;
const STOCK_TAB_INDEX = getUniversalSearchTabIndex(
  EUniversalSearchType.MarketStock,
);
const MARKET_TAB_INDEX = getUniversalSearchTabIndex(
  EUniversalSearchType.V2MarketToken,
);
const PRIORITIZED_SECONDARY_TAB_INDEX = getUniversalSearchTabIndex(
  EUniversalSearchType.Perp,
);

const SkeletonItem = () => (
  <XStack py="$2" alignItems="center">
    <Skeleton w="$10" h="$10" radius="round" />
    <YStack ml="$3">
      <Stack py="$1.5">
        <Skeleton h="$3" w="$32" />
      </Stack>
      <Stack py="$1.5">
        <Skeleton h="$3" w="$24" />
      </Stack>
    </YStack>
  </XStack>
);

function ListEmptyComponent() {
  const intl = useIntl();
  return (
    <YStack px="$5">
      <SizableText numberOfLines={1} size="$headingSm" color="$textSubdued">
        {intl.formatMessage({ id: ETranslations.market_trending })}
      </SizableText>
      <SkeletonItem />
      <SkeletonItem />
      <SkeletonItem />
    </YStack>
  );
}

const isStockSection = (tabIndex: number) => tabIndex === STOCK_TAB_INDEX;
const isMarketSection = (tabIndex: number) => tabIndex === MARKET_TAB_INDEX;

export function UniversalSearch({
  filterTypes,
  initialTab,
  source,
}: {
  filterTypes?: EUniversalSearchType[];
  initialTab?: 'market' | 'dapp';
  source: EUniversalSearchSource;
}) {
  const intl = useIntl();
  const { gtMd } = useMedia();
  const [listWidth, setListWidth] = useState(0);
  const onListLayout = useCallback((event: LayoutChangeEvent) => {
    setListWidth(event.nativeEvent.layout.width);
  }, []);
  const tableLayout = platformEnv.isNative ? listWidth >= 768 : gtMd;
  const useMobileListOwner = platformEnv.isNative || !gtMd;
  const isTravelMode =
    travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
    'travel-mode';
  const { activeAccount } = useActiveAccount({ num: 0 });
  // Home raw list + full fiat map snapshot (PULLed from the BG VM, refreshed on
  // each home structure frame). Keeps the search cache hint alive (do
  // NOT drop the cache) — `getRawTokenList()` also returns the SETTLED owner
  // identity so the `shouldUseTokensCacheData` owner match still holds. Replaces
  // the deleted `allTokenListAtom` / `allTokenListMapAtom`.
  const allTokenList = useHomeTokenListSnapshot();
  const allTokenListMap = allTokenList.map;

  const { result: allAggregateTokenInfo } = usePromiseResult(
    async () => backgroundApiProxy.serviceToken.getAllAggregateTokenInfo(),
    [],
  );
  const { allAggregateTokenMap } = allAggregateTokenInfo ?? {};

  const [sections, setSections] = useState<IUniversalSection[]>([]);
  const [searchStatus, setSearchStatus] = useState<ESearchStatus>(
    ESearchStatus.init,
  );
  const [recommendSections, setRecommendSections] = useState<
    IUniversalSection[]
  >([]);
  const [searchValue, setSearchValue] = useState('');
  const searchBarGlassActive = isLiquidGlassAvailable();

  const [isFocusInMarketRoute, setIsFocusInMarketRoute] = useState(false);
  useListenTabFocusState(ETabRoutes.Market, (isFocus) => {
    setIsFocusInMarketRoute(isFocus);
  });
  const isFocusInMarketTab = shouldPrioritizeMarketSearchSections({
    isFocusInMarketRoute,
    initialTab,
  });

  const searchSettings = useSettingsSearch();

  // The set of result categories this search instance is allowed to surface.
  // Defaults to every category (see the route wrapper); the Discovery browser
  // tab narrows it to `[Dapp]` so market/perp/wallet results don't leak into
  // browser search (OK-56756). The bg search, the settings injection and the
  // trending recommendations are all filtered through this set so a narrowed
  // scope is honored end to end.
  const allowedSearchTypeSet = useMemo(
    () => new Set(filterTypes?.length ? filterTypes : getDefaultFilterTypes()),
    [filterTypes],
  );
  // A search scoped to market assets (the Market detail favorites sidebar) says
  // so in its placeholder instead of promising to search anything.
  const isMarketOnlySearch = useMemo(
    () =>
      Array.from(allowedSearchTypeSet).every((type) =>
        PRIMARY_SEARCH_TYPES.includes(type),
      ),
    [allowedSearchTypeSet],
  );
  let searchPlaceholderId = ETranslations.global_search_everything;
  if (isMarketOnlySearch) {
    searchPlaceholderId = ETranslations.market_search_token_stock_address;
  } else if (platformEnv.isWebDappMode) {
    searchPlaceholderId = ETranslations.global_search;
  }
  // Plain O(1) Set lookups — no useMemo needed; each boolean is stable by value
  // whenever allowedSearchTypeSet is.
  const shouldIncludeSettings = allowedSearchTypeSet.has(
    EUniversalSearchType.Settings,
  );
  const shouldIncludeHelpCenter = allowedSearchTypeSet.has(
    EUniversalSearchType.HelpCenter,
  );
  const shouldIncludeMarketTrending =
    !isTravelMode &&
    allowedSearchTypeSet.has(EUniversalSearchType.V2MarketToken);
  // Travel mode turns every support entry off, so search offers none either.
  const shouldIncludeCustomerSupport =
    !isTravelMode &&
    allowedSearchTypeSet.has(EUniversalSearchType.CustomerSupport);
  const customerSupportTitle = intl.formatMessage({
    id: ETranslations.global_contact_us,
  });
  const isCustomerSupportQuery = useCallback(
    (query: string) =>
      shouldIncludeCustomerSupport &&
      isCustomerSupportSearchQuery(query, customerSupportTitle),
    [customerSupportTitle, shouldIncludeCustomerSupport],
  );
  // Answered from the query alone, never by a background round, so a support
  // query shows it at once. It leads All and never joins a type tab.
  const customerSupportSection = useMemo<IUniversalSection>(
    () => ({
      tabIndex: getUniversalSearchTabIndex(
        EUniversalSearchType.CustomerSupport,
      ),
      type: EUniversalSearchType.CustomerSupport,
      title: intl.formatMessage({ id: ETranslations.settings_support_hub }),
      data: [
        {
          type: EUniversalSearchType.CustomerSupport,
          payload: { title: customerSupportTitle },
        },
      ],
    }),
    [customerSupportTitle, intl],
  );
  const showsCustomerSupport = isCustomerSupportQuery(searchValue);

  const tabTitles = useMemo(() => {
    return [
      intl.formatMessage({
        id: ETranslations.global_all,
      }),
      !platformEnv.isWebDappMode &&
        intl.formatMessage({
          id: ETranslations.global_universal_search_tabs_wallets,
        }),
      intl.formatMessage({
        id: ETranslations.perps_token_selector_stocks,
      }),
      intl.formatMessage({
        id: ETranslations.global_universal_search_tabs_tokens,
      }),
      intl.formatMessage({
        id: ETranslations.global_perp,
      }),
      // Include My Assets tab only when not in WebDapp mode
      !platformEnv.isWebDappMode &&
        intl.formatMessage({
          id: ETranslations.global_universal_search_tabs_my_assets,
        }),
      !platformEnv.isWebDappMode &&
        intl.formatMessage({
          id: ETranslations.global_universal_search_tabs_dapps,
        }),
      !platformEnv.isWeb &&
        intl.formatMessage({
          id: ETranslations.global_settings,
        }),
      intl.formatMessage({
        id: ETranslations.settings_help_center,
      }),
    ].filter(Boolean);
  }, [intl]);

  const initialTabName = useMemo(
    () =>
      resolveUniversalSearchInitialTabName({
        initialTab,
        allTabTitle: tabTitles[0],
        dappTabTitle: intl.formatMessage({
          id: ETranslations.global_universal_search_tabs_dapps,
        }),
      }),
    [initialTab, intl, tabTitles],
  );

  const [filterType, setFilterType] = useState(tabTitles[0]);
  const focusedTab = useSharedValue(tabTitles[0]);
  const handleTabPress = useCallback(
    (name: string) => {
      setFilterType(name);
      focusedTab.value = name;
    },
    [focusedTab],
  );
  // The query of the paged stock search; empty when stocks are out of scope.
  const [stockQuery, setStockQuery] = useState('');
  const isStockSearchInScope = allowedSearchTypeSet.has(
    EUniversalSearchType.MarketStock,
  );
  const stockResult = useMarketStockSelectorList({
    query: stockQuery,
    searchOnly: true,
  });
  const stockSection = useMemo<IUniversalSection | undefined>(() => {
    // A failed first page keeps the section so it can offer a retry.
    if (
      !stockQuery ||
      (stockResult.items.length === 0 && !stockResult.isError)
    ) {
      return undefined;
    }
    const data = stockResult.items.map(toUniversalSearchStockItem);
    return {
      tabIndex: STOCK_TAB_INDEX,
      type: EUniversalSearchType.MarketStock,
      title: intl.formatMessage({
        id: ETranslations.perps_token_selector_stocks,
      }),
      // The All preview is applied with the token section below.
      data,
    };
  }, [intl, stockQuery, stockResult.isError, stockResult.items]);
  // The background results plus the stock section, in tab order.
  const displaySections = useMemo(() => {
    const merged = stockSection
      ? [...sections, stockSection].toSorted((a, b) => a.tabIndex - b.tabIndex)
      : sections;
    return applyMarketSectionPreview(merged, {
      stockTabIndex: STOCK_TAB_INDEX,
      tokenTabIndex: MARKET_TAB_INDEX,
      previewLimit: MARKET_PREVIEW_LIMIT,
      stockCanLoadMore: stockResult.canLoadMore,
    });
  }, [sections, stockResult.canLoadMore, stockSection]);
  const tokenSectionItems = useMemo(
    () =>
      displaySections.find((section) => section.tabIndex === MARKET_TAB_INDEX)
        ?.data ?? [],
    [displaySections],
  );
  const selectorTokens = useUniversalSearchSelectorTokens(tokenSectionItems);
  // A searched contract address: All and Tokens lead with its token, as the
  // first row of a table or, where the list is too narrow for one, as a card.
  const addressToken = useMemo(
    () => findContractAddressToken(tokenSectionItems, searchValue),
    [searchValue, tokenSectionItems],
  );
  const cardToken = tableLayout ? undefined : addressToken;
  // Holds without a token to lead with too, when every match is a blank record.
  const isAddressMatched = useMemo(
    () => matchContractAddress(tokenSectionItems, searchValue).length > 0,
    [searchValue, tokenSectionItems],
  );
  // The rows leave out the card's token, and the records without a symbol the
  // search adds for other chains it has no token data on.
  const isTokenListed = useCallback(
    (item: IUniversalSearchResultItem) =>
      !isAddressMatched ||
      item.type !== EUniversalSearchType.V2MarketToken ||
      (item !== cardToken && Boolean(item.payload.symbol?.trim())),
    [cardToken, isAddressMatched],
  );
  const listedTokens = useMemo(() => {
    const listed = selectorTokens.entries.filter(({ raw }) =>
      isTokenListed(raw),
    );
    const entries = addressToken
      ? sortBy(listed, ({ raw }) => raw !== addressToken)
      : listed;
    return { entries, tokens: entries.map(({ token }) => token) };
  }, [addressToken, isTokenListed, selectorTokens]);
  // When every match is a blank record, Tokens still lists them.
  const tokensTabTokens = addressToken ? listedTokens : selectorTokens;

  // Tabs without results stay hidden.
  const visibleTabTitles = useMemo(() => {
    const sectionTitles = new Set(
      displaySections
        .filter((section) => section.data.length > 0)
        .map((section) => section.title),
    );
    return tabTitles.filter(
      (title, index) => index === 0 || sectionTitles.has(title),
    );
  }, [displaySections, tabTitles]);

  // Results wait for the stock search too, so a stock section landing later
  // does not push the other results down; but a slow stock search holds them
  // for at most STOCK_FIRST_PAGE_WAIT_MS after the rest have arrived.
  // The wait is tracked per search run, not per query, so searching the same
  // query again waits again.
  const isAwaitingStockFirstPage = Boolean(stockQuery) && stockResult.isLoading;
  const searchRunRef = useRef(0);
  const [searchRun, setSearchRun] = useState(0);
  const [stockWaitExpiredRun, setStockWaitExpiredRun] = useState(-1);
  const isHoldingForStocks =
    searchStatus === ESearchStatus.done && isAwaitingStockFirstPage;
  useEffect(() => {
    if (!isHoldingForStocks) {
      return;
    }
    const timer = setTimeout(() => {
      setStockWaitExpiredRun(searchRun);
    }, STOCK_FIRST_PAGE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [isHoldingForStocks, searchRun]);
  const isStockWaitExpired = stockWaitExpiredRun === searchRun;
  const resultStatus =
    isHoldingForStocks && !isStockWaitExpired
      ? ESearchStatus.loading
      : searchStatus;

  // The selected tab may have been hidden (e.g. an `initialTab` preset whose
  // module returned no results). Fall back to the "All" tab so the result list
  // still shows the available results instead of an empty state.
  const activeTab = useMemo(
    () => (visibleTabTitles.includes(filterType) ? filterType : tabTitles[0]),
    [visibleTabTitles, filterType, tabTitles],
  );

  const isInAllTab = useMemo(() => {
    return activeTab === tabTitles[0];
  }, [activeTab, tabTitles]);

  // Reset the active tab to the initial tab whenever a new search starts.
  // The TabBar is only rendered in the `done` state and is unmounted while
  // `loading`, so resetting here (before it re-mounts) guarantees it re-mounts
  // already focused on the initial tab. Resetting on `done` instead is
  // unreliable: the TabBar re-mounts initializing its internal `currentTab`
  // from the previous (stale) `focusedTab`, and a deferred programmatic write
  // can be dropped by its mount-time state initialization — leaving the
  // highlight stuck on the old tab while the result list already shows all
  // modules. Covers both typing and recent-search fill, since both enter
  // `loading` before `done`.
  useEffect(() => {
    if (searchStatus === ESearchStatus.loading) {
      if (focusedTab.value !== initialTabName) {
        focusedTab.value = initialTabName;
      }
      setFilterType(initialTabName);
    }
  }, [focusedTab, searchStatus, initialTabName]);

  // The loading-phase reset above points `focusedTab` at `initialTabName`, which
  // can end up hidden when that preset module returns no results (see
  // `visibleTabTitles`). The TabBar seeds its highlight from `focusedTab.value`
  // at mount, so a hidden value would leave the bar with no active tab while the
  // list already falls back to the All results. Correct it synchronously here —
  // before the TabBar mounts in the `done` branch — to the resolved, always
  // visible `activeTab`. This is a render-time fix (not a deferred write), so it
  // is applied at mount-seed time rather than being dropped by it.
  if (
    resultStatus === ESearchStatus.done &&
    focusedTab.value !== activeTab &&
    !visibleTabTitles.includes(focusedTab.value)
  ) {
    focusedTab.value = activeTab;
    // Commit `filterType` to the resolved fallback too. Otherwise it keeps the
    // hidden preset (e.g. "Dapps"): once that preset's deferred results arrive
    // and its tab becomes visible again, `activeTab` would jump back to the
    // preset and the content list would re-filter to it — while the TabBar,
    // already mounted and seeded to the always-visible fallback, keeps
    // highlighting it, leaving the highlight out of sync with the content.
    // Pinning `filterType` here keeps the user on the fallback so both stay in
    // sync.
    // This guard never fires mid-swipe, where `filterType` already equals
    // `activeTab` (only `focusedTab` is mid-transition).
    if (filterType !== activeTab) {
      setFilterType(activeTab);
    }
  }

  const shouldUseTokensCacheData = useMemo(() => {
    return (
      allTokenList &&
      allTokenListMap &&
      allTokenList.accountId === activeAccount?.account?.id &&
      allTokenList.networkId === activeAccount?.network?.id
    );
  }, [
    allTokenList,
    allTokenListMap,
    activeAccount?.account?.id,
    activeAccount?.network?.id,
  ]);

  const fetchRecommendList = useCallback(async () => {
    // Trending recommendations are market tokens; skip them when market is out
    // of scope (e.g. browser search) so the empty state stays dapp-only.
    if (!shouldIncludeMarketTrending) {
      setRecommendSections([]);
      return;
    }

    const searchResultSections: IUniversalSection[] = [];

    const result =
      await backgroundApiProxy.serviceUniversalSearch.universalSearchRecommend({
        searchTypes: [EUniversalSearchType.V2MarketToken],
      });

    if (result?.[EUniversalSearchType.V2MarketToken]?.items?.length) {
      searchResultSections.push({
        tabIndex: MARKET_TAB_INDEX,
        type: EUniversalSearchType.V2MarketToken,
        title: intl.formatMessage({ id: ETranslations.market_trending }),
        data: result[EUniversalSearchType.V2MarketToken]
          .items as IUniversalSearchResultItem[],
      });
    }
    setRecommendSections(searchResultSections);
  }, [intl, shouldIncludeMarketTrending]);

  useEffect(() => {
    void fetchRecommendList();
  }, [fetchRecommendList]);

  const searchInputRef = useRef<string>('');
  const getSearchInput = useCallback(() => searchInputRef.current, []);

  const effectivePrimaryTypes = useMemo(
    () =>
      PRIMARY_SEARCH_TYPES.filter(
        (type) =>
          isBackgroundSearchType(type) && allowedSearchTypeSet.has(type),
      ),
    [allowedSearchTypeSet],
  );
  const effectiveDeferredTypes = useMemo(
    () =>
      getSearchTypes().filter(
        (type) =>
          isBackgroundSearchType(type) &&
          // Help center comes from a separate, slower endpoint; it is
          // requested alongside these rounds with its own wait budget.
          type !== EUniversalSearchType.HelpCenter &&
          !PRIMARY_SEARCH_TYPES.includes(type) &&
          allowedSearchTypeSet.has(type),
      ),
    [allowedSearchTypeSet],
  );

  // The search category that the `initialTab` preset selects. The Discovery
  // browser tab presets `dapp`, whose results arrive in the DEFERRED round.
  const initialTabSearchType = useMemo<EUniversalSearchType | undefined>(() => {
    if (initialTab === 'market') {
      return EUniversalSearchType.V2MarketToken;
    }
    if (initialTab === 'dapp') {
      return EUniversalSearchType.Dapp;
    }
    return undefined;
  }, [initialTab]);

  // When the preset tab's results come from the DEFERRED round (e.g. Dapp for
  // the browser tab), painting `done` right after the PRIMARY round renders a
  // result list that has no preset section yet — so `activeTab` falls back to
  // "All" and surfaces market until the deferred round lands, and the tab
  // highlight/content desync only clears after the user toggles tabs
  // (OK-56756). Hold the loading skeleton through the deferred round so the
  // first (and only) `done` paint already contains the preset section and lands
  // on it directly. Presets served by the primary round (market) and the
  // preset-less global search keep the fast partial paint.
  const deferDonePaintUntilPresetReady = useMemo(
    () =>
      !!initialTabSearchType &&
      !PRIMARY_SEARCH_TYPES.includes(initialTabSearchType) &&
      allowedSearchTypeSet.has(initialTabSearchType),
    [initialTabSearchType, allowedSearchTypeSet],
  );

  const buildSectionData = useCallback((data: IUniversalSearchResultItem[]) => {
    return {
      data,
      sliceData: data.slice(0, DEFAULT_SLICE_LIMIT),
      showMore: data.length > DEFAULT_SLICE_LIMIT,
    };
  }, []);

  const buildDappSectionData = useCallback(
    (data: IUniversalSearchResultItem[]) => {
      const googleSearchIndex = data.findIndex(
        (item) =>
          item.type === EUniversalSearchType.Dapp &&
          isGoogleSearchItem(item.payload?.dappId),
      );

      if (googleSearchIndex === -1) {
        return buildSectionData(data);
      }

      const googleSearchItem = data[googleSearchIndex];
      const otherResults = data.filter(
        (_, index) => index !== googleSearchIndex,
      );
      const slicedOtherResults = otherResults.slice(0, DEFAULT_SLICE_LIMIT);

      return {
        data,
        sliceData: [...slicedOtherResults, googleSearchItem],
        showMore: otherResults.length > DEFAULT_SLICE_LIMIT,
      };
    },
    [buildSectionData],
  );

  const buildSearchResultSections = useCallback(
    ({
      result,
      input,
      includeSettings,
    }: {
      result: IUniversalSearchBatchResult;
      input: string;
      includeSettings?: boolean;
    }): IUniversalSection[] => {
      const searchResultSections: IUniversalSection[] = [];

      if (result?.[EUniversalSearchType.Address]?.items?.length) {
        const data = result[EUniversalSearchType.Address]
          .items as IUniversalSearchResultItem[];
        searchResultSections.push({
          tabIndex: getUniversalSearchTabIndex(EUniversalSearchType.Address),
          type: EUniversalSearchType.Address,
          title: intl.formatMessage({
            id: ETranslations.global_universal_search_tabs_wallets,
          }),
          ...buildSectionData(data),
        });
      }

      // Stock listings are left to the stock section, as in the Market
      // detail selector.
      const tokenData = (result?.[EUniversalSearchType.V2MarketToken]?.items ??
        []) as IUniversalSearchResultItem[];
      const chainTokenData = tokenData.filter(
        (item) =>
          item.type === EUniversalSearchType.V2MarketToken &&
          isDetailSearchChainToken(item.payload),
      );
      if (chainTokenData.length) {
        const data = chainTokenData;
        searchResultSections.push({
          tabIndex: getUniversalSearchTabIndex(
            EUniversalSearchType.V2MarketToken,
          ),
          type: EUniversalSearchType.V2MarketToken,
          title: intl.formatMessage({
            id: ETranslations.global_universal_search_tabs_tokens,
          }),
          // The All preview is applied with the stock section.
          data,
        });
      }

      if (result?.[EUniversalSearchType.Perp]?.items?.length) {
        const data = result[EUniversalSearchType.Perp]
          .items as IUniversalSearchResultItem[];
        searchResultSections.push({
          tabIndex: getUniversalSearchTabIndex(EUniversalSearchType.Perp),
          type: EUniversalSearchType.Perp,
          title: intl.formatMessage({
            id: ETranslations.global_perp,
          }),
          ...buildSectionData(data),
        });
      }

      if (result?.[EUniversalSearchType.AccountAssets]?.items?.length) {
        const data = result[EUniversalSearchType.AccountAssets]
          .items as IUniversalSearchResultItem[];
        searchResultSections.push({
          tabIndex: getUniversalSearchTabIndex(
            EUniversalSearchType.AccountAssets,
          ),
          type: EUniversalSearchType.AccountAssets,
          title: intl.formatMessage({
            id: ETranslations.global_universal_search_tabs_my_assets,
          }),
          ...buildSectionData(data),
        });
      }

      if (result?.[EUniversalSearchType.Dapp]?.items?.length) {
        const data = result[EUniversalSearchType.Dapp]
          .items as IUniversalSearchResultItem[];
        searchResultSections.push({
          tabIndex: getUniversalSearchTabIndex(EUniversalSearchType.Dapp),
          type: EUniversalSearchType.Dapp,
          title: intl.formatMessage({
            id: ETranslations.global_universal_search_tabs_dapps,
          }),
          ...buildDappSectionData(data),
        });
      }

      if (result?.[EUniversalSearchType.HelpCenter]?.items?.length) {
        const data = result[EUniversalSearchType.HelpCenter]
          .items as IUniversalSearchResultItem[];
        searchResultSections.push({
          tabIndex: getUniversalSearchTabIndex(EUniversalSearchType.HelpCenter),
          type: EUniversalSearchType.HelpCenter,
          title: intl.formatMessage({
            id: ETranslations.settings_help_center,
          }),
          ...buildSectionData(data),
        });
      }

      if (includeSettings) {
        const settingsResults = platformEnv.isWeb ? [] : searchSettings(input);
        // Support already leads the results of a support search, so its
        // settings entry would only repeat it.
        const data: IUniversalSearchResultItem[] = isCustomerSupportQuery(input)
          ? settingsResults.filter(
              (item) => item.payload.id !== SETTINGS_CONTACT_US_ITEM_ID,
            )
          : settingsResults;
        if (data.length > 0) {
          searchResultSections.push({
            tabIndex: getUniversalSearchTabIndex(EUniversalSearchType.Settings),
            type: EUniversalSearchType.Settings,
            title: intl.formatMessage({
              id: ETranslations.global_settings,
            }),
            ...buildSectionData(data),
          });
        }
      }

      return searchResultSections.toSorted((a, b) => a.tabIndex - b.tabIndex);
    },
    [
      buildDappSectionData,
      buildSectionData,
      intl,
      isCustomerSupportQuery,
      searchSettings,
    ],
  );

  const mergeSearchResultSections = useCallback(
    (
      primarySections: IUniversalSection[],
      deferredSections: IUniversalSection[],
    ): IUniversalSection[] => {
      const sectionMap = new Map<number, IUniversalSection>();
      primarySections.forEach((section) => {
        sectionMap.set(section.tabIndex, section);
      });
      deferredSections.forEach((section) => {
        sectionMap.set(section.tabIndex, section);
      });
      return Array.from(sectionMap.values()).toSorted(
        (a, b) => a.tabIndex - b.tabIndex,
      );
    },
    [],
  );

  const logSearchAnalytics = useCallback(
    (input: string, searchResultSections: IUniversalSection[]) => {
      const filteredSections = searchResultSections.map((section) => ({
        type: section.type,
        count: section.data.filter(
          (item) =>
            !(
              item.type === EUniversalSearchType.Dapp &&
              isGoogleSearchItem(item.payload?.dappId)
            ),
        ).length,
      }));
      const resultCount = filteredSections.reduce((sum, s) => sum + s.count, 0);
      const exposedTypes = filteredSections
        .filter((s) => s.count > 0)
        .map((s) => `${getSearchTypeTrackingName(s.type)}:${s.count}`)
        .join(',');
      defaultLogger.universalSearch.search.universalSearchQuery({
        source,
        searchText: input,
        resultCount,
        exposedTypes,
      });
    },
    [source],
  );

  const isSearchResultStale = useCallback((input: string) => {
    return searchInputRef.current !== input;
  }, []);

  // The background results of the latest search, logged once the stock
  // search has answered too so its count is included, or once the results
  // stop waiting for it.
  const [pendingAnalytics, setPendingAnalytics] = useState<
    { input: string; run: number; sections: IUniversalSection[] } | undefined
  >(undefined);
  useEffect(() => {
    if (!pendingAnalytics) {
      return;
    }
    // A superseded run, including an earlier run of the same query that
    // answered late, is dropped so each search logs once.
    if (
      isSearchResultStale(pendingAnalytics.input) ||
      pendingAnalytics.run !== searchRunRef.current
    ) {
      setPendingAnalytics(undefined);
      return;
    }
    if (
      isStockSearchInScope &&
      stockWaitExpiredRun !== pendingAnalytics.run &&
      (stockQuery !== pendingAnalytics.input || stockResult.isLoading)
    ) {
      return;
    }
    setPendingAnalytics(undefined);
    logSearchAnalytics(
      pendingAnalytics.input,
      stockSection
        ? [...pendingAnalytics.sections, stockSection]
        : pendingAnalytics.sections,
    );
  }, [
    isSearchResultStale,
    isStockSearchInScope,
    logSearchAnalytics,
    pendingAnalytics,
    stockQuery,
    stockResult.isLoading,
    stockSection,
    stockWaitExpiredRun,
  ]);

  const handleTextChange = useDebouncedCallback(async (val: string) => {
    const input = val?.trim?.() || '';
    searchRunRef.current += 1;
    const run = searchRunRef.current;
    setSearchRun(run);
    // Late responses of a superseded run, even of the same query, are dropped
    // so they cannot overwrite this run's results or pending analytics.
    const isResponseStale = () =>
      !isSearchResponseCurrent({
        run,
        input,
        currentRun: searchRunRef.current,
        currentInput: searchInputRef.current,
      });
    setStockQuery(isStockSearchInScope ? input : '');
    if (input) {
      let primarySections: IUniversalSection[] = [];
      const searchParams = {
        input,
        networkId: activeAccount?.network?.id,
        accountId: activeAccount?.account?.id,
        indexedAccountId: activeAccount?.indexedAccount?.id,
        tokenListCache: shouldUseTokensCacheData
          ? allTokenList?.tokens
          : undefined,
        tokenListCacheMap: shouldUseTokensCacheData
          ? allTokenListMap
          : undefined,
        // PR-3 D2=B1 (tokenList cells full-delete): the UI no longer threads the
        // home `aggregateTokensListMapAtom`. The BG
        // `universalSearchOfAccountAssets` SELF-DERIVES the scoped owned
        // sub-token list map for the searched owner (via
        // `serviceToken.getLocalAggregateTokenListMap`) when this is absent, so
        // aggregate sub-token (contract-address) matching is preserved.
        aggregateTokenListCacheMap: undefined,
      };
      // Requested alongside the other rounds and kept as soon as it lands.
      let helpCenterResult: IUniversalSearchBatchResult = {};
      const helpCenterRequest = shouldIncludeHelpCenter
        ? backgroundApiProxy.serviceUniversalSearch
            .universalSearchOfHelpCenter({ input })
            .then((helpCenter) => {
              helpCenterResult = {
                [EUniversalSearchType.HelpCenter]: helpCenter,
              };
            })
            .catch((error) => {
              console.error('[universalSearch] help center failed', error);
            })
        : undefined;
      const helpCenterDeadline = helpCenterRequest
        ? timerUtils.wait(HELP_CENTER_RESULT_WAIT_MS)
        : undefined;
      let paintedSections: IUniversalSection[] = [];
      let searchFailed = false;
      try {
        // Skip the primary round entirely when the active scope excludes all
        // primary categories (e.g. browser search scoped to `[Dapp]`).
        if (effectivePrimaryTypes.length > 0) {
          const primaryResult =
            await backgroundApiProxy.serviceUniversalSearch.universalSearch({
              ...searchParams,
              searchTypes: effectivePrimaryTypes,
            });
          if (isResponseStale()) {
            return;
          }

          primarySections = buildSearchResultSections({
            result: primaryResult,
            input,
          });

          // Skip the early partial paint when a deferred preset tab is active,
          // so we never render a `done` state that is missing the preset
          // section (OK-56756). The merged paint below then lands on the preset
          // tab directly instead of falling back to "All" (which shows market).
          if (primarySections.length > 0 && !deferDonePaintUntilPresetReady) {
            setSections(primarySections);
            setSearchStatus(ESearchStatus.done);
          }
        }

        // Mirror the primary round's length guard: skip the deferred bg call
        // when no deferred categories are in scope. Settings is injected
        // client-side via buildSearchResultSections, so still run when it is in
        // scope (the bg call returns empty for an out-of-scope searchTypes set).
        let deferredSections: IUniversalSection[] = [];
        if (effectiveDeferredTypes.length > 0 || shouldIncludeSettings) {
          const deferredResult =
            await backgroundApiProxy.serviceUniversalSearch.universalSearch({
              ...searchParams,
              searchTypes: effectiveDeferredTypes,
            });
          if (isResponseStale()) {
            return;
          }

          deferredSections = buildSearchResultSections({
            result: deferredResult,
            input,
            includeSettings: shouldIncludeSettings,
          });
        }
        paintedSections = mergeSearchResultSections(
          primarySections,
          deferredSections,
        );
      } catch (error) {
        if (isResponseStale()) {
          return;
        }
        console.error('[universalSearch] search failed', error);
        searchFailed = true;
        paintedSections = primarySections;
      }
      if (helpCenterRequest && helpCenterDeadline) {
        // Show what is ready; an empty set keeps the skeleton rather than
        // flashing "No results" before the articles arrive.
        if (paintedSections.length > 0) {
          setSections(paintedSections);
          setSearchStatus(ESearchStatus.done);
        }
        // Only the wait past the other rounds is capped: a response that has
        // already landed is used even when the budget has run out.
        await Promise.race([helpCenterRequest, helpCenterDeadline]);
        if (isResponseStale()) {
          return;
        }
        paintedSections = mergeSearchResultSections(
          paintedSections,
          buildSearchResultSections({ result: helpCenterResult, input }),
        );
      }
      setSections(paintedSections);
      setSearchStatus(ESearchStatus.done);

      const shownSections = isCustomerSupportQuery(input)
        ? [customerSupportSection, ...paintedSections]
        : paintedSections;
      // A failed search with nothing to show is not logged as a query.
      if (!searchFailed || shownSections.length > 0) {
        setPendingAnalytics({ input, run, sections: shownSections });
      }
    } else {
      setSections([]);
      searchInputRef.current = '';
      setSearchStatus(ESearchStatus.init);
    }
  }, SEARCH_DEBOUNCE_MS);

  const handleChangeText = useCallback((val: string) => {
    console.log('[universalSearch] handleChangeText');
    setSearchValue(val); // Update search value state immediately
    searchInputRef.current = val.trim();
    if (val.trim()) {
      setSearchStatus(ESearchStatus.loading);
    } else {
      setSections([]);
      setStockQuery('');
      setSearchStatus(ESearchStatus.init);
    }
  }, []);

  const handleSearchTextFill = useCallback(
    (text: string) => {
      setSearchValue(text);
      searchInputRef.current = text.trim();
      // Set loading status to show skeleton screen
      setSearchStatus(ESearchStatus.loading);
      // Trigger search with the filled text
      void handleTextChange(text);
    },
    [handleTextChange],
  );

  // The run whose "Look up by address" row was pressed, and whether its
  // address check has answered, with or without accounts.
  const [addressLookup, setAddressLookup] = useState<{
    run: number;
    isAnswered?: boolean;
  }>();
  const isMountedRef = useIsMounted();
  // Only a press on the row runs this. The text was withheld as a possible
  // private key, so nothing here logs it or saves it to recent searches.
  const handleAddressLookUp = useCallback(async () => {
    const input = searchInputRef.current;
    const run = searchRunRef.current;
    // An answer for text that changed after the press, or for a search that
    // was closed, is dropped.
    const isStale = () =>
      !isMountedRef.current ||
      run !== searchRunRef.current ||
      input !== searchInputRef.current;
    setAddressLookup({ run });
    try {
      const result =
        await backgroundApiProxy.serviceUniversalSearch.searchUrlAccount({
          input,
          networkId: activeAccount?.network?.id,
          isHex64AddressLookup: true,
        });
      if (isStale()) return;
      setSections(
        buildSearchResultSections({
          result: { [EUniversalSearchType.Address]: result },
          input,
        }),
      );
      setAddressLookup({ run, isAnswered: true });
    } catch (error) {
      // The failure is shown here, once, and not for a stale answer. The check
      // runs on the device, so the toast names no network request.
      errorToastUtils.toastIfErrorDisable(error);
      if (isStale()) return;
      setAddressLookup(undefined);
      Toast.error({
        title: intl.formatMessage({
          id: ETranslations.token_selector_search_failed__title,
        }),
      });
    }
  }, [
    activeAccount?.network?.id,
    buildSearchResultSections,
    intl,
    isMountedRef,
  ]);

  const filterSections = useMemo(() => {
    if (isInAllTab) {
      const sectionsWithSliceData = displaySections.flatMap((i) => {
        if (isAddressMatched && isMarketSection(i.tabIndex)) {
          // Previewed after filtering, so rows left out take no slot.
          const rows = i.data.filter(isTokenListed);
          if (!rows.length && !cardToken) {
            return [];
          }
          return [
            {
              ...i,
              data: rows.slice(0, MARKET_PREVIEW_LIMIT),
              showMore: rows.length > MARKET_PREVIEW_LIMIT,
            },
          ];
        }
        return [{ ...i, data: i.sliceData ?? i.data }];
      });

      // When focused in Market tab, prioritize Stocks, then Tokens, then Perps.
      let resultSections = isFocusInMarketTab
        ? prioritizeMarketFocusedSections(sectionsWithSliceData, {
            stocks: STOCK_TAB_INDEX,
            market: MARKET_TAB_INDEX,
            perp: PRIORITIZED_SECONDARY_TAB_INDEX,
          })
        : sectionsWithSliceData;
      if (addressToken) {
        // Tokens arrive in the first search round, so with them on top the
        // later rounds only add below them.
        resultSections = sortBy(
          resultSections,
          (section) => !isMarketSection(section.tabIndex),
        );
      }
      return showsCustomerSupport
        ? [customerSupportSection, ...resultSections]
        : resultSections;
    }
    return displaySections.filter((i) => i.title === activeTab);
  }, [
    activeTab,
    addressToken,
    cardToken,
    customerSupportSection,
    displaySections,
    isAddressMatched,
    isFocusInMarketTab,
    isInAllTab,
    isTokenListed,
    showsCustomerSupport,
  ]);

  // Searches that cover stocks or tokens follow the Market detail selector on
  // both desktop and mobile: its skeleton under a tab bar that already shows
  // All, its Stocks, Tokens and All lists, and a fixed 10px under the tab bar.
  const isMarketSearch =
    isStockSearchInScope ||
    allowedSearchTypeSet.has(EUniversalSearchType.V2MarketToken);
  const renderSectionHeader = useCallback(
    ({ section }: { section: IUniversalSection }) => {
      return (
        <YStack bg="$bgApp">
          <XStack h="$9" ai="center">
            <SizableText px="$5" size="$headingSm" color="$textSubdued">
              {section.title}
            </SizableText>
          </XStack>
        </YStack>
      );
    },
    [],
  );

  const renderRecommendSectionHeader = useCallback(
    ({ section }: { section: IUniversalSection }) => {
      return (
        <YStack bg="$bgApp">
          <XStack h="$9" ai="center">
            <SizableText px="$5" size="$headingSm" color="$textSubdued">
              {section.title}
            </SizableText>
          </XStack>
          {isMarketSection(section.tabIndex) ? (
            <MarketTableHeader tableLayout={tableLayout} />
          ) : null}
        </YStack>
      );
    },
    [tableLayout],
  );

  const pressMarketItem = useUniversalSearchMarketPress({
    source,
    getSearchInput,
  });
  const handleStockRowPress = useCallback(
    (stock: IMarketStockPublicItem) => {
      pressMarketItem(toUniversalSearchStockItem(stock));
    },
    [pressMarketItem],
  );
  const { itemByTokenId } = selectorTokens;
  const handleTokenRowPress = useCallback(
    (token: IMarketToken) => {
      const item = itemByTokenId.get(token.id);
      if (item) {
        pressMarketItem(item);
      }
    },
    [itemByTokenId, pressMarketItem],
  );

  const stocksTabTitle = useMemo(
    () => intl.formatMessage({ id: ETranslations.perps_token_selector_stocks }),
    [intl],
  );
  const tokensTabTitle = useMemo(
    () =>
      intl.formatMessage({
        id: ETranslations.global_universal_search_tabs_tokens,
      }),
    [intl],
  );
  const isInStocksTab = activeTab === stocksTabTitle;
  const isInTokensTab = activeTab === tokensTabTitle;
  // Stocks list every page where they are the only results.
  const isLoneStockSection =
    stockResult.items.length > 0 &&
    displaySections.every(
      (section) =>
        section.tabIndex === STOCK_TAB_INDEX || section.data.length === 0,
    );
  // All pages through the selector's scroll hook when stocks stand alone.
  const handleMarketAllScroll = useStockLoadMoreOnScrollEnd(
    stockResult,
    isInAllTab && isLoneStockSection,
  );
  const {
    isError: isStockError,
    isLoadingMore: isLoadingMoreStocks,
    isLoadMoreError: isLoadMoreStocksError,
    loadMore: loadMoreStocks,
    refresh: refreshStocks,
  } = stockResult;

  const renderSectionFooter = useCallback(
    ({ section }: { section: IUniversalSection }) => {
      if (isInAllTab && section.showMore) {
        return (
          <ListItem
            testID={UniversalSearchTestIDs.showMoreBtn}
            onPress={() => {
              handleTabPress(section.title);
            }}
          >
            <XStack ai="center" gap="$2">
              <SizableText size="$bodyMdMedium" color="$textSubdued">
                {intl.formatMessage({
                  id: ETranslations.global_show_more,
                })}
              </SizableText>
              <Icon
                name="ChevronRightSmallOutline"
                size="$4"
                color="$iconSubdued"
              />
            </XStack>
          </ListItem>
        );
      }
      return null;
    },
    [handleTabPress, intl, isInAllTab],
  );

  const renderItem = useCallback(
    ({ item }: { item: IUniversalSearchResultItem }) => {
      switch (item.type) {
        case EUniversalSearchType.Address:
          return (
            <UniversalSearchAddressItem
              item={item}
              contextNetworkId={activeAccount?.network?.id}
              getSearchInput={getSearchInput}
              source={source}
            />
          );
        // Trending results use these rows; the type tabs
        // render through the Market selector's lists.
        case EUniversalSearchType.MarketStock:
        case EUniversalSearchType.V2MarketToken:
          return (
            <UniversalSearchV2MarketTokenItem
              item={item}
              isTrending={searchStatus === ESearchStatus.init}
              getSearchInput={getSearchInput}
              source={source}
              tableLayout={tableLayout}
            />
          );
        case EUniversalSearchType.AccountAssets:
          return (
            <UniversalSearchAccountAssetItem
              item={item}
              allAggregateTokenMap={allAggregateTokenMap}
              getSearchInput={getSearchInput}
              source={source}
            />
          );
        case EUniversalSearchType.Dapp:
          return (
            <UniversalSearchDappItem
              item={item}
              getSearchInput={getSearchInput}
              source={source}
            />
          );
        case EUniversalSearchType.Perp:
          return (
            <UniversalSearchPerpItem
              item={item}
              getSearchInput={getSearchInput}
              source={source}
            />
          );
        case EUniversalSearchType.Settings:
          return (
            <UniversalSearchSettingsItem
              item={item}
              getSearchInput={getSearchInput}
              source={source}
            />
          );
        case EUniversalSearchType.HelpCenter:
          return (
            <UniversalSearchHelpCenterItem
              item={item}
              getSearchInput={getSearchInput}
              source={source}
            />
          );
        case EUniversalSearchType.CustomerSupport:
          return (
            <UniversalSearchCustomerSupportItem
              item={item}
              getSearchInput={getSearchInput}
              source={source}
            />
          );
        default:
          return null;
      }
    },
    [
      activeAccount?.network?.id,
      searchStatus,
      allAggregateTokenMap,
      getSearchInput,
      source,
      tableLayout,
    ],
  );

  const keyExtractor = useCallback(
    (item: IUniversalSearchResultItem, index: number): string => {
      const { type, payload } = item;
      switch (type) {
        case EUniversalSearchType.Address:
          return `${type}-${
            payload.account?.id ??
            payload.indexedAccount?.id ??
            payload.wallet?.id ??
            index
          }-${payload.network?.id ?? ''}`;
        case EUniversalSearchType.MarketStock:
          return `${type}-stock:${payload.stockId}`;
        case EUniversalSearchType.V2MarketToken:
          return isMarketSearchStockListing(payload)
            ? `${type}-stock:${payload.stockId}`
            : `${type}-${payload.address ?? payload.symbol}-${index}`;
        case EUniversalSearchType.AccountAssets:
          return `${type}-${
            payload.token.address ?? payload.token.symbol
          }-${index}`;
        case EUniversalSearchType.Dapp:
          return `${type}-${payload.dappId ?? index}`;
        case EUniversalSearchType.Perp:
          return `${type}-${payload.name}-${index}`;
        case EUniversalSearchType.Settings:
          return `${type}-${payload.title}-${index}`;
        case EUniversalSearchType.HelpCenter:
          return `${type}-${payload.id}`;
        case EUniversalSearchType.CustomerSupport:
          return type;
        default:
          return String(index);
      }
    },
    [],
  );

  // The selector's 10px between its search field and its tabs.
  const searchBarGap = isMarketSearch ? '$2.5' : '$2';
  const loadingTabTitles = useMemo(() => [tabTitles[0]], [tabTitles]);
  const loadingFocusedTab = useSharedValue(tabTitles[0]);

  // All builds its stock and token sections from the Market detail
  // selector's own All sections (desktop or mobile), so both entries share
  // one implementation; the other result types follow with the same titles.
  // Every All section's Show more, like the selector's stock and token ones.
  const ShowMoreButton = useMobileListOwner
    ? MobileMarketSearchShowMoreButton
    : MarketSearchShowMoreButton;
  const tokenCard = useMemo(
    () =>
      cardToken ? (
        <UniversalSearchTokenCard item={cardToken} onPress={pressMarketItem} />
      ) : null,
    [cardToken, pressMarketItem],
  );
  const renderMarketAll = useCallback(() => {
    const stockLoadMore = isLoneStockSection
      ? {
          isLoadingMore: isLoadingMoreStocks,
          isLoadMoreError: isLoadMoreStocksError,
          onRetry: () => void loadMoreStocks(),
        }
      : undefined;
    const getStockProps = (section: IUniversalSection) => ({
      items: stockResult.items.slice(0, section.data.length),
      isError: isStockError,
      showMore: Boolean(section.showMore),
      onShowMore: () => handleTabPress(section.title),
      onRetry: () => void refreshStocks(),
      onPress: handleStockRowPress,
      loadMore: stockLoadMore,
    });
    // Any other result type: its own rows under the selector's Show more.
    const renderOtherRows = (section: IUniversalSection) => (
      <>
        {section.data.map((item, index) => (
          <Fragment key={keyExtractor(item, index)}>
            {renderItem({ item })}
          </Fragment>
        ))}
        {section.showMore ? (
          <ShowMoreButton
            testID={UniversalSearchTestIDs.showMoreBtn}
            onPress={() => handleTabPress(section.title)}
          />
        ) : null}
      </>
    );

    if (useMobileListOwner) {
      return (
        <MobileMarketSearchAllList
          sections={filterSections.map((section) => {
            let body: ReactNode;
            if (isStockSection(section.tabIndex)) {
              body = (
                <MobileMarketSearchStockRows
                  {...getStockProps(section)}
                  tableLayout={tableLayout}
                />
              );
            } else if (isMarketSection(section.tabIndex)) {
              body = (
                <MobileMarketSearchTokenRows
                  entries={listedTokens.entries.slice(0, section.data.length)}
                  showMore={Boolean(section.showMore)}
                  onShowMore={() => handleTabPress(section.title)}
                  onPress={pressMarketItem}
                  tableLayout={tableLayout}
                  showTradeButton={Boolean(addressToken)}
                />
              );
            } else {
              body = renderOtherRows(section);
            }
            return {
              key: String(section.tabIndex),
              title: section.title,
              header: (
                <>
                  {isMarketSection(section.tabIndex) ? tokenCard : null}
                  {tableLayout &&
                  (isStockSection(section.tabIndex) ||
                    isMarketSection(section.tabIndex)) ? (
                    <MarketTableHeader
                      tableLayout
                      showRank={false}
                      metric={
                        isStockSection(section.tabIndex)
                          ? 'marketCap'
                          : 'liquidity'
                      }
                      changeTitle={
                        isStockSection(section.tabIndex) ? 'change' : '24h'
                      }
                      showTradeButton={
                        isMarketSection(section.tabIndex) &&
                        Boolean(addressToken)
                      }
                    />
                  ) : null}
                </>
              ),
              body,
            };
          })}
          onScroll={handleMarketAllScroll}
        />
      );
    }

    return (
      <ScrollView
        flex={1}
        contentContainerStyle={{
          paddingBottom: TOKEN_SELECTOR_LIST_PADDING_BOTTOM,
        }}
        onScroll={handleMarketAllScroll}
        scrollEventThrottle={64}
        keyboardShouldPersistTaps="handled"
      >
        {filterSections.map((section, sectionIndex) => {
          let content: ReactNode;
          if (isStockSection(section.tabIndex)) {
            content = (
              <MarketSearchStockSection
                {...getStockProps(section)}
                headerBg="$bgApp"
              />
            );
          } else if (isMarketSection(section.tabIndex)) {
            content = (
              <MarketSearchTokenSection
                showTradeButton={Boolean(addressToken)}
                items={listedTokens.tokens.slice(0, section.data.length)}
                showMore={Boolean(section.showMore)}
                onShowMore={() => handleTabPress(section.title)}
                onPress={handleTokenRowPress}
                headerBg="$bgApp"
              />
            );
          } else {
            content = (
              <YStack>
                <MarketSearchSectionTitle title={section.title} bg="$bgApp" />
                {renderOtherRows(section)}
              </YStack>
            );
          }
          return (
            <Fragment key={section.tabIndex}>
              {sectionIndex > 0 ? (
                <Stack h={TOKEN_SELECTOR_SEARCH_SECTION_GAP} />
              ) : null}
              {content}
            </Fragment>
          );
        })}
      </ScrollView>
    );
  }, [
    filterSections,
    useMobileListOwner,
    tableLayout,
    handleMarketAllScroll,
    handleStockRowPress,
    handleTabPress,
    handleTokenRowPress,
    isLoadMoreStocksError,
    isLoadingMoreStocks,
    isLoneStockSection,
    isStockError,
    keyExtractor,
    loadMoreStocks,
    pressMarketItem,
    refreshStocks,
    renderItem,
    ShowMoreButton,
    addressToken,
    listedTokens,
    tokenCard,
    stockResult.items,
  ]);

  const renderResult = useCallback(() => {
    const noResultsComponent = (
      <Empty
        illustration="QuestionMark"
        title={intl.formatMessage({
          id: ETranslations.global_no_results,
        })}
        description={intl.formatMessage({
          id: ETranslations.global_search_no_results_desc,
        })}
      />
    );

    switch (resultStatus) {
      case ESearchStatus.init:
        if (isTravelMode) {
          return noResultsComponent;
        }
        return (
          <SectionList
            stickySectionHeadersEnabled
            renderSectionHeader={renderRecommendSectionHeader}
            sections={recommendSections}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            ListHeaderComponent={
              <RecentSearched
                filterTypes={filterTypes}
                onSearchTextFill={handleSearchTextFill}
              />
            }
            ListEmptyComponent={
              shouldIncludeMarketTrending ? <ListEmptyComponent /> : null
            }
            estimatedItemSize="$16"
            ListFooterComponent={<Stack h="$16" />}
            keyboardShouldPersistTaps="handled"
          />
        );

      case ESearchStatus.loading: {
        // Support does not wait for the background rounds: when the search
        // lands on All, a support query shows it above the skeleton, where
        // the finished list puts it.
        let loadingSupport: ReactNode = null;
        if (showsCustomerSupport && initialTabName === tabTitles[0]) {
          const section = customerSupportSection;
          let sectionTitle: ReactNode;
          if (!isMarketSearch) {
            sectionTitle = renderSectionHeader({ section });
          } else if (useMobileListOwner) {
            sectionTitle = (
              <MobileMarketSearchSectionTitle title={section.title} />
            );
          } else {
            sectionTitle = (
              <MarketSearchSectionTitle title={section.title} bg="$bgApp" />
            );
          }
          loadingSupport = (
            <YStack pt={isMarketSearch ? '$2.5' : undefined}>
              {sectionTitle}
              {section.data.map((item, index) => (
                <Fragment key={keyExtractor(item, index)}>
                  {renderItem({ item })}
                </Fragment>
              ))}
            </YStack>
          );
        }
        if (isMarketSearch) {
          return (
            <>
              <TabBar
                key="search-tabs-loading"
                scrollable
                tabNames={loadingTabTitles}
                onTabPress={noop}
                focusedTab={loadingFocusedTab}
              />
              {loadingSupport}
              {useMobileListOwner ? (
                <MobileSelectorSearchSkeleton tableLayout={tableLayout} />
              ) : (
                <SearchResultsSkeleton />
              )}
            </>
          );
        }
        return (
          <>
            {loadingSupport}
            <YStack px="$5" pt="$5">
              <SkeletonItem />
              <SkeletonItem />
              <SkeletonItem />
            </YStack>
          </>
        );
      }

      case ESearchStatus.done: {
        // Bare 32-byte hex that matched nothing on the device offers a lookup
        // by address in place of the empty state, until that has answered.
        const lookupAddress = searchValue.trim();
        const isAddressLookupRun = addressLookup?.run === searchRun;
        const isLookupAnswered = Boolean(
          isAddressLookupRun && addressLookup?.isAnswered,
        );
        const emptyComponent =
          !isTravelMode &&
          effectiveDeferredTypes.includes(EUniversalSearchType.Address) &&
          isHex64KeyFormat(lookupAddress) &&
          !isLookupAnswered ? (
            <UniversalSearchAddressLookup
              address={lookupAddress}
              isLookingUp={isAddressLookupRun}
              onLookUp={handleAddressLookUp}
            >
              {/* The text may be a transaction hash, which the app cannot look
                  up: a press on this row asks, and then searches the web. */}
              {effectiveDeferredTypes.includes(EUniversalSearchType.Dapp) ? (
                <UniversalSearchDappItem
                  item={{
                    type: EUniversalSearchType.Dapp,
                    payload: {
                      dappId: SEARCH_ITEM_ID,
                      name: `${intl.formatMessage({
                        id: ETranslations.explore_search_placeholder,
                      })} "${lookupAddress}"`,
                      url: uriUtils.buildGoogleSearchUrl(lookupAddress),
                      logo: GOOGLE_LOGO_URL,
                      description: '',
                      networkIds: [],
                      tags: [],
                    },
                  }}
                  getSearchInput={getSearchInput}
                  source={source}
                  hex64WebSearchText={lookupAddress}
                />
              ) : null}
            </UniversalSearchAddressLookup>
          ) : (
            noResultsComponent
          );
        let content: ReactNode;
        if (isMarketSearch && isInStocksTab && stockResult.items.length > 0) {
          content = !useMobileListOwner ? (
            <UniversalSearchStockTab
              result={stockResult}
              onPress={pressMarketItem}
            />
          ) : (
            // Mobile lists carry no column header, so the tab keeps its
            // section title like the other type tabs.
            <MobileSelectorStockTable
              result={stockResult}
              onItemPress={handleStockRowPress}
              tableLayout={tableLayout}
              listHeader={
                tableLayout ? (
                  <YStack>
                    <MobileMarketSearchSectionTitle title={stocksTabTitle} />
                    <MarketTableHeader
                      tableLayout
                      showRank={false}
                      metric="marketCap"
                      changeTitle="change"
                    />
                  </YStack>
                ) : (
                  <MobileMarketSearchSectionTitle title={stocksTabTitle} />
                )
              }
            />
          );
        } else if (
          isMarketSearch &&
          isInTokensTab &&
          selectorTokens.tokens.length > 0
        ) {
          content = !useMobileListOwner ? (
            <UniversalSearchTokenTab
              tokens={tokensTabTokens.tokens}
              itemByTokenId={selectorTokens.itemByTokenId}
              onPress={pressMarketItem}
              showTradeButton={Boolean(addressToken)}
            />
          ) : (
            <MobileMarketSearchTokenList
              entries={tokensTabTokens.entries}
              onPress={pressMarketItem}
              tableLayout={tableLayout}
              showTradeButton={Boolean(addressToken)}
              listHeader={
                tableLayout ? (
                  <YStack>
                    <MobileMarketSearchSectionTitle title={tokensTabTitle} />
                    <MarketTableHeader
                      tableLayout
                      showRank={false}
                      showTradeButton={Boolean(addressToken)}
                    />
                  </YStack>
                ) : (
                  <YStack>
                    <MobileMarketSearchSectionTitle title={tokensTabTitle} />
                    {tokenCard}
                  </YStack>
                )
              }
            />
          );
        } else if (isMarketSearch && isInAllTab && filterSections.length > 0) {
          content = renderMarketAll();
        } else {
          content = (
            <SectionList
              key={`search-results-${isInAllTab ? 'all' : activeTab}`}
              // In a stock or token search this list only serves a single-type
              // tab, whose section title just repeats the tab name, so it
              // scrolls away.
              stickySectionHeadersEnabled={!isMarketSearch}
              sections={filterSections}
              renderSectionHeader={renderSectionHeader}
              renderSectionFooter={renderSectionFooter}
              ListEmptyComponent={emptyComponent}
              renderItem={renderItem}
              keyExtractor={keyExtractor}
              estimatedItemSize="$16"
              ListFooterComponent={<Stack h="$16" />}
              keyboardShouldPersistTaps="handled"
            />
          );
        }
        if (isLookupAnswered && filterSections.length > 0) {
          content = (
            <>
              <UniversalSearchNotSearchedLine />
              {content}
            </>
          );
        }
        return (
          <>
            {visibleTabTitles.length > 1 || isMarketSearch ? (
              <TabBar
                key="search-tabs-done"
                scrollable
                tabNames={visibleTabTitles}
                onTabPress={handleTabPress}
                focusedTab={focusedTab}
              />
            ) : null}
            {isMarketSearch ? (
              // Every tab keeps the selector's fixed 10px under the tab bar;
              // only the list below it scrolls.
              <YStack flex={1} pt="$2.5">
                {content}
              </YStack>
            ) : (
              content
            )}
          </>
        );
      }
      default:
        break;
    }
  }, [
    resultStatus,
    isTravelMode,
    renderSectionHeader,
    renderRecommendSectionHeader,
    recommendSections,
    renderItem,
    keyExtractor,
    filterTypes,
    handleSearchTextFill,
    visibleTabTitles,
    handleTabPress,
    focusedTab,
    isInAllTab,
    activeTab,
    filterSections,
    renderSectionFooter,
    intl,
    shouldIncludeMarketTrending,
    isMarketSearch,
    loadingTabTitles,
    loadingFocusedTab,
    useMobileListOwner,
    tableLayout,
    isInStocksTab,
    isInTokensTab,
    stockResult,
    selectorTokens.tokens,
    selectorTokens.itemByTokenId,
    tokensTabTokens,
    addressToken,
    tokenCard,
    pressMarketItem,
    stocksTabTitle,
    tokensTabTitle,
    renderMarketAll,
    handleStockRowPress,
    showsCustomerSupport,
    initialTabName,
    tabTitles,
    customerSupportSection,
    searchValue,
    addressLookup,
    searchRun,
    effectiveDeferredTypes,
    handleAddressLookUp,
    getSearchInput,
    source,
  ]);

  return (
    <Page>
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.global_search })}
      />
      <Page.Body onLayout={platformEnv.isNative ? onListLayout : undefined}>
        <View px="$5" pb={searchBarGap}>
          <SearchBar
            autoFocus
            testID={UniversalSearchTestIDs.searchBar}
            value={searchValue}
            containerProps={
              searchBarGlassActive
                ? LIQUID_GLASS_SEARCH_BAR_CONTAINER_PROPS
                : undefined
            }
            py={searchBarGlassActive ? '$2' : undefined}
            placeholder={intl.formatMessage({ id: searchPlaceholderId })}
            onSearchTextChange={handleTextChange}
            onChangeText={handleChangeText}
          />
        </View>
        {renderResult()}
      </Page.Body>
    </Page>
  );
}

const UniversalSearchWithHomeTokenListProvider = ({
  route,
  navigation,
}: IPageScreenProps<
  IUniversalSearchParamList,
  EUniversalSearchPages.UniversalSearch
>) => {
  const { activeAccount } = useActiveAccount({ num: 0 });

  // Stabilize the fallback reference: getDefaultFilterTypes() returns a fresh
  // array, so computing it inline in the prop would rebuild the downstream
  // allowedSearchTypeSet memo (and its dependents) on every wrapper re-render.
  const routeFilterTypes = route?.params?.filterTypes;
  const source = route?.params?.source ?? EUniversalSearchSource.Unknown;
  const filterTypes = useMemo(
    () => routeFilterTypes || getDefaultFilterTypes(),
    [routeFilterTypes],
  );
  // The route opens at the Market selector's width for its stock and token
  // tables; a search without either (the Discovery dApp search) keeps the
  // regular modal width.
  const hasMarketResults = filterTypes.some(
    (type) =>
      type === EUniversalSearchType.MarketStock ||
      type === EUniversalSearchType.V2MarketToken,
  );
  useLayoutEffect(() => {
    if (!hasMarketResults) {
      navigation.setOptions({
        modalContentMaxWidth: DEFAULT_MODAL_CONTENT_MAX_WIDTH,
      });
    }
  }, [hasMarketResults, navigation]);

  return (
    <HomeTokenListProviderMirrorWrapper
      accountId={activeAccount?.account?.id ?? ''}
    >
      <UniversalSearch
        filterTypes={filterTypes}
        initialTab={route?.params?.initialTab}
        source={source}
      />
    </HomeTokenListProviderMirrorWrapper>
  );
};

const UniversalSearchWithProvider = (
  params: IPageScreenProps<
    IUniversalSearchParamList,
    EUniversalSearchPages.UniversalSearch
  >,
) => (
  <AccountSelectorProviderMirror
    config={{
      sceneName: EAccountSelectorSceneName.home,
      sceneUrl: '',
    }}
    enabledNum={[0]}
  >
    <MarketWatchListProviderMirrorV2
      storeName={EJotaiContextStoreNames.marketWatchListV2}
    >
      <MarketWatchListProviderMirror
        storeName={EJotaiContextStoreNames.marketWatchList}
      >
        <DiscoveryBrowserProviderMirror>
          <UniversalSearchProviderMirror
            storeName={EJotaiContextStoreNames.universalSearch}
          >
            <UniversalSearchWithHomeTokenListProvider {...params} />
          </UniversalSearchProviderMirror>
        </DiscoveryBrowserProviderMirror>
      </MarketWatchListProviderMirror>
    </MarketWatchListProviderMirrorV2>
  </AccountSelectorProviderMirror>
);

export default UniversalSearchWithProvider;
