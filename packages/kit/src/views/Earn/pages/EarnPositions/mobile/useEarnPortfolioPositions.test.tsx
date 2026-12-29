/* eslint-disable import/first */
import {
  StrictMode,
  Suspense,
  startTransition,
  useLayoutEffect,
  useState,
} from 'react';

type IDeferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};

function deferred<T>(): IDeferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type IAccountReadParams = {
  accountId: string;
  networkId: string;
  indexedAccountId: string;
  requireComplete?: boolean;
};

// Every positions read the hook sends, in the order it sent them; the test
// settles them in whatever order the scenario needs.
const reads: IDeferred<IEarnPortfolioPositionsResponse>[] = [];
const accountReads: string[] = [];
const accountReadParams: IAccountReadParams[] = [];
let mockAccountId = 'acc-1';
let mockIndexedAccountId = 'idx-1';
let mockSelectedAddress = 0;
let mockInitialCache: Record<string, unknown> = {};
let mockLatestCache: Record<string, unknown> = {};
let mockNoAssets = false;
let mockDiscoveryFailure = false;
let mockWide = true;
const mockLegacyPortfolio = jest.fn((_options: unknown) => ({}));
let mockAssetReadQueue: Promise<
  { type: string; networkId: string; provider: string }[]
>[] = [];

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getAvailableAssetsV2: () =>
        mockAssetReadQueue.shift() ??
        (mockDiscoveryFailure
          ? Promise.reject(new Error('discovery unavailable'))
          : Promise.resolve(
              mockNoAssets
                ? []
                : [{ type: 'normal', networkId: 'evm--1', provider: 'morpho' }],
            )),
      getEarnAvailableAccountsParams: (params: IAccountReadParams) => {
        accountReads.push(params.accountId);
        accountReadParams.push(params);
        return Promise.resolve([
          { networkId: 'evm--1', accountAddress: params.accountId },
        ]);
      },
      getPortfolioPositions: () => {
        const read = deferred<IEarnPortfolioPositionsResponse>();
        reads.push(read);
        return read.promise;
      },
    },
  },
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: {
      account: {
        id: mockAccountId,
        indexedAccountId: mockIndexedAccountId,
        connectedAddresses: { evm: '0xaaa,0xbbb' },
        selectedAddress: { evm: mockSelectedAddress },
      },
      indexedAccount: { id: mockIndexedAccountId },
    },
  }),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/earn', () => {
  const { useState: useMockState } =
    jest.requireActual<typeof import('react')>('react');
  return {
    useEarnPortfolioPositionsAtom: () => {
      const state = useMockState<Record<string, unknown>>(mockInitialCache);
      mockLatestCache = state[0];
      return state;
    },
  };
});

jest.mock('../../../hooks/useEarnAccountKey', () => ({
  useEarnAccountKey: () => `wallet-${mockAccountId}`,
}));

jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ id: 'usd' }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('../../../hooks/useEarnLayout', () => ({
  ...jest.requireActual<typeof import('../../../hooks/useEarnLayout')>(
    '../../../hooks/useEarnLayout',
  ),
  useIsEarnDesktopDesign: () => mockWide,
}));
jest.mock('../../../hooks/useEarnPortfolio', () => ({
  useEarnPortfolio: (options: unknown) => mockLegacyPortfolio(options),
}));

import { act, render, renderHook } from '@testing-library/react-native';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IEarnPortfolioPositionsResponse } from '@onekeyhq/shared/types/earn/portfolioPositions';

import {
  useEarnHoldingInvestments,
  useEarnHomePortfolio,
} from '../../../hooks/useEarnHomePortfolio';
import { useEarnServerOrderRefresh } from '../../../hooks/useEarnServerOrderRefresh';

import { position as makePosition, token } from './earnPositionModel.fixtures';
import { useEarnPortfolioPositions } from './useEarnPortfolioPositions';

const flush = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

const response = (amount: string): IEarnPortfolioPositionsResponse =>
  ({
    positions: {
      'evm--1': [
        {
          protocol: 'morpho',
          assets: [{ symbol: 'USDC', amount }],
          earn: {
            manage: {
              networkId: 'evm--1',
              provider: 'morpho',
              symbol: 'USDC',
              vault: '0xA',
            },
            symbol: 'USDC',
            vault: '0xA',
          },
        },
      ],
    },
    protocolSummaries: [],
    errors: [],
  }) as unknown as IEarnPortfolioPositionsResponse;

const amountsOf = (merged: IEarnPortfolioPositionsResponse) =>
  Object.values(merged.positions)
    .flat()
    .map((position) => position.assets[0].amount);

describe('useEarnPortfolioPositions read order', () => {
  const originalDesktop = platformEnv.isDesktop;
  const originalNative = platformEnv.isNative;
  afterEach(() => {
    platformEnv.isDesktop = originalDesktop;
    platformEnv.isNative = originalNative;
    mockWide = true;
    mockLegacyPortfolio.mockClear();
  });

  beforeEach(() => {
    reads.length = 0;
    accountReads.length = 0;
    accountReadParams.length = 0;
    mockAccountId = 'acc-1';
    mockIndexedAccountId = 'idx-1';
    mockSelectedAddress = 0;
    mockInitialCache = {};
    mockLatestCache = {};
    mockNoAssets = false;
    mockDiscoveryFailure = false;
    mockAssetReadQueue = [];
  });

  it.each([
    { platform: 'Electron, web and extension', isNative: false, strict: true },
    { platform: 'native', isNative: true, strict: false },
  ])(
    'requires a complete earn account read only off native: $platform',
    async ({ isNative, strict }) => {
      const wasNative = platformEnv.isNative;
      platformEnv.isNative = isNative;
      try {
        const { unmount } = renderHook(() =>
          useEarnPortfolioPositions({ isActive: true }),
        );
        await act(flush);
        unmount();
      } finally {
        platformEnv.isNative = wasNative;
      }
      expect(accountReadParams).toStrictEqual([
        {
          ...(strict && { requireComplete: true }),
          accountId: 'acc-1',
          networkId: getNetworkIdsMap().onekeyall,
          indexedAccountId: 'idx-1',
        },
      ]);
    },
  );

  it('distinguishes a failed first positions read from a successful empty portfolio and clears the error on retry', async () => {
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      reads[0].reject(new Error('provider unavailable'));
      await flush();
    });
    expect(result.current.isLoading).toBe(false);
    expect(result.current.hasError).toBe(true);
    expect(amountsOf(result.current.response)).toEqual([]);
    await act(async () => {
      void result.current.refresh();
      await flush();
    });
    await act(async () => {
      reads[1].resolve({ positions: {}, protocolSummaries: [], errors: [] });
      await flush();
    });
    expect(result.current.hasError).toBe(false);
    expect(amountsOf(result.current.response)).toEqual([]);
  });

  it('retries failed position scopes without replacing the healthy scopes', async () => {
    const assets = ['morpho', 'spark'].map((provider) => ({
      type: 'normal',
      networkId: 'evm--1',
      provider,
    }));
    mockAssetReadQueue = [Promise.resolve(assets), Promise.resolve(assets)];
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      reads[0].resolve(response('11'));
      reads[1].reject(new Error('unavailable'));
      await flush();
    });
    expect(result.current.hasError).toBe(true);
    await act(async () => {
      void result.current.refresh({ failedOnly: true });
      await flush();
    });
    expect(reads).toHaveLength(3);
    expect(amountsOf(result.current.response)).toEqual(['11']);
    await act(async () => {
      reads[2].resolve({ positions: {}, protocolSummaries: [], errors: [] });
      await flush();
    });
    expect(result.current.hasError).toBe(false);
    expect(amountsOf(result.current.response)).toEqual(['11']);
  });

  it('keeps the failed vault read-only, then the whole scope on rejection, until recovery', async () => {
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    const [first] = response('1').positions['evm--1'];
    const [next] = response('2').positions['evm--1'];
    const sibling = { ...next, earn: { ...next.earn, vault: '0xB' } };
    const complete = {
      positions: { 'evm--1': [first, sibling] },
      protocolSummaries: [],
      errors: [],
    };
    await act(async () => {
      reads[0].resolve(complete);
      await flush();
      void result.current.refresh();
      await flush();
    });
    await act(async () => {
      reads[1].resolve({
        ...complete,
        positions: { 'evm--1': [sibling] },
        errors: [{ symbol: 'USDC', vault: '0xa', errorCode: 'UNAVAILABLE' }],
      });
      await flush();
    });
    expect(result.current.readOnlyPositions).toEqual(new Set([first]));
    await act(async () => {
      void result.current.refresh({ failedOnly: true });
      await flush();
      reads[2].reject(new Error('network unavailable'));
      await flush();
    });
    expect(amountsOf(result.current.response).toSorted()).toEqual(['1', '2']);
    expect(result.current.readOnlyPositions).toEqual(new Set([first, sibling]));
    await act(async () => {
      mockDiscoveryFailure = true;
      await result.current.refresh();
      mockDiscoveryFailure = false;
      void result.current.refresh({ failedOnly: true });
      await flush();
    });
    expect(result.current.readOnlyPositions).toEqual(new Set([first, sibling]));
    await act(async () => {
      reads[3].resolve(complete);
      await flush();
    });
    expect(result.current.readOnlyPositions.size).toBe(0);
  });

  it.each(['healthy', 'removed', 'removed-error'] as const)(
    'preserves a healthy sibling refresh and rejects a pruned sibling: %s',
    async (sibling) => {
      const assets = ['morpho', 'spark'].map((provider) => ({
        type: 'normal',
        networkId: 'evm--1',
        provider,
      }));
      const retryAssets = sibling === 'healthy' ? assets : assets.slice(1);
      mockAssetReadQueue = [assets, assets, retryAssets].map((rows) =>
        Promise.resolve(rows),
      );
      const { result } = renderHook(() =>
        useEarnPortfolioPositions({ isActive: true }),
      );
      await act(flush);
      await act(async () => {
        reads[0].resolve(response('cached'));
        reads[1].reject(new Error('unavailable'));
        await flush();
      });
      await act(async () => {
        void result.current.refresh({ provider: 'morpho' });
        await flush();
      });
      expect(reads).toHaveLength(3);
      await act(async () => {
        void result.current.refresh({ failedOnly: true });
        await flush();
      });
      expect(reads).toHaveLength(4);
      await act(async () => {
        reads[3].resolve(response('recovered'));
        await flush();
      });
      await act(async () => {
        if (sibling === 'removed-error') reads[2].reject(new Error('retired'));
        else reads[2].resolve(response('new'));
        await flush();
      });
      expect(amountsOf(result.current.response)).toEqual(
        sibling === 'healthy' ? ['new', 'recovered'] : ['recovered'],
      );
      expect(result.current.hasError).toBe(false);
    },
  );

  it('reports discovery failures without reusing the prior account error', async () => {
    mockDiscoveryFailure = true;
    const { result, rerender } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    expect(result.current.hasError).toBe(true);
    mockDiscoveryFailure = false;
    mockAccountId = 'acc-2';
    mockIndexedAccountId = 'idx-2';
    rerender(undefined);
    expect(result.current.hasError).toBe(false);
    expect(result.current.isLoading).toBe(true);
    await act(flush);
    await act(async () => {
      reads[0].resolve(response('account-b'));
      await flush();
    });
    expect(result.current.hasError).toBe(false);
  });

  it('does not prune a newer failed partial scope using older full discovery', async () => {
    const oldDiscovery =
      deferred<{ type: string; networkId: string; provider: string }[]>();
    mockAssetReadQueue.push(oldDiscovery.promise);
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      void result.current.refresh({ provider: 'morpho' });
      await flush();
    });
    await act(async () => {
      reads[0].reject(new Error('partial scope failed'));
      await flush();
    });
    expect(result.current.hasError).toBe(true);
    await act(async () => {
      oldDiscovery.resolve([]);
      await flush();
    });
    expect(result.current.hasError).toBe(true);
  });

  it('does not treat a partial refresh as a complete replacement for failed full discovery', async () => {
    const fullDiscovery =
      deferred<{ type: string; networkId: string; provider: string }[]>();
    mockAssetReadQueue.push(fullDiscovery.promise);
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      void result.current.refresh({ provider: 'morpho' });
      await flush();
    });
    await act(async () => {
      reads[0].resolve(response('partial'));
      await flush();
    });
    await act(async () => {
      fullDiscovery.reject(new Error('full discovery failed'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['partial']);
    expect(result.current.hasError).toBe(true);
  });

  it('preserves cached positions while a newer partial read is still pending', async () => {
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      reads[0].resolve(response('cached'));
      await flush();
    });
    const oldDiscovery =
      deferred<{ type: string; networkId: string; provider: string }[]>();
    mockAssetReadQueue.push(oldDiscovery.promise);
    await act(async () => {
      void result.current.refresh();
      await flush();
    });
    await act(async () => {
      void result.current.refresh({ provider: 'morpho' });
      await flush();
    });
    expect(reads).toHaveLength(2);
    await act(async () => {
      oldDiscovery.resolve([]);
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['cached']);
    await act(async () => {
      reads[1].reject(new Error('partial scope failed'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['cached']);
    expect(result.current.hasError).toBe(true);
  });

  it('does not end a full initial load when an unrelated partial refresh finishes', async () => {
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    expect(result.current.isLoading).toBe(true);
    await act(async () => {
      await result.current.refresh({ provider: 'not-present' });
    });
    expect(result.current.isLoading).toBe(true);
    await act(async () => {
      reads[0].resolve(response('loaded'));
      await flush();
    });
    expect(result.current.isLoading).toBe(false);
  });

  it('starts one B load when the hidden subtree reveals with a new account', async () => {
    const never = new Promise<never>(() => undefined);
    const observed: {
      committed?: ReturnType<typeof useEarnPortfolioPositions>;
    } = {};
    function Positions({ suspend }: { suspend: boolean }) {
      const flow = useEarnPortfolioPositions({ isActive: true });
      useLayoutEffect(() => {
        observed.committed = flow;
      }, [flow]);
      if (suspend) throw never;
      return null;
    }
    const tree = (suspend: boolean) => (
      <Suspense fallback={null}>
        <Positions suspend={suspend} />
      </Suspense>
    );
    const view = render(tree(false));
    await act(flush);
    await act(async () => {
      reads[0].resolve(response('account-a'));
      await flush();
    });
    view.rerender(tree(true));
    mockAccountId = 'acc-2';
    mockIndexedAccountId = 'idx-2';
    view.rerender(tree(false));
    await act(flush);
    expect(accountReads).toEqual(['acc-1', 'acc-2']);
    expect(
      observed.committed && amountsOf(observed.committed.response),
    ).toEqual([]);
    expect(JSON.stringify(mockLatestCache['wallet-acc-2'] ?? {})).not.toContain(
      'account-a',
    );
    await act(async () => {
      reads[1].resolve(response('account-b'));
      await flush();
    });
    expect(
      observed.committed && amountsOf(observed.committed.response),
    ).toEqual(['account-b']);
    view.unmount();
  });

  it('does not add a reveal refresh to StrictMode effect replay', async () => {
    function Positions() {
      useEarnPortfolioPositions({ isActive: true });
      return null;
    }
    const view = render(
      <StrictMode>
        <Positions />
      </StrictMode>,
    );
    await act(flush);
    expect(accountReads.length).toBeLessThanOrEqual(2);
    view.unmount();
  });

  it('does not seed an empty B result with hidden account A rows', async () => {
    const never = new Promise<never>(() => undefined);
    const observed: {
      committed?: ReturnType<typeof useEarnPortfolioPositions>;
    } = {};
    function Positions({ suspend }: { suspend: boolean }) {
      const flow = useEarnPortfolioPositions({ isActive: true });
      useLayoutEffect(() => {
        observed.committed = flow;
      }, [flow]);
      if (suspend) throw never;
      return null;
    }
    const tree = (suspend: boolean) => (
      <Suspense fallback={null}>
        <Positions suspend={suspend} />
      </Suspense>
    );
    mockAccountId = 'acc-2';
    mockIndexedAccountId = 'idx-2';
    const view = render(tree(false));
    await act(flush);
    await act(async () => {
      reads[0].resolve(response('cached-b'));
      await flush();
    });
    mockAccountId = 'acc-1';
    mockIndexedAccountId = 'idx-1';
    view.rerender(tree(false));
    await act(flush);
    await act(async () => {
      reads[1].resolve(response('account-a'));
      await flush();
    });
    view.rerender(tree(true));
    mockAccountId = 'acc-2';
    mockIndexedAccountId = 'idx-2';
    mockNoAssets = true;
    view.rerender(tree(false));
    await act(flush);
    expect(
      observed.committed && amountsOf(observed.committed.response),
    ).toEqual([]);
    expect(observed.committed?.isLoading).toBe(false);
    expect(JSON.stringify(mockLatestCache['wallet-acc-2'] ?? {})).not.toContain(
      'account-a',
    );
    expect(accountReads).toEqual(['acc-2', 'acc-1', 'acc-2']);
    view.unmount();
  });

  it('restarts a read lost while an already mounted Suspense subtree is hidden', async () => {
    const never = new Promise<never>(() => undefined);
    const observed: {
      committed?: ReturnType<typeof useEarnPortfolioPositions>;
      hidden: boolean;
    } = { hidden: false };

    function Positions({ suspend }: { suspend: boolean }) {
      const flow = useEarnPortfolioPositions({ isActive: true });
      useLayoutEffect(() => {
        observed.committed = flow;
        observed.hidden = false;
        return () => {
          observed.hidden = true;
        };
      }, [flow]);
      if (suspend) throw never;
      return null;
    }
    const tree = (suspend: boolean) => (
      <Suspense fallback={null}>
        <Positions suspend={suspend} />
      </Suspense>
    );
    const view = render(tree(false));
    await act(flush);
    expect(reads).toHaveLength(1);
    expect(observed.committed?.isLoading).toBe(true);

    view.rerender(tree(true));
    expect(observed.hidden).toBe(true);
    await act(async () => {
      reads[0].resolve(response('hidden'));
      await flush();
    });
    view.rerender(tree(false));
    await act(flush);
    expect(reads).toHaveLength(2);
    expect(
      observed.committed && amountsOf(observed.committed.response),
    ).toEqual([]);
    expect(observed.committed?.isLoading).toBe(true);

    await act(async () => {
      reads[1].resolve(response('restored'));
      await flush();
    });
    expect(
      observed.committed && amountsOf(observed.committed.response),
    ).toEqual(['restored']);
    expect(observed.committed?.isLoading).toBe(false);
    view.unmount();
  });

  it('keeps cached rows visible while restarting a read on reveal', async () => {
    const never = new Promise<never>(() => undefined);
    let committed: ReturnType<typeof useEarnPortfolioPositions> | undefined;
    function Positions({ suspend }: { suspend: boolean }) {
      const flow = useEarnPortfolioPositions({ isActive: true });
      useLayoutEffect(() => {
        committed = flow;
      }, [flow]);
      if (suspend) throw never;
      return null;
    }
    const tree = (suspend: boolean) => (
      <Suspense fallback={null}>
        <Positions suspend={suspend} />
      </Suspense>
    );
    const view = render(tree(false));
    await act(flush);
    await act(async () => {
      reads[0].resolve(response('cached'));
      await flush();
    });
    await act(async () => {
      void committed?.refresh({ provider: 'morpho' });
      await flush();
    });
    expect(reads).toHaveLength(2);
    view.rerender(tree(true));
    await act(async () => {
      reads[1].resolve(response('while-hidden'));
      await flush();
    });
    view.rerender(tree(false));
    await act(flush);
    expect(reads).toHaveLength(3);
    expect(committed && amountsOf(committed.response)).toEqual(['cached']);
    expect(committed?.isLoading).toBe(false);
    await act(async () => {
      reads[2].resolve(response('fresh'));
      await flush();
    });
    expect(committed && amountsOf(committed.response)).toEqual(['fresh']);
    view.unmount();
  });

  it('does not publish or restart a read after actual unmount', async () => {
    const view = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    const refresh = view.result.current.refresh;
    view.unmount();
    await act(async () => {
      reads[0].resolve(response('after-unmount'));
      await refresh();
      await flush();
    });
    expect(reads).toHaveLength(1);
    expect(mockLatestCache).toEqual({});
  });

  it('keeps the committed account read current when another account render suspends', async () => {
    const never = new Promise<never>(() => undefined);
    let switchAccount: (value: string) => void = () => undefined;
    const observed: {
      committed?: ReturnType<typeof useEarnPortfolioPositions>;
    } = {};
    let suspended = 0;

    function Positions() {
      const [selected, setSelected] = useState('acc-1');
      switchAccount = setSelected;
      mockAccountId = selected;
      const flow = useEarnPortfolioPositions({ isActive: true });
      useLayoutEffect(() => {
        observed.committed = flow;
      }, [flow]);
      if (selected === 'acc-2') {
        suspended += 1;
        throw never;
      }
      return null;
    }

    const view = render(
      <Suspense fallback={null}>
        <Positions />
      </Suspense>,
    );
    await act(flush);
    expect(reads).toHaveLength(1);
    const accountA = observed.committed;
    await act(async () => {
      startTransition(() => switchAccount('acc-2'));
    });
    expect(suspended).toBeGreaterThan(0);
    expect(observed.committed).toBe(accountA);

    await act(async () => {
      void accountA?.refresh({ provider: 'morpho' });
      await flush();
    });
    expect(reads).toHaveLength(2);

    await act(async () => {
      reads[0].resolve(response('account-a'));
      reads[1].resolve(response('account-a'));
      await flush();
    });
    expect(
      observed.committed?.response.positions['evm--1']?.[0]?.assets[0]?.amount,
    ).toBe('account-a');
    expect(observed.committed?.isLoading).toBe(false);
    expect(mockLatestCache).toMatchObject({
      'wallet-acc-1': { scopes: expect.any(Object) },
    });
    expect(mockLatestCache['wallet-acc-2']).toBeUndefined();
    expect(JSON.stringify(mockLatestCache)).toContain('account-a');
    view.unmount();
  });

  it('rejects an old A request and refresh after committed A to B to A switches', async () => {
    const { result, rerender } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    const oldRefresh = result.current.refresh;

    mockAccountId = 'acc-2';
    mockIndexedAccountId = 'idx-2';
    rerender(undefined);
    await act(flush);
    mockAccountId = 'acc-1';
    mockIndexedAccountId = 'idx-1';
    rerender(undefined);
    await act(flush);
    expect(reads).toHaveLength(3);

    await act(async () => {
      void oldRefresh({ provider: 'morpho' });
      reads[0].resolve(response('old-a'));
      reads[1].resolve(response('old-b'));
      await flush();
    });
    expect(reads).toHaveLength(3);
    expect(amountsOf(result.current.response)).toEqual([]);
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      reads[2].resolve(response('current-a'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['current-a']);
    expect(result.current.isLoading).toBe(false);
  });

  it('replaces cached positions when an external wallet changes its selected address', async () => {
    const { result, rerender } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      reads[0].resolve(response('address-a'));
      await flush();
    });
    const refreshFromAddressA = result.current.refresh;
    mockSelectedAddress = 1;
    rerender(undefined);
    expect(amountsOf(result.current.response)).toEqual([]);
    await act(flush);
    expect(reads).toHaveLength(2);
    await act(async () => {
      reads[1].resolve(response('address-b'));
      await flush();
    });
    await act(async () => {
      void refreshFromAddressA({ provider: 'morpho' });
      await flush();
    });
    expect(reads).toHaveLength(2);
    expect(amountsOf(result.current.response)).toEqual(['address-b']);

    rerender(undefined);
    await act(flush);
    expect(reads).toHaveLength(2);

    mockSelectedAddress = 0;
    rerender(undefined);
    expect(amountsOf(result.current.response)).toEqual([]);
    await act(flush);
    expect(reads).toHaveLength(3);
  });

  it('does not show a legacy cache bucket without a matching address scope', async () => {
    mockInitialCache = { 'wallet-acc-1': { legacy: response('legacy') } };
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    expect(amountsOf(result.current.response)).toEqual([]);
    await act(flush);
    expect(reads).toHaveLength(1);
  });

  it('retries only the failed vault channel, while a manual refresh reads every channel', async () => {
    const assets = ['morpho', 'pendle'].map((provider) => ({
      type: 'normal',
      networkId: 'evm--1',
      provider,
    }));
    mockAssetReadQueue = [Promise.resolve(assets), Promise.resolve(assets)];
    const view = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true, sharedCurrency: 'usd' }),
    );
    await act(flush);
    const requestedScopes = [
      { provider: 'morpho', networkId: 'evm--1' },
      { provider: 'pendle', networkId: 'evm--1' },
    ];
    expect(Object.values(mockLatestCache)[0]).toMatchObject({
      requestedScopes,
    });
    await act(async () => {
      reads[0].resolve(response('10'));
      await flush();
    });
    expect(Object.values(mockLatestCache)[0]).toMatchObject({
      requestedScopes,
    });
    await act(async () => {
      reads[1].resolve({
        positions: {},
        protocolSummaries: [],
        errors: [{ symbol: 'USDe', vault: '0xabc', errorCode: 'failed' }],
      });
      await flush();
    });
    await act(async () => {
      void view.result.current.refresh({ failedOnly: true });
      await flush();
    });
    expect(reads).toHaveLength(3);
    expect(accountReads).toHaveLength(1);
    await act(async () => {
      reads[2].resolve({ positions: {}, protocolSummaries: [], errors: [] });
      await flush();
    });
    expect(view.result.current.response.errors).toHaveLength(0);
    expect(amountsOf(view.result.current.response)).toEqual(['10']);
    await act(async () => {
      void view.result.current.refresh();
      await flush();
    });
    expect(reads).toHaveLength(5);
    expect(accountReads).toHaveLength(2);
    view.unmount();
  });

  it('keeps an active shared read when a hidden sibling receives a refresh', async () => {
    const active = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true, sharedCurrency: 'usd' }),
    );
    await act(flush);
    mockInitialCache = mockLatestCache;
    const hidden = renderHook(() =>
      useEarnPortfolioPositions({ isActive: false, sharedCurrency: 'usd' }),
    );
    await act(async () => {
      await hidden.result.current.refresh({ provider: 'morpho' });
      reads[0].resolve(response('42'));
      await flush();
    });
    expect(accountReads).toHaveLength(1);
    expect(reads).toHaveLength(1);
    expect(amountsOf(active.result.current.response)).toEqual(['42']);
    hidden.unmount();
    active.unmount();
  });

  it('pauses shared fan-out and ignores retained callbacks on blur', async () => {
    const assets = Array.from({ length: 9 }, (_, index) => ({
      type: 'normal',
      networkId: 'evm--1',
      provider: `provider-${index}`,
    }));
    mockAssetReadQueue = [Promise.resolve(assets)];
    const view = renderHook(
      (isActive: boolean) =>
        useEarnPortfolioPositions({ isActive, sharedCurrency: 'usd' }),
      { initialProps: true },
    );
    await act(flush);
    const oldRefresh = view.result.current.refresh;
    expect(reads).toHaveLength(8);
    view.rerender(false);
    await act(async () => {
      reads.forEach((read, i) => read.resolve(response(String(i))));
      void oldRefresh();
      await flush();
    });
    expect(accountReads).toHaveLength(1);
    expect(reads).toHaveLength(8);
    expect(amountsOf(view.result.current.response)).toEqual([]);
    view.rerender(true);
    await act(flush);
    expect(reads).toHaveLength(9);
    expect(amountsOf(view.result.current.response).toSorted()).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
    ]);
    view.unmount();
  });

  it.each([
    'failed',
    'partial',
    'settled',
    'expired',
    'currency',
    'manual',
    'account',
  ] as const)(
    'reads again on return after shared scope invalidation (%s)',
    async (reason) => {
      const view = renderHook(
        ({ active, currency }: { active: boolean; currency: string }) =>
          useEarnPortfolioPositions({
            isActive: active,
            sharedCurrency: currency,
          }),
        { initialProps: { active: true, currency: 'usd' } },
      );
      await act(flush);
      view.rerender({ active: false, currency: 'usd' });
      await act(async () => {
        if (reason === 'failed') reads[0].reject(new Error('offline'));
        else if (reason === 'partial')
          reads[0].resolve({
            ...response('old'),
            errors: [{ symbol: 'USDC', vault: '0xA', errorCode: 'failed' }],
          });
        else reads[0].resolve(response('old'));
        await flush();
      });
      if (reason === 'manual') {
        appEventBus.emit(EAppEventBusNames.AccountDataUpdate, {
          isManualRefresh: true,
          refreshSource: 'home-header',
        });
      }
      if (reason === 'account') {
        appEventBus.emit(EAppEventBusNames.AccountUpdate, {
          isAccountDataChanged: true,
        });
      }
      if (reason === 'settled') {
        appEventBus.emit(EAppEventBusNames.EarnServerOrderSettled, {
          accountId: 'acc-1',
          indexedAccountId: 'idx-1',
          provider: 'morpho',
          networkId: 'evm--1',
          orderId: 'settled-order',
          status: 'success',
        });
      }
      const clock =
        reason === 'expired'
          ? jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 21_000)
          : undefined;
      try {
        view.rerender({
          active: true,
          currency: reason === 'currency' ? 'eur' : 'usd',
        });
        await act(flush);
        expect(reads).toHaveLength(2);
        expect(amountsOf(view.result.current.response)).toEqual([]);
        await act(async () => {
          reads[1].resolve(response('new'));
          await flush();
        });
        expect(amountsOf(view.result.current.response)).toEqual(['new']);
      } finally {
        clock?.mockRestore();
        view.unmount();
      }
    },
  );

  it('keeps a shared partial seed pending without reloading the completed source', async () => {
    const assets = ['morpho', 'pendle'].map((provider) => ({
      type: 'normal',
      networkId: 'evm--1',
      provider,
      symbol: 'USDC',
    }));
    mockAssetReadQueue = [Promise.resolve(assets)];
    const open = () =>
      renderHook(() =>
        useEarnPortfolioPositions({ isActive: true, sharedCurrency: 'usd' }),
      );
    const first = open();
    await act(flush);
    await act(async () => {
      reads[0].resolve(response('10'));
      await flush();
    });
    mockInitialCache = mockLatestCache;
    const second = open();
    expect(amountsOf(second.result.current.response)).toEqual(['10']);
    expect(second.result.current.isLoading).toBe(true);
    await act(flush);
    expect(reads).toHaveLength(2);
    await act(async () => {
      reads[1].resolve({
        positions: {},
        protocolSummaries: [],
        errors: [{ symbol: 'USDC', vault: '0xB', errorCode: 'INTERNAL_ERROR' }],
      });
      await flush();
    });
    expect(second.result.current.isLoading).toBe(false);
    expect(second.result.current.hasIncompletePrincipal).toBe(true);
    expect(second.result.current.hasError).toBe(false);
    first.unmount();
    second.unmount();
  });

  it('shares wide discovery, includes airdrop-only scopes and isolates currency', async () => {
    const assets = [
      { type: 'normal', networkId: 'evm--1', provider: 'morpho' },
      { type: 'airdrop', networkId: 'evm--1', provider: 'morpho' },
      { type: 'airdrop', networkId: 'evm--1', provider: 'lista' },
    ];
    mockAssetReadQueue = [Promise.resolve(assets), Promise.resolve(assets)];
    const open = (sharedCurrency: string) =>
      renderHook(() =>
        useEarnPortfolioPositions({ isActive: true, sharedCurrency }),
      );
    const home = open('usd');
    await act(flush);
    expect(reads).toHaveLength(2);
    expect(home.result.current.positionAssets).toEqual(assets);
    await act(async () => {
      reads.forEach((read) =>
        read.resolve({ positions: {}, protocolSummaries: [], errors: [] }),
      );
      await flush();
    });
    mockInitialCache = mockLatestCache;
    home.unmount();
    const portfolio = open('usd');
    await act(flush);
    expect(accountReads).toHaveLength(1);
    expect(reads).toHaveLength(2);
    portfolio.unmount();
    const eur = open('eur');
    await act(flush);
    expect(accountReads).toHaveLength(2);
    expect(reads).toHaveLength(4);
    eur.unmount();
  });

  it('does not reread 21 complete scopes on reopen, while explicit refresh bypasses them', async () => {
    const assets = Array.from({ length: 21 }, (_, index) => ({
      type: 'normal',
      networkId: 'evm--1',
      provider: `provider-${index}`,
    }));
    mockAssetReadQueue = [assets, assets, assets].map((rows) =>
      Promise.resolve(rows),
    );
    const first = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    for (const offset of [0, 8, 16]) {
      await act(async () => {
        await flush();
        reads.slice(offset, offset + 8).forEach((read) => {
          read.resolve({ positions: {}, protocolSummaries: [], errors: [] });
        });
        await flush();
      });
    }
    expect(reads).toHaveLength(21);
    expect(first.result.current.hasError).toBe(false);
    mockInitialCache = mockLatestCache;
    first.unmount();

    const reopened = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    expect(accountReads).toHaveLength(2);
    expect(reads).toHaveLength(21);
    expect(reopened.result.current.isLoading).toBe(false);
    expect(reopened.result.current.hasError).toBe(false);

    await act(async () => {
      void reopened.result.current.refresh();
      await flush();
    });
    expect(reads).toHaveLength(29);
    reopened.unmount();
  });

  it('coalesces a position scope still reading when the page is reopened', async () => {
    const first = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    mockInitialCache = mockLatestCache;
    first.unmount();
    const reopened = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    expect(reads).toHaveLength(1);
    await act(async () => {
      reads[0].resolve(response('complete'));
      await flush();
    });
    expect(amountsOf(reopened.result.current.response)).toEqual(['complete']);
  });

  it.each(['expiry', 'settlement'] as const)(
    'revalidates complete scopes on reopen after %s',
    async (reason) => {
      const first = renderHook(() =>
        useEarnPortfolioPositions({ isActive: true }),
      );
      await act(flush);
      await act(async () => {
        reads[0].resolve(response('cached'));
        await flush();
      });
      mockInitialCache = mockLatestCache;
      first.unmount();

      const now = Date.now();
      const clock =
        reason === 'expiry'
          ? jest.spyOn(Date, 'now').mockReturnValue(now + 21_000)
          : undefined;
      try {
        if (reason === 'settlement') {
          appEventBus.emit(EAppEventBusNames.EarnServerOrderSettled, {
            accountId: 'acc-1',
            indexedAccountId: 'idx-1',
            provider: 'morpho',
            networkId: 'evm--1',
            orderId: 'settled-order',
            status: 'success',
          });
        }
        const reopened = renderHook(() =>
          useEarnPortfolioPositions({ isActive: true }),
        );
        await act(flush);
        expect(reads).toHaveLength(2);
        expect(amountsOf(reopened.result.current.response)).toEqual(['cached']);
      } finally {
        clock?.mockRestore();
      }
    },
  );

  it('does not let a retained account A refresh publish into account B', async () => {
    const { result, rerender } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      reads[0].resolve(response('account-a'));
      await flush();
    });
    const refreshFromAccountA = result.current.refresh;

    mockAccountId = 'acc-2';
    mockIndexedAccountId = 'idx-2';
    rerender(undefined);
    await act(flush);
    await act(async () => {
      reads[1].resolve(response('account-b'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['account-b']);

    await act(async () => {
      void refreshFromAccountA({ provider: 'morpho' });
      await flush();
    });
    expect(reads).toHaveLength(2);

    await act(async () => {
      void result.current.refresh({ provider: 'morpho' });
      await flush();
    });
    await act(async () => {
      reads[2].resolve(response('account-b-updated'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['account-b-updated']);
  });

  it('ignores an account A response that arrives after account B loads', async () => {
    const { result, rerender } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);

    mockAccountId = 'acc-2';
    mockIndexedAccountId = 'idx-2';
    rerender(undefined);
    await act(flush);
    await act(async () => {
      reads[1].resolve(response('account-b'));
      await flush();
    });
    await act(async () => {
      reads[0].resolve(response('account-a-late'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['account-b']);
  });

  it('keeps the current account position if a partial refresh fails', async () => {
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      reads[0].resolve(response('current'));
      await flush();
    });
    await act(async () => {
      void result.current.refresh({ provider: 'morpho' });
      await flush();
    });
    await act(async () => {
      reads[1].reject(new Error('provider unavailable'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['current']);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.hasError).toBe(true);
  });

  it('retains an incomplete status with cached rows after the page remounts', async () => {
    const first = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      reads[0].resolve(response('cached'));
      await flush();
    });
    await act(async () => {
      void first.result.current.refresh({ provider: 'morpho' });
      await flush();
    });
    await act(async () => {
      reads[1].reject(new Error('provider unavailable'));
      await flush();
    });
    mockInitialCache = mockLatestCache;
    first.unmount();
    const second = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    expect(amountsOf(second.result.current.response)).toEqual(['cached']);
    expect(second.result.current.hasError).toBe(true);
    second.unmount();
  });

  // QA 052: the server could not read one vault (Pendle's USDe answered
  // INTERNAL_ERROR for every account). It failed the whole page: an account
  // with nothing in it read "Failed, Retry" in place of its empty state, and
  // Retry read the same answer again
  it('keeps a vault the server could not read to that vault: the page has not failed', async () => {
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      reads[0].resolve({
        ...response('available'),
        errors: [{ vault: '0xB', symbol: 'DAI', errorCode: 'READ_FAILED' }],
      });
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['available']);
    expect(result.current.hasError).toBe(false);
  });

  it('reads an account with nothing in it as empty when one vault could not be read', async () => {
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      reads[0].resolve({
        positions: {},
        protocolSummaries: [],
        errors: [
          { vault: '0x9d39', symbol: 'USDe', errorCode: 'INTERNAL_ERROR' },
        ],
      } as unknown as IEarnPortfolioPositionsResponse);
      await flush();
    });
    expect(result.current.isLoading).toBe(false);
    expect(amountsOf(result.current.response)).toEqual([]);
    expect(result.current.hasError).toBe(false);
    expect(result.current.readOnlyPositions.size).toBe(0);
  });

  it.each([
    { surface: 'native', native: true, desktop: false, wide: false },
    {
      surface: 'narrow web or extension',
      native: false,
      desktop: false,
      wide: false,
    },
  ])(
    'keeps the existing home reader on $surface',
    async ({ native, desktop, wide }) => {
      platformEnv.isNative = native;
      platformEnv.isDesktop = desktop;
      mockWide = wide;
      const view = renderHook(() => useEarnHomePortfolio({ isActive: true }));
      await act(flush);
      expect(mockLegacyPortfolio).toHaveBeenCalledWith({
        isActive: true,
        syncOverview: true,
      });
      expect(accountReads).toHaveLength(0);
      expect(reads).toHaveLength(0);
      expect(view.result.current.positionAssets).toBeUndefined();
      view.unmount();
    },
  );

  it.each([true, false])(
    'keeps wide home usable for a vault error and distinguishes a rejected scope (Electron=%s)',
    async (desktop) => {
      platformEnv.isDesktop = desktop;
      const { result } = renderHook(() =>
        useEarnHomePortfolio({ isActive: true }),
      );
      await act(flush);
      expect(result.current.principalRead).toBe('pending');
      expect(mockLegacyPortfolio).toHaveBeenCalledWith({
        isActive: false,
        syncOverview: false,
      });
      const live = makePosition({
        networkId: 'evm--1',
        chain: 'evm',
        protocol: 'morpho',
        protocolName: 'Morpho',
        category: 'yield',
        groupId: 'live',
        name: 'USDC',
        earn: { symbol: 'USDC', vault: '0xA' },
        assets: [token({ symbol: 'USDC', amount: '10', price: 1 })],
      });
      live.earn.investment.earnings24hFiatValue = '0.004';
      await act(async () => {
        reads[0].resolve({
          positions: { 'evm--1': [live] },
          protocolSummaries: [],
          errors: [
            { vault: '0xB', symbol: 'USDe', errorCode: 'INTERNAL_ERROR' },
          ],
        });
        await flush();
      });
      expect(result.current.principalRead).toBe('complete');
      expect(result.current.earnTotalFiatValue.toFixed()).toBe('10');
      expect(result.current.earnTotalEarnings24hFiatValue.toFixed()).toBe(
        '0.004',
      );
      expect(
        result.current.positionReadState?.('morpho', 'evm--1', 'USDe', '0xB'),
      ).toBe('failed');
      await act(async () => {
        const refresh = result.current.refresh();
        await flush();
        reads[1].reject(new Error('scope unavailable'));
        await refresh;
      });
      expect(result.current.principalRead).toBe('failed');
    },
  );

  const balance = (amount: string) => ({
    positions: {
      'evm--1': [
        makePosition({
          networkId: 'evm--1',
          chain: 'evm',
          protocol: 'morpho',
          protocolName: 'Morpho',
          category: 'yield',
          groupId: 'live',
          name: 'USDC',
          earn: { symbol: 'USDC', vault: '0xA' },
          assets: [token({ symbol: 'USDC', amount, price: 1 })],
        }),
      ],
    },
    protocolSummaries: [],
    errors: [],
  });

  it('keeps one Electron reader across resizes and still refreshes on demand and on settlement', async () => {
    platformEnv.isDesktop = true;
    const view = renderHook(() => useEarnHomePortfolio({ isActive: true }));
    const finish = async (index: number, amount: string) => {
      await act(async () => {
        reads[index].resolve(balance(amount));
        await flush();
      });
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe(amount);
    };
    await act(flush);
    await finish(0, '10');
    const discoveries = accountReads.length;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 21_000);
    try {
      for (const wide of [false, true, false]) {
        mockWide = wide;
        view.rerender({});
        await act(flush);
        expect(view.result.current.hasSettledRead).toBe(true);
        expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10');
        expect(mockLegacyPortfolio).toHaveBeenLastCalledWith({
          isActive: false,
          syncOverview: false,
        });
        expect(accountReads).toHaveLength(discoveries);
        expect(reads).toHaveLength(1);
      }
      await act(async () => {
        void view.result.current.refresh();
        await flush();
      });
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10');
      await finish(1, '25');
      await act(async () => {
        appEventBus.emit(EAppEventBusNames.EarnServerOrderSettled, {
          accountId: 'acc-1',
          indexedAccountId: 'idx-1',
          provider: 'morpho',
          networkId: 'evm--1',
          orderId: 'resize-order',
          status: 'success',
        });
        await flush();
      });
      mockWide = true;
      view.rerender({});
      await finish(2, '32');
      expect(reads).toHaveLength(3);
    } finally {
      clock.mockRestore();
      view.unmount();
    }
  });

  it('projects the Electron holdings page from Home without a second account refresh', async () => {
    platformEnv.isDesktop = true;
    mockWide = false;
    const home = renderHook(() => useEarnHomePortfolio({ isActive: true }));
    await act(flush);
    await act(async () => {
      reads[0].resolve(balance('10'));
      await flush();
    });
    mockInitialCache = mockLatestCache;
    const holdings = renderHook(() => useEarnHoldingInvestments(true, false));
    expect(holdings.result.current[0].totalFiatValue).toBe('10');
    await act(async () => {
      appEventBus.emit(EAppEventBusNames.AccountDataUpdate, {
        isManualRefresh: true,
        refreshSource: 'home-header',
      });
      await flush();
    });
    expect(reads).toHaveLength(2);
    await act(async () => {
      reads[1].resolve(balance('15'));
      await flush();
    });
    expect(home.result.current.earnTotalFiatValue.toFixed()).toBe('15');
    holdings.unmount();
    home.unmount();
  });

  it.each(['success', 'failure', 'refresh', 'newer order'])(
    'waits for the new Electron account when an order replaces an initial read (%s)',
    async (outcome) => {
      platformEnv.isDesktop = true;
      const home = renderHook(() => useEarnHomePortfolio({ isActive: true }));
      await act(flush);
      await act(async () => {
        reads[0].resolve(balance('10'));
        await flush();
      });
      mockAccountId = 'acc-2';
      mockIndexedAccountId = 'idx-2';
      home.rerender(undefined);
      await act(flush);
      expect(home.result.current.hasSettledRead).toBe(false);
      const settle = async (orderId: string) =>
        act(async () => {
          appEventBus.emit(EAppEventBusNames.EarnServerOrderSettled, {
            accountId: 'acc-2',
            indexedAccountId: 'idx-2',
            provider: 'morpho',
            networkId: 'evm--1',
            orderId,
            status: 'success',
          });
          await flush();
        });
      await settle('first');
      expect(reads).toHaveLength(3);
      if (outcome === 'newer order') await settle('second');
      await act(async () => {
        reads[1].resolve(balance('12'));
        await flush();
      });
      expect(home.result.current.hasSettledRead).toBe(false);
      const superseded = outcome === 'refresh' || outcome === 'newer order';
      if (superseded) {
        await act(async () => {
          if (outcome === 'refresh') void home.result.current.refresh();
          await flush();
          reads[3].resolve(balance('31'));
          await flush();
        });
        expect(home.result.current.hasSettledRead).toBe(true);
      }
      await act(async () => {
        if (outcome === 'failure') reads[2].reject(new Error('offline'));
        else reads[2].resolve(balance('25'));
        await flush();
      });
      expect(home.result.current.hasSettledRead).toBe(true);
      if (outcome === 'failure') {
        expect(home.result.current.principalRead).toBe('failed');
      } else {
        expect(home.result.current.earnTotalFiatValue.toFixed()).toBe(
          superseded ? '31' : '25',
        );
      }
      home.unmount();
    },
  );

  it('shares one settlement across mounted Home and Portfolio without reusing a prior order', async () => {
    platformEnv.isDesktop = true;
    mockWide = false;
    const home = renderHook(() => useEarnHomePortfolio({ isActive: true }));
    await act(flush);
    await act(async () => {
      reads[0].resolve(balance('10'));
      await flush();
    });
    mockInitialCache = mockLatestCache;
    const list = renderHook(() => {
      const portfolio = useEarnPortfolioPositions({
        isActive: true,
        sharedCurrency: 'usd',
      });
      useEarnServerOrderRefresh({
        accountId: 'acc-1',
        onRefresh: (order) => {
          void portfolio.refresh(order);
        },
      });
      return portfolio;
    });
    await act(flush);
    expect(reads).toHaveLength(1);
    const settle = async (orderId: string) => {
      await act(async () => {
        appEventBus.emit(EAppEventBusNames.EarnServerOrderSettled, {
          accountId: 'acc-1',
          indexedAccountId: 'idx-1',
          provider: 'morpho',
          networkId: 'evm--1',
          orderId,
          status: 'success',
        });
        await flush();
      });
    };
    await settle('first');
    expect(reads).toHaveLength(2);
    await settle('second');
    expect(reads).toHaveLength(3);
    await act(async () => {
      reads[2].resolve(balance('32'));
      await flush();
      reads[1].resolve(balance('17'));
      await flush();
    });
    expect(home.result.current.earnTotalFiatValue.toFixed()).toBe('32');
    expect(amountsOf(list.result.current.response)).toEqual(['32']);
    list.unmount();
    home.unmount();
  });

  it('waits for the wide web home to revalidate cached principal after narrowing', async () => {
    platformEnv.isDesktop = false;
    const view = renderHook(() => useEarnHomePortfolio({ isActive: true }));
    await act(flush);
    await act(async () => {
      reads[0].resolve(balance('10'));
      await flush();
    });
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10');
    mockWide = false;
    view.rerender({});
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 21_000);
    try {
      mockWide = true;
      view.rerender({});
      await act(flush);
      expect(reads).toHaveLength(2);
      // The cache stays visible for normal reveals. It cannot settle a resize.
      expect(view.result.current.isLoading).toBe(false);
      expect(view.result.current.hasSettledRead).toBe(false);
      await act(async () => {
        reads[1].resolve(balance('25'));
        await flush();
      });
      expect(view.result.current.hasSettledRead).toBe(true);
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('25');
    } finally {
      clock.mockRestore();
      view.unmount();
    }
  });

  it('does not let an older failed scope overwrite a later successful refresh', async () => {
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      void result.current.refresh({ provider: 'morpho' });
      await flush();
    });
    await act(async () => {
      reads[1].resolve(response('new'));
      await flush();
    });
    await act(async () => {
      reads[0].reject(new Error('old failure'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['new']);
    expect(result.current.hasError).toBe(false);
  });

  it('keeps a later failed scope visible when an earlier successful read arrives', async () => {
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      void result.current.refresh({ provider: 'morpho' });
      await flush();
    });
    await act(async () => {
      reads[1].reject(new Error('new failure'));
      await flush();
    });
    await act(async () => {
      reads[0].resolve(response('older'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['older']);
    expect(result.current.hasError).toBe(true);
  });

  // The full load's read of the provider went out before the claim, so its
  // balance predates the claim; it must not replace what the claim's
  // partial read, sent later, has shown.
  it('drops a scope read sent earlier than the one the scope shows', async () => {
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    expect(reads).toHaveLength(1);

    await act(async () => {
      void result.current.refresh({ provider: 'morpho' });
      await flush();
    });
    expect(reads).toHaveLength(2);

    await act(async () => {
      reads[1].resolve(response('after-claim'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['after-claim']);

    await act(async () => {
      reads[0].resolve(response('before-claim'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['after-claim']);
  });

  it('lets a read sent later replace what an earlier read showed, whichever lands first', async () => {
    const { result } = renderHook(() =>
      useEarnPortfolioPositions({ isActive: true }),
    );
    await act(flush);
    await act(async () => {
      void result.current.refresh({ provider: 'morpho' });
      await flush();
    });
    expect(reads).toHaveLength(2);

    await act(async () => {
      reads[0].resolve(response('before-claim'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['before-claim']);

    await act(async () => {
      reads[1].resolve(response('after-claim'));
      await flush();
    });
    expect(amountsOf(result.current.response)).toEqual(['after-claim']);
    expect(result.current.isLoading).toBe(false);
  });
});
