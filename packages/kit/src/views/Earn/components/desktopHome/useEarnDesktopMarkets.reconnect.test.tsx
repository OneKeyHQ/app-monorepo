/** @jest-environment jsdom */

import * as React from 'react';
import type { ReactNode } from 'react';

import { act, render, renderHook, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { useEarnDesktopMarkets } from './useEarnDesktopHomeData';

const mockFetch = jest.fn<Promise<IBorrowMarketItem[]>, []>();
const mockReserves = jest.fn<Promise<unknown>, [unknown]>();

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
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getBorrowMarketsStrict: () => mockFetch(),
      getBorrowReserves: (args: unknown) => mockReserves(args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
}));
jest.mock('../../../Borrow/hooks/useBorrowMarkets', () => ({
  useBorrowMarkets: () => ({
    markets: [],
    isLoading: false,
    refetchMarkets: async () => undefined,
  }),
}));
jest.mock('../../../Borrow/hooks/useBorrowReserves', () => ({
  isBorrowReservesPayloadUsable: (value: unknown) => Boolean(value),
}));

const market: IBorrowMarketItem = {
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress: '0xmarket',
  name: 'Aave',
  logoURI: '',
  network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
};

it('loads public markets on narrowing without waiting for the next poll', async () => {
  const wasNative = platformEnv.isNative;
  platformEnv.isNative = false;
  mockFetch.mockResolvedValue([market]);
  mockReserves.mockClear().mockResolvedValue({
    supply: { assets: [] },
    borrowed: { assets: [] },
  });
  try {
    const view = renderHook(
      ({ wide }) =>
        useEarnDesktopMarkets({
          isActive: true,
          useStrictDesktop: true,
          enabled: !wide,
        }),
      { initialProps: { wide: true } },
    );
    await waitFor(() => expect(view.result.current.isListReady).toBe(true));
    expect(mockReserves).not.toHaveBeenCalled();
    view.rerender({ wide: false });
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(mockReserves).toHaveBeenCalledTimes(1);
    expect(view.result.current.isPublicMarketCurrent(market)).toBe(true);
    view.unmount();
  } finally {
    platformEnv.isNative = wasNative;
  }
});

// React 19 exposes Activity at runtime, ahead of the installed React types.
const Activity = (
  React as typeof React & {
    Activity: React.ComponentType<{
      mode: 'visible' | 'hidden';
      children?: ReactNode;
    }>;
  }
).Activity;

it('refreshes reserves after a retained desktop surface reconnects effects', async () => {
  const wasNative = platformEnv.isNative;
  platformEnv.isNative = false;
  mockFetch.mockResolvedValue([market]);
  mockReserves.mockResolvedValue({
    supply: { assets: [] },
    borrowed: { assets: [] },
  });
  const resultRef: { current?: ReturnType<typeof useEarnDesktopMarkets> } = {};
  function Probe() {
    resultRef.current = useEarnDesktopMarkets({
      isActive: true,
      useStrictDesktop: true,
    });
    return null;
  }
  try {
    const view = render(
      <Activity mode="visible">
        <Probe />
      </Activity>,
    );
    await waitFor(() => expect(resultRef.current?.isLoaded).toBe(true));
    view.rerender(
      <Activity mode="hidden">
        <Probe />
      </Activity>,
    );
    view.rerender(
      <Activity mode="visible">
        <Probe />
      </Activity>,
    );
    await act(async () => {
      await resultRef.current?.retryList();
    });
    await waitFor(() => {
      expect(resultRef.current?.listGeneration).toBe(2);
      expect(resultRef.current?.isLoaded).toBe(true);
    });
    expect(resultRef.current?.markets).toHaveLength(1);
    view.unmount();
  } finally {
    platformEnv.isNative = wasNative;
  }
});
