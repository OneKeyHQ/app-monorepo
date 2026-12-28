import { useCallback, useContext, useMemo, useState } from 'react';
import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';
import { FlatList } from 'react-native';

import { SizableText, Stack } from '@onekeyhq/components';
import { useTabBarHeight } from '@onekeyhq/components/src/layouts/Page/hooks';
import { MarketListWidthContext } from '@onekeyhq/kit/src/components/NativePerpsMarketList/MarketListWidthContext';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { TokenListSkeleton } from '../MarketHomeV2/components/MarketTokenList/components/TokenListSkeleton';
import { sortMarketTokenListData } from '../MarketHomeV2/components/MarketTokenList/utils/tokenListHelpers';

import {
  BannerDetailListColumnHeader,
  resolveBannerDetailColumnMode,
} from './BannerDetailListColumnHeader';
import { BannerDetailNativeList } from './BannerDetailNativeList';

import type {
  IBannerDetailColumnMode,
  IBannerDetailSortType,
} from './BannerDetailListColumnHeader';
import type { IBannerDetailNativeRows } from './BannerDetailNativeList';
import type { LayoutChangeEvent } from 'react-native';

export type IBannerDetailMobileListProps<T> = {
  items: T[];
  isLoading?: boolean;
  changeSortType?: IBannerDetailSortType;
  change24hColumnTitle: string;
  onChangeSortPress: () => void;
  onItemPress: (item: T) => void;
};

// What a banner of one kind lists: its rows, and their own native ones.
export type IBannerDetailMobileListKind<T> = IBannerDetailNativeRows<T> & {
  changeField: keyof T;
  // Compact rows show no volume.
  hidesCompactVolume?: boolean;
  keyExtractor: (item: T) => string;
  renderRow: (options: {
    item: T;
    onPress: (item: T) => void;
    bannerColumnMode: IBannerDetailColumnMode;
  }) => ReactElement;
};

// The mobile list of a banner: the rows of the mobile home's tab for the same
// kind, under the banner's sortable column header.
export function BannerDetailMobileList<T>({
  kind,
  items,
  isLoading,
  changeSortType,
  change24hColumnTitle,
  onChangeSortPress,
  onItemPress,
}: IBannerDetailMobileListProps<T> & { kind: IBannerDetailMobileListKind<T> }) {
  const { changeField, hidesCompactVolume, renderRow } = kind;
  const intl = useIntl();
  const tabBarHeight = useTabBarHeight();
  // Set in a tablet's tab layout only.
  const settledWidth = useContext(MarketListWidthContext);
  const [listWidth, setListWidth] = useState(0);
  const columnMode = resolveBannerDetailColumnMode(settledWidth ?? listWidth);
  const onListLayout = useCallback((event: LayoutChangeEvent) => {
    setListWidth(event.nativeEvent.layout.width);
  }, []);

  const sortedItems = useMemo(
    () =>
      sortMarketTokenListData({
        data: items,
        field: changeSortType ? changeField : undefined,
        order: changeSortType,
      }),
    [changeField, changeSortType, items],
  );

  const renderItem = useCallback(
    ({ item }: { item: T }) =>
      renderRow({ item, onPress: onItemPress, bannerColumnMode: columnMode }),
    [columnMode, onItemPress, renderRow],
  );

  const emptyComponent = useMemo(() => {
    if (isLoading) {
      return null;
    }
    return (
      <Stack flex={1} alignItems="center" justifyContent="center" p="$8">
        <SizableText size="$bodyLg" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.global_no_data })}
        </SizableText>
      </Stack>
    );
  }, [intl, isLoading]);

  const nameTitle = intl.formatMessage({ id: ETranslations.global_name });
  const header = (
    <BannerDetailListColumnHeader
      primaryColumnTitle={
        hidesCompactVolume && columnMode === 'compact'
          ? nameTitle
          : `${nameTitle} / ${intl.formatMessage({
              id: ETranslations.market_stock_volume__title,
            })}`
      }
      changeSortType={changeSortType}
      change24hColumnTitle={change24hColumnTitle}
      onChangeSortPress={onChangeSortPress}
      columnMode={columnMode}
      isAboveNativeRows={settledWidth !== undefined}
    />
  );

  if (settledWidth !== undefined) {
    return (
      <BannerDetailNativeList
        {...kind}
        items={sortedItems}
        isLoading={isLoading}
        onItemPress={onItemPress}
      >
        {header}
      </BannerDetailNativeList>
    );
  }

  return (
    <Stack flex={1} onLayout={onListLayout}>
      {header}
      {isLoading && sortedItems.length === 0 ? (
        <TokenListSkeleton count={15} bannerColumnMode={columnMode} />
      ) : (
        <FlatList<T>
          style={{ flex: 1 }}
          data={sortedItems}
          renderItem={renderItem}
          keyExtractor={kind.keyExtractor}
          showsVerticalScrollIndicator={false}
          initialNumToRender={15}
          maxToRenderPerBatch={20}
          contentContainerStyle={{ paddingBottom: tabBarHeight }}
          ListEmptyComponent={emptyComponent ?? undefined}
        />
      )}
    </Stack>
  );
}
