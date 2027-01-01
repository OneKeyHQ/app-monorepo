/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, waitFor } from '@testing-library/react';

import { POLLING_INTERVAL_FOR_HISTORY } from '@onekeyhq/shared/src/consts/walletConsts';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import { ReceiveTestIDs } from '../testIDs';

import ReceiveHistory from './ReceiveHistory';

const mockFetch = jest.fn<Promise<unknown>, [unknown]>();
const mockTokenConfig = jest.fn<Promise<unknown>, []>();
const mockExplorer = jest.fn<void, [unknown]>();
const mockToast = jest.fn<void, [unknown]>();
const mockUpdate = jest.fn();
const route = {
  networkId: 'evm--8453',
  networkName: 'Base',
  accountId: 'imported--60--0xabc',
  address: '0xabc',
  tokenIdOnNetwork: '0xusdt',
  symbol: 'USDT',
  isUtxo: false,
};
const mockRoute: {
  params: Omit<typeof route, 'tokenIdOnNetwork'> & {
    tokenIdOnNetwork?: string;
  };
  key: string;
} = { params: route, key: 'receive' };
let mockMap = { rate: 1 };
const mockEmit = jest.fn<void, [string, unknown]>();
jest.mock('../../../hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@react-navigation/core', () => ({ useRoute: () => mockRoute }));
jest.mock('@onekeyhq/components', () => {
  const el = jest.requireActual<typeof import('react')>('react').createElement;
  const Box = ({ children }: { children?: ReactNode }) =>
    el('div', null, children);
  const Button = ({
    children,
    onPress,
    testID,
    variant,
  }: {
    children?: ReactNode;
    onPress: () => void;
    testID?: string;
    variant?: string;
  }) =>
    el(
      'button',
      { 'data-testid': testID, 'data-variant': variant, onClick: onPress },
      children,
    );
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useMedia: () => ({ gtSm: false }),
    useNetInfo: () => ({ isRawInternetReachable: true }),
    useDeferredPromise: () => ({
      resolve: jest.fn(),
      reset: jest.fn(),
      promise: Promise.resolve(),
    }),
    XStack: Box,
    YStack: Box,
    SizableText: Box,
    Button,
    IconButton: Button,
    ScrollView: Box,
    Page: Object.assign(Box, {
      Body: Box,
      Header: ({
        title,
        headerRight,
      }: {
        title: string;
        headerRight: () => ReactNode;
      }) => el('header', null, title, headerRight()),
    }),
    Empty: ({
      title,
      description,
      button,
    }: {
      title: string;
      description?: string;
      button: ReactNode;
    }) => el('div', null, el('span', null, title), description, button),
    Notice: ({
      title,
      action,
    }: {
      title: string;
      action: { primary: string; onPrimaryPress: () => void };
    }) =>
      el(
        'div',
        null,
        el('span', null, title),
        el('button', { onClick: action.onPrimaryPress }, action.primary),
      ),
    Toast: { error: (value: unknown) => mockToast(value) },
  };
});
jest.mock('react-intl', () => {
  const messages = jest.requireActual<Record<string, string>>(
    '@onekeyhq/shared/src/locale/json/zh_CN.json',
  );
  return {
    useIntl: () => ({
      locale: 'zh-CN',
      formatMessage: ({ id }: { id: string }) => messages[id] ?? id,
    }),
  };
});
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: mockMap }],
  useSettingsPersistAtom: () => [
    {
      isFilterScamHistoryEnabled: true,
      isFilterLowValueHistoryEnabled: true,
      currencyInfo: { id: 'usd' },
    },
  ],
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  appEventBus: { emit: (name: string, data: unknown) => mockEmit(name, data) },
  EAppEventBusNames: { RefreshTokenList: 'refresh' },
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceToken: { getAggregateTokenConfigMap: () => mockTokenConfig() },
    serviceHistory: {
      fetchAccountHistory: (params: unknown) => mockFetch(params),
    },
  },
}));
jest.mock('../../../components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children: ReactNode }) =>
    children,
}));
jest.mock('../../../components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('../../../hooks/useAppNavigation', () => () => ({}));
jest.mock('../../../utils/explorerUtils', () => ({
  openExplorerAddressUrl: (params: unknown) => mockExplorer(params),
}));
jest.mock('../../../states/jotai/contexts/historyList', () => ({
  withHistoryListProvider: (component: unknown) => component,
  useHistoryListActions: () => ({
    current: { updateAddressesInfo: mockUpdate },
  }),
}));
jest.mock('../../Discovery/pages/Browser/WithBrowserProvider', () => ({
  withBrowserProvider: (component: unknown) => component,
}));
jest.mock('../../Home/components/HistoryFilter/HistoryFilterStates', () => {
  const el = jest.requireActual<typeof import('react')>('react').createElement;
  return {
    HistoryFilterLoading: () => null,
    HistoryFilterLoadMore: ({
      onPress,
      label,
      variant,
    }: {
      onPress: () => void;
      label?: string;
      variant?: string;
    }) =>
      el(
        'button',
        { onClick: onPress, 'data-variant': variant },
        label ?? 'More',
      ),
  };
});
// historyFilterUtils also imports the full activity renderer and its atom
// providers. This screen test only uses its token key helper.
jest.mock(
  '../../Home/components/HomeHistoryListView/historyActivityRows',
  () => ({}),
);
jest.mock('../../Home/components/HomeHistoryListView/NativeHistoryList', () => {
  const el = jest.requireActual<typeof import('react')>('react').createElement;
  return {
    NativeHistoryList: ({
      data,
      receiveHistory,
      ListFooterComponent,
    }: {
      data: { id: string }[];
      receiveHistory: {
        getUnpricedTokenTitle?: (id: string) => string | undefined;
      };
      ListFooterComponent: ReactNode;
    }) =>
      el(
        'div',
        null,
        receiveHistory.getUnpricedTokenTitle?.('0xC0DE'),
        ...data.map((tx) => el('div', { key: tx.id }, tx.id)),
        ListFooterComponent,
      ),
  };
});
function page(id: string, more = false, contract = route.tokenIdOnNetwork) {
  return {
    accountsWithChangedTxs: [],
    addressMap: {},
    txs: [
      {
        id,
        decodedTx: {
          accountId: route.accountId,
          networkId: route.networkId,
          status: EDecodedTxStatus.Confirmed,
          actions: [
            {
              assetTransfer: {
                sends: [],
                receives: [{ tokenIdOnNetwork: contract, amount: '2' }],
              },
            },
          ],
        },
      },
    ],
    next: more ? 'abc' : undefined,
    hasMoreOnChainHistory: more,
  };
}
describe('Receive history screen', () => {
  beforeEach(() => {
    mockRoute.params = route;
    mockFetch.mockReset();
    mockTokenConfig.mockReset();
    mockEmit.mockReset();
    mockMap = { rate: 1 };
    mockExplorer.mockReset();
    mockToast.mockReset();
  });
  it.each([
    ['official', true, 'active', 'evm--8453', '0xc0de', false],
    ['not official', false, 'active', 'evm--8453', '0xc0de', true],
    ['other chain', true, 'active', 'evm--1', '0xc0de', true],
    ['other contract', true, 'active', 'evm--8453', '0x1234', true],
    ['inactive', true, 'inactive', 'evm--8453', '0xc0de', true],
  ] as const)(
    'checks the network and official contract for %s',
    async (_, isOfficial, status, networkId, address, warn) => {
      mockRoute.params = { ...route, tokenIdOnNetwork: undefined };
      mockTokenConfig.mockResolvedValue({
        evm__test: { networkId, address, status, isOfficial },
      });
      mockFetch.mockResolvedValueOnce(page('paid', false, '0xC0DE'));
      const screen = render(<ReceiveHistory />);
      await screen.findByText('paid');
      await waitFor(() => expect(mockTokenConfig).toHaveBeenCalledTimes(1));
      await waitFor(() =>
        expect(!!screen.queryByText('请核对代币')).toBe(warn),
      );
    },
  );

  it('asks to verify the token while the catalog loads and after a read failure', async () => {
    mockRoute.params = { ...route, tokenIdOnNetwork: undefined };
    const catalog = Promise.withResolvers<unknown>();
    mockTokenConfig.mockReturnValueOnce(catalog.promise);
    mockFetch.mockResolvedValueOnce(page('paid', false, '0xC0DE'));
    const screen = render(<ReceiveHistory />);
    await screen.findByText('paid');
    expect(mockTokenConfig).toHaveBeenCalledTimes(1);
    expect(screen.getByText('请核对代币')).toBeTruthy();

    await act(async () => {
      catalog.reject(new Error('catalog unavailable'));
    });
    expect(screen.getByText('paid')).toBeTruthy();
    expect(screen.getByText('请核对代币')).toBeTruthy();
  });

  it('keeps case-sensitive contracts distinct on TRON', async () => {
    const networkId = 'tron--0x2b6653dc';
    mockRoute.params = { ...route, networkId, tokenIdOnNetwork: undefined };
    mockTokenConfig.mockResolvedValue({
      other: {
        networkId,
        address: '0xc0de',
        status: 'active',
        isOfficial: true,
      },
    });
    const result = page('paid', false, '0xC0DE');
    result.txs[0].decodedTx.networkId = networkId;
    mockFetch.mockResolvedValueOnce(result);
    const screen = render(<ReceiveHistory />);
    await screen.findByText('paid');
    expect(screen.getByText('请核对代币')).toBeTruthy();
  });

  it('names the screen and opens the Base QR address for imported accounts', async () => {
    mockFetch.mockResolvedValueOnce(page('paid'));
    const screen = render(<ReceiveHistory />);
    await screen.findByText('paid');
    expect(mockTokenConfig).not.toHaveBeenCalled();
    expect(screen.queryByText('请核对代币')).toBeNull();
    fireEvent.click(screen.getByTestId('receive-history-explorer'));
    expect(mockExplorer).toHaveBeenCalledWith({
      networkId: 'evm--8453',
      address: '0xabc',
    });
    expect(screen.getByText('收款记录')).toBeDefined();
    expect(screen.getByText('Base')).toBeDefined();
    expect(screen.getByText('USDT')).toBeDefined();
  });
  it('retains rows with a stale warning and allows retry', async () => {
    mockFetch
      .mockResolvedValueOnce(page('paid'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(page('new'));
    const screen = render(<ReceiveHistory />);
    await screen.findByText('paid');
    fireEvent.click(screen.getByTestId('receive-history-refresh'));
    await screen.findByText('更新失败，以下为上次结果');
    expect(screen.getByText('paid')).toBeDefined();
    fireEvent.click(screen.getByText('重试'));
    await screen.findByText('new');
    expect(screen.queryByText('更新失败，以下为上次结果')).toBeNull();
  });
  it('treats a failed refresh of filtered records as unknown, not empty', async () => {
    mockFetch
      .mockResolvedValueOnce(page('wrong', false, '0xfake'))
      .mockRejectedValueOnce(new Error('offline'));
    const screen = render(<ReceiveHistory />);
    fireEvent.click(await screen.findByTestId('receive-history-explorer'));
    expect(mockExplorer).toHaveBeenCalledWith({
      networkId: route.networkId,
      address: route.address,
    });
    fireEvent.click(screen.getByTestId('receive-history-refresh'));
    await screen.findByText('查询失败');
    expect(screen.queryByText('暂未查到近期收款')).toBeNull();
    expect(screen.queryByText('wrong')).toBeNull();
  });
  it.each([true, false])(
    'loads scoped older receipts and reports a failed page (filtered=%s)',
    async (filtered) => {
      mockFetch
        .mockResolvedValueOnce(
          page('first', true, filtered ? '0xfake' : route.tokenIdOnNetwork),
        )
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(page('older'));
      const screen = render(<ReceiveHistory />);
      fireEvent.click(await screen.findByText('查看更早记录'));
      await waitFor(() => expect(mockToast).toHaveBeenCalled());
      fireEvent.click(screen.getByText('查看更早记录'));
      await screen.findByText('older');
      expect(mockFetch).toHaveBeenLastCalledWith(
        expect.objectContaining({
          accountId: route.accountId,
          networkId: route.networkId,
          tokenIdOnNetwork: route.tokenIdOnNetwork,
          filterScam: true,
          filterLowValue: true,
          page: 2,
          cursor: 'abc',
        }),
      );
      expect(screen.queryByText('查看更早记录')).toBeNull();
      expect(Boolean(screen.queryByText('first'))).toBe(!filtered);
    },
  );
  it('clarifies the scope of the BTC explorer beside the empty result', async () => {
    mockRoute.params = {
      ...route,
      networkId: 'btc--0',
      networkName: 'Bitcoin',
      address: 'bc1qexample',
      isUtxo: true,
      symbol: 'BTC',
      tokenIdOnNetwork: '',
    };
    mockFetch.mockResolvedValueOnce({ ...page('unused'), txs: [] });
    const screen = render(<ReceiveHistory />);
    await screen.findByText('暂未查到近期收款');
    expect(screen.getByText(/浏览器只显示当前地址/)).toBeDefined();
  });

  it('offers a primary refresh, explorer and older records only while available', async () => {
    mockFetch
      .mockResolvedValueOnce(page('other', true, '0xfake'))
      .mockResolvedValueOnce(page('new'));
    const screen = render(<ReceiveHistory />);
    const refresh = await screen.findByText('刷新');
    expect(refresh.getAttribute('data-variant')).toBe('primary');
    expect(screen.getByText('区块链浏览器').getAttribute('data-variant')).toBe(
      'secondary',
    );
    expect(
      (await screen.findByText('查看更早记录')).getAttribute('data-variant'),
    ).toBe('tertiary');
    fireEvent.click(refresh);
    await screen.findByText('new');
    expect(mockFetch).toHaveBeenLastCalledWith(
      expect.objectContaining({ isManualRefresh: true }),
    );
    await waitFor(() => expect(screen.queryByText('查看更早记录')).toBeNull());
  });
  it('keeps the QR explorer and BTC scope below a failed first query', async () => {
    mockRoute.params = {
      ...route,
      isUtxo: true,
      networkId: 'btc--0',
      address: 'bc1qexample',
      symbol: 'BTC',
      tokenIdOnNetwork: '',
    };
    mockFetch.mockRejectedValueOnce(new Error('offline'));
    const screen = render(<ReceiveHistory />);
    await screen.findByText('查询失败');
    expect(screen.getByText(/暂时无法确认是否到账，请重试/)).toBeDefined();
    expect(screen.getByText(/浏览器只显示当前地址/)).toBeDefined();
    expect(screen.getByText('重试').getAttribute('data-variant')).toBe(
      'primary',
    );
    fireEvent.click(screen.getByTestId('receive-history-explorer'));
    expect(mockExplorer).toHaveBeenCalledWith({
      address: 'bc1qexample',
      networkId: 'btc--0',
    });
  });
  it('centralizes both history control IDs', () => {
    expect(ReceiveTestIDs).toMatchObject({
      HistoryExplorer: 'receive-history-explorer',
      HistoryRefresh: 'receive-history-refresh',
    });
  });
  it('notifies home even if the completed fetch outlives the screen', async () => {
    const changed = [
      { accountId: route.accountId, networkId: route.networkId },
    ];
    mockFetch.mockResolvedValueOnce({
      ...page('new'),
      accountsWithChangedTxs: changed,
    });
    const screen = render(<ReceiveHistory />);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    screen.unmount();
    await waitFor(() =>
      expect(mockEmit).toHaveBeenCalledWith('refresh', { accounts: changed }),
    );
  });
  it('keeps the first and older pages after updated rates and an unsuccessful refresh', async () => {
    mockFetch
      .mockResolvedValueOnce(page('first', true))
      .mockResolvedValueOnce(page('older'))
      .mockRejectedValueOnce(new Error('offline'));
    const screen = render(<ReceiveHistory />);
    fireEvent.click(await screen.findByText('查看更早记录'));
    await screen.findByText('older');
    mockMap = { rate: 2 };
    screen.rerender(<ReceiveHistory />);
    expect(screen.getByText('first')).toBeDefined();
    await screen.findByText('更新失败，以下为上次结果');
    expect(mockFetch).toHaveBeenLastCalledWith(
      expect.objectContaining({ currencyMap: mockMap }),
    );
    expect(screen.getByText('older')).toBeDefined();
  });
  it.each(['empty', 'duplicate', 'empty after older'])(
    'can reach a payment beyond an advancing %s page',
    async (kind) => {
      mockFetch.mockResolvedValueOnce(page('first', true));
      if (kind === 'empty after older') {
        mockFetch.mockResolvedValueOnce({
          ...page('older', true),
          next: 'second',
        });
      }
      const skipped = page('first', true);
      if (kind !== 'duplicate') skipped.txs = [];
      mockFetch
        .mockResolvedValueOnce({ ...skipped, next: 'further' })
        .mockResolvedValueOnce(page('payment'));
      const screen = render(<ReceiveHistory />);
      const load = async () => {
        const button = await screen.findByText('查看更早记录');
        await act(async () => {
          fireEvent.click(button);
        });
      };
      if (kind === 'empty after older') await load();
      await load();
      await load();
      expect(mockFetch).toHaveBeenLastCalledWith(
        expect.objectContaining({ cursor: 'further' }),
      );
      expect(screen.getByText('payment')).toBeDefined();
      expect(screen.queryByText('查看更早记录')).toBeNull();
    },
  );

  it('resets an exhausted range only after manual refresh succeeds', async () => {
    mockFetch
      .mockResolvedValueOnce(page('first', true))
      .mockResolvedValueOnce(page('removed'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ...page('first', true), next: 'fresh' })
      .mockResolvedValueOnce(page('new payment'));
    const screen = render(<ReceiveHistory />);
    fireEvent.click(await screen.findByText('查看更早记录'));
    await screen.findByText('removed');
    fireEvent.click(screen.getByTestId(ReceiveTestIDs.HistoryRefresh));
    await screen.findByText('更新失败，以下为上次结果');
    expect(screen.getByText('removed')).toBeDefined();
    expect(screen.queryByText('查看更早记录')).toBeNull();
    fireEvent.click(screen.getByTestId(ReceiveTestIDs.HistoryRefresh));
    const more = await screen.findByText('查看更早记录');
    expect(screen.queryByText('removed')).toBeNull();
    fireEvent.click(more);
    await screen.findByText('new payment');
    expect(mockFetch).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: 'fresh' }),
    );
  });
  it.each([true, false])(
    'keeps the last page closed across real polls (new ids=%s)',
    async (newIds) => {
      jest.useFakeTimers();
      try {
        mockFetch
          .mockResolvedValueOnce(page('first', true))
          .mockResolvedValueOnce(page(newIds ? 'older' : 'first'))
          .mockResolvedValue(page('first', true));
        const screen = render(<ReceiveHistory />);
        fireEvent.click(await screen.findByText('查看更早记录'));
        await waitFor(() =>
          expect(screen.queryByText('查看更早记录')).toBeNull(),
        );
        await act(async () => {
          await jest.advanceTimersByTimeAsync(
            POLLING_INTERVAL_FOR_HISTORY * 2 + 100,
          );
        });
        expect(mockFetch.mock.calls.length).toBeGreaterThanOrEqual(4);
        expect(screen.queryByText('查看更早记录')).toBeNull();
        if (newIds) expect(screen.getByText('older')).toBeDefined();
      } finally {
        jest.useRealTimers();
      }
    },
  );
});
