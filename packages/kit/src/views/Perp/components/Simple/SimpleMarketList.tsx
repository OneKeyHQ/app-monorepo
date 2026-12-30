import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';

import { View } from 'react-native';
import {
  CollapsiblePagerView,
  ScrollEdgeEffect,
} from 'react-native-pager-view';
import Animated, { useEvent } from 'react-native-reanimated';

import {
  XStack,
  YStack,
  useScrollContentTabBarOffset,
  useTheme,
} from '@onekeyhq/components';
import { useAppPagerController } from '@onekeyhq/kit/src/components/AppPager/useAppPagerController';
import { NativePerpsMarketList } from '@onekeyhq/kit/src/components/NativePerpsMarketList';
import type { IPerpsMarketRowItem } from '@onekeyhq/kit/src/components/NativePerpsMarketList/marketNativeListRows';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import { useSimpleMarketAssetCtxs } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  getDexIndexByAssetId,
  toCtxIndex,
} from '@onekeyhq/shared/src/utils/perpsDexUtils';
import {
  getHyperliquidTokenImageUris,
  getTokenSubtitle,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { ITokenSearchAliases } from '@onekeyhq/shared/src/utils/perpsUtils';
import type {
  IPerpsAssetCtx,
  IPerpsUniverse,
} from '@onekeyhq/shared/types/hyperliquid';

import { getSimpleMarketQuote } from '../../utils/simpleDisplay';

import type { useSimpleMarketFavorites } from './useSimpleMarketFavorites';
import type { CollapsiblePagerViewOnPageScrollEvent } from 'react-native-pager-view';
import type { SharedValue } from 'react-native-reanimated';

const LIST_STYLE = { flex: 1 };
const MEASURING_PAGER_STYLE = { flex: 1, opacity: 0 };
const AnimatedMarketPager =
  Animated.createAnimatedComponent(CollapsiblePagerView);

type IMarketCategory = { id: string; markets: IPerpsUniverse[] };
type IMarketPageProps = {
  favorites: ReturnType<typeof useSimpleMarketFavorites>;
  category: IMarketCategory;
  isSelected: boolean;
  deferRows: boolean;
  swipeRevision?: number;
  onOpen: (coin: string) => void;
  tokenSearchAliases?: ITokenSearchAliases;
  emptyState?: ReactElement;
  refreshing: boolean;
  onRefresh: () => void;
};

// Native loading rows are 56pt. Match the actual 72pt market rows instead.
const MarketSkeleton = memo(function MarketSkeleton() {
  return (
    <YStack>
      {Array.from({ length: 10 }, (_, index) => (
        <XStack key={index} height={72} alignItems="center" gap="$3">
          <YStack width={32} height={32} borderRadius="$full" bg="$neutral4" />
          <YStack flex={1} gap="$2">
            <YStack width="$16" height="$4" borderRadius="$1" bg="$neutral4" />
            <YStack width="$12" height="$3" borderRadius="$1" bg="$neutral4" />
          </YStack>
          <YStack width="$20" height="$4" borderRadius="$1" bg="$neutral4" />
          <YStack width="$16" height="$8" borderRadius="$2" bg="$neutral4" />
        </XStack>
      ))}
    </YStack>
  );
});

const SimpleMarketPage = memo(function SimpleMarketPage({
  favorites,
  category,
  isSelected,
  deferRows,
  swipeRevision,
  onOpen,
  tokenSearchAliases,
  emptyState,
  refreshing,
  onRefresh,
}: IMarketPageProps) {
  const tabOffset = useScrollContentTabBarOffset();
  const theme = useTheme();
  const themeVariant = useThemeVariant();
  const contexts = useSimpleMarketAssetCtxs(isSelected && !deferRows);
  // Fill the visible list and a scroll buffer before formatting the full
  // universe. The following commit expands it without waiting for a frame.
  const markets = useMemo(() => {
    if (!deferRows) return category.markets;
    return isSelected ? category.markets.slice(0, 20) : undefined;
  }, [category.markets, deferRows, isSelected]);
  const pending = !markets || !emptyState;
  // Keep identity and formatted quotes for unchanged contracts between feed ticks.
  const quoteReaders = useMemo(
    () =>
      markets?.map((market) => {
        const dex = getDexIndexByAssetId(market.assetId);
        const index = toCtxIndex(market.assetId, dex);
        const identity = {
          ...parseDexCoin(market.name),
          name: market.name,
          testID: `perps-simple-market-${market.name}`,
          maxLeverage: market.maxLeverage,
          tokenImageUrl: getHyperliquidTokenImageUris(market.name)[0],
          subtitle: getTokenSubtitle(market.name, tokenSearchAliases),
        };
        let previous: IPerpsAssetCtx | undefined;
        let token: IPerpsMarketRowItem = identity;
        return (snapshot: typeof contexts, active: boolean) => {
          const raw = snapshot?.[dex]?.[index];
          if (!raw && !active) return token;
          if (
            raw?.markPx !== previous?.markPx ||
            raw?.prevDayPx !== previous?.prevDayPx ||
            raw?.dayNtlVlm !== previous?.dayNtlVlm
          ) {
            token = raw
              ? { ...identity, ...getSimpleMarketQuote(raw) }
              : identity;
            previous = raw;
          }
          return token;
        };
      }),
    [markets, tokenSearchAliases],
  );
  const tokens = useMemo(
    () => quoteReaders?.map((read) => read(contexts, isSelected)) ?? [],
    [quoteReaders, contexts, isSelected],
  );
  return (
    <NativePerpsMarketList
      favorites={favorites}
      tokens={tokens}
      pendingQuoteText={
        isSelected || (swipeRevision ?? 0) > 0 ? '- -' : undefined
      }
      onMoveFavoriteToTop={
        category.id === 'favorites' ? favorites.moveToTop : undefined
      }
      onOpen={onOpen}
      listContainerProps={{ paddingBottom: (tabOffset ?? 0) + 16 }}
      listEmpty={
        <YStack mx="$5" py={pending ? '$0' : '$2'}>
          {pending && (isSelected || swipeRevision !== undefined) ? (
            <MarketSkeleton />
          ) : null}
          {pending ? null : emptyState}
        </YStack>
      }
      testID={`perps-simple-market-list-${category.id}`}
      refreshing={refreshing}
      onRefresh={onRefresh}
      backgroundColor={
        themeVariant === 'light' ? theme.bgSubdued.val : theme.bgApp.val
      }
    />
  );
});

type ISimpleMarketListProps = {
  favorites: IMarketPageProps['favorites'];
  hasShownHome: boolean;
  renderOverview: (preview: boolean) => ReactElement;
  categories: IMarketCategory[];
  selectedCategoryId: string;
  onOpen: IMarketPageProps['onOpen'];
  tokenSearchAliases?: ITokenSearchAliases;
  isHomeFocused: boolean;
  renderCategories: (
    onSelect: (tabId: string) => void,
    indexDecimal: SharedValue<number>,
    progressPageIds?: string[],
  ) => ReactElement;
  emptyState?: ReactElement;
  onCategoryChange: (tabId: string) => void;
  refreshing: boolean;
  onRefresh: () => void;
};

export function SimpleMarketList({
  favorites,
  hasShownHome,
  renderOverview,
  categories,
  selectedCategoryId,
  onOpen,
  tokenSearchAliases,
  isHomeFocused,
  renderCategories,
  emptyState,
  onCategoryChange,
  refreshing,
  onRefresh,
}: ISimpleMarketListProps) {
  const pagerRef = useRef<CollapsiblePagerView>(null);
  const [overviewHeight, setOverviewHeight] = useState<number | null>(null);
  const [categoriesHeight, setCategoriesHeight] = useState<number | null>(null);
  const [hasViewport, setHasViewport] = useState(false);
  const [swipeRevision, setSwipeRevision] = useState(0);
  const isLayoutReady =
    hasViewport && overviewHeight !== null && categoriesHeight !== null;
  const isPagerVisible = !platformEnv.isNative || isLayoutReady;
  const isListVisible = isPagerVisible && isHomeFocused;
  const canBuildRows = isListVisible && !!emptyState;
  const [builtPages, setBuiltPages] = useState(() => new Set<string>());
  const themeVariant = useThemeVariant();
  // Until the first iOS page command, follow changes to the slot order
  // (including cached categories), but never feed swipes back into initialPage.
  const initialPage = useRef<{ index: number; order?: string } | undefined>(
    undefined,
  );
  const swipe = useRef<
    { categories: IMarketCategory[]; tappedKey?: string } | undefined
  >(undefined);
  // UIKit retains the old numeric slot until idle. Keep its rows attached
  // until we know which category the swipe landed on.
  const pagerCategories = swipe.current?.categories ?? categories;
  const progressPageIds = useMemo(
    () => pagerCategories.map(({ id }) => id),
    [pagerCategories],
  );
  const pages = useMemo(
    () => progressPageIds.map((id) => ({ key: id, name: id })),
    [progressPageIds],
  );
  const pageOrder = platformEnv.isNativeIOS
    ? JSON.stringify(progressPageIds)
    : undefined;
  const pendingSync = useRef<
    | {
        key: string;
        order: string;
        frame?: number;
      }
    | undefined
  >(undefined);
  const controller = useAppPagerController({
    pages,
    initialTabName: selectedCategoryId,
    pagerRef,
    animationEnabled: false,
    removedPageFallback: { tabName: 'perps' },
    onSelectionChange: ({ tabName }) => onCategoryChange(tabName),
    onBeforeCommand: (index, _, reason) => {
      if (pageOrder === undefined || !pagerRef.current) return;
      if (initialPage.current && !swipe.current)
        initialPage.current.order = undefined;
      if (reason === 'sync') return;
      // Ordinary taps already target mounted slots.
      if (reason === 'command' && !pendingSync.current) {
        return;
      }
      // A reorder can land after idle but before the tap reaches UIKit.
      // Rebase the outstanding selection until a gesture or native ack replaces it.
      const requested =
        reason === 'reconcile' && pendingSync.current
          ? pendingSync.current.key
          : pages[index].key;
      pendingSync.current = {
        key: progressPageIds.includes(requested) ? requested : 'perps',
        order: pageOrder,
      };
      // A reorder with no size change won't emit a layout event.
      scheduleSync();
    },
  });
  const { jumpToTab, selectIndex, indexDecimal, selectedIndex, focusedName } =
    controller;
  if (
    hasShownHome &&
    (!initialPage.current ||
      (initialPage.current.order && initialPage.current.order !== pageOrder))
  ) {
    initialPage.current = { index: selectedIndex, order: pageOrder };
  }
  const selectCategory = useCallback(
    (id: string) => {
      if (swipe.current) {
        swipe.current.tappedKey = id;
        return;
      }
      // A tap on Favorites or All must not lock the initial slot before
      // the dynamic categories have arrived.
      if (initialPage.current?.order && pages.length === 2 && !swipeRevision) {
        const index = pages.findIndex(({ key }) => key === id);
        if (index < 0) return;
        initialPage.current.index = index;
        indexDecimal.value = index;
        selectIndex(index);
        return;
      }
      jumpToTab(id);
    },
    [indexDecimal, jumpToTab, pages, selectIndex, swipeRevision],
  );

  // Fabric layout can precede UIKit's deferred slot rebuild. Coalesce the
  // layout callbacks and wait for selection acknowledgement, not dispatch.
  function scheduleSync() {
    const pending = pendingSync.current;
    if (
      !pending ||
      pending.order !== pageOrder ||
      swipe.current ||
      pending.frame !== undefined
    ) {
      return;
    }
    pending.frame = requestAnimationFrame(() => {
      pending.frame = undefined;
      if (
        pendingSync.current !== pending ||
        !pagerRef.current ||
        swipe.current
      ) {
        return;
      }
      controller.syncCurrentPage(
        pages.findIndex(({ key }) => key === pending.key),
      );
    });
  }
  // The selected list renders with the first usable layout. Keep it mounted
  // across taps and build the remaining categories one distance per frame.
  useEffect(() => {
    if (!platformEnv.isNative || !canBuildRows) return;
    if (!builtPages.has(focusedName)) {
      setBuiltPages(new Set(builtPages).add(focusedName));
      return;
    }
    const distances = pages.map(({ key }, index) =>
      builtPages.has(key) ? Infinity : Math.abs(index - selectedIndex),
    );
    const nearest = Math.min(...distances);
    if (!Number.isFinite(nearest)) return;
    const frame = requestAnimationFrame(() => {
      setBuiltPages(
        new Set(
          pages
            .filter(
              (_, index) =>
                distances[index] === nearest || distances[index] === Infinity,
            )
            .map(({ key }) => key),
        ),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [builtPages, canBuildRows, focusedName, pages, selectedIndex]);

  // Native colors track the gesture on the UI thread, even while market data
  // is updating on the JS thread. Web supplies progress from its DOM pager.
  const nativePageScroll = useEvent<
    CollapsiblePagerViewOnPageScrollEvent['nativeEvent']
  >(
    (event) => {
      'worklet';
      indexDecimal.value = event.position + event.offset;
    },
    ['onPageScroll'],
  );
  const handlePageScroll = useCallback(
    ({ nativeEvent }: CollapsiblePagerViewOnPageScrollEvent) => {
      indexDecimal.value = nativeEvent.position + nativeEvent.offset;
    },
    [indexDecimal],
  );

  const overview = useMemo(
    () => (hasShownHome ? renderOverview(false) : null),
    [hasShownHome, renderOverview],
  );
  const pager = hasShownHome && (
    <AnimatedMarketPager
      ref={pagerRef}
      testID="perps-simple-market-pager"
      // Keep measuring the native slots without exposing placeholder insets.
      style={isPagerVisible ? LIST_STYLE : MEASURING_PAGER_STYLE}
      pointerEvents={isPagerVisible ? 'auto' : 'none'}
      accessibilityElementsHidden={!isPagerVisible}
      importantForAccessibility={
        isPagerVisible ? 'auto' : 'no-hide-descendants'
      }
      initialPage={initialPage.current?.index ?? selectedIndex}
      scrollEnabled={!platformEnv.isNative || isLayoutReady}
      onLayout={({ nativeEvent }) => {
        if (nativeEvent.layout.width > 0 && nativeEvent.layout.height > 0) {
          setHasViewport(true);
        }
      }}
      // Keep scroller ownership stable while switching categories, as the Home
      // pager does. Recreating a page also reattaches the shared native header.
      pageRetentionDistance={pagerCategories.length}
      {...(platformEnv.isNative
        ? {
            nestedScrollEnabled: true,
            nativeSmoothHeaderScrollEnabled: isLayoutReady,
          }
        : {})}
      // iOS also uses this edge boundary to clip both pages below the sticky
      // bar while their lists retain different vertical scroll positions.
      {...(platformEnv.isNativeIOS
        ? {
            topScrollEdgeEffect: ScrollEdgeEffect.Hard,
            topOverlayColorScheme: themeVariant,
          }
        : {})}
      headerHeight={overviewHeight ?? 1}
      stickyHeaderHeight={categoriesHeight ?? 48}
      header={
        <YStack
          testID="perps-simple-overview"
          collapsable={false}
          flexShrink={0}
          bg={themeVariant === 'light' ? '$bgSubdued' : '$bgApp'}
          // Clip late positions to the old inset until the sticky bar moves.
          height={overviewHeight ?? undefined}
          overflow="hidden"
          style={{ position: 'absolute', top: 0, left: 0, right: 0 }}
        >
          <YStack
            collapsable={false}
            flexShrink={0}
            onLayout={({ nativeEvent }) => {
              // Moving the native header must not replace the last measured content
              // height with an empty layout and reset the shared header offset.
              const height = Math.ceil(nativeEvent.layout.height);
              if (Number.isFinite(height) && height > 0) {
                setOverviewHeight(height);
              }
            }}
          >
            {overview}
          </YStack>
        </YStack>
      }
      stickyHeader={
        <YStack
          testID="perps-simple-sticky-categories"
          collapsable={false}
          flexShrink={0}
          position="absolute"
          top={0}
          left={0}
          right={0}
          bg={themeVariant === 'light' ? '$bgSubdued' : '$bgApp'}
          pt="$2"
          pb="$4"
          onLayout={({ nativeEvent }) => {
            const height = Math.ceil(nativeEvent.layout.height);
            if (Number.isFinite(height) && height > 0) {
              setCategoriesHeight(height);
            }
          }}
        >
          {renderCategories(
            selectCategory,
            indexDecimal,
            pagerCategories !== categories ? progressPageIds : undefined,
          )}
        </YStack>
      }
      onPageScroll={
        platformEnv.isNative
          ? // Reanimated intercepts this processed handler on the native host.
            (nativePageScroll as unknown as typeof handlePageScroll)
          : handlePageScroll
      }
      onPageSelected={({ nativeEvent }) => {
        const pending = pendingSync.current;
        if (swipe.current?.tappedKey) return;
        const id = pagerCategories[nativeEvent.position]?.id;
        const index = pages.findIndex(({ key }) => key === id);
        if (index < 0 || !id) return;
        if (pending) {
          if (swipe.current) pending.key = id;
          else if (pending.key !== id) return;
          else pendingSync.current = undefined;
        }
        controller.selectIndex(index);
      }}
      onPageScrollStateChanged={({ nativeEvent }) => {
        if (nativeEvent.pageScrollState === 'idle' && swipe.current) {
          const { tappedKey } = swipe.current;
          swipe.current = undefined;
          if (pagerCategories !== categories) {
            setSwipeRevision((revision) => revision + 1);
          }
          if (tappedKey && pageOrder !== undefined) {
            pendingSync.current = {
              key: categories.some(({ id }) => id === tappedKey)
                ? tappedKey
                : 'perps',
              order: pageOrder,
            };
          }
          scheduleSync();
        }
        if (nativeEvent.pageScrollState === 'dragging') {
          if (platformEnv.isNativeIOS) {
            // A newer drag supersedes a tap but still uses the original slots.
            swipe.current = { categories: pagerCategories };
          }
          // Refresh the neighboring snapshots in case quotes arrived after mount.
          setSwipeRevision((revision) => revision + 1);
        }
      }}
    >
      {pagerCategories.map((category, index) => (
        <View
          key={category.id}
          collapsable={false}
          style={LIST_STYLE}
          onLayout={platformEnv.isNativeIOS ? scheduleSync : undefined}
        >
          <SimpleMarketPage
            favorites={favorites}
            category={category}
            isSelected={isListVisible && category.id === focusedName}
            deferRows={
              !!platformEnv.isNative &&
              !builtPages.has(category.id) &&
              (builtPages.size === 0 || index !== selectedIndex)
            }
            swipeRevision={
              isListVisible && Math.abs(index - selectedIndex) === 1
                ? swipeRevision
                : undefined
            }
            onOpen={onOpen}
            tokenSearchAliases={tokenSearchAliases}
            emptyState={emptyState}
            refreshing={refreshing}
            onRefresh={onRefresh}
          />
        </View>
      ))}
    </AnimatedMarketPager>
  );

  return (
    <>
      {pager}
      {!isPagerVisible ? (
        <YStack
          testID="perps-simple-home-preview"
          position="absolute"
          inset={0}
          overflow="hidden"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {renderOverview(true)}
        </YStack>
      ) : null}
    </>
  );
}
