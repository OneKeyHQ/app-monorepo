import { useCallback, useContext, useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';

import { Stack } from '@onekeyhq/components';
import { useTabBarHeight } from '@onekeyhq/components/src/layouts/Page/hooks';
import { MarketListWidthContext } from '@onekeyhq/kit/src/components/NativePerpsMarketList/MarketListWidthContext';
import { buildPerpsMarketRow } from '@onekeyhq/kit/src/components/NativePerpsMarketList/marketNativeListRows';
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
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';

import { prewarmMarketTokenImages } from '../MarketDetailV2/utils/marketDetailImagePreload';
import { preloadMarketDetailV2Page } from '../MarketDetailV2/utils/marketDetailPagePreload';
import { resolveMarketStockId } from '../MarketDetailV2/utils/resolveIsStockToken';
import {
  buildStockMarketRow,
  buildTokenMarketRow,
} from '../MarketHomeV2/components/MarketNativeList/marketNativeListRows';
import { sortMarketTokenListData } from '../MarketHomeV2/components/MarketTokenList/utils/tokenListHelpers';
import { useMarketSideListRows } from '../MarketTabLayout/useMarketSideListRows';

import {
  BannerDetailListColumnHeader,
  resolveBannerDetailColumnMode,
} from './BannerDetailListColumnHeader';

import type { IBannerDetailSortType } from './BannerDetailListColumnHeader';
import type { IMarketPerpsToken } from '../MarketHomeV2/components/MarketPerpsList/hooks/useMarketPerpsTokenList';
import type { IMarketToken } from '../MarketHomeV2/components/MarketTokenList/MarketTokenData';
import type {
  NativeListRef,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

type ISortProps = {
  changeSortType?: IBannerDetailSortType;
  onChangeSortPress: () => void;
};

type IBannerDetailNativeListProps<T> = ISortProps & {
  items: T[];
  isLoading?: boolean;
  change24hColumnTitle: string;
  // Compact rows show no volume.
  hidesCompactVolume?: boolean;
  buildRow: (
    item: T,
    presentation: IMarketNativeListPresentation,
  ) => IResponsiveMarketRow;
  onItemPress: (item: T) => void;
  onItemPressIn?: (item: T) => void;
  getBadgeInfo?: (item: T) => { token?: IMarketToken; dexLabel?: string };
};

// The banner's rows on iPad, where the list's width is animated as a detail
// slides in beside it. Laying out React rows on every frame of that cannot keep
// up, so these are the native rows of the market home.
function BannerDetailNativeList<T>({
  items,
  isLoading,
  changeSortType,
  change24hColumnTitle,
  hidesCompactVolume,
  onChangeSortPress,
  buildRow,
  onItemPress,
  onItemPressIn,
  getBadgeInfo,
}: IBannerDetailNativeListProps<T>) {
  const intl = useIntl();
  const listRef = useRef<NativeListRef>(null);
  const tabBarHeight = useTabBarHeight();
  const presentation = useMarketNativeListPresentation();
  const badgeInfo = useNativeMarketBadgeInfo(listRef);
  const columnMode = resolveBannerDetailColumnMode(
    useContext(MarketListWidthContext) ?? 0,
  );
  const rows = useMemo(
    () => items.map((item) => buildRow(item, presentation)),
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
  const nameTitle = intl.formatMessage({ id: ETranslations.global_name });

  return (
    <Stack ref={badgeInfo.containerRef} flex={1}>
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
        isAboveNativeRows
      />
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

function preloadDetail(isStockRoute: boolean) {
  void preloadMarketDetailV2Page({
    includeBodyModules: true,
    includeHeavyModules: true,
    isStockRoute,
    layout: 'mobile',
  });
}

const buildTokenRow = (
  item: IMarketToken,
  presentation: IMarketNativeListPresentation,
) => buildTokenMarketRow({ item, presentation, responsive: true });
const getTokenBadgeInfo = (token: IMarketToken) => ({ token });
const prewarmToken = (item: IMarketToken) => {
  preloadDetail(Boolean(resolveMarketStockId(item)));
  prewarmMarketTokenImages(item);
};

export function BannerDetailTokenNativeList({
  data,
  ...props
}: ISortProps & {
  data: IMarketToken[];
  isLoading?: boolean;
  change24hColumnTitle: string;
  onItemPress: (item: IMarketToken) => void;
}) {
  const { changeSortType } = props;
  const items = useMemo(
    () =>
      sortMarketTokenListData({
        data,
        field: changeSortType ? 'change24h' : undefined,
        order: changeSortType,
      }),
    [changeSortType, data],
  );
  return (
    <BannerDetailNativeList
      {...props}
      items={items}
      buildRow={buildTokenRow}
      getBadgeInfo={getTokenBadgeInfo}
      onItemPressIn={prewarmToken}
    />
  );
}

const buildStockRow = (
  item: IMarketStockPublicItem,
  presentation: IMarketNativeListPresentation,
) => buildStockMarketRow({ item, presentation, responsive: true });
const prewarmStock = () => preloadDetail(true);

export function BannerDetailStockNativeList({
  items,
  ...props
}: ISortProps & {
  items: IMarketStockPublicItem[];
  isLoading?: boolean;
  onItemPress: (item: IMarketStockPublicItem) => void;
}) {
  const intl = useIntl();
  const { changeSortType } = props;
  const sortedItems = useMemo(
    () =>
      sortMarketTokenListData({
        data: items,
        field: changeSortType ? 'priceChange24hPercent' : undefined,
        order: changeSortType,
      }),
    [changeSortType, items],
  );
  return (
    <BannerDetailNativeList
      {...props}
      items={sortedItems}
      // A stock quote's move is per session, not per 24 hours.
      change24hColumnTitle={intl.formatMessage({
        id: ETranslations.market_stock_change__title,
      })}
      hidesCompactVolume
      buildRow={buildStockRow}
      onItemPressIn={prewarmStock}
    />
  );
}

const buildPerpsRow = (
  item: IMarketPerpsToken,
  presentation: IMarketNativeListPresentation,
) => buildPerpsMarketRow({ item, presentation, responsive: true });
const getPerpsBadgeInfo = ({ dexLabel }: IMarketPerpsToken) => ({ dexLabel });

export function BannerDetailPerpsNativeList(
  props: ISortProps & {
    items: IMarketPerpsToken[];
    isLoading?: boolean;
    change24hColumnTitle: string;
    onItemPress: (item: IMarketPerpsToken) => void;
  },
) {
  return (
    <BannerDetailNativeList
      {...props}
      buildRow={buildPerpsRow}
      getBadgeInfo={getPerpsBadgeInfo}
    />
  );
}
