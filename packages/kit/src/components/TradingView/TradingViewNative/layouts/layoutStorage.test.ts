import { TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID } from '@onekeyhq/shared/types/tradingViewNative';

import { writeChartLocalStorage } from '../chartLocalStorage';
import { getTradingViewNativeMarketTokenKey } from '../data/getTradingViewNativeSource';

import {
  TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX,
  copyTradingViewNativeLayoutDrawings,
  deleteTradingViewNativeLayoutStorage,
  discardTradingViewNativeLayoutDrawingChanges,
  getTradingViewNativeLayoutDrawingKey,
  getTradingViewNativeLayoutNamespace,
  hasTradingViewNativeLayoutDrawingChanges,
  isTradingViewNativeLayoutDrawingKey,
  isTradingViewNativeLayoutIndicatorPaneKey,
  readTradingViewNativeLayoutIndicatorPanes,
  readTradingViewNativeLayoutSnapshot,
  setTradingViewNativeLayoutPolicy,
  writeTradingViewNativeLayoutIndicatorPanes,
  writeTradingViewNativeLayoutSnapshot,
} from './layoutStorage';

import type { ITradingViewNativeLayoutSnapshot } from './layoutSnapshot';

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => {
  const store = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      store,
      getItem: jest.fn(async (key: string) => store.get(key) ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => {
        store.delete(key);
      }),
      getAllKeys: jest.fn(async () => [...store.keys()]),
    },
  };
});

const mockStore = jest.requireMock<{ default: { store: Map<string, string> } }>(
  '@onekeyhq/shared/src/storage/appStorage',
).default.store;

const drawingsKey = (scope: string) =>
  `${TRADING_VIEW_NATIVE_DRAWINGS_KEY_PREFIX}${scope}`;

const BTC = 'hyperliquid:mainnet:BTC';
const ETH = 'hyperliquid:mainnet:ETH';

beforeEach(() => {
  mockStore.clear();
});

describe('layout drawing keys', () => {
  it('keeps the keys drawings had before layouts for the default layout', () => {
    expect(
      getTradingViewNativeLayoutDrawingKey({
        dataProviderKey: BTC,
        layoutId: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
        storageNamespace: 'perps',
      }),
    ).toBe(`perps:${BTC}`);
    expect(
      getTradingViewNativeLayoutDrawingKey({
        dataProviderKey: 'market:evm--1:0xabc',
        layoutId: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      }),
    ).toBe('market:evm--1:0xabc');
  });

  it.each([
    ['only a type', '0xAb::pool::LP<0xCd::usdc::USDC>', ''],
    ['a native token', '0x2::sui::SUI', ':native'],
    ['a CoinGecko ID', '0xAb::pool::USD', ':coingecko:Some-Id'],
    ['a module named coingecko', '0xAb::coingecko::USD', ''],
    ['both', '0xAb::coingecko::USD', ':coingecko:Some-Id'],
  ])(
    'finds the drawings saved while the key folded all of a Move type: %s',
    (_name, tokenAddress, suffix) => {
      const dataProviderKey = `${getTradingViewNativeMarketTokenKey({
        networkId: 'sui--mainnet',
        tokenAddress,
      })}${suffix}`;
      const savedKey = `market:sui--mainnet:${tokenAddress.toLowerCase()}${suffix}`;
      expect(getTradingViewNativeLayoutDrawingKey({ dataProviderKey })).toBe(
        savedKey,
      );
      expect(
        getTradingViewNativeLayoutDrawingKey({
          dataProviderKey,
          layoutId: 'l1',
        }),
      ).toBe(`layout:market:l1:${savedKey}`);
    },
  );

  it('scopes every other layout, but never Swap, which has none', () => {
    expect(
      getTradingViewNativeLayoutDrawingKey({
        dataProviderKey: BTC,
        layoutId: 'l1',
        storageNamespace: 'perps',
      }),
    ).toBe(`layout:perps:l1:${BTC}`);
    expect(
      getTradingViewNativeLayoutDrawingKey({
        dataProviderKey: BTC,
        layoutId: 'l1',
        storageNamespace: 'swap',
      }),
    ).toBe(BTC);
    expect(getTradingViewNativeLayoutNamespace(undefined)).toBe('market');
    expect(getTradingViewNativeLayoutNamespace('swap')).toBeUndefined();
  });

  it('tells which layout a stored key belongs to', () => {
    expect(
      isTradingViewNativeLayoutDrawingKey(
        drawingsKey(`perps:${BTC}`),
        'perps',
        TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      ),
    ).toBe(true);
    expect(
      isTradingViewNativeLayoutDrawingKey(
        drawingsKey('stock:AAPL'),
        'market',
        TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      ),
    ).toBe(true);
    expect(
      isTradingViewNativeLayoutDrawingKey(
        drawingsKey(`layout:market:l1:${BTC}`),
        'market',
        'l1',
      ),
    ).toBe(true);
    expect(
      isTradingViewNativeLayoutDrawingKey(
        drawingsKey(`layout:market:l1:${BTC}`),
        'perps',
        'l1',
      ),
    ).toBe(false);
    expect(
      isTradingViewNativeLayoutDrawingKey(
        'trading-view-indicator-panes:v1:perps',
        'perps',
        TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      ),
    ).toBe(false);
  });
});

describe('layout drawing storage', () => {
  it('copies one layout’s drawings into another', async () => {
    mockStore.set(drawingsKey(`perps:${BTC}`), '[1]');
    mockStore.set(drawingsKey(`perps:${ETH}`), '[2]');
    mockStore.set(drawingsKey(`layout:perps:other:${BTC}`), '[3]');
    mockStore.set(drawingsKey(`market:evm--1:0xabc`), '[4]');
    await copyTradingViewNativeLayoutDrawings({
      fromLayoutId: TRADING_VIEW_NATIVE_DEFAULT_LAYOUT_ID,
      namespace: 'perps',
      toLayoutId: 'copy',
    });
    expect(mockStore.get(drawingsKey(`layout:perps:copy:${BTC}`))).toBe('[1]');
    expect(mockStore.get(drawingsKey(`layout:perps:copy:${ETH}`))).toBe('[2]');
    expect(
      [...mockStore.keys()].filter((key) => key.includes('layout:perps:copy')),
    ).toHaveLength(2);
  });

  it('deletes a layout with its drawings, leaving the others', async () => {
    const snapshot = {
      version: 1,
    } as unknown as ITradingViewNativeLayoutSnapshot;
    await writeTradingViewNativeLayoutSnapshot('market', 'l1', snapshot);
    mockStore.set(drawingsKey(`layout:market:l1:${BTC}`), '[1]');
    mockStore.set(drawingsKey(`layout:market:l2:${BTC}`), '[2]');
    mockStore.set(drawingsKey(`market:evm--1:0xabc`), '[3]');
    await deleteTradingViewNativeLayoutStorage('market', 'l1');
    expect([...mockStore.keys()].toSorted()).toEqual(
      [
        drawingsKey(`layout:market:l2:${BTC}`),
        drawingsKey('market:evm--1:0xabc'),
      ].toSorted(),
    );
  });

  it('keeps what drawings were until a save while autosave is off', async () => {
    const key = drawingsKey(`layout:perps:l1:${BTC}`);
    const other = drawingsKey(`layout:perps:l1:${ETH}`);
    mockStore.set(key, '["saved"]');
    setTradingViewNativeLayoutPolicy('perps', {
      activeLayoutId: 'l1',
      autoSave: false,
    });
    await Promise.all([
      writeChartLocalStorage(key, '["edit 1"]'),
      writeChartLocalStorage(other, '["new"]'),
    ]);
    await writeChartLocalStorage(key, '["edit 2"]');
    await expect(
      hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(true);
    await discardTradingViewNativeLayoutDrawingChanges('perps', 'l1');
    expect(mockStore.get(key)).toBe('["saved"]');
    expect(mockStore.has(other)).toBe(false);
    await expect(
      hasTradingViewNativeLayoutDrawingChanges('perps', 'l1'),
    ).resolves.toBe(false);
  });

  it('keeps nothing for a layout that saves as it changes or is not open', async () => {
    const key = drawingsKey(`layout:perps:l2:${BTC}`);
    setTradingViewNativeLayoutPolicy('perps', {
      activeLayoutId: 'l2',
      autoSave: true,
    });
    await writeChartLocalStorage(key, '["a"]');
    setTradingViewNativeLayoutPolicy('perps', {
      activeLayoutId: 'l3',
      autoSave: false,
    });
    await writeChartLocalStorage(key, '["b"]');
    await expect(
      hasTradingViewNativeLayoutDrawingChanges('perps', 'l2'),
    ).resolves.toBe(false);
  });
});

describe('layout snapshots and pane heights', () => {
  it('reads back a saved snapshot and ignores broken ones', async () => {
    await expect(
      readTradingViewNativeLayoutSnapshot('perps', 'missing'),
    ).resolves.toBeUndefined();
    mockStore.set('trading-view-native-layout:v1:perps:broken', '{');
    await expect(
      readTradingViewNativeLayoutSnapshot('perps', 'broken'),
    ).resolves.toBeUndefined();
  });

  it('saves and restores pane heights of the chart and each panel', async () => {
    mockStore.set(
      'trading-view-indicator-panes:v1:perps',
      JSON.stringify({ order: ['VOL'], heights: { VOL: 0.3 } }),
    );
    mockStore.set(
      'trading-view-indicator-panes:v1:perps:panel:panel-3',
      JSON.stringify({ order: [], heights: {} }),
    );
    const panes = await readTradingViewNativeLayoutIndicatorPanes('perps');
    expect(panes).toEqual({
      perps: { order: ['VOL'], heights: { VOL: 0.3 } },
      'perps:panel:panel-3': { order: [], heights: {} },
    });
    await writeTradingViewNativeLayoutIndicatorPanes('perps', {
      'perps:panel:panel-2': { order: ['RSI'], heights: {} },
    });
    expect(mockStore.has('trading-view-indicator-panes:v1:perps')).toBe(false);
    expect(
      mockStore.get('trading-view-indicator-panes:v1:perps:panel:panel-2'),
    ).toBe(JSON.stringify({ order: ['RSI'], heights: {} }));
    expect(
      isTradingViewNativeLayoutIndicatorPaneKey(
        'trading-view-indicator-panes:v1:perps:panel:panel-4',
        'perps',
      ),
    ).toBe(true);
    expect(
      isTradingViewNativeLayoutIndicatorPaneKey(
        'trading-view-indicator-panes:v1:market',
        'perps',
      ),
    ).toBe(false);
  });
});
