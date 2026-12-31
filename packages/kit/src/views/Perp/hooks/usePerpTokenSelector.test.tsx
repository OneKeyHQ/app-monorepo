/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';
import { Provider, createStore } from 'jotai';

import {
  ProviderJotaiContextHyperliquid,
  perpsAllAssetCtxsAtom,
  usePerpsCtxByCoin,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { spotAssetCtxsMapAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { ITokenSearchAliases } from '@onekeyhq/shared/src/utils/perpsUtils';
import type {
  IPerpsAssetCtx,
  IPerpsUniverse,
  ISpotUniverse,
} from '@onekeyhq/shared/types/hyperliquid';

import {
  usePerpTokenSelector,
  useTokenSelectorListQuotes,
  useTokenSelectorSpotQuotes,
} from './usePerpTokenSelector';
import { useSpotAssetCtxByPair } from './useSpotAssetCtxByPair';

import type { ITokenSelectorListItem } from '../components/TokenSelector/PerpTokenSelector';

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

function createQuoteFeeds() {
  const store = createStore();
  const PerpsProvider = createWrapper(store);
  return {
    wrapper: ({ children }: { children?: ReactNode }) => (
      <Provider store={store}>
        <PerpsProvider>{children}</PerpsProvider>
      </Provider>
    ),
    spot: (markPx: string) =>
      act(() => {
        store.set(spotAssetCtxsMapAtom.atom(), { '@1': { markPx } });
      }),
    perp: (markPx: string) =>
      act(() => {
        store.set(perpsAllAssetCtxsAtom(), {
          assetCtxsByDex: [[{ markPx } as IPerpsAssetCtx]],
        });
      }),
  };
}

it('only updates for the markets represented by the native rows', () => {
  const feeds = createQuoteFeeds();
  const perp = { dexIndex: 0, index: 0 };
  const spot = {
    dexIndex: -1,
    index: 0,
    spotUniverse: { name: '@1' } as ISpotUniverse,
  };
  const { result, rerender } = renderHook(
    (items: ITokenSelectorListItem[]) => useTokenSelectorListQuotes(items),
    { wrapper: feeds.wrapper, initialProps: [perp] },
  );
  const initial = result.current;
  feeds.spot('1');
  expect(result.current).toBe(initial);
  feeds.perp('2');
  expect(result.current.assetCtxsByDex?.[0][0].markPx).toBe('2');

  rerender([spot]);
  const spotOnly = result.current;
  expect(spotOnly.spotPriceMap['@1'].markPx).toBe('1');
  feeds.perp('3');
  expect(result.current).toBe(spotOnly);
  feeds.spot('4');
  expect(result.current.spotPriceMap['@1'].markPx).toBe('4');

  rerender([perp, spot]);
  feeds.perp('5');
  expect(result.current.assetCtxsByDex?.[0][0].markPx).toBe('5');
  feeds.spot('6');
  expect(result.current.spotPriceMap['@1'].markPx).toBe('6');

  rerender([]);
  const empty = result.current;
  feeds.spot('7');
  feeds.perp('8');
  expect(result.current).toBe(empty);
});

it('pauses retained pages and reads current quotes on preview', () => {
  const feeds = createQuoteFeeds();
  const items = [
    { dexIndex: 0, index: 0 },
    { dexIndex: -1, index: 0, spotUniverse: { name: '@1' } as ISpotUniverse },
  ];
  const { result, rerender } = renderHook(
    (visible: boolean) => useTokenSelectorListQuotes(items, visible),
    { wrapper: feeds.wrapper, initialProps: false },
  );
  const hidden = result.current;
  feeds.spot('1');
  feeds.perp('2');
  expect(result.current).toBe(hidden);
  rerender(true);
  expect(result.current.spotPriceMap['@1'].markPx).toBe('1');
  expect(result.current.assetCtxsByDex?.[0][0].markPx).toBe('2');
  rerender(false);
  const paused = result.current;
  expect(paused.spotPriceMap['@1']?.markPx).toBe('1');
  expect(paused.assetCtxsByDex?.[0][0].markPx).toBe('2');
  feeds.spot('3');
  feeds.perp('4');
  expect(result.current).toBe(paused);
  rerender(true);
  expect(result.current.spotPriceMap['@1'].markPx).toBe('3');
  expect(result.current.assetCtxsByDex?.[0][0].markPx).toBe('4');
});

it('keeps hidden row quotes without subscribing or reusing another instrument', () => {
  const feeds = createQuoteFeeds();
  const { result, rerender } = renderHook(
    ({ active, index }) => ({
      perp: usePerpsCtxByCoin(0, index, active)?.markPx,
      spot: useSpotAssetCtxByPair(`@${index + 1}`, active)?.markPx,
    }),
    { wrapper: feeds.wrapper, initialProps: { active: true, index: 0 } },
  );
  feeds.perp('10');
  feeds.spot('20');
  expect(result.current).toEqual({ perp: '10', spot: '20' });
  const live = result.current;
  feeds.perp('10');
  feeds.spot('20');
  expect(result.current).toBe(live);
  rerender({ active: false, index: 0 });
  const paused = result.current;
  expect(paused).toEqual({ perp: '10', spot: '20' });
  feeds.perp('11');
  feeds.spot('21');
  expect(result.current).toBe(paused);
  rerender({ active: false, index: 1 });
  expect(result.current).toStrictEqual({ perp: undefined, spot: undefined });
  rerender({ active: false, index: 0 });
  expect(result.current).toEqual({ perp: '11', spot: '21' });
  rerender({ active: true, index: 0 });
  feeds.perp('12');
  feeds.spot('22');
  expect(result.current).toEqual({ perp: '12', spot: '22' });
});

it('hydrates spot sorting once and reads fresh prices on demand', () => {
  const feeds = createQuoteFeeds();
  const { result, rerender } = renderHook(
    (mode: 'initial' | 'off') => useTokenSelectorSpotQuotes(mode),
    { wrapper: feeds.wrapper, initialProps: 'initial' as 'initial' | 'off' },
  );
  feeds.spot('1');
  expect(result.current['@1'].markPx).toBe('1');
  feeds.spot('2');
  expect(result.current['@1'].markPx).toBe('1');
  rerender('initial');
  expect(result.current['@1'].markPx).toBe('2');
  rerender('off');
  const inactive = result.current;
  expect(inactive).toEqual({});
  feeds.spot('3');
  expect(result.current).toBe(inactive);
  rerender('initial');
  expect(result.current['@1'].markPx).toBe('3');
});
