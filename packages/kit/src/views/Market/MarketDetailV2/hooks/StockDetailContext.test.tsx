/** @jest-environment jsdom */
import type { ContextType, PropsWithChildren } from 'react';

import { NavigationContext } from '@react-navigation/core';
import { act, renderHook, waitFor } from '@testing-library/react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import type {
  IMarketStockPublicDetail,
  IMarketStockTokenVariant,
  IMarketStockTokenVariantsResponse,
} from '@onekeyhq/shared/types/marketV2';

import { StockDetailProvider, useStockDetail } from './StockDetailContext';

jest.mock('@onekeyhq/components', () => {
  // usePromiseResult parks the pending polling tick on this deferred promise
  // while the route is blurred, so the focus tests below need the real
  // implementation instead of an always-resolved stub.
  const deferredPromiseModule =
    // eslint-disable-next-line global-require, import/no-relative-packages, @typescript-eslint/no-var-requires
    require('../../../../../../components/src/hooks/useDeferredPromise') as typeof import('@onekeyhq/components');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: deferredPromiseModule.useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketStockDetail: jest.fn(),
      fetchMarketStockTokenVariants: jest.fn(),
    },
  },
}));

let mockLocale = 'en-US';
// Which networks the account can already pay on. The default leaves the
// account empty, where nothing is funded and no default has to wait.
const mockNoFundingAccount = { accountKey: '' };
let mockFundingAccount: { accountKey: string; indexedAccountId?: string } =
  mockNoFundingAccount;
let mockFundedNetworks: {
  fundedNetworkIds?: ReadonlySet<string>;
  isSettled: boolean;
} = { fundedNetworkIds: new Set(), isSettled: true };
jest.mock(
  '@onekeyhq/kit/src/views/Swap/hooks/useSwapStockFundedNetworks',
  () => ({
    useSwapStockFundingAccount: () => mockFundingAccount,
    useSwapStockFundedNetworks: () => mockFundedNetworks,
  }),
);

jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => mockLocale,
}));

jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => {
  // eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
  const ReactModule = require('react') as typeof import('react');
  let currentFocus = true;
  const listeners: Array<(value: boolean) => void> = [];

  const __setFocus = (value: boolean) => {
    if (currentFocus === value) return;
    currentFocus = value;
    listeners.slice().forEach((listener) => listener(value));
  };
  const __resetFocus = () => {
    currentFocus = true;
    listeners.slice().forEach((listener) => listener(true));
  };

  const useRouteIsFocused = () => {
    const [value, setValue] = ReactModule.useState<boolean>(currentFocus);
    ReactModule.useEffect(() => {
      listeners.push(setValue);
      setValue(currentFocus);
      return () => {
        const index = listeners.indexOf(setValue);
        if (index >= 0) listeners.splice(index, 1);
      };
    }, []);
    return value;
  };

  const useRouteIsFocusedWhenEnabled = ({ enabled }: { enabled: boolean }) => {
    const value = useRouteIsFocused();
    return !enabled || value;
  };

  return {
    useRouteIsFocused,
    useRouteIsFocusedWhenEnabled,
    __setFocus,
    __resetFocus,
  };
});

const focusControl = jest.requireMock(
  '@onekeyhq/kit/src/hooks/useRouteIsFocused',
) as {
  __setFocus: (value: boolean) => void;
  __resetFocus: () => void;
};

// Mirrors STOCK_DETAIL_POLLING_INTERVAL in StockDetailContext.tsx.
const STOCK_DETAIL_POLLING_MS = 15 * 1000;
// Mirrors STOCK_TOKEN_VARIANTS_POLLING_INTERVAL in StockDetailContext.tsx.
const STOCK_TOKEN_VARIANTS_POLLING_MS = 6000;

function createDeferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}

// usePromiseResult defers its very first run through a setTimeout, so awaiting
// microtasks alone would observe a not-yet-started request and report success
// no matter how the focus gate is configured.
const flushTaskQueues = () =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });

describe('StockDetailProvider', () => {
  const serviceMarketV2 = backgroundApiProxy.serviceMarketV2 as jest.Mocked<
    typeof backgroundApiProxy.serviceMarketV2
  >;

  beforeEach(() => {
    jest.clearAllMocks();
    mockLocale = 'en-US';
    mockFundingAccount = mockNoFundingAccount;
    mockFundedNetworks = { fundedNetworkIds: new Set(), isSettled: true };
    focusControl.__resetFocus();
    // Stock resources are cached per stock; keep each case on a cold start.
    swrCacheUtils.clearAll();
  });

  describe('default variant and pay balances', () => {
    const variantsResponse: IMarketStockTokenVariantsResponse = {
      stockId: 'AAPL',
      defaultTokenId: 'aapl-ondo',
      items: [
        {
          tokenId: 'aapl-xstock',
          issuer: 'xstock',
          networkId: 'sol--101',
          contractAddress: 'AAPLx',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
        {
          tokenId: 'aapl-ondo',
          issuer: 'ondo',
          networkId: 'evm--1',
          contractAddress: '0xaapl',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
      ],
    };

    beforeEach(() => {
      mockFundingAccount = {
        accountKey: 'wallet|account',
        indexedAccountId: 'account',
      };
      serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue(
        variantsResponse,
      );
    });

    it('waits for the pay balances, then opens on the variant the account can pay for', async () => {
      mockFundedNetworks = { fundedNetworkIds: undefined, isSettled: false };
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
      );
      const { result, rerender } = renderHook(() => useStockDetail(), {
        wrapper,
      });
      await waitFor(() => {
        expect(result.current.tokenVariants).toHaveLength(2);
      });
      expect(result.current.selectedTokenVariant).toBeUndefined();

      mockFundedNetworks = {
        fundedNetworkIds: new Set(['sol--101']),
        isSettled: true,
      };
      rerender();
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe(
          'aapl-xstock',
        );
      });
    });

    it('falls back to the plain default when no pay network is funded', async () => {
      mockFundedNetworks = { fundedNetworkIds: new Set(), isSettled: true };
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
      );
      const { result } = renderHook(() => useStockDetail(), { wrapper });
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
      });
    });

    it('keeps the variant it opened on when balances only arrive after the wait', async () => {
      mockFundedNetworks = { fundedNetworkIds: undefined, isSettled: true };
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
      );
      const { result, rerender } = renderHook(() => useStockDetail(), {
        wrapper,
      });
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
      });

      mockFundedNetworks = {
        fundedNetworkIds: new Set(['sol--101']),
        isSettled: true,
      };
      rerender();
      await flushTaskQueues();
      expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
    });

    it('keeps a hand pick when balances arrive afterwards', async () => {
      mockFundedNetworks = { fundedNetworkIds: undefined, isSettled: true };
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
      );
      const { result, rerender } = renderHook(() => useStockDetail(), {
        wrapper,
      });
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
      });
      act(() => {
        result.current.setSelectedTokenId('aapl-xstock');
      });

      mockFundedNetworks = {
        fundedNetworkIds: new Set(['evm--1']),
        isSettled: true,
      };
      rerender();
      await flushTaskQueues();
      expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-xstock');
    });

    it('opens on the token the route names without waiting for balances', async () => {
      mockFundedNetworks = { fundedNetworkIds: undefined, isSettled: false };
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider
          stockId="AAPL"
          initialNetworkId="evm--1"
          initialTokenAddress="0xaapl"
        >
          {children}
        </StockDetailProvider>
      );
      const { result } = renderHook(() => useStockDetail(), { wrapper });
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
      });
    });

    it("picks the default again once another account's balances are known", async () => {
      mockFundedNetworks = { fundedNetworkIds: new Set(), isSettled: true };
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
      );
      const { result, rerender } = renderHook(() => useStockDetail(), {
        wrapper,
      });
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
      });
      // A hand pick belongs to the account it was made with.
      act(() => {
        result.current.setSelectedTokenId('aapl-ondo');
      });

      // The next account's balances are still loading: nothing moves yet.
      mockFundingAccount = {
        accountKey: 'wallet|other',
        indexedAccountId: 'other',
      };
      mockFundedNetworks = { fundedNetworkIds: undefined, isSettled: false };
      rerender();
      await flushTaskQueues();
      expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');

      mockFundedNetworks = {
        fundedNetworkIds: new Set(['sol--101']),
        isSettled: true,
      };
      rerender();
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe(
          'aapl-xstock',
        );
      });

      // Decided for this account: its later balances change nothing.
      mockFundedNetworks = {
        fundedNetworkIds: new Set(['evm--1']),
        isSettled: true,
      };
      rerender();
      await flushTaskQueues();
      expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-xstock');
    });

    it('picks from the cached list once the balances settle when its refresh failed', async () => {
      swrCacheUtils.set(
        swrKeys.marketStockTokenVariants({ stockId: 'AAPL', locale: 'en-us' }),
        variantsResponse,
      );
      serviceMarketV2.fetchMarketStockTokenVariants.mockRejectedValue(
        new Error('offline'),
      );
      mockFundedNetworks = { fundedNetworkIds: undefined, isSettled: false };
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
      );
      const { result, rerender } = renderHook(() => useStockDetail(), {
        wrapper,
      });
      await waitFor(() =>
        expect(
          serviceMarketV2.fetchMarketStockTokenVariants.mock.calls.length,
        ).toBeGreaterThan(0),
      );
      await flushTaskQueues();
      // Still waiting for the balances: nothing is picked yet.
      expect(result.current.tokenVariants).toHaveLength(2);
      expect(result.current.selectedTokenVariant).toBeUndefined();

      mockFundedNetworks = {
        fundedNetworkIds: new Set(['sol--101']),
        isSettled: true,
      };
      rerender();
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe(
          'aapl-xstock',
        );
      });
    });

    it('picks again for another account after a hand pick made during the wait', async () => {
      mockFundedNetworks = { fundedNetworkIds: undefined, isSettled: false };
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
      );
      const { result, rerender } = renderHook(() => useStockDetail(), {
        wrapper,
      });
      await waitFor(() => {
        expect(result.current.tokenVariants).toHaveLength(2);
      });
      // Picked before any default was decided for this account.
      act(() => {
        result.current.setSelectedTokenId('aapl-ondo');
      });
      expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');

      mockFundingAccount = {
        accountKey: 'wallet|other',
        indexedAccountId: 'other',
      };
      mockFundedNetworks = {
        fundedNetworkIds: new Set(['sol--101']),
        isSettled: true,
      };
      rerender();
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe(
          'aapl-xstock',
        );
      });
    });

    it('does not read a network change on the same account as another account', async () => {
      mockFundedNetworks = { fundedNetworkIds: new Set(), isSettled: true };
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
      );
      const { result, rerender } = renderHook(() => useStockDetail(), {
        wrapper,
      });
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
      });

      // The account key ends in the derive type of the selected network.
      mockFundingAccount = {
        accountKey: 'wallet|account|taproot',
        indexedAccountId: 'account',
      };
      mockFundedNetworks = {
        fundedNetworkIds: new Set(['sol--101']),
        isSettled: true,
      };
      rerender();
      await flushTaskQueues();
      expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
    });

    it('keeps the token the route names when the account changes', async () => {
      mockFundedNetworks = { fundedNetworkIds: new Set(), isSettled: true };
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider
          stockId="AAPL"
          initialNetworkId="evm--1"
          initialTokenAddress="0xaapl"
        >
          {children}
        </StockDetailProvider>
      );
      const { result, rerender } = renderHook(() => useStockDetail(), {
        wrapper,
      });
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
      });

      mockFundingAccount = {
        accountKey: 'wallet|other',
        indexedAccountId: 'other',
      };
      mockFundedNetworks = {
        fundedNetworkIds: new Set(['sol--101']),
        isSettled: true,
      };
      rerender();
      await flushTaskQueues();
      expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
    });

    it('shows the token a trading page keeps without waiting for balances', async () => {
      mockFundedNetworks = { fundedNetworkIds: undefined, isSettled: false };
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider
          stockId="AAPL"
          preserveInitialToken
          initialNetworkId="sol--101"
          initialTokenAddress="AAPLx"
        >
          {children}
        </StockDetailProvider>
      );
      const { result } = renderHook(() => useStockDetail(), { wrapper });
      await waitFor(() => {
        expect(result.current.selectedTokenVariant?.tokenId).toBe(
          'aapl-xstock',
        );
      });
    });
  });

  it('loads stock resources immediately when the initial stock ID becomes available', async () => {
    jest.useFakeTimers();
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      defaultTokenId: 'aapl-ondo',
      items: [
        {
          tokenId: 'aapl-ondo',
          issuer: 'ondo',
          networkId: 'evm--1',
          contractAddress: '0xaapl',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
      ],
    });

    try {
      const state: { stockId?: string } = {};
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId={state.stockId}>
          {children}
        </StockDetailProvider>
      );
      const { result, rerender, unmount } = renderHook(() => useStockDetail(), {
        wrapper,
      });

      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      expect(serviceMarketV2.fetchMarketStockDetail.mock.calls).toHaveLength(0);
      expect(
        serviceMarketV2.fetchMarketStockTokenVariants.mock.calls,
      ).toHaveLength(0);

      const enteredAt = Date.now() + 1000;
      jest.setSystemTime(enteredAt);
      state.stockId = 'AAPL';
      rerender();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      expect(serviceMarketV2.fetchMarketStockDetail.mock.calls).toHaveLength(1);
      expect(
        serviceMarketV2.fetchMarketStockTokenVariants.mock.calls,
      ).toHaveLength(1);
      expect(result.current.isStockDetailReady).toBe(true);
      expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
      expect(result.current.stockEnteredAt).toBe(enteredAt);

      await act(async () => {
        await jest.advanceTimersByTimeAsync(STOCK_TOKEN_VARIANTS_POLLING_MS);
      });
      expect(serviceMarketV2.fetchMarketStockDetail.mock.calls).toHaveLength(1);
      expect(
        serviceMarketV2.fetchMarketStockTokenVariants.mock.calls,
      ).toHaveLength(2);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(
          STOCK_DETAIL_POLLING_MS - STOCK_TOKEN_VARIANTS_POLLING_MS,
        );
      });
      expect(serviceMarketV2.fetchMarketStockDetail.mock.calls).toHaveLength(2);
      expect(
        serviceMarketV2.fetchMarketStockTokenVariants.mock.calls,
      ).toHaveLength(3);
      expect(result.current.stockEnteredAt).toBe(enteredAt);
      unmount();
    } finally {
      swrCacheUtils.clearAll();
      swrCacheUtils.flushNow();
      jest.useRealTimers();
    }
  });

  it('exposes a matching route preview before the stock detail request settles', () => {
    const stockPreview = {
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: 'https://example.com/aapl.png',
    };
    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="aapl" initialStockPreview={stockPreview}>
        {children}
      </StockDetailProvider>
    );

    const { result } = renderHook(() => useStockDetail(), { wrapper });

    expect(result.current.stockDetail).toBeUndefined();
    expect(result.current.stockPreview).toEqual(stockPreview);
  });

  it('ignores a route preview that belongs to another stock', () => {
    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider
        stockId="MSFT"
        initialStockPreview={{
          stockId: 'AAPL',
          symbol: 'AAPL',
          name: 'Apple Inc.',
          logoUrl: 'https://example.com/aapl.png',
        }}
      >
        {children}
      </StockDetailProvider>
    );

    const { result } = renderHook(() => useStockDetail(), { wrapper });

    expect(result.current.stockPreview).toBeUndefined();
  });

  it('loads stock resources by stockId and selects the backend default token', async () => {
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: '',
      assetType: 'stock',
      peRatio: '31.46',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      defaultTokenId: 'aapl-ondo',
      items: [
        {
          tokenId: 'aapl-xstock',
          issuer: 'xstock',
          networkId: 'sol--101',
          contractAddress: 'AAPLx',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
        {
          tokenId: 'aapl-ondo',
          issuer: 'ondo',
          networkId: 'evm--1',
          contractAddress: '0xaapl',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
      ],
    });

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="aapl">{children}</StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    await waitFor(() => {
      expect(result.current.stockDetail?.stockId).toBe('AAPL');
      expect(result.current.isStockDetailReady).toBe(true);
      expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
      expect(result.current.portfolioNetworkId).toBe('evm--1');
    });

    act(() => {
      result.current.setSelectedTokenId('aapl-xstock');
    });

    expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-xstock');
    expect(result.current.portfolioNetworkId).toBe('sol--101');

    expect(serviceMarketV2.fetchMarketStockDetail.mock.calls).toEqual([
      [{ stockId: 'AAPL' }],
    ]);
    expect(serviceMarketV2.fetchMarketStockTokenVariants.mock.calls).toEqual([
      [{ stockId: 'AAPL' }],
    ]);
  });

  it('settles a missing preserved token without falling back or waiting forever', async () => {
    const request = createDeferred<IMarketStockTokenVariantsResponse>();
    serviceMarketV2.fetchMarketStockTokenVariants.mockReturnValue(
      request.promise,
    );
    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider
        stockId="AAPL"
        preserveInitialToken
        initialNetworkId="evm--1"
        initialTokenAddress="0xselected"
      >
        {children}
      </StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });
    expect(result.current.isTokenVariantPending).toBe(true);
    await act(async () =>
      request.resolve({
        stockId: 'AAPL',
        defaultTokenId: 'another-token',
        items: [
          {
            tokenId: 'another-token',
            issuer: 'ondo',
            networkId: 'evm--1',
            contractAddress: '0xother',
            currency: 'USD',
            status: 'active',
            tradingEnabled: true,
          },
        ],
      }),
    );
    await waitFor(() =>
      expect(result.current.isTokenVariantPending).toBe(false),
    );
    expect(result.current.tokenVariants).toHaveLength(1);
    expect(result.current.selectedTokenVariant).toBeUndefined();
    expect(result.current.selectedTokenId).toBeUndefined();
  });

  it('selects a cached variant on the first render of a revisit', () => {
    serviceMarketV2.fetchMarketStockTokenVariants.mockReturnValue(
      new Promise(() => undefined),
    );
    serviceMarketV2.fetchMarketStockDetail.mockReturnValue(
      new Promise(() => undefined),
    );
    swrCacheUtils.set(
      swrKeys.marketStockTokenVariants({ stockId: 'AAPL', locale: 'en-us' }),
      {
        stockId: 'AAPL',
        defaultTokenId: 'aapl-ondo',
        items: [
          {
            tokenId: 'aapl-ondo',
            issuer: 'ondo',
            networkId: 'evm--56',
            contractAddress: '0xondo',
            currency: 'USD',
            status: 'active',
            tradingEnabled: true,
          },
        ],
      },
    );
    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    // The token identity is known before any request settles.
    expect(result.current.isTokenVariantPending).toBe(false);
    expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
  });

  it('keeps a stale cached list pending until the preserved route variant resolves', async () => {
    const request = createDeferred<IMarketStockTokenVariantsResponse>();
    const routeVariant: IMarketStockTokenVariant = {
      tokenId: 'aapl-backed',
      issuer: 'backed',
      networkId: 'evm--1',
      contractAddress: '0xbacked',
      currency: 'USD',
      status: 'active',
      tradingEnabled: true,
    };
    serviceMarketV2.fetchMarketStockTokenVariants.mockReturnValue(
      request.promise,
    );
    swrCacheUtils.set(
      swrKeys.marketStockTokenVariants({ stockId: 'AAPL', locale: 'en-us' }),
      {
        stockId: 'AAPL',
        defaultTokenId: 'aapl-ondo',
        items: [
          {
            tokenId: 'aapl-ondo',
            issuer: 'ondo',
            networkId: 'evm--56',
            contractAddress: '0xondo',
            currency: 'USD',
            status: 'active',
            tradingEnabled: true,
          },
        ],
      },
    );
    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider
        stockId="AAPL"
        preserveInitialToken
        initialNetworkId={routeVariant.networkId}
        initialTokenAddress={routeVariant.contractAddress}
      >
        {children}
      </StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    expect(result.current.isTokenVariantPending).toBe(true);
    expect(result.current.selectedTokenVariant).toBeUndefined();

    await act(async () =>
      request.resolve({
        stockId: 'AAPL',
        defaultTokenId: routeVariant.tokenId,
        items: [routeVariant],
      }),
    );
    await waitFor(() =>
      expect(result.current.selectedTokenVariant?.tokenId).toBe(
        routeVariant.tokenId,
      ),
    );
    expect(result.current.isTokenVariantPending).toBe(false);
  });

  it('does not re-enter pending while polling a settled stale variant list', async () => {
    jest.useFakeTimers();
    const staleVariant: IMarketStockTokenVariant = {
      tokenId: 'aapl-ondo',
      issuer: 'ondo',
      networkId: 'evm--56',
      contractAddress: '0xondo',
      currency: 'USD',
      status: 'active',
      tradingEnabled: true,
    };
    const staleResponse: IMarketStockTokenVariantsResponse = {
      stockId: 'AAPL',
      defaultTokenId: staleVariant.tokenId,
      items: [staleVariant],
    };
    const pollingRequest = createDeferred<IMarketStockTokenVariantsResponse>();
    serviceMarketV2.fetchMarketStockTokenVariants
      .mockResolvedValueOnce(staleResponse)
      .mockReturnValueOnce(pollingRequest.promise);

    try {
      swrCacheUtils.set(
        swrKeys.marketStockTokenVariants({
          stockId: 'AAPL',
          locale: 'en-us',
        }),
        staleResponse,
      );
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider
          stockId="AAPL"
          preserveInitialToken
          initialNetworkId="evm--1"
          initialTokenAddress="0xselected"
        >
          {children}
        </StockDetailProvider>
      );
      const { result, unmount } = renderHook(() => useStockDetail(), {
        wrapper,
      });

      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      expect(result.current.selectedTokenVariant).toBeUndefined();
      expect(result.current.isTokenVariantPending).toBe(false);

      await act(async () => {
        await jest.advanceTimersByTimeAsync(STOCK_TOKEN_VARIANTS_POLLING_MS);
      });
      expect(
        serviceMarketV2.fetchMarketStockTokenVariants.mock.calls,
      ).toHaveLength(2);
      expect(result.current.isTokenVariantPending).toBe(false);

      unmount();
      pollingRequest.resolve(staleResponse);
    } finally {
      jest.useRealTimers();
    }
  });

  // PR 13609 review: a cached list can predate the route's variant. Resolving
  // against it must not retire the route, or the fetched list that finally
  // carries that variant is skipped and the page trades the wrong token.
  it('applies the route variant from the fetched list when the cache lacked it', async () => {
    const routeVariant: IMarketStockTokenVariant = {
      tokenId: 'aapl-backed',
      issuer: 'backed',
      networkId: 'evm--1',
      contractAddress: '0xbacked',
      currency: 'USD',
      status: 'active',
      tradingEnabled: true,
    };
    const defaultVariant: IMarketStockTokenVariant = {
      tokenId: 'aapl-ondo',
      issuer: 'ondo',
      networkId: 'evm--56',
      contractAddress: '0xondo',
      currency: 'USD',
      status: 'active',
      tradingEnabled: true,
    };
    // The snapshot only knows the default issuer.
    swrCacheUtils.set(
      swrKeys.marketStockTokenVariants({ stockId: 'AAPL', locale: 'en-us' }),
      {
        stockId: 'AAPL',
        defaultTokenId: 'aapl-ondo',
        items: [defaultVariant],
      },
    );
    serviceMarketV2.fetchMarketStockDetail.mockReturnValue(
      new Promise(() => undefined),
    );
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      defaultTokenId: 'aapl-ondo',
      items: [defaultVariant, routeVariant],
    });

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider
        stockId="AAPL"
        initialNetworkId="evm--1"
        initialTokenAddress="0xbacked"
      >
        {children}
      </StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    // First frame renders the only token the cache knew about.
    expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');

    await waitFor(() =>
      expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-backed'),
    );
  });

  // PR 13609 review: on a revisit usePromiseResult replays the cached payload,
  // but the per-stock fallbacks used to start empty, so the first failed
  // request replaced what the page was already showing with an error.
  it('keeps the hydrated detail and variants when the first request fails', async () => {
    const variant: IMarketStockTokenVariant = {
      tokenId: 'aapl-ondo',
      issuer: 'ondo',
      networkId: 'evm--56',
      contractAddress: '0xondo',
      currency: 'USD',
      status: 'active',
      tradingEnabled: true,
    };
    swrCacheUtils.set(
      swrKeys.marketStockTokenVariants({ stockId: 'AAPL', locale: 'en-us' }),
      { stockId: 'AAPL', defaultTokenId: 'aapl-ondo', items: [variant] },
    );
    swrCacheUtils.set(
      swrKeys.marketStockDetail({ stockId: 'AAPL', locale: 'en-us' }),
      { stockId: 'AAPL', data: { stockId: 'AAPL', name: 'Apple Inc.' } },
    );
    serviceMarketV2.fetchMarketStockDetail.mockRejectedValue(
      new Error('offline'),
    );
    serviceMarketV2.fetchMarketStockTokenVariants.mockRejectedValue(
      new Error('offline'),
    );

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    // Wait for the rejections to be processed, not merely dispatched: the
    // replayed cache is on screen from the first frame, so asserting before
    // the failure lands would pass either way.
    await waitFor(() =>
      expect(
        serviceMarketV2.fetchMarketStockDetail.mock.calls.length,
      ).toBeGreaterThan(0),
    );
    await waitFor(() =>
      expect(
        serviceMarketV2.fetchMarketStockTokenVariants.mock.calls.length,
      ).toBeGreaterThan(0),
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.isStockDetailError).toBe(false);
    expect(result.current.stockDetail?.name).toBe('Apple Inc.');
    expect(result.current.tokenVariants).toHaveLength(1);
    expect(result.current.selectedTokenVariant?.tokenId).toBe('aapl-ondo');
  });

  it('retains the next stock cache when its first refresh fails in the same provider', async () => {
    let stockId = 'AAPL';
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'AAPL',
      name: 'Apple',
    } as IMarketStockPublicDetail);
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      items: [],
    });
    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId={stockId}>{children}</StockDetailProvider>
    );
    const { result, rerender } = renderHook(() => useStockDetail(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.stockDetail?.name).toBe('Apple'));
    const variant: IMarketStockTokenVariant = {
      tokenId: 'nvda-ondo',
      issuer: 'ondo',
      networkId: 'evm--1',
      contractAddress: '0xnvda',
      currency: 'USD',
      status: 'active',
      tradingEnabled: true,
    };
    const fetchedAt = Date.now() - 120_000;
    swrCacheUtils.set(
      swrKeys.marketStockDetail({ stockId: 'NVDA', locale: 'en-us' }),
      {
        stockId: 'NVDA',
        data: { stockId: 'NVDA', name: 'Nvidia' },
        fetchedAt,
        fetchedInSession: 'old-session',
      },
    );
    swrCacheUtils.set(
      swrKeys.marketStockTokenVariants({ stockId: 'NVDA', locale: 'en-us' }),
      {
        stockId: 'NVDA',
        items: [variant],
        defaultTokenId: variant.tokenId,
      },
    );
    serviceMarketV2.fetchMarketStockDetail.mockRejectedValue(
      new Error('offline'),
    );
    serviceMarketV2.fetchMarketStockTokenVariants.mockRejectedValue(
      new Error('offline'),
    );
    stockId = 'NVDA';
    rerender();
    await flushTaskQueues();
    await waitFor(() =>
      expect(result.current.isStockDetailLoading).toBe(false),
    );
    expect(result.current.stockDetail?.name).toBe('Nvidia');
    expect(result.current.tokenVariants).toEqual([variant]);
    expect(result.current.isStockDetailReady).toBe(false);
    expect(
      swrCacheUtils.get<{ fetchedAt: number }>(
        swrKeys.marketStockDetail({ stockId: 'NVDA', locale: 'en-us' }),
      )?.fetchedAt,
    ).toBe(fetchedAt);
  });

  it('releases initial layout loading when every token variant is paused', async () => {
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      items: [
        {
          tokenId: 'aapl-paused',
          issuer: 'ondo',
          networkId: 'evm--1',
          contractAddress: '0xpaused',
          currency: 'USD',
          status: 'paused',
          tradingEnabled: false,
        },
      ],
    });
    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });
    expect(result.current.isTokenVariantPending).toBe(true);
    await waitFor(() =>
      expect(result.current.isTokenVariantPending).toBe(false),
    );
    expect(result.current.selectedTokenVariant).toBeUndefined();
  });

  it('settles variant loading after a failed request with no cached variants', async () => {
    serviceMarketV2.fetchMarketStockTokenVariants.mockRejectedValue(
      new Error('utility unavailable'),
    );

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    await waitFor(() => {
      expect(result.current.isTokenVariantsError).toBe(true);
    });

    // A failed, settled request is a terminal state. The trade ticket can
    // show its cached price instead of waiting for a variant forever.
    expect(result.current.isTokenVariantPending).toBe(false);
    expect(result.current.selectedTokenVariant).toBeUndefined();
  });

  it('falls back to the first tradable token when the backend default is disabled', async () => {
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      defaultTokenId: 'aapl-paused',
      items: [
        {
          tokenId: 'aapl-paused',
          issuer: 'ondo',
          networkId: 'evm--1',
          contractAddress: '0xpaused',
          currency: 'USD',
          status: 'paused',
          tradingEnabled: false,
        },
        {
          tokenId: 'aapl-active',
          issuer: 'ondo',
          networkId: 'evm--56',
          contractAddress: '0xactive',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
      ],
    });

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    await waitFor(() => {
      expect(result.current.selectedTokenId).toBe('aapl-active');
    });
  });

  it('prefers the token variant selected by the stock route', async () => {
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      defaultTokenId: 'aapl-ondo',
      items: [
        {
          tokenId: 'aapl-xstock',
          issuer: 'xstock',
          networkId: 'sol--101',
          contractAddress: 'AAPLx',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
        {
          tokenId: 'aapl-ondo',
          issuer: 'ondo',
          networkId: 'evm--1',
          contractAddress: '0xaapl',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
      ],
    });

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider
        stockId="AAPL"
        initialNetworkId="sol--101"
        initialTokenAddress="AAPLx"
      >
        {children}
      </StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    await waitFor(() => {
      expect(result.current.selectedTokenId).toBe('aapl-xstock');
    });
  });

  it('applies a new route variant once and preserves subsequent manual selection', async () => {
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      defaultTokenId: 'aapl-ondo',
      items: [
        {
          tokenId: 'aapl-xstock',
          issuer: 'xstock',
          networkId: 'sol--101',
          contractAddress: 'AAPLx',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
        {
          tokenId: 'aapl-ondo',
          issuer: 'ondo',
          networkId: 'evm--1',
          contractAddress: '0xaapl',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
      ],
    });

    let routeNetwork = 'evm--1';
    let routeAddress = '0xaapl';
    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider
        stockId="AAPL"
        initialNetworkId={routeNetwork}
        initialTokenAddress={routeAddress}
      >
        {children}
      </StockDetailProvider>
    );
    const { result, rerender } = renderHook(() => useStockDetail(), {
      wrapper,
    });

    await waitFor(() =>
      expect(result.current.selectedTokenId).toBe('aapl-ondo'),
    );
    routeNetwork = 'sol--101';
    routeAddress = 'AAPLx';
    rerender();
    await waitFor(() =>
      expect(result.current.selectedTokenId).toBe('aapl-xstock'),
    );
    act(() => result.current.setSelectedTokenId('aapl-ondo'));
    await act(async () => {
      await result.current.retryTokenVariants();
    });
    expect(result.current.selectedTokenId).toBe('aapl-ondo');
  });

  it.each([
    {
      networkId: 'evm--1',
      address: '0xaabb',
      updatedAddress: '0xAaBb',
      expected: 'manual',
    },
    {
      networkId: 'sol--101',
      address: 'AAPLx',
      updatedAddress: 'AAPLX',
      expected: 'updated',
    },
  ])(
    'compares route addresses using $networkId identity rules',
    async ({ networkId, address, updatedAddress, expected }) => {
      serviceMarketV2.fetchMarketStockDetail.mockResolvedValue(null);
      serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
        stockId: 'AAPL',
        defaultTokenId: 'initial',
        items: [
          {
            tokenId: 'initial',
            issuer: 'xstock',
            networkId,
            contractAddress: address,
            currency: 'USD',
            status: 'active',
            tradingEnabled: true,
          },
          {
            tokenId: 'manual',
            issuer: 'ondo',
            networkId,
            contractAddress: 'manual-address',
            currency: 'USD',
            status: 'active',
            tradingEnabled: true,
          },
          ...(networkId === 'sol--101'
            ? [
                {
                  tokenId: 'updated',
                  issuer: 'xstock',
                  networkId,
                  contractAddress: updatedAddress,
                  currency: 'USD' as const,
                  status: 'active',
                  tradingEnabled: true,
                },
              ]
            : []),
        ],
      });
      let routeAddress = address;
      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider
          stockId="AAPL"
          initialNetworkId={networkId}
          initialTokenAddress={routeAddress}
        >
          {children}
        </StockDetailProvider>
      );
      const { result, rerender } = renderHook(() => useStockDetail(), {
        wrapper,
      });
      await waitFor(() =>
        expect(result.current.selectedTokenId).toBe('initial'),
      );
      act(() => result.current.setSelectedTokenId('manual'));
      routeAddress = updatedAddress;
      rerender();
      await waitFor(() =>
        expect(result.current.selectedTokenId).toBe(expected),
      );
    },
  );

  it('matches EVM route addresses without checksum casing', async () => {
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      defaultTokenId: 'aapl-xstock',
      items: [
        {
          tokenId: 'aapl-xstock',
          issuer: 'xstock',
          networkId: 'sol--101',
          contractAddress: 'AAPLx',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
        {
          tokenId: 'aapl-ondo',
          issuer: 'ondo',
          networkId: 'evm--1',
          contractAddress: '0xAaBbCcDd',
          currency: 'USD',
          status: 'active',
          tradingEnabled: true,
        },
      ],
    });

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider
        stockId="AAPL"
        initialNetworkId="evm--1"
        initialTokenAddress="0xaabbccdd"
      >
        {children}
      </StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    await waitFor(() => {
      expect(result.current.selectedTokenId).toBe('aapl-ondo');
    });
  });

  it('preserves the selected variant across polling failures and paused updates', async () => {
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    const activeVariants: IMarketStockTokenVariant[] = [
      {
        tokenId: 'aapl-xstock',
        issuer: 'xstock',
        networkId: 'sol--101',
        contractAddress: 'AAPLx',
        currency: 'USD',
        status: 'active',
        tradingEnabled: true,
      },
      {
        tokenId: 'aapl-ondo',
        issuer: 'ondo',
        networkId: 'evm--1',
        contractAddress: '0xaapl',
        currency: 'USD',
        status: 'active',
        tradingEnabled: true,
      },
    ];
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValueOnce({
      stockId: 'AAPL',
      defaultTokenId: 'aapl-xstock',
      items: activeVariants,
    });

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    await waitFor(() => {
      expect(result.current.selectedTokenId).toBe('aapl-xstock');
    });
    act(() => {
      result.current.setSelectedTokenId('aapl-ondo');
    });
    expect(result.current.selectedTokenId).toBe('aapl-ondo');

    serviceMarketV2.fetchMarketStockTokenVariants.mockRejectedValueOnce(
      new Error('temporary network failure'),
    );
    await act(async () => {
      await result.current.retryTokenVariants();
    });

    await waitFor(() => {
      expect(result.current.isTokenVariantsError).toBe(true);
      expect(result.current.tokenVariants).toEqual(activeVariants);
      expect(result.current.selectedTokenId).toBe('aapl-ondo');
    });

    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValueOnce({
      stockId: 'AAPL',
      defaultTokenId: 'aapl-xstock',
      items: [
        activeVariants[0],
        {
          ...activeVariants[1],
          status: 'paused',
          tradingEnabled: false,
        },
      ],
    });
    await act(async () => {
      await result.current.retryTokenVariants();
    });

    await waitFor(() => {
      expect(result.current.isTokenVariantsError).toBe(false);
      expect(result.current.selectedTokenId).toBe('aapl-ondo');
      expect(result.current.selectedTokenVariant?.status).toBe('paused');
    });
  });

  it('exposes a retryable detail error without treating it as empty data', async () => {
    serviceMarketV2.fetchMarketStockDetail.mockRejectedValueOnce(
      new Error('utility unavailable'),
    );
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      items: [],
    });

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    await waitFor(() => {
      expect(result.current.isStockDetailError).toBe(true);
    });

    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    await act(async () => {
      await result.current.retryStockDetail();
    });

    await waitFor(() => {
      expect(result.current.isStockDetailError).toBe(false);
      expect(result.current.stockDetail?.stockId).toBe('AAPL');
    });
  });

  it('exposes a retryable detail error when the stock is missing', async () => {
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValueOnce(null);
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      items: [],
    });

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    await waitFor(() => {
      expect(result.current.isStockDetailError).toBe(true);
    });
    expect(result.current.stockDetail).toBeUndefined();
  });

  it('keeps the last loaded detail when a refresh fails', async () => {
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValueOnce({
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      items: [],
    });

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    await waitFor(() => {
      expect(result.current.stockDetail?.stockId).toBe('AAPL');
      expect(result.current.isStockDetailReady).toBe(true);
    });

    // A failing refresh (the polling tick takes the same path) must leave the
    // loaded page alone instead of flipping it to the error state.
    serviceMarketV2.fetchMarketStockDetail.mockRejectedValue(
      new Error('utility unavailable'),
    );
    await act(async () => {
      await result.current.retryStockDetail();
    });

    expect(serviceMarketV2.fetchMarketStockDetail.mock.calls).toHaveLength(2);
    expect(result.current.stockDetail?.stockId).toBe('AAPL');
    expect(result.current.isStockDetailError).toBe(false);
    expect(result.current.isStockDetailReady).toBe(true);
  });

  it('does not let a superseded response replace the current stock fallback', async () => {
    const appleRequest = createDeferred<IMarketStockPublicDetail>();
    const appleDetail: IMarketStockPublicDetail = {
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    };
    const microsoftDetail: IMarketStockPublicDetail = {
      stockId: 'MSFT',
      symbol: 'MSFT',
      name: 'Microsoft Corp.',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    };
    serviceMarketV2.fetchMarketStockDetail
      .mockImplementationOnce(() => appleRequest.promise)
      .mockResolvedValueOnce(microsoftDetail)
      .mockRejectedValueOnce(new Error('temporary network failure'));
    serviceMarketV2.fetchMarketStockTokenVariants.mockImplementation(
      async ({ stockId }) => ({ stockId, items: [] }),
    );

    let stockId = 'AAPL';
    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId={stockId}>{children}</StockDetailProvider>
    );
    const { result, rerender } = renderHook(() => useStockDetail(), {
      wrapper,
    });

    await waitFor(() => {
      expect(serviceMarketV2.fetchMarketStockDetail.mock.calls).toContainEqual([
        { stockId: 'AAPL' },
      ]);
    });

    stockId = 'MSFT';
    rerender();
    await waitFor(() => {
      expect(result.current.stockDetail?.stockId).toBe('MSFT');
    });

    await act(async () => {
      appleRequest.resolve(appleDetail);
      await appleRequest.promise;
    });
    await act(async () => {
      await result.current.retryStockDetail();
    });

    expect(result.current.stockDetail?.stockId).toBe('MSFT');
    expect(result.current.isStockDetailError).toBe(false);
  });

  describe('route focus gating', () => {
    const mockLoadedStock = () => {
      serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
        stockId: 'AAPL',
        symbol: 'AAPL',
        name: 'Apple Inc.',
        logoUrl: '',
        assetType: 'stock',
        currency: 'USD',
        categories: [],
        aliases: [],
      });
      serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
        stockId: 'AAPL',
        items: [],
      });
    };

    it('holds the detail request while the route is blurred and issues it on focus', async () => {
      mockLoadedStock();
      act(() => {
        focusControl.__setFocus(false);
      });

      const wrapper = ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
      );
      const { result } = renderHook(() => useStockDetail(), { wrapper });

      await flushTaskQueues();
      await flushTaskQueues();

      // `checkIsFocused` must stay at its default: a blurred route never starts
      // the request, which is the same gate that keeps the polling loop parked.
      expect(serviceMarketV2.fetchMarketStockDetail.mock.calls).toHaveLength(0);

      act(() => {
        focusControl.__setFocus(true);
      });

      await waitFor(() => {
        expect(result.current.stockDetail?.stockId).toBe('AAPL');
      });
      expect(serviceMarketV2.fetchMarketStockDetail.mock.calls).toHaveLength(1);
    });

    it('parks the polling loop while blurred and resumes it on focus', async () => {
      mockLoadedStock();
      jest.useFakeTimers();

      try {
        const wrapper = ({ children }: PropsWithChildren) => (
          <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
        );
        renderHook(() => useStockDetail(), { wrapper });

        await act(async () => {
          await jest.advanceTimersByTimeAsync(0);
        });
        expect(serviceMarketV2.fetchMarketStockDetail.mock.calls).toHaveLength(
          1,
        );

        // Two polling windows with the page focused: the loop keeps ticking.
        await act(async () => {
          await jest.advanceTimersByTimeAsync(STOCK_DETAIL_POLLING_MS * 2);
        });
        const focusedCalls =
          serviceMarketV2.fetchMarketStockDetail.mock.calls.length;
        expect(focusedCalls).toBeGreaterThan(1);

        act(() => {
          focusControl.__setFocus(false);
        });
        await act(async () => {
          await jest.advanceTimersByTimeAsync(STOCK_DETAIL_POLLING_MS * 4);
        });

        // The whole point of the fix: leaving the page behind in the navigation
        // stack must stop the 15s quote refresh instead of running it forever.
        expect(serviceMarketV2.fetchMarketStockDetail.mock.calls.length).toBe(
          focusedCalls,
        );

        act(() => {
          focusControl.__setFocus(true);
        });
        await act(async () => {
          await jest.advanceTimersByTimeAsync(0);
        });
        const resumedCalls =
          serviceMarketV2.fetchMarketStockDetail.mock.calls.length;
        // Refocus re-fetches straight away — this is why `revalidateOnFocus` is
        // not set: it would add a second polling chain for the same page.
        expect(resumedCalls).toBeGreaterThan(focusedCalls);

        await act(async () => {
          await jest.advanceTimersByTimeAsync(STOCK_DETAIL_POLLING_MS * 2);
        });
        const afterResumeCalls =
          serviceMarketV2.fetchMarketStockDetail.mock.calls.length;
        // Exactly one chain is running again: two windows, two more ticks.
        expect(afterResumeCalls - resumedCalls).toBe(2);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it('exposes the network its portfolio data is scoped to', async () => {
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      items: [],
    });

    const wrapper = ({ children }: PropsWithChildren) => (
      <StockDetailProvider stockId="AAPL" initialNetworkId="evm--1">
        {children}
      </StockDetailProvider>
    );
    const { result } = renderHook(() => useStockDetail(), { wrapper });

    await waitFor(() => {
      expect(result.current.portfolioNetworkId).toBe('evm--1');
    });
  });

  it('scopes stockChartSelectionRef to the current stock visit', async () => {
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'GOOGL',
      symbol: 'GOOGL',
      name: 'Alphabet',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'GOOGL',
      items: [],
    });

    let stockId = 'GOOGL';
    const firstMount = renderHook(() => useStockDetail(), {
      wrapper: ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId={stockId}>{children}</StockDetailProvider>
      ),
    });

    await waitFor(() => {
      expect(firstMount.result.current.isStockDetailReady).toBe(true);
    });
    const firstRef = firstMount.result.current.stockChartSelectionRef;
    expect(firstRef).toBeDefined();
    if (firstRef) {
      firstRef.current = {
        range: '1D',
        session: 'overnight',
        lastSession: 'overnight',
      };
    }

    // Re-rendering for the same stock preserves the visit ref.
    firstMount.rerender();
    expect(firstMount.result.current.stockChartSelectionRef).toBe(firstRef);
    expect(firstMount.result.current.stockChartSelectionRef?.current).toEqual({
      range: '1D',
      session: 'overnight',
      lastSession: 'overnight',
    });

    // Switching stocks in place creates a fresh empty ref.
    stockId = 'MSFT';
    firstMount.rerender();
    expect(firstMount.result.current.stockChartSelectionRef).not.toBe(firstRef);
    expect(
      firstMount.result.current.stockChartSelectionRef?.current,
    ).toBeUndefined();

    // Unmounting and re-entering the same stock starts with an empty ref.
    firstMount.unmount();
    const secondMount = renderHook(() => useStockDetail(), {
      wrapper: ({ children }: PropsWithChildren) => (
        <StockDetailProvider stockId="GOOGL">{children}</StockDetailProvider>
      ),
    });
    await waitFor(() => {
      expect(secondMount.result.current.isStockDetailReady).toBe(true);
    });
    expect(secondMount.result.current.stockChartSelectionRef).not.toBe(
      firstRef,
    );
    expect(
      secondMount.result.current.stockChartSelectionRef?.current,
    ).toBeUndefined();
    secondMount.unmount();
  });

  it('omits stockChartSelectionRef for non-stock routes', () => {
    const { result, unmount } = renderHook(() => useStockDetail(), {
      wrapper: ({ children }: PropsWithChildren) => (
        <StockDetailProvider>{children}</StockDetailProvider>
      ),
    });
    expect(result.current.stockChartSelectionRef).toBeUndefined();
    unmount();
  });

  it('resets the chart entry when returning from another tab, but keeps it while staying on the same tab', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    serviceMarketV2.fetchMarketStockDetail.mockResolvedValue({
      stockId: 'GOOGL',
      symbol: 'GOOGL',
      name: 'Alphabet',
      logoUrl: '',
      assetType: 'stock',
      currency: 'USD',
      categories: [],
      aliases: [],
    });
    serviceMarketV2.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'GOOGL',
      items: [],
    });

    const tabListeners = new Set<() => void>();
    let tabIndex = 1;
    const tabState = () => ({
      type: 'tab',
      index: tabIndex,
      routes: [
        { key: 'tab-home', state: { key: 'stack-home' } },
        { key: 'tab-market', state: { key: 'stack-market' } },
      ],
    });
    const tabNavigation = {
      getState: tabState,
      addListener: (_event: string, listener: () => void) => {
        tabListeners.add(listener);
        return () => {
          tabListeners.delete(listener);
        };
      },
    };
    const stackNavigation = {
      getState: () => ({ type: 'stack', key: 'stack-market' }),
      getParent: () => tabNavigation,
    };
    const navigationValue = stackNavigation as unknown as ContextType<
      typeof NavigationContext
    >;

    const createWrapper = (value: ContextType<typeof NavigationContext>) => {
      function TabNavigationWrapper({ children }: PropsWithChildren) {
        return (
          <NavigationContext.Provider value={value}>
            <StockDetailProvider stockId="GOOGL">
              {children}
            </StockDetailProvider>
          </NavigationContext.Provider>
        );
      }
      return TabNavigationWrapper;
    };

    const { result, unmount } = renderHook(() => useStockDetail(), {
      wrapper: createWrapper(navigationValue),
    });

    await waitFor(() => {
      expect(result.current.isStockDetailReady).toBe(true);
    });
    const initialRef = result.current.stockChartSelectionRef;
    const initialEnteredAt = result.current.stockEnteredAt;
    expect(initialRef).toBeDefined();
    if (initialRef) {
      initialRef.current = {
        range: '1D',
        session: 'overnight',
        lastSession: 'overnight',
      };
    }

    // Same-tab state emissions (e.g. root modal open/close) keep the entry.
    now.mockReturnValue(1_800_000_030_000);
    act(() => {
      tabListeners.forEach((listener) => listener());
    });
    expect(result.current.stockChartSelectionRef).toBe(initialRef);
    expect(result.current.stockEnteredAt).toBe(initialEnteredAt);

    // Switching away to Wallet and back to Market creates a fresh chart entry.
    act(() => {
      tabIndex = 0;
      tabListeners.forEach((listener) => listener());
    });
    expect(result.current.stockChartSelectionRef).toBe(initialRef);

    now.mockReturnValue(1_800_000_060_000);
    act(() => {
      tabIndex = 1;
      tabListeners.forEach((listener) => listener());
    });
    expect(result.current.stockChartSelectionRef).not.toBe(initialRef);
    expect(result.current.stockChartSelectionRef?.current).toBeUndefined();
    expect(result.current.stockEnteredAt).toBe(1_800_000_060_000);

    unmount();
    now.mockRestore();
  });
});

describe('Stock detail status freshness', () => {
  const service = jest.mocked(backgroundApiProxy.serviceMarketV2);
  const stockKey = swrKeys.marketStockDetail({
    stockId: 'AAPL',
    locale: 'en-us',
  });
  const detail: IMarketStockPublicDetail = {
    stockId: 'AAPL',
    symbol: 'AAPL',
    name: 'Apple',
    logoUrl: '',
    assetType: 'stock',
    currency: 'USD',
    categories: [],
    aliases: [],
    marketStatus: { isOpen: false },
  };
  type ICacheResult = {
    stockId: string;
    data: IMarketStockPublicDetail;
    fetchedAt?: number;
    fetchedInSession?: string;
    requestFailed?: boolean;
  };
  const wrapper = ({ children }: PropsWithChildren) => (
    <StockDetailProvider stockId="AAPL">{children}</StockDetailProvider>
  );

  beforeEach(() => {
    mockLocale = 'en-US';
    service.fetchMarketStockDetail.mockReset();
    service.fetchMarketStockTokenVariants.mockReset();
    service.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      items: [],
    });
    focusControl.__resetFocus();
    swrCacheUtils.clearAll();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    swrCacheUtils.clearAll();
    swrCacheUtils.flushNow();
  });

  it('reuses a fresh same-session success after deserializing the cache', async () => {
    service.fetchMarketStockDetail.mockResolvedValueOnce(detail);
    const first = renderHook(() => useStockDetail(), { wrapper });
    await waitFor(() =>
      expect(first.result.current.isStockDetailReady).toBe(true),
    );
    first.unmount();
    swrCacheUtils.flushNow();
    swrCacheUtils.reloadFromStorage();
    service.fetchMarketStockDetail.mockReturnValueOnce(
      createDeferred<IMarketStockPublicDetail>().promise,
    );
    const second = renderHook(() => useStockDetail(), { wrapper });

    expect(second.result.current.isStockDetailReady).toBe(true);
    await flushTaskQueues();
    expect(service.fetchMarketStockDetail.mock.calls).toHaveLength(2);
    expect(second.result.current.isStockDetailReady).toBe(true);
  });

  it.each([
    [true, 'share', 'token'],
    [false, 'token', 'share'],
  ] as const)(
    'lets this visit decide the price source when cached isOpen=%s just changed',
    async (wasOpen, previewMode, settledMode) => {
      let now = 1_800_000_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
      service.fetchMarketStockDetail.mockResolvedValueOnce({
        ...detail,
        marketStatus: { isOpen: wasOpen },
      });
      const first = renderHook(() => useStockDetail(), { wrapper });
      await waitFor(() =>
        expect(first.result.current.isStockDetailReady).toBe(true),
      );
      expect(first.result.current.priceSource.priceMode).toBe(previewMode);
      first.unmount();

      // Still inside the status TTL, so the cached quote counts as ready.
      now += 10_000;
      const response = createDeferred<IMarketStockPublicDetail>();
      service.fetchMarketStockDetail.mockReturnValueOnce(response.promise);
      const second = renderHook(() => useStockDetail(), { wrapper });
      expect(second.result.current.isStockDetailReady).toBe(true);
      expect(second.result.current.priceSource.isPriceSourceReady).toBe(true);
      expect(second.result.current.priceSource.priceMode).toBe(previewMode);

      response.resolve({ ...detail, marketStatus: { isOpen: !wasOpen } });
      await waitFor(() =>
        expect(second.result.current.priceSource.priceMode).toBe(settledMode),
      );

      // This visit's first response locks the default against later polls.
      service.fetchMarketStockDetail.mockResolvedValueOnce({
        ...detail,
        marketStatus: { isOpen: wasOpen },
      });
      await act(async () => second.result.current.retryStockDetail());
      expect(second.result.current.stockDetail?.marketStatus?.isOpen).toBe(
        wasOpen,
      );
      expect(second.result.current.priceSource.priceMode).toBe(settledMode);
    },
  );

  it.each([undefined, 'previous-ui-session'])(
    'does not trust a cold cache with session %s or renew it on failure',
    async (fetchedInSession) => {
      let now = 1_800_000_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
      swrCacheUtils.set(stockKey, {
        stockId: 'AAPL',
        data: detail,
        fetchedAt: now,
        fetchedInSession,
      });
      const cachedAt = swrCacheUtils.getWithTimestamp(stockKey)?.updatedAt;
      now += 1000;
      service.fetchMarketStockDetail.mockRejectedValue(new Error('offline'));
      const { result } = renderHook(() => useStockDetail(), { wrapper });

      expect(result.current.stockDetail).toEqual(detail);
      expect(result.current.isStockDetailReady).toBe(false);
      await waitFor(() =>
        expect(result.current.isStockDetailStatusError).toBe(true),
      );
      expect(result.current.stockDetail).toEqual(detail);
      expect(result.current.isStockDetailError).toBe(false);
      expect(result.current.isStockDetailReady).toBe(false);
      expect(swrCacheUtils.getWithTimestamp(stockKey)?.updatedAt).toBe(
        cachedAt,
      );
    },
  );

  it('does not extend successful freshness across failed refreshes and remounts', async () => {
    let now = 1_800_000_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    service.fetchMarketStockDetail.mockResolvedValueOnce(detail);
    const first = renderHook(() => useStockDetail(), { wrapper });
    await waitFor(() =>
      expect(first.result.current.isStockDetailReady).toBe(true),
    );
    const original = swrCacheUtils.getWithTimestamp<ICacheResult>(stockKey);
    service.fetchMarketStockDetail.mockRejectedValue(new Error('offline'));
    now += 30_000;
    await act(async () => first.result.current.retryStockDetail());
    expect(first.result.current.isStockDetailReady).toBe(true);
    expect(first.result.current.isStockDetailStatusError).toBe(false);

    now += 31_000;
    await act(async () => first.result.current.retryStockDetail());
    expect(first.result.current.stockDetail).toEqual(detail);
    expect(first.result.current.isStockDetailReady).toBe(false);
    expect(first.result.current.isStockDetailStatusError).toBe(true);
    const cached = swrCacheUtils.getWithTimestamp<ICacheResult>(stockKey);
    expect(cached?.updatedAt).toBe(original?.updatedAt);
    expect(cached?.data.fetchedAt).toBe(original?.data.fetchedAt);
    expect(cached?.data.requestFailed).toBeUndefined();
    first.unmount();
    service.fetchMarketStockDetail.mockReturnValueOnce(
      createDeferred<IMarketStockPublicDetail>().promise,
    );
    const second = renderHook(() => useStockDetail(), { wrapper });
    expect(second.result.current.isStockDetailReady).toBe(false);
  });

  it('does not reuse another locale after its request fails', async () => {
    service.fetchMarketStockDetail.mockResolvedValueOnce(detail);
    const { result, rerender } = renderHook(() => useStockDetail(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isStockDetailReady).toBe(true));
    mockLocale = 'es-ES';
    service.fetchMarketStockDetail.mockRejectedValue(new Error('offline'));
    rerender();
    expect(result.current.stockDetail).toBeUndefined();
    expect(result.current.isStockDetailReady).toBe(false);
    await waitFor(() =>
      expect(result.current.isStockDetailStatusError).toBe(true),
    );
    expect(result.current.stockDetail).toBeUndefined();
  });

  it('exposes retry after status expires during a hanging refresh and recovers', async () => {
    jest.useFakeTimers({ now: 1_800_000_000_000 });
    const pendingRefresh = createDeferred<IMarketStockPublicDetail>();
    const refreshedDetail = { ...detail, marketStatus: { isOpen: true } };
    service.fetchMarketStockDetail
      .mockResolvedValueOnce(detail)
      .mockReturnValueOnce(pendingRefresh.promise)
      .mockResolvedValue(refreshedDetail);
    const { result, unmount } = renderHook(() => useStockDetail(), { wrapper });
    await act(async () => jest.advanceTimersByTimeAsync(0));
    expect(result.current.isStockDetailReady).toBe(true);
    await act(async () => jest.advanceTimersByTimeAsync(15_000));
    expect(service.fetchMarketStockDetail.mock.calls).toHaveLength(2);
    expect(result.current.isStockDetailLoading).toBe(true);
    await act(async () => jest.advanceTimersByTimeAsync(45_000));
    expect(result.current.isStockDetailReady).toBe(false);
    expect(result.current.isStockDetailStatusError).toBe(true);
    expect(result.current.stockDetail).toEqual(detail);
    expect(result.current.isStockDetailLoading).toBe(true);

    await act(async () => result.current.retryStockDetail());
    expect(service.fetchMarketStockDetail.mock.calls).toHaveLength(3);
    expect(result.current.isStockDetailReady).toBe(true);
    expect(result.current.isStockDetailStatusError).toBe(false);
    expect(result.current.stockDetail).toEqual(refreshedDetail);

    await act(async () => pendingRefresh.resolve(detail));
    expect(result.current.stockDetail).toEqual(refreshedDetail);
    expect(result.current.isStockDetailReady).toBe(true);

    service.fetchMarketStockDetail.mockRejectedValueOnce(new Error('offline'));
    await act(async () => result.current.retryStockDetail());
    expect(result.current.stockDetail).toEqual(refreshedDetail);
    expect(result.current.isStockDetailReady).toBe(true);
    expect(result.current.isStockDetailStatusError).toBe(false);
    unmount();
  });

  it('keeps context reference stable across unchanged token variant polling ticks', async () => {
    jest.useFakeTimers({ now: 1_800_000_000_000 });
    const baseVariant: IMarketStockTokenVariant = {
      tokenId: 'aapl-ondo',
      issuer: 'ondo',
      networkId: 'evm--1',
      contractAddress: '0xaapl',
      currency: 'USD',
      status: 'active',
      tradingEnabled: true,
    };
    service.fetchMarketStockDetail.mockResolvedValue(detail);
    service.fetchMarketStockTokenVariants
      .mockResolvedValueOnce({
        stockId: 'AAPL',
        defaultTokenId: 'aapl-ondo',
        items: [{ ...baseVariant }],
      })
      .mockResolvedValueOnce({
        stockId: 'AAPL',
        defaultTokenId: 'aapl-ondo',
        items: [{ ...baseVariant }],
      })
      .mockResolvedValueOnce({
        stockId: 'AAPL',
        defaultTokenId: 'aapl-ondo',
        items: [{ ...baseVariant, status: 'paused', tradingEnabled: false }],
      });

    let renderCount = 0;
    const { result, unmount } = renderHook(
      () => {
        renderCount += 1;
        return useStockDetail();
      },
      { wrapper },
    );

    await act(async () => jest.advanceTimersByTimeAsync(0));
    expect(result.current.tokenVariants).toHaveLength(1);
    expect(result.current.isTokenVariantsLoading).toBe(false);
    const settledVariantsRef = result.current.tokenVariants;
    const settledRenderCount = renderCount;

    // 6s background poll returns an equivalent payload: no consumer re-render.
    await act(async () => jest.advanceTimersByTimeAsync(6000));
    expect(service.fetchMarketStockTokenVariants.mock.calls).toHaveLength(2);
    expect(renderCount).toBe(settledRenderCount);
    expect(result.current.tokenVariants).toBe(settledVariantsRef);
    expect(result.current.isTokenVariantsLoading).toBe(false);

    // Next 6s poll changes variant status: consumers update immediately.
    await act(async () => jest.advanceTimersByTimeAsync(6000));
    expect(service.fetchMarketStockTokenVariants.mock.calls).toHaveLength(3);
    expect(renderCount).toBeGreaterThan(settledRenderCount);
    expect(result.current.tokenVariants[0].tradingEnabled).toBe(false);
    unmount();
  });

  it('keeps retry loading state when a stale token-variant poll resolves after a newer request fails', async () => {
    jest.useFakeTimers({ now: 1_800_000_000_000 });
    const baseVariant: IMarketStockTokenVariant = {
      tokenId: 'aapl-ondo',
      issuer: 'ondo',
      networkId: 'evm--1',
      contractAddress: '0xaapl',
      currency: 'USD',
      status: 'active',
      tradingEnabled: true,
    };
    const stalePoll = createDeferred<IMarketStockTokenVariantsResponse>();
    const recoveryRetry = createDeferred<IMarketStockTokenVariantsResponse>();

    service.fetchMarketStockDetail.mockResolvedValue(detail);
    service.fetchMarketStockTokenVariants
      .mockResolvedValueOnce({
        stockId: 'AAPL',
        defaultTokenId: 'aapl-ondo',
        items: [{ ...baseVariant }],
      })
      .mockReturnValueOnce(stalePoll.promise)
      .mockRejectedValueOnce(new Error('network error'))
      .mockReturnValueOnce(recoveryRetry.promise);

    const { result, unmount } = renderHook(() => useStockDetail(), { wrapper });

    await act(async () => jest.advanceTimersByTimeAsync(0));
    expect(result.current.tokenVariants).toHaveLength(1);
    expect(result.current.isTokenVariantsLoading).toBe(false);

    // 6s poll A starts and remains pending while newer retry B starts and fails.
    await act(async () => jest.advanceTimersByTimeAsync(6000));
    expect(service.fetchMarketStockTokenVariants.mock.calls).toHaveLength(2);

    await act(async () => result.current.retryTokenVariants());
    expect(service.fetchMarketStockTokenVariants.mock.calls).toHaveLength(3);
    expect(result.current.isTokenVariantsError).toBe(true);
    expect(result.current.isTokenVariantsLoading).toBe(false);

    // Stale poll A later resolves; its result is discarded and must not clear
    // the failure flag that re-enables loading UI for the next retry.
    await act(async () => {
      stalePoll.resolve({
        stockId: 'AAPL',
        defaultTokenId: 'aapl-ondo',
        items: [{ ...baseVariant }],
      });
      await Promise.resolve();
    });
    expect(result.current.isTokenVariantsError).toBe(true);

    let recoveryPromise: Promise<void> | undefined;
    await act(async () => {
      recoveryPromise = result.current.retryTokenVariants();
      await Promise.resolve();
    });
    expect(result.current.isTokenVariantsLoading).toBe(true);

    await act(async () => {
      recoveryRetry.resolve({
        stockId: 'AAPL',
        defaultTokenId: 'aapl-ondo',
        items: [{ ...baseVariant }],
      });
      await recoveryPromise;
    });
    expect(result.current.isTokenVariantsLoading).toBe(false);
    expect(result.current.isTokenVariantsError).toBe(false);
    unmount();
  });
});
