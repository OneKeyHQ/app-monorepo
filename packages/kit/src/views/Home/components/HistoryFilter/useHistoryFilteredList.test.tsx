import { renderHook } from '@testing-library/react-native';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';

import { useHistoryFilteredList } from './useHistoryFilteredList';

import type { IHistoryFilterConditions, IHistoryFilterToken } from './types';

const ETH: IHistoryFilterToken = {
  key: 'evm--1__native',
  networkId: 'evm--1',
  tokenIdOnNetwork: '',
  symbol: 'ETH',
  icon: '',
  count: 1,
  value: 1,
};

const mockConditions: IHistoryFilterConditions = {
  category: 'all',
  tokenKey: ETH.key,
  range: undefined,
  search: '',
};
const mockFilterHistory = jest.fn(
  (txs: IAccountHistoryTx[], ..._rest: unknown[]) => txs,
);
const mockServer = {
  active: true,
  loading: false,
  failed: false,
  txs: [] as IAccountHistoryTx[],
  hasMore: false,
  loadingMore: false,
  more: jest.fn(),
};

jest.mock('react-intl', () => ({ useIntl: () => ({}) }));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeIOS26Plus: false },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getAllNetworks: () => new Promise(() => {}),
      getVaultSettings: () => new Promise(() => {}),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/tokenList', () => ({
  useRiskyListFrameAtom: () => [{ riskyTokens: [] }],
}));

jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/tokenList/cells/useHomeTokenListSnapshot',
  () => ({ useHomeTokenListSnapshot: () => ({ tokens: [], map: {} }) }),
);

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useSettingsPersistAtom: () => [
    {
      isFilterScamHistoryEnabled: false,
      isFilterLowValueHistoryEnabled: false,
      currencyInfo: { id: 'usd' },
    },
  ],
}));

jest.mock('@onekeyhq/shared/src/config/presetNetworks', () => ({
  getPresetNetworks: () => [],
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { transaction: { history: {} } },
}));

jest.mock('./HistoryFilterContext', () => ({
  useHistoryFilterConditions: () => ({
    conditions: { ...mockConditions },
    setConditions: jest.fn(),
    listOwnerRef: { current: 'account|evm--1' },
  }),
  useSetHistoryFilterDerived: () => jest.fn(),
}));

jest.mock('./HistoryFilterStates', () => ({
  HistoryFilterEmpty: () => null,
  HistoryFilterLoadMore: () => null,
  HistoryFilterLoading: () => null,
}));

jest.mock('./historyFilterUtils', () => ({
  buildHistoryFilterTokenOptions: () => [ETH],
  filterHistory: (txs: IAccountHistoryTx[], ...rest: unknown[]) =>
    mockFilterHistory(txs, ...rest),
  getHistoryTxTime: () => 0,
  historyErrorKind: () => 'Error',
  isHistoryFilterActive: () => true,
}));

jest.mock('./useHistoryPeriods', () => ({
  dayStart: (d: Date) => d,
  dayEnd: (d: Date) => d,
}));

jest.mock('./useHistoryServerQuery', () => ({
  useHistoryServerQuery: () => mockServer,
}));

const tx = { id: 'a', decodedTx: { status: 'Confirmed' } } as IAccountHistoryTx;

function renderList() {
  return renderHook(
    (identityKey: string) =>
      useHistoryFilteredList([tx], identityKey, true, {
        hasMore: true,
        isAllNetworks: false,
        accountId: 'account',
        networkId: 'evm--1',
        loadMore: jest.fn(),
      }),
    { initialProps: 'list' },
  );
}

function emptyProps(element: unknown) {
  return (element as { props: Record<string, unknown> } | undefined)?.props;
}

describe('useHistoryFilteredList', () => {
  beforeEach(() => {
    mockFilterHistory.mockClear();
    mockFilterHistory.mockImplementation((txs) => txs);
    mockServer.txs = [tx];
    mockServer.hasMore = false;
    mockServer.failed = false;
  });

  afterEach(() => {
    Object.assign(platformEnv, { isNativeIOS26Plus: false });
    mockConditions.category = 'all';
    mockConditions.tokenKey = ETH.key;
    mockConditions.range = undefined;
  });

  it('keeps the iOS 26 pager scroll host across filters while updating results', () => {
    Object.assign(platformEnv, { isNativeIOS26Plus: true });
    mockConditions.category = 'swap';
    const { result, rerender } = renderList();
    const key = result.current.identityKey;
    expect(result.current.data).toEqual([tx]);
    mockConditions.category = 'send';
    mockFilterHistory.mockImplementation(() => []);
    rerender('list');
    expect(result.current.identityKey).toBe(key);
    expect(result.current.data).toEqual([]);
    mockConditions.category = 'all';
    mockConditions.tokenKey = undefined;
    mockConditions.range = { start: new Date(2026, 0, 1), end: null };
    rerender('list');
    expect(result.current.identityKey).toBe(key);
    rerender('another-account');
    expect(result.current.identityKey).not.toBe(key);
  });

  it('still remounts after a category change on other platforms', () => {
    const { result, rerender } = renderList();
    const key = result.current.identityKey;
    mockConditions.category = 'send';
    rerender('list');
    expect(result.current.identityKey).not.toBe(key);
  });

  // OK-69403: a whole answer ends like the unfiltered list, with the block
  // explorer footer (the list draws it when the filter leaves it undefined).
  it('keeps the list footer under a whole server answer', () => {
    const { result } = renderList();
    expect(result.current.data).toEqual([tx]);
    expect(result.current.ListFooterComponent).toBeUndefined();
  });

  // OK-69641: Kaspa's server keeps 14 days, so a whole answer with no match
  // ends like the list does, not as a bare "no results".
  it('says recent activity only when nothing older is left to load', () => {
    mockFilterHistory.mockImplementation(() => []);
    const { result } = renderList();
    const props = emptyProps(result.current.ListEmptyComponent);
    expect(props?.recentOnly).toBe(true);
    expect(props?.onLoadMore).toBeUndefined();
  });

  it('offers Load more, not the explorer, while older pages are left', () => {
    mockFilterHistory.mockImplementation(() => []);
    mockServer.hasMore = true;
    const { result } = renderList();
    const props = emptyProps(result.current.ListEmptyComponent);
    expect(props?.recentOnly).toBe(false);
    expect(props?.onLoadMore).toBe(mockServer.more);
  });

  it('offers a retry, not the explorer, after the server fails', () => {
    mockFilterHistory.mockImplementation(() => []);
    mockServer.failed = true;
    const { result } = renderList();
    const props = emptyProps(result.current.ListEmptyComponent);
    expect(props?.recentOnly).toBe(false);
    expect(props?.onLoadMore).toBe(mockServer.more);
  });
});
