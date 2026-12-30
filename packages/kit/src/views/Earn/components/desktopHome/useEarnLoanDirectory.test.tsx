/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import type {
  IEarnLoanPairs,
  IEarnLoanPairsParams,
} from '@onekeyhq/shared/types/earn/loanPairs';

import {
  useEarnLoanDirectory,
  useEarnLoanPreview,
} from './useEarnLoanDirectory';

import type { IEarnDesktopWalletNetworkGroup } from './earnDesktopHome.utils';

const mockGetPairs = jest.fn<Promise<IEarnLoanPairs>, [IEarnLoanPairsParams]>();
const mockNetworks = [
  { id: 'evm--1', name: 'Ethereum', logoURI: '' },
  { id: 'evm--8453', name: 'Base', logoURI: '' },
  { id: 'evm--4663', name: 'Robinhood', logoURI: '' },
];
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceStaking: {
    getBorrowLoanPairs: (params: IEarnLoanPairsParams) => mockGetPairs(params),
  },
  serviceNetwork: {
    getNetworksByIds: async ({ networkIds }: { networkIds: string[] }) => ({
      networks: mockNetworks.filter(({ id }) => networkIds.includes(id)),
    }),
  },
}));

const initial = {
  borrowAssetTypes: ['stable'],
  sortBy: 'netApy50Ltv',
  sortOrder: 'desc',
  page: 1,
  limit: 20,
};

function response(ids: string[], total = ids.length): IEarnLoanPairs {
  return {
    items: ids.map((pairId) => ({
      pairId,
      provider: 'aave',
      networkId: 'evm--1',
      marketAddress: '0xBeEf',
      marketName: 'Aave Core',
      marketLogoURI: '',
      supply: { symbol: 'ETH', reserveAddress: '', logoURI: '' },
      borrow: { symbol: 'USDC', reserveAddress: '0xFeEd', logoURI: '' },
      supplyApy: '1.45',
      borrowApy: '3.5',
      netApy50Ltv: '-0.6',
    })),
    total,
    facets: {
      networks: [
        { networkId: 'evm--1', count: 51 },
        { networkId: 'sol--101', count: 3 },
      ],
      supplyAssetTypes: ['eth', 'stable'],
      borrowAssetTypes: ['stable', 'sol'],
    },
  };
}

beforeEach(() => {
  mockGetPairs.mockReset();
});

const [baseItem] = response(['']).items;
const cbBTC = {
  symbol: 'cbBTC',
  reserveAddress: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf',
  logoURI: '',
};
const aaveCbBTC = { ...baseItem, pairId: 'aave', supply: cbBTC };
const kaminoCbBTC = {
  ...aaveCbBTC,
  pairId: 'kamino',
  provider: 'kamino',
  networkId: 'sol--101',
  marketName: 'Kamino Main Market',
};
const morphoCbBTC = {
  ...aaveCbBTC,
  pairId: 'morpho',
  provider: 'morpho-market',
  networkId: 'evm--8453',
  marketName: 'cbBTC / USDC · 86%',
};
const eth = { ...baseItem, pairId: 'eth' };
const pageOf = (items: IEarnLoanPairs['items'], total = items.length) => ({
  ...response([], total),
  items,
});

describe("USDC against cbBTC, Morpho's on Base first (OK-70493)", () => {
  it("keeps the pair's other markets behind Show more, after every other row", async () => {
    mockGetPairs.mockResolvedValue(
      pageOf([aaveCbBTC, eth, morphoCbBTC, kaminoCbBTC]),
    );
    const { result } = renderHook(() =>
      useEarnLoanDirectory({ walletNetworkGroups: [] }),
    );
    const keys = () => result.current.rows.map((row) => row.key);
    await waitFor(() => expect(keys()).toEqual(['eth', 'morpho']));
    expect(result.current.moreCount).toBe(2);
    act(() => result.current.showMore());
    expect(keys()).toEqual(['eth', 'morpho', 'aave', 'kamino']);
    expect(result.current.moreCount).toBe(0);
    expect(mockGetPairs).toHaveBeenCalledTimes(1);
    // Another order starts over
    act(() => result.current.handleSort('borrow'));
    await waitFor(() => expect(mockGetPairs).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(keys()).toEqual(['eth', 'morpho']));
    expect(result.current.moreCount).toBe(2);
  });

  it('holds them back from the first page on, the pages first', async () => {
    mockGetPairs
      .mockResolvedValueOnce(pageOf([aaveCbBTC, eth], 21))
      .mockResolvedValueOnce(pageOf([morphoCbBTC], 21));
    const { result } = renderHook(() =>
      useEarnLoanDirectory({ walletNetworkGroups: [] }),
    );
    const keys = () => result.current.rows.map((row) => row.key);
    await waitFor(() => expect(keys()).toEqual(['eth']));
    expect(result.current.moreCount).toBe(1);
    act(() => result.current.showMore());
    await waitFor(() => expect(keys()).toEqual(['eth', 'morpho']));
    expect(mockGetPairs).toHaveBeenLastCalledWith({ ...initial, page: 2 });
    expect(result.current.moreCount).toBe(1);
    act(() => result.current.showMore());
    expect(keys()).toEqual(['eth', 'morpho', 'aave']);
    expect(mockGetPairs).toHaveBeenCalledTimes(2);
  });

  it('gives them back their places once every page is in without the lead', async () => {
    mockGetPairs
      .mockResolvedValueOnce(pageOf([aaveCbBTC, eth], 21))
      .mockResolvedValueOnce(pageOf([kaminoCbBTC], 21));
    const { result } = renderHook(() =>
      useEarnLoanDirectory({ walletNetworkGroups: [] }),
    );
    const keys = () => result.current.rows.map((row) => row.key);
    await waitFor(() => expect(keys()).toEqual(['eth']));
    act(() => result.current.showMore());
    await waitFor(() => expect(keys()).toEqual(['aave', 'eth', 'kamino']));
    expect(result.current.moreCount).toBe(0);
  });
});

it("names a row's network as the app lists it, a server's own included", async () => {
  mockGetPairs.mockResolvedValue(
    pageOf([{ ...morphoCbBTC, networkId: 'evm--4663' }]),
  );
  const { result } = renderHook(() =>
    useEarnLoanDirectory({ walletNetworkGroups: [] }),
  );
  await waitFor(() => expect(result.current.rows).toHaveLength(1));
  expect(result.current.rows[0]).toMatchObject({
    marketLabel: 'Morpho',
    market: { network: { name: 'Robinhood' } },
  });
});

it('defers inactive reads and keeps the current page on focus', async () => {
  mockGetPairs.mockResolvedValue(response(['one'], 21));
  const { result, rerender } = renderHook(
    ({ isActive, refreshGeneration }) =>
      useEarnLoanDirectory({
        walletNetworkGroups: [],
        isActive,
        refreshGeneration,
      }),
    { initialProps: { isActive: false, refreshGeneration: 0 } },
  );
  expect(mockGetPairs).not.toHaveBeenCalled();
  rerender({ isActive: true, refreshGeneration: 0 });
  await waitFor(() => expect(result.current.moreCount).toBe(1));
  mockGetPairs.mockResolvedValue(response(['two'], 21));
  act(() => result.current.showMore());
  await waitFor(() => expect(result.current.rows).toHaveLength(2));
  rerender({ isActive: false, refreshGeneration: 0 });
  rerender({ isActive: true, refreshGeneration: 0 });
  expect(result.current.rows).toHaveLength(2);
  rerender({ isActive: false, refreshGeneration: 1 });
  expect(mockGetPairs).toHaveBeenCalledTimes(2);
  rerender({ isActive: true, refreshGeneration: 1 });
  await waitFor(() => expect(mockGetPairs).toHaveBeenCalledTimes(3));
  expect(mockGetPairs).toHaveBeenLastCalledWith({
    ...initial,
    refreshGeneration: 1,
  });
});

it('opens on the same server order as the preview, retries a failed page and resets on sort', async () => {
  const page1 = response(
    Array.from({ length: 20 }, (_, i) => String(i)),
    22,
  );
  mockGetPairs
    .mockResolvedValueOnce(page1)
    .mockResolvedValueOnce(page1)
    .mockRejectedValueOnce(new Error('page two failed'))
    .mockResolvedValueOnce(response(['19', '21'], 22))
    .mockResolvedValueOnce(response(['sorted']));
  const preview = renderHook(() => useEarnLoanPreview(true, 3));
  const { result } = renderHook(() =>
    useEarnLoanDirectory({ walletNetworkGroups: [] }),
  );
  await waitFor(() => expect(result.current.rows).toHaveLength(20));
  expect(mockGetPairs.mock.calls).toEqual([[initial], [initial]]);
  expect(preview.result.current.loans).toEqual(result.current.rows.slice(0, 3));
  expect(result.current.rows[0]).toMatchObject({
    key: '0',
    routeKey: 'aave:evm--1:0xbeef|ETH|0xfeed',
    netApy: -0.6,
  });
  expect(result.current.moreCount).toBe(2);
  expect(result.current.networkPairCounts).toEqual({
    'evm--1': 51,
    'sol--101': 3,
  });
  act(() => result.current.showMore());
  await waitFor(() => expect(result.current.hasError).toBe(true));
  expect(result.current.rows).toHaveLength(20);
  await act(async () => result.current.retry());
  expect(mockGetPairs.mock.calls.slice(2)).toEqual([
    [{ ...initial, page: 2 }],
    [{ ...initial, page: 2 }],
  ]);
  expect(result.current.rows).toHaveLength(21);
  expect(result.current.rows.at(-1)?.key).toBe('21');
  expect(result.current.moreCount).toBe(0);
  act(() => result.current.handleSort('borrow'));
  await waitFor(() => expect(result.current.rows[0]?.key).toBe('sorted'));
  expect(mockGetPairs).toHaveBeenLastCalledWith({
    ...initial,
    sortBy: 'borrowApy',
    sortOrder: 'asc',
  });
});

it('refreshes both first pages together and discards an older pending page', async () => {
  const page = response(['before'], 21);
  const pending = Promise.withResolvers<IEarnLoanPairs>();
  mockGetPairs
    .mockResolvedValueOnce(page)
    .mockResolvedValueOnce(page)
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValue(response(['refreshed']));
  const { result, rerender } = renderHook(
    (refreshGeneration: number) => ({
      preview: useEarnLoanPreview(true, 3, refreshGeneration),
      list: useEarnLoanDirectory({
        walletNetworkGroups: [],
        refreshGeneration,
      }),
    }),
    { initialProps: 0 },
  );
  await waitFor(() => expect(result.current.list.moreCount).toBe(1));
  act(() => result.current.list.showMore());
  rerender(1);
  await waitFor(() =>
    expect(result.current.list.rows[0]?.key).toBe('refreshed'),
  );
  await act(async () => {
    pending.resolve(response(['late'], 21));
  });
  expect(result.current.list.rows.map((row) => row.key)).toEqual(['refreshed']);
  expect(result.current.preview.loans).toEqual(result.current.list.rows);
  const refreshed = { ...initial, refreshGeneration: 1 };
  expect(mockGetPairs.mock.calls.slice(3)).toEqual([[refreshed], [refreshed]]);
});

it('keeps rows on a failed refresh and retries the first page with its filters', async () => {
  mockGetPairs
    .mockResolvedValueOnce(response(['default']))
    .mockResolvedValueOnce(response(['filtered'], 24))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(response(['fresh']));
  const { result, rerender } = renderHook(
    (refreshGeneration: number) =>
      useEarnLoanDirectory({ walletNetworkGroups: [], refreshGeneration }),
    { initialProps: 0 },
  );
  await waitFor(() => expect(result.current.rows[0]?.key).toBe('default'));
  act(() => result.current.pickCollateral('eth'));
  await waitFor(() => expect(result.current.rows[0]?.key).toBe('filtered'));
  rerender(2);
  await waitFor(() => expect(result.current.hasError).toBe(true));
  expect(result.current.rows[0]?.key).toBe('filtered');
  await act(async () => result.current.retry());
  expect(mockGetPairs).toHaveBeenLastCalledWith({
    ...initial,
    supplyAssetTypes: ['eth'],
    refreshGeneration: 2,
  });
  expect(result.current.rows.map((row) => row.key)).toEqual(['fresh']);
});

// One first page, read by the preview over the tabs and by the table on its
// default filters: a Retry in one left the other on its error
it.each(['preview', 'list'] as const)(
  'brings both readers of the first page back from one Retry in the %s',
  async (retriedIn) => {
    mockGetPairs.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => ({
      preview: useEarnLoanPreview(true, 3),
      list: useEarnLoanDirectory({ walletNetworkGroups: [] }),
    }));
    await waitFor(() => {
      expect(result.current.preview.hasError).toBe(true);
      expect(result.current.list.hasError).toBe(true);
    });
    mockGetPairs.mockReset();
    mockGetPairs.mockResolvedValue(response(['back']));
    await act(async () => result.current[retriedIn].retry());
    await waitFor(() =>
      expect(result.current.list.rows.map((row) => row.key)).toEqual(['back']),
    );
    expect(result.current.list.hasError).toBe(false);
    expect(result.current.preview.hasError).toBe(false);
    expect(result.current.preview.loans.map((loan) => loan.key)).toEqual([
      'back',
    ]);
    // Each asks the service, which sends the one request for both
    expect(mockGetPairs.mock.calls).toEqual([[initial], [initial]]);
  },
);

it('leaves a table on other filters to its own Retry', async () => {
  mockGetPairs.mockRejectedValue(new Error('offline'));
  const { result } = renderHook(() => ({
    preview: useEarnLoanPreview(true, 3),
    list: useEarnLoanDirectory({ walletNetworkGroups: [] }),
  }));
  await waitFor(() => expect(result.current.list.hasError).toBe(true));
  act(() => result.current.list.pickCollateral('eth'));
  await waitFor(() =>
    expect(mockGetPairs).toHaveBeenLastCalledWith({
      ...initial,
      supplyAssetTypes: ['eth'],
    }),
  );
  await waitFor(() => {
    expect(result.current.list.hasError).toBe(true);
    expect(result.current.preview.hasError).toBe(true);
  });
  mockGetPairs.mockReset();
  mockGetPairs.mockResolvedValue(response(['back']));
  await act(async () => result.current.preview.retry());
  expect(mockGetPairs.mock.calls).toEqual([[initial]]);
  expect(result.current.list.hasError).toBe(true);
});

it('ignores superseded category requests, scopes networks and searches on the server', async () => {
  let finish: ((value: IEarnLoanPairs) => void) | undefined;
  mockGetPairs
    .mockResolvedValueOnce(response(['default']))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue(response(['kept']));
  const { result } = renderHook(() =>
    useEarnLoanDirectory({ walletNetworkGroups: [] }),
  );
  await waitFor(() => expect(result.current.rows.length).toBe(1));
  act(() => result.current.pickCollateral('eth'));
  expect(result.current.rows).toEqual([]);
  act(() => result.current.selectNetworks(['evm--1']));
  await waitFor(() => expect(result.current.rows[0]?.key).toBe('kept'));
  await act(async () => {
    finish?.(response(['stale']));
  });
  expect(result.current.rows[0]?.key).toBe('kept');
  act(() => result.current.changeSearch('  Ethereum '));
  await waitFor(() =>
    expect(mockGetPairs).toHaveBeenLastCalledWith({
      ...initial,
      supplyAssetTypes: ['eth'],
      networkIds: ['evm--1'],
      keyword: 'Ethereum',
    }),
  );
  act(() => result.current.handleResetFilters());
  await waitFor(() => expect(mockGetPairs).toHaveBeenLastCalledWith(initial));
});

it('uses only positive wallet token identities and never sends an unfiltered wallet request', async () => {
  mockGetPairs.mockResolvedValue(response(['row']));
  const { result, rerender } = renderHook(
    (groups: IEarnDesktopWalletNetworkGroup[]) =>
      useEarnLoanDirectory({ walletNetworkGroups: groups }),
    { initialProps: [] as IEarnDesktopWalletNetworkGroup[] },
  );
  await waitFor(() => expect(result.current.rows).toHaveLength(1));
  act(() => result.current.pickCollateral('wallet'));
  expect(result.current.rows).toEqual([]);
  expect(result.current.isLoading).toBe(false);
  expect(mockGetPairs).toHaveBeenCalledTimes(1);
  const token = { symbol: 'CASH', name: 'CASH', decimals: 6, isNative: false };
  const positive = {
    balance: '1',
    balanceParsed: '1',
    fiatValue: '0',
    price: 0,
  };
  rerender([
    {
      networkId: 'evm--1',
      accountId: 'a',
      tokens: [
        { ...token, $key: 'native', address: '', isNative: true },
        { ...token, $key: 'held', address: '0xBEEF' },
        { ...token, $key: 'none', address: '0xcafe' },
        { ...token, $key: 'position', address: '0xdef1', defiMarked: true },
      ],
      map: {
        native: positive,
        held: positive,
        none: { ...positive, balanceParsed: '0' },
        position: positive,
      },
    },
    {
      networkId: 'sol--101',
      accountId: 'b',
      tokens: [{ ...token, $key: 'sol', address: 'CaseSensitiveMint' }],
      map: { sol: positive },
    },
  ]);
  await waitFor(() =>
    expect(mockGetPairs).toHaveBeenLastCalledWith({
      ...initial,
      supplyTokenIds: [
        'evm--1:',
        'evm--1:0xbeef',
        'sol--101:CaseSensitiveMint',
      ],
    }),
  );
});

it('keeps availableNetworkIds and networkPairCounts stable while switching network filters (OK-70091)', async () => {
  const pendingNetwork = Promise.withResolvers<IEarnLoanPairs>();
  const pendingAll = Promise.withResolvers<IEarnLoanPairs>();
  mockGetPairs
    .mockResolvedValueOnce(response(['all-1']))
    .mockReturnValueOnce(pendingNetwork.promise)
    .mockReturnValueOnce(pendingAll.promise);

  const { result } = renderHook(() =>
    useEarnLoanDirectory({ walletNetworkGroups: [] }),
  );
  await waitFor(() =>
    expect(result.current.availableNetworkIds).toEqual(['evm--1', 'sol--101']),
  );
  const initialIdsRef = result.current.availableNetworkIds;

  act(() => result.current.selectNetworks(['evm--1']));
  expect(result.current.isLoading).toBe(true);
  expect(result.current.availableNetworkIds).toEqual(['evm--1', 'sol--101']);
  expect(result.current.availableNetworkIds).toBe(initialIdsRef);
  expect(result.current.networkPairCounts).toEqual({
    'evm--1': 51,
    'sol--101': 3,
  });

  await act(async () => {
    pendingNetwork.resolve(response(['eth-1']));
  });
  expect(result.current.availableNetworkIds).toBe(initialIdsRef);

  act(() => result.current.selectNetworks([]));
  expect(result.current.isLoading).toBe(true);
  expect(result.current.availableNetworkIds).toBe(initialIdsRef);

  await act(async () => {
    pendingAll.resolve(response(['all-2']));
  });
  expect(result.current.availableNetworkIds).toBe(initialIdsRef);
});
