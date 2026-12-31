import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  GradientMask,
  ScrollView,
  XStack,
  useMedia,
} from '@onekeyhq/components';
import { ScrollableFilterBar } from '@onekeyhq/kit/src/components/ScrollableFilterBar';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useNetworkFilterScroll } from '../../hooks/useNetworkFilterScroll';
import {
  CategoryFilterItem,
  CategoryFilterItemWithLayout,
  MARKET_MOBILE_CATEGORY_CHIP_PROPS,
} from '../CategoryFilterItem';

export type IWatchlistFilterType = 'all' | 'spot' | 'stocks' | 'perps';

export const DEFAULT_WATCHLIST_FILTER: IWatchlistFilterType = 'all';

interface IMarketWatchlistCategorySelectorProps {
  selectedFilter: IWatchlistFilterType;
  onSelectFilter: (filter: IWatchlistFilterType) => void;
  containerStyle?: Record<string, unknown>;
}

export function useWatchlistFilterCategories() {
  const intl = useIntl();
  return useMemo(
    () => [
      {
        id: 'all' as const,
        name: intl.formatMessage({ id: ETranslations.global_all }),
      },
      {
        id: 'spot' as const,
        // Borrowed Prime key: it is the only "Crypto" string translated as
        // "cryptocurrency" in every locale (`global_crypto` reads "coin type").
        name: intl.formatMessage({
          id: ETranslations.prime_crypto_payment__label,
        }),
      },
      {
        id: 'stocks' as const,
        // The only existing "Stocks" string; a Market-specific key is an
        // i18n follow-up.
        name: intl.formatMessage({
          id: ETranslations.perps_token_selector_stocks,
        }),
      },
      {
        id: 'perps' as const,
        name: intl.formatMessage({ id: ETranslations.global_perp }),
      },
    ],
    [intl],
  );
}

function MarketWatchlistCategorySelectorMobile({
  selectedFilter,
  onSelectFilter,
  containerStyle,
}: IMarketWatchlistCategorySelectorProps) {
  const categories = useWatchlistFilterCategories();
  const handleSelect = useCallback(
    (id: string) => onSelectFilter(id as IWatchlistFilterType),
    [onSelectFilter],
  );

  return (
    <ScrollableFilterBar
      selectedItemId={selectedFilter}
      itemGap="$2"
      itemPr="$3"
      contentContainerStyle={containerStyle}
    >
      {categories.map((c) => (
        <CategoryFilterItemWithLayout
          key={c.id}
          id={c.id}
          name={c.name}
          isSelected={c.id === selectedFilter}
          onPress={() => handleSelect(c.id)}
          {...MARKET_MOBILE_CATEGORY_CHIP_PROPS}
        />
      ))}
    </ScrollableFilterBar>
  );
}

function MarketWatchlistCategorySelectorDesktop({
  selectedFilter,
  onSelectFilter,
  containerStyle,
}: IMarketWatchlistCategorySelectorProps) {
  const categories = useWatchlistFilterCategories();
  const handleSelect = useCallback(
    (id: string) => onSelectFilter(id as IWatchlistFilterType),
    [onSelectFilter],
  );

  const {
    scrollViewRef,
    shouldShowLeftGradient,
    shouldShowRightGradient,
    handleLayout,
    handleContentSizeChange,
    handleItemLayout,
    handleScroll,
  } = useNetworkFilterScroll();

  return (
    // Same plain frame the Stocks selector uses: the shared toolbar band owns
    // the spacing, so the selector carries no border, margin or padding.
    <XStack
      position="relative"
      maxWidth="100%"
      overflow="hidden"
      {...containerStyle}
    >
      <XStack flex={1} position="relative">
        <ScrollView
          ref={scrollViewRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          onLayout={handleLayout}
          onContentSizeChange={handleContentSizeChange}
        >
          <XStack gap="$0.5">
            {categories.map((c) => (
              <CategoryFilterItem
                key={c.id}
                name={c.name}
                isSelected={c.id === selectedFilter}
                onPress={() => handleSelect(c.id)}
                onLayout={(event) => handleItemLayout(c.id, event)}
              />
            ))}
          </XStack>
        </ScrollView>

        <GradientMask
          opacity={shouldShowLeftGradient ? 1 : 0}
          position="left"
        />
        <GradientMask
          opacity={shouldShowRightGradient ? 1 : 0}
          position="right"
        />
      </XStack>
    </XStack>
  );
}

function MarketWatchlistCategorySelectorImpl(
  props: IMarketWatchlistCategorySelectorProps,
) {
  const { md } = useMedia();
  const shouldUseMobileSelector = md || platformEnv.isNative;

  if (shouldUseMobileSelector) {
    return <MarketWatchlistCategorySelectorMobile {...props} />;
  }

  return <MarketWatchlistCategorySelectorDesktop {...props} />;
}

export const MarketWatchlistCategorySelector = memo(
  MarketWatchlistCategorySelectorImpl,
);
