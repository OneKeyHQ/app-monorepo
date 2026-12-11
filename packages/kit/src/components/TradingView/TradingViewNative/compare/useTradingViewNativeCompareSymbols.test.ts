/**
 * @jest-environment jsdom
 */

import { act, renderHook, waitFor } from '@testing-library/react';

import {
  TRADING_VIEW_NATIVE_COMPARE_COLORS,
  TRADING_VIEW_NATIVE_MAX_COMPARE_SYMBOLS,
  addTradingViewNativeCompareSymbol,
  getTradingViewNativeCompareStorageKey,
  getTradingViewNativeNextCompareColor,
  parseTradingViewNativeCompareSymbols,
  useTradingViewNativeCompareSymbols,
} from './useTradingViewNativeCompareSymbols';

import type {
  ITradingViewNativeCompareSymbol,
  ITradingViewNativeCompareSymbolCandidate,
} from './types';

const mockSavedValues = new Map<string, string>();

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockSavedValues.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockSavedValues.set(key, value);
    }),
  },
}));

function candidate(coin: string): ITradingViewNativeCompareSymbolCandidate {
  return {
    key: `hyperliquid:mainnet:${coin}`,
    source: { coin, environment: 'mainnet', kind: 'hyperliquid' },
    symbol: `${coin}USDC`,
  };
}

describe('TradingViewNative compare symbols', () => {
  it('keeps them per namespace and split-view panel', () => {
    expect(getTradingViewNativeCompareStorageKey({ namespace: 'perps' })).toBe(
      'trading-view-native-compare:v1:perps',
    );
    expect(getTradingViewNativeCompareStorageKey({ panelId: 'panel-2' })).toBe(
      'trading-view-native-compare:v1:market:panel:panel-2',
    );
  });

  it('adds a symbol with the first free color', () => {
    const first = addTradingViewNativeCompareSymbol(
      [],
      candidate('ETH'),
      'percent',
    );
    expect(first).toEqual([
      {
        color: TRADING_VIEW_NATIVE_COMPARE_COLORS[0],
        key: 'hyperliquid:mainnet:ETH',
        mode: 'percent',
        source: { coin: 'ETH', environment: 'mainnet', kind: 'hyperliquid' },
        symbol: 'ETHUSDC',
      },
    ]);
    const second = addTradingViewNativeCompareSymbol(
      first,
      candidate('BTC'),
      'pane',
    );
    expect(second[1]).toMatchObject({
      color: TRADING_VIEW_NATIVE_COMPARE_COLORS[1],
      mode: 'pane',
    });
    // A freed color goes to the next symbol.
    expect(getTradingViewNativeNextCompareColor([second[1]])).toBe(
      TRADING_VIEW_NATIVE_COMPARE_COLORS[0],
    );
  });

  it('moves an added symbol to another mode and shows it again', () => {
    const symbols: ITradingViewNativeCompareSymbol[] = [
      {
        ...candidate('ETH'),
        color: TRADING_VIEW_NATIVE_COMPARE_COLORS[0],
        hidden: true,
        mode: 'percent',
      },
    ];
    expect(
      addTradingViewNativeCompareSymbol(
        symbols,
        candidate('ETH'),
        'priceScale',
      ),
    ).toEqual([{ ...symbols[0], hidden: false, mode: 'priceScale' }]);
  });

  it('stops at the limit', () => {
    let symbols: readonly ITradingViewNativeCompareSymbol[] = [];
    for (
      let index = 0;
      index <= TRADING_VIEW_NATIVE_MAX_COMPARE_SYMBOLS;
      index += 1
    ) {
      symbols = addTradingViewNativeCompareSymbol(
        symbols,
        candidate(`T${index}`),
        'percent',
      );
    }
    expect(symbols).toHaveLength(TRADING_VIEW_NATIVE_MAX_COMPARE_SYMBOLS);
  });

  it('reads back only valid saved symbols, once each', () => {
    const valid = {
      ...candidate('ETH'),
      color: TRADING_VIEW_NATIVE_COMPARE_COLORS[0],
      mode: 'percent',
    };
    expect(
      parseTradingViewNativeCompareSymbols(
        JSON.stringify([
          valid,
          valid,
          { ...valid, key: 'x', mode: 'somewhere' },
          { ...valid, key: 'y', source: { kind: 'unknown' } },
          null,
        ]),
      ),
    ).toEqual([valid]);
    expect(parseTradingViewNativeCompareSymbols('not json')).toEqual([]);
    expect(parseTradingViewNativeCompareSymbols(null)).toEqual([]);
  });

  it('keeps what another tab saved since this one read the symbols', async () => {
    const storageKey = getTradingViewNativeCompareStorageKey({
      namespace: 'perps',
      panelId: 'tabs',
    });
    // Two tabs with the same panel, each with the symbols it read on opening.
    const first = renderHook(() =>
      useTradingViewNativeCompareSymbols({ enabled: true, storageKey }),
    );
    const second = renderHook(() =>
      useTradingViewNativeCompareSymbols({ enabled: true, storageKey }),
    );
    await waitFor(() => expect(first.result.current.isReady).toBe(true));
    await waitFor(() => expect(second.result.current.isReady).toBe(true));
    act(() => first.result.current.add(candidate('ETH'), 'percent'));
    await waitFor(() =>
      expect(
        parseTradingViewNativeCompareSymbols(mockSavedValues.get(storageKey)),
      ).toHaveLength(1),
    );
    act(() => second.result.current.add(candidate('SOL'), 'pane'));
    await waitFor(() =>
      expect(second.result.current.symbols.map(({ key }) => key)).toEqual([
        'hyperliquid:mainnet:ETH',
        'hyperliquid:mainnet:SOL',
      ]),
    );
    expect(
      parseTradingViewNativeCompareSymbols(mockSavedValues.get(storageKey)).map(
        ({ color, key, mode }) => ({ color, key, mode }),
      ),
    ).toEqual([
      {
        color: TRADING_VIEW_NATIVE_COMPARE_COLORS[0],
        key: 'hyperliquid:mainnet:ETH',
        mode: 'percent',
      },
      {
        color: TRADING_VIEW_NATIVE_COMPARE_COLORS[1],
        key: 'hyperliquid:mainnet:SOL',
        mode: 'pane',
      },
    ]);
    first.unmount();
    second.unmount();
  });
});
