import {
  TRADING_VIEW_NATIVE_COMPARE_COLORS,
  TRADING_VIEW_NATIVE_MAX_COMPARE_SYMBOLS,
  addTradingViewNativeCompareSymbol,
  getTradingViewNativeCompareStorageKey,
  getTradingViewNativeNextCompareColor,
  parseTradingViewNativeCompareSymbols,
} from './useTradingViewNativeCompareSymbols';

import type {
  ITradingViewNativeCompareSymbol,
  ITradingViewNativeCompareSymbolCandidate,
} from './types';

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
});
