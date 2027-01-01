/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, waitFor } from '@testing-library/react';

import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import ReceiveHistory from './ReceiveHistory';

const mockFetch = jest.fn<Promise<unknown>, [unknown]>();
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
const mockRoute = { params: route, key: 'receive' };
const mockMap = {};
jest.mock('@react-navigation/core', () => ({ useRoute: () => mockRoute }));
jest.mock('@onekeyhq/components', () => {
  const el = jest.requireActual<typeof import('react')>('react').createElement;
  const Box = ({ children }: { children?: ReactNode }) =>
    el('div', null, children);
  const Button = ({
    children,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    onPress: () => void;
    testID?: string;
  }) => el('button', { 'data-testid': testID, onClick: onPress }, children);
  return {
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
jest.mock('react-intl', () => ({
  useIntl: () => ({
    locale: 'zh-CN',
    formatMessage: ({
      id,
      defaultMessage,
    }: {
      id: string;
      defaultMessage?: string;
    }) => defaultMessage ?? id,
  }),
}));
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
  appEventBus: { emit: jest.fn() },
  EAppEventBusNames: {},
}));
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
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
    HistoryFilterLoadMore: ({ onPress }: { onPress: () => void }) =>
      el('button', { onClick: onPress }, 'More'),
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
      ListFooterComponent,
    }: {
      data: { id: string }[];
      ListFooterComponent: ReactNode;
    }) =>
      el(
        'div',
        null,
        ...data.map((tx) => el('div', { key: tx.id }, tx.id)),
        ListFooterComponent,
      ),
  };
});
jest.mock('../../../hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (fn: () => Promise<unknown>) => {
      const [result, set] = React.useState<unknown>();
      const initial = React.useRef(fn);
      const run = async () => set(await fn());
      React.useEffect(() => {
        void initial.current().then(set);
      }, []);
      return { result, run, isLoading: false };
    },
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
                receives: [{ tokenIdOnNetwork: contract }],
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
    mockExplorer.mockReset();
    mockToast.mockReset();
  });
  it('names the screen and opens the Base QR address for imported accounts', async () => {
    mockFetch.mockResolvedValueOnce(page('paid'));
    const screen = render(<ReceiveHistory />);
    await screen.findByText('paid');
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
    fireEvent.click(screen.getByText('global.retry'));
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
    await screen.findByText('查询失败，暂时无法确认是否到账');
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
      fireEvent.click(await screen.findByText('More'));
      await waitFor(() => expect(mockToast).toHaveBeenCalled());
      fireEvent.click(screen.getByText('More'));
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
      expect(screen.queryByText('More')).toBeNull();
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
});
