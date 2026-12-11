/** @jest-environment jsdom */

import { StrictMode, Suspense } from 'react';

import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnAvailableAsset } from '@onekeyhq/shared/types/earn';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type { IStakeProtocolListItem } from '@onekeyhq/shared/types/staking';

import { useEarnDesktopHoldRows } from './useEarnDesktopHoldRows';

import type { IEarnDesktopWalletNetworkGroup } from './earnDesktopHome.utils';

let mockNetworkId = 'evm--1';
let mockAccountId = 'account';
let mockFocused = true;
const mockReads: Array<{
  resolve: (items: IStakeProtocolListItem[]) => void;
  reject: (reason: Error) => void;
  strict: boolean;
}> = [];
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getProtocolList: ({
        throwOnReadError: strict,
      }: {
        throwOnReadError: boolean;
      }) =>
        new Promise((resolve, reject) =>
          mockReads.push({ resolve, reject, strict }),
        ),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: { id: mockAccountId },
      network: { id: mockNetworkId },
    },
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => mockFocused,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/components', () => {
  const deferred = jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: deferred.useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});

const assets: IEarnAvailableAsset[] = [
  {
    name: 'USDC',
    symbol: 'USDC',
    logoURI: '',
    apr: '5',
    aprWithoutFee: '5',
    tags: [],
    rewardUnit: 'APR',
    protocols: [],
  },
];
const groups: IEarnDesktopWalletNetworkGroup[] = [
  {
    accountId: 'account',
    networkId: 'evm--1',
    tokens: [
      {
        $key: 'usdc',
        symbol: 'USDC',
        name: 'USDC',
        address: 'usdc',
        decimals: 6,
        isNative: false,
      },
    ],
    map: {
      usdc: {
        balance: '20',
        balanceParsed: '20',
        fiatValue: '20',
        price: 1,
        currency: 'usd',
      },
    },
  },
];
const networks = ['evm--1', 'evm--10'];
const lendingOffers = new Map();
const owner: {
  isExternalOwner: boolean;
  ownerToken?: string;
  ownerRevision: string;
  isOwnerCurrent: () => boolean;
  verifyOwnerCurrent: () => Promise<boolean>;
  subscribeOwner: (listener: () => void) => () => void;
} = {
  isExternalOwner: false,
  ownerToken: undefined,
  ownerRevision: '0',
  isOwnerCurrent: () => true,
  verifyOwnerCurrent: async () => true,
  subscribeOwner: () => () => undefined,
};
const props = {
  networkGroups: groups,
  accountNetworkIds: networks,
  trendingAssets: assets,
  fixedRateAssets: [],
  lendingOffers,
  isActive: true,
  isReady: true,
  areWalletAssetsReady: false,
  isAccountAligned: true,
  hasReadError: false,
  owner,
};
const protocol = (name: string): IStakeProtocolListItem => ({
  provider: {
    name,
    logoURI: '',
    website: '',
    poolFee: '0',
    totalStaked: '0',
    totalStakedFiatValue: '0',
    totalFiatValue: '0',
    minStakeAmount: '0',
    maxStakeAmount: '0',
    buttonStake: true,
    buttonUnstake: true,
    alerts: [],
    rewardUnit: 'APR',
    group: EStakeProtocolGroupEnum.Available,
    aprWithoutFee: '5',
  },
  network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
  isEarning: false,
});

beforeEach(() => {
  mockNetworkId = 'evm--1';
  mockAccountId = 'account';
  mockFocused = true;
  mockReads.length = 0;
  platformEnv.isNative = false;
});

it('retains a failed symbol only in its current scope and enables its row after recovery', async () => {
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: props,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  expect(mockReads[0].strict).toBe(true);
  await act(async () => mockReads[0].resolve([protocol('cached')]));
  let pending: Promise<void> | undefined;
  await act(async () => {
    pending = view.result.current.retry();
    await Promise.resolve();
  });
  await act(async () => {
    mockReads[1].reject(new Error('offline'));
    await pending;
  });
  expect(view.result.current.isLoaded).toBe(true);
  expect(view.result.current.failedSymbols).toEqual(['USDC']);
  expect(view.result.current.rows[0]).toMatchObject({
    offersUnavailable: true,
  });
  expect(view.result.current.rows[0]?.offers[0]?.key).toContain('cached');
  await act(async () => {
    pending = view.result.current.retry();
    await Promise.resolve();
  });
  await act(async () => {
    mockReads[2].resolve([protocol('fresh')]);
    await pending;
  });
  expect(view.result.current.failedSymbols).toEqual([]);
  expect(view.result.current.rows[0]?.offersUnavailable).toBeUndefined();
  mockNetworkId = 'evm--10';
  view.rerender(props);
  await waitFor(() => expect(mockReads).toHaveLength(4));
  await act(async () => mockReads[3].reject(new Error('offline')));
  expect(view.result.current.rows).toEqual([]);
  expect(view.result.current.failedSymbols).toEqual(['USDC']);
});

it.each([true, false])(
  'keeps holdings visible when the same wallet discovers symbols (active: %s)',
  async (isActive) => {
    const view = renderHook((input) => useEarnDesktopHoldRows(input), {
      initialProps: props,
    });
    await waitFor(() => expect(mockReads).toHaveLength(1));
    await act(async () => mockReads[0].resolve([protocol('cached')]));
    const dai = { ...groups[0].tokens[0], $key: 'dai', symbol: 'DAI' };
    const updated = {
      ...props,
      networkGroups: [
        {
          ...groups[0],
          tokens: [...groups[0].tokens, dai],
          map: { ...groups[0].map, dai: groups[0].map.usdc },
        },
      ],
      trendingAssets: [...assets, { ...assets[0], symbol: 'DAI' }],
    };
    await act(async () => view.rerender({ ...updated, isActive }));
    if (!isActive) {
      expect(mockReads).toHaveLength(1);
      view.rerender(updated);
    }
    await waitFor(() => expect(mockReads).toHaveLength(3));
    expect(view.result.current.isLoaded).toBe(false);
    expect(view.result.current.rows.map((row) => row.key)).toEqual(['usdc']);
    expect(view.result.current.isDisplayReady).toBe(true);
    expect(view.result.current.rows[0]?.offersUnavailable).toBe(true);
    await act(async () => {
      mockReads[1].resolve([protocol('fresh')]);
      mockReads[2].resolve([protocol('fresh')]);
    });
    expect(view.result.current.isLoaded).toBe(true);
    expect(view.result.current.rows.map((row) => row.key).toSorted()).toEqual([
      'dai',
      'usdc',
    ]);
    expect(view.result.current.rows[0]?.offersUnavailable).toBeUndefined();
    view.rerender(props);
    await waitFor(() => expect(mockReads).toHaveLength(4));
    expect(view.result.current.rows.map((row) => row.key)).toEqual(['usdc']);
    await act(async () => mockReads[3].resolve([]));
    expect(view.result.current.rows).toEqual([]);
  },
);

it('shows a confirmed local balance before public markets and keeps it through symbol discovery', async () => {
  const loading = { ...props, isReady: false, areWalletAssetsReady: true };
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: loading,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  expect(view.result.current.isDisplayReady).toBe(false);
  await act(async () => mockReads[0].resolve([protocol('current')]));
  expect(view.result.current.isLoaded).toBe(false);
  expect(view.result.current.isDisplayReady).toBe(true);
  expect(view.result.current.rows).toMatchObject([
    { key: 'usdc', amount: '20', offersUnavailable: true, offers: [] },
  ]);
  const dai = { ...groups[0].tokens[0], $key: 'dai', symbol: 'DAI' };
  const discovered = {
    ...loading,
    networkGroups: [
      {
        ...groups[0],
        tokens: [...groups[0].tokens, dai],
        map: { ...groups[0].map, dai: groups[0].map.usdc },
      },
    ],
    trendingAssets: [...assets, { ...assets[0], symbol: 'DAI' }],
  };
  view.rerender(discovered);
  await waitFor(() => expect(mockReads).toHaveLength(3));
  expect(view.result.current.isDisplayReady).toBe(true);
  expect(view.result.current.rows).toMatchObject([
    { key: 'usdc', amount: '20', offersUnavailable: true, offers: [] },
  ]);
  await act(async () => {
    mockReads[1].resolve([]);
    mockReads[2].resolve([protocol('current')]);
  });
  expect(view.result.current.isDisplayReady).toBe(true);
  expect(view.result.current.rows[0]?.offers).toEqual([]);
  view.rerender({ ...discovered, isReady: true });
  expect(view.result.current.isLoaded).toBe(true);
  expect(view.result.current.rows[0]?.offers[0]?.key).toContain('current');
  expect(view.result.current.rows[0]?.offersUnavailable).toBeUndefined();
});

it('removes a spent preview immediately and isolates the next account or network', async () => {
  const loading = { ...props, isReady: false, areWalletAssetsReady: true };
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: loading,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('current')]));
  expect(view.result.current.isDisplayReady).toBe(true);
  const spent = {
    ...groups[0],
    map: {
      usdc: { ...groups[0].map.usdc, balanceParsed: '0', fiatValue: '0' },
    },
  };
  view.rerender({ ...loading, networkGroups: [spent] });
  expect(view.result.current.rows).toEqual([]);
  expect(view.result.current.isDisplayReady).toBe(false);
  mockNetworkId = 'evm--10';
  view.rerender(loading);
  expect(view.result.current.rows).toEqual([]);
  expect(view.result.current.isDisplayReady).toBe(false);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([]));
  expect(view.result.current.isDisplayReady).toBe(false);
});

it('conceals the previously active local wallet while the selected account is changing', async () => {
  const pending = { ...props, areWalletAssetsReady: true, isReady: false };
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: pending,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('previous owner')]));
  expect(view.result.current.isDisplayReady).toBe(true);
  view.rerender({
    ...pending,
    isAccountAligned: false,
    owner: { ...owner, ownerRevision: '1' },
  });
  expect(view.result.current.rows).toEqual([]);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () =>
    mockReads[1].resolve([protocol('still previous owner')]),
  );
  expect(view.result.current.rows).toEqual([]);
  expect(view.result.current.isDisplayReady).toBe(false);
  view.rerender({
    ...props,
    isAccountAligned: false,
    owner: { ...owner, ownerRevision: '1' },
  });
  expect(view.result.current.rows).toEqual([]);
});

it('holds an external wallet until its complete read', async () => {
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: {
      ...props,
      isReady: false,
      areWalletAssetsReady: true,
      owner: { ...owner, isExternalOwner: true, ownerToken: 'verified' },
    },
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('current')]));
  expect(view.result.current.isDisplayReady).toBe(false);
});

it('reserves the skeleton for the first complete read of each wallet and network', async () => {
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: { ...props, isReady: false },
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('cached')]));
  expect(view.result.current.isDisplayReady).toBe(false);
  view.rerender(props);
  expect(view.result.current.isDisplayReady).toBe(true);
  view.rerender({ ...props, isReady: false });
  expect(view.result.current.isDisplayReady).toBe(true);
  expect(view.result.current.isLoaded).toBe(false);
  expect(view.result.current.rows[0]?.offersUnavailable).toBe(true);
  mockNetworkId = 'evm--10';
  view.rerender({ ...props, isReady: false });
  expect(view.result.current.isDisplayReady).toBe(false);
  expect(view.result.current.rows).toEqual([]);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([]));
});

it('keeps verified balances through a partial failure and ends loading when all rows become unavailable', async () => {
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: props,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('verified')]));
  const failed = { ...props, isReady: false, hasReadError: true };
  view.rerender(failed);
  expect(view.result.current.isDisplayReady).toBe(true);
  expect(view.result.current.isDisplayUnavailable).toBe(false);
  expect(view.result.current.rows[0]).toMatchObject({
    key: 'usdc',
    offersUnavailable: true,
  });
  await act(async () => view.rerender({ ...failed, networkGroups: [] }));
  expect(view.result.current.rows).toEqual([]);
  expect(view.result.current.isDisplayReady).toBe(false);
  expect(view.result.current.isDisplayUnavailable).toBe(true);
  view.rerender(props);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([protocol('fresh')]));
  expect(view.result.current.isDisplayUnavailable).toBe(false);
  expect(view.result.current.isLoaded).toBe(true);
});

it('updates balances without requesting unchanged protocol symbols again', async () => {
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: props,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('cached')]));
  view.rerender({
    ...props,
    networkGroups: [
      {
        ...groups[0],
        map: { usdc: { ...groups[0].map.usdc, balanceParsed: '42' } },
      },
    ],
  });
  expect(view.result.current.rows[0]?.amount).toBe('42');
  expect(mockReads).toHaveLength(1);
});

it('hides previously loaded rows immediately when the account network changes', async () => {
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: props,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('old')]));
  expect(view.result.current.isLoaded).toBe(true);
  expect(view.result.current.rows[0]?.offers[0]?.key).toContain('old');
  mockNetworkId = 'evm--10';
  view.rerender(props);
  expect(view.result.current.isLoaded).toBe(false);
  expect(view.result.current.rows).toEqual([]);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([protocol('new')]));
  expect(view.result.current.rows[0]?.offers[0]?.key).toContain('new');
});

it('does not let a late A request replace the current A cache after A–B–A', async () => {
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: props,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  mockNetworkId = 'evm--10';
  view.rerender(props);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  mockNetworkId = 'evm--1';
  view.rerender(props);
  await waitFor(() => expect(mockReads).toHaveLength(3));
  await act(async () => mockReads[2].resolve([protocol('latest')]));
  await act(async () => mockReads[0].resolve([protocol('stale')]));
  view.rerender({ ...props, isActive: false });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(view.result.current.rows[0]?.offers[0]?.key).toContain('latest');
  await act(async () => mockReads[1].resolve([]));
});

it('hides old offers when the verified external owner changes under the same account ID', async () => {
  const external = {
    ...owner,
    isExternalOwner: true,
    ownerToken: 'owner-a',
    ownerRevision: '1',
  };
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: { ...props, owner: external },
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('old')]));
  expect(view.result.current.isLoaded).toBe(true);
  view.rerender({
    ...props,
    owner: { ...external, ownerToken: 'owner-b', ownerRevision: '2' },
  });
  expect(view.result.current.isLoaded).toBe(false);
  expect(view.result.current.rows).toEqual([]);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([protocol('new')]));
  expect(view.result.current.rows[0]?.offers[0]?.key).toContain('new');
});

it('refreshes local-account offers when the selector revision changes', async () => {
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: props,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('old')]));
  view.rerender({ ...props, owner: { ...owner, ownerRevision: '1' } });
  expect(view.result.current.isLoaded).toBe(false);
  expect(view.result.current.rows).toEqual([]);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([protocol('new')]));
  expect(view.result.current.rows[0]?.offers[0]?.key).toContain('new');
});

it('hides offers as soon as the owner capability invalidates without a prop change', async () => {
  let current = true;
  const listeners = new Set<() => void>();
  const external = {
    ...owner,
    isExternalOwner: true,
    ownerToken: 'owner-a',
    ownerRevision: '1',
    isOwnerCurrent: () => current,
    verifyOwnerCurrent: async () => current,
    subscribeOwner: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const view = renderHook(() =>
    useEarnDesktopHoldRows({ ...props, owner: external }),
  );
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('old')]));
  expect(view.result.current.isLoaded).toBe(true);
  act(() => {
    current = false;
    listeners.forEach((listener) => listener());
  });
  expect(view.result.current.isLoaded).toBe(false);
  expect(view.result.current.rows).toEqual([]);
});

it('does not publish a request when its external owner becomes invalid in flight', async () => {
  let current = true;
  const listeners = new Set<() => void>();
  const external = {
    ...owner,
    isExternalOwner: true,
    ownerToken: 'owner-a',
    ownerRevision: '1',
    isOwnerCurrent: () => current,
    verifyOwnerCurrent: async () => current,
    subscribeOwner: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const view = renderHook(() =>
    useEarnDesktopHoldRows({ ...props, owner: external }),
  );
  await waitFor(() => expect(mockReads).toHaveLength(1));
  act(() => {
    current = false;
    listeners.forEach((listener) => listener());
  });
  await act(async () => mockReads[0].resolve([protocol('old')]));
  expect(view.result.current.isLoaded).toBe(false);
  expect(view.result.current.rows).toEqual([]);
});

it('does not reuse a cached external result if owner verification fails in the background', async () => {
  const verify = jest
    .fn<Promise<boolean>, []>()
    .mockResolvedValueOnce(true)
    .mockResolvedValueOnce(true)
    .mockRejectedValueOnce(new Error('offline'));
  const external = {
    ...owner,
    isExternalOwner: true,
    ownerToken: 'owner-a',
    ownerRevision: '1',
    verifyOwnerCurrent: verify,
  };
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: { ...props, owner: external },
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('old')]));
  expect(view.result.current.isLoaded).toBe(true);
  view.rerender({ ...props, owner: external, isActive: false });
  await waitFor(() => expect(verify).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(view.result.current.isLoaded).toBe(false));
  expect(view.result.current.rows).toEqual([]);
  expect(mockReads).toHaveLength(1);
});

it('treats a completed empty set of held symbols as loaded', async () => {
  const view = renderHook(() =>
    useEarnDesktopHoldRows({ ...props, networkGroups: [] }),
  );
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  expect(view.result.current.rows).toEqual([]);
  expect(mockReads).toHaveLength(0);
});

it('does not reuse or refetch an old scope while the page is inactive', async () => {
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: props,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('old')]));
  view.rerender({ ...props, isActive: false });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  mockNetworkId = 'evm--10';
  view.rerender({ ...props, isActive: false });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(view.result.current.isLoaded).toBe(false);
  expect(view.result.current.rows).toEqual([]);
  expect(mockReads).toHaveLength(1);
  view.rerender(props);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([protocol('new')]));
  expect(view.result.current.rows[0]?.offers[0]?.key).toContain('new');
});

it('retries a request discarded while the desktop component is suspended', async () => {
  const never = new Promise<never>(() => undefined);
  function Holdings({ hidden }: { hidden: boolean }) {
    const result = useEarnDesktopHoldRows(props);
    if (hidden) throw never;
    return <span>{result.isLoaded ? 'loaded' : 'loading'}</span>;
  }
  const view = render(
    <Suspense fallback={<span>hidden</span>}>
      <Holdings hidden={false} />
    </Suspense>,
  );
  await waitFor(() => expect(mockReads).toHaveLength(1));
  view.rerender(
    <Suspense fallback={<span>hidden</span>}>
      <Holdings hidden />
    </Suspense>,
  );
  await act(async () => mockReads[0].resolve([protocol('old')]));
  view.rerender(
    <Suspense fallback={<span>hidden</span>}>
      <Holdings hidden={false} />
    </Suspense>,
  );
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([protocol('new')]));
  expect(screen.getByText('loaded')).toBeTruthy();
});

it('starts only one fresh request when the network changes while suspended', async () => {
  const never = new Promise<never>(() => undefined);
  function Holdings({ hidden }: { hidden: boolean }) {
    const result = useEarnDesktopHoldRows(props);
    if (hidden) throw never;
    return <span>{result.isLoaded ? 'loaded' : 'loading'}</span>;
  }
  const view = render(
    <Suspense fallback={<span>hidden</span>}>
      <Holdings hidden={false} />
    </Suspense>,
  );
  await waitFor(() => expect(mockReads).toHaveLength(1));
  view.rerender(
    <Suspense fallback={<span>hidden</span>}>
      <Holdings hidden />
    </Suspense>,
  );
  mockNetworkId = 'evm--10';
  view.rerender(
    <Suspense fallback={<span>hidden</span>}>
      <Holdings hidden />
    </Suspense>,
  );
  view.rerender(
    <Suspense fallback={<span>hidden</span>}>
      <Holdings hidden={false} />
    </Suspense>,
  );
  await waitFor(() => expect(mockReads.length).toBeGreaterThanOrEqual(2));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockReads).toHaveLength(2);
  await act(async () => {
    mockReads[0].resolve([]);
    mockReads[1].resolve([protocol('new')]);
  });
  expect(screen.getByText('loaded')).toBeTruthy();
});

it('retries after a suspended view is revealed while unfocused and later focused', async () => {
  const never = new Promise<never>(() => undefined);
  function Holdings({ hidden }: { hidden: boolean }) {
    const result = useEarnDesktopHoldRows(props);
    if (hidden) throw never;
    return <span>{result.isLoaded ? 'loaded' : 'loading'}</span>;
  }
  const view = render(
    <Suspense fallback={<span>hidden</span>}>
      <Holdings hidden={false} />
    </Suspense>,
  );
  await waitFor(() => expect(mockReads).toHaveLength(1));
  view.rerender(
    <Suspense fallback={<span>hidden</span>}>
      <Holdings hidden />
    </Suspense>,
  );
  await act(async () => mockReads[0].resolve([protocol('old')]));
  mockFocused = false;
  view.rerender(
    <Suspense fallback={<span>hidden</span>}>
      <Holdings hidden={false} />
    </Suspense>,
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockReads).toHaveLength(1);
  mockFocused = true;
  view.rerender(
    <Suspense fallback={<span>hidden</span>}>
      <Holdings hidden={false} />
    </Suspense>,
  );
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([protocol('new')]));
  expect(screen.getByText('loaded')).toBeTruthy();
});

it('continues reading after Strict Mode effects reconnect', async () => {
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: props,
    wrapper: StrictMode,
  });
  await waitFor(() => expect(mockReads.length).toBeGreaterThan(0));
  await act(async () => mockReads.at(-1)?.resolve([protocol('old')]));
  await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
  const count = mockReads.length;
  mockNetworkId = 'evm--10';
  view.rerender(props);
  await waitFor(() => expect(mockReads).toHaveLength(count + 1));
  await act(async () => mockReads.at(-1)?.resolve([protocol('new')]));
  expect(view.result.current.rows[0]?.offers[0]?.key).toContain('new');
});

it('retains the native behavior while a network refresh is pending', async () => {
  platformEnv.isNative = true;
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: props,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  await act(async () => mockReads[0].resolve([protocol('old')]));
  mockNetworkId = 'evm--10';
  view.rerender(props);
  expect(view.result.current.isLoaded).toBe(true);
  expect(view.result.current.rows[0]?.offers[0]?.key).toContain('old');
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([protocol('new')]));
});

it('never shows on the apps what the account left behind holds, its answer landing late', async () => {
  platformEnv.isNative = true;
  const view = renderHook((input) => useEarnDesktopHoldRows(input), {
    initialProps: props,
  });
  await waitFor(() => expect(mockReads).toHaveLength(1));
  mockAccountId = 'account-b';
  view.rerender(props);
  await act(async () => mockReads[0].resolve([protocol('old')]));
  expect(view.result.current.isLoaded).toBe(false);
  await waitFor(() => expect(mockReads).toHaveLength(2));
  await act(async () => mockReads[1].resolve([protocol('new')]));
  expect(view.result.current.isLoaded).toBe(true);
  expect(view.result.current.rows[0]?.offers[0]?.key).toContain('new');
});
