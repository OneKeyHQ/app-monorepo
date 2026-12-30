/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { parseBorrowReservesPayload } from '@onekeyhq/shared/src/utils/borrowMarketsResponse';

import { useReserveAccountPosition } from './useReserveAccountPosition';

const mockReserves = jest.fn<Promise<unknown>, [unknown]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getBorrowReserves: (params: unknown) => mockReserves(params),
    },
  },
}));
let mockCurrency = 'usd';
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: mockCurrency }),
}));
let mockFocused = true;
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => mockFocused,
}));
jest.mock('@onekeyhq/components', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
  useDeferredPromise: jest.requireActual<
    typeof import('../../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../../components/src/hooks/useDeferredPromise')
    .useDeferredPromise,
  useNetInfo: () => ({ isRawInternetReachable: true }),
}));
beforeEach(() => {
  mockFocused = true;
  mockCurrency = 'usd';
});

const title = { text: '0' };
const emptyMarket = {
  overview: { netWorth: title, netApy: title },
  supplied: { suppliedBalance: { title }, suppliedApy: { title }, assets: [] },
  borrowed: { borrowedBalance: { title }, borrowedApy: { title }, assets: [] },
  supply: { assets: [] },
  borrow: { assets: [] },
};

const supplied = (number: string) => ({
  ...emptyMarket,
  supplied: {
    ...emptyMarket.supplied,
    assets: [
      {
        reserveAddress: 'reserve',
        token: { symbol: 'USDT' },
        suppliedAmount: { number, title: { text: number }, description: title },
      },
    ],
  },
});

it('rechecks the market for the new address and does not reuse the old position on failure', async () => {
  mockReserves.mockReset();
  mockReserves.mockResolvedValueOnce(supplied('5'));
  mockReserves.mockRejectedValue(new Error('offline'));
  const initial = {
    accountId: 'same-id',
    accountAddress: '0xA',
    networkId: 'evm--1',
    provider: 'aave',
    marketAddress: 'market',
    reserveAddress: 'reserve',
  };
  const hook = renderHook(
    (params: typeof initial) => useReserveAccountPosition(params),
    { initialProps: initial },
  );
  await waitFor(() => expect(hook.result.current.hasSupplied).toBe(true));
  hook.rerender({ ...initial, accountAddress: '0xB' });
  expect(hook.result.current.isReady).toBe(false);
  expect(hook.result.current.hasSupplied).toBe(false);
  await waitFor(() =>
    expect(mockReserves).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedAccountAddress: '0xB' }),
    ),
  );
  expect(hook.result.current.isReady).toBe(false);
  await waitFor(() => expect(hook.result.current.isError).toBe(true));
  mockReserves.mockResolvedValueOnce(emptyMarket);
  await act(async () => {
    await hook.result.current.refresh();
  });
  expect(hook.result.current.isError).toBe(false);
  expect(hook.result.current.isReady).toBe(true);
  expect(mockReserves).toHaveBeenLastCalledWith(
    expect.objectContaining({ expectedAccountAddress: '0xB' }),
  );
});

it('does not cache a missing position payload as an empty account', async () => {
  mockReserves.mockReset().mockResolvedValueOnce({});
  const hook = renderHook(() =>
    useReserveAccountPosition({
      accountId: 'account',
      accountAddress: '0xB',
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: 'market',
      reserveAddress: 'reserve',
    }),
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(hook.result.current.isError).toBe(true);
  expect(hook.result.current.isReady).toBe(false);
});

it('retries dropped debt rows and keeps the last complete position on refresh', async () => {
  const market = (withTitle: boolean) =>
    parseBorrowReservesPayload({
      ...emptyMarket,
      borrowed: {
        ...emptyMarket.borrowed,
        assets: [
          {
            reserveAddress: 'reserve',
            token: { symbol: 'USDT' },
            borrowedAmount: {
              number: '3',
              ...(withTitle && { title: { text: '3' } }),
            },
          },
        ],
      },
    });
  const incomplete = market(false);
  expect(incomplete?.borrowed.hasDroppedAssets).toBe(true);
  mockReserves
    .mockReset()
    .mockResolvedValueOnce(incomplete)
    .mockResolvedValueOnce(market(true))
    .mockResolvedValueOnce(incomplete)
    .mockResolvedValueOnce(emptyMarket)
    .mockResolvedValueOnce({ ...incomplete, supplied: supplied('5').supplied })
    .mockResolvedValueOnce(supplied('5'));
  const hook = renderHook(() =>
    useReserveAccountPosition({
      accountId: 'account',
      accountAddress: '0xB',
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: 'market',
      reserveAddress: 'reserve',
    }),
  );
  await waitFor(() => expect(hook.result.current.isError).toBe(true));
  const refresh = () => act(async () => hook.result.current.refresh());
  await refresh();
  expect(hook.result.current.isError).toBe(false);
  expect(hook.result.current.hasBorrowed).toBe(true);
  await refresh();
  expect(hook.result.current.hasMarketDebt).toBe(true);
  expect(hook.result.current.borrowed?.balance.number).toBe('3');
  await refresh();
  expect(hook.result.current.hasMarketDebt).toBe(false);
  expect(hook.result.current.isError).toBe(false);
  await refresh();
  expect(hook.result.current.isError).toBe(true);
  await refresh();
  expect(hook.result.current.isError).toBe(false);
  expect(hook.result.current.hasSupplied).toBe(true);
});

it('keeps valid share metadata separate from incomplete positions in the same market', async () => {
  const market = parseBorrowReservesPayload({
    ...supplied('5'),
    supply: {
      assets: [
        {
          reserveAddress: 'reserve',
          token: { symbol: 'USDT', logoURI: 'usdt.png' },
          walletBalance: { title },
        },
      ],
    },
    borrowed: { ...emptyMarket.borrowed, assets: [null] },
  });
  expect(market?.borrowed.hasDroppedAssets).toBe(true);
  mockReserves
    .mockReset()
    .mockResolvedValueOnce(market)
    .mockRejectedValue(new Error('offline'));
  const view = renderHook(
    (accountAddress: string) =>
      useReserveAccountPosition({
        accountId: 'account',
        accountAddress,
        networkId: 'evm--1',
        provider: 'aave',
        marketAddress: 'market',
        reserveAddress: 'reserve',
        resolveTokenMetadata: true,
      }),
    { initialProps: '0xA' },
  );
  await waitFor(() => expect(view.result.current.isError).toBe(true));
  expect(view.result.current.isReady).toBe(false);
  expect(view.result.current.hasSupplied).toBe(false);
  expect(view.result.current.reserveToken?.logoURI).toBe('usdt.png');
  expect(mockReserves).toHaveBeenCalledTimes(1);
  view.rerender('0xB');
  expect(view.result.current.reserveToken).toBeUndefined();
  await waitFor(() => expect(view.result.current.isError).toBe(true));
  expect(view.result.current.reserveToken).toBeUndefined();
});

it('reuses only an in-flight read for the same verified address', async () => {
  let finish: (value: unknown) => void = () => undefined;
  const pending = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  mockReserves
    .mockReset()
    .mockReturnValueOnce(pending)
    .mockResolvedValue(emptyMarket);
  const hook = renderHook(
    (address: string) =>
      useReserveAccountPosition({
        accountId: address ? 'same-id' : undefined,
        accountAddress: address,
        networkId: 'evm--1',
        provider: 'aave',
        marketAddress: 'market',
        reserveAddress: 'reserve',
      }),
    { initialProps: '0xA' },
  );
  hook.rerender('');
  hook.rerender('0xA');
  expect(mockReserves).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish(emptyMarket);
    await pending;
  });
  await waitFor(() => expect(hook.result.current.isReady).toBe(true));
  hook.rerender('');
  hook.rerender('0xA');
  await waitFor(() => expect(mockReserves).toHaveBeenCalledTimes(2));
});

it('does not show the previous fiat value when currency changes during a read', async () => {
  let finish: (value: unknown) => void = () => undefined;
  const pending = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  mockReserves
    .mockReset()
    .mockReturnValueOnce(pending)
    .mockResolvedValue(emptyMarket);
  const view = renderHook(() =>
    useReserveAccountPosition({
      accountId: 'same-id',
      accountAddress: '0xA',
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: 'market',
      reserveAddress: 'reserve',
    }),
  );
  mockCurrency = 'eur';
  view.rerender();
  expect(mockReserves).toHaveBeenCalledTimes(2);
  await act(async () => {
    finish(supplied('1'));
    await pending;
  });
  expect(view.result.current.hasSupplied).toBe(false);
});

it.each([true, false])(
  'revalidates on focus even with a pending read (background refresh: %s)',
  async (refreshOnBlur) => {
    let finish: (value: unknown) => void = () => undefined;
    const pending = new Promise<unknown>((resolve) => {
      finish = resolve;
    });
    mockReserves
      .mockReset()
      .mockReturnValueOnce(pending)
      .mockResolvedValue(emptyMarket);
    const view = renderHook(() =>
      useReserveAccountPosition({
        accountId: 'same-id',
        accountAddress: '0xA',
        networkId: 'evm--1',
        provider: 'aave',
        marketAddress: 'market',
        reserveAddress: 'reserve',
      }),
    );
    mockFocused = false;
    view.rerender();
    if (refreshOnBlur) {
      mockReserves.mockReturnValueOnce(pending);
      act(() => {
        void view.result.current.refresh();
      });
      expect(mockReserves).toHaveBeenCalledTimes(2);
    }
    mockFocused = true;
    view.rerender();
    await waitFor(() =>
      expect(mockReserves).toHaveBeenCalledTimes(refreshOnBlur ? 3 : 2),
    );
    await act(async () => {
      finish(emptyMarket);
      await pending;
    });
  },
);

it('reads nothing held, and is ready, when no account is selected', async () => {
  mockReserves.mockReset();
  const hook = renderHook(() =>
    useReserveAccountPosition({
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: 'market',
      reserveAddress: 'reserve',
    }),
  );
  await waitFor(() => expect(hook.result.current.isReady).toBe(true));
  expect(hook.result.current).toEqual(
    expect.objectContaining({
      hasSupplied: false,
      hasBorrowed: false,
      hasMarketDebt: false,
      supplied: undefined,
      borrowed: undefined,
      marketCollateral: undefined,
    }),
  );
  expect(mockReserves).not.toHaveBeenCalled();
});

it('keeps position rows when the optional share metadata is malformed', async () => {
  mockReserves.mockReset().mockResolvedValue(
    parseBorrowReservesPayload({
      ...supplied('5'),
      supply: { assets: [null] },
      borrow: { assets: [null] },
    }),
  );
  const hook = renderHook(() =>
    useReserveAccountPosition({
      accountId: 'same-id',
      accountAddress: '0xA',
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      resolveTokenMetadata: true,
    }),
  );
  await waitFor(() => expect(hook.result.current.isReady).toBe(true));
  expect(hook.result.current.supplied?.balance.number).toBe('5');
  expect(hook.result.current.reserveToken?.symbol).toBe('USDT');
});

it("returns this reserve's rows, the market's debt and its largest collateral", async () => {
  const token = (symbol: string, address: string) => ({
    networkId: 'evm--1',
    address,
    name: symbol,
    symbol,
    decimals: 6,
    logoURI: '',
  });
  const supply = (
    reserveAddress: string,
    symbol: string,
    number: string,
    fiatValue: string,
    extra: Record<string, unknown> = {},
  ) => ({
    reserveAddress,
    token: token(symbol, `0x${symbol}`),
    apyDetail: { apy: '4' },
    suppliedAmount: {
      number,
      fiatValue,
      title: { text: number },
      description: { text: fiatValue },
    },
    ...extra,
  });
  mockReserves.mockReset().mockResolvedValue({
    ...emptyMarket,
    supplied: {
      ...emptyMarket.supplied,
      assets: [
        supply('reserve', 'USDC', '10', '10'),
        supply('weth', 'WETH', '1', '3000'),
        // Not counted as collateral right now
        supply('wbtc', 'WBTC', '1', '90000', { usageAsCollateral: false }),
      ],
    },
    borrowed: {
      ...emptyMarket.borrowed,
      assets: [
        {
          reserveAddress: 'usdt',
          token: token('USDT', '0xUSDT'),
          borrowedAmount: {
            number: '5',
            fiatValue: '5',
            title: { text: '5' },
            description: { text: '5' },
          },
        },
      ],
    },
  });
  const hook = renderHook(() =>
    useReserveAccountPosition({
      accountId: 'same-id',
      accountAddress: '0xA',
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: 'market',
      reserveAddress: 'reserve',
      resolveTokenMetadata: true,
    }),
  );
  await waitFor(() => expect(hook.result.current.isReady).toBe(true));
  const position = hook.result.current;
  expect(position.hasSupplied).toBe(true);
  expect(position.hasBorrowed).toBe(false);
  expect(position.supplied?.token.symbol).toBe('USDC');
  expect(position.supplied?.apy).toBe('4');
  expect(position.borrowed).toBeUndefined();
  // A loan of another token in the market: the Health Factor applies
  expect(position.reserveToken?.symbol).toBe('USDC');
  expect(position.hasMarketDebt).toBe(true);
  expect(position.marketCollateral).toEqual({
    symbol: 'WETH',
    reserveAddress: 'weth',
    contractAddress: '0xWETH',
  });
});

it('never offers the reserve itself as the collateral to borrow it against', async () => {
  const asset = (
    reserveAddress: string,
    symbol: string,
    fiatValue: string,
  ) => ({
    reserveAddress,
    token: {
      networkId: 'evm--1',
      address: `0x${symbol}`,
      name: symbol,
      symbol,
      decimals: 6,
      logoURI: '',
    },
    apyDetail: { apy: '3' },
    suppliedAmount: {
      number: '1',
      fiatValue,
      title: { text: '1' },
      description: { text: fiatValue },
    },
  });
  mockReserves.mockReset().mockResolvedValue({
    ...emptyMarket,
    supplied: {
      ...emptyMarket.supplied,
      assets: [asset('reserve', 'USDC', '5000')],
    },
  });
  const hook = renderHook(() =>
    useReserveAccountPosition({
      accountId: 'same-id',
      accountAddress: '0xA',
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: 'market',
      reserveAddress: 'reserve',
    }),
  );
  await waitFor(() => expect(hook.result.current.isReady).toBe(true));
  expect(hook.result.current.hasSupplied).toBe(true);
  expect(hook.result.current.hasMarketDebt).toBe(false);
  expect(hook.result.current.marketCollateral).toBeUndefined();
});

it('starts a loan on the only collateral a market takes, supplied there or not', async () => {
  const offer = (symbol: string, canBeCollateral: boolean) => ({
    reserveAddress: symbol.toLowerCase(),
    token: { symbol, address: `0x${symbol}` },
    canBeCollateral,
    walletBalance: { title, description: title },
  });
  const read = async (offers: unknown[]) => {
    mockReserves.mockReset().mockResolvedValue({
      ...emptyMarket,
      supply: { assets: offers },
    });
    const hook = renderHook(() =>
      useReserveAccountPosition({
        accountId: 'same-id',
        accountAddress: '0xA',
        networkId: 'evm--8453',
        provider: 'morpho-market',
        marketAddress: '0xpair',
        reserveAddress: 'usdc',
      }),
    );
    await waitFor(() => expect(hook.result.current.isReady).toBe(true));
    return hook.result.current.marketCollateral;
  };
  // Morpho's cbBTC / USDC market lists the token it lends too
  expect(await read([offer('USDC', false), offer('cbBTC', true)])).toEqual({
    symbol: 'cbBTC',
    reserveAddress: 'cbbtc',
    contractAddress: '0xcbBTC',
  });
  expect(
    await read([offer('WETH', true), offer('cbBTC', true)]),
  ).toBeUndefined();
  // Never pairs a reserve with itself or applies Morpho's fallback to Aave
  expect(await read([offer('USDC', true)])).toBeUndefined();
  mockReserves.mockReset().mockResolvedValue({
    ...emptyMarket,
    supply: { assets: [offer('cbBTC', true)] },
  });
  const aaveHook = renderHook(() =>
    useReserveAccountPosition({
      accountId: 'same-id',
      accountAddress: '0xA',
      networkId: 'evm--8453',
      provider: 'aave',
      marketAddress: '0xmarket',
      reserveAddress: 'usdc',
    }),
  );
  await waitFor(() => expect(aaveHook.result.current.isReady).toBe(true));
  expect(aaveHook.result.current.marketCollateral).toBeUndefined();
});

it('retains the newest successful position when an older refresh finishes later', async () => {
  let finishOld: (value: unknown) => void = () => undefined;
  const old = new Promise<unknown>((resolve) => {
    finishOld = resolve;
  });
  mockReserves
    .mockReset()
    .mockResolvedValueOnce(supplied('1'))
    .mockReturnValueOnce(old)
    .mockResolvedValueOnce(supplied('2'))
    .mockRejectedValue(new Error('offline'));
  const initial = {
    accountId: 'same-id',
    accountAddress: '0xA',
    networkId: 'evm--1',
    provider: 'aave',
    marketAddress: 'market',
    reserveAddress: 'reserve',
  };
  const hook = renderHook(() => useReserveAccountPosition(initial));
  await waitFor(() => expect(hook.result.current.hasSupplied).toBe(true));
  let oldRun: Promise<void> = Promise.resolve();
  await act(async () => {
    oldRun = hook.result.current.refresh();
  });
  await act(async () => {
    await hook.result.current.refresh();
  });
  await act(async () => {
    finishOld(supplied('0'));
    await oldRun;
  });
  await act(async () => {
    await hook.result.current.refresh();
  });
  expect(hook.result.current.hasSupplied).toBe(true);
});
