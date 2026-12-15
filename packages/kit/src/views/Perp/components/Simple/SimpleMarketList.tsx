import {
  memo,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';
import { View } from 'react-native';
import {
  CollapsiblePagerView,
  ScrollEdgeEffect,
} from 'react-native-pager-view';
import Animated, { useEvent } from 'react-native-reanimated';

import {
  Spinner,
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

import { PerpSelectedPairContext } from '../../PerpTabLayout/perpTabLayoutState';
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
  pendingQuoteText: string;
  swipeRevision?: number;
  onOpen: (coin: string) => void;
  tokenSearchAliases?: ITokenSearchAliases;
  emptyState: ReactElement;
  refreshing: boolean;
  onRefresh: () => void;
};

const SimpleMarketPage = memo(function SimpleMarketPage({
  favorites,
  category,
  isSelected,
  pendingQuoteText,
  swipeRevision,
  onOpen,
  tokenSearchAliases,
  emptyState,
  refreshing,
  onRefresh,
}: IMarketPageProps) {
  const tabOffset = useScrollContentTabBarOffset();
  const selectedCoin = useContext(PerpSelectedPairContext);
  const theme = useTheme();
  const themeVariant = useThemeVariant();
  const contexts = useSimpleMarketAssetCtxs(isSelected);
  // Keep identity and formatted quotes for unchanged contracts between feed ticks.
  const quoteReaders = useMemo(
    () =>
      category.markets.map((market) => {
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
    [category.markets, tokenSearchAliases],
  );
  const tokens = useMemo(
    () => quoteReaders.map((read) => read(contexts, isSelected)),
    [quoteReaders, contexts, isSelected],
  );
  return (
    <NativePerpsMarketList
      favorites={favorites}
      tokens={tokens}
      selectedCoin={selectedCoin}
      pendingQuoteText={
        isSelected || (swipeRevision ?? 0) > 0 ? pendingQuoteText : undefined
      }
      onMoveFavoriteToTop={
        category.id === 'favorites' ? favorites.moveToTop : undefined
      }
      onOpen={onOpen}
      listContainerProps={{ paddingBottom: (tabOffset ?? 0) + 16 }}
      listEmpty={
        <YStack mx="$5" py="$2">
          {emptyState}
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
  overview: ReactElement;
  categories: IMarketCategory[];
  selectedCategoryId: string;
  onOpen: IMarketPageProps['onOpen'];
  tokenSearchAliases?: ITokenSearchAliases;
  isHomeFocused: boolean;
  renderCategories: (
    onSelect: (tabId: string) => void,
    indexDecimal: SharedValue<number>,
  ) => ReactElement;
  emptyState: ReactElement;
  onCategoryChange: (tabId: string) => void;
  refreshing: boolean;
  onRefresh: () => void;
};

export function SimpleMarketList({
  favorites,
  overview,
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

  const pager = (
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
      initialPage={controller.initialIndex}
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
          // Measure independently of the pager slot's previous height.
          style={{ position: 'absolute', top: 0, left: 0, right: 0 }}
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
          position="absolute"
          inset={0}
          alignItems="center"
          justifyContent="center"
          pointerEvents="none"
        >
          <Spinner size="large" testID="perps-simple-market-list-loading" />
        </YStack>
      ) : null}
    </>
  );
}
