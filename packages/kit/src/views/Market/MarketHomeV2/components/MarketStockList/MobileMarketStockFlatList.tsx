import { memo, useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  ListEndIndicator,
  SizableText,
  Spinner,
  Stack,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EEnterWay,
  EMarketEntryCategory,
} from '@onekeyhq/shared/src/logger/scopes/dex';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';

import { MarketTestIDs } from '../../../testIDs';
import { buildStockMarketRow } from '../MarketNativeList/marketNativeListRows';
import { WebMarketCompactList } from '../MarketNativeList/WebMarketCompactList';
import { TokenListSkeleton } from '../MarketTokenList/components/TokenListSkeleton';

import { useMarketStockList } from './hooks/useMarketStockList';
import { useToMarketStockDetailPage } from './hooks/useToMarketStockDetailPage';

const EMPTY_DATA: IMarketStockPublicItem[] = [];

type IMobileMarketStockFlatListProps = {
  selectedCategoryId: string;
  isTabActive?: boolean;
  shouldSuppressItemPress?: () => boolean;
};

function MobileMarketStockFlatListImpl({
  selectedCategoryId,
  isTabActive,
  shouldSuppressItemPress,
}: IMobileMarketStockFlatListProps) {
  const intl = useIntl();
  const toMarketStockDetailPage = useToMarketStockDetailPage({
    from: EEnterWay.MarketList,
    entryCategory: EMarketEntryCategory.Stocks,
  });
  const {
    items,
    isLoading,
    isLoadingMore,
    isError,
    isLoadMoreError,
    isRefreshing,
    isRefreshError,
    canLoadMore,
    isRevalidatingFirstPage,
    loadMore,
    refresh,
  } = useMarketStockList({
    category: selectedCategoryId === 'all' ? undefined : selectedCategoryId,
    isTabActive,
  });

  const handleItemPress = useCallback(
    (item: IMarketStockPublicItem) => {
      if (!shouldSuppressItemPress?.()) {
        void toMarketStockDetailPage(item);
      }
    },
    [shouldSuppressItemPress, toMarketStockDetailPage],
  );

  const handleEndReached = useCallback(() => {
    if (canLoadMore && !isLoadingMore && !isLoadMoreError && !isRefreshError) {
      void loadMore();
      return true;
    }
    return false;
  }, [canLoadMore, isLoadMoreError, isRefreshError, isLoadingMore, loadMore]);

  const ListFooterComponent = useMemo(() => {
    if (isLoadingMore || (isRefreshing && isRefreshError)) {
      return (
        <Stack alignItems="center" justifyContent="center" py="$4">
          <Spinner size="small" />
        </Stack>
      );
    }
    if (isLoadMoreError || isRefreshError) {
      return (
        <Stack alignItems="center" justifyContent="center" py="$4">
          <Button
            testID="market-stock-mobile-load-more-retry"
            size="small"
            variant="tertiary"
            onPress={() => void (isRefreshError ? refresh() : loadMore())}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        </Stack>
      );
    }
    if (!canLoadMore && items.length > 0 && !isRevalidatingFirstPage) {
      return <ListEndIndicator />;
    }
    return null;
  }, [
    canLoadMore,
    isRevalidatingFirstPage,
    intl,
    isLoadMoreError,
    isRefreshing,
    isRefreshError,
    refresh,
    isLoadingMore,
    items.length,
    loadMore,
  ]);

  const showSkeleton = isLoading && items.length === 0;
  const ListEmptyComponent = useMemo(
    () =>
      showSkeleton ? (
        <TokenListSkeleton count={10} />
      ) : (
        <Stack
          flex={1}
          alignItems="center"
          justifyContent="center"
          p="$8"
          gap="$3"
        >
          <SizableText size="$bodyLg" color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.global_no_data })}
          </SizableText>
          {isError ? (
            <Button
              testID="market-stock-mobile-retry"
              size="small"
              variant="tertiary"
              onPress={() => void refresh()}
            >
              {intl.formatMessage({ id: ETranslations.global_retry })}
            </Button>
          ) : null}
        </Stack>
      ),
    [intl, isError, refresh, showSkeleton],
  );

  const tabBarHeight = useScrollContentTabBarOffset();
  return (
    <WebMarketCompactList<IMarketStockPublicItem>
      data={showSkeleton ? EMPTY_DATA : items}
      buildRow={buildStockMarketRow}
      onPress={handleItemPress}
      empty={ListEmptyComponent}
      contentPaddingBottom={tabBarHeight}
      onEndReached={handleEndReached}
      footer={ListFooterComponent}
      testID={MarketTestIDs.stockList}
    />
  );
}

export const MobileMarketStockFlatList = memo(MobileMarketStockFlatListImpl);
