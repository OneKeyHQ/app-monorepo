/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import { EthereumSUSDe } from '@onekeyhq/shared/src/consts/addresses';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IEarnAccountTokenResponse,
  IEarnInvestmentItemV2,
  IEarnPortfolioInvestment,
} from '@onekeyhq/shared/types/staking';

import { useEarnPortfolio } from './useEarnPortfolio';

let mockAccount = { id: 'a', address: 'address-a' };
const mockListeners = new Map<string, Set<(payload?: unknown) => void>>();
const mockStaking = {
  getAvailableAssetsV2: jest.fn(),
  getEarnAvailableAccountsParams: jest.fn(),
  fetchInvestmentBatchDetail: jest.fn(),
  fetchInvestmentDetailV2: jest.fn(),
  fetchAirdropInvestmentDetail: jest.fn(),
};
const mockSetCache = jest.fn();
let mockEarnAccounts: Record<string, IEarnAccountTokenResponse> = {};
let mockCache: Record<
  string,
  {
    accountScope: string;
    investments: IEarnPortfolioInvestment[];
    principalRead?: 'complete' | 'failed' | 'airdropIncomplete';
  }
> = {};
const mockActions = {
  current: { getEarnAccount: jest.fn(), updateEarnAccounts: jest.fn() },
};

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

jest.mock('@onekeyhq/components', () => {
  const { useDeferredPromise } = jest.requireActual<
    typeof import('../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../components/src/hooks/useDeferredPromise');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    get serviceStaking() {
      return mockStaking;
    },
  },
}));
jest.mock('@onekeyhq/shared/src/config/networkIds', () => ({
  getNetworkIdsMap: () => ({ onekeyall: 'onekeyall' }),
}));
jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    AccountDataUpdate: 'AccountDataUpdate',
    AccountUpdate: 'AccountUpdate',
  },
  appEventBus: {
    on: (name: string, listener: (payload?: unknown) => void) => {
      const listeners = mockListeners.get(name) ?? new Set();
      listeners.add(listener);
      mockListeners.set(name, listeners);
    },
    off: (name: string, listener: (payload?: unknown) => void) =>
      mockListeners.get(name)?.delete(listener),
  },
}));
jest.mock('@onekeyhq/shared/types/earn/earnProvider.constants', () => ({
  earnTestnetNetworkIds: [],
}));
jest.mock('../../../states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { account: mockAccount } }),
}));
jest.mock('../../../states/jotai/contexts/earn', () => ({
  useEarnActions: () => mockActions,
  useEarnAtom: () => [{ earnAccount: mockEarnAccounts }],
  useEarnPortfolioInvestmentsAtom: () => [mockCache, mockSetCache],
}));
jest.mock('./useEarnAccountKey', () => ({
  useEarnAccountKey: () => mockAccount.id,
}));

function investment(value: string): IEarnInvestmentItemV2 {
  return {
    protocol: {
      symbol: 'ETH',
      vault: 'vault',
      providerDetail: { code: 'pendle', name: 'Pendle', logoURI: '' },
    },
    network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
    totalFiatValue: value,
    earnings24hFiatValue: '0',
    assets: [
      {
        token: { info: { symbol: 'ETH', logoURI: '' } },
        deposit: { title: { text: 'Deposit' }, description: { text: value } },
        earnings24h: { title: { text: 'Earnings' } },
        rewardAssets: [],
        assetsStatus: [],
        buttons: [],
      },
    ],
  };
}

describe('desktop Earn portfolio account ownership', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockListeners.clear();
    mockAccount = { id: 'a', address: 'address-a' };
    mockEarnAccounts = {};
    mockCache = {};
    mockActions.current.getEarnAccount.mockImplementation(
      (key: string) => mockEarnAccounts[key],
    );
    mockActions.current.updateEarnAccounts.mockImplementation(
      ({
        key,
        earnAccount,
      }: {
        key: string;
        earnAccount: IEarnAccountTokenResponse;
      }) => {
        mockEarnAccounts = { ...mockEarnAccounts, [key]: earnAccount };
      },
    );
    mockSetCache.mockImplementation(
      (update: (previous: typeof mockCache) => typeof mockCache) => {
        mockCache = update(mockCache);
      },
    );
    mockStaking.getAvailableAssetsV2.mockResolvedValue([
      {
        type: 'normal',
        networkId: 'evm--1',
        provider: 'pendle',
        symbol: 'ETH',
        vault: 'vault',
        enableBatch: true,
      },
    ]);
    mockStaking.getEarnAvailableAccountsParams.mockImplementation(
      async ({ accountId }: { accountId: string }) => {
        let accountAddress = 'address-b';
        if (accountId === 'a') {
          accountAddress =
            mockAccount.id === 'a' ? mockAccount.address : 'address-a';
        }
        return [{ networkId: 'evm--1', accountAddress }];
      },
    );
    mockStaking.fetchInvestmentBatchDetail.mockImplementation(
      async ({ accountAddress }: { accountAddress: string }) => ({
        items: [investment(accountAddress === 'address-a' ? '10' : '20')],
        errors: [],
      }),
    );
  });

  it.each(['single', 'batch'] as const)(
    'paints positions from the other source while every %s request is stalled',
    async (slowSource) => {
      const networks = Array.from({ length: 8 }, (_, i) => `evm--${i + 1}`);
      mockStaking.getEarnAvailableAccountsParams.mockResolvedValue(
        networks.map((networkId) => ({
          networkId,
          accountAddress: 'address-a',
        })),
      );
      mockStaking.getAvailableAssetsV2.mockResolvedValue(
        networks.flatMap((networkId) =>
          [false, true].map((enableBatch) => ({
            type: 'normal',
            networkId,
            provider: 'pendle',
            symbol: 'ETH',
            vault: enableBatch ? 'vault' : 'single',
            enableBatch,
          })),
        ),
      );
      const blocked = Promise.withResolvers<void>();
      let active = 0;
      let peak = 0;
      const read = async (source: 'single' | 'batch', networkId: string) => {
        active += 1;
        peak = Math.max(peak, active);
        if (source === slowSource) await blocked.promise;
        const item = investment(source === 'batch' ? '10' : '20');
        item.earnings24hFiatValue = source === 'batch' ? '0.03' : '0.02';
        item.network.networkId = networkId;
        item.protocol.vault = source === 'single' ? 'single' : 'vault';
        active -= 1;
        return item;
      };
      mockStaking.fetchInvestmentDetailV2.mockImplementation(
        ({ networkId }: { networkId: string }) => read('single', networkId),
      );
      mockStaking.fetchInvestmentBatchDetail.mockImplementation(
        async ({ networkId }: { networkId: string }) => ({
          items: [await read('batch', networkId)],
          errors: [],
        }),
      );
      const fast =
        slowSource === 'single'
          ? mockStaking.fetchInvestmentBatchDetail
          : mockStaking.fetchInvestmentDetailV2;
      const view = renderHook(() => useEarnPortfolio());
      try {
        await waitFor(() => expect(fast).toHaveBeenCalledTimes(8));
        await waitFor(() =>
          expect(view.result.current.investments.length).toBeGreaterThan(0),
        );
        await waitFor(() =>
          expect(view.result.current.investments[0].earnings24hFiatValue).toBe(
            slowSource === 'single' ? '0.24' : '0.16',
          ),
        );
        expect(view.result.current.principalRead).toBe('pending');
        expect(view.result.current.isSettled).toBe(false);
        expect(mockCache.a?.principalRead).toBeUndefined();
        expect(peak).toBe(6);
        expect(active).toBe(6);
        await act(async () => blocked.resolve());
        await waitFor(() =>
          expect(view.result.current.principalRead).toBe('complete'),
        );
        expect(
          view.result.current.earnTotalEarnings24hFiatValue.toFixed(),
        ).toBe('0.4');
        expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('240');
      } finally {
        await act(async () => blocked.resolve());
        view.unmount();
      }
    },
  );

  it.each(['catalog', 'single', 'batch', 'batch item'] as const)(
    'requires a successful full principal read after a cold %s failure',
    async (failure) => {
      const asset = {
        type: 'normal',
        networkId: 'evm--1',
        provider: 'pendle',
        symbol: 'ETH',
        vault: 'vault',
        enableBatch: failure !== 'single',
      };
      mockStaking.getAvailableAssetsV2.mockResolvedValue([asset]);
      if (failure === 'catalog')
        mockStaking.getAvailableAssetsV2.mockRejectedValueOnce(
          new Error('catalog'),
        );
      if (failure === 'single')
        mockStaking.fetchInvestmentDetailV2
          .mockRejectedValueOnce(new Error('single'))
          .mockResolvedValue(investment('10'));
      if (failure === 'batch')
        mockStaking.fetchInvestmentBatchDetail.mockRejectedValueOnce(
          new Error('batch'),
        );
      if (failure === 'batch item')
        mockStaking.fetchInvestmentBatchDetail.mockResolvedValueOnce({
          items: [],
          errors: [{ symbol: 'ETH', vault: 'vault' }],
        });
      const view = renderHook(() => useEarnPortfolio());
      await waitFor(() =>
        expect(view.result.current.principalRead).toBe('failed'),
      );
      expect(view.result.current.isSettled).toBe(true);
      expect(mockCache.a?.principalRead).not.toBe('complete');
      await act(async () =>
        view.result.current.refresh({ provider: 'pendle' }),
      );
      expect(view.result.current.principalRead).toBe('failed');
      await act(async () => view.result.current.refresh());
      expect(view.result.current.principalRead).toBe('complete');
      expect(mockCache.a?.principalRead).toBe('complete');
      view.unmount();
    },
  );

  it('loads once on narrow activation after a retained desktop home reconnects effects', async () => {
    const view = renderHook(
      ({ wide }) => useEarnPortfolio({ isActive: !wide, syncOverview: !wide }),
      { initialProps: { wide: true }, reactStrictMode: true },
    );
    expect(mockStaking.getAvailableAssetsV2).not.toHaveBeenCalled();
    view.rerender({ wide: false });
    await waitFor(() => expect(view.result.current.isSettled).toBe(true));
    expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(1);
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10');
    view.unmount();
  });

  it('revalidates a recent narrow read after a wide session changed the holdings', async () => {
    const view = renderHook(
      ({ wide }) => useEarnPortfolio({ isActive: !wide, syncOverview: !wide }),
      { initialProps: { wide: false } },
    );
    await waitFor(() =>
      expect(view.result.current.principalRead).toBe('complete'),
    );
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10');
    view.rerender({ wide: true });
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValueOnce({
      items: [investment('25')],
      errors: [],
    });
    view.rerender({ wide: false });
    // Cached rows from the previous narrow session cannot settle this read.
    expect(view.result.current.isSettled).toBe(false);
    expect(view.result.current.principalRead).toBe('pending');
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('25'),
    );
    expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it('retires the narrow request still discovering assets when the layout widens', async () => {
    const assets = Promise.withResolvers<[]>();
    mockStaking.getAvailableAssetsV2.mockReturnValueOnce(assets.promise);
    const view = renderHook(
      ({ wide }) => useEarnPortfolio({ isActive: !wide, syncOverview: !wide }),
      { initialProps: { wide: false } },
    );
    await waitFor(() =>
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(1),
    );
    view.rerender({ wide: true });
    await act(async () => assets.resolve([]));
    expect(mockActions.current.updateEarnAccounts).not.toHaveBeenCalled();
    expect(mockSetCache).not.toHaveBeenCalled();
    view.rerender({ wide: false });
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it('starts one automatic request when Earn becomes active', async () => {
    let resolveAssets = () => {};
    mockStaking.getAvailableAssetsV2.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAssets = () => resolve([]);
      }),
    );
    const view = renderHook(({ isActive }) => useEarnPortfolio({ isActive }), {
      initialProps: { isActive: false },
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockStaking.getAvailableAssetsV2).not.toHaveBeenCalled();

    view.rerender({ isActive: true });
    await waitFor(() =>
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(1),
    );
    expect(mockStaking.getEarnAvailableAccountsParams).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveAssets();
    });
    view.unmount();
  });

  it('requires a complete account read on web but not on native', async () => {
    const readAccounts = async () => {
      mockCache = {};
      mockEarnAccounts = {};
      mockStaking.getEarnAvailableAccountsParams.mockClear();
      const view = renderHook(() => useEarnPortfolio());
      await waitFor(() =>
        expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
      );
      view.unmount();
    };
    await readAccounts();
    expect(mockStaking.getEarnAvailableAccountsParams).toHaveBeenCalledWith(
      expect.objectContaining({ requireComplete: true }),
    );
    platformEnv.isNative = true;
    try {
      await readAccounts();
      expect(mockStaking.getEarnAvailableAccountsParams).toHaveBeenCalled();
      expect(
        mockStaking.getEarnAvailableAccountsParams,
      ).not.toHaveBeenCalledWith(
        expect.objectContaining({ requireComplete: true }),
      );
    } finally {
      platformEnv.isNative = false;
    }
  });

  it('keeps manual refresh independent of an in-flight automatic request', async () => {
    let resolveAssets = () => {};
    mockStaking.getAvailableAssetsV2.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAssets = () => resolve([]);
      }),
    );
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(1),
    );
    await act(async () => {
      await view.result.current.refresh({ provider: 'pendle' });
    });
    expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(2);
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10');
    await act(async () => resolveAssets());
    view.unmount();
  });

  it('keeps account event refresh independent of an in-flight automatic request', async () => {
    let resolveAssets = () => {};
    mockStaking.getAvailableAssetsV2.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAssets = () => resolve([]);
      }),
    );
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(1),
    );
    act(() => {
      mockListeners.get('AccountUpdate')?.forEach((listener) => listener());
    });
    await waitFor(() =>
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(2),
    );
    await act(async () => resolveAssets());
    view.unmount();
  });

  it('ignores an account rename but reloads when account data changes', async () => {
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(1);
    const emit = (name: string, payload?: unknown) =>
      act(async () => {
        mockListeners.get(name)?.forEach((listener) => listener(payload));
      });

    await emit('AccountUpdate', { isAccountDataChanged: false });
    expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(1);
    expect(mockStaking.getEarnAvailableAccountsParams).toHaveBeenCalledTimes(1);

    await emit('AccountUpdate', { isAccountDataChanged: true });
    await waitFor(() =>
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(2),
    );
    await emit('AccountDataUpdate');
    await waitFor(() =>
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(3),
    );
    view.unmount();
  });

  it('skips the queued reads of a full refresh that a newer full refresh replaced', async () => {
    const networks = Array.from({ length: 8 }, (_, i) => `evm--${i + 1}`);
    mockStaking.getEarnAvailableAccountsParams.mockResolvedValue(
      networks.map((networkId) => ({ networkId, accountAddress: 'address-a' })),
    );
    mockStaking.getAvailableAssetsV2.mockResolvedValue(
      networks.map((networkId) => ({
        type: 'normal',
        networkId,
        provider: 'pendle',
        symbol: 'ETH',
        vault: 'single',
        enableBatch: false,
      })),
    );
    const blocked = Promise.withResolvers<void>();
    let blockReads = true;
    mockStaking.fetchInvestmentDetailV2.mockImplementation(
      async ({ networkId }: { networkId: string }) => {
        if (blockReads) await blocked.promise;
        const item = investment('10');
        item.network.networkId = networkId;
        item.protocol.vault = 'single';
        return item;
      },
    );
    const view = renderHook(() => useEarnPortfolio());
    try {
      // Six reads of the first full refresh run; two wait for a slot.
      await waitFor(() =>
        expect(mockStaking.fetchInvestmentDetailV2).toHaveBeenCalledTimes(6),
      );
      blockReads = false;
      await act(async () => {
        await view.result.current.refresh();
      });
      expect(mockStaking.fetchInvestmentDetailV2).toHaveBeenCalledTimes(14);
      expect(view.result.current.principalRead).toBe('complete');
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('80');

      await act(async () => {
        blocked.resolve();
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(mockStaking.fetchInvestmentDetailV2).toHaveBeenCalledTimes(14);
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('80');
    } finally {
      await act(async () => blocked.resolve());
      view.unmount();
    }
  });

  it('continues one polling chain after activation', async () => {
    jest.useFakeTimers();
    const tick = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
        for (let i = 0; i < 20; i += 1) {
          await Promise.resolve();
        }
      });
    };
    try {
      const view = renderHook(
        ({ isActive }) => useEarnPortfolio({ isActive }),
        {
          initialProps: { isActive: false },
        },
      );
      await tick(0);
      view.rerender({ isActive: true });
      await tick(0);
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(1);
      await tick(180_000);
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(2);
      await tick(180_000);
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(3);
      view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it('starts a new automatic request when the account changes in flight', async () => {
    let resolveAssets = () => {};
    mockStaking.getAvailableAssetsV2.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAssets = () => resolve([]);
      }),
    );
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(1),
    );
    mockAccount = { id: 'b', address: 'address-b' };
    view.rerender();
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('20'),
    );
    expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(2);
    await act(async () => resolveAssets());
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('20');
    view.unmount();
  });

  it('starts a fresh automatic request after leaving and returning to Earn', async () => {
    let resolveAssets = () => {};
    mockStaking.getAvailableAssetsV2.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAssets = () => resolve([]);
      }),
    );
    const view = renderHook(({ isActive }) => useEarnPortfolio({ isActive }), {
      initialProps: { isActive: true },
    });
    await waitFor(() =>
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(1),
    );
    view.rerender({ isActive: false });
    view.rerender({ isActive: true });
    await waitFor(() =>
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(2),
    );
    await act(async () => resolveAssets());
    view.unmount();
  });

  // QA 042: coming back from another tab read every scope again and spun
  // the refresh button, with nothing asked for and nothing changed
  it('answers a return to Earn from a complete read less than a minute old', async () => {
    const view = renderHook(({ isActive }) => useEarnPortfolio({ isActive }), {
      initialProps: { isActive: true },
    });
    await waitFor(() =>
      expect(view.result.current.principalRead).toBe('complete'),
    );
    const reads = mockStaking.getAvailableAssetsV2.mock.calls.length;
    const leaveAndReturn = async () => {
      view.rerender({ isActive: false });
      view.rerender({ isActive: true });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };
    await leaveAndReturn();
    expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(reads);

    // The refresh button reads at once all the same
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(reads + 1);
    await waitFor(() =>
      expect(view.result.current.principalRead).toBe('complete'),
    );

    // And so does a return once the read is a minute old
    const later = Date.now() + 61_000;
    const now = jest.spyOn(Date, 'now').mockReturnValue(later);
    try {
      await leaveAndReturn();
      await waitFor(() =>
        expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(
          reads + 2,
        ),
      );
    } finally {
      now.mockRestore();
    }
    view.unmount();
  });

  it('reloads the portfolio when an external account keeps its ID but changes address', async () => {
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    mockStaking.getEarnAvailableAccountsParams.mockClear();
    mockAccount = { id: 'a', address: 'address-b' };
    view.rerender();
    await act(async () => {
      mockListeners.get('AccountUpdate')?.forEach((listener) => listener());
    });
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('20'),
    );
    expect(mockStaking.getEarnAvailableAccountsParams).toHaveBeenCalled();
    view.unmount();
  });

  it('does not allow an old account refresh callback to replace the active account portfolio', async () => {
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    const refreshA = view.result.current.refresh;
    mockAccount = { id: 'b', address: 'address-b' };
    view.rerender();
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('20'),
    );
    await act(async () => {
      await refreshA();
    });
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('20');
    view.unmount();
  });

  it('rejects unscoped persisted totals when writing the new scope', async () => {
    mockEarnAccounts = {
      a: {
        accounts: [],
        totalFiatValue: '999',
        earnings24h: '12',
      },
    };
    let resolveAccounts = (
      _value: Array<{ networkId: string; accountAddress: string }>,
    ) => {};
    mockStaking.getEarnAvailableAccountsParams.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAccounts = resolve;
      }),
    );
    const view = renderHook(() => useEarnPortfolio());
    expect(view.result.current.cachedOverviewTotalFiatValue).toBeUndefined();
    expect(view.result.current.cachedOverviewEarnings24h).toBeUndefined();
    await act(async () => {
      resolveAccounts([{ networkId: 'evm--1', accountAddress: 'address-a' }]);
    });
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    expect(mockEarnAccounts.a.portfolioAccountScope).toBeDefined();
    expect(mockEarnAccounts.a.totalFiatValue).not.toBe('999');
    view.unmount();
  });

  it('finishes a full refresh without overwriting a newer partial result', async () => {
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    let resolveFull = (_value: {
      items: IEarnInvestmentItemV2[];
      errors: [];
    }) => {};
    mockStaking.fetchInvestmentBatchDetail.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFull = resolve;
      }),
    );
    let full: Promise<void> | undefined;
    act(() => {
      full = view.result.current.refresh();
    });
    await waitFor(() =>
      expect(mockStaking.fetchInvestmentBatchDetail).toHaveBeenCalledTimes(2),
    );
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValueOnce({
      items: [investment('20')],
      errors: [],
    });
    await act(async () => {
      await view.result.current.refresh({ provider: 'pendle' });
    });
    await act(async () => {
      resolveFull({ items: [investment('99')], errors: [] });
      await full;
    });
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('20');
    expect(view.result.current.isLoading).toBe(false);
    view.unmount();
  });

  it('retains independent provider results during overlapping full and partial refreshes', async () => {
    const protocolInvestment = (provider: string, value: string) => {
      const item = investment(value);
      return {
        ...item,
        protocol: {
          ...item.protocol,
          vault: `vault-${provider}`,
          providerDetail: { ...item.protocol.providerDetail, code: provider },
        },
      };
    };
    mockStaking.getAvailableAssetsV2.mockResolvedValue(
      ['pendle', 'morpho'].map((provider) => ({
        type: 'normal',
        networkId: 'evm--1',
        provider,
        symbol: 'ETH',
        vault: `vault-${provider}`,
        enableBatch: true,
      })),
    );
    mockStaking.fetchInvestmentBatchDetail.mockImplementation(
      async ({ provider }: { provider: string }) => ({
        items: [
          protocolInvestment(provider, provider === 'pendle' ? '10' : '30'),
        ],
        errors: [],
      }),
    );
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('40'),
    );

    let resolvePendle = (_value: {
      items: IEarnInvestmentItemV2[];
      errors: [];
    }) => {};
    let resolveMorpho = (_value: {
      items: IEarnInvestmentItemV2[];
      errors: [];
    }) => {};
    let pendleCalls = 0;
    mockStaking.fetchInvestmentBatchDetail.mockImplementation(
      ({ provider }: { provider: string }) => {
        if (provider === 'morpho') {
          return new Promise((resolve) => {
            resolveMorpho = resolve;
          });
        }
        pendleCalls += 1;
        if (pendleCalls === 1) {
          return new Promise((resolve) => {
            resolvePendle = resolve;
          });
        }
        return Promise.resolve({
          items: [protocolInvestment(provider, '20')],
          errors: [],
        });
      },
    );
    let full: Promise<void> | undefined;
    act(() => {
      full = view.result.current.refresh();
    });
    await waitFor(() => expect(pendleCalls).toBe(1));
    await act(async () => {
      await view.result.current.refresh({ provider: 'pendle' });
    });
    await act(async () => {
      resolvePendle({
        items: [protocolInvestment('pendle', '99')],
        errors: [],
      });
      resolveMorpho({
        items: [protocolInvestment('morpho', '50')],
        errors: [],
      });
      await full;
    });
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('70');
    expect(view.result.current.isLoading).toBe(false);
    view.unmount();
  });

  it('does not resurrect a position removed by a newer partial refresh', async () => {
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    let resolveFull = (_value: {
      items: IEarnInvestmentItemV2[];
      errors: [];
    }) => {};
    mockStaking.fetchInvestmentBatchDetail.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFull = resolve;
      }),
    );
    let full: Promise<void> | undefined;
    act(() => {
      full = view.result.current.refresh();
    });
    await waitFor(() =>
      expect(mockStaking.fetchInvestmentBatchDetail).toHaveBeenCalledTimes(2),
    );
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValueOnce({
      items: [investment('0')],
      errors: [],
    });
    await act(async () => {
      await view.result.current.refresh({ provider: 'pendle' });
    });
    await act(async () => {
      resolveFull({ items: [investment('99')], errors: [] });
      await full;
    });
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('0');
    expect(view.result.current.investments).toEqual([]);
    view.unmount();
  });

  it('keeps an older successful full result when a newer partial refresh fails', async () => {
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    let resolveFull = (_value: {
      items: IEarnInvestmentItemV2[];
      errors: [];
    }) => {};
    mockStaking.fetchInvestmentBatchDetail.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFull = resolve;
      }),
    );
    let full: Promise<void> | undefined;
    act(() => {
      full = view.result.current.refresh();
    });
    await waitFor(() =>
      expect(mockStaking.fetchInvestmentBatchDetail).toHaveBeenCalledTimes(2),
    );
    mockStaking.fetchInvestmentBatchDetail.mockRejectedValueOnce(
      new Error('unavailable'),
    );
    await act(async () => {
      await view.result.current.refresh({ provider: 'pendle' });
    });
    await act(async () => {
      resolveFull({ items: [investment('30')], errors: [] });
      await full;
    });
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('30');
    expect(view.result.current.isLoading).toBe(false);
    view.unmount();
  });

  it('does not restore a removed key from an older full refresh', async () => {
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValueOnce({
      items: [investment('0')],
      errors: [],
    });
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    let resolveOld = (_value: {
      items: IEarnInvestmentItemV2[];
      errors: [];
    }) => {};
    mockStaking.fetchInvestmentBatchDetail.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
    );
    let old: Promise<void> | undefined;
    act(() => {
      old = view.result.current.refresh();
    });
    await waitFor(() =>
      expect(mockStaking.fetchInvestmentBatchDetail).toHaveBeenCalledTimes(2),
    );
    mockStaking.getAvailableAssetsV2.mockResolvedValueOnce([]);
    await act(async () => {
      await view.result.current.refresh();
    });
    await act(async () => {
      resolveOld({ items: [investment('99')], errors: [] });
      await old;
    });
    expect(view.result.current.investments).toEqual([]);
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('0');
    view.unmount();
  });

  it('does not cache a partial snapshot before the initial full refresh finishes', async () => {
    let resolveFull = (_value: {
      items: IEarnInvestmentItemV2[];
      errors: [];
    }) => {};
    mockStaking.fetchInvestmentBatchDetail.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFull = resolve;
      }),
    );
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(mockStaking.fetchInvestmentBatchDetail).toHaveBeenCalledTimes(1),
    );
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValueOnce({
      items: [investment('20')],
      errors: [],
    });
    await act(async () => {
      await view.result.current.refresh({ provider: 'pendle' });
    });
    expect(mockSetCache).not.toHaveBeenCalled();
    await act(async () => {
      resolveFull({ items: [investment('10')], errors: [] });
    });
    await waitFor(() => expect(mockSetCache).toHaveBeenCalled());
    expect(mockCache.a.investments[0].totalFiatValue).toBe('20');
    view.unmount();
  });

  it('updates a cached overview after a failed full and successful partial refresh', async () => {
    const first = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(mockCache.a?.investments[0]?.totalFiatValue).toBe('10'),
    );
    first.unmount();
    mockStaking.getAvailableAssetsV2.mockRejectedValueOnce(
      new Error('unavailable'),
    );
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValueOnce({
      items: [investment('20')],
      errors: [],
    });
    await act(async () => {
      await view.result.current.refresh({ provider: 'pendle' });
    });
    await waitFor(() => expect(mockEarnAccounts.a?.totalFiatValue).toBe('20'), {
      timeout: 2000,
    });
    view.unmount();
  });

  it('publishes a cached partial update when an overlapping full refresh fails', async () => {
    const first = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(mockCache.a?.investments[0]?.totalFiatValue).toBe('10'),
    );
    first.unmount();
    let rejectFull = (_error: Error) => {};
    mockStaking.getAvailableAssetsV2.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectFull = reject;
      }),
    );
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() => expect(view.result.current.isLoading).toBe(true));
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValueOnce({
      items: [investment('20')],
      errors: [],
    });
    await act(async () => {
      await view.result.current.refresh({ provider: 'pendle' });
    });
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('20');
    await act(async () => {
      rejectFull(new Error('unavailable'));
    });
    await waitFor(() => expect(mockEarnAccounts.a?.totalFiatValue).toBe('20'), {
      timeout: 2000,
    });
    view.unmount();
  });

  it('settles an initial full refresh when an empty provider is omitted', async () => {
    mockStaking.getAvailableAssetsV2.mockResolvedValue([
      {
        type: 'normal',
        networkId: 'evm--1',
        provider: 'pendle',
        symbol: 'ETH',
        vault: 'vault',
        enableBatch: true,
      },
      {
        type: 'normal',
        networkId: 'evm--1',
        provider: 'empty',
        symbol: 'USDC',
        vault: 'empty-vault',
        enableBatch: true,
      },
    ]);
    mockStaking.fetchInvestmentBatchDetail.mockImplementation(
      async ({ provider }: { provider: string }) => ({
        items: provider === 'pendle' ? [investment('10')] : [],
        errors: [],
      }),
    );
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    expect(mockCache.a?.investments[0]?.totalFiatValue).toBe('10');
    view.unmount();
  });

  it('does not accept an old A response after switching A to B and back', async () => {
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    let resolveOld = (_value: {
      items: IEarnInvestmentItemV2[];
      errors: [];
    }) => {};
    mockStaking.fetchInvestmentBatchDetail.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
    );
    let old: Promise<void> | undefined;
    act(() => {
      old = view.result.current.refresh();
    });
    await waitFor(() =>
      expect(mockStaking.fetchInvestmentBatchDetail).toHaveBeenCalledTimes(2),
    );
    mockAccount = { id: 'b', address: 'address-b' };
    view.rerender();
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('20'),
    );
    mockAccount = { id: 'a', address: 'address-a' };
    view.rerender();
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    await act(async () => {
      resolveOld({ items: [investment('99')], errors: [] });
      await old;
    });
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10');
    view.unmount();
  });

  it('keeps a positive normal staking principal when its fiat is unavailable, without counting a positive reward as principal', async () => {
    const position = investment('0');
    const row = {
      kind: 'active' as const,
      amount: '9',
      title: { text: '' },
      description: { text: '' },
    };
    position.assets[0].assetsStatus = [row];
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValue({
      items: [position],
      errors: [],
    });
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.principalRead).toBe('complete'),
    );
    expect(
      view.result.current.investments[0]?.assets[0].assetsStatus[0].amount,
    ).toBe('9');
    position.assets[0].assetsStatus = [{ ...row, kind: 'pendingReward' }];
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(view.result.current.investments).toHaveLength(0);
    view.unmount();
  });

  it('keeps an unpriced vault visible in the valuation scope of a priced sibling', async () => {
    const catalog = {
      type: 'normal',
      networkId: 'evm--1',
      provider: 'pendle',
      symbol: 'ETH',
      enableBatch: true,
    };
    const priced = investment('100');
    const unpriced = investment('0');
    unpriced.protocol.vault = 'another-vault';
    unpriced.assets[0].assetsStatus = [
      {
        kind: 'active',
        amount: '2',
        title: { text: '' },
        description: { text: '' },
      },
    ];
    mockStaking.getAvailableAssetsV2.mockResolvedValue([
      { ...catalog, vault: priced.protocol.vault },
      { ...catalog, vault: unpriced.protocol.vault },
    ]);
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValue({
      items: [priced, unpriced],
      errors: [],
    });
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.principalRead).toBe('complete'),
    );
    expect(view.result.current.investments).toHaveLength(1);
    expect(view.result.current.investments[0].assets).toHaveLength(2);
    expect(view.result.current.hasUnpricedPrincipal).toBe(true);
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValue({
      items: [priced, { ...unpriced, totalFiatValue: '10' }],
      errors: [],
    });
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(view.result.current.hasUnpricedPrincipal).toBe(false);
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('110');
    view.unmount();
  });

  it('excludes failed vaults and a failed discovery snapshot from the current subtotal', async () => {
    const base = {
      type: 'normal',
      networkId: 'evm--1',
      provider: 'pendle',
      symbol: 'ETH',
      enableBatch: true,
    };
    const catalog = [
      { ...base, vault: 'vault' },
      { ...base, vault: 'second' },
    ];
    const first = { ...investment('100'), earnings24hFiatValue: '0.001' };
    const second = { ...investment('20'), earnings24hFiatValue: '0.06' };
    second.protocol.vault = 'second';
    mockStaking.getAvailableAssetsV2.mockResolvedValue(catalog);
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValue({
      items: [first, second],
      errors: [],
    });
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.principalRead).toBe('complete'),
    );
    expect(view.result.current.investments[0].earnings24hFiatValue).toBe(
      '0.061',
    );
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValue({
      items: [{ ...first, totalFiatValue: '90' }],
      errors: [{ symbol: 'ETH', vault: 'second' }],
    });
    await act(async () => view.result.current.refresh());
    expect(view.result.current.principalRead).toBe('failed');
    expect(view.result.current.investments[0].totalFiatValue).toBe('110');
    expect(view.result.current.availableInvestments?.[0].totalFiatValue).toBe(
      '90',
    );
    expect(
      view.result.current.availableInvestments?.[0].earnings24hFiatValue,
    ).toBe('0.001');
    mockStaking.getAvailableAssetsV2.mockRejectedValueOnce(
      new Error('catalog unavailable'),
    );
    await act(async () => view.result.current.refresh());
    expect(view.result.current.availableInvestments).toEqual([]);
    expect(view.result.current.investments[0].totalFiatValue).toBe('110');
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValue({
      items: [first, second],
      errors: [],
    });
    await act(async () => view.result.current.refresh());
    expect(view.result.current.principalRead).toBe('complete');
    expect(view.result.current.availableInvestments).toBeUndefined();
    expect(view.result.current.investments[0].totalFiatValue).toBe('120');
    view.unmount();
  });

  it('retains same-owner principal when an airdrop read fails and only verifies empty after that read succeeds', async () => {
    const airdrop = {
      type: 'airdrop',
      networkId: 'evm--1',
      provider: 'pendle',
      symbol: 'USDe',
    };
    const ordinary = {
      type: 'normal',
      networkId: 'evm--1',
      provider: 'etherfi',
      symbol: 'ETH',
      vault: 'vault',
      enableBatch: true,
    };
    const deposit = investment('10');
    deposit.protocol.providerDetail = {
      code: 'etherfi',
      name: 'ether.fi',
      logoURI: '',
    };
    deposit.earnings24hFiatValue = '0.009';
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValue({
      items: [deposit],
      errors: [],
    });
    mockStaking.getAvailableAssetsV2.mockResolvedValue([ordinary, airdrop]);
    mockStaking.fetchAirdropInvestmentDetail.mockRejectedValue(
      new Error('70018'),
    );
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.principalRead).toBe('airdropIncomplete'),
    );
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10');
    expect(view.result.current.investments).toHaveLength(1);
    expect(view.result.current.earnTotalEarnings24hFiatValue.toFixed()).toBe(
      '0.009',
    );
    expect(
      view.result.current.availableInvestments?.[0].earnings24hFiatValue,
    ).toBe('0.009');
    const cached = renderHook(() => useEarnPortfolio({ isActive: false }));
    expect(cached.result.current.principalRead).toBe('airdropIncomplete');
    expect(cached.result.current.earnTotalEarnings24hFiatValue.toFixed()).toBe(
      '0.009',
    );
    cached.unmount();
    mockStaking.getAvailableAssetsV2.mockResolvedValue([airdrop]);
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(view.result.current.investments).toHaveLength(0);
    expect(view.result.current.principalRead).toBe('airdropIncomplete');
    mockStaking.fetchAirdropInvestmentDetail.mockResolvedValue({
      totalFiatValue: '0',
      protocol: {
        providerDetail: { code: 'pendle', name: 'Pendle', logoURI: '' },
      },
      network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
      assets: [],
    });
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(view.result.current.principalRead).toBe('complete');
    view.unmount();
  });

  it('settles a confirmed empty cooldown without dropping normal principal for the same vault', async () => {
    const position = {
      provider: 'pendle',
      networkId: 'evm--1',
      symbol: 'USDe',
      vault: EthereumSUSDe,
    };
    const normal = investment('12.34');
    normal.protocol = {
      ...normal.protocol,
      symbol: position.symbol,
      vault: position.vault,
    };
    normal.assets = [];
    normal.earnings24hFiatValue = '0.002';
    mockStaking.getAvailableAssetsV2.mockResolvedValue([
      { ...position, type: 'normal', enableBatch: true },
      { ...position, type: 'airdrop' },
    ]);
    mockStaking.fetchInvestmentBatchDetail.mockResolvedValue({
      items: [normal],
      errors: [],
    });
    mockStaking.fetchAirdropInvestmentDetail.mockResolvedValue({
      totalFiatValue: '3',
      protocol: normal.protocol,
      network: normal.network,
      assets: [
        {
          token: { info: { symbol: position.symbol, logoURI: '' } },
          airdropAssets: [
            {
              kind: 'unstaking',
              amount: '3',
              fiatValue: '3',
              title: { text: 'Unstaking' },
            },
          ],
        },
      ],
    });
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.principalRead).toBe('complete'),
    );
    expect(view.result.current.investments[0].airdropAssets).toHaveLength(1);

    mockStaking.fetchAirdropInvestmentDetail.mockResolvedValue(null);
    await act(() => view.result.current.refresh());
    expect(view.result.current.principalRead).toBe('complete');
    expect(view.result.current.investments).toHaveLength(1);
    expect(view.result.current.investments[0].airdropAssets).toEqual([]);
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('12.34');
    expect(view.result.current.earnTotalEarnings24hFiatValue.toFixed()).toBe(
      '0.002',
    );

    mockStaking.fetchInvestmentBatchDetail.mockResolvedValue({
      items: [],
      errors: [],
    });
    await act(() => view.result.current.refresh());
    expect(view.result.current.principalRead).toBe('complete');
    expect(view.result.current.isSettled).toBe(true);
    expect(view.result.current.investments).toEqual([]);
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('0');
    expect(mockCache.a.principalRead).toBe('complete');
    expect(mockCache.a.investments).toEqual([]);
    view.unmount();
  });

  it('retains exactly the failing airdrop source read-only until its next successful response', async () => {
    const symbols = ['USDe', 'KAT'];
    mockStaking.getAvailableAssetsV2.mockResolvedValue(
      symbols.map((symbol) => ({
        type: 'airdrop',
        networkId: 'evm--1',
        provider: 'pendle',
        symbol,
      })),
    );
    let failed = false;
    let delayNext = false;
    let release: (() => void) | undefined;
    mockStaking.fetchAirdropInvestmentDetail.mockImplementation(
      async ({ symbol }: { symbol: string }) => {
        if (failed && symbol === 'USDe') throw new OneKeyLocalError('70018');
        if (delayNext && symbol === 'USDe') {
          delayNext = false;
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        }
        return {
          totalFiatValue: '5',
          protocol: {
            providerDetail: { code: 'pendle', name: 'Pendle', logoURI: '' },
          },
          network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
          assets: [
            {
              token: { info: { symbol, logoURI: '' } },
              airdropAssets: [
                {
                  kind: 'reward',
                  amount: '5',
                  fiatValue: '5',
                  title: { text: '5' },
                },
              ],
            },
          ],
        };
      },
    );
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.principalRead).toBe('complete'),
    );
    const source = (symbol: string) =>
      view.result.current.investments
        .flatMap((item) => item.airdropAssets)
        .find((asset) => asset.token.info.symbol === symbol);
    delayNext = true;
    const earlier = view.result.current.refresh();
    await waitFor(() => expect(release).toBeDefined());
    failed = true;
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(view.result.current.principalRead).toBe('airdropIncomplete');
    expect(source('USDe')?.readOnly).toBe(true);
    expect(source('KAT')).toBeDefined();
    expect(source('KAT')?.readOnly).toBeUndefined();
    expect(
      view.result.current.availableInvestments?.flatMap((item) =>
        item.airdropAssets.map((asset) => asset.token.info.symbol),
      ),
    ).toEqual(['KAT']);
    await act(async () => {
      release?.();
      await earlier;
    });
    expect(source('USDe')?.readOnly).toBe(true);
    expect(view.result.current.principalRead).toBe('airdropIncomplete');
    failed = false;
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(view.result.current.principalRead).toBe('complete');
    expect(source('USDe')).toBeDefined();
    expect(source('USDe')?.readOnly).toBeUndefined();
    view.unmount();
  });

  it('restores settled principal from the account’s cached vault values before its overview sync', async () => {
    const first = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(first.result.current.principalRead).toBe('complete'),
    );
    first.unmount();
    mockEarnAccounts = {};
    const second = renderHook(() => useEarnPortfolio({ isActive: false }));
    expect(second.result.current.principalRead).toBe('complete');
    expect(second.result.current.earnTotalFiatValue.toFixed()).toBe('10');
    second.unmount();
  });

  it('keeps a verified empty owner settled on remount until its full refresh succeeds or fails', async () => {
    mockStaking.getAvailableAssetsV2.mockResolvedValue([]);
    const first = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(first.result.current.principalRead).toBe('complete'),
    );
    first.unmount();
    let rejectRefresh = (_error: Error) => {};
    mockStaking.getAvailableAssetsV2.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectRefresh = reject;
      }),
    );
    const view = renderHook(() => useEarnPortfolio());
    expect(view.result.current.principalRead).toBe('complete');
    expect(view.result.current.isSettled).toBe(true);
    await waitFor(() =>
      expect(mockStaking.getAvailableAssetsV2).toHaveBeenCalledTimes(2),
    );
    await act(async () => {
      rejectRefresh(new Error('catalog unavailable'));
    });
    await waitFor(() =>
      expect(view.result.current.principalRead).toBe('failed'),
    );
    expect(mockCache.a.principalRead).toBe('failed');
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(view.result.current.principalRead).toBe('complete');
    expect(mockCache.a.principalRead).toBe('complete');
    view.unmount();
  });

  it('rejects an old cache updater after the account returns to the same scope', async () => {
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() => expect(mockSetCache).toHaveBeenCalled());
    const oldUpdater = mockSetCache.mock.calls[0][0] as (
      previous: typeof mockCache,
    ) => typeof mockCache;
    mockAccount = { id: 'b', address: 'address-b' };
    view.rerender();
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('20'),
    );
    mockAccount = { id: 'a', address: 'address-a' };
    view.rerender();
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    expect(oldUpdater({})).toEqual({});
    view.unmount();
  });

  it('ignores a late account A batch after B has settled', async () => {
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('10'),
    );
    let resolveA = (_value: {
      items: IEarnInvestmentItemV2[];
      errors: [];
    }) => {};
    mockStaking.fetchInvestmentBatchDetail.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveA = resolve;
      }),
    );
    const oldRefresh = view.result.current.refresh();
    await waitFor(() =>
      expect(mockStaking.fetchInvestmentBatchDetail).toHaveBeenCalledTimes(2),
    );
    mockAccount = { id: 'b', address: 'address-b' };
    view.rerender();
    await waitFor(() =>
      expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('20'),
    );
    await act(async () => {
      resolveA({ items: [investment('99')], errors: [] });
      await oldRefresh;
    });
    expect(view.result.current.earnTotalFiatValue.toFixed()).toBe('20');
    expect(mockCache.b.investments[0].totalFiatValue).toBe('20');
    view.unmount();
  });

  it.each([true, false])(
    'uses the newer provider airdrop outcome when an older full refresh settles last (newer empty: %s)',
    async (newerEmpty) => {
      const entry = {
        type: 'airdrop',
        networkId: 'evm--1',
        provider: 'pendle',
        symbol: 'USDe',
        vault: EthereumSUSDe,
      };
      mockStaking.getAvailableAssetsV2.mockResolvedValue([entry]);
      mockStaking.fetchAirdropInvestmentDetail.mockResolvedValue(null);
      const view = renderHook(() => useEarnPortfolio());
      await waitFor(() =>
        expect(view.result.current.principalRead).toBe('complete'),
      );
      const older = Promise.withResolvers<null>();
      mockStaking.fetchAirdropInvestmentDetail.mockReturnValueOnce(
        older.promise,
      );
      let full: Promise<void> | undefined;
      act(() => {
        full = view.result.current.refresh();
      });
      await waitFor(() =>
        expect(mockStaking.fetchAirdropInvestmentDetail).toHaveBeenCalledTimes(
          2,
        ),
      );
      if (newerEmpty) {
        mockStaking.fetchAirdropInvestmentDetail.mockResolvedValueOnce(null);
      } else {
        mockStaking.fetchAirdropInvestmentDetail.mockRejectedValueOnce(
          new OneKeyLocalError('cooldown unavailable'),
        );
      }
      await act(async () => {
        await view.result.current.refresh({ provider: 'pendle' });
      });
      const expected = newerEmpty ? 'complete' : 'airdropIncomplete';
      expect(view.result.current.principalRead).toBe(expected);
      await act(async () => {
        if (newerEmpty)
          older.reject(new OneKeyLocalError('cooldown unavailable'));
        else older.resolve(null);
        await full;
      });
      expect(view.result.current.principalRead).toBe(expected);
      expect(mockCache.a?.principalRead).toBe(expected);
      expect(view.result.current.investments).toHaveLength(0);
      view.unmount();
    },
  );

  it('keeps independent airdrop failures until recovery or a full catalog removes their source', async () => {
    const pendle = {
      type: 'airdrop',
      networkId: 'evm--1',
      provider: 'pendle',
      symbol: 'USDe',
      vault: EthereumSUSDe,
    };
    const morpho = {
      type: 'airdrop',
      networkId: 'evm--1',
      provider: 'morpho',
      symbol: 'MORPHO',
    };
    mockStaking.getAvailableAssetsV2.mockResolvedValue([pendle, morpho]);
    mockStaking.fetchAirdropInvestmentDetail.mockRejectedValue(
      new OneKeyLocalError('source unavailable'),
    );
    const view = renderHook(() => useEarnPortfolio());
    await waitFor(() =>
      expect(view.result.current.principalRead).toBe('airdropIncomplete'),
    );
    mockStaking.fetchAirdropInvestmentDetail.mockResolvedValueOnce(null);
    await act(async () => {
      await view.result.current.refresh({ provider: 'pendle' });
    });
    expect(view.result.current.principalRead).toBe('airdropIncomplete');
    mockStaking.getAvailableAssetsV2.mockResolvedValue([pendle]);
    mockStaking.fetchAirdropInvestmentDetail.mockResolvedValue(null);
    await act(async () => {
      await view.result.current.refresh();
    });
    expect(view.result.current.principalRead).toBe('complete');
    expect(mockCache.a?.principalRead).toBe('complete');
    view.unmount();
  });
});
