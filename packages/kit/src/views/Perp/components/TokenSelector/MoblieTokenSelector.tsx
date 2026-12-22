import {
  createRef,
  memo,
  startTransition,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useHeaderHeight } from '@react-navigation/elements';
import { useIntl } from 'react-intl';

import {
  type IListViewRef,
  ListView,
  Page,
  SizableText,
  Spinner,
  Stack,
  XStack,
  YStack,
  useIsOverlayPage,
  usePageMounted,
  useSafeAreaInsets,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  ScrollableFilterBar,
  useScrollableFilterBar,
} from '@onekeyhq/kit/src/components/ScrollableFilterBar';
import { TradingTabs } from '@onekeyhq/kit/src/components/TradingTabs';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  usePerpsAllAssetCtxsByDex,
  usePerpsTokenSearchAliasesAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { prewarmPerpsTokenSelectorImages } from '@onekeyhq/kit/src/utils/coldStartImagePreload';
import {
  type ISpotAssetCtxsMap,
  spotAssetCtxsMapAtom,
  usePerpTokenSelectorConfigPersistAtom,
  usePerpTokenSelectorTabsAtom,
  usePerpsActiveAccountAtom,
  usePerpsFavoritesOrderPersistAtom,
  useSpotExternalMarketCapsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { toCtxIndex } from '@onekeyhq/shared/src/utils/perpsDexUtils';
import {
  compareSpotMarketCapValues,
  getSpotMarketCapValue,
  getSpotTokenDisplayName,
  getTokenSubtitle,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type {
  IPerpTokenSelectorConfig,
  IPerpTokenSortField,
  IPerpsAssetCtx,
  IPerpsUniverse,
  ISpotUniverse,
} from '@onekeyhq/shared/types/hyperliquid';
import {
  DEFAULT_PERP_TOKEN_ACTIVE_TAB,
  DEFAULT_PERP_TOKEN_SORT_DIRECTION,
  DEFAULT_PERP_TOKEN_SORT_FIELD,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';

import {
  usePerpActiveTabValidation,
  usePerpTokenSelector,
  usePerpsFavorites,
} from '../../hooks';
import { usePerpsTradingUiMode } from '../../hooks/usePerpsTradingUiMode';
import { useTokenSelectorSpotQuotes } from '../../hooks/usePerpTokenSelector';
import {
  usePerpTokenSelectorOpenAnalytics,
  usePerpTokenSelectorSelection,
} from '../../hooks/usePerpTokenSelectorSelection';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { PerpsProviderMirror } from '../../PerpsProviderMirror';
import {
  getTokenSelectorFavoriteItems,
  getTokenSelectorFavoriteSortEntry,
  getTokenSelectorListItemKey,
  sortTokenSelectorFavoriteItems,
} from '../../utils/tokenSelectorFavorites';
import { getCachedPerpsTokenSelectorInitialList } from '../../utils/tokenSelectorInitialListCache';
import {
  markTokenSelectorPerfMeasure,
  startTokenSelectorPerfMeasure,
} from '../../utils/tokenSelectorPerf';
import {
  buildPerpTokenSelectorCategoryTabs,
  buildPerpTokenSelectorTabs,
  buildPrimaryTabs,
  capturePerpTokenSelectorFrozenSort,
  filterPerpTokenSelectorSpotItemsBySearch,
  filterPerpTokenSelectorSpotItemsByVolume,
  getNextPerpTokenSelectorActiveTabConfig,
  getNextPerpTokenSelectorSortConfig,
  getPerpTokenSelectorDynamicTabItems,
  getPerpTokenSelectorFallbackTabId,
  getPerpTokenSelectorPrimaryTabId,
  getPerpTokenSelectorSortAssetCtxsByDex,
  getSpotTokenSelectorVolume24h,
  isPerpTokenSelectorDynamicTabUserSort,
  isPerpTokenSelectorFavoritesTab,
  isPerpTokenSelectorFavoritesTabUserSort,
  isPerpTokenSelectorPerpsTab,
  isPerpTokenSelectorSortFieldActive,
  isPerpTokenSelectorSpotTab,
} from '../../utils/tokenSelectorTabs';

import { FavoritesEmptyState } from './FavoritesEmptyState';
import { PerpNativeTokenSelectorList } from './PerpNativeTokenSelectorList';
import {
  type ITokenSelectorListItem,
  SPOT_DEX_INDEX,
} from './PerpTokenSelector';
import { PerpTokenSelectorRow } from './PerpTokenSelectorRow';
import { TokenSelectorSortIcon } from './TokenSelectorSortIcon';

import type { NativeListRef } from '@onekeyfe/react-native-native-list';
import type { LayoutChangeEvent } from 'react-native';

function hasSpotVolumeData(
  spotPriceMap: Record<string, { dayNtlVlm?: string | number } | undefined>,
) {
  return Object.values(spotPriceMap).some(
    (ctx) => getSpotTokenSelectorVolume24h(ctx) > 0,
  );
}

const TOKEN_SELECTOR_ROW_HEIGHT = 60;
// Keep filtering and sorting from anchoring a recycled FlashList row.
const NATIVE_LIST_PROPS = {
  maintainVisibleContentPosition: { disabled: true, minIndexForVisible: 0 },
  overrideProps: { initialDrawBatchSize: 12 },
};
const EMPTY_SPOT_SORT_SNAPSHOT: ISpotAssetCtxsMap = {};

function usePageSortSnapshot(
  sort: IPerpTokenSelectorConfig,
  perp: IPerpsAssetCtx[][],
  spot?: ISpotAssetCtxsMap,
) {
  const inputs = { sort, perp, spot };
  const [snapshot, setSnapshot] = useState(() =>
    capturePerpTokenSelectorFrozenSort(inputs),
  );
  const next = capturePerpTokenSelectorFrozenSort({
    ...inputs,
    previous: snapshot,
  });
  // Commit the frozen data in the same render as the Android adapter key.
  if (next !== snapshot) setSnapshot(next);
  return next;
}

const CategoryTabItem = memo(
  ({
    id,
    name,
    isFocused,
    onPress,
  }: {
    id: string;
    name: string;
    isFocused: boolean;
    onPress: (id: string) => void;
  }) => {
    const { handleItemLayout } = useScrollableFilterBar();
    const handlePress = useCallback(() => onPress(id), [id, onPress]);
    const bgColor = isFocused ? '$bgActive' : '$transparent';
    return (
      <XStack
        alignItems="center"
        justifyContent="center"
        px="$2.5"
        py="$1.5"
        borderRadius="$full"
        userSelect="none"
        cursor="pointer"
        backgroundColor={bgColor}
        onPress={handlePress}
        onLayout={(event: LayoutChangeEvent) => handleItemLayout(id, event)}
      >
        <SizableText
          numberOfLines={1}
          size="$bodySmMedium"
          color={isFocused ? '$text' : '$textSubdued'}
        >
          {name}
        </SizableText>
      </XStack>
    );
  },
);
CategoryTabItem.displayName = 'CategoryTabItem';

function MobileTokenSelectorModal({
  onLoadingChange,
}: {
  onLoadingChange: (isLoading: boolean) => void;
}) {
  usePerpTokenSelectorOpenAnalytics();
  const { bottom } = useSafeAreaInsets();
  // On a tablet in landscape the pair and order pages open this one inside the
  // tab, under a translucent header and over the tab bar.
  const isOverlayPage = useIsOverlayPage();
  const headerHeight = useHeaderHeight();
  const headerInset =
    platformEnv.isNativeIOS26Plus && !isOverlayPage ? headerHeight : 0;
  const tabBarOffset = useScrollContentTabBarOffset() ?? 0;
  const tradingUiMode = usePerpsTradingUiMode();
  const [account] = usePerpsActiveAccountAtom();
  const intl = useIntl();
  const actions = useHyperliquidActions();
  const { assetsByDex, searchQuery, setSearchQuery } = usePerpTokenSelector();
  const includeSpot = tradingUiMode !== 'simple';

  // Spot data — try cache first, fallback to refresh if empty.
  // Loading is gated below so the default Perps selector path does not spend
  // its first popup frames on spot metadata work.
  const [spotUniverses, setSpotUniverses] = useState<ISpotUniverse[]>([]);
  const [spotLoading, setSpotLoading] = useState(true);

  const [tokenSearchAliases] = usePerpsTokenSearchAliasesAtom();
  const { favoriteItems: perpFavoriteItems, isReady: isPerpFavoritesReady } =
    usePerpsFavorites({ mode: 'perp' });
  const { favoriteItems: spotFavoriteItems, isReady: isSpotFavoritesReady } =
    usePerpsFavorites({ mode: 'spot' });
  const favoriteItems = useMemo(
    () =>
      includeSpot
        ? [...perpFavoriteItems, ...spotFavoriteItems]
        : perpFavoriteItems,
    [includeSpot, perpFavoriteItems, spotFavoriteItems],
  );
  const isFavoritesReady =
    isPerpFavoritesReady && (!includeSpot || isSpotFavoritesReady);
  const [favoritesOrder] = usePerpsFavoritesOrderPersistAtom();
  const [selectorConfig, setSelectorConfig] =
    usePerpTokenSelectorConfigPersistAtom();
  const [dynamicTabsRaw] = usePerpTokenSelectorTabsAtom();
  const [spotMarketCaps] = useSpotExternalMarketCapsAtom();
  const dynamicTabs = useMemo(() => dynamicTabsRaw ?? [], [dynamicTabsRaw]);
  const savedTab = selectorConfig?.activeTab ?? DEFAULT_PERP_TOKEN_ACTIVE_TAB;
  const activeTab =
    !includeSpot && isPerpTokenSelectorSpotTab(savedTab)
      ? DEFAULT_PERP_TOKEN_ACTIVE_TAB
      : savedTab;
  const [listRefs] = useState(() => ({
    favorites: createRef<IListViewRef<ITokenSelectorListItem>>(),
    perps: createRef<IListViewRef<ITokenSelectorListItem>>(),
    spot: createRef<IListViewRef<ITokenSelectorListItem>>(),
  }));
  const nativeSpotListRef = useRef<NativeListRef>(null);
  const cachedInitialListRef = useRef<ITokenSelectorListItem[]>(
    getCachedPerpsTokenSelectorInitialList(),
  );
  const fixedTabNames = useMemo(
    () => ({
      favorites: intl.formatMessage({ id: ETranslations.perp_tab_favs }),
      all: intl.formatMessage({ id: ETranslations.global_all }),
      perps: intl.formatMessage({
        id: ETranslations.perps_token_selector_perps,
      }),
      spot: intl.formatMessage({ id: ETranslations.dexmarket_spot }),
    }),
    [intl],
  );
  const primaryTabs = useMemo(
    () => buildPrimaryTabs(fixedTabNames, { includeSpot }),
    [fixedTabNames, includeSpot],
  );
  const categoryTabs = useMemo(
    () =>
      buildPerpTokenSelectorCategoryTabs({
        serverTabs: dynamicTabs,
        fixedTabNames,
      }),
    [dynamicTabs, fixedTabNames],
  );
  const visibleTabs = useMemo(
    () =>
      buildPerpTokenSelectorTabs({
        serverTabs: dynamicTabs,
        fixedTabNames,
        includeSpot,
      }),
    [dynamicTabs, fixedTabNames, includeSpot],
  );
  const displayActiveTab = useMemo(() => {
    if (visibleTabs.some((tab) => tab.tabId === activeTab)) {
      return activeTab;
    }
    return getPerpTokenSelectorFallbackTabId(visibleTabs);
  }, [activeTab, visibleTabs]);
  const handleSelectToken = usePerpTokenSelectorSelection({
    activeTab: displayActiveTab,
    onLoadingChange,
    spotUniverses,
  });
  const displayPrimaryTab = useMemo(
    () => getPerpTokenSelectorPrimaryTabId(displayActiveTab),
    [displayActiveTab],
  );
  // Only the active page is persisted. Keep the others with their mounted lists.
  const [savedConfigs, setSavedConfigs] = useState(() => ({
    perps: getNextPerpTokenSelectorActiveTabConfig({
      prev: null,
      tab: 'perps',
    }),
    spot: getNextPerpTokenSelectorActiveTabConfig({ prev: null, tab: 'spot' }),
    favorites: getNextPerpTokenSelectorActiveTabConfig({
      prev: null,
      tab: 'favorites',
    }),
  }));
  const pageConfigs = {
    ...savedConfigs,
    [displayPrimaryTab]: selectorConfig ?? savedConfigs[displayPrimaryTab],
  };
  const {
    perps: perpConfig,
    spot: spotConfig,
    favorites: favoritesConfig,
  } = pageConfigs;

  const perpCategory =
    displayPrimaryTab === 'perps'
      ? displayActiveTab
      : (categoryTabs.find((tab) => tab.tabId === perpConfig.activeTab)
          ?.tabId ?? 'perps');

  const [hasOpened, setHasOpened] = useState(!platformEnv.isNativeIOS);
  usePageMounted(() => setHasOpened(true));
  // Prepare adjacent pages after the opening animation, even before a swipe.
  const shouldEnableSpotData =
    includeSpot && (hasOpened || displayPrimaryTab !== 'perps');
  const primaryKeys = useMemo(
    () => primaryTabs.map((tab) => tab.tabId),
    [primaryTabs],
  );
  const spotPriceMap = useTokenSelectorSpotQuotes(
    shouldEnableSpotData ? 'initial' : 'off',
  );
  // Rows read quotes themselves, so the modal needs live quotes only for a
  // dynamic tab sorted by live values. Other pushes would re-render the whole
  // modal for nothing.
  const assetCtxsByDex = usePerpsAllAssetCtxsByDex(
    isPerpTokenSelectorDynamicTabUserSort({
      activeTab: displayActiveTab,
      sortSource: selectorConfig?.sortSource,
      sortSourceTab: selectorConfig?.sortSourceTab,
    }),
  );
  useEffect(() => {
    if (!shouldEnableSpotData || !spotLoading) {
      return;
    }
    let cancelled = false;
    void (async () => {
      let universes: ISpotUniverse[] = [];
      try {
        const cachedMeta =
          await backgroundApiProxy.serviceHyperliquid.getSpotMeta();
        universes = cachedMeta.universes ?? [];
        if (
          !universes.length ||
          !hasSpotVolumeData(await spotAssetCtxsMapAtom.get())
        ) {
          await backgroundApiProxy.serviceHyperliquid.refreshSpotMeta();
          const res = await backgroundApiProxy.serviceHyperliquid.getSpotMeta();
          universes = res.universes ?? universes;
        }
      } catch (error) {
        defaultLogger.app.error.log(
          `Failed to load spot meta: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      if (!cancelled) {
        setSpotUniverses(universes);
        setSpotLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shouldEnableSpotData, spotLoading]);

  const selectorOwner = useId();
  useEffect(() => {
    const { setTokenSelectorOpen } = actions.current;
    setTokenSelectorOpen({ owner: selectorOwner, open: true });
    return () => {
      setTokenSelectorOpen({ owner: selectorOwner, open: false });
    };
  }, [actions, selectorOwner]);

  useEffect(() => {
    actions.current.setTradeRouteViewState({
      tokenSelectorTab: displayActiveTab,
    });
  }, [actions, displayActiveTab]);

  const spotQuotes = shouldEnableSpotData ? spotPriceMap : undefined;
  const { perp: perpSortSnapshot } = usePageSortSnapshot(
    perpConfig,
    assetCtxsByDex,
  );
  const { spot: spotPriceSnapshot = EMPTY_SPOT_SORT_SNAPSHOT } =
    usePageSortSnapshot(spotConfig, [], spotQuotes);
  const {
    perp: favoritePerpSnapshot,
    spot: favoriteSpotSnapshot = EMPTY_SPOT_SORT_SNAPSHOT,
  } = usePageSortSnapshot(favoritesConfig, assetCtxsByDex, spotQuotes);

  // Only the sorted page needs a fresh Android adapter. Other pages retain
  // their list instances and scroll offsets across primary tab switches.
  const [adapterKeys, setAdapterKeys] = useState({
    perps: 0,
    spot: 0,
    favorites: 0,
  });
  // Container-level mark instead of per-row
  useEffect(() => {
    actions.current.markAllAssetCtxsRequired();
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      actions.current.markAllAssetCtxsNotRequired();
    };
  }, [actions]);

  const setActiveTab = useCallback(
    (tab: string) => {
      if (tab === activeTab) {
        return;
      }
      const primary = getPerpTokenSelectorPrimaryTabId(tab);
      const switchingPage = primary !== displayPrimaryTab;
      if (switchingPage && selectorConfig) {
        setSavedConfigs((prev) => ({
          ...prev,
          [displayPrimaryTab]: selectorConfig,
        }));
      }
      startTransition(() => {
        setSelectorConfig((prev) => {
          const config = switchingPage ? savedConfigs[primary] : prev;
          return config?.activeTab === tab
            ? config
            : getNextPerpTokenSelectorActiveTabConfig({ prev: config, tab });
        });
      });
      actions.current.setTradeRouteViewState({
        tokenSelectorTab: tab,
      });
    },
    [
      actions,
      activeTab,
      displayPrimaryTab,
      savedConfigs,
      selectorConfig,
      setSelectorConfig,
    ],
  );
  const handleCategoryTabPress = useCallback(
    (tab: string) => {
      if (tab === displayActiveTab) return;
      defaultLogger.perp.tokenSelector.perpTokenSelectorCategoryTabClick({
        tradingUiMode,
        tab,
        previousTab: displayActiveTab,
        walletType: account.walletType ?? 'unknown',
      });
      listRefs.perps.current?.scrollToOffset?.({ offset: 0, animated: false });
      setActiveTab(tab);
    },
    [
      account.walletType,
      displayActiveTab,
      listRefs,
      setActiveTab,
      tradingUiMode,
    ],
  );
  const setPrimaryTab = useCallback(
    (tab: string) => {
      if (tab === displayPrimaryTab) {
        return;
      }
      defaultLogger.perp.tokenSelector.perpTokenSelectorPrimaryTabClick({
        tradingUiMode,
        tab,
        previousTab: displayPrimaryTab,
        walletType: account.walletType ?? 'unknown',
      });
      // Retry an unsuccessful preload only when entering a page using spot data.
      if (includeSpot && tab !== 'perps' && !spotUniverses.length) {
        setSpotLoading(true);
      }
      setActiveTab(tab === 'perps' ? perpCategory : tab);
    },
    [
      account.walletType,
      displayPrimaryTab,
      includeSpot,
      perpCategory,
      setActiveTab,
      spotUniverses.length,
      tradingUiMode,
    ],
  );

  const computeSortValues = useCallback(
    (assetCtx: IPerpsAssetCtx | undefined) => {
      const markPrice = Number(assetCtx?.markPx || 0);
      const fundingRate = Number(assetCtx?.funding || 0);
      const volume24h = Number(assetCtx?.dayNtlVlm || 0);
      const openInterest = Number(assetCtx?.openInterest || 0);
      const prevDayPx = Number(assetCtx?.prevDayPx || 0);
      const change24hPercent =
        prevDayPx > 0 ? ((markPrice - prevDayPx) / prevDayPx) * 100 : 0;
      const openInterestValue = openInterest * markPrice;
      return {
        markPrice,
        fundingRate,
        volume24h,
        openInterest,
        openInterestValue,
        change24hPercent,
      };
    },
    [],
  );

  const sortCompare = useCallback(
    (
      a: {
        asset: IPerpsUniverse;
        sortValues: ReturnType<typeof computeSortValues>;
      },
      b: {
        asset: IPerpsUniverse;
        sortValues: ReturnType<typeof computeSortValues>;
      },
    ) => {
      const sortField = perpConfig.field ?? '';
      const sortDirection = perpConfig.direction ?? 'desc';
      if (!sortField) {
        return 0;
      }
      let compareResult = 0;
      switch (sortField) {
        case 'name':
          compareResult = a.asset.name.localeCompare(b.asset.name, undefined, {
            sensitivity: 'base',
          });
          break;
        case 'markPrice':
          compareResult = a.sortValues.markPrice - b.sortValues.markPrice;
          break;
        case 'change24hPercent':
          compareResult =
            a.sortValues.change24hPercent - b.sortValues.change24hPercent;
          break;
        case 'fundingRate':
          compareResult = a.sortValues.fundingRate - b.sortValues.fundingRate;
          break;
        case 'volume24h':
          compareResult = a.sortValues.volume24h - b.sortValues.volume24h;
          break;
        case 'openInterest':
          compareResult =
            a.sortValues.openInterestValue - b.sortValues.openInterestValue;
          break;
        case 'marketCap':
          compareResult = 0;
          break;
        default:
          break;
      }
      return sortDirection === 'asc' ? compareResult : -compareResult;
    },
    [perpConfig.direction, perpConfig.field],
  );

  // Layer 1: perp sort — always sorts against the frozen snapshot so live WS
  // ticks do not re-sort the full perp universe.
  const perpSortAssetCtxsByDex = getPerpTokenSelectorSortAssetCtxsByDex({
    snapshotAssetCtxsByDex: perpSortSnapshot,
  });
  const perpSortedList = useMemo(() => {
    const perfStartTime = startTokenSelectorPerfMeasure();
    const assetsByDexTyped: IPerpsUniverse[][] = assetsByDex || [];
    const assetCtxsByDexTyped: IPerpsAssetCtx[][] =
      perpSortAssetCtxsByDex || [];

    const combinedEntries = assetsByDexTyped.flatMap(
      (assets: IPerpsUniverse[], dexIndex: number) => {
        const ctxs = assetCtxsByDexTyped[dexIndex] || [];
        return assets.map((asset, index) => {
          const sortValues = computeSortValues(
            ctxs?.[toCtxIndex(asset.assetId, dexIndex)],
          );
          return { dexIndex, index, assetId: asset.assetId, asset, sortValues };
        });
      },
    );

    const mapEntry = (
      entry: (typeof combinedEntries)[0],
    ): ITokenSelectorListItem => ({
      dexIndex: entry.dexIndex,
      index: entry.index,
      assetId: entry.assetId,
      tokenName: entry.asset.name,
      tokenMaxLeverage: entry.asset.maxLeverage,
      tokenSubtitle: getTokenSubtitle(entry.asset.name, tokenSearchAliases),
    });

    const sortField = perpConfig.field ?? '';
    const sortDirection = perpConfig.direction ?? 'desc';
    const sortSource = perpConfig.sortSource;
    const sortSourceTab = perpConfig.sortSourceTab;
    const result = sortField
      ? combinedEntries
          .toSorted((a, b) =>
            sortCompare(
              { asset: a.asset, sortValues: a.sortValues },
              { asset: b.asset, sortValues: b.sortValues },
            ),
          )
          .map(mapEntry)
      : combinedEntries.map(mapEntry);

    if (perfStartTime !== undefined) {
      markTokenSelectorPerfMeasure(perfStartTime, {
        layout: 'mobile',
        phase: 'perp-sort',
        sortField,
        sortDirection,
        sortSource,
        sortSourceTab,
        perpCount: combinedEntries.length,
        resultCount: result.length,
      });
    }

    return result;
  }, [
    assetsByDex,
    computeSortValues,
    perpSortAssetCtxsByDex,
    sortCompare,
    perpConfig.direction,
    perpConfig.field,
    perpConfig.sortSource,
    perpConfig.sortSourceTab,
    tokenSearchAliases,
  ]);

  // Layer 1b: spot sort — isolated from perp. Sorts against a frozen snapshot
  // so live WS updates refresh row values without reshuffling the list.
  const { spotSortedList, spotFavoriteSortedList } = useMemo((): {
    spotSortedList: ITokenSelectorListItem[];
    spotFavoriteSortedList: ITokenSelectorListItem[];
  } => {
    if (!spotUniverses.length) {
      return {
        spotSortedList: [],
        spotFavoriteSortedList: [],
      };
    }
    const perfStartTime = startTokenSelectorPerfMeasure();
    const sortField = spotConfig.field ?? '';
    const sortDirection = spotConfig.direction ?? 'desc';
    const snapshot = spotPriceSnapshot;

    const mappedEntries = spotUniverses.map((u, index) => {
      const ctx = snapshot[u.name];
      const markPrice = Number(ctx?.markPx || 0);
      const prevDayPx = Number(ctx?.prevDayPx || 0);
      const change24hPercent =
        prevDayPx > 0 ? ((markPrice - prevDayPx) / prevDayPx) * 100 : 0;
      const volume24h = getSpotTokenSelectorVolume24h(ctx);
      const marketCapValue = getSpotMarketCapValue(
        ctx,
        u.baseName,
        spotMarketCaps,
      );
      const marketCap = marketCapValue ? Number(marketCapValue) : undefined;
      return {
        item: {
          dexIndex: SPOT_DEX_INDEX,
          index,
          assetId: u.assetId,
          tokenSubtitle:
            getTokenSubtitle(
              getSpotTokenDisplayName(u.baseName),
              tokenSearchAliases,
            ) ?? getTokenSubtitle(u.baseName, tokenSearchAliases),
          spotUniverse: u,
        } as ITokenSelectorListItem,
        name: u.baseName,
        markPrice,
        change24hPercent,
        volume24h,
        marketCap,
      };
    });

    const sortEntries = (items: typeof mappedEntries) => {
      if (!sortField) {
        return items;
      }
      return [...items].toSorted((a, b) => {
        let cmp = 0;
        switch (sortField) {
          case 'name':
            cmp = a.name.localeCompare(b.name, undefined, {
              sensitivity: 'base',
            });
            break;
          case 'markPrice':
            cmp = a.markPrice - b.markPrice;
            break;
          case 'change24hPercent':
            cmp = a.change24hPercent - b.change24hPercent;
            break;
          case 'volume24h':
            cmp = a.volume24h - b.volume24h;
            break;
          case 'marketCap':
          case 'openInterest':
            return compareSpotMarketCapValues(
              a.marketCap,
              b.marketCap,
              sortDirection,
            );
          default:
            break;
        }
        return sortDirection === 'asc' ? cmp : -cmp;
      });
    };

    const entries = filterPerpTokenSelectorSpotItemsByVolume({
      items: mappedEntries,
      getVolume24h: (e) => e.volume24h,
    });
    const sortedEntries = sortEntries(entries);
    const sortedFavoriteEntries = sortEntries(mappedEntries);

    const result = sortedEntries.map((e) => e.item);
    const favoriteResult = sortedFavoriteEntries.map((e) => e.item);
    if (perfStartTime !== undefined) {
      markTokenSelectorPerfMeasure(perfStartTime, {
        layout: 'mobile',
        phase: 'spot-sort',
        sortField,
        sortDirection,
        spotCount: spotUniverses.length,
        resultCount: result.length,
        volumeFilteredCount: spotUniverses.length - result.length,
      });
    }

    return {
      spotSortedList: result,
      spotFavoriteSortedList: favoriteResult,
    };
  }, [
    spotUniverses,
    spotPriceSnapshot,
    spotMarketCaps,
    tokenSearchAliases,
    spotConfig.field,
    spotConfig.direction,
  ]);

  const activeDynamicTabUserSort = isPerpTokenSelectorDynamicTabUserSort({
    activeTab: perpCategory,
    sortSource: perpConfig.sortSource,
    sortSourceTab: perpConfig.sortSourceTab,
  });
  const dynamicSortAssetCtxsByDex = activeDynamicTabUserSort
    ? assetCtxsByDex
    : undefined;
  const activeFavoritesTabUserSort = isPerpTokenSelectorFavoritesTabUserSort({
    activeTab: 'favorites',
    sortSource: favoritesConfig.sortSource,
    sortSourceTab: favoritesConfig.sortSourceTab,
  });

  const favoriteItemsBySearch = useMemo(
    () =>
      getTokenSelectorFavoriteItems({
        favoriteItems,
        favoritesOrder: favoritesOrder.sequence,
        perpItems: perpSortedList,
        // perp favorites follow the search-filtered assets atom, so spot
        // favorites must be search-filtered here too or unmatched rows
        // stay visible while searching
        spotItems: filterPerpTokenSelectorSpotItemsBySearch({
          items: spotFavoriteSortedList,
          searchQuery,
          tokenSearchAliases,
        }),
      }),
    [
      favoriteItems,
      favoritesOrder.sequence,
      perpSortedList,
      spotFavoriteSortedList,
      searchQuery,
      tokenSearchAliases,
    ],
  );

  // Each primary page owns a live list, even while its neighbor is selected.
  const spotListData = useMemo(
    () =>
      filterPerpTokenSelectorSpotItemsBySearch({
        items: spotSortedList,
        searchQuery,
        tokenSearchAliases,
      }),
    [spotSortedList, searchQuery, tokenSearchAliases],
  );

  const favoritesListData = useMemo(() => {
    const sortField = favoritesConfig.field;
    if (!activeFavoritesTabUserSort || !sortField) return favoriteItemsBySearch;
    return sortTokenSelectorFavoriteItems({
      items: favoriteItemsBySearch,
      sortField,
      sortDirection: favoritesConfig.direction ?? 'desc',
      getSortEntry: (item, order) =>
        getTokenSelectorFavoriteSortEntry({
          item,
          order,
          spotPriceSnapshot: favoriteSpotSnapshot,
          spotMarketCaps,
          perpAssetCtxsByDex: favoritePerpSnapshot,
          computePerpSortValues: computeSortValues,
        }),
    });
  }, [
    activeFavoritesTabUserSort,
    favoritesConfig.field,
    favoritesConfig.direction,
    favoriteItemsBySearch,
    favoriteSpotSnapshot,
    spotMarketCaps,
    favoritePerpSnapshot,
    computeSortValues,
  ]);

  const listDataByTab = useMemo(() => {
    const perfStartTime = startTokenSelectorPerfMeasure();
    const sortField = perpConfig.field ?? '';
    let perps = perpSortedList;
    const dynamicTab = categoryTabs.find((t) => t.tabId === perpCategory);
    if (dynamicTab && !isPerpTokenSelectorPerpsTab(perpCategory)) {
      const dynamicItems = getPerpTokenSelectorDynamicTabItems({
        items: perpSortedList,
        tokens: dynamicTab.tokens,
        filteredQuery: searchQuery,
      });
      if (activeDynamicTabUserSort && sortField) {
        perps = dynamicItems
          .map((item, index) => {
            const asset = assetsByDex?.[item.dexIndex]?.[item.index];
            const normalizedAssetId =
              item.assetId === undefined
                ? undefined
                : toCtxIndex(item.assetId, item.dexIndex);
            const assetCtx =
              normalizedAssetId !== undefined
                ? dynamicSortAssetCtxsByDex?.[item.dexIndex]?.[
                    normalizedAssetId
                  ]
                : undefined;
            return {
              item,
              index,
              sortEntry: asset
                ? {
                    asset,
                    sortValues: computeSortValues(assetCtx),
                  }
                : undefined,
            };
          })
          .toSorted((a, b) => {
            if (!a.sortEntry || !b.sortEntry) {
              return a.index - b.index;
            }
            return sortCompare(a.sortEntry, b.sortEntry) || a.index - b.index;
          })
          .map(({ item }) => item);
      } else {
        perps = dynamicItems;
      }
    }
    const lists = { perps, favorites: favoritesListData, spot: spotListData };

    if (perfStartTime !== undefined) {
      markTokenSelectorPerfMeasure(perfStartTime, {
        layout: 'mobile',
        phase: 'active-tab',
        activeTab: displayActiveTab,
        primaryTab: displayPrimaryTab,
        sortField: selectorConfig?.field ?? '',
        sortDirection: selectorConfig?.direction ?? 'desc',
        perpCount: perpSortedList.length,
        spotCount: spotSortedList.length,
        resultCount: lists[displayPrimaryTab].length,
        searchQueryLength: searchQuery.length,
        dynamicTabCount: categoryTabs.length,
      });
    }

    return lists;
  }, [
    displayActiveTab,
    displayPrimaryTab,
    activeDynamicTabUserSort,
    favoritesListData,
    spotListData,
    perpCategory,
    assetsByDex,
    categoryTabs,
    computeSortValues,
    dynamicSortAssetCtxsByDex,
    perpSortedList,
    selectorConfig?.field,
    selectorConfig?.direction,
    perpConfig.field,
    sortCompare,
    spotSortedList,
    searchQuery,
  ]);

  const mockedListData = listDataByTab[displayPrimaryTab];

  useEffect(() => {
    void prewarmPerpsTokenSelectorImages(mockedListData, {
      tokenSizes: ['lg'],
    });
  }, [mockedListData]);

  const isDefaultPerpsSelectorView =
    displayActiveTab === DEFAULT_PERP_TOKEN_ACTIVE_TAB &&
    (selectorConfig?.field ?? DEFAULT_PERP_TOKEN_SORT_FIELD) ===
      DEFAULT_PERP_TOKEN_SORT_FIELD &&
    (selectorConfig?.direction ?? DEFAULT_PERP_TOKEN_SORT_DIRECTION) ===
      DEFAULT_PERP_TOKEN_SORT_DIRECTION;
  const shouldUseCachedInitialList =
    platformEnv.isNativeIOS &&
    !searchQuery &&
    isDefaultPerpsSelectorView &&
    mockedListData.length === 0 &&
    cachedInitialListRef.current.length > 0;
  const perpListData = shouldUseCachedInitialList
    ? cachedInitialListRef.current
    : listDataByTab.perps;

  usePerpActiveTabValidation({
    activeTab,
    setActiveTab,
    assetsByDex,
    dynamicTabs: dynamicTabsRaw,
    visibleTabs,
  });

  const keyExtractor = useCallback(
    (item: ITokenSelectorListItem) => getTokenSelectorListItemKey(item),
    [],
  );

  const renderItem = useMemo(() => {
    const renderRow = (active: boolean) =>
      function TokenRow({ item }: { item: ITokenSelectorListItem }) {
        return (
          <PerpTokenSelectorRow
            active={active}
            isOnModal
            mockedToken={item}
            onPress={handleSelectToken}
            skipMarkRequired
          />
        );
      };
    return { visible: renderRow(true), hidden: renderRow(false) };
  }, [handleSelectToken]);

  const handleSortPress = useCallback(
    (field: IPerpTokenSortField) => {
      if (platformEnv.isNativeAndroid) {
        setAdapterKeys((prev) => ({
          ...prev,
          [displayPrimaryTab]: prev[displayPrimaryTab] + 1,
        }));
      } else {
        const offset = { offset: 0, animated: false };
        listRefs[displayPrimaryTab].current?.scrollToOffset?.(offset);
        if (displayPrimaryTab === 'spot') {
          nativeSpotListRef.current?.scrollToOffset(offset);
        }
      }
      const nextConfig = getNextPerpTokenSelectorSortConfig({
        prev: selectorConfig,
        field,
      });
      defaultLogger.perp.tokenSelector.perpTokenSelectorSortClick({
        tradingUiMode,
        activeTab: displayActiveTab,
        field: nextConfig.field,
        direction: nextConfig.direction,
        previousField: selectorConfig?.field ?? '',
        previousDirection: selectorConfig?.direction ?? '',
        walletType: account.walletType ?? 'unknown',
      });
      setSelectorConfig((prev: IPerpTokenSelectorConfig | null) => {
        return getNextPerpTokenSelectorSortConfig({ prev, field });
      });
    },
    [
      account.walletType,
      displayActiveTab,
      displayPrimaryTab,
      listRefs,
      selectorConfig,
      setSelectorConfig,
      tradingUiMode,
    ],
  );
  const shouldHidePerpsHydratingEmptyState =
    !searchQuery && perpSortedList.length === 0;
  const renderEmpty = (page: string) => {
    if (spotLoading && isPerpTokenSelectorSpotTab(page)) {
      return (
        <YStack p="$5" alignItems="center">
          <Spinner size="small" />
        </YStack>
      );
    }
    if (
      isPerpTokenSelectorFavoritesTab(page) &&
      !searchQuery &&
      isFavoritesReady
    ) {
      return <FavoritesEmptyState assetsByDex={assetsByDex} isMobile />;
    }
    return (
      <XStack p="$5" justifyContent="center">
        <SizableText size="$bodySm" color="$textSubdued">
          {searchQuery
            ? intl.formatMessage({
                id: ETranslations.perp_token_selector_empty,
              })
            : intl.formatMessage({
                id: ETranslations.dexmarket_details_nodata,
              })}
        </SizableText>
      </XStack>
    );
  };

  return (
    <Page safeAreaEnabled={false}>
      <Stack h={headerInset} flexShrink={0} />
      <Page.Header
        title={intl.formatMessage({ id: ETranslations.global_search_asset })}
        headerSearchBarOptions={{
          placeholder: intl.formatMessage({
            id: ETranslations.global_search,
          }),
          onChangeText: ({ nativeEvent }) => {
            const afterTrim = nativeEvent.text.trim();
            setSearchQuery(afterTrim);
          },
          searchBarInputValue: undefined, // keep value undefined to make SearchBar Input debounce works
        }}
      />
      <Page.Body>
        <TradingTabs
          keepPagesMounted
          tabs={primaryKeys}
          activeTab={displayPrimaryTab}
          inset="$4"
          barHeight={34}
          getLabel={(key) =>
            primaryTabs.find((tab) => tab.tabId === key)?.name ?? key
          }
          onTabChange={setPrimaryTab}
        >
          {(page, visible) => {
            const primary = getPerpTokenSelectorPrimaryTabId(page);
            const perps = primary === 'perps';
            const config = pageConfigs[primary];
            const isSortActive = (field: IPerpTokenSortField) =>
              isPerpTokenSelectorSortFieldActive({
                activeTab: perps ? perpCategory : primary,
                field,
                sortField: config.field,
                sortSource: config.sortSource,
                sortSourceTab: config.sortSourceTab,
              });
            const isVolumeSortActive = isSortActive('volume24h');
            const isChangeSortActive = isSortActive('change24hPercent');
            const headerSortDirection = config.direction;
            const items = perps ? perpListData : listDataByTab[primary];
            const listEmpty =
              perps && shouldHidePerpsHydratingEmptyState
                ? null
                : renderEmpty(page);
            return (
              <YStack flex={1}>
                {perps ? (
                  <Stack>
                    <ScrollableFilterBar
                      selectedItemId={perpCategory}
                      itemGap="$2"
                      itemPr="$3"
                      contentContainerStyle={{
                        pl: '$2',
                        pr: '$4',
                        pt: '$2.5',
                        pb: '$1.5',
                      }}
                    >
                      {categoryTabs.map((tab) => (
                        <CategoryTabItem
                          key={tab.tabId}
                          id={tab.tabId}
                          name={tab.name}
                          isFocused={perpCategory === tab.tabId}
                          onPress={handleCategoryTabPress}
                        />
                      ))}
                    </ScrollableFilterBar>
                  </Stack>
                ) : null}
                <XStack
                  px="$4"
                  pt="$3"
                  pb="$0.5"
                  justifyContent="space-between"
                >
                  <XStack
                    gap="$1"
                    alignItems="center"
                    onPress={() => handleSortPress('volume24h')}
                    userSelect="none"
                    cursor="default"
                  >
                    <SizableText
                      size="$bodyXs"
                      color={isVolumeSortActive ? '$text' : '$textSubdued'}
                    >
                      {intl.formatMessage({
                        id: ETranslations.perp_token_selector_asset,
                      })}{' '}
                      /{' '}
                      {intl.formatMessage({
                        id: ETranslations.perp_token_selector_volume,
                      })}
                    </SizableText>
                    <TokenSelectorSortIcon
                      direction={
                        isVolumeSortActive ? headerSortDirection : undefined
                      }
                    />
                  </XStack>
                  <XStack
                    gap="$1"
                    alignItems="center"
                    onPress={() => handleSortPress('change24hPercent')}
                    userSelect="none"
                    cursor="default"
                  >
                    <SizableText
                      size="$bodyXs"
                      color={isChangeSortActive ? '$text' : '$textSubdued'}
                    >
                      {intl.formatMessage({
                        id: ETranslations.perp_token_selector_last_price,
                      })}{' '}
                      /{' '}
                      {intl.formatMessage({
                        id: ETranslations.perp_token_selector_24h_change,
                      })}
                    </SizableText>
                    <TokenSelectorSortIcon
                      direction={
                        isChangeSortActive ? headerSortDirection : undefined
                      }
                      alignEnd
                    />
                  </XStack>
                </XStack>
                <YStack flex={1}>
                  {/* Native identity rows merge badges. Perps and favorites
                      need separate leverage and interactive DEX badges. */}
                  {platformEnv.isNative && primary === 'spot' ? (
                    <PerpNativeTokenSelectorList
                      visible={visible}
                      key={adapterKeys[primary]}
                      listRef={nativeSpotListRef}
                      items={items}
                      onSelect={handleSelectToken}
                      listEmpty={listEmpty}
                      contentPaddingBottom={Math.max(bottom, tabBarOffset, 10)}
                    />
                  ) : (
                    <ListView
                      key={adapterKeys[primary]}
                      useFlashList
                      ref={listRefs[primary]}
                      keyExtractor={keyExtractor}
                      estimatedItemSize={TOKEN_SELECTOR_ROW_HEIGHT}
                      windowSize={platformEnv.isNativeIOS ? 1 : 3}
                      initialNumToRender={platformEnv.isNativeIOS ? 9 : 5}
                      nestedScrollEnabled={platformEnv.isNativeAndroid}
                      {...(platformEnv.isNative ? NATIVE_LIST_PROPS : {})}
                      decelerationRate="normal"
                      showsVerticalScrollIndicator={false}
                      contentContainerStyle={{
                        paddingBottom: platformEnv.isNative
                          ? Math.max(bottom, tabBarOffset, 10)
                          : Math.max(bottom, 10),
                      }}
                      data={items}
                      renderItem={
                        !platformEnv.isNative || visible
                          ? renderItem.visible
                          : renderItem.hidden
                      }
                      ListEmptyComponent={listEmpty}
                    />
                  )}
                </YStack>
              </YStack>
            );
          }}
        </TradingTabs>
      </Page.Body>
    </Page>
  );
}

function MobileTokenSelectorWithProvider() {
  return (
    <PerpsAccountSelectorProviderMirror>
      <PerpsProviderMirror>
        <MobileTokenSelectorModal onLoadingChange={() => {}} />
      </PerpsProviderMirror>
    </PerpsAccountSelectorProviderMirror>
  );
}

export default memo(MobileTokenSelectorWithProvider);
