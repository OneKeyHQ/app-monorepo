/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';
import { createStore } from 'jotai';

import { ProviderJotaiContextHyperliquid } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import type { ITokenSearchAliases } from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IPerpsUniverse } from '@onekeyhq/shared/types/hyperliquid';

import { usePerpTokenSelector } from './usePerpTokenSelector';

const mockGetTradingUniverse = jest.fn<
  Promise<{ universesByDex: IPerpsUniverse[][] }>,
  []
>();
const mockGetTokenSearchAliases = jest.fn<
  Promise<ITokenSearchAliases | undefined>,
  []
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getTradingUniverse: () => mockGetTradingUniverse(),
      getTokenSearchAliases: () => mockGetTokenSearchAliases(),
      refreshTradingMeta: async () => undefined,
    },
  },
}));
jest.mock('@onekeyhq/kit/src/views/Perp/hooks/usePerpsTradingUiMode', () => ({
  usePerpsTradingUiMode: () => 'pro',
}));

// Each bg read returns a fresh copy, like the real RPC does.
function serveUniverse() {
  mockGetTradingUniverse.mockImplementation(async () => ({
    universesByDex: [
      [
        {
          name: 'BTC',
          assetId: 0,
          maxLeverage: 40,
          szDecimals: 5,
          marginTableId: 0,
        },
        {
          name: 'ETH',
          assetId: 1,
          maxLeverage: 25,
          szDecimals: 4,
          marginTableId: 0,
        },
      ],
    ],
  }));
  mockGetTokenSearchAliases.mockImplementation(async () => ({
    BTC: { subtitle: 'Bitcoin', aliases: ['bitcoin'] },
  }));
}

function createWrapper(store: ReturnType<typeof createStore>) {
  return function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <ProviderJotaiContextHyperliquid store={store}>
        {children}
      </ProviderJotaiContextHyperliquid>
    );
  };
}

describe('usePerpTokenSelector', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    serveUniverse();
  });

  it('keeps the asset list when a reopened selector loads the same universe again', async () => {
    const store = createStore();
    const wrapper = createWrapper(store);
    const first = renderHook(() => usePerpTokenSelector(), { wrapper });
    await waitFor(() => {
      expect(first.result.current.assetsByDex[0]).toHaveLength(2);
    });
    // The first mount may also refresh trading meta and read once more.
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });
    });
    first.unmount();
    const readsBeforeReopen = mockGetTokenSearchAliases.mock.calls.length;

    // The reopened selector starts from the store, then reads the bg again.
    const second = renderHook(() => usePerpTokenSelector(), { wrapper });
    const assetsByDexOnOpen = second.result.current.assetsByDex;
    expect(assetsByDexOnOpen[0]).toHaveLength(2);
    await waitFor(() => {
      expect(mockGetTokenSearchAliases.mock.calls.length).toBeGreaterThan(
        readsBeforeReopen,
      );
    });
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });
    });

    expect(second.result.current.assetsByDex).toBe(assetsByDexOnOpen);
  });

  it('updates the asset list when the universe changes', async () => {
    const store = createStore();
    const wrapper = createWrapper(store);
    const first = renderHook(() => usePerpTokenSelector(), { wrapper });
    await waitFor(() => {
      expect(first.result.current.assetsByDex[0]).toHaveLength(2);
    });
    first.unmount();

    mockGetTradingUniverse.mockImplementation(async () => ({
      universesByDex: [
        [
          {
            name: 'BTC',
            assetId: 0,
            maxLeverage: 40,
            szDecimals: 5,
            marginTableId: 0,
          },
          {
            name: 'ETH',
            assetId: 1,
            maxLeverage: 25,
            szDecimals: 4,
            marginTableId: 0,
          },
          {
            name: 'SOL',
            assetId: 2,
            maxLeverage: 20,
            szDecimals: 2,
            marginTableId: 0,
          },
        ],
      ],
    }));
    const second = renderHook(() => usePerpTokenSelector(), { wrapper });
    await waitFor(() => {
      expect(second.result.current.assetsByDex[0]).toHaveLength(3);
    });
  });
});
