/** @jest-environment jsdom */

import * as React from 'react';
import type { ReactNode } from 'react';

import { act, render, renderHook, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { parseBorrowReservesPayload } from '@onekeyhq/shared/src/utils/borrowMarketsResponse';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { createDesktopBorrowMarketsStore } from './desktopBorrowMarketsStore';
import {
  getHomeNetWorthAccountKey,
  publishHomeNetWorth,
  useHomeNetWorthFigures,
} from './earnNetWorthStore';
import { useEarnBorrowMarketList } from './useEarnBorrowMarketList';
import {
  useEarnDesktopAccountMarkets,
  useEarnDesktopMarkets,
  useRememberedAccountMarket,
} from './useEarnDesktopHomeData';

let mockSelectedAddress = 0;
let mockBackgroundSelectedAddress = 0;
let mockAccountReady = true;
let mockSelectorReady = false;
let mockOmitSelection = false;
let mockDbAccountImpl: string | undefined;
let mockIndexedAccountId: string | undefined;
let mockAccountId = '';
let nextAccountId = 0;
let mockMarketList: IBorrowMarketItem[] = [];
let mockIsFocused = true;
const mockGetBorrowReserves = jest.fn<
  Promise<ReturnType<typeof loan>>,
  [unknown]
>();
const mockGetEarnAccount = jest.fn<
  Promise<{
    accountId: string;
    accountAddress: string;
    account: ReturnType<typeof externalAccount>;
  } | null>,
  [unknown]
>();
const mockGetDBAccount = jest.fn<
  Promise<ReturnType<typeof externalAccount>>,
  [unknown]
>();
const mockGetBorrowHealthFactor = jest.fn<Promise<undefined>, [unknown]>();
const mockGetStrictMarkets = jest.fn<Promise<IBorrowMarketItem[]>, []>();
const mockGetAllAccounts = jest.fn<
  Promise<{ accounts: { id: string }[] }>,
  [unknown]
>();
const mockGetDerivedAccountId = jest.fn<Promise<string>, [unknown]>();
const mockGetDeriveType = jest.fn<Promise<'default'>, [unknown]>();

jest.mock('@onekeyhq/components', () => {
  const deferredModule = jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: deferredModule.useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => mockIsFocused,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getDBAccount: (args: unknown) => mockGetDBAccount(args),
      getAllAccounts: (args: unknown) => mockGetAllAccounts(args),
      getDbAccountIdFromIndexedAccountId: (args: unknown) =>
        mockGetDerivedAccountId(args),
    },
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: (args: unknown) => mockGetDeriveType(args),
    },
    serviceStaking: {
      getEarnAccount: (args: unknown) => mockGetEarnAccount(args),
      getBorrowReserves: (args: unknown) => mockGetBorrowReserves(args),
      getBorrowHealthFactor: (args: unknown) => mockGetBorrowHealthFactor(args),
      getBorrowMarketsStrict: () => mockGetStrictMarkets(),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useSelectedAccount: () => ({
    selectedAccount: {
      othersWalletAccountId: mockAccountId,
      indexedAccountId: mockIndexedAccountId,
    },
  }),
  useActiveAccount: () => ({
    activeAccount: {
      ready: mockSelectorReady,
      account: mockAccountReady
        ? externalAccount(mockSelectedAddress)
        : undefined,
      dbAccount: mockDbAccountImpl
        ? { ...externalAccount(mockSelectedAddress), impl: mockDbAccountImpl }
        : undefined,
    },
  }),
}));
jest.mock('../../../Borrow/hooks/useBorrowMarkets', () => ({
  useBorrowMarkets: () => ({
    markets: mockMarketList,
    isLoading: false,
    refetchMarkets: async () => undefined,
  }),
}));
jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
}));

const market = {
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress: '0xmarket',
  name: 'Aave',
  logoURI: '',
  network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
} as IBorrowMarketItem;
const markets = [market];

function externalAccount(selected: number) {
  const address = selected === 0 ? '0xaaa' : '0xbbb';
  return {
    id: mockAccountId,
    address,
    addressDetail: { normalizedAddress: address },
    connectedAddresses: { evm: '0xaaa,0xbbb' },
    ...(mockOmitSelection ? {} : { selectedAddress: { evm: selected } }),
  };
}

function loan(amount?: string, extraDebts: unknown[] = []) {
  const zero = { title: { text: '0' } };
  const assets = amount
    ? [
        {
          reserveAddress: '0xusdc',
          token: { symbol: 'USDC' },
          borrowedAmount: {
            amount,
            fiatValue: amount,
            title: { text: amount },
          },
        },
      ]
    : [];
  return parseBorrowReservesPayload({
    overview: { netWorth: zero.title, netApy: zero.title },
    supplied: { suppliedBalance: zero, suppliedApy: zero, assets: [] },
    borrowed: {
      borrowedBalance: zero,
      borrowedApy: zero,
      assets: [...assets, ...extraDebts],
    },
    supply: { assets: [] },
    borrow: { assets: [] },
  });
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mockMarketList = [];
  mockIsFocused = true;
  mockSelectedAddress = 0;
  mockBackgroundSelectedAddress = 0;
  mockAccountReady = true;
  mockSelectorReady = false;
  mockOmitSelection = false;
  mockDbAccountImpl = undefined;
  mockIndexedAccountId = undefined;
  nextAccountId += 1;
  mockAccountId = `external--wc--session-${nextAccountId}--0`;
  mockGetBorrowReserves.mockReset();
  mockGetStrictMarkets.mockReset();
  mockGetEarnAccount.mockReset().mockImplementation(async () => ({
    accountId: mockAccountId,
    accountAddress: mockBackgroundSelectedAddress === 0 ? '0xaaa' : '0xbbb',
    account: externalAccount(mockBackgroundSelectedAddress),
  }));
  mockGetDBAccount
    .mockReset()
    .mockImplementation(async () =>
      externalAccount(mockBackgroundSelectedAddress),
    );
  mockGetBorrowHealthFactor.mockReset().mockResolvedValue(undefined);
  mockGetAllAccounts.mockReset().mockResolvedValue({ accounts: [] });
  mockGetDerivedAccountId.mockReset().mockResolvedValue('hd-1--evm-account');
  mockGetDeriveType.mockReset().mockResolvedValue('default');
});

// Off native unless a test pins native itself; put back after each test
let initialIsNative: boolean | undefined;
beforeEach(() => {
  initialIsNative = platformEnv.isNative;
  platformEnv.isNative = false;
});
afterEach(() => {
  platformEnv.isNative = initialIsNative;
});

it('does not cache an obsolete request when a changed market list is focus-gated', async () => {
  const oldRequest = deferred<ReturnType<typeof loan>>();
  const otherMarket = { ...market, marketAddress: '0xother' };
  mockMarketList = [market];
  mockGetBorrowReserves
    .mockReturnValueOnce(oldRequest.promise)
    .mockResolvedValueOnce(loan('2'))
    .mockRejectedValueOnce(new Error('offline'));

  const view = renderHook(() => useEarnDesktopMarkets({ isActive: false }));
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  mockIsFocused = false;
  mockMarketList = [otherMarket];
  view.rerender();
  await act(async () => oldRequest.resolve(loan('1')));
  expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1);

  mockIsFocused = true;
  view.rerender();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(view.result.current.markets).toHaveLength(1));
  mockMarketList = [market];
  view.rerender();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3));
  await waitFor(() =>
    expect(view.result.current.markets[0]?.market.marketAddress).toBe(
      '0xmarket',
    ),
  );
  expect(view.result.current.markets[0]?.reserves).toBeUndefined();
});

it('reads a changed market list even when its old delimiter-joined key collides', async () => {
  const one = { ...market, provider: 'a', marketAddress: 'x|b:evm--2:y' };
  const first = { ...market, provider: 'a', marketAddress: 'x' };
  const second = {
    ...market,
    provider: 'b',
    networkId: 'evm--2',
    marketAddress: 'y',
    network: { ...market.network, networkId: 'evm--2' },
  };
  mockMarketList = [one];
  mockGetBorrowReserves.mockResolvedValue(loan('1'));
  const view = renderHook(() => useEarnDesktopMarkets({ isActive: false }));
  await waitFor(() => expect(view.result.current.markets).toHaveLength(1));
  expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1);
  mockMarketList = [first, second];
  view.rerender();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(view.result.current.markets).toHaveLength(2));
});

it('does not let an obsolete public reserves request replace the last accepted value', async () => {
  const oldRequest = deferred<ReturnType<typeof loan>>();
  const otherMarket = { ...market, marketAddress: '0xother' };
  mockMarketList = [market];
  mockGetBorrowReserves
    .mockReturnValueOnce(oldRequest.promise)
    .mockResolvedValueOnce(loan('2'))
    .mockResolvedValueOnce(loan('3'))
    .mockRejectedValueOnce(new Error('offline'));

  const view = renderHook(() => useEarnDesktopMarkets({ isActive: false }));
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  mockMarketList = [market, otherMarket];
  view.rerender();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3));
  await waitFor(() =>
    expect(view.result.current.markets[0]?.reserves).toEqual(loan('2')),
  );

  await act(async () => oldRequest.resolve(loan('1')));
  mockMarketList = [market];
  view.rerender();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(4));
  await waitFor(() => expect(view.result.current.markets).toHaveLength(1));
  await waitFor(() =>
    expect(view.result.current.markets[0]?.reserves).toEqual(loan('2')),
  );
});

it.each([undefined, '5'])(
  'withholds the account snapshot when parsing drops a debt, keeping any valid debt (%s) until retry',
  async (retained) => {
    const debt = {
      reserveAddress: '0xdai',
      token: {},
      borrowedAmount: { amount: '40', fiatValue: '40', title: { text: '40' } },
    };
    const retry = deferred<ReturnType<typeof loan>>();
    mockGetBorrowReserves
      .mockResolvedValueOnce(loan(retained, [debt]))
      .mockReturnValueOnce(retry.promise);
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.hasSettled).toBe(true));
    expect(view.result.current.hasPositionSnapshot).toBe(false);
    expect(view.result.current.hasError).toBe(true);
    expect(
      view.result.current.entries[0].reserves?.borrowed.assets,
    ).toHaveLength(retained ? 1 : 0);

    act(() => {
      void view.result.current.refresh();
    });
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
    expect(view.result.current.hasError).toBe(true);
    await act(async () => {
      retry.resolve(loan(retained, [{ ...debt, token: { symbol: 'DAI' } }]));
    });
    expect(view.result.current.hasPositionSnapshot).toBe(true);
    expect(view.result.current.hasError).toBe(false);
    expect(view.result.current.loans[0].reserves?.borrowed.assets).toHaveLength(
      retained ? 2 : 1,
    );
  },
);

it("reads each of Morpho's markets held as a loan of its own, with the Health Factor its entry carries", async () => {
  const morpho = {
    ...market,
    provider: 'morpho-market',
    marketAddress: '0xmorpho',
    name: 'Morpho Market',
  } as IBorrowMarketItem;
  const pair = (symbol: string, health: string) => ({
    marketAddress: `0x${symbol}`,
    marketName: `${symbol} / USDC · 86%`,
    collateral: { reserveAddress: `0x${symbol}`, symbol },
    loan: { reserveAddress: '0xusdc', symbol: 'USDC' },
    healthFactorDetail: { text: { text: health } },
  });
  const debt = (marketAddress: string) => ({
    marketAddress,
    reserveAddress: '0xusdc',
    token: { symbol: 'USDC' },
    borrowedAmount: { amount: '5', fiatValue: '5', title: { text: '5' } },
  });
  mockGetBorrowReserves.mockResolvedValue(
    parseBorrowReservesPayload({
      ...loan(undefined, [debt('0xcbbtc'), debt('0xweth')]),
      pairs: [pair('cbbtc', '1.45'), pair('weth', '3.44')],
    }),
  );
  const morphoMarkets = [morpho];
  const view = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets: morphoMarkets,
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() =>
    expect(view.result.current.hasPositionSnapshot).toBe(true),
  );
  expect(view.result.current.hasError).toBe(false);
  expect(
    view.result.current.loans.map((item) => [
      item.market.marketAddress,
      item.market.name,
      item.healthFactor?.healthFactor.text.text,
      item.reserves?.borrowed.assets.length,
    ]),
  ).toEqual([
    ['0xcbbtc', 'cbbtc / USDC · 86%', '1.45', 1],
    ['0xweth', 'weth / USDC · 86%', '3.44', 1],
  ]);
  expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1);
  expect(mockGetBorrowHealthFactor).not.toHaveBeenCalled();
});

it('keeps the last desktop loan visible but reports a failed refresh until it recovers', async () => {
  mockGetBorrowReserves
    .mockResolvedValueOnce(loan('1'))
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('still offline'))
    .mockResolvedValueOnce(loan('2'));
  const view = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets,
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  expect(view.result.current.loans).toHaveLength(1);

  await act(async () => view.result.current.refresh());
  expect(view.result.current.loans).toHaveLength(1);
  expect(view.result.current.isLoaded).toBe(false);
  expect(view.result.current.hasError).toBe(true);
  expect(
    view.result.current.loans[0]?.reserves?.borrowed.assets[0]?.borrowedAmount
      .amount,
  ).toBe('1');

  await act(async () => view.result.current.refresh());
  expect(view.result.current.loans).toHaveLength(1);
  expect(view.result.current.isLoaded).toBe(false);
  expect(view.result.current.hasError).toBe(true);

  await act(async () => view.result.current.refresh());
  expect(view.result.current.loans).toHaveLength(1);
  expect(view.result.current.isLoaded).toBe(true);
  expect(view.result.current.hasError).toBe(false);
  expect(
    view.result.current.loans[0]?.reserves?.borrowed.assets[0]?.borrowedAmount
      .amount,
  ).toBe('2');
  view.unmount();
});

it('keeps a failed desktop cache incomplete on remount until a new read succeeds', async () => {
  const pending = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockResolvedValueOnce(loan('1'))
    .mockRejectedValueOnce(new Error('offline'))
    .mockReturnValueOnce(pending.promise);
  const renderMarket = () =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
  const first = renderMarket();
  await waitFor(() => expect(first.result.current.isLoaded).toBe(true));
  await act(async () => first.result.current.refresh());
  expect(first.result.current.hasError).toBe(true);
  first.unmount();

  const reopened = renderMarket();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3));
  expect(reopened.result.current.loans).toHaveLength(1);
  expect(reopened.result.current.isLoaded).toBe(false);
  await act(async () => {
    pending.resolve(loan('2'));
    await pending.promise;
  });
  await waitFor(() => expect(reopened.result.current.isLoaded).toBe(true));
  expect(reopened.result.current.hasError).toBe(false);
  reopened.unmount();
});

it('keeps the desktop rows while only the latest explicit refresh can restore Supply', async () => {
  const desktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    const first = deferred<ReturnType<typeof loan>>();
    const latest = deferred<ReturnType<typeof loan>>();
    mockGetBorrowReserves
      .mockResolvedValueOnce(loan('1'))
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(latest.promise);
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        sharedCurrency: 'usd',
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    const { entries, refresh } = view.result.current;
    act(() => {
      void refresh();
    });
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
    expect(view.result.current.entries).toBe(entries);
    expect(view.result.current.hasSettled).toBe(true);
    expect(view.result.current.isRefreshPending).toBe(true);

    act(() => {
      void refresh();
    });
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3));
    await act(async () => first.resolve(loan('2')));
    expect(view.result.current.isRefreshPending).toBe(true);
    expect(view.result.current.entries).toBe(entries);
    await act(async () => latest.resolve(loan('1')));
    expect(view.result.current.isRefreshPending).toBe(false);
    expect(view.result.current.entries).toBe(entries);
  } finally {
    platformEnv.isDesktop = desktop;
  }
});

it('does not replace remembered desktop positions while the market list is not ready', async () => {
  mockGetBorrowReserves.mockResolvedValue(loan('1'));
  const loaded = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets,
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(loaded.result.current.loans).toHaveLength(1));

  const waiting = renderHook(
    ({ ready }) =>
      useEarnDesktopAccountMarkets({
        markets: [],
        isListReady: ready,
        isActive: false,
      }),
    { initialProps: { ready: false } },
  );
  await waitFor(() => expect(waiting.result.current.entries).toHaveLength(0));
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  expect(
    reader.result.current?.reserves?.borrowed.assets[0]?.borrowedAmount.amount,
  ).toBe('1');
  waiting.rerender({ ready: true });
  await waitFor(() => expect(waiting.result.current.isLoaded).toBe(true));
  reader.rerender();
  expect(reader.result.current).toBeUndefined();
  reader.unmount();
  waiting.unmount();
  loaded.unmount();
});

it('does not publish a desktop request after its market list becomes unready', async () => {
  const pending = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockResolvedValueOnce(loan('1'))
    .mockReturnValue(pending.promise);
  const loaded = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets,
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(loaded.result.current.loans).toHaveLength(1));
  const changing = renderHook(
    ({ ready }) =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: ready,
        isActive: false,
      }),
    { initialProps: { ready: true } },
  );
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
  changing.rerender({ ready: false });
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3));
  await act(async () => {
    pending.resolve(loan('2'));
    await pending.promise;
  });
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  expect(
    reader.result.current?.reserves?.borrowed.assets[0]?.borrowedAmount.amount,
  ).toBe('1');
  reader.unmount();
  changing.unmount();
  loaded.unmount();
});

it('waits for a new desktop account read when the same market list becomes ready again', async () => {
  const unreadyRead = deferred<ReturnType<typeof loan>>();
  const readyRead = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockResolvedValueOnce(loan('1'))
    .mockReturnValueOnce(unreadyRead.promise)
    .mockReturnValueOnce(readyRead.promise);
  const view = renderHook(
    ({ ready }) =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: ready,
        isActive: false,
      }),
    { initialProps: { ready: true } },
  );
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  view.rerender({ ready: false });
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
  expect(view.result.current.isLoaded).toBe(false);
  view.rerender({ ready: true });
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3));
  expect(view.result.current.loans).toHaveLength(1);
  expect(view.result.current.hasSettled).toBe(false);
  expect(view.result.current.isLoaded).toBe(false);
  await act(async () => {
    readyRead.resolve(loan('2'));
    await readyRead.promise;
  });
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  expect(
    view.result.current.loans[0]?.reserves?.borrowed.assets[0]?.borrowedAmount
      .amount,
  ).toBe('2');
  await act(async () => {
    unreadyRead.resolve(loan('3'));
    await unreadyRead.promise;
  });
  expect(
    view.result.current.loans[0]?.reserves?.borrowed.assets[0]?.borrowedAmount
      .amount,
  ).toBe('2');
  view.unmount();
});

it.each([
  ['0', 0],
  ['1', 1],
] as const)(
  'keeps the position snapshot for balance %s while revalidating the same markets',
  async (balance, loanCount) => {
    const next = deferred<ReturnType<typeof loan>>();
    mockGetBorrowReserves
      .mockResolvedValueOnce(loan(balance))
      .mockReturnValueOnce(next.promise);
    const view = renderHook(
      ({ generation }) =>
        useEarnDesktopAccountMarkets({
          markets,
          isListReady: true,
          isActive: false,
          listGeneration: generation,
        }),
      { initialProps: { generation: 1 } },
    );
    expect(view.result.current.hasPositionSnapshot).toBe(false);
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    view.rerender({ generation: 2 });
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
    expect(view.result.current.loans).toHaveLength(loanCount);
    expect(view.result.current.isLoaded).toBe(false);
    expect(view.result.current.hasPositionSnapshot).toBe(true);
    await act(async () => {
      next.resolve(loan('2'));
      await next.promise;
    });
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(
      view.result.current.loans[0]?.reserves?.borrowed.assets[0]?.borrowedAmount
        .amount,
    ).toBe('2');
    view.unmount();
  },
);

it('does not publish an older account read after the list generation changes', async () => {
  const older = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce(loan('2'));
  const view = renderHook(
    ({ generation }) =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
        listGeneration: generation,
      }),
    { initialProps: { generation: 1 } },
  );
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  view.rerender({ generation: 2 });
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  await act(async () => {
    older.resolve(loan('1'));
    await older.promise;
  });
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  expect(
    view.result.current.loans[0]?.reserves?.borrowed.assets[0]?.borrowedAmount
      .amount,
  ).toBe('2');
  expect(
    reader.result.current?.reserves?.borrowed.assets[0]?.borrowedAmount.amount,
  ).toBe('2');
  reader.unmount();
  view.unmount();
});

it('does not publish an account read after the source generation changes before React updates', async () => {
  const pending = deferred<ReturnType<typeof loan>>();
  let generationCurrent = true;
  mockGetBorrowReserves.mockReturnValueOnce(pending.promise);
  const view = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets,
      isListReady: true,
      isActive: true,
      listGeneration: 1,
      isListGenerationCurrent: () => generationCurrent,
    }),
  );
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  generationCurrent = false;
  await act(async () => {
    pending.resolve(loan('1'));
    await pending.promise;
  });
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  expect(reader.result.current).toBeUndefined();
  expect(view.result.current.loans).toHaveLength(0);
  reader.unmount();
  view.unmount();
});

it('reads account reserves once on refocus when the delayed market refresh returns the same list', async () => {
  jest.useFakeTimers();
  const refreshedMarkets = deferred<IBorrowMarketItem[]>();
  const available = [
    market,
    { ...market, marketAddress: '0xother' },
    { ...market, marketAddress: '0xthird' },
  ];
  mockGetStrictMarkets
    .mockResolvedValueOnce(available)
    .mockReturnValueOnce(refreshedMarkets.promise);
  mockGetBorrowReserves.mockResolvedValue(loan('1'));
  const store = createDesktopBorrowMarketsStore(mockGetStrictMarkets, 180_000, {
    getCurrent: () => true,
    subscribe: () => () => undefined,
  });
  const isGenerationCurrent = (generation: number | undefined) => {
    const snapshot = store.getSnapshot();
    return snapshot.generation === generation && !snapshot.lastAttemptFailed;
  };
  const view = renderHook(
    ({ isActive }) => {
      const list = React.useSyncExternalStore(
        store.subscribe,
        store.getSnapshot,
      );
      React.useEffect(() => {
        if (isActive) return store.activate();
        return undefined;
      }, [isActive]);
      const account = useEarnDesktopAccountMarkets({
        markets: list.markets,
        isListReady: list.generation > 0 && !list.lastAttemptFailed,
        listGeneration: list.generation,
        isListGenerationCurrent: isGenerationCurrent,
        isActive,
      });
      return { list, account };
    },
    { initialProps: { isActive: true } },
  );
  try {
    await waitFor(() =>
      expect(view.result.current.account.isLoaded).toBe(true),
    );
    expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3);
    const generation = view.result.current.list.generation;

    mockIsFocused = false;
    view.rerender({ isActive: false });
    await act(() => jest.advanceTimersByTimeAsync(181_000));
    expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3);

    mockIsFocused = true;
    view.rerender({ isActive: true });
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(6));
    expect(mockGetStrictMarkets).toHaveBeenCalledTimes(2);

    await act(async () => {
      refreshedMarkets.resolve(available.map((item) => ({ ...item })));
      await refreshedMarkets.promise;
    });
    await act(() => jest.advanceTimersByTimeAsync(1));
    expect(view.result.current.list.generation).toBe(generation);
    expect(view.result.current.account.isLoaded).toBe(true);
    expect(mockGetBorrowReserves).toHaveBeenCalledTimes(6);

    await act(() => jest.advanceTimersByTimeAsync(60_000));
    expect(mockGetBorrowReserves).toHaveBeenCalledTimes(9);
    expect(mockGetStrictMarkets).toHaveBeenCalledTimes(2);

    mockIsFocused = false;
    view.rerender({ isActive: false });
    await act(() => view.result.current.account.refresh());
    expect(mockGetBorrowReserves).toHaveBeenCalledTimes(12);
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('revalidates an account when the strict desktop list recovers and then changes generation', async () => {
  const secondRead = deferred<ReturnType<typeof loan>>();
  mockGetStrictMarkets
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(markets)
    .mockResolvedValueOnce(markets);
  mockGetBorrowReserves
    .mockResolvedValueOnce(loan('1'))
    .mockReturnValueOnce(secondRead.promise);
  const view = renderHook(() => {
    const list = useEarnBorrowMarketList({ isActive: true });
    const account = useEarnDesktopAccountMarkets({
      markets: list.markets,
      isListReady: list.isReady,
      listGeneration: list.generation,
      isActive: true,
    });
    return { list, account };
  });
  await waitFor(() => expect(view.result.current.list.hasError).toBe(true));
  expect(view.result.current.account.isLoaded).toBe(false);
  await act(async () => view.result.current.list.retry());
  await waitFor(() => expect(view.result.current.account.isLoaded).toBe(true));
  expect(view.result.current.account.loans).toHaveLength(1);
  await act(async () => view.result.current.list.retry());
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
  expect(view.result.current.list.generation).toBe(2);
  expect(view.result.current.account.isLoaded).toBe(false);
  expect(view.result.current.account.loans).toHaveLength(1);
  await act(async () => {
    secondRead.resolve(loan('2'));
    await secondRead.promise;
  });
  await waitFor(() => expect(view.result.current.account.isLoaded).toBe(true));
  expect(
    view.result.current.account.loans[0]?.reserves?.borrowed.assets[0]
      ?.borrowedAmount.amount,
  ).toBe('2');
  view.unmount();
});

it('keeps the newer desktop account result when another view completes an older request', async () => {
  const older = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce(loan('2'));
  const mount = () =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
  const first = mount();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  const second = mount();
  await waitFor(() => expect(second.result.current.isLoaded).toBe(true));
  await act(async () => {
    older.resolve(loan('1'));
    await older.promise;
  });
  await waitFor(() => expect(first.result.current.isLoaded).toBe(true));
  expect(
    first.result.current.loans[0]?.reserves?.borrowed.assets[0]?.borrowedAmount
      .amount,
  ).toBe('2');
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  expect(
    reader.result.current?.reserves?.borrowed.assets[0]?.borrowedAmount.amount,
  ).toBe('2');
  reader.unmount();
  second.unmount();
  first.unmount();
});

it('shows a shared market result while this view is still awaiting its own request', async () => {
  const pending = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(loan('2'));
  const mount = () =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
  const first = mount();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  const second = mount();
  await waitFor(() => expect(second.result.current.isLoaded).toBe(true));
  await waitFor(() => expect(first.result.current.loans).toHaveLength(1));
  expect(
    first.result.current.loans[0]?.reserves?.borrowed.assets[0]?.borrowedAmount
      .amount,
  ).toBe('2');
  expect(first.result.current.hasSettled).toBe(false);
  await act(async () => {
    pending.resolve(loan('1'));
    await pending.promise;
  });
  first.unmount();
  second.unmount();
});

it('keeps other desktop markets when a view reads only one market', async () => {
  const otherMarket = { ...market, marketAddress: '0xother' };
  mockGetBorrowReserves.mockResolvedValue(loan('1'));
  const first = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets: [market, otherMarket],
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(first.result.current.isLoaded).toBe(true));
  const second = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets: [market],
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(second.result.current.isLoaded).toBe(true));
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xother'),
  );
  expect(
    reader.result.current?.reserves?.borrowed.assets[0]?.borrowedAmount.amount,
  ).toBe('1');
  reader.unmount();
  second.unmount();
  first.unmount();
});

it('retains an older successful result as unavailable when a newer request fails', async () => {
  const older = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockReturnValueOnce(older.promise)
    .mockRejectedValueOnce(new Error('offline'));
  const mount = () =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
  const first = mount();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  const second = mount();
  await waitFor(() => expect(second.result.current.hasError).toBe(true));
  await act(async () => {
    older.resolve(loan('1'));
    await older.promise;
  });
  await waitFor(() => expect(first.result.current.hasError).toBe(true));
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  expect(reader.result.current?.accountDataUnavailable).toBe(true);
  expect(
    reader.result.current?.reserves?.borrowed.assets[0]?.borrowedAmount.amount,
  ).toBe('1');
  reader.unmount();
  second.unmount();
  first.unmount();
});

it('rejects every market in a batch if the external selection changes before publication', async () => {
  const pending = deferred<ReturnType<typeof loan>>();
  const otherMarket = { ...market, marketAddress: '0xother' };
  mockGetBorrowReserves
    .mockResolvedValueOnce(loan('1'))
    .mockReturnValueOnce(pending.promise);
  const view = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets: [market, otherMarket],
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(mockGetDBAccount).toHaveBeenCalledTimes(1));
  mockBackgroundSelectedAddress = 1;
  await act(async () => {
    pending.resolve(loan('2'));
    await pending.promise;
  });
  await waitFor(() => expect(view.result.current.hasError).toBe(true));
  expect(view.result.current.hasPositionSnapshot).toBe(false);
  expect(view.result.current.entries).toHaveLength(2);
  expect(
    view.result.current.entries.every(
      (entry) => entry.accountIdentityUnverified && !entry.reserves,
    ),
  ).toBe(true);
  view.unmount();
});

it('revokes the whole batch when a market sees a mismatch and the final check fails', async () => {
  const pending = deferred<ReturnType<typeof loan>>();
  const otherMarket = { ...market, marketAddress: '0xother' };
  mockGetBorrowReserves
    .mockResolvedValueOnce(loan('1'))
    .mockReturnValueOnce(pending.promise);
  mockGetDBAccount
    .mockResolvedValueOnce(externalAccount(0))
    .mockResolvedValueOnce(externalAccount(1))
    .mockRejectedValueOnce(new Error('offline'));
  const view = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets: [market, otherMarket],
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(mockGetDBAccount).toHaveBeenCalledTimes(1));
  await act(async () => {
    pending.resolve(loan('2'));
    await pending.promise;
  });
  await waitFor(() => expect(view.result.current.hasError).toBe(true));
  expect(view.result.current.entries).toHaveLength(2);
  expect(
    view.result.current.entries.every(
      (entry) => entry.accountIdentityUnverified && !entry.reserves,
    ),
  ).toBe(true);
  view.unmount();
});

it('revokes newer cached results when an older request detects an account change', async () => {
  const older = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce(loan('2'));
  const mount = () =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
  const first = mount();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  const second = mount();
  await waitFor(() => expect(second.result.current.isLoaded).toBe(true));
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  mockBackgroundSelectedAddress = 1;
  await act(async () => {
    older.resolve(loan('1'));
    await older.promise;
  });
  await waitFor(() => expect(first.result.current.hasError).toBe(true));
  await waitFor(() => expect(second.result.current.hasError).toBe(true));
  expect(reader.result.current?.accountIdentityUnverified).toBe(true);
  expect(reader.result.current?.reserves).toBeUndefined();
  reader.unmount();
  second.unmount();
  first.unmount();
});

it('revokes a superseding refresh when the older request detects an account change', async () => {
  const older = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce(loan('2'));
  const view = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets,
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  await act(async () => view.result.current.refresh());
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  mockBackgroundSelectedAddress = 1;
  await act(async () => {
    older.resolve(loan('1'));
    await older.promise;
  });
  await waitFor(() => expect(view.result.current.hasError).toBe(true));
  expect(reader.result.current?.accountIdentityUnverified).toBe(true);
  expect(reader.result.current?.reserves).toBeUndefined();
  reader.unmount();
  view.unmount();
});

it('revokes the shared account after the detecting view unmounts', async () => {
  const older = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce(loan('2'));
  const mount = () =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
  const first = mount();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  const second = mount();
  await waitFor(() => expect(second.result.current.isLoaded).toBe(true));
  first.unmount();
  mockBackgroundSelectedAddress = 1;
  await act(async () => {
    older.resolve(loan('1'));
    await older.promise;
  });
  await waitFor(() => expect(second.result.current.hasError).toBe(true));
  expect(second.result.current.entries[0]?.accountIdentityUnverified).toBe(
    true,
  );
  expect(second.result.current.entries[0]?.reserves).toBeUndefined();
  second.unmount();
});

it('does not revive an identity mismatch discovered while no view is mounted', async () => {
  const older = deferred<ReturnType<typeof loan>>();
  const reopening = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockResolvedValueOnce(loan('2'))
    .mockReturnValueOnce(older.promise)
    .mockReturnValueOnce(reopening.promise);
  const mount = () =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
  const seed = mount();
  await waitFor(() => expect(seed.result.current.isLoaded).toBe(true));
  const detecting = mount();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
  seed.unmount();
  detecting.unmount();
  mockBackgroundSelectedAddress = 1;
  await act(async () => {
    older.resolve(loan('1'));
    await older.promise;
  });
  await waitFor(() => expect(mockGetDBAccount).toHaveBeenCalledTimes(4));
  mockGetEarnAccount.mockResolvedValueOnce({
    accountId: mockAccountId,
    accountAddress: '0xaaa',
    account: externalAccount(0),
  });
  const reopened = mount();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3));
  expect(reopened.result.current.loans).toHaveLength(0);
  expect(reopened.result.current.entries[0]?.accountIdentityUnverified).toBe(
    true,
  );
  reopened.unmount();
});

it('keeps individually verified markets if the final identity recheck is unavailable', async () => {
  const otherMarket = { ...market, marketAddress: '0xother' };
  mockGetBorrowReserves.mockResolvedValue(loan('1'));
  mockGetDBAccount
    .mockResolvedValueOnce(externalAccount(0))
    .mockResolvedValueOnce(externalAccount(0))
    .mockRejectedValueOnce(new Error('offline'));
  const view = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets: [market, otherMarket],
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  expect(view.result.current.loans).toHaveLength(2);
  view.unmount();
});

it('does not restore an in-flight result from before an account identity revocation', async () => {
  const older = deferred<ReturnType<typeof loan>>();
  const concurrent = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockReturnValueOnce(older.promise)
    .mockReturnValueOnce(concurrent.promise);
  const mount = () =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
  const first = mount();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  const second = mount();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
  mockBackgroundSelectedAddress = 1;
  await act(async () => {
    older.resolve(loan('1'));
    await older.promise;
  });
  await waitFor(() => expect(first.result.current.hasError).toBe(true));
  mockBackgroundSelectedAddress = 0;
  await act(async () => {
    concurrent.resolve(loan('2'));
    await concurrent.promise;
  });
  await waitFor(() => expect(second.result.current.hasError).toBe(true));
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  expect(reader.result.current?.accountIdentityUnverified).toBe(true);
  expect(reader.result.current?.reserves).toBeUndefined();
  mockGetBorrowReserves.mockResolvedValueOnce(loan('3'));
  await act(async () => second.result.current.refresh());
  await waitFor(() => expect(second.result.current.isLoaded).toBe(true));
  expect(
    reader.result.current?.reserves?.borrowed.assets[0]?.borrowedAmount.amount,
  ).toBe('3');
  reader.unmount();
  second.unmount();
  first.unmount();
});

it('updates already mounted views when another account read becomes unverified and recovers', async () => {
  mockGetBorrowReserves.mockResolvedValue(loan('1'));
  const mount = () =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
  const first = mount();
  await waitFor(() => expect(first.result.current.isLoaded).toBe(true));
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  expect(reader.result.current?.reserves).toBeDefined();
  mockGetEarnAccount.mockResolvedValueOnce(null);
  mockGetDBAccount.mockRejectedValueOnce(new Error('offline'));
  const second = mount();
  await waitFor(() => expect(second.result.current.hasError).toBe(true));
  await waitFor(() => expect(first.result.current.hasError).toBe(true));
  expect(reader.result.current?.accountIdentityUnverified).toBe(true);
  expect(reader.result.current?.reserves).toBeUndefined();
  await act(async () => second.result.current.refresh());
  await waitFor(() => expect(first.result.current.isLoaded).toBe(true));
  expect(reader.result.current?.reserves).toBeDefined();
  reader.unmount();
  second.unmount();
  first.unmount();
});

it('does not expose an older result after a newer account identity cannot be verified', async () => {
  const older = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves.mockReturnValueOnce(older.promise);
  mockGetEarnAccount
    .mockResolvedValueOnce({
      accountId: mockAccountId,
      accountAddress: '0xaaa',
      account: externalAccount(0),
    })
    .mockResolvedValueOnce(null);
  mockGetDBAccount.mockRejectedValueOnce(new Error('offline'));
  const mount = () =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
  const first = mount();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  const second = mount();
  await waitFor(() => expect(second.result.current.hasError).toBe(true));
  await act(async () => {
    older.resolve(loan('1'));
    await older.promise;
  });
  await waitFor(() => expect(first.result.current.hasError).toBe(true));
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  expect(reader.result.current?.accountIdentityUnverified).toBe(true);
  expect(reader.result.current?.reserves).toBeUndefined();
  reader.unmount();
  second.unmount();
  first.unmount();
});

it('does not revive an older result after an empty desktop market list', async () => {
  const older = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves.mockReturnValueOnce(older.promise);
  const first = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets,
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
  const empty = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets: [],
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(empty.result.current.isLoaded).toBe(true));
  await act(async () => {
    older.resolve(loan('1'));
    await older.promise;
  });
  await waitFor(() => expect(first.result.current.hasError).toBe(true));
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  expect(reader.result.current).toBeUndefined();
  reader.unmount();
  empty.unmount();
  first.unmount();
});

it('shows remembered desktop positions without declaring them current on remount', async () => {
  const pending = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockResolvedValueOnce(loan('1'))
    .mockReturnValueOnce(pending.promise);
  const mount = () =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
  const first = mount();
  await waitFor(() => expect(first.result.current.isLoaded).toBe(true));
  first.unmount();
  const reopened = mount();
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
  expect(reopened.result.current.loans).toHaveLength(1);
  expect(reopened.result.current.hasSettled).toBe(false);
  await act(async () => {
    pending.resolve(loan('2'));
    await pending.promise;
  });
  await waitFor(() => expect(reopened.result.current.isLoaded).toBe(true));
  reopened.unmount();
});

it('settles a desktop account read when there is no wallet', async () => {
  mockAccountId = '';
  mockAccountReady = false;
  const view = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets,
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  expect(view.result.current.loans).toHaveLength(0);
  expect(mockGetEarnAccount).not.toHaveBeenCalled();
  view.unmount();
});

it('keeps the native behavior for an unready market list', async () => {
  platformEnv.isNative = true;
  mockGetBorrowReserves.mockResolvedValue(loan('1'));
  const loaded = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets,
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(loaded.result.current.loans).toHaveLength(1));
  const waiting = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets: [],
      isListReady: false,
      isActive: false,
    }),
  );
  await waitFor(() => expect(waiting.result.current.entries).toHaveLength(0));
  const reader = renderHook(() =>
    useRememberedAccountMarket('aave:evm--1:0xmarket'),
  );
  expect(reader.result.current).toBeUndefined();
  reader.unmount();
  waiting.unmount();
  loaded.unmount();
});

it('does not revive an old desktop loan after the market account is confirmed absent', async () => {
  mockAccountId = '';
  mockAccountReady = false;
  mockIndexedAccountId = 'hd-1--0';
  mockGetEarnAccount
    .mockResolvedValueOnce({
      accountId: 'hd-1--evm-account',
      accountAddress: '0xaaa',
      account: externalAccount(0),
    })
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new Error('offline'));
  mockGetBorrowReserves.mockResolvedValue(loan('1'));
  const view = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets,
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(view.result.current.loans).toHaveLength(1));
  await act(async () => view.result.current.refresh());
  expect(view.result.current.isLoaded).toBe(true);
  expect(view.result.current.loans).toHaveLength(0);

  await act(async () => view.result.current.refresh());
  expect(view.result.current.hasError).toBe(true);
  expect(view.result.current.loans).toHaveLength(0);
  view.unmount();
});

it('marks only the failed desktop market incomplete while retaining both loans', async () => {
  const otherMarket = { ...market, marketAddress: '0xother' };
  let failFirstMarket = false;
  mockGetBorrowReserves.mockImplementation(async (params) => {
    const address =
      typeof params === 'object' && params && 'marketAddress' in params
        ? params.marketAddress
        : undefined;
    if (failFirstMarket && address === market.marketAddress) {
      return Promise.reject(new Error('offline'));
    }
    return loan(address === market.marketAddress ? '1' : '2');
  });
  const view = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets: [market, otherMarket],
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  failFirstMarket = true;
  await act(async () => view.result.current.refresh());
  expect(view.result.current.loans).toHaveLength(2);
  expect(view.result.current.entries[0]?.accountDataUnavailable).toBe(true);
  expect(
    view.result.current.entries[1]?.accountDataUnavailable,
  ).toBeUndefined();
  expect(view.result.current.hasError).toBe(true);
  expect(view.result.current.hasPositionSnapshot).toBe(false);
  view.unmount();
});

it('keeps the native cached-result behavior after a failed refresh', async () => {
  platformEnv.isNative = true;
  mockGetBorrowReserves
    .mockResolvedValueOnce(loan('1'))
    .mockRejectedValueOnce(new Error('offline'));
  const view = renderHook(() =>
    useEarnDesktopAccountMarkets({
      markets,
      isListReady: true,
      isActive: false,
    }),
  );
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  await act(async () => view.result.current.refresh());
  expect(view.result.current.loans).toHaveLength(1);
  expect(view.result.current.isLoaded).toBe(true);
  expect(view.result.current.hasError).toBe(false);
  view.unmount();
});

// The account hooks fork on isEarnDesktopDesignPlatform(), so these cases run
// on both the desktop design path (web) and the native path.
describe.each([
  { platform: 'web', isNative: false },
  { platform: 'native', isNative: true },
] as const)('account markets on $platform', ({ isNative }) => {
  let wasNative: boolean | undefined;
  beforeEach(() => {
    wasNative = platformEnv.isNative;
    platformEnv.isNative = isNative;
  });
  afterEach(() => {
    platformEnv.isNative = wasNative;
  });

  it('does not fetch or show a cached external account before its address selection is resolved', async () => {
    mockAccountReady = false;
    mockGetBorrowReserves.mockResolvedValue(loan('1'));
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await act(async () => Promise.resolve());
    expect(mockGetBorrowReserves).not.toHaveBeenCalled();
    expect(view.result.current.loans).toHaveLength(0);
    expect(view.result.current.isLoaded).toBe(false);

    mockSelectedAddress = 1;
    mockBackgroundSelectedAddress = 1;
    mockAccountReady = true;
    view.rerender();
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view.result.current.loans).toHaveLength(1));
  });

  it('reports an unresolved external identity as a failure after account loading finishes', async () => {
    mockAccountReady = false;
    mockSelectorReady = true;
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.hasError).toBe(true));
    expect(view.result.current.loans).toHaveLength(0);
    expect(mockGetBorrowReserves).not.toHaveBeenCalled();
  });

  it('does not reuse the previous selected address when a new read fails', async () => {
    mockGetBorrowReserves
      .mockResolvedValueOnce(loan('1'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(loan('2'));
    const view = renderHook(() => ({
      markets: useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
      remembered: useRememberedAccountMarket('aave:evm--1:0xmarket'),
    }));
    await waitFor(() =>
      expect(view.result.current.markets.loans).toHaveLength(1),
    );

    mockSelectedAddress = 1;
    mockBackgroundSelectedAddress = 1;
    view.rerender();
    expect(view.result.current.markets.loans).toHaveLength(0);
    expect(view.result.current.remembered?.reserves).toBeUndefined();
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(view.result.current.markets.hasSettled).toBe(true),
    );
    expect(view.result.current.markets.isLoaded).toBe(false);
    await waitFor(() =>
      expect(view.result.current.markets.hasError).toBe(true),
    );
    expect(view.result.current.markets.entries[0]?.accountDataUnavailable).toBe(
      true,
    );
    expect(view.result.current.markets.loans).toHaveLength(0);
    expect(view.result.current.remembered?.reserves).toBeUndefined();
    await act(async () => view.result.current.markets.refresh());
    await waitFor(() =>
      expect(view.result.current.markets.isLoaded).toBe(true),
    );
    expect(view.result.current.markets.hasError).toBe(false);
    expect(view.result.current.markets.loans).toHaveLength(1);
  });

  it('does not treat an unresolved account lookup as an empty position', async () => {
    mockGetEarnAccount.mockResolvedValueOnce(null);
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.hasSettled).toBe(true));
    expect(view.result.current.entries[0]?.accountDataUnavailable).toBe(true);
    expect(view.result.current.isLoaded).toBe(false);
    expect(view.result.current.loans).toHaveLength(0);
    expect(mockGetBorrowReserves).not.toHaveBeenCalled();
  });

  it('treats an absent wallet as an empty, complete account scope', async () => {
    mockAccountId = '';
    mockAccountReady = false;
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(view.result.current.loans).toHaveLength(0);
    expect(mockGetEarnAccount).not.toHaveBeenCalled();
  });

  it('treats a confirmed missing indexed network account as absent', async () => {
    mockAccountId = '';
    mockAccountReady = false;
    mockIndexedAccountId = 'hd-1--0';
    mockGetEarnAccount.mockResolvedValueOnce(null);
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(mockGetAllAccounts).toHaveBeenCalledWith({
      ids: ['hd-1--evm-account'],
    });
    expect(view.result.current.hasError).toBe(false);
  });

  it('reports a failed indexed account lookup instead of treating it as absent', async () => {
    mockAccountId = '';
    mockAccountReady = false;
    mockIndexedAccountId = 'hd-1--0';
    mockGetEarnAccount.mockResolvedValueOnce(null);
    mockGetAllAccounts.mockRejectedValueOnce(new Error('storage unavailable'));
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.hasError).toBe(true));
    expect(view.result.current.isLoaded).toBe(false);
  });

  it('treats a verified network-incompatible account as absent for that market', async () => {
    mockDbAccountImpl = 'sol';
    mockGetEarnAccount.mockResolvedValueOnce(null);
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(
      view.result.current.entries[0]?.accountDataUnavailable,
    ).toBeUndefined();
    expect(view.result.current.loans).toHaveLength(0);
  });

  it('does not publish a previous address response after an address switch', async () => {
    const old = deferred<ReturnType<typeof loan>>();
    mockGetBorrowReserves
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(loan('2'));
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
    mockSelectedAddress = 1;
    mockBackgroundSelectedAddress = 1;
    view.rerender();
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        view.result.current.loans[0]?.reserves?.borrowed.assets[0]
          ?.borrowedAmount?.amount,
      ).toBe('2'),
    );
    await act(async () => old.resolve(loan('1')));
    expect(
      view.result.current.loans[0]?.reserves?.borrowed.assets[0]?.borrowedAmount
        ?.amount,
    ).toBe('2');
  });

  it('does not expose the previous external address net worth after switching addresses', async () => {
    mockGetBorrowReserves.mockResolvedValue(loan('1'));
    const view = renderHook(() => {
      const data = useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      });
      const accountKey = getHomeNetWorthAccountKey({
        accountId: mockAccountId,
        accountMarketsScope: data.accountScope,
      });
      const figures = useHomeNetWorthFigures(accountKey, 'usd');
      return { data, accountKey, figures };
    });
    await waitFor(() => expect(view.result.current.data.isLoaded).toBe(true));
    act(() => {
      publishHomeNetWorth({
        accountKey: view.result.current.accountKey,
        currencyId: 'usd',
        value: '123',
      });
    });
    expect(view.result.current.figures?.value).toBe('123');
    mockSelectedAddress = 1;
    mockBackgroundSelectedAddress = 1;
    view.rerender();
    expect(view.result.current.figures).toBeUndefined();
    await waitFor(() => expect(view.result.current.data.isLoaded).toBe(true));
    expect(view.result.current.figures).toBeUndefined();
  });

  it('does not use the old cache when the background address changes before the account selector updates', async () => {
    mockGetBorrowReserves.mockResolvedValue(loan('1'));
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.loans).toHaveLength(1));
    expect(mockGetBorrowReserves).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: '0xaaa' }),
    );
    mockBackgroundSelectedAddress = 1;
    await act(async () => view.result.current.refresh());
    expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1);
    expect(view.result.current.loans).toHaveLength(0);
    expect(view.result.current.isLoaded).toBe(false);
    expect(view.result.current.entries[0]?.accountIdentityUnverified).toBe(
      true,
    );
  });

  it('does not fall back to old loans if the address changes while a refresh fails', async () => {
    const next = deferred<ReturnType<typeof loan>>();
    mockGetBorrowReserves
      .mockResolvedValueOnce(loan('1'))
      .mockReturnValueOnce(next.promise);
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.loans).toHaveLength(1));
    let refresh: Promise<void> | undefined;
    act(() => {
      refresh = view.result.current.refresh();
    });
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
    mockBackgroundSelectedAddress = 1;
    await act(async () => {
      next.reject(new Error('offline'));
      await refresh;
    });
    expect(view.result.current.loans).toHaveLength(0);
    expect(view.result.current.isLoaded).toBe(false);
    expect(view.result.current.entries[0]?.accountIdentityUnverified).toBe(
      true,
    );
  });

  it('keeps the identity unverified when its background account cannot be read', async () => {
    mockGetBorrowReserves.mockResolvedValue(loan('1'));
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.loans).toHaveLength(1));
    mockGetDBAccount.mockRejectedValueOnce(new Error('account read failed'));
    await act(async () => view.result.current.refresh());
    expect(view.result.current.loans).toHaveLength(0);
    expect(view.result.current.isLoaded).toBe(false);
    expect(view.result.current.entries[0]?.accountIdentityUnverified).toBe(
      true,
    );
  });

  it('preserves other market results if one account identity check fails', async () => {
    const otherMarket = { ...market, marketAddress: '0xother' };
    mockGetBorrowReserves.mockResolvedValue(loan('1'));
    mockGetDBAccount.mockRejectedValueOnce(new Error('account read failed'));
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets: [market, otherMarket],
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.entries).toHaveLength(2));
    expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2);
    expect(view.result.current.entries[0]?.accountIdentityUnverified).toBe(
      true,
    );
    expect(view.result.current.loans).toHaveLength(1);
    expect(view.result.current.loans[0]?.market.marketAddress).toBe('0xother');
    expect(view.result.current.isLoaded).toBe(false);
  });

  it('keeps known markets available without declaring totals complete while a new market loads', async () => {
    const otherMarket = { ...market, marketAddress: '0xother' };
    const pending = deferred<ReturnType<typeof loan>>();
    mockGetBorrowReserves
      .mockResolvedValueOnce(loan('1'))
      .mockResolvedValueOnce(loan('1'))
      .mockReturnValueOnce(pending.promise);
    const view = renderHook(
      ({ currentMarkets }) =>
        useEarnDesktopAccountMarkets({
          markets: currentMarkets,
          isListReady: true,
          isActive: false,
        }),
      { initialProps: { currentMarkets: markets } },
    );
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    view.rerender({ currentMarkets: [market, otherMarket] });
    expect(view.result.current.loans).toHaveLength(1);
    expect(view.result.current.isLoaded).toBe(false);
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3));
    await act(async () => pending.resolve(loan('2')));
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(view.result.current.loans).toHaveLength(2);
  });

  it('uses the default external address when the legacy selection field is missing', async () => {
    mockOmitSelection = true;
    mockGetBorrowReserves.mockResolvedValue(loan('1'));
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.loans).toHaveLength(1));
    expect(view.result.current.isLoaded).toBe(true);
    expect(mockGetBorrowReserves).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: '0xaaa' }),
    );
  });

  it('does not use external selection for an imported account and binds its market address', async () => {
    mockAccountId = 'imported--evm--account';
    mockGetBorrowReserves.mockResolvedValue(loan('1'));
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.loans).toHaveLength(1));
    expect(mockGetDBAccount).not.toHaveBeenCalled();
    expect(mockGetBorrowReserves).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: '0xaaa' }),
    );
  });

  it('binds a market request to the network account snapshot rather than a separately read address', async () => {
    mockGetEarnAccount.mockResolvedValueOnce({
      accountId: mockAccountId,
      accountAddress: '0xbbb',
      account: externalAccount(0),
    });
    mockGetBorrowReserves.mockResolvedValue(loan('1'));
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
      }),
    );
    await waitFor(() => expect(view.result.current.loans).toHaveLength(1));
    expect(mockGetBorrowReserves).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: '0xaaa' }),
    );
    expect(mockGetBorrowHealthFactor).toHaveBeenCalledWith(
      expect.objectContaining({ expectedAccountAddress: '0xaaa' }),
    );
  });
});

it('keeps the same indexed account net worth across network changes', () => {
  const evm = getHomeNetWorthAccountKey({
    accountId: 'hd-1--evm-account',
    indexedAccountId: 'hd-1--0',
    accountMarketsScope: 'evm-network-scope',
  });
  const sol = getHomeNetWorthAccountKey({
    accountId: 'hd-1--sol-account',
    indexedAccountId: 'hd-1--0',
    accountMarketsScope: 'sol-network-scope',
  });
  expect(evm).toBe('hd-1--0');
  expect(sol).toBe(evm);
});

// React 19 exposes Activity at runtime, ahead of the installed React types.
const AccountActivity = (
  React as typeof React & {
    Activity: React.ComponentType<{
      mode: 'visible' | 'hidden';
      children?: ReactNode;
    }>;
  }
).Activity;

it('refreshes the new account after retained effects reconnect and rejects a late old result', async () => {
  const stale = deferred<ReturnType<typeof loan>>();
  mockGetBorrowReserves
    .mockResolvedValueOnce(loan('1'))
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValue(loan('2'));
  const resultRef: {
    current?: ReturnType<typeof useEarnDesktopAccountMarkets>;
  } = {};
  function Probe() {
    resultRef.current = useEarnDesktopAccountMarkets({
      markets,
      isListReady: true,
      isActive: false,
    });
    return null;
  }
  const view = render(
    <AccountActivity mode="visible">
      <Probe />
    </AccountActivity>,
  );
  await waitFor(() => expect(resultRef.current?.isLoaded).toBe(true));
  act(() => {
    void resultRef.current?.refresh();
  });
  await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
  view.rerender(
    <AccountActivity mode="hidden">
      <Probe />
    </AccountActivity>,
  );
  mockSelectedAddress = 1;
  mockBackgroundSelectedAddress = 1;
  view.rerender(
    <AccountActivity mode="visible">
      <Probe />
    </AccountActivity>,
  );
  await waitFor(() =>
    expect(
      resultRef.current?.loans[0]?.reserves?.borrowed.assets[0]?.borrowedAmount
        .amount,
    ).toBe('2'),
  );
  await act(async () => {
    stale.resolve(loan('99'));
    await stale.promise;
  });
  expect(
    resultRef.current?.loans[0]?.reserves?.borrowed.assets[0]?.borrowedAmount
      .amount,
  ).toBe('2');
  view.unmount();
});

it('only reads health for the current Electron scope when two scopes await the same reserves', async () => {
  const desktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    const pending = deferred<ReturnType<typeof loan>>();
    mockGetBorrowReserves.mockReturnValue(pending.promise);
    const view = renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: true,
        sharedCurrency: 'usd',
      }),
    );
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1));
    // The selector resolves the DB account after selecting the network account.
    mockDbAccountImpl = 'evm';
    view.rerender();
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
    expect(mockGetBorrowReserves.mock.calls[0]).toEqual(
      mockGetBorrowReserves.mock.calls[1],
    );
    await act(async () => {
      pending.resolve(loan('3'));
      await pending.promise;
    });
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(mockGetBorrowHealthFactor).toHaveBeenCalledTimes(1);
    await act(async () => view.result.current.refresh());
    expect(mockGetBorrowHealthFactor).toHaveBeenCalledTimes(2);
  } finally {
    platformEnv.isDesktop = desktop;
  }
});

it('restores Supply in Portfolio when only Home refreshes the shared market', async () => {
  const desktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    const pending = deferred<ReturnType<typeof loan>>();
    mockGetBorrowReserves
      .mockResolvedValueOnce(loan('1'))
      .mockReturnValueOnce(pending.promise);
    const open = () =>
      renderHook(() =>
        useEarnDesktopAccountMarkets({
          markets,
          sharedCurrency: 'usd',
          isListReady: true,
          isActive: false,
        }),
      );
    const home = open();
    await waitFor(() => expect(home.result.current.isLoaded).toBe(true));
    const portfolio = open();
    await waitFor(() => expect(portfolio.result.current.isLoaded).toBe(true));
    const { entries } = portfolio.result.current;
    expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1);
    expect(portfolio.result.current.isRefreshPending).toBe(false);

    act(() => {
      void home.result.current.refresh();
    });
    await waitFor(() => expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2));
    expect(portfolio.result.current.entries).toBe(entries);
    expect(portfolio.result.current.isRefreshPending).toBe(true);

    await act(async () => pending.resolve(loan('2')));
    expect(portfolio.result.current.entries[0]?.reserves).toEqual(loan('2'));
    expect(portfolio.result.current.hasSettled).toBe(true);
    expect(portfolio.result.current.isRefreshPending).toBe(false);
    expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2);
  } finally {
    platformEnv.isDesktop = desktop;
  }
});

it('reuses wide account reserves between home and portfolio until explicit refresh or currency change', async () => {
  mockGetBorrowReserves.mockResolvedValue(loan('1'));
  const open = (sharedCurrency: string) =>
    renderHook(() =>
      useEarnDesktopAccountMarkets({
        markets,
        isListReady: true,
        isActive: false,
        sharedCurrency,
      }),
    );
  const home = open('usd');
  await waitFor(() => expect(home.result.current.isLoaded).toBe(true));
  home.unmount();
  const reader = renderHook(
    (currency: string) =>
      useRememberedAccountMarket('aave:evm--1:0xmarket', currency),
    { initialProps: 'usd' },
  );
  expect(reader.result.current?.reserves).toEqual(loan('1'));
  reader.rerender('eur');
  expect(reader.result.current).toBeUndefined();
  expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1);
  reader.unmount();
  const portfolio = open('usd');
  await waitFor(() => expect(portfolio.result.current.isLoaded).toBe(true));
  expect(mockGetBorrowReserves).toHaveBeenCalledTimes(1);
  await act(async () => portfolio.result.current.refresh());
  expect(mockGetBorrowReserves).toHaveBeenCalledTimes(2);
  portfolio.unmount();
  const changed = open('eur');
  await waitFor(() => expect(changed.result.current.isLoaded).toBe(true));
  expect(mockGetBorrowReserves).toHaveBeenCalledTimes(3);
  changed.unmount();
});
