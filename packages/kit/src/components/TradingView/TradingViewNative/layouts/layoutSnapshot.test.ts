import {
  createPerpsTradingViewNativeIndicatorSettings,
  createTradingViewNativeChartSettings,
  createTradingViewNativeIndicatorSettings,
} from '@onekeyhq/shared/types/tradingViewNative';
import type { ITradingViewNativeSource } from '@onekeyhq/shared/types/tradingViewNative';

import {
  createTradingViewNativeLayoutSnapshot,
  getTradingViewNativeLayoutMultiChart,
  getTradingViewNativeLayoutSnapshotSignature,
  getTradingViewNativeLayoutSnapshotSummary,
  normalizeTradingViewNativeLayoutSnapshot,
} from './layoutSnapshot';

import type { ITradingViewNativeLayoutSnapshot } from './layoutSnapshot';

const coin = (name: string): ITradingViewNativeSource => ({
  kind: 'hyperliquid',
  coin: name,
  environment: 'mainnet',
});

function snapshot(
  patch: Partial<ITradingViewNativeLayoutSnapshot> = {},
): ITradingViewNativeLayoutSnapshot {
  return {
    version: 1,
    chartSettings: createTradingViewNativeChartSettings(),
    indicatorSettings: createTradingViewNativeIndicatorSettings(),
    intervals: {},
    indicatorPanes: {},
    ...patch,
  };
}

describe('normalizeTradingViewNativeLayoutSnapshot', () => {
  it('drops snapshots of another version or shape', () => {
    for (const value of [undefined, null, 'x', [], { version: 2 }]) {
      expect(normalizeTradingViewNativeLayoutSnapshot(value)).toBeUndefined();
    }
  });

  it('repairs each part of a saved snapshot', () => {
    expect(
      normalizeTradingViewNativeLayoutSnapshot({
        version: 1,
        chartSettings: { chartType: 'line' },
        indicatorSettings: 'broken',
        intervals: { perps: '240', 'perps:panel:panel-2': '', other: 5 },
        indicatorPanes: { perps: { order: ['a'], heights: { a: 0.2 } }, x: 1 },
        source: { kind: 'hyperliquid', coin: 'BTC', environment: 'mainnet' },
        multiChart: { preset: '2h', panels: {}, revision: 4, writeId: 'w' },
      }),
    ).toEqual({
      version: 1,
      chartSettings: {
        ...createTradingViewNativeChartSettings(),
        chartType: 'line',
      },
      indicatorSettings: createTradingViewNativeIndicatorSettings(),
      intervals: { perps: '240' },
      indicatorPanes: { perps: { order: ['a'], heights: { a: 0.2 } } },
      source: coin('BTC'),
      multiChart: { preset: '2h', panels: {} },
    });
  });
});

describe('createTradingViewNativeLayoutSnapshot', () => {
  it('starts a Perps layout with volume and one chart', () => {
    expect(
      createTradingViewNativeLayoutSnapshot({
        hasMultiChart: true,
        namespace: 'perps',
        source: coin('ETH'),
      }),
    ).toEqual({
      version: 1,
      chartSettings: createTradingViewNativeChartSettings(),
      indicatorSettings: createPerpsTradingViewNativeIndicatorSettings(),
      intervals: {},
      indicatorPanes: {},
      source: coin('ETH'),
      multiChart: { preset: '1', panels: {} },
    });
  });

  it('starts a Market layout without indicators or a split view', () => {
    expect(
      createTradingViewNativeLayoutSnapshot({
        hasMultiChart: false,
        namespace: 'market',
      }),
    ).toEqual(snapshot());
  });
});

describe('getTradingViewNativeLayoutSnapshotSignature', () => {
  it('ignores key order and the default interval a chart saves on its own', () => {
    const saved = snapshot({ intervals: {} });
    const shown = snapshot({ intervals: { perps: '60' } });
    expect(
      getTradingViewNativeLayoutSnapshotSignature(shown, {
        includeSource: true,
      }),
    ).toBe(
      getTradingViewNativeLayoutSnapshotSignature(saved, {
        includeSource: true,
      }),
    );
    expect(
      getTradingViewNativeLayoutSnapshotSignature(
        snapshot({ intervals: { perps: '240' } }),
        { includeSource: true },
      ),
    ).not.toBe(
      getTradingViewNativeLayoutSnapshotSignature(saved, {
        includeSource: true,
      }),
    );
  });

  it('counts the symbol only for a page that switches it', () => {
    const btc = snapshot({ source: coin('BTC') });
    const eth = snapshot({ source: coin('ETH') });
    expect(
      getTradingViewNativeLayoutSnapshotSignature(btc, {
        includeSource: false,
      }),
    ).toBe(
      getTradingViewNativeLayoutSnapshotSignature(eth, {
        includeSource: false,
      }),
    );
    expect(
      getTradingViewNativeLayoutSnapshotSignature(btc, { includeSource: true }),
    ).not.toBe(
      getTradingViewNativeLayoutSnapshotSignature(eth, { includeSource: true }),
    );
  });
});

describe('getTradingViewNativeLayoutMultiChart', () => {
  it('leaves out the split view write bookkeeping', () => {
    expect(
      getTradingViewNativeLayoutMultiChart({
        preset: '4',
        panels: {},
        revision: 9,
        writeId: 'abc',
      }),
    ).toEqual({ preset: '4', panels: {} });
  });
});

describe('getTradingViewNativeLayoutSnapshotSummary', () => {
  it('describes a single chart by its symbol and interval', async () => {
    await expect(
      getTradingViewNativeLayoutSnapshotSummary({
        namespace: 'perps',
        snapshot: snapshot({
          source: coin('BTC'),
          intervals: { perps: '240' },
        }),
      }),
    ).resolves.toEqual({ symbols: ['BTC'], interval: '4H' });
  });

  it('lists every panel of a split view, the selected one with the page symbol', async () => {
    await expect(
      getTradingViewNativeLayoutSnapshotSummary({
        getSourceLabel: async (source) =>
          source.kind === 'hyperliquid' ? `${source.coin}USDC` : '',
        namespace: 'perps',
        snapshot: snapshot({
          source: coin('SOL'),
          intervals: { perps: '120' },
          multiChart: {
            preset: '3',
            activePanelId: 'panel-2',
            panels: {
              main: { source: coin('BTC') },
              'panel-2': { source: coin('ETH') },
              'panel-3': { source: coin('BTC') },
            },
          },
        }),
      }),
    ).resolves.toEqual({ symbols: ['BTCUSDC', 'SOLUSDC'], interval: '2H' });
  });

  it('names one symbol while the split view shares it', async () => {
    await expect(
      getTradingViewNativeLayoutSnapshotSummary({
        namespace: 'perps',
        snapshot: snapshot({
          source: coin('SOL'),
          multiChart: {
            preset: '2h',
            sync: { symbol: true },
            panels: { 'panel-2': { source: coin('ETH') } },
          },
        }),
      }),
    ).resolves.toEqual({ symbols: ['SOL'], interval: '1H' });
  });

  it('falls back to the raw symbol when a label cannot be read', async () => {
    await expect(
      getTradingViewNativeLayoutSnapshotSummary({
        getSourceLabel: () => Promise.reject(new Error('offline')),
        namespace: 'market',
        snapshot: snapshot({ source: coin('@1') }),
      }),
    ).resolves.toEqual({ symbols: ['@1'], interval: '1H' });
  });
});
