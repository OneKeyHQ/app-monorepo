/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { createTradingViewNativeLayouts } from '@onekeyhq/shared/types/tradingViewNative';

import { useTradingViewNativeLayouts } from './useTradingViewNativeLayouts';

let mockStoredLayouts: unknown = null;

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => {
  const useLayouts = () => [mockStoredLayouts, jest.fn()] as const;
  return {
    useMarketTradingViewLayoutsAtom: useLayouts,
    usePerpsTradingViewLayoutsAtom: useLayouts,
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceTradingViewNativeLayouts: {
      loadLayouts: jest.fn(() => Promise.resolve()),
    },
  },
}));

const mockLoadLayouts = jest.requireMock<{
  default: { serviceTradingViewNativeLayouts: { loadLayouts: jest.Mock } };
}>('@onekeyhq/kit/src/background/instance/backgroundApiProxy').default
  .serviceTradingViewNativeLayouts.loadLayouts;

beforeEach(() => {
  mockStoredLayouts = null;
  mockLoadLayouts.mockClear();
});

describe('useTradingViewNativeLayouts', () => {
  it('reads the saved layouts once and waits for them', () => {
    const { rerender, result } = renderHook(() =>
      useTradingViewNativeLayouts('perps'),
    );
    expect(result.current.loaded).toBe(false);
    rerender();
    expect(mockLoadLayouts).toHaveBeenCalledTimes(1);
    expect(mockLoadLayouts).toHaveBeenCalledWith('perps');

    mockStoredLayouts = createTradingViewNativeLayouts();
    rerender();
    expect(result.current.loaded).toBe(true);
    expect(mockLoadLayouts).toHaveBeenCalledTimes(1);
  });

  it('has nothing to read without a namespace', () => {
    const { result } = renderHook(() => useTradingViewNativeLayouts(undefined));
    expect(result.current.loaded).toBe(true);
    expect(mockLoadLayouts).not.toHaveBeenCalled();
  });
});
