/**
 * @jest-environment jsdom
 */

import { act, renderHook, waitFor } from '@testing-library/react';

import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import { getTradingViewNativeSourceKey } from './getTradingViewNativeSource';
import { createTradingViewNativeDataProvider } from './providers/createTradingViewNativeDataProvider';
import { useTradingViewNativeKLine } from './useTradingViewNativeKLine';

import type {
  ITradingViewNativeDataProvider,
  ITradingViewNativeHistoryRequest,
  ITradingViewNativeHistoryResponse,
  ITradingViewNativeRealtimeSubscriptionRequest,
} from './providers/types';
import type { ITradingViewNativeSource } from '../types';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));

// Jest maps every components path to one stub module; the chart has to read
// the real desktop signal here.
jest.mock('@onekeyhq/components/src/hooks/useVisibilityChange', () =>
  jest.requireActual<typeof import('@onekeyhq/shared/src/utils/appVisibility')>(
    '@onekeyhq/shared/src/utils/appVisibility',
  ),
);

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getObject: () => undefined,
      setObject: () => undefined,
    },
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    networkDoctor: { log: { error: jest.fn() } },
  },
}));

jest.mock('./providers/createTradingViewNativeDataProvider', () => ({
  createTradingViewNativeDataProvider: jest.fn(),
}));

const PERPS_SOURCE: ITradingViewNativeSource = {
  kind: 'hyperliquid',
  coin: 'BTC',
  environment: 'mainnet',
};

const mockFetchHistory = jest.fn<
  Promise<ITradingViewNativeHistoryResponse | null>,
  [ITradingViewNativeHistoryRequest]
>();
const mockSubscribeRealtime = jest.fn<
  ReturnType<ITradingViewNativeDataProvider['subscribeRealtime']>,
  [ITradingViewNativeRealtimeSubscriptionRequest]
>();
const mockUnsubscribe = jest.fn<Promise<void>, []>();
const mockIsFocused = jest.fn<boolean, []>();
const appStateListeners = new Set<(state: unknown) => void>();
let realtimePointListener:
  | ITradingViewNativeRealtimeSubscriptionRequest['onPoint']
  | undefined;
let documentVisibilityState: DocumentVisibilityState = 'visible';

function buildPoint(close: number, t: number): IMarketTokenKLineDataPoint {
  return { o: close, h: close + 1, l: close - 1, c: close, v: 10, t };
}

// What the Electron main process sends when the window loses focus.
function emitDesktopAppState(state: unknown) {
  act(() => appStateListeners.forEach((listener) => listener(state)));
}

function setDocumentVisibility(state: DocumentVisibilityState) {
  documentVisibilityState = state;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

describe('TradingViewNative K-line in the desktop renderer', () => {
  const originalDesktopApi = globalThis.desktopApi;

  beforeAll(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => documentVisibilityState,
    });
  });

  afterAll(() => {
    Reflect.deleteProperty(document, 'visibilityState');
  });

  beforeEach(() => {
    jest.clearAllMocks();
    appStateListeners.clear();
    documentVisibilityState = 'visible';
    realtimePointListener = undefined;
    mockIsFocused.mockReturnValue(true);
    globalThis.desktopApi = {
      isFocused: mockIsFocused,
      onAppState: (listener: (state: unknown) => void) => {
        appStateListeners.add(listener);
        return () => {
          appStateListeners.delete(listener);
        };
      },
    } as unknown as typeof globalThis.desktopApi;
    mockFetchHistory.mockResolvedValue({
      points: [buildPoint(100, 100)],
      total: 1,
    });
    mockUnsubscribe.mockResolvedValue(undefined);
    mockSubscribeRealtime.mockImplementation(async (request) => {
      realtimePointListener = request.onPoint;
      return {
        ensure: jest.fn(async () => undefined),
        unsubscribe: mockUnsubscribe,
      };
    });
    jest
      .mocked(createTradingViewNativeDataProvider)
      .mockImplementation((source) => ({
        getHistoryRequestCandleCount: () => 1,
        hasMoreHistory: () => false,
        isReady: true,
        key: getTradingViewNativeSourceKey(source),
        supportsRealtime: true,
        fetchHistory: mockFetchHistory,
        subscribeRealtime: mockSubscribeRealtime,
      }));
  });

  afterEach(() => {
    globalThis.desktopApi = originalDesktopApi;
  });

  it('keeps streaming candles after the window loses focus', async () => {
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: PERPS_SOURCE }),
    );
    await waitFor(() => expect(result.current.dataState.status).toBe('live'));

    mockIsFocused.mockReturnValue(false);
    emitDesktopAppState('blur');

    expect(mockUnsubscribe).not.toHaveBeenCalled();
    expect(result.current.dataState.status).toBe('live');
    act(() => realtimePointListener?.(buildPoint(105, 100)));
    act(() => realtimePointListener?.(buildPoint(110, 200)));
    expect(result.current.points.map((point) => point.c)).toEqual([105, 110]);
  });

  it('starts streaming in a window that opens without focus', async () => {
    mockIsFocused.mockReturnValue(false);
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: PERPS_SOURCE }),
    );

    await waitFor(() => expect(result.current.dataState.status).toBe('live'));
    expect(mockSubscribeRealtime).toHaveBeenCalledTimes(1);
  });

  it('pauses while the window is hidden and refreshes when it shows again', async () => {
    const { result } = renderHook(() =>
      useTradingViewNativeKLine({ source: PERPS_SOURCE }),
    );
    await waitFor(() => expect(result.current.dataState.status).toBe('live'));
    expect(mockFetchHistory).toHaveBeenCalledTimes(1);

    setDocumentVisibility('hidden');
    await waitFor(() => expect(mockUnsubscribe).toHaveBeenCalledTimes(1));
    expect(result.current.dataState.status).toBe('stale');

    setDocumentVisibility('visible');
    await waitFor(() => expect(mockSubscribeRealtime).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mockFetchHistory).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.dataState.status).toBe('live'));
  });
});
