import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  SizableText,
  Stack,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { prewarmMarketTokenImages } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailImagePreload';
import { preloadMarketDetailV2Page } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPagePreload';
import { resolveMarketStockId } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/resolveIsStockToken';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IMarketAssetListItem } from '@onekeyhq/shared/types/market';

import { buildTopCoinMarketRow } from '../MarketNativeList/marketNativeListRows';
import { WebMarketCompactList } from '../MarketNativeList/WebMarketCompactList';
import { TokenListSkeleton } from '../MarketTokenList/components/TokenListSkeleton';

import { useMarketTopCoins } from './hooks/useMarketTopCoins';

import type { IMarketToken } from '../MarketTokenList/MarketTokenData';

type IMobileMarketTopCoinsFlatListProps = {
  selectedCategoryId: string;
  isTabActive?: boolean;
  shouldSuppressItemPress?: () => boolean;
};

const EMPTY_DATA: IMarketAssetListItem[] = [];

function toFiniteNumber(value: string) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

function toMobileMarketToken(item: IMarketAssetListItem): IMarketToken {
  return {
    id: item.assetId,
    name: item.symbol.toUpperCase(),
    symbol: item.symbol.toUpperCase(),
    address: '',
    decimals: 0,
    price: toFiniteNumber(item.price),
    change24h: toFiniteNumber(item.priceChange24hPercent),
    priceChangeRaw: item.priceChange24hPercent,
    marketCap: toFiniteNumber(item.marketCap),
    liquidity: 0,
    transactions: 0,
    uniqueTraders: 0,
    holders: 0,
    turnover: toFiniteNumber(item.volume24h),
    tokenImageUri: item.logoUrl,
    networkLogoUri: '',
    networkId: '',
  };
}

function MobileMarketTopCoinsFlatListBase({
  selectedCategoryId,
  isTabActive,
  shouldSuppressItemPress,
}: IMobileMarketTopCoinsFlatListProps) {
  const intl = useIntl();
  const { data, handleItemPress, isLoading } = useMarketTopCoins({
    categoryId: selectedCategoryId,
    isTabActive,
  });
  const tabBarHeight = useScrollContentTabBarOffset();
  const showSkeleton = isLoading && data.length === 0;

  const ListEmptyComponent = useMemo(() => {
    if (showSkeleton) {
      return <TokenListSkeleton count={10} />;
    }
    return (
      <Stack flex={1} alignItems="center" justifyContent="center" p="$8">
        <SizableText size="$bodyLg" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.global_no_data })}
        </SizableText>
      </Stack>
    );
  }, [intl, showSkeleton]);

  const handleWebPressIn = useCallback((item: IMarketAssetListItem) => {
    const token = toMobileMarketToken(item);
    void preloadMarketDetailV2Page({
      includeBodyModules: true,
      includeHeavyModules: true,
      isStockRoute: Boolean(resolveMarketStockId(token)),
      layout: 'mobile',
    });
    prewarmMarketTokenImages(token);
  }, []);
  const handleWebItemPress = useCallback(
    (item: IMarketAssetListItem) => {
      if (!shouldSuppressItemPress?.()) void handleItemPress(item);
    },
    [handleItemPress, shouldSuppressItemPress],
  );
  return (
    <WebMarketCompactList<IMarketAssetListItem>
      data={showSkeleton ? EMPTY_DATA : data}
      buildRow={buildTopCoinMarketRow}
      onPress={handleWebItemPress}
      onPressIn={handleWebPressIn}
      empty={ListEmptyComponent}
      contentPaddingBottom={tabBarHeight}
    />
  );
}

export const MobileMarketTopCoinsFlatList = memo(
  MobileMarketTopCoinsFlatListBase,
);
