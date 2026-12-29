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
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    usePromiseResult: (fn: () => Promise<unknown>, deps: unknown[]) => {
      const [result, setResult] = React.useState<unknown>();
      const method = React.useRef(fn);
      method.current = fn;
      const key = JSON.stringify(deps);
      React.useEffect(() => {
        void method.current().then(setResult);
      }, [key]);
      return {
        result,
        run: async () => {
          const value = await method.current();
          setResult(value);
        },
      };
    },
  };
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
