/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import { useEarnWaysNeed } from './useEarnWaysNeed';

import type { IEarnWayNeed } from './earnWays.types';

type IProps = Parameters<typeof useEarnWaysNeed>[0];

const usdc = {
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  address: '0xusdc',
  isNative: false,
};
const balanceNeed: IEarnWayNeed = {
  token: usdc,
  networkId: 'evm--1',
  accountId: 'account-a',
  walletId: 'wallet-a',
  amount: '5',
  held: '1',
  priceUsd: '1',
};
const feeNeed: IEarnWayNeed = {
  token: { ...usdc, symbol: 'ETH', name: 'Ether', address: '', isNative: true },
  networkId: 'evm--1',
  accountId: 'account-a',
  walletId: 'wallet-a',
  amount: '0.001',
  held: '0',
  priceUsd: '3000',
};

it('serves the balance first, then the fee, and keeps the side it last served', () => {
  const initialProps: IProps = { balanceNeed, feeNeed, isFeeShort: true };
  const { result, rerender } = renderHook(
    (props: IProps) => useEarnWaysNeed(props),
    { initialProps },
  );
  expect(result.current).toEqual({ purpose: 'balance', need: balanceNeed });
  const covered = { ...balanceNeed, amount: '0' };
  rerender({ balanceNeed: covered, feeNeed, isFeeShort: true });
  expect(result.current).toEqual({ purpose: 'fee', need: feeNeed });
  // Nothing short: the row stays on the fee, with nothing left to serve
  rerender({ balanceNeed: covered, feeNeed: undefined, isFeeShort: false });
  expect(result.current).toEqual({ purpose: 'fee', need: undefined });
});

it('serves a coin the wallet holds none of before the fee, with no amount typed (OK-70234)', () => {
  const none = { ...balanceNeed, amount: '0', held: '0', open: true };
  const { result } = renderHook(() =>
    useEarnWaysNeed({ balanceNeed: none, feeNeed, isFeeShort: true }),
  );
  expect(result.current).toEqual({ purpose: 'balance', need: none });
});

it('starts on the fee while nothing is short', () => {
  const { result } = renderHook(() =>
    useEarnWaysNeed({
      balanceNeed: undefined,
      feeNeed: undefined,
      isFeeShort: false,
    }),
  );
  expect(result.current).toEqual({ purpose: 'fee', need: undefined });
});
