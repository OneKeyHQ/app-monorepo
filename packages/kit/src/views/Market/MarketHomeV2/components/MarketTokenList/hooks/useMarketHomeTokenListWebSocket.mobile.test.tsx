/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import type { IMarketWsDataUpdatePayload } from '@onekeyhq/shared/types/marketV2';

import {
  RECENT_MARKET_TOKEN_QUOTE_TTL_MS,
  clearRecentMarketTokenQuotes,
  recordRecentMarketTokenQuote,
} from './marketRecentTokenQuotes';
import {
  MARKET_HOME_WS_CLEAR_DATA_COUNT_TICK_INTERVAL,
  MOBILE_MARKET_HOME_WS_INITIAL_ROWS,
  useMarketHomeTokenListWebSocket,
  useMobileMarketTokenListLiveQuotes,
} from './useMarketHomeTokenListWebSocket';

import type { IMarketToken } from '../MarketTokenData';

const mockConnect = jest.fn<Promise<void>, unknown[]>().mockResolvedValue();
const mockSubscribeOHLCV = jest
  .fn<Promise<void>, unknown[]>()
  .mockResolvedValue();
const mockUnsubscribeOHLCV = jest
  .fn<Promise<void>, unknown[]>()
  .mockResolvedValue();
const mockClearDataCount = jest
  .fn<Promise<void>, unknown[]>()
  .mockResolvedValue();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketWS: {
      connect: (...args: unknown[]) => mockConnect(...args),
      subscribeOHLCV: (...args: unknown[]) => mockSubscribeOHLCV(...args),
      unsubscribeOHLCV: (...args: unknown[]) => mockUnsubscribeOHLCV(...args),
      clearDataCount: (...args: unknown[]) => mockClearDataCount(...args),
    },
  },
}));

type IMarketWsListener = (payload: IMarketWsDataUpdatePayload) => void;
const wsListeners = new Set<IMarketWsListener>();

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    MarketWSDataUpdate: 'MarketWSDataUpdate',
  },
  appEventBus: {
    on: jest.fn((_event: string, listener: IMarketWsListener) => {
      wsListeners.add(listener);
    }),
    off: jest.fn((_event: string, listener: IMarketWsListener) => {
      wsListeners.delete(listener);
    }),
  },
}));

let mockAppVisible = true;
const visibilityListeners = new Set<(visible: boolean) => void>();

jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  getCurrentVisibilityState: () => mockAppVisible,
  onVisibilityStateChange: (cb: (visible: boolean) => void) => {
    visibilityListeners.add(cb);
    return () => {
      visibilityListeners.delete(cb);
    };
  },
}));

function emitWsPrice(address: string, price: number) {
  const payload: IMarketWsDataUpdatePayload = {
    channel: 'ohlcv',
    networkId: 'evm--1',
    tokenAddress: address,
    data: {
      address,
      c: price,
      type: '1m',
      unixTime: 3600,
    },
  };
  wsListeners.forEach((listener) => listener(payload));
}

function buildTokens(count: number): IMarketToken[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `token-${idx}`,
    name: `Token ${idx}`,
    symbol: `TK${idx}`,
    address: `0x${idx.toString(16).padStart(4, '0')}`,
    decimals: 18,
    price: 10 + idx,
    change24h: 1,
    priceChangeBasePrice: 10,
    marketCap: 1000,
    liquidity: 100,
    transactions: 10,
    uniqueTraders: 5,
    holders: 100,
    turnover: 50,
    tokenImageUri: '',
    networkLogoUri: '',
    networkId: 'evm--1',
  }));
}

describe('useMobileMarketTokenListLiveQuotes & mobile WS lifecycle (OK-62112)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    wsListeners.clear();
    visibilityListeners.clear();
    mockAppVisible = true;
  });

  afterEach(() => {
    act(() => {
      clearRecentMarketTokenQuotes();
    });
    jest.useRealTimers();
  });

  it('subscribes only to the initial visible rows and shifts subscriptions after debounced scroll', async () => {
    jest.useFakeTimers();
    const tokens = buildTokens(30);

    const { result, unmount } = renderHook(() =>
      useMobileMarketTokenListLiveQuotes({
        tokens,
        enabled: true,
      }),
    );

    await waitFor(() =>
      expect(mockSubscribeOHLCV).toHaveBeenCalledTimes(
        MOBILE_MARKET_HOME_WS_INITIAL_ROWS,
      ),
    );
    expect(mockConnect).toHaveBeenCalledTimes(1);

    // Live WS update patches the visible row immediately.
    act(() => {
      emitWsPrice('0x0000', 12.5);
    });
    expect(result.current.data[0].price).toBe(12.5);

    // Rapid scroll events debounce for 120ms before switching subscriptions.
    mockSubscribeOHLCV.mockClear();
    mockUnsubscribeOHLCV.mockClear();
    act(() => {
      result.current.onVisibleRangeChanged({ firstIndex: 10, lastIndex: 14 });
      result.current.onVisibleRangeChanged({ firstIndex: 20, lastIndex: 24 });
    });
    expect(mockSubscribeOHLCV).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(120);
      await Promise.resolve();
    });

    // Range [20..24] with overscan 2 -> [18..26] (9 rows).
    await waitFor(() => expect(mockSubscribeOHLCV).toHaveBeenCalledTimes(9));
    expect(mockUnsubscribeOHLCV).toHaveBeenCalledTimes(
      MOBILE_MARKET_HOME_WS_INITIAL_ROWS,
    );

    unmount();
  });

  it('unsubscribes when app moves to background and resubscribes on foreground', async () => {
    const tokens = buildTokens(3);

    const { unmount } = renderHook(() =>
      useMarketHomeTokenListWebSocket({
        tokens,
        enabled: true,
      }),
    );

    await waitFor(() => expect(mockSubscribeOHLCV).toHaveBeenCalledTimes(3));

    // App enters background -> unsubscribe all rows.
    mockUnsubscribeOHLCV.mockClear();
    act(() => {
      mockAppVisible = false;
      visibilityListeners.forEach((cb) => cb(false));
    });
    await waitFor(() => expect(mockUnsubscribeOHLCV).toHaveBeenCalledTimes(3));

    // App returns to foreground -> resubscribe.
    mockSubscribeOHLCV.mockClear();
    act(() => {
      mockAppVisible = true;
      visibilityListeners.forEach((cb) => cb(true));
    });
    await waitFor(() => expect(mockSubscribeOHLCV).toHaveBeenCalledTimes(3));

    unmount();
  });

  it('throttles clearDataCount RPC calls to once per tick interval', async () => {
    const tokens = buildTokens(1);

    const { unmount } = renderHook(() =>
      useMarketHomeTokenListWebSocket({
        tokens,
        enabled: true,
      }),
    );

    await waitFor(() => expect(mockSubscribeOHLCV).toHaveBeenCalledTimes(1));

    act(() => {
      for (
        let i = 1;
        i < MARKET_HOME_WS_CLEAR_DATA_COUNT_TICK_INTERVAL;
        i += 1
      ) {
        emitWsPrice('0x0000', 10 + i * 0.01);
      }
    });
    expect(mockClearDataCount).not.toHaveBeenCalled();

    act(() => {
      emitWsPrice('0x0000', 11);
    });
    await waitFor(() => expect(mockClearDataCount).toHaveBeenCalledTimes(1));

    unmount();
  });

  it('keeps newer WebSocket prices when an earlier detail quote overlay expires', async () => {
    jest.useFakeTimers();
    const tokens = buildTokens(1); // REST price = 10

    const { result, unmount } = renderHook(() =>
      useMobileMarketTokenListLiveQuotes({
        tokens,
        enabled: true,
      }),
    );

    await waitFor(() => expect(mockSubscribeOHLCV).toHaveBeenCalledTimes(1));

    // Detail quote sets price = 11 while REST remains 10.
    act(() => {
      recordRecentMarketTokenQuote({
        networkId: 'evm--1',
        address: '0x0000',
        price: 11,
      });
    });
    expect(result.current.data[0].price).toBe(11);

    // WebSocket ticks newer price = 12.
    act(() => {
      emitWsPrice('0x0000', 12);
    });
    expect(result.current.data[0].price).toBe(12);

    // Detail quote expires after 60s: WS price 12 must remain instead of falling back to REST 10.
    act(() => {
      jest.advanceTimersByTime(RECENT_MARKET_TOKEN_QUOTE_TTL_MS + 10);
    });
    expect(result.current.data[0].price).toBe(12);

    unmount();
  });
});
