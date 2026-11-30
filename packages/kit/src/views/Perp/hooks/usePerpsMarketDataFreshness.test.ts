/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import {
  getCurrentPerpsMarketDataFreshness,
  usePerpsMarketDataFreshness,
} from './usePerpsMarketDataFreshness';

let mockConnected = true;
let mockSocketOpen = true;
let mockLastMessageAt = 1_000_000;
const mockSubscribers = new Set<() => void>();
const mockSubscribe = (callback: () => void) => {
  mockSubscribers.add(callback);
  return () => mockSubscribers.delete(callback);
};

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  perpsNetworkStatusAtom: {
    atom: () => 'network',
    sub: (callback: () => void) => mockSubscribe(callback),
  },
  perpsWebSocketConnectedAtom: {
    atom: () => 'socket',
    sub: (callback: () => void) => mockSubscribe(callback),
  },
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/utils/jotaiDefaultStore', () => ({
  jotaiDefaultStore: {
    get: (atom: string) =>
      atom === 'network'
        ? { connected: mockConnected, lastMessageAt: mockLastMessageAt }
        : mockSocketOpen,
  },
}));

describe('current market readiness at order review and confirmation', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(1_000_000);
    mockConnected = true;
    mockSocketOpen = true;
    mockLastMessageAt = Date.now();
    mockSubscribers.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('rejects a quote that expires while confirmation is open without a render', () => {
    expect(getCurrentPerpsMarketDataFreshness().isReady).toBe(true);

    jest.advanceTimersByTime(6001);
    expect(getCurrentPerpsMarketDataFreshness().reason).toBe('stale');

    mockLastMessageAt = Date.now();
    expect(getCurrentPerpsMarketDataFreshness().isReady).toBe(true);
  });

  it.each([
    { staleMs: undefined, boundary: 6000 },
    { staleMs: 3000, boundary: 3000 },
  ])(
    'keeps the control and confirmation ready through $boundary ms',
    ({ staleMs, boundary }) => {
      const { result } = renderHook(() =>
        usePerpsMarketDataFreshness({ staleMs }),
      );
      act(() => jest.advanceTimersByTime(boundary));
      expect(result.current.isReady).toBe(true);
      expect(getCurrentPerpsMarketDataFreshness(staleMs).isReady).toBe(true);
      act(() => jest.advanceTimersByTime(1));
      expect(result.current.reason).toBe('stale');
      expect(getCurrentPerpsMarketDataFreshness(staleMs).reason).toBe('stale');
    },
  );

  it('rearms the controls expiry timer when fresh market data arrives', () => {
    const { result } = renderHook(() => usePerpsMarketDataFreshness());
    act(() => jest.advanceTimersByTime(5000));
    act(() => {
      mockLastMessageAt = Date.now();
      mockSubscribers.forEach((callback) => callback());
    });
    act(() => jest.advanceTimersByTime(1001));
    expect(result.current.isReady).toBe(true);
    act(() => jest.advanceTimersByTime(4999));
    expect(result.current.isReady).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(result.current.reason).toBe('stale');
  });

  it('immediately blocks mounted controls on socket or network loss', () => {
    const { result } = renderHook(() => usePerpsMarketDataFreshness());
    act(() => {
      mockSocketOpen = false;
      expect(getCurrentPerpsMarketDataFreshness().reason).toBe(
        'socket_not_open',
      );
      mockSubscribers.forEach((callback) => callback());
    });
    expect(result.current.reason).toBe('socket_not_open');
    act(() => {
      mockSocketOpen = true;
      mockConnected = false;
      expect(getCurrentPerpsMarketDataFreshness().reason).toBe(
        'network_disconnected',
      );
      mockSubscribers.forEach((callback) => callback());
    });
    expect(result.current.reason).toBe('network_disconnected');
  });
});
