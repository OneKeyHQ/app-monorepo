import { useCallback } from 'react';

import type { IMarketAccountPortfolioDisplayItem } from '@onekeyhq/shared/types/marketV2';

import { MarketDetailList } from '../../layout/MarketDetailScroll';

import { PortfolioItemNormal } from './layout/PortfolioItemNormal';
import { PortfolioItemSmall } from './layout/PortfolioItemSmall';
import { portfolioItemKey } from './portfolioItemKey';

import type { IPortfolioListProps } from './Portfolio';

const CONTENT_CONTAINER_STYLE = { flexGrow: 1, paddingBottom: 32 };

export function PortfolioList({
  data,
  wide,
  tokenLogoUrl,
  onItemPress,
  scrollEnabled,
  listEmpty,
  listFooter,
  isStock,
}: IPortfolioListProps) {
  const renderItem = useCallback(
    ({ item }: { item: IMarketAccountPortfolioDisplayItem }) =>
      wide ? (
        <PortfolioItemNormal
          item={item}
          tokenLogoUrl={tokenLogoUrl}
          onPress={onItemPress}
        />
      ) : (
        <PortfolioItemSmall
          item={item}
          onPress={onItemPress}
          isStock={isStock}
        />
      ),
    [isStock, onItemPress, tokenLogoUrl, wide],
  );

  return (
    <MarketDetailList
      testID="market-detail-portfolio-list"
      showsVerticalScrollIndicator={false}
      scrollEnabled={scrollEnabled}
      data={data}
      contentContainerStyle={CONTENT_CONTAINER_STYLE}
      renderItem={renderItem}
      keyExtractor={portfolioItemKey}
      ListEmptyComponent={listEmpty}
      ListFooterComponent={listFooter}
    />
  );
}
