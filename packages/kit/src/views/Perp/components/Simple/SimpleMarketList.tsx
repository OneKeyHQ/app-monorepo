import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';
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
import { ETranslations } from '@onekeyhq/shared/src/locale';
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
  pendingQuoteText: string;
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
  pendingQuoteText,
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
        isSelected || (swipeRevision ?? 0) > 0 ? pendingQuoteText : undefined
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
  const intl = useIntl();
  const pendingQuoteText = intl.formatMessage({
    id: ETranslations.tray_loading_title,
  });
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
  // Tap commands switch immediately; swipe progress still follows the native
  // pager. The controller preserves identity when server categories change.
  const controller = useAppPagerController({
    pages,
    initialTabName: selectedCategoryId,
    pagerRef,
    animationEnabled: false,
    removedPageFallback: { tabName: 'perps' },
    onSelectionChange: ({ tabName }) => onCategoryChange(tabName),
  });
  const { jumpToTab, indexDecimal } = controller;
  // Tabs may reorder before mount. iOS can reapply a changed initialPage
  // after mount, so leave subsequent navigation to the controller.
  const initialPage = useRef<number | undefined>(undefined);
  if (hasShownHome && initialPage.current === undefined) {
    initialPage.current = controller.selectedIndex;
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
      initialPage={initialPage.current}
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
        if (categories[nativeEvent.position]) {
          controller.selectIndex(nativeEvent.position);
        }
      }}
      onPageScrollStateChanged={({ nativeEvent }) => {
        if (nativeEvent.pageScrollState === 'dragging') {
          // Refresh the neighboring snapshots in case quotes arrived after mount.
          setSwipeRevision((revision) => revision + 1);
        }
      }}
    >
      {categories.map((category, index) => (
        <View key={category.id} collapsable={false} style={LIST_STYLE}>
          <SimpleMarketPage
            favorites={favorites}
            category={category}
            isSelected={isHomeFocused && category.id === controller.focusedName}
            deferRows={
              Math.abs(index - controller.selectedIndex) > builtDistance
            }
            pendingQuoteText={pendingQuoteText}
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
