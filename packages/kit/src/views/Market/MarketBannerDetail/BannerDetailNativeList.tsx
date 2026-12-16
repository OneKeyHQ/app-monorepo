import { useCallback, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';

import { Stack } from '@onekeyhq/components';
import { useTabBarHeight } from '@onekeyhq/components/src/layouts/Page/hooks';
import type {
  IMarketNativeListPresentation,
  IResponsiveMarketRow,
} from '@onekeyhq/kit/src/components/NativePerpsMarketList/marketNativeListRows';
import {
  NativeMarketBadgeInfo,
  NativeMarketList,
  useMarketNativeListPresentation,
  useNativeMarketBadgeInfo,
} from '@onekeyhq/kit/src/components/NativePerpsMarketList/NativeMarketList';

import { preloadMarketDetailV2Page } from '../MarketDetailV2/utils/marketDetailPagePreload';
import { useMarketSideListRows } from '../MarketTabLayout/useMarketSideListRows';

import type { IMarketToken } from '../MarketHomeV2/components/MarketTokenList/MarketTokenData';
import type {
  NativeListRef,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

export type IBannerDetailNativeRows<T> = {
  buildRow: (options: {
    item: T;
    presentation: IMarketNativeListPresentation;
    responsive: boolean;
  }) => IResponsiveMarketRow;
  onItemPressIn?: (item: T) => void;
  getBadgeInfo?: (item: T) => { token?: IMarketToken; dexLabel?: string };
};

// The banner's rows on a tablet, where the list's width is animated as a detail
// slides in beside it. Laying out React rows on every frame of that cannot keep
// up, so these are the native rows of the market home.
export function BannerDetailNativeList<T>({
  items,
  isLoading,
  buildRow,
  onItemPress,
  onItemPressIn,
  getBadgeInfo,
  children,
}: IBannerDetailNativeRows<T> & {
  items: T[];
  isLoading?: boolean;
  onItemPress: (item: T) => void;
  // The column header.
  children: ReactNode;
}) {
  const listRef = useRef<NativeListRef>(null);
  const tabBarHeight = useTabBarHeight();
  const presentation = useMarketNativeListPresentation();
  const badgeInfo = useNativeMarketBadgeInfo(listRef);
  const rows = useMemo(
    () =>
      items.map((item) => buildRow({ item, presentation, responsive: true })),
    [buildRow, items, presentation],
  );
  const displayRows = useMarketSideListRows(rows);
  const itemsByKey = useMemo(
    () => new Map(rows.map((row, index) => [row.key, items[index]])),
    [items, rows],
  );
  const handleRowAction = useCallback(
    ({ actionKey, rowKey, anchor }: RowActionEvent) => {
      const item = rowKey ? itemsByKey.get(rowKey) : undefined;
      if (!item) return;
      if (actionKey === 'open-detail') {
        onItemPress(item);
      } else if (
        actionKey === 'prewarm-detail' ||
        actionKey === 'prewarm-stock-detail'
      ) {
        onItemPressIn?.(item);
      } else if (actionKey === 'token-tags') {
        const token = getBadgeInfo?.(item).token;
        if (token) badgeInfo.openTokenTags(token, anchor);
      } else if (actionKey === 'perps-dex-info') {
        badgeInfo.openPerpsDex(getBadgeInfo?.(item).dexLabel, anchor);
      }
    },
    [badgeInfo, getBadgeInfo, itemsByKey, onItemPress, onItemPressIn],
  );

  return (
    <Stack ref={badgeInfo.containerRef} flex={1}>
      {children}
      <NativeMarketList
        listRef={listRef}
        rows={displayRows}
        loading={Boolean(isLoading)}
        showEnd={false}
        showColumnHeader={false}
        contentPaddingBottom={tabBarHeight}
        onRowAction={handleRowAction}
        onActionAnchorInvalidated={badgeInfo.onActionAnchorInvalidated}
      />
      <NativeMarketBadgeInfo info={badgeInfo.info} onClose={badgeInfo.close} />
    </Stack>
  );
}

export function preloadBannerItemDetail(isStockRoute: boolean) {
  void preloadMarketDetailV2Page({
    includeBodyModules: true,
    includeHeavyModules: true,
    isStockRoute,
    layout: 'mobile',
  });
}
