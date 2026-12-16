/** @jest-environment jsdom */
import { type ComponentProps, type ReactElement, useContext } from 'react';

import { act, render } from '@testing-library/react';

import { MarketListWidthContext } from '@onekeyhq/kit/src/components/NativePerpsMarketList/MarketListWidthContext';
import type { NativeMarketList } from '@onekeyhq/kit/src/components/NativePerpsMarketList/NativeMarketList';
import { SelectedMarketRowContext } from '@onekeyhq/kit/src/components/NativePerpsMarketList/useSelectedMarketRow';

import { PerpsTokenListSection } from './PerpsTokenListSection';

import type { BannerDetailListColumnHeader } from './BannerDetailListColumnHeader';

type IRow = { name: string };
let mockNativeList: ComponentProps<typeof NativeMarketList> | undefined;
let mockSelectedRowKey: string | undefined;
let mockRowList:
  | { data: IRow[]; renderItem: (info: { item: IRow }) => ReactElement }
  | undefined;
let mockHeader: ComponentProps<typeof BannerDetailListColumnHeader> | undefined;
const mockNavigateToPerps = jest.fn();
const mockOpenPerpsDex = jest.fn();
const mockTokens = [
  { name: 'BTC', change24hPercent: 1 },
  { name: 'xyz:TSLA', change24hPercent: 3, dexLabel: 'xyz' },
];

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('react-native', () => ({
  FlatList: (props: NonNullable<typeof mockRowList>) => {
    mockRowList = props;
    return null;
  },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children }: import('react').PropsWithChildren) => children,
  useMedia: () => ({ gtMd: false, md: true }),
  useTheme: () => ({ bgActive: { val: 'active' } }),
  useTabBarHeight: () => 60,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({
    result: { tokenListData: { tokens: mockTokens } },
    isLoading: false,
  }),
}));
jest.mock('../hooks/usePerpsNavigation', () => ({
  usePerpsNavigation: () => ({ navigateToPerps: mockNavigateToPerps }),
}));
jest.mock(
  '../MarketHomeV2/components/MarketPerpsList/hooks/useMarketPerpsTokenList',
  () => ({ mapServerToken: (token: unknown) => token }),
);
jest.mock(
  '../MarketHomeV2/components/MarketPerpsList/hooks/usePerpsColumns',
  () => ({ usePerpsColumns: () => [] }),
);
jest.mock(
  '../MarketHomeV2/components/MarketPerpsList/MarketPerpsTokenListItem',
  () => ({ MarketPerpsTokenListItem: () => null }),
);
jest.mock(
  '../MarketHomeV2/components/MarketTokenList/components/TokenListSkeleton',
  () => ({ TokenListSkeleton: () => null }),
);
jest.mock(
  '../MarketHomeV2/components/useMarketDesktopResponsiveColumns',
  () => ({ useMarketDesktopResponsiveColumns: () => ({ columns: [] }) }),
);
jest.mock('./useBannerDetailTableSort', () => ({
  useBannerDetailTableSort: () => ({ sortedData: [] }),
}));
jest.mock('../MarketDetailV2/utils/marketDetailPagePreload', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/components/NativePerpsMarketList/marketNativeListRows',
  () => ({
    buildPerpsMarketRow: ({ item }: { item: IRow }) => ({ key: item.name }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/components/NativePerpsMarketList/NativeMarketList',
  () => ({
    NativeMarketList: (props: ComponentProps<typeof NativeMarketList>) => {
      mockNativeList = props;
      mockSelectedRowKey = useContext(SelectedMarketRowContext);
      return null;
    },
    NativeMarketBadgeInfo: () => null,
    useMarketNativeListPresentation: () => ({ theme: {} }),
    useNativeMarketBadgeInfo: () => ({ openPerpsDex: mockOpenPerpsDex }),
  }),
);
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

function setup(width?: number, selectedRowKey?: string) {
  render(
    <MarketListWidthContext.Provider value={width}>
      <SelectedMarketRowContext.Provider value={selectedRowKey}>
        <PerpsTokenListSection
          tokenListId="perps"
          changeSortType="desc"
          change24hColumnTitle="24h"
          onChangeSortPress={jest.fn()}
        />
      </SelectedMarketRowContext.Provider>
    </MarketListWidthContext.Provider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockNativeList = undefined;
  mockRowList = undefined;
});

it('lists the contracts in native rows in the iPad tab layout', () => {
  setup(370);
  expect(mockRowList).toBeUndefined();
  expect(mockNativeList?.rows.map(({ key }) => key)).toEqual([
    'xyz:TSLA',
    'BTC',
  ]);
  expect(mockHeader?.isAboveNativeRows).toBe(true);
  act(() =>
    mockNativeList?.onRowAction({
      actionKey: 'open-detail',
      rowKey: 'BTC',
    } as never),
  );
  expect(mockNavigateToPerps).toHaveBeenCalledWith('BTC');
  act(() =>
    mockNativeList?.onRowAction({
      actionKey: 'perps-dex-info',
      rowKey: 'xyz:TSLA',
    } as never),
  );
  expect(mockOpenPerpsDex).toHaveBeenCalledWith('xyz', undefined);
});

it('never highlights a contract for the stock open beside the list', () => {
  setup(370, 'xyz:TSLA');
  expect(mockNativeList?.rows[0].key).toBe('xyz:TSLA');
  expect(mockSelectedRowKey).toBeUndefined();
});

it('keeps the mobile rows everywhere else', () => {
  setup();
  expect(mockNativeList).toBeUndefined();
  expect(mockRowList?.data.map(({ name }) => name)).toEqual([
    'xyz:TSLA',
    'BTC',
  ]);
  expect(mockHeader).toMatchObject({
    columnMode: 'compact',
    isAboveNativeRows: false,
    primaryColumnTitle: 'global.name / market.stock_volume__title',
  });
  const row = mockRowList?.renderItem({ item: mockTokens[0] }) as ReactElement<{
    onPress: () => void;
    bannerColumnMode: string;
  }>;
  row.props.onPress();
  expect(mockNavigateToPerps).toHaveBeenCalledWith('BTC');
  expect(row.props.bannerColumnMode).toBe('compact');
});
