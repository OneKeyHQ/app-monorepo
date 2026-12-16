import {
  type ReactNode,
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
  Icon,
  ListView,
  NumberSizeableText,
  Page,
  ScrollView,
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
import { Token } from '@onekeyhq/kit/src/components/Token';
import { useHyperliquidActions } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import {
  usePerpsAllAssetCtxsByDex,
  usePerpsTokenSearchAliasesAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { prewarmPerpsTokenSelectorImages } from '@onekeyhq/kit/src/utils/coldStartImagePreload';
import {
  LeverageBadge,
  PerpDexBadge,
  SubtitleText,
} from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import {
  type ISpotAssetCtxsMap,
  usePerpTokenSelectorConfigPersistAtom,
  usePerpTokenSelectorTabsAtom,
  usePerpsActiveAccountAtom,
  usePerpsFavoritesOrderPersistAtom,
  useSpotAssetCtxsMapAtom,
  useSpotExternalMarketCapsAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  NUMBER_FORMATTER,
  formatDisplayNumber,
} from '@onekeyhq/shared/src/utils/numberUtils';
import { toCtxIndex } from '@onekeyhq/shared/src/utils/perpsDexUtils';
import perpsUtils, {
  compareSpotMarketCapValues,
  getHyperliquidTokenImageUris,
  getHyperliquidTokenImageUrl,
  getSpotMarketCapValue,
  getSpotTokenDisplayName,
  getTokenSubtitle,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type {
  IPerpTokenSelectorConfig,
  IPerpTokenSortField,
  IPerpsAssetCtx,
  IPerpsFormattedAssetCtx,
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
  shouldRefreshPerpTokenSelectorSortSnapshot,
} from '../../utils/tokenSelectorTabs';

import { FavoritesEmptyState } from './FavoritesEmptyState';
import {
  type ITokenSelectorListItem,
  SPOT_DEX_INDEX,
} from './PerpTokenSelector';
import { PerpTokenSelectorRow } from './PerpTokenSelectorRow';
import { TokenSelectorSortIcon } from './TokenSelectorSortIcon';

import type { LayoutChangeEvent } from 'react-native';

function hasSpotVolumeData(
  spotPriceMap: Record<string, { dayNtlVlm?: string | number } | undefined>,
) {
  return Object.values(spotPriceMap).some(
    (ctx) => getSpotTokenSelectorVolume24h(ctx) > 0,
  );
}

// Disable visible-content anchoring only for this selector:
// - Android (OK-54946): sorting must restore the list to the first row.
// - iOS (OK-57864): clearing search must restore a fully scrollable live list.
const tokenSelectorScrollBehaviorProps: Record<string, unknown> =
  platformEnv.isNativeAndroid || platformEnv.isNativeIOS
    ? {
        maintainVisibleContentPosition: {
          disabled: true,
        },
      }
    : {};
const IOS_INITIAL_ROWS_SNAPSHOT_COUNT = 9;
const IOS_LIVE_LIST_WINDOW_SIZE = 1;
const TOKEN_SELECTOR_SNAPSHOT_ROW_HEIGHT = 60;
// FlashList v2 (native only) mounts the first screen 2 rows per layout pass,
// and all passes run in one JS task. Draw a full screen of rows in the first
// pass instead.
const tokenSelectorFirstDrawProps: Record<string, unknown> =
  platformEnv.isNative
    ? {
        overrideProps: {
          initialDrawBatchSize: 12,
        },
      }
    : {};
type IInitialRowsSnapshotData = {
  mockedToken: ITokenSelectorListItem;
  assetCtx?: IPerpsFormattedAssetCtx;
};

const PrimaryTabItem = memo(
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
    const handlePress = useCallback(() => onPress(id), [id, onPress]);
    return (
      <XStack
        pt="$0.5"
        pb="$2"
        ml="$4"
        mr="$2"
        borderBottomWidth={1.5}
        borderBottomColor={isFocused ? '$borderActive' : 'transparent'}
        onPress={handlePress}
        cursor="pointer"
      >
        <SizableText
          size="$headingXs"
          textTransform="none"
          letterSpacing={0}
          color={isFocused ? '$text' : '$textSubdued'}
        >
          {name}
        </SizableText>
      </XStack>
    );
  },
);
PrimaryTabItem.displayName = 'PrimaryTabItem';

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

const InitialRowsSnapshotRow = memo(
  ({ assetCtx, mockedToken }: IInitialRowsSnapshotData) => {
    const tokenName = mockedToken.tokenName ?? '';
    const parsed = useMemo(() => parseDexCoin(tokenName), [tokenName]);
    const displayName = mockedToken.spotUniverse
      ? getSpotTokenDisplayName(mockedToken.spotUniverse.baseName)
      : parsed.displayName;
    const imageName = mockedToken.spotUniverse
      ? displayName
      : parsed.displayName;
    const dexLabel = mockedToken.spotUniverse ? undefined : parsed.dexLabel;
    const subtitle = mockedToken.tokenSubtitle;
    const maxLeverage = mockedToken.tokenMaxLeverage ?? 0;
    const hasDisplayAssetCtx = Boolean(
      assetCtx?.markPrice && assetCtx.markPrice !== '0',
    );
    const volumeDisplay = hasDisplayAssetCtx
      ? formatDisplayNumber(
          NUMBER_FORMATTER.marketCap(assetCtx?.volume24h ?? '0'),
        )
      : undefined;

    if (!displayName) {
      return null;
    }

    return (
      <XStack
        px="$5"
        py="$2.5"
        minHeight={TOKEN_SELECTOR_SNAPSHOT_ROW_HEIGHT}
        width="100%"
        justifyContent="space-between"
        alignItems="center"
        gap="$2.5"
      >
        <XStack gap="$2" alignItems="center">
          <Icon name="StarOutline" size="$5" color="$iconSubdued" />
          <Token
            size="lg"
            borderRadius="$full"
            {...(mockedToken.spotUniverse
              ? { tokenImageUri: getHyperliquidTokenImageUrl(imageName) }
              : { tokenImageUris: getHyperliquidTokenImageUris(tokenName) })}
            symbol={displayName}
            fallbackIcon="CryptoCoinOutline"
          />
        </XStack>
        <YStack gap="$1" flex={1} minWidth={0}>
          <XStack gap="$1.5" alignItems="center" minWidth={0}>
            <SizableText size="$bodyMdMedium" numberOfLines={1}>
              {displayName}
            </SizableText>
            <XStack gap="$1">
              {maxLeverage > 0 ? (
                <LeverageBadge leverage={maxLeverage} />
              ) : null}
              <PerpDexBadge dexLabel={dexLabel} />
            </XStack>
          </XStack>
          <XStack gap="$1" alignItems="center" minWidth={0}>
            {subtitle ? (
              <SubtitleText subtitle={subtitle} maxWidth={80} />
            ) : null}
            {hasDisplayAssetCtx ? (
              <SizableText size="$bodySm" color="$textSubdued">
                ${volumeDisplay}
              </SizableText>
            ) : (
              <Stack
                width={80}
                height={16}
                borderRadius="$full"
                bg="$bgStrong"
              />
            )}
          </XStack>
        </YStack>
        <YStack gap="$1" alignItems="flex-end">
          {hasDisplayAssetCtx ? (
            <>
              <NumberSizeableText
                formatter="price"
                size="$bodyMdMedium"
                color="$text"
                alignSelf="flex-end"
              >
                {assetCtx?.markPrice}
              </NumberSizeableText>
              <NumberSizeableText
                size="$bodySm"
                alignSelf="flex-end"
                color={
                  (assetCtx?.change24hPercent ?? 0) > 0 ? '$green11' : '$red11'
                }
                formatter="priceChange"
                formatterOptions={{ showPlusMinusSigns: true }}
              >
                {assetCtx?.change24hPercent.toString()}
              </NumberSizeableText>
            </>
          ) : (
            <>
              <Stack
                width={100}
                height={16}
                borderRadius="$full"
                bg="$bgStrong"
              />
              <Stack
                width={72}
                height={16}
                borderRadius="$full"
                bg="$bgStrong"
              />
            </>
          )}
        </YStack>
      </XStack>
    );
  },
);
InitialRowsSnapshotRow.displayName = 'InitialRowsSnapshotRow';

function MobileTokenSelectorModal({
  onLoadingChange,
}: {
  onLoadingChange: (isLoading: boolean) => void;
}) {
  usePerpTokenSelectorOpenAnalytics();
  const { bottom } = useSafeAreaInsets();
  // On a tablet in landscape the pair and order pages open this one inside the tab,
  // under a translucent header and over the tab bar.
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
  const [spotPriceMap] = useSpotAssetCtxsMapAtom();
  const spotPriceMapRef = useRef<ISpotAssetCtxsMap>(spotPriceMap);
  spotPriceMapRef.current = spotPriceMap;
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
  const listRef = useRef<IListViewRef<ITokenSelectorListItem> | null>(null);
  const cachedInitialListRef = useRef<ITokenSelectorListItem[]>(
    getCachedPerpsTokenSelectorInitialList(),
  );
  // iOS only (OK-57864): search interaction permanently ends the cold-start
  // snapshot phase so recycled rows cannot leave a static overlay behind.
  const [initialRowsSnapshotDismissed, setInitialRowsSnapshotDismissed] =
    useState(!platformEnv.isNativeIOS);
  const initialListRenderedRef = useRef(!platformEnv.isNativeIOS);
  const initialListRenderedIndexesRef = useRef<Set<number>>(new Set());
  const [hasInitialListRendered, setHasInitialListRendered] = useState(
    !platformEnv.isNativeIOS,
  );
  const dismissInitialRowsSnapshot = useCallback(() => {
    if (!platformEnv.isNativeIOS) {
      return;
    }
    initialListRenderedRef.current = true;
    initialListRenderedIndexesRef.current.clear();
    setHasInitialListRendered(true);
    setInitialRowsSnapshotDismissed(true);
  }, []);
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
  const shouldEnableSpotData = useMemo(
    () =>
      includeSpot &&
      (isPerpTokenSelectorSpotTab(displayPrimaryTab) ||
        isPerpTokenSelectorFavoritesTab(displayPrimaryTab)),
    [displayPrimaryTab, includeSpot],
  );
  const showCategoryTabs = displayPrimaryTab === 'perps';
  // Rows subscribe to their own coin, so the modal needs live quotes only for
  // the cold-start snapshot rows and a dynamic tab sorted by live values. Other
  // pushes would re-render the whole modal for nothing.
  const assetCtxsByDex = usePerpsAllAssetCtxsByDex(
    !hasInitialListRendered ||
      isPerpTokenSelectorDynamicTabUserSort({
        activeTab: displayActiveTab,
        sortSource: selectorConfig?.sortSource,
        sortSourceTab: selectorConfig?.sortSourceTab,
      }),
  );
  const scrollListToTop = useCallback(() => {
    listRef.current?.scrollToOffset?.({ offset: 0, animated: false });
  }, []);

  useEffect(() => {
    if (!shouldEnableSpotData) {
      return;
    }
    let cancelled = false;
    void (async () => {
      let universes: ISpotUniverse[] = [];
      try {
        const cachedMeta =
          await backgroundApiProxy.serviceHyperliquid.getSpotMeta();
        universes = cachedMeta.universes ?? [];
        if (!universes.length || !hasSpotVolumeData(spotPriceMapRef.current)) {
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
  }, [shouldEnableSpotData]);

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

  // iOS keeps cached rows visible through the modal transition, then mounts the
  // live FlashList after transitionEnd to keep the popup animation off the JS
  // row-subscription path.
  const [isListReady, setIsListReady] = useState(!platformEnv.isNativeIOS);
  usePageMounted(() => setIsListReady(true));

  // Freeze sort order; only refresh on sort config change or first data arrival.
  // Does NOT track activeTab — tab switches should not refresh the snapshot.
  const ctxSnapshotRef = useRef(assetCtxsByDex);
  const [perpSortSnapshot, setPerpSortSnapshot] = useState(assetCtxsByDex);
  const lastSortRef = useRef<{
    field?: string;
    direction?: string;
    sortSource?: IPerpTokenSelectorConfig['sortSource'];
    sortSourceTab?: IPerpTokenSelectorConfig['sortSourceTab'];
  } | null>(null);
  useEffect(() => {
    const field = selectorConfig?.field;
    const direction = selectorConfig?.direction;
    const sortSource = selectorConfig?.sortSource;
    const sortSourceTab = selectorConfig?.sortSourceTab;
    const last = lastSortRef.current;
    // Also refresh when snapshot is empty (first WS data arrival after mount)
    const snapshotEmpty = !ctxSnapshotRef.current?.some(
      (arr) => arr?.length > 0,
    );
    const shouldRefresh = shouldRefreshPerpTokenSelectorSortSnapshot({
      lastSort: last,
      field,
      direction,
      sortSource,
      sortSourceTab,
      snapshotEmpty,
    });
    if (!shouldRefresh) {
      return;
    }
    lastSortRef.current = { field, direction, sortSource, sortSourceTab };
    ctxSnapshotRef.current = assetCtxsByDex;
    setPerpSortSnapshot(assetCtxsByDex);
    if (
      last?.field !== field ||
      last?.direction !== direction ||
      last?.sortSource !== sortSource ||
      last?.sortSourceTab !== sortSourceTab
    ) {
      scrollListToTop();
    }
  }, [
    selectorConfig?.direction,
    selectorConfig?.field,
    selectorConfig?.sortSource,
    selectorConfig?.sortSourceTab,
    assetCtxsByDex,
    scrollListToTop,
  ]);

  const [spotPriceSnapshot, setSpotPriceSnapshot] = useState<ISpotAssetCtxsMap>(
    {},
  );
  const spotLastSortRef = useRef<{
    field?: string;
    direction?: IPerpTokenSelectorConfig['direction'];
  } | null>(null);
  useEffect(() => {
    if (!shouldEnableSpotData) {
      return;
    }
    const field = selectorConfig?.field;
    const direction = selectorConfig?.direction;
    const snapshotEmpty = Object.keys(spotPriceSnapshot).length === 0;
    const shouldRefresh = shouldRefreshPerpTokenSelectorSortSnapshot({
      lastSort: spotLastSortRef.current,
      field,
      direction,
      snapshotEmpty,
    });
    if (!shouldRefresh) {
      return;
    }
    spotLastSortRef.current = { field, direction };
    setSpotPriceSnapshot(spotPriceMapRef.current);
  }, [
    shouldEnableSpotData,
    selectorConfig?.direction,
    selectorConfig?.field,
    spotPriceMap,
    spotPriceSnapshot,
  ]);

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
      startTransition(() => {
        setSelectorConfig((prev) =>
          getNextPerpTokenSelectorActiveTabConfig({ prev, tab }),
        );
      });
      actions.current.setTradeRouteViewState({
        tokenSelectorTab: tab,
      });
    },
    [actions, activeTab, setSelectorConfig],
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
      setActiveTab(tab);
    },
    [account.walletType, displayActiveTab, setActiveTab, tradingUiMode],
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
      setActiveTab(tab);
    },
    [account.walletType, displayPrimaryTab, setActiveTab, tradingUiMode],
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
      const sortField = selectorConfig?.field ?? '';
      const sortDirection = selectorConfig?.direction ?? 'desc';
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
    [selectorConfig?.direction, selectorConfig?.field],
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

    const sortField = selectorConfig?.field ?? '';
    const sortDirection = selectorConfig?.direction ?? 'desc';
    const sortSource = selectorConfig?.sortSource;
    const sortSourceTab = selectorConfig?.sortSourceTab;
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
    selectorConfig?.direction,
    selectorConfig?.field,
    selectorConfig?.sortSource,
    selectorConfig?.sortSourceTab,
    tokenSearchAliases,
  ]);

  // Layer 1b: spot sort — isolated from perp. Sorts against a frozen snapshot
  // so live WS updates refresh row values without reshuffling the list.
  const { spotSortedList, spotFavoriteSortedList } = useMemo((): {
    spotSortedList: ITokenSelectorListItem[];
    spotFavoriteSortedList: ITokenSelectorListItem[];
  } => {
    if (!shouldEnableSpotData) {
      return {
        spotSortedList: [],
        spotFavoriteSortedList: [],
      };
    }
    const perfStartTime = startTokenSelectorPerfMeasure();
    const sortField = selectorConfig?.field ?? '';
    const sortDirection = selectorConfig?.direction ?? 'desc';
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
    shouldEnableSpotData,
    spotUniverses,
    spotPriceSnapshot,
    spotMarketCaps,
    tokenSearchAliases,
    selectorConfig?.field,
    selectorConfig?.direction,
  ]);

  const activeDynamicTabUserSort = isPerpTokenSelectorDynamicTabUserSort({
    activeTab: displayActiveTab,
    sortSource: selectorConfig?.sortSource,
    sortSourceTab: selectorConfig?.sortSourceTab,
  });
  const dynamicSortAssetCtxsByDex = activeDynamicTabUserSort
    ? assetCtxsByDex
    : undefined;
  const activeFavoritesTabUserSort = isPerpTokenSelectorFavoritesTabUserSort({
    activeTab: displayActiveTab,
    sortSource: selectorConfig?.sortSource,
    sortSourceTab: selectorConfig?.sortSourceTab,
  });

  // Layer 2: filter — cheap O(n) filter; only dynamic user sort sorts the
  // filtered dynamic-token subset against live values.
  // Tab switches and favorites changes only reach here, not the full sort layer.
  const mockedListData = useMemo(() => {
    const perfStartTime = startTokenSelectorPerfMeasure();
    const sortField = selectorConfig?.field ?? '';
    const sortDirection = selectorConfig?.direction ?? 'desc';

    let result: ITokenSelectorListItem[];

    if (isPerpTokenSelectorSpotTab(displayPrimaryTab)) {
      result = filterPerpTokenSelectorSpotItemsBySearch({
        items: spotSortedList,
        searchQuery,
        tokenSearchAliases,
      });
    } else if (isPerpTokenSelectorFavoritesTab(displayPrimaryTab)) {
      result = getTokenSelectorFavoriteItems({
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
      });
      if (activeFavoritesTabUserSort && sortField) {
        result = sortTokenSelectorFavoriteItems({
          items: result,
          sortField,
          sortDirection,
          getSortEntry: (item, order) =>
            getTokenSelectorFavoriteSortEntry({
              item,
              order,
              spotPriceSnapshot,
              spotMarketCaps,
              perpAssetCtxsByDex: ctxSnapshotRef.current,
              computePerpSortValues: computeSortValues,
            }),
        });
      }
    } else if (isPerpTokenSelectorPerpsTab(displayActiveTab)) {
      result = perpSortedList;
    } else {
      const dynamicTab = categoryTabs.find((t) => t.tabId === displayActiveTab);
      if (dynamicTab) {
        const dynamicItems = getPerpTokenSelectorDynamicTabItems({
          items: perpSortedList,
          tokens: dynamicTab.tokens,
          filteredQuery: searchQuery,
        });
        if (activeDynamicTabUserSort && sortField) {
          result = dynamicItems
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
          result = dynamicItems;
        }
      } else {
        result = perpSortedList;
      }
    }

    if (perfStartTime !== undefined) {
      markTokenSelectorPerfMeasure(perfStartTime, {
        layout: 'mobile',
        phase: 'active-tab',
        activeTab: displayActiveTab,
        primaryTab: displayPrimaryTab,
        sortField,
        sortDirection,
        perpCount: perpSortedList.length,
        spotCount: spotSortedList.length,
        resultCount: result.length,
        searchQueryLength: searchQuery.length,
        dynamicTabCount: categoryTabs.length,
      });
    }

    return result;
  }, [
    displayActiveTab,
    displayPrimaryTab,
    activeDynamicTabUserSort,
    activeFavoritesTabUserSort,
    assetsByDex,
    categoryTabs,
    favoritesOrder.sequence,
    favoriteItems,
    computeSortValues,
    dynamicSortAssetCtxsByDex,
    perpSortedList,
    selectorConfig?.direction,
    selectorConfig?.field,
    sortCompare,
    spotFavoriteSortedList,
    spotMarketCaps,
    spotPriceSnapshot,
    spotSortedList,
    searchQuery,
    tokenSearchAliases,
  ]);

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
    !initialRowsSnapshotDismissed &&
    !searchQuery &&
    isDefaultPerpsSelectorView &&
    mockedListData.length === 0 &&
    cachedInitialListRef.current.length > 0;
  const displayedListData = shouldUseCachedInitialList
    ? cachedInitialListRef.current
    : mockedListData;

  useEffect(() => {
    if (!platformEnv.isNativeIOS || initialRowsSnapshotDismissed) {
      return;
    }
    initialListRenderedRef.current = false;
    initialListRenderedIndexesRef.current.clear();
    setHasInitialListRendered(false);
  }, [activeTab, initialRowsSnapshotDismissed, shouldUseCachedInitialList]);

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

  const markInitialListRowRendered = useCallback(
    (index: number) => {
      if (initialListRenderedRef.current) {
        return;
      }
      if (index >= IOS_INITIAL_ROWS_SNAPSHOT_COUNT) {
        return;
      }
      initialListRenderedIndexesRef.current.add(index);
      const targetCount = Math.min(
        IOS_INITIAL_ROWS_SNAPSHOT_COUNT,
        displayedListData.length,
      );
      if (initialListRenderedIndexesRef.current.size < targetCount) {
        return;
      }
      initialListRenderedRef.current = true;
      requestAnimationFrame(() => {
        setHasInitialListRendered(true);
      });
    },
    [displayedListData.length],
  );

  const renderItem = useCallback(
    ({
      item: mockedToken,
      index,
    }: {
      item: ITokenSelectorListItem;
      index: number;
    }) => {
      const row = (
        <PerpTokenSelectorRow
          isOnModal
          mockedToken={mockedToken}
          onPress={handleSelectToken}
          skipMarkRequired
        />
      );
      if (
        !platformEnv.isNativeIOS ||
        index >= IOS_INITIAL_ROWS_SNAPSHOT_COUNT
      ) {
        return row;
      }
      return (
        <Stack width="100%" onLayout={() => markInitialListRowRendered(index)}>
          {row}
        </Stack>
      );
    },
    [handleSelectToken, markInitialListRowRendered],
  );

  const handleSortPress = useCallback(
    (field: IPerpTokenSortField) => {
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
      selectorConfig,
      setSelectorConfig,
      tradingUiMode,
    ],
  );
  const isVolumeSortActive = isPerpTokenSelectorSortFieldActive({
    activeTab,
    field: 'volume24h',
    sortField: selectorConfig?.field,
    sortSource: selectorConfig?.sortSource,
    sortSourceTab: selectorConfig?.sortSourceTab,
  });
  const isChangeSortActive = isPerpTokenSelectorSortFieldActive({
    activeTab,
    field: 'change24hPercent',
    sortField: selectorConfig?.field,
    sortSource: selectorConfig?.sortSource,
    sortSourceTab: selectorConfig?.sortSourceTab,
  });
  const headerSortDirection = selectorConfig?.direction ?? 'desc';

  let listEmptyComponent: ReactNode;
  const shouldShowSpotLoadingEmptyState =
    spotLoading && isPerpTokenSelectorSpotTab(displayPrimaryTab);
  const shouldHidePerpsHydratingEmptyState =
    !searchQuery &&
    isPerpTokenSelectorPerpsTab(displayPrimaryTab) &&
    perpSortedList.length === 0;
  const shouldShowInitialRowsSnapshot =
    platformEnv.isNativeIOS &&
    !initialRowsSnapshotDismissed &&
    !hasInitialListRendered &&
    !searchQuery &&
    isPerpTokenSelectorPerpsTab(displayPrimaryTab) &&
    displayedListData.length > 0;
  const initialRowsSnapshotData = useMemo<IInitialRowsSnapshotData[]>(() => {
    if (!shouldShowInitialRowsSnapshot) {
      return [];
    }
    return displayedListData
      .slice(0, IOS_INITIAL_ROWS_SNAPSHOT_COUNT)
      .map((mockedToken) => {
        const assetId = mockedToken.assetId;
        const dexIndex = mockedToken.dexIndex;
        const ctxIndex =
          typeof assetId === 'number'
            ? toCtxIndex(assetId, dexIndex)
            : undefined;
        const rawAssetCtx =
          typeof ctxIndex === 'number'
            ? assetCtxsByDex?.[dexIndex]?.[ctxIndex]
            : undefined;
        return {
          mockedToken,
          assetCtx: rawAssetCtx
            ? perpsUtils.formatAssetCtx(rawAssetCtx)
            : undefined,
        };
      });
  }, [assetCtxsByDex, displayedListData, shouldShowInitialRowsSnapshot]);
  if (shouldShowSpotLoadingEmptyState) {
    listEmptyComponent = (
      <YStack p="$5" alignItems="center">
        <Spinner size="small" />
      </YStack>
    );
  } else if (
    isPerpTokenSelectorFavoritesTab(displayActiveTab) &&
    !searchQuery &&
    isFavoritesReady
  ) {
    listEmptyComponent = (
      <FavoritesEmptyState assetsByDex={assetsByDex} isMobile />
    );
  } else {
    listEmptyComponent = (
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
  }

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
            dismissInitialRowsSnapshot();
            const afterTrim = nativeEvent.text.trim();
            setSearchQuery(afterTrim);
          },
          searchBarInputValue: undefined, // keep value undefined to make SearchBar Input debounce works
        }}
      />
      <Stack flexShrink={0}>
        <XStack borderBottomWidth="$px" borderBottomColor="$borderSubdued">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            bounces={false}
            width="100%"
            contentContainerStyle={{ minWidth: '100%' }}
          >
            <XStack minWidth="100%">
              {primaryTabs.map((tab) => (
                <PrimaryTabItem
                  key={tab.tabId}
                  id={tab.tabId}
                  name={tab.name}
                  isFocused={displayPrimaryTab === tab.tabId}
                  onPress={setPrimaryTab}
                />
              ))}
            </XStack>
          </ScrollView>
        </XStack>
        {showCategoryTabs ? (
          <Stack>
            <ScrollableFilterBar
              selectedItemId={displayActiveTab}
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
                  isFocused={displayActiveTab === tab.tabId}
                  onPress={handleCategoryTabPress}
                />
              ))}
            </ScrollableFilterBar>
          </Stack>
        ) : null}
      </Stack>
      <XStack px="$4" pt="$3" pb="$0.5" justifyContent="space-between">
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
            direction={isVolumeSortActive ? headerSortDirection : undefined}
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
            direction={isChangeSortActive ? headerSortDirection : undefined}
            alignEnd
          />
        </XStack>
      </XStack>
      <Page.Body>
        <YStack flex={1}>
          {isListReady ? (
            <ListView
              useFlashList
              key={`${activeTab}-${
                shouldUseCachedInitialList ? 'cached' : 'live'
              }`}
              ref={listRef}
              keyExtractor={keyExtractor}
              estimatedItemSize={TOKEN_SELECTOR_SNAPSHOT_ROW_HEIGHT}
              windowSize={
                platformEnv.isNativeIOS ? IOS_LIVE_LIST_WINDOW_SIZE : 3
              }
              initialNumToRender={
                platformEnv.isNativeIOS ? IOS_INITIAL_ROWS_SNAPSHOT_COUNT : 5
              }
              decelerationRate="normal"
              showsVerticalScrollIndicator={false}
              nestedScrollEnabled={platformEnv.isNativeAndroid}
              {...tokenSelectorScrollBehaviorProps}
              {...tokenSelectorFirstDrawProps}
              contentContainerStyle={{
                paddingBottom: Math.max(bottom, tabBarOffset, 10),
              }}
              data={displayedListData}
              renderItem={renderItem}
              ListEmptyComponent={
                shouldHidePerpsHydratingEmptyState ? null : listEmptyComponent
              }
            />
          ) : null}
          {initialRowsSnapshotData.length > 0 ? (
            <YStack
              position="absolute"
              top={0}
              left={0}
              right={0}
              zIndex={1}
              bg="$bgApp"
              pointerEvents="none"
            >
              {initialRowsSnapshotData.map(({ assetCtx, mockedToken }) => (
                <Stack
                  key={`initial-${getTokenSelectorListItemKey(mockedToken)}`}
                  width="100%"
                >
                  <InitialRowsSnapshotRow
                    mockedToken={mockedToken}
                    assetCtx={assetCtx}
                  />
                </Stack>
              ))}
            </YStack>
          ) : null}
        </YStack>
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
