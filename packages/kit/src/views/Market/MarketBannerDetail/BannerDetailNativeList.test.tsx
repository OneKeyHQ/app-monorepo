/** @jest-environment jsdom */
import type { ComponentProps } from 'react';

import { act, render } from '@testing-library/react';

import { MarketListWidthContext } from '@onekeyhq/kit/src/components/NativePerpsMarketList/MarketListWidthContext';
import type { NativeMarketList } from '@onekeyhq/kit/src/components/NativePerpsMarketList/NativeMarketList';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';

import { MarketSideListContext } from '../MarketTabLayout/MarketTwoColumnContext';

import { BannerDetailStockFlatList } from './BannerDetailStockFlatList';

import type { BannerDetailListColumnHeader } from './BannerDetailListColumnHeader';

let mockList: ComponentProps<typeof NativeMarketList> | undefined;
let mockHeader: ComponentProps<typeof BannerDetailListColumnHeader> | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({ FlatList: () => null }));
jest.mock(
  '../MarketHomeV2/components/MarketStockList/MobileMarketStockListItem',
  () => ({ MobileMarketStockListItem: () => null }),
);
jest.mock(
  '../MarketHomeV2/components/MarketTokenList/components/TokenListSkeleton',
  () => ({ TokenListSkeleton: () => null }),
);
jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children }: import('react').PropsWithChildren) => children,
  useTheme: () => ({ bgActive: { val: 'active' } }),
  useTabBarHeight: () => 60,
}));
jest.mock(
  '@onekeyhq/kit/src/components/NativePerpsMarketList/NativeMarketList',
  () => ({
    NativeMarketList: (props: ComponentProps<typeof NativeMarketList>) => {
      mockList = props;
      return null;
    },
    NativeMarketBadgeInfo: () => null,
    useMarketNativeListPresentation: () => ({ theme: {} }),
    useNativeMarketBadgeInfo: () => ({}),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/NativePerpsMarketList/marketNativeListRows',
  () => ({ buildPerpsMarketRow: jest.fn() }),
);
jest.mock(
  '../MarketHomeV2/components/MarketNativeList/marketNativeListRows',
  () => ({
    buildStockMarketRow: ({ item }: { item: { stockId: string } }) => ({
      key: item.stockId,
    }),
  }),
);
jest.mock('../MarketDetailV2/utils/marketDetailImagePreload', () => ({}));
jest.mock('../MarketDetailV2/utils/marketDetailPagePreload', () => ({
  preloadMarketDetailV2Page: jest.fn(),
}));
jest.mock('./BannerDetailListColumnHeader', () => ({
  ...jest.requireActual<typeof import('./BannerDetailListColumnHeader')>(
    './BannerDetailListColumnHeader',
  ),
  BannerDetailListColumnHeader: (
    props: ComponentProps<typeof BannerDetailListColumnHeader>,
  ) => {
    mockHeader = props;
    return null;
  },
}));

const sideList = { selectedRowKey: 'AAPL', openListPage: jest.fn() };
const items = [
  { stockId: 'AAPL', priceChange24hPercent: '1' },
  { stockId: 'TSLA', priceChange24hPercent: '3' },
] as IMarketStockPublicItem[];

function setup({
  width = 370,
  ...props
}: Partial<ComponentProps<typeof BannerDetailStockFlatList>> & {
  width?: number;
} = {}) {
  const onItemPress = jest.fn();
  render(
    <MarketSideListContext.Provider value={sideList}>
      <MarketListWidthContext.Provider value={width}>
        <BannerDetailStockFlatList
          items={items}
          onChangeSortPress={jest.fn()}
          onItemPress={onItemPress}
          {...props}
        />
      </MarketListWidthContext.Provider>
    </MarketSideListContext.Provider>,
  );
  return { onItemPress };
}

const getKeys = () => mockList?.rows.map(({ key }) => key);

it('opens the row that is tapped', () => {
  const { onItemPress } = setup();
  act(() =>
    mockList?.onRowAction({
      actionKey: 'open-detail',
      rowKey: 'TSLA',
    } as never),
  );
  expect(onItemPress).toHaveBeenCalledWith(items[1]);
});

it('sorts by the change column of its own header', () => {
  setup({ changeSortType: 'desc' });
  expect(getKeys()).toEqual(['TSLA', 'AAPL']);
  expect(mockHeader?.changeSortType).toBe('desc');
  expect(mockList?.showColumnHeader).toBe(false);
});

it('takes the header columns from the width the list ends up with', () => {
  setup({ width: 370 });
  expect(mockHeader?.columnMode).toBe('compact');
  setup({ width: 1100 });
  expect(mockHeader?.columnMode).toBe('three');
  expect(mockHeader?.isAboveNativeRows).toBe(true);
});

it('highlights the stock that is open beside the list', () => {
  setup();
  expect(
    mockList?.rows.map((row) => row.style?.container?.backgroundColor),
  ).toEqual(['active', undefined]);
});
