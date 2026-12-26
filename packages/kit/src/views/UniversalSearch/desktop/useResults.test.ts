/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';

import { useResults } from './useResults';

const T = EUniversalSearchType;

const mockSearch = jest.fn();
const mockHelp = jest.fn();
const mockLookUp = jest.fn();
const mockLog = jest.fn();
const mockStocks = {
  items: [] as { stockId: string }[],
  isLoading: false,
  isError: false,
  canLoadMore: false,
};
let mockProfile = 'normal';

jest.mock('react-intl', () => {
  const intl = { formatMessage: ({ id }: { id: string }) => id };
  return { useIntl: () => intl };
});
jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceUniversalSearch: {
      universalSearch: (params: unknown) => mockSearch(params) as unknown,
      universalSearchOfHelpCenter: () => mockHelp() as unknown,
      searchUrlAccount: () => mockLookUp() as unknown,
    },
  },
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: undefined }),
}));
jest.mock('../../../states/jotai/contexts/tokenList/cells', () => ({
  useHomeTokenListSnapshot: () => ({ tokens: [], map: {} }),
}));
jest.mock(
  '../../Market/MarketDetailV2/components/TokenSelector/useMarketStockSelectorList',
  () => ({ useMarketStockSelectorList: () => mockStocks }),
);
jest.mock('../../Market/utils/marketSearchList', () => ({
  isDetailSearchChainToken: () => true,
}));
jest.mock('../../Setting/pages/Tab/settingsSearchUtils', () => ({
  SETTINGS_CONTACT_US_ITEM_ID: 'contact-us',
}));
jest.mock('../components/UniversalSearchMarketResults', () => ({
  toUniversalSearchStockItem: (payload: unknown) => ({
    type: 'MarketStock',
    payload,
  }),
}));
jest.mock('../hooks/useSettingsSearch', () => ({
  useSettingsSearch: () => () => [],
}));
jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironmentSync: () => ({ profile: { kind: mockProfile } }),
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    universalSearch: {
      search: { universalSearchQuery: (log: unknown) => mockLog(log) as void },
    },
  },
}));

const token = {
  type: T.V2MarketToken,
  payload: { symbol: 'ETH', address: '', network: 'evm--1' },
};
const dapp = { type: T.Dapp, payload: { dappId: 'uniswap' } };
const web = { type: T.Dapp, payload: { dappId: 'SEARCH_ITEM_ID' } };

const draw = (query: string) =>
  renderHook(
    (props: { query: string }) =>
      useResults({
        ...props,
        marketFirst: false,
        source: EUniversalSearchSource.Wallet,
      }),
    { initialProps: { query } },
  );
const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockProfile = 'normal';
  Object.assign(mockStocks, { items: [], isLoading: false, isError: false });
  mockSearch.mockResolvedValue({
    [T.V2MarketToken]: { items: [token] },
    [T.Dapp]: { items: [dapp, web] },
  });
  mockHelp.mockResolvedValue({ items: [] });
});
afterEach(() => {
  jest.useRealTimers();
});

it('logs a search once, without the way out to the web', async () => {
  const { result, rerender } = draw('eth');
  await wait(300);
  expect(result.current.groups.map(({ kind }) => kind)).toEqual([
    T.V2MarketToken,
    T.Dapp,
  ]);
  rerender({ query: 'eth ' });
  await wait(5000);
  expect(mockLog.mock.calls).toEqual([
    [
      {
        source: EUniversalSearchSource.Wallet,
        searchText: 'eth',
        resultCount: 2,
        exposedTypes: 'market:1,dApps:1',
      },
    ],
  ]);
});

it('counts the stocks when they answer, and waits for them only so long', async () => {
  mockStocks.isLoading = true;
  const { result, rerender } = draw('eth');
  await wait(300);
  expect(result.current.pending).toBe(true);
  expect(mockLog).not.toHaveBeenCalled();
  Object.assign(mockStocks, { items: [{ stockId: 'ETHA' }], isLoading: false });
  rerender({ query: 'eth' });
  expect(mockLog).toHaveBeenCalledWith(
    expect.objectContaining({
      resultCount: 3,
      exposedTypes: 'market:1,dApps:1,stocks:1',
    }),
  );

  Object.assign(mockStocks, { items: [], isLoading: true });
  rerender({ query: 'sol' });
  await wait(300);
  expect(result.current.pending).toBe(true);
  await wait(3000);
  expect(result.current.pending).toBe(false);
  expect(mockLog).toHaveBeenCalledTimes(2);
});

it('drops the answer to words that have changed since', async () => {
  let answer: (value: unknown) => void = () => undefined;
  mockSearch.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  const { result, rerender } = draw('et');
  await wait(300);
  rerender({ query: 'eth' });
  await wait(300);
  answer({ [T.V2MarketToken]: { items: [] } });
  await wait(300);
  expect(result.current.answered).toBe('eth');
  expect(result.current.groups).toHaveLength(2);
  expect(mockLog).toHaveBeenCalledTimes(1);
});

it('does not log a failed search with nothing to show', async () => {
  mockSearch.mockRejectedValue(new Error('offline'));
  const { result } = draw('eth');
  await wait(5000);
  expect(result.current.pending).toBe(false);
  expect(result.current.groups).toEqual([]);
  expect(mockLog).not.toHaveBeenCalled();
});

describe('text that may be a private key', () => {
  const key = 'a'.repeat(64);
  beforeEach(() => mockSearch.mockResolvedValue({}));

  it('is looked up on request only, which is not logged as a search', async () => {
    mockLookUp.mockResolvedValue({ items: [{ type: T.Address, payload: {} }] });
    const { result } = draw(key);
    await wait(300);
    expect(result.current.secret).toBe(true);
    expect(mockLookUp).not.toHaveBeenCalled();
    mockLog.mockClear();
    await act(() => result.current.lookUp());
    expect(result.current.isLookedUp).toBe(true);
    expect(result.current.groups).toHaveLength(1);
    expect(mockLog).not.toHaveBeenCalled();
  });

  it('forgets a lookup once the search is closed', async () => {
    const { result, unmount } = draw(key);
    await wait(300);
    expect(result.current.isStill(key)).toBe(true);
    unmount();
    expect(result.current.isStill(key)).toBe(false);
  });

  it('cannot be looked up in travel mode', async () => {
    mockProfile = 'travel-mode';
    const { result } = draw(key);
    await wait(300);
    expect(result.current.secret).toBe(false);
  });
});

it('offers support, but not in travel mode', () => {
  expect(draw('support').result.current.support).toBeDefined();
  mockProfile = 'travel-mode';
  expect(draw('support').result.current.support).toBeUndefined();
});
