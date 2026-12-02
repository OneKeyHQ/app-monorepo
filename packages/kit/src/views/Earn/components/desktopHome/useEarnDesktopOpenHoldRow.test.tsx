/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  useEarnDesktopOpenHoldRow,
  useReadyToEarnSummary,
} from './useEarnDesktopHoldData';

import type { IEarnDesktopHoldRow } from './earnDesktopHome.utils';
import type { IEarnDesktopHoldOwner } from './useEarnDesktopHoldRows';

let mockNetworkId = 'evm--1';
let mockSelectorCurrent = true;
const mockOpen = jest.fn<void, unknown[]>();
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: { id: 'account' },
      network: { id: mockNetworkId },
    },
  }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true, isNative: false },
}));
jest.mock('../../earnUtils', () => ({
  EarnNavigation: {
    pushToEarnOffersDeposit: (...args: unknown[]) => {
      mockOpen(...args);
    },
  },
}));
jest.mock('../../hooks/useEarnSelectorRevision', () => ({
  useEarnSelectorRevision: () => ({
    version: 0,
    isAligned: true,
    isCurrent: () => mockSelectorCurrent,
  }),
}));
jest.mock('./useEarnDesktopHomeData', () => ({}));
jest.mock('./useEarnDesktopHoldRows', () => ({}));

const row: IEarnDesktopHoldRow = {
  key: 'usdc',
  token: {
    $key: 'usdc',
    symbol: 'USDC',
    name: 'USDC',
    address: 'usdc',
    decimals: 6,
    isNative: false,
  },
  amount: '20',
  fiatValueUsd: '20',
  networkIds: ['evm--1'],
  asset: {
    name: 'USDC',
    symbol: 'USDC',
    logoURI: '',
    apr: '5',
    aprWithoutFee: '5',
    tags: [],
    rewardUnit: 'APR',
    protocols: [],
  },
  offers: [],
};
const owner: IEarnDesktopHoldOwner = {
  isExternalOwner: true,
  ownerToken: 'owner-a',
  ownerRevision: '1',
  isOwnerCurrent: () => true,
  verifyOwnerCurrent: async () => true,
  subscribeOwner: () => () => undefined,
};
const hold = { rows: [row], isLoaded: true, isPublicMarketCurrent: () => true };
beforeEach(() => {
  mockNetworkId = 'evm--1';
  mockSelectorCurrent = true;
  platformEnv.isDesktop = true;
  mockOpen.mockClear();
});

it('opens an external owner offer after its identity is rechecked', async () => {
  const view = renderHook(() => useEarnDesktopOpenHoldRow(owner, hold));
  await act(async () => {
    view.result.current(row);
    await Promise.resolve();
  });
  expect(mockOpen).toHaveBeenCalledTimes(1);
});

it('does not open an old offer when the network changes while owner verification waits', async () => {
  let finish: (value: boolean) => void = () => undefined;
  const external = {
    ...owner,
    verifyOwnerCurrent: () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  };
  const view = renderHook(() => useEarnDesktopOpenHoldRow(external, hold));
  act(() => view.result.current(row));
  mockNetworkId = 'evm--10';
  view.rerender();
  await act(async () => finish(true));
  expect(mockOpen).not.toHaveBeenCalled();
});

it('does not open an offer when its external owner is invalidated during verification', async () => {
  let current = true;
  let finish: (value: boolean) => void = () => undefined;
  const external = {
    ...owner,
    isOwnerCurrent: () => current,
    verifyOwnerCurrent: () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  };
  const view = renderHook(() => useEarnDesktopOpenHoldRow(external, hold));
  act(() => view.result.current(row));
  current = false;
  await act(async () => finish(true));
  expect(mockOpen).not.toHaveBeenCalled();
});

it('does not execute a stale handler after an A–B–A network switch', () => {
  const local = { ...owner, isExternalOwner: false };
  const view = renderHook(() => useEarnDesktopOpenHoldRow(local, hold));
  const stale = view.result.current;
  mockNetworkId = 'evm--10';
  view.rerender();
  mockNetworkId = 'evm--1';
  view.rerender();
  act(() => stale(row));
  expect(mockOpen).not.toHaveBeenCalled();
});

it('does not open a local-account row after selector changes before rerender', () => {
  const local = { ...owner, isExternalOwner: false };
  const view = renderHook(() => useEarnDesktopOpenHoldRow(local, hold));
  mockSelectorCurrent = false;
  act(() => view.result.current(row));
  expect(mockOpen).not.toHaveBeenCalled();
});

it('rejects a retained offer that became unavailable while owner verification was in flight', async () => {
  let finish: (value: boolean) => void = () => undefined;
  const external = {
    ...owner,
    verifyOwnerCurrent: () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  };
  const view = renderHook(
    (current) => useEarnDesktopOpenHoldRow(external, current),
    { initialProps: hold },
  );
  act(() => view.result.current(row));
  view.rerender({
    ...hold,
    rows: [{ ...row, offersUnavailable: true }],
    isLoaded: true,
  });
  await act(async () => finish(true));
  expect(mockOpen).not.toHaveBeenCalled();
});

it('does not open a row removed while owner verification waits', async () => {
  let finish: (value: boolean) => void = () => undefined;
  const external = {
    ...owner,
    verifyOwnerCurrent: () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  };
  const view = renderHook(
    (current) => useEarnDesktopOpenHoldRow(external, current),
    { initialProps: hold },
  );
  act(() => view.result.current(row));
  view.rerender({ ...hold, rows: [] });
  await act(async () => finish(true));
  expect(mockOpen).not.toHaveBeenCalled();
});

it('does not open when the current holdings become unavailable during verification', async () => {
  let finish: (value: boolean) => void = () => undefined;
  const external = {
    ...owner,
    verifyOwnerCurrent: () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  };
  const view = renderHook(
    (current) => useEarnDesktopOpenHoldRow(external, current),
    { initialProps: hold },
  );
  act(() => view.result.current(row));
  view.rerender({ ...hold, isLoaded: false });
  await act(async () => finish(true));
  expect(mockOpen).not.toHaveBeenCalled();
});

it('does not open a different target when the row network changes during verification', async () => {
  let finish: (value: boolean) => void = () => undefined;
  const external = {
    ...owner,
    verifyOwnerCurrent: () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  };
  const view = renderHook(
    (current) => useEarnDesktopOpenHoldRow(external, current),
    { initialProps: hold },
  );
  act(() => view.result.current(row));
  view.rerender({
    ...hold,
    rows: [{ ...row, networkIds: ['evm--10'] }],
    isLoaded: true,
  });
  await act(async () => finish(true));
  expect(mockOpen).not.toHaveBeenCalled();
});

it('only opens the latest of two overlapping verified clicks', async () => {
  const checks: Array<(value: boolean) => void> = [];
  const external = {
    ...owner,
    verifyOwnerCurrent: () =>
      new Promise<boolean>((resolve) => checks.push(resolve)),
  };
  const view = renderHook(() => useEarnDesktopOpenHoldRow(external, hold));
  act(() => {
    view.result.current(row);
    view.result.current(row);
  });
  expect(checks).toHaveLength(2);
  await act(async () => checks[1](true));
  await act(async () => checks[0](true));
  expect(mockOpen).toHaveBeenCalledTimes(1);
});

it('does not open after unmount or before an external owner is confirmed', async () => {
  let finish: (value: boolean) => void = () => undefined;
  const external = {
    ...owner,
    verifyOwnerCurrent: () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  };
  const view = renderHook(() => useEarnDesktopOpenHoldRow(external, hold));
  act(() => view.result.current(row));
  view.unmount();
  await act(async () => finish(true));
  expect(mockOpen).not.toHaveBeenCalled();
  const unconfirmed = renderHook(() =>
    useEarnDesktopOpenHoldRow({ ...owner, ownerToken: undefined }, hold),
  );
  act(() => unconfirmed.result.current(row));
  expect(mockOpen).not.toHaveBeenCalled();
});

it('keeps non-desktop navigation immediate without an owner check', () => {
  platformEnv.isDesktop = false;
  const verify = jest.fn(async () => false);
  const view = renderHook(() =>
    useEarnDesktopOpenHoldRow({ ...owner, verifyOwnerCurrent: verify }, hold),
  );
  act(() => view.result.current(row));
  expect(mockOpen).toHaveBeenCalledTimes(1);
  expect(verify).not.toHaveBeenCalled();
});

it('rechecks the live public market after the external owner resolves', async () => {
  const check = Promise.withResolvers<boolean>();
  const market = {
    provider: 'aave',
    networkId: 'evm--1',
    marketAddress: '0xmarket',
    name: 'Aave',
    logoURI: '',
    network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
  };
  const offer = {
    key: 'aave:usdc',
    market,
    marketLabel: 'Aave',
    reserveAddress: 'usdc',
    symbol: 'USDC',
    logoURI: '',
    apy: '5',
  };
  const lendingRow: IEarnDesktopHoldRow = {
    ...row,
    offers: [
      { kind: 'lending', key: offer.key, apr: 5, isFixedRate: false, offer },
    ],
  };
  let current = true;
  const view = renderHook(() =>
    useEarnDesktopOpenHoldRow(
      { ...owner, verifyOwnerCurrent: () => check.promise },
      {
        rows: [lendingRow],
        isLoaded: true,
        isPublicMarketCurrent: () => current,
      },
    ),
  );
  act(() => view.result.current(lendingRow));
  current = false;
  await act(async () => check.resolve(true));
  expect(mockOpen).not.toHaveBeenCalled();
});

it('holds a complete Ready to earn total across either pending read, until any source fails or the scope changes', () => {
  const initial = {
    rows: [row],
    scope: 'account-a/evm--1/markets-a',
    canDisplay: true,
    marketsPending: false,
  };
  const view = renderHook((input) => useReadyToEarnSummary(input), {
    initialProps: initial,
  });
  const full = view.result.current;
  expect(full?.valueUsd).toBe(20);
  const pending = {
    ...initial,
    marketsPending: true,
    rows: [{ ...row, fiatValueUsd: '15' }],
  };
  view.rerender(pending);
  expect(view.result.current).toBe(full);
  view.rerender({ ...pending, canDisplay: false });
  expect(view.result.current).toBeUndefined();
  view.rerender(pending);
  expect(view.result.current).toBeUndefined();
  view.rerender({ ...pending, marketsPending: false });
  expect(view.result.current?.valueUsd).toBe(15);
  view.rerender({ ...pending, scope: 'account-b/evm--1/markets-a' });
  expect(view.result.current).toBeUndefined();
  view.rerender(pending);
  expect(view.result.current).toBeUndefined();
  view.rerender(initial);
  view.rerender({ ...pending, scope: 'account-a/evm--1/markets-b' });
  expect(view.result.current).toBeUndefined();
});
