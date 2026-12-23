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
  const markets = deferRows ? undefined : category.markets;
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
  // -1 leaves even the selected page empty through measurement and reveal.
  // Build it on the next frame, then expand one page per side per frame.
  const [builtDistance, setBuiltDistance] = useState(
    platformEnv.isNative ? -1 : Infinity,
  );
  const canBuildRows = isPagerVisible && isHomeFocused && !!emptyState;
  useEffect(() => {
    if (!canBuildRows || builtDistance >= categories.length) return;
    const frame = requestAnimationFrame(() =>
      setBuiltDistance((distance) => distance + 1),
    );
    return () => cancelAnimationFrame(frame);
  }, [builtDistance, categories.length, canBuildRows]);
  const themeVariant = useThemeVariant();
  const pages = useMemo(
    () => categories.map(({ id }) => ({ key: id, name: id })),
    [categories],
  );
  const pageOrder = platformEnv.isNativeIOS
    ? JSON.stringify(pages.map((page) => page.key))
    : undefined;
  const pageCount = useRef(pages.length);
  const isSwiping = useRef(false);
  const pendingSync = useRef<
    { key: string; order?: string; frame?: number } | undefined
  >(undefined);
  const cancelPageSync = useCallback(() => {
    const frame = pendingSync.current?.frame;
    if (frame !== undefined) cancelAnimationFrame(frame);
    pendingSync.current = undefined;
  }, []);
  useEffect(() => cancelPageSync, [cancelPageSync]);
  // Tap commands switch immediately; swipe progress still follows the native
  // pager. The controller preserves identity when server categories change.
  const controller = useAppPagerController({
    pages,
    initialTabName: selectedCategoryId,
    pagerRef,
    animationEnabled: false,
    removedPageFallback: { tabName: 'perps' },
    onSelectionChange: ({ tabName }) => onCategoryChange(tabName),
    onBeforeCommand: (index, _, reason) => {
      if (!platformEnv.isNativeIOS) return;
      if (reason === 'command') {
        // iOS may drop this tap too, so the pending resend must follow it
        // instead of a swipe that is still settling.
        isSwiping.current = false;
        if (pendingSync.current) pendingSync.current.key = pages[index].key;
        return;
      }
      cancelPageSync();
      if (reason !== 'reconcile') return;
      const addedPages = pages.length > pageCount.current;
      pageCount.current = pages.length;
      if (!pagerRef.current) return;
      // iOS drops commands for unmounted slots, and a reorder may emit no layout.
      pendingSync.current = {
        key: pages[index].key,
        order: pageOrder,
        frame: addedPages ? undefined : requestAnimationFrame(syncAfterLayout),
      };
    },
  });
  const { jumpToTab, indexDecimal } = controller;
  // iOS keeps its numeric page when slots change, so update this with the slot
  // order, but keep it stable across taps and swipes.
  const initialPage = useRef<{ order?: string; index: number } | undefined>(
    undefined,
  );
  if (
    hasShownHome &&
    (!initialPage.current || initialPage.current.order !== pageOrder)
  ) {
    initialPage.current = { order: pageOrder, index: controller.selectedIndex };
  }
  function syncAfterLayout() {
    const pending = pendingSync.current;
    if (!pending || pending.order !== pageOrder || isSwiping.current) return;
    cancelPageSync();
    controller.syncCurrentPage(
      pages.findIndex((page) => page.key === pending.key),
    );
  }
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
      initialPage={initialPage.current?.index}
      scrollEnabled={!platformEnv.isNative || isLayoutReady}
      onLayout={({ nativeEvent }) => {
        if (nativeEvent.layout.width > 0 && nativeEvent.layout.height > 0) {
          setHasViewport(true);
        }
      }}
      // Keep scroller ownership stable while switching categories, as the Home
      // pager does. Recreating a page also reattaches the shared native header.
      pageRetentionDistance={categories.length}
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
          {renderCategories(jumpToTab, indexDecimal)}
        </YStack>
      }
      onPageScroll={
        platformEnv.isNative
          ? // Reanimated intercepts this processed handler on the native host.
            (nativePageScroll as unknown as typeof handlePageScroll)
          : handlePageScroll
      }
      onPageSelected={({ nativeEvent }) => {
        const category = categories[nativeEvent.position];
        if (category) {
          if (pendingSync.current && isSwiping.current) {
            pendingSync.current.key = category.id;
          }
          controller.selectIndex(nativeEvent.position);
        }
      }}
      onPageScrollStateChanged={({ nativeEvent }) => {
        isSwiping.current = nativeEvent.pageScrollState !== 'idle';
        // iOS rebuilds slots only after a swipe, so resend its page then.
        syncAfterLayout();
        if (nativeEvent.pageScrollState === 'dragging') {
          // Refresh the neighboring snapshots in case quotes arrived after mount.
          setSwipeRevision((revision) => revision + 1);
        }
      }}
    >
      {categories.map((category, index) => (
        <View
          key={category.id}
          collapsable={false}
          style={LIST_STYLE}
          onLayout={platformEnv.isNativeIOS ? syncAfterLayout : undefined}
        >
          <SimpleMarketPage
            favorites={favorites}
            category={category}
            isSelected={isHomeFocused && category.id === controller.focusedName}
            deferRows={
              Math.abs(index - controller.selectedIndex) > builtDistance
            }
            swipeRevision={
              isHomeFocused && Math.abs(index - controller.selectedIndex) === 1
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
