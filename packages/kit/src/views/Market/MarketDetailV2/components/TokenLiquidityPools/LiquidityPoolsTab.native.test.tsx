/** @jest-environment jsdom */
import type { PropsWithChildren, ReactElement } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  IMarketTokenTopLiquidityItem,
  IMarketTokenTopLiquidityResponse,
} from '@onekeyhq/shared/types/marketV2';

import { LiquidityPoolsTab } from './LiquidityPoolsTab.native';

import type {
  DataRow,
  NativeListProps,
} from '@onekeyfe/react-native-native-list';

const mockFetch = jest.fn<
  Promise<IMarketTokenTopLiquidityResponse>,
  [unknown]
>();
const mockDialog = jest.fn<
  void,
  [{ renderContent: ReactElement; disableDrag: boolean }]
>();
const mockCopy = jest.fn();
const mockExplorer = jest.fn<void, [unknown]>();
const mockUseTokenDetail = jest.fn<void, []>();
let mockList: NativeListProps;

jest.mock('@onekeyfe/react-native-native-list', () => {
  const { validateSnapshot } = jest.requireActual<
    typeof import('@onekeyfe/react-native-native-list')
  >(
    require
      .resolve('@onekeyfe/react-native-native-list/package.json')
      .replace(/package\.json$/, 'src/transform.ts'),
  );
  return {
    NativeList: (props: NativeListProps) => {
      validateSnapshot(props.snapshot);
      mockList = props;
      return (
        <div data-testid={props.testID}>
          {props.listHeader}
          {props.listEmpty}
        </div>
      );
    },
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true, isNativeAndroid: true },
}));
jest.mock('@onekeyhq/kit/src/hooks/useNativeListTheme', () => ({
  useNativeListTheme: () => ({ iconSubdued: '#123456' }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketTokenTopLiquidity: (args: unknown) => mockFetch(args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/utils/explorerUtils', () => ({
  openExplorerAddressUrl: (args: unknown) => mockExplorer(args),
}));
jest.mock('../../hooks/useTokenDetail', () => ({
  useTokenDetail: () => mockUseTokenDetail(),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    w,
    gap,
  }: PropsWithChildren<{
    testID?: string;
    w?: string;
    gap?: string;
  }>) => (
    <div data-testid={testID} data-width={w} data-gap={gap}>
      {children}
    </div>
  );
  const Action = ({
    children,
    icon,
    onPress,
  }: PropsWithChildren<{
    icon?: string;
    onPress: () => void;
  }>) => (
    <button type="button" aria-label={icon} onClick={onPress}>
      {children}
    </button>
  );
  return {
    ...jest.requireActual<
      typeof import('../../../../../../../components/src/hooks/useDeferredPromise')
    >('../../../../../../../components/src/hooks/useDeferredPromise'),
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useNetInfo: () => ({ isRawInternetReachable: true }),
    useTheme: () => ({ bgDisabled: { val: '#456789' } }),
    useMedia: () => ({ gtMd: false }),
    useClipboard: () => ({ copyText: mockCopy }),
    Dialog: {
      show: (args: Parameters<typeof mockDialog>[0]) => mockDialog(args),
    },
    Button: Action,
    InteractiveIcon: Action,
    Image: Object.assign(() => null, { Fallback: Box }),
    Icon: () => null,
    Divider: () => <hr />,
    XStack: Box,
    YStack: Box,
    ScrollView: Box,
    SizableText: Box,
    NumberSizeableText: Box,
    Skeleton: () => <div data-testid="skeleton" />,
  };
});

const asset = {
  networkId: 'evm--1',
  tokenAddress: '0xaaaaa',
  isTokenPending: false,
};
const first: IMarketTokenTopLiquidityItem = {
  pairName: 'AAA/BBB',
  pairAddress: '0x1111111111111111111111111111111111111111',
  dexName: 'Pool One',
  liquidityUsd: '123',
  feeBps: '0.9',
  liquidityAmount: [{ symbol: 'AAA', tokenAmount: '0.000000000000000001' }],
};
const last: IMarketTokenTopLiquidityItem = {
  ...first,
  networkId: 'evm--56',
  pairAddress: '0x2222222222222222222222222222222222222222',
  poolCreator: '0x3333333333333333333333333333333333333333',
  feeBps: '30',
  liquidityAmount: Array.from({ length: 7 }, (_, index) => ({
    symbol: `Token ${index}`,
    tokenAmount: '1',
  })),
};

function rows() {
  return mockList.snapshot.rows as readonly DataRow[];
}

function press(row: DataRow) {
  mockList.onRowAction?.({ actionKey: 'press', rowKey: row.key });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFetch.mockReset();
});

it('keeps one scrolling list, preserves response order and routes both ends by key', async () => {
  const list = [
    first,
    ...Array.from({ length: 98 }, (_, index) => ({
      ...first,
      pairAddress: `address-${index}`,
      liquidityUsd: '98765432',
    })),
    last,
  ];
  mockFetch.mockResolvedValue({ list });
  const { rerender } = render(
    <LiquidityPoolsTab {...asset} scrollEnabled={false} />,
  );
  await waitFor(() => expect(rows()).toHaveLength(100));
  const host = screen.getByTestId('market-detail-scroll-liquidityPools');
  expect(mockList.scrollEnabled).toBe(false);
  expect(screen.queryByText('AAA/BBB')).toBeNull();
  expect(rows()[0].tableColumns?.map(({ text }) => text)).toEqual([
    'AAA/BBB',
    '$123',
    '< 0.01%',
  ]);
  expect(rows()[99].columns[2].text).toBe('0.3%');
  expect(new Set(rows().map(({ key }) => key)).size).toBe(100);
  expect(rows()[0].tableColumns?.[2].actions).toEqual([
    {
      name: 'ChevronRightSmallOutline',
      actionKey: 'press',
      accessibilityLabel: ETranslations.dexmarket_pool_details,
    },
  ]);
  const spacer = screen.getByTestId('liquidity-pool-mobile-header-fee-spacer');
  expect(spacer.getAttribute('data-width')).toBe('$4');
  expect(spacer.parentElement?.getAttribute('data-gap')).toBe('$1.5');
  rerender(<LiquidityPoolsTab {...asset} scrollEnabled />);
  expect(screen.getByTestId('market-detail-scroll-liquidityPools')).toBe(host);
  expect(mockList.scrollEnabled).toBe(true);
  expect(mockUseTokenDetail).not.toHaveBeenCalled();
  expect(mockFetch).toHaveBeenCalledTimes(1);
  mockList.onRowAction?.({ actionKey: 'copy', rowKey: rows()[0].key });
  mockList.onRowAction?.({ actionKey: 'press', rowKey: 'missing' });
  expect(mockDialog).not.toHaveBeenCalled();
  press(rows()[0]);
  const firstDialog = mockDialog.mock.calls[0][0];
  expect(firstDialog.disableDrag).toBe(false);
  const detail = render(firstDialog.renderContent);
  expect(screen.getByText('0.000000000000000001')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Copy3Outline' }));
  expect(mockCopy).toHaveBeenCalledWith(first.pairAddress);
  expect(mockExplorer).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'OpenOutline' }));
  expect(mockExplorer).toHaveBeenCalledWith({
    address: first.pairAddress,
    networkId: asset.networkId,
    openInExternal: true,
  });
  detail.unmount();
  press(rows()[99]);
  const lastDialog = mockDialog.mock.calls[1][0];
  expect(lastDialog.disableDrag).toBe(true);
  render(lastDialog.renderContent);
  expect(screen.getByText('Token 6')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'Copy3Outline' })[0]);
  fireEvent.click(screen.getAllByRole('button', { name: 'Copy3Outline' })[1]);
  expect(mockCopy.mock.calls).toEqual([
    [first.pairAddress],
    [last.pairAddress],
    [last.poolCreator],
  ]);
  fireEvent.click(screen.getAllByRole('button', { name: 'OpenOutline' })[0]);
  expect(mockExplorer).toHaveBeenLastCalledWith({
    address: last.pairAddress,
    networkId: last.networkId,
    openInExternal: true,
  });
  expect(mockDialog).toHaveBeenCalledTimes(2);
});

it('retains legacy columns, full names and distinct keys without exposing invalid addresses', async () => {
  const long = {
    ...first,
    pairName: 'One/Two/Three/Four',
    pairAddress: '0',
    poolCreator: 'abcd',
    liquidityProviderFeeRate: '0.001234',
    protocolLogoUri: 'https://example.org/dex.png',
  };
  const list = [first, { ...first, networkId: 'evm--56' }, first, long, long];
  mockFetch.mockResolvedValue({ list });
  render(<LiquidityPoolsTab {...asset} />);
  await waitFor(() => expect(rows()).toHaveLength(5));
  expect(new Set(rows().map(({ key }) => key)).size).toBe(5);
  const row = rows()[3];
  expect(row.tableColumns?.[0].leading).toMatchObject({
    image: { uri: long.protocolLogoUri, width: 20 },
    fallbackIcon: {
      name: 'SwitchHorOutline',
      tintColor: '#123456',
      backgroundColor: '#456789',
    },
  });
  expect(row.leading).toEqual(row.tableColumns?.[0].leading);
  expect(row.trailing).toEqual([{ kind: 'chevron' }]);
  expect(row.style).toMatchObject({
    verticalPadding: 0,
    columns: { truncate: 'tail' },
    columnSecondary: { truncate: 'tail' },
  });
  expect(row.columns.map(({ text }) => text)).toEqual([
    'One/Two/Three...',
    '$123',
    '0.1234%',
  ]);
  expect(row.accessibilityLabel).toContain(long.pairName);
  press(row);
  render(mockDialog.mock.calls[0][0].renderContent);
  expect(screen.getByText(long.pairName)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

it('keeps pool identities through reordering and scopes presses to the selected asset', async () => {
  mockFetch
    .mockResolvedValueOnce({ list: [first, last] })
    .mockResolvedValueOnce({ list: [first] })
    .mockResolvedValueOnce({ list: [last, first] });
  const { rerender } = render(<LiquidityPoolsTab {...asset} tokenAddress="" />);
  expect(
    await screen.findByText(ETranslations.dexmarket_details_nodata),
  ).toBeTruthy();
  expect(mockFetch).not.toHaveBeenCalled();
  await act(async () =>
    rerender(<LiquidityPoolsTab {...asset} isTokenPending />),
  );
  expect(rows()).toHaveLength(0);
  expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(0);
  rerender(<LiquidityPoolsTab {...asset} />);
  const original = rows();
  expect(original).toHaveLength(2);
  expect(mockFetch).toHaveBeenCalledTimes(1);
  rerender(<LiquidityPoolsTab {...asset} tokenAddress="0xbbbbb" />);
  await waitFor(() => expect(rows()).toHaveLength(1));
  press(original[0]);
  expect(mockDialog).not.toHaveBeenCalled();
  rerender(<LiquidityPoolsTab {...asset} />);
  await waitFor(() => expect(rows()).toHaveLength(2));
  expect(rows().map(({ key }) => key)).toEqual([
    original[1].key,
    original[0].key,
  ]);
});

it('rejects late success and failure across A -> B -> A and retries only the current asset', async () => {
  const old = Promise.withResolvers<IMarketTokenTopLiquidityResponse>();
  const other = Promise.withResolvers<IMarketTokenTopLiquidityResponse>();
  const current = Promise.withResolvers<IMarketTokenTopLiquidityResponse>();
  const retry = Promise.withResolvers<IMarketTokenTopLiquidityResponse>();
  mockFetch
    .mockReturnValueOnce(old.promise)
    .mockReturnValueOnce(other.promise)
    .mockReturnValueOnce(current.promise)
    .mockReturnValueOnce(retry.promise);
  const { rerender } = render(<LiquidityPoolsTab {...asset} />);
  rerender(
    <LiquidityPoolsTab {...asset} networkId="evm--56" tokenAddress="0xbbbbb" />,
  );
  rerender(<LiquidityPoolsTab {...asset} />);
  await act(async () => {
    old.resolve({ list: [last] });
    other.reject(new Error('Late response'));
  });
  expect(rows()).toHaveLength(0);
  expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(0);
  await act(async () => current.reject(new Error('Unavailable')));
  fireEvent.click(
    screen.getByRole('button', { name: ETranslations.global_retry }),
  );
  expect(screen.queryByRole('button')).toBeNull();
  expect(mockFetch).toHaveBeenLastCalledWith({
    tokenAddress: asset.tokenAddress,
    networkId: asset.networkId,
  });
  await act(async () => retry.resolve({ list: [first] }));
  expect(rows()).toHaveLength(1);
  const previous = rows()[0];
  mockFetch.mockResolvedValue({ list: [] });
  rerender(<LiquidityPoolsTab {...asset} tokenAddress="0xccccc" />);
  expect(rows()).toHaveLength(0);
  press(previous);
  expect(mockDialog).not.toHaveBeenCalled();
  expect(
    await screen.findByText(ETranslations.dexmarket_details_nodata),
  ).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledTimes(5);
});
